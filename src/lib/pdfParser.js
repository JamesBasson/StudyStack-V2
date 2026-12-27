import * as pdfjsLib from 'pdfjs-dist';
import { groupIntoRows, parseRows, buildCsv } from './pdfTableParser.js';

// Safari on iOS before 17.4 can't loop over a ReadableStream with `for await`, which PDF.js uses
// to read page text. Without this, parsing fails on phones with "undefined is not a function
// (near '...value of readableStream...')".
if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) {
  ReadableStream.prototype[Symbol.asyncIterator] = async function* () {
    const reader = this.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
  };
  ReadableStream.prototype.values = ReadableStream.prototype[Symbol.asyncIterator];
}

// Configure worker for browser environment
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.mjs',
      import.meta.url
    ).href;
  } catch (e) {
    // Fallback if URL resolution is unsupported
    console.warn('pdfjs worker setup failed:', e);
  }
}

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB — real UP exports are typically < 1 MB
const MAX_PDF_PAGES = 40;
const MAX_TEXT_ITEMS = 30000;
const MAX_CELL_CHARS = 160;
const MAX_RECORDS = 8000;
const PARSE_TIMEOUT_MS = 15000;

function hasPdfHeader(bytes) {
  // Valid PDFs start with "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function cleanPdfText(raw) {
  return String(raw || '')
    // Strip non-printable ASCII control characters from crafted PDFs.
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CELL_CHARS);
}

function withTimeout(promise, ms, message) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

/**
 * Extracts and parses a PDF File (or ArrayBuffer/Uint8Array) 100% client-side in the browser.
 *
 * @param {File | Blob | ArrayBuffer | Uint8Array} fileInput
 * @returns {Promise<{ records: Array, recordsCount: number, csvContent: string, originalName: string }>}
 */
export async function parsePdf(fileInput) {
  let arrayBuffer;
  let originalName = 'timetable.pdf';

  if (fileInput instanceof File || fileInput instanceof Blob) {
    if (fileInput.size > MAX_PDF_BYTES) {
      throw new Error('This PDF is too large (max 10 MB). Please upload the original UP_MOD_XLS export.');
    }
    if (fileInput.size === 0) {
      throw new Error('This PDF file is empty.');
    }
    arrayBuffer = await fileInput.arrayBuffer();
    if (fileInput.name) {
      originalName = cleanPdfText(fileInput.name).slice(0, 120) || 'timetable.pdf';
    }
  } else if (fileInput instanceof ArrayBuffer) {
    if (fileInput.byteLength > MAX_PDF_BYTES) {
      throw new Error('This PDF is too large (max 10 MB).');
    }
    arrayBuffer = fileInput;
  } else if (fileInput instanceof Uint8Array) {
    if (fileInput.byteLength > MAX_PDF_BYTES) {
      throw new Error('This PDF is too large (max 10 MB).');
    }
    arrayBuffer = fileInput.buffer.slice(
      fileInput.byteOffset,
      fileInput.byteOffset + fileInput.byteLength
    );
  } else {
    throw new Error('Unsupported file input format');
  }

  const data = new Uint8Array(arrayBuffer);
  if (!hasPdfHeader(data)) {
    throw new Error('This file is not a valid PDF document.');
  }

  const loadingTask = pdfjsLib.getDocument({
    data,
    useSystemFonts: true,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableFontFace: true,
  });

  let doc = null;
  try {
    doc = await withTimeout(
      loadingTask.promise,
      PARSE_TIMEOUT_MS,
      'PDF took too long to open. Please upload the original UP_MOD_XLS export.'
    );

    if (doc.numPages > MAX_PDF_PAGES) {
      throw new Error(`This PDF has too many pages (${doc.numPages}). Maximum supported is ${MAX_PDF_PAGES} pages.`);
    }

    const allItems = [];
    const deadline = Date.now() + PARSE_TIMEOUT_MS;

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      if (Date.now() > deadline) {
        throw new Error('PDF parsing timed out. Please try the original UP_MOD_XLS export.');
      }

      const page = await doc.getPage(pageNum);
      const tc = await page.getTextContent();
      const viewport = page.getViewport({ scale: 1 });
      const pageHeight = viewport.height;

      for (const item of tc.items) {
        if (item.str === undefined) continue;
        const str = cleanPdfText(item.str);
        if (!str) continue;

        const x = Number(item.transform?.[4]);
        const y = Number(pageHeight - item.transform?.[5]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

        allItems.push({
          str,
          x: Math.round(x),
          y: Math.round(y),
          page: pageNum,
        });

        if (allItems.length > MAX_TEXT_ITEMS) {
          throw new Error('This PDF contains too much text to process safely.');
        }
      }
      if (typeof page.cleanup === 'function') {
        page.cleanup();
      }
    }

    // Sort by page, then y (top-down), then x (left-to-right)
    allItems.sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);

    const rows = groupIntoRows(allItems);
    const records = parseRows(rows);

    if (records.length > MAX_RECORDS) {
      throw new Error('This PDF produced too many timetable rows to process safely.');
    }

    const csvContent = buildCsv(records);

    return {
      originalName,
      records,
      recordsCount: records.length,
      csvContent,
    };
  } finally {
    try {
      if (doc && typeof doc.destroy === 'function') {
        await doc.destroy();
      } else if (typeof loadingTask.destroy === 'function') {
        await loadingTask.destroy();
      }
    } catch {
      // Ignore cleanup errors on malformed documents.
    }
  }
}
