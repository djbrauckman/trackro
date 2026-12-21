/**
 * utils.js
 * Small shared helpers used across the log/dashboard pages.
 */

// Subsequence fuzzy match: every character of query must appear in text, in
// order, but not necessarily contiguous (e.g. "ckn" matches "chicken").
function fuzzyMatch(query, text) {
  if (!query) return true;
  query = query.toLowerCase();
  text = (text || '').toLowerCase();
  let qi = 0;
  for (let i = 0; i < text.length && qi < query.length; i++) {
    if (text[i] === query[qi]) qi++;
  }
  return qi === query.length;
}

function todayISO() {
  return new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
}

function daysAgoISO(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString('en-CA');
}

function formatDateShort(isoDate) {
  const d = new Date(isoDate + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /[",\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
}

// rows: array of arrays, first row is the header.
function downloadCSV(filename, rows) {
  const csv = rows.map(row => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Small icon set for row-action buttons, shared across pages.
const ICON_SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const ICON_PLUS = `<svg ${ICON_SVG_ATTRS}><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;
const ICON_COPY = `<svg ${ICON_SVG_ATTRS}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_EDIT = `<svg ${ICON_SVG_ATTRS}><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
const ICON_TRASH = `<svg ${ICON_SVG_ATTRS}><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
const ICON_CHEVRON = `<svg ${ICON_SVG_ATTRS}><path d="M9 6l6 6-6 6"/></svg>`;

// Small filled canvas letter marker used as a Chart.js point style (cardio/
// strength day indicators on calorie trend charts, plotted along the bottom
// of the chart rather than on the calorie line itself). Chart.js draws
// image/canvas pointStyle values directly, so this needs to be an actual
// canvas, not SVG/text.
function letterIconCanvas(letter, color, size = 14) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = color;
  ctx.font = `bold ${size * 0.8}px 'DM Sans', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(letter, size / 2, size / 2 + size * 0.05);
  return canvas;
}

// Maps logged_at -> { cardio, strength } from a set of exercise_entries rows.
function buildDayActivity(exercises) {
  const map = {};
  (exercises || []).forEach(e => {
    if (!map[e.logged_at]) map[e.logged_at] = { cardio: false, strength: false };
    if (e.category === 'cardio') map[e.logged_at].cardio = true;
    else map[e.logged_at].strength = true; // lifting or core
  });
  return map;
}

// Today's calories and macros against targets, as progress bars. The fill is
// black below target, yellow from target up to 15% over, and red beyond that.
const MACRO_OVER_LIMIT = 1.15;

function renderMacroBars(elementId, rows, targets) {
  const today = todayISO();
  const totals = rows.filter(r => r.logged_at === today).reduce((acc, r) => ({
    calories: acc.calories + Number(r.calories || 0),
    protein_g: acc.protein_g + Number(r.protein_g || 0),
    carbs_g: acc.carbs_g + Number(r.carbs_g || 0),
    fat_g: acc.fat_g + Number(r.fat_g || 0),
  }), { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });

  const bars = [
    ['Calories', totals.calories, targets?.target_calories, ''],
    ['Protein', totals.protein_g, targets?.target_protein_g, 'g'],
    ['Carbs', totals.carbs_g, targets?.target_carbs_g, 'g'],
    ['Fat', totals.fat_g, targets?.target_fat_g, 'g'],
  ];

  document.getElementById(elementId).innerHTML = bars.map(([label, value, target, unit]) => {
    const ratio = target ? value / target : 0;
    const level = ratio >= MACRO_OVER_LIMIT ? ' over' : ratio >= 1 ? ' at-target' : '';
    const targetText = target ? ` / ${target}${unit}` : '';
    return `
      <div class="progress-row">
        <div class="progress-label"><span>${label}</span><b>${round1(value)}${unit}${targetText}</b></div>
        <div class="progress-track"><div class="progress-fill${level}" style="width:${Math.min(100, Math.round(ratio * 100))}%"></div></div>
      </div>
    `;
  }).join('');
}
