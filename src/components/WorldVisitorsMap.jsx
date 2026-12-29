import React, { useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import { NUMERIC_TO_ALPHA2, getCountryFlag, getCountryName } from '../lib/isoCountries.js';

const MAP_WIDTH = 900;
const MAP_HEIGHT = 445;

// Build geometry & projected SVG paths once at module load (zero re-render cost).
const WORLD_COUNTRIES = (() => {
  const geo = feature(worldAtlas, worldAtlas.objects.countries);
  const filtered = {
    type: 'FeatureCollection',
    features: geo.features.filter((f) => String(f.id) !== '010'),
  };
  const projection = geoNaturalEarth1().fitExtent(
    [
      [10, 12],
      [MAP_WIDTH - 10, MAP_HEIGHT - 12],
    ],
    filtered
  );
  const pathGen = geoPath(projection);

  return filtered.features
    .map((f) => {
      const paddedId = String(f.id || '').padStart(3, '0');
      const alpha2 = NUMERIC_TO_ALPHA2[paddedId] || '';
      const d = pathGen(f);
      if (!d) return null;
      return {
        id: paddedId,
        code: alpha2,
        name: getCountryName(alpha2, f.properties?.name || 'Unknown'),
        d,
      };
    })
    .filter(Boolean);
})();

const COLOR_STOPS = ['#dbeafe', '#93c5fd', '#3b82f6', '#1d5cd1', '#0d3460'];

function getChoroplethColor(value, maxVal) {
  if (!value || value <= 0 || maxVal <= 0) return '#eef2f6';
  const ratio = Math.sqrt(value / maxVal);
  if (ratio <= 0.25) return COLOR_STOPS[0];
  if (ratio <= 0.45) return COLOR_STOPS[1];
  if (ratio <= 0.65) return COLOR_STOPS[2];
  if (ratio <= 0.85) return COLOR_STOPS[3];
  return COLOR_STOPS[4];
}

function formatNum(n) {
  const v = Number(n || 0);
  return Number.isFinite(v) ? v.toLocaleString('en-ZA') : '0';
}

export function WorldVisitorsMap({
  countries = [],
  metric = 'visitors', // 'visitors' | 'views'
  available = true,
  emptyHint = '',
}) {
  const [hoveredCode, setHoveredCode] = useState(null);

  const statsByCode = useMemo(() => {
    const map = new Map();
    for (const row of countries || []) {
      const code = String(row?.code || '').toUpperCase().trim();
      if (!/^[A-Z]{2}$/.test(code)) continue;
      map.set(code, {
        code,
        name: getCountryName(code, row.name),
        visitors: Number(row.visitors || 0),
        views: Number(row.views || row.events || 0),
        events: Number(row.events || row.views || 0),
      });
    }
    return map;
  }, [countries]);

  const ranked = useMemo(() => {
    return Array.from(statsByCode.values())
      .filter((c) => Number(c[metric] || 0) > 0)
      .sort((a, b) => b[metric] - a[metric] || b.visitors - a.visitors);
  }, [statsByCode, metric]);

  const maxVal = useMemo(() => {
    if (ranked.length === 0) return 0;
    return Math.max(1, ...ranked.map((r) => Number(r[metric] || 0)));
  }, [ranked, metric]);

  const totalMetric = useMemo(() => {
    return ranked.reduce((sum, r) => sum + Number(r[metric] || 0), 0);
  }, [ranked, metric]);

  const activeCountry = hoveredCode ? statsByCode.get(hoveredCode) || null : null;
  const activeEmptyName = useMemo(() => {
    if (!hoveredCode || activeCountry) return '';
    return getCountryName(hoveredCode, hoveredCode);
  }, [hoveredCode, activeCountry]);

  return (
    <div className="wvm-root">
      <style>{`
        .wvm-root {
          display: grid;
          grid-template-columns: minmax(0, 1.75fr) minmax(240px, 1fr);
          gap: 18px;
          align-items: start;
        }
        .wvm-map-panel {
          background: #f8fafc;
          border: 1px solid #e2e7ef;
          border-radius: 12px;
          padding: 12px 14px 10px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .wvm-status-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-height: 22px;
          font-size: 12.5px;
          color: #5b6b82;
          flex-wrap: wrap;
        }
        .wvm-hover-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: #0d1b2e;
          font-weight: 600;
        }
        .wvm-hover-meta {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 12px;
          font-weight: 600;
          color: #1d5cd1;
        }
        .wvm-svg-wrap {
          width: 100%;
          overflow: hidden;
        }
        .wvm-svg {
          width: 100%;
          height: auto;
          display: block;
          user-select: none;
        }
        .wvm-country-path {
          stroke: #cbd5e1;
          stroke-width: 0.55;
          transition: fill 0.14s ease, stroke 0.14s ease, stroke-width 0.14s ease;
          cursor: pointer;
          outline: none;
        }
        .wvm-country-path.is-hovered {
          stroke: #0d3460;
          stroke-width: 1.35;
        }
        .wvm-legend {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 11px;
          color: #64748b;
          padding-top: 2px;
        }
        .wvm-legend-scale {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .wvm-legend-swatch {
          width: 14px;
          height: 8px;
          border-radius: 2px;
          border: 1px solid rgba(13, 52, 96, 0.08);
        }
        .wvm-side {
          display: flex;
          flex-direction: column;
          gap: 10px;
          max-height: 360px;
          overflow-y: auto;
        }
        .wvm-side-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: #5b6b82;
          padding-bottom: 4px;
          border-bottom: 1px solid #edf2f7;
        }
        .wvm-country-row {
          width: 100%;
          text-align: left;
          background: transparent;
          border: 1px solid transparent;
          border-radius: 9px;
          padding: 7px 9px;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          gap: 5px;
          font: inherit;
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .wvm-country-row:hover,
        .wvm-country-row.active {
          background: #eff6ff;
          border-color: #bfdbfe;
        }
        .wvm-country-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 13px;
        }
        .wvm-country-name {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          min-width: 0;
          color: #0d1b2e;
          font-weight: 600;
        }
        .wvm-country-name > span:last-child {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .wvm-country-num {
          display: inline-flex;
          align-items: baseline;
          gap: 6px;
          flex-shrink: 0;
          font-variant-numeric: tabular-nums;
          font-size: 12.5px;
          color: #0d1b2e;
        }
        .wvm-country-pct {
          font-family: 'JetBrains Mono', ui-monospace, monospace;
          font-size: 11px;
          color: #64748b;
        }
        .wvm-bar-track {
          height: 6px;
          border-radius: 999px;
          background: #e9eef5;
          overflow: hidden;
        }
        .wvm-bar-fill {
          height: 100%;
          border-radius: 999px;
          background: #1d5cd1;
        }
        .wvm-empty {
          padding: 14px 12px;
          border-radius: 10px;
          background: #f8fafc;
          border: 1px dashed #d7e0eb;
          font-size: 13px;
          line-height: 1.5;
          color: #5b6b82;
        }
        @media (max-width: 860px) {
          .wvm-root {
            grid-template-columns: 1fr;
          }
          .wvm-side {
            max-height: none;
          }
        }
      `}</style>

      <div className="wvm-map-panel">
        <div className="wvm-status-row">
          {activeCountry ? (
            <>
              <span className="wvm-hover-pill">
                <span aria-hidden="true">{getCountryFlag(activeCountry.code)}</span>
                <span>{activeCountry.name}</span>
              </span>
              <span className="wvm-hover-meta">
                {formatNum(activeCountry.visitors)} visitor{activeCountry.visitors === 1 ? '' : 's'} · {formatNum(activeCountry.views)} view{activeCountry.views === 1 ? '' : 's'}
              </span>
            </>
          ) : activeEmptyName ? (
            <>
              <span className="wvm-hover-pill">
                <span aria-hidden="true">{getCountryFlag(hoveredCode)}</span>
                <span>{activeEmptyName}</span>
              </span>
              <span>0 {metric} in this range</span>
            </>
          ) : (
            <span>
              {ranked.length > 0
                ? 'Hover or tap a country to inspect visitor counts'
                : 'No country-tagged visitors in this range yet'}
            </span>
          )}
        </div>

        <div className="wvm-svg-wrap" onMouseLeave={() => setHoveredCode(null)}>
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className="wvm-svg"
            role="img"
            aria-label="World map showing StudyStack visitors by country"
          >
            {WORLD_COUNTRIES.map((c) => {
              const entry = c.code ? statsByCode.get(c.code) : null;
              const val = entry ? Number(entry[metric] || 0) : 0;
              const isHovered = Boolean(c.code && hoveredCode === c.code);
              return (
                <path
                  key={c.id}
                  d={c.d}
                  className={`wvm-country-path ${isHovered ? 'is-hovered' : ''}`}
                  fill={getChoroplethColor(val, maxVal)}
                  onMouseEnter={() => { if (c.code) setHoveredCode(c.code); }}
                  onFocus={() => { if (c.code) setHoveredCode(c.code); }}
                  onClick={() => { if (c.code) setHoveredCode(c.code); }}
                  tabIndex={entry ? 0 : -1}
                  aria-label={`${c.name}: ${val} ${metric}`}
                />
              );
            })}
          </svg>
        </div>

        <div className="wvm-legend">
          <span>
            {ranked.length} {ranked.length === 1 ? 'country' : 'countries'} reached
          </span>
          <div className="wvm-legend-scale" aria-hidden="true">
            <span>0</span>
            <span className="wvm-legend-swatch" style={{ background: '#eef2f6' }} />
            {COLOR_STOPS.map((color) => (
              <span key={color} className="wvm-legend-swatch" style={{ background: color }} />
            ))}
            <span>{formatNum(maxVal)}</span>
          </div>
        </div>
      </div>

      <div className="wvm-side">
        <div className="wvm-side-head">
          <span>Top countries</span>
          <span>{metric === 'visitors' ? 'Visitors' : 'Views'}</span>
        </div>

        {!available ? (
          <div className="wvm-empty">
            {emptyHint || 'Direct event reads are restricted by Supabase RLS. Run the SQL snippet below to return country counts from get_admin_dashboard.'}
          </div>
        ) : ranked.length === 0 ? (
          <div className="wvm-empty">
            {emptyHint || 'Country tracking is now live. Older visits didn’t include a country code, so new real visitors will start appearing on this map as they browse.'}
          </div>
        ) : (
          ranked.slice(0, 12).map((row) => {
            const val = Number(row[metric] || 0);
            const pctWidth = Math.max(4, (val / maxVal) * 100);
            const share = totalMetric > 0 ? Math.round((val / totalMetric) * 100) : 0;
            const isActive = hoveredCode === row.code;
            return (
              <button
                key={row.code}
                type="button"
                className={`wvm-country-row ${isActive ? 'active' : ''}`}
                onMouseEnter={() => setHoveredCode(row.code)}
                onMouseLeave={() => setHoveredCode(null)}
                onClick={() => setHoveredCode(row.code)}
              >
                <div className="wvm-country-top">
                  <span className="wvm-country-name">
                    <span aria-hidden="true">{getCountryFlag(row.code)}</span>
                    <span>{row.name}</span>
                  </span>
                  <span className="wvm-country-num">
                    <strong>{formatNum(val)}</strong>
                    <span className="wvm-country-pct">{share}%</span>
                  </span>
                </div>
                <div className="wvm-bar-track">
                  <div className="wvm-bar-fill" style={{ width: `${pctWidth}%` }} />
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export default WorldVisitorsMap;
