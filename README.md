<div align="center">

<a href="https://studystack.me">
  <img src="public/og-image.png" alt="StudyStack — Clash-free UP timetable generator" width="100%" />
</a>

<br />
<br />

# StudyStack

**The clash-free timetable generator, friend schedule matcher, and textbook marketplace for University of Pretoria students.**

<p>
  <a href="https://studystack.me">
    <img src="https://img.shields.io/badge/Live_App-studystack.me-0d3460?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Live App" />
  </a>
  <img src="https://img.shields.io/badge/React-18-1d5cd1?style=for-the-badge&logo=react&logoColor=white" alt="React 18" />
  <img src="https://img.shields.io/badge/Vite-5-646cff?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 5" />
  <img src="https://img.shields.io/badge/Supabase-Auth_%26_DB-3ecf8e?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/PDF_Parsing-100%25_In--Browser-0f766e?style=for-the-badge&logo=adobeacrobatreader&logoColor=white" alt="In-Browser PDF Parsing" />
</p>

<p>
  <a href="https://studystack.me">Launch App</a> ·
  <a href="https://studystack.me/generator">Generator</a> ·
  <a href="https://studystack.me/books">Textbooks</a> ·
  <a href="https://studystack.me/guide/up-timetable-pdf">UP PDF Guide</a> ·
  <a href="https://studystack.me/feedback">Report a Bug</a>
</p>

</div>

---

## Why StudyStack?

Manually lining up lectures, practicals, and tutorials from UP's `UP_MOD_XLS` PDF export takes hours — and one wrong group choice creates a clash. StudyStack parses your PDF **directly in your browser** (it is never uploaded to a server), tests every valid combination in seconds, and builds the best schedule around how *you* actually want to study.

No sign-up is required to start generating. Sign in optionally with your UP account to sync across devices, compare timetables with friends, or list second-hand textbooks.

---

## Features

| Feature | What it does |
| :--- | :--- |
| **Smart clash-free solver** | Tests lecture, practical, and tutorial group combinations using backtracking search with preference scoring. |
| **Least-clash fallback & overrides** | When every combination has unavoidable clashes, StudyStack automatically picks the **least-clashful** option, shows a calm notice explaining why, and still lets you override to aim for your preferred style. |
| **Schedule styles** | Bias your timetable toward **Morning**, **Afternoon**, **Free day**, or **Early Friday** finishes. |
| **100% private PDF parsing** | Powered by `pdfjs-dist` right inside the browser — your `UP_MOD_XLS` PDF never leaves your device. |
| **Guest-first with cloud sync** | Build and auto-save locally on your device with no account required. Sign in later and your timetable migrates to Supabase automatically. |
| **Grid & list views** | Switch between a weekly timetable grid and a clean daily list view with standalone free-slot blocks, plus click any session for venue, lecturer, and group details. |
| **Two-way friends sharing** | Share a code or QR code (`?friend=CODE`) to connect with friends and instantly see overlapping free time between classes. |
| **PDF export** | Export your final weekly timetable to a clean PDF via `jsPDF` and `html2canvas`. |
| **Textbook marketplace** | Browse, buy, and sell second-hand UP textbooks at [`/books`](https://studystack.me/books). |
| **Feedback & bug reports** | Built-in [`/feedback`](https://studystack.me/feedback) page for students to send feature ideas or report parsing bugs privately. |

---

## How it works

```mermaid
flowchart LR
    A["UP_MOD_XLS PDF"] --> B["Browser PDF Parser\n(pdfjs-dist)"]
    B --> C["Group & Clash Solver\n(Backtracking + Least-Clash)"]
    C --> D["Weekly Grid & List View\n+ Free-Slot Blocks"]
    D --> E["Export PDF"]
    D --> F["Local Save\nor Supabase Sync"]
    F --> G["Two-Way Friend\nFree-Time Overlay"]
```

---

## App routes

| Path | Page | Access |
| :--- | :--- | :--- |
| `/` | Landing page & interactive demo | Public |
| `/generator` | Timetable generator, solver, friends overlay & PDF export | Public (guest) + optional sync |
| `/books` | Second-hand textbook marketplace | Public (sign in to list) |
| `/guide/up-timetable-pdf` | Step-by-step guide to downloading `UP_MOD_XLS` from my.up.ac.za | Public |
| `/feedback` | Feature suggestion & bug report form | Public |
| `/login` | Optional UP email sign-in / sign-up | Public |
| `/terms`, `/privacy` | Terms of service & privacy policy | Public |

---

## Tech stack

- **Frontend:** React 18, Vite 5
- **PDF Engine:** `pdfjs-dist` (client-side table & column parsing)
- **Export & Sharing:** `jsPDF`, `html2canvas`, `qrcode.react`
- **Backend & Auth:** Supabase (`@supabase/supabase-js`) — optional cloud sync, friends sharing, textbook listings & private feedback reports
- **Hosting:** Vercel (`studystack.me`)

---

## Project structure

```text
src/
├── App.jsx                        Main app router & timetable workspace
├── components/
│   ├── ClassListView.jsx          Mobile-friendly daily list with free-slot blocks
│   ├── EventInspector.jsx         Module session detail drawer
│   ├── FriendsModal.jsx           Two-way friend connect, QR share & overlay
│   ├── GeneratingOverlay.jsx      Generation progress & reassuring clash notice
│   ├── Icons.jsx                  Shared SVG icon set
│   ├── NavLink.jsx                SPA navigation helper
│   ├── PortalGuideModal.jsx       "Where do I get my PDF?" walkthrough modal
│   └── TimetableDemo.jsx          Interactive landing page demo
├── lib/
│   ├── auth.js                    Supabase auth wrapper & email landing helpers
│   ├── books.js                   Textbook marketplace data layer
│   ├── feedbackStore.js           Validation & private feedback submissions
│   ├── freeTime.js                Shared free-time calculation across friends
│   ├── pdfParser.js               Browser PDF text extraction (pdfjs-dist)
│   ├── pdfTableParser.js          Column/row parsing shared with CLI test script
│   ├── shareStore.js              Friend share codes & mutual connections
│   ├── supabaseClient.js          Safe Supabase client with graceful fallback
│   ├── timetableEvents.js         Day/period constants, themes & event mappers
│   ├── timetableGenerator.js      Backtracking solver, least-clash fallback & scoring
│   ├── timetablePdf.js            Weekly timetable PDF exporter
│   ├── timetableStore.js          LocalStorage persistence & Supabase cloud sync
│   ├── useHashRoute.js            Client routing & legacy link migration
│   └── useSeo.js                  Dynamic title, meta, OpenGraph & canonical tags
└── pages/
    ├── AuthPage.jsx               Optional sign-in / sign-up screen
    ├── BooksPage.jsx              Textbook marketplace
    ├── EmailConfirmedPage.jsx     Email confirmation handler
    ├── FeedbackPage.jsx           Feature suggestions & bug reports
    ├── GuidePage.jsx              UP timetable PDF download guide
    ├── LandingPage.jsx            Marketing site, demo, FAQ & footer
    └── LegalPage.jsx              Terms of service & privacy policy

scripts/
└── test-parser.mjs                CLI script to parse a sample PDF from uploads/
```

---

## Getting started

### Prerequisites

- Node.js 18+ (or Bun)
- A Supabase project *(optional — the timetable generator works locally in guest mode without env vars)*

### Local setup

```bash
# 1. Clone the repository
git clone https://github.com/JamesBasson/studystack.git
cd studystack

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env
```

Fill in `.env` with your Supabase project credentials:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Then start the dev server:

```bash
npm run dev
```

### Available scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Vite dev server on port `3000` |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run test:parse` | Parse a sample `UP_MOD_XLS` PDF from `uploads/` and print the extracted records |

> **Tip:** To test parser changes locally, place a UP timetable export PDF (filename starting with `UP_MOD_XLS`) inside an `uploads/` folder at the repo root and run `npm run test:parse`.

---

## Maintenance notes

- **UP PDF layout changes:** If the University of Pretoria changes the exported PDF column layout, update the column X-boundaries (`COLUMNS`) inside [`src/lib/pdfTableParser.js`](src/lib/pdfTableParser.js) and verify with `npm run test:parse`.
- **Feedback & bugs:** Students can submit reports directly at [studystack.me/feedback](https://studystack.me/feedback), or developers can open an issue on GitHub.

---

<div align="center">

Built by [**@JamesBasson**](https://github.com/JamesBasson) · Live at [**studystack.me**](https://studystack.me)

<sub>Independent student project. Not affiliated with or endorsed by the University of Pretoria.</sub>

</div>
