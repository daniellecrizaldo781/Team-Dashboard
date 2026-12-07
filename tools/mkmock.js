/* Generates mock-api.json from the REAL sheets using the REAL parsers. */
const fs = require('fs');
const path = require('path');
const J = f => path.join(__dirname, f);
const qa = JSON.parse(fs.readFileSync(J('qa.json'), 'utf8'));
const sc = JSON.parse(fs.readFileSync(J('sched.json'), 'utf8'));
const casc = fs.existsSync(J('casc.json')) ? JSON.parse(fs.readFileSync(J('casc.json'), 'utf8')) : {};
const prod = fs.existsSync(J('prod.json')) ? JSON.parse(fs.readFileSync(J('prod.json'), 'utf8')) : {};
const coe = fs.existsSync(J('coe.json')) ? JSON.parse(fs.readFileSync(J('coe.json'), 'utf8')) : {};
// Price list for the Change / Upsell / Return calculators (ProductList tab).
const calcBook = fs.existsSync(J('calc.json')) ? JSON.parse(fs.readFileSync(J('calc.json'), 'utf8')) : {};
const rev = g => g.map(r => r.map(c => {
  if (c && typeof c === 'object' && c.__d) { const p = c.__d.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  return c;
}));
for (const k in qa) qa[k] = rev(qa[k]);
for (const k in sc) sc[k] = rev(sc[k]);
for (const k in casc) casc[k] = rev(casc[k]);

global.SpreadsheetApp = null;
global.grid = (ss, tab) => (ss.__d[tab] || []);
const src = ['Code.gs', 'Parsers.gs', 'Parsers2.gs', 'Parsers3.gs', 'Parsers4.gs']
  .map(f => fs.readFileSync(require('path').join(__dirname, '..', 'apps-script', f), 'utf8')).join('\n');
// Strip the live Apps Script grid() (uses SpreadsheetApp) so the mock below wins.
const srcNoGrid = src.replace(/function grid\(ss, tabName\)[\s\S]*?\n\}/, '');
eval(srcNoGrid);
// Guarantee the mock grid is what all parsers use (covers stripHtml edge cases).
var grid = (ss, tab) => (ss.__d[tab] || []);

global.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'FAKE' }) };
const PERF = { __d: qa }, SCHED = { __d: sc }, CASC = { __d: casc }, PROD = { __d: prod }, COE = { __d: coe };
// Agent status history (Team Danielle) - pre-aggregated from the Call EOD
// dashboard's data.js by fetch_status.py. Optional: if missing, status stays {}.
const status = fs.existsSync(J('status.json')) ? JSON.parse(fs.readFileSync(J('status.json'), 'utf8')) : {};

/* ---- calculator price list ------------------------------------------------
 * ProductList keeps FOUR independent lists side by side, which is why the sheet
 * repeats the same product name in different places:
 *   A/B/C  main item + price + shipping      -> Change Main Item
 *   E/F    upsell item + price               -> Upsell Refund
 *   H/I    return item + price               -> Return Refund / Order Total
 *   K/L    restocking label + price
 *   N/O    shipping fee
 *   Q/R    SF (shipping) deduction tier
 * One flat table tagged with `list` keeps data.js small and lets the page build
 * every dropdown from the same source the sheet's VLOOKUPs read.
 */
function calcNum(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = String(v).replace(/[$,%\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

function parseCalcList(book) {
  const rows = (book && book.__d && book.__d['ProductList']) || [];
  const out = [];
  const seen = Object.create(null);
  const add = function (list, name, price, shipping) {
    const n = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
    if (!n) return;
    const p = calcNum(price);
    if (p === null) return;
    const key = list + '|' + n.toLowerCase();
    if (seen[key]) return;
    seen[key] = 1;
    const row = { list: list, name: n, price: p };
    const s = calcNum(shipping);
    if (s !== null) row.shipping = s;
    out.push(row);
  };
  for (let i = 1; i < rows.length; i++) {   // row 0 is the header
    const r = rows[i] || [];
    add('main', r[0], r[1], r[2]);
    add('upsell', r[4], r[5]);
    add('return', r[7], r[8]);
  }
  return out;
}

function parseCalcRefs(book) {
  const rows = (book && book.__d && book.__d['ProductList']) || [];
  const restocking = [], shippingFees = [], shippingDeductions = [];
  const seen = Object.create(null);
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const kl = String(r[10] == null ? '' : r[10]).replace(/\s+/g, ' ').trim();
    const kp = calcNum(r[11]);
    if (kl && kp !== null && !seen['k|' + kl.toLowerCase()]) {
      seen['k|' + kl.toLowerCase()] = 1;
      restocking.push({ label: kl, price: kp });
    }
    const np = calcNum(r[14]);
    if (np !== null && !seen['n|' + np]) { seen['n|' + np] = 1; shippingFees.push(np); }
    const qp = calcNum(r[17]);
    if (qp !== null && !seen['q|' + qp]) { seen['q|' + qp] = 1; shippingDeductions.push(qp); }
  }
  restocking.sort(function (a, b) { return a.price - b.price; });
  shippingFees.sort(function (a, b) { return a - b; });
  shippingDeductions.sort(function (a, b) { return a - b; });
  return { restocking: restocking, shippingFees: shippingFees, shippingDeductions: shippingDeductions };
}
const os = parseOfficialScorecard(PERF);
const out = {
  ok: true, mode: 'data', warnings: [],
  lastUpdated: new Date().toISOString(),
  status: status,
  dailyProductivity: parseDailyProductivity(PERF),
  dailyEmailProductivity: parseDailyEmailProductivity(PERF),
  weeklyCallStats: parseWeeklyCallStats(PERF),
  qaScores: parseQA(PERF),
  qaBreakdown: parseQaJacky(PERF),
  scorecards: parseScorecards(PERF),
  monthlyScores: parseMonthly(PERF),
  officialScorecard: os,
  teamSchedule: parseTeamSchedule(SCHED),
  otSchedule: parseOT(SCHED),
  otRendered: parseOtRendered(SCHED),
  breakSchedule: parseBreaks(SCHED),
  leaveRequests: parseLeave(SCHED),
  cascades: parseCascades(CASC),
    products: parseProducts(PROD),
    coeDeps: parseCoe(COE),
    calcProducts: parseCalcList({ __d: calcBook }),
    calcRefs: parseCalcRefs({ __d: calcBook })
  };
  // Merge product update notices (from the 'PRODUCT UPDATE' tab) onto the matching
  // product by name, so the dashboard's Product Updates section + per-square badges
  // reflect the notices the team maintains in that tab.
  (function mergeProductUpdates() {
    const updates = parseProductUpdates(PROD);
    const keys = Object.keys(updates || {});
    if (!keys.length) return;
    (out.products || []).forEach(p => {
          if (updates[p.name]) {
            p.update = updates[p.name].text;
            p.updateDate = updates[p.name].date;
            p.updateStatus = updates[p.name].status;
          }
        });
  })();
// Embed cascade reference images as base64 data-URIs so they always render on
// the dashboard (Google Drive blocks cross-origin browser hotlinks by referrer;
// a server-side curl download with no referrer succeeds). One image per cell URL.
(function embedCascadeImages() {
  const { execSync } = require('child_process');
  const casc = out.cascades || [];
  const URL_RE = /https?:\/\/[^\s)<>"'\]]+/g;
  const isImg = u => /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(u) ||
    /drive\.google\.com|docs\.google\.com\/uc|lh3\.googleusercontent\.com|imgur\.com/i.test(u);
  const direct = u => {
    u = (u || '').replace(/&amp;/g, '&');
    const m = u.match(/drive\.google\.com\/file\/d\/([^\/?]+)/) || u.match(/drive\.google\.com\/open\?id=([^&]+)/) || u.match(/drive\.google\.com\/uc\?[^&]*id=([^&]+)/);
    return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : u;
  };
  casc.forEach(row => {
    const text = (row.linkRefs || '') + ' ' + (row.cascade || '');
    const urls = (text.match(URL_RE) || []).filter(isImg).map(direct);
    const seen = {}; const imgs = [];
    urls.forEach(u => {
      if (seen[u]) return; seen[u] = 1;
      try {
        const b64 = execSync('curl -sL --max-time 25 ' + JSON.stringify(u), { maxBuffer: 8 * 1024 * 1024 });
        if (b64 && b64.length > 200) {
          const sig = b64.slice(0, 4).toString('hex');
          const ext = sig === '89504e47' ? 'png' : sig.startsWith('ffd8') ? 'jpeg' : sig === '474946' ? 'gif' : sig === '524946' ? 'webp' : 'png';
          imgs.push({ url: u, src: 'data:image/' + ext + ';base64,' + b64.toString('base64') });
        }
      } catch (e) { /* skip undownloadable image */ }
    });
    if (imgs.length) row.cascadeImages = imgs;
  });
})();

// Embed product images as base64 data-URIs (same server-side download trick as
// cascades - Drive blocks browser hotlinks by referrer, so we download + inline).
(function embedProductImages() {
  const { execSync } = require('child_process');
  const direct = u => {
    u = (u || '').replace(/&amp;/g, '&');
    const m = u.match(/drive\.google\.com\/file\/d\/([^\/?]+)/) || u.match(/drive\.google\.com\/open\?id=([^&]+)/) || u.match(/drive\.google\.com\/uc\?[^&]*id=([^&]+)/);
    return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : u;
  };
  (out.products || []).forEach(row => {
    const u = direct(row.image || '');
    if (!/lh3\.googleusercontent\.com|drive\.google\.com|\.(png|jpe?g|gif|webp|bmp|svg)/i.test(u)) return;
    try {
      const b64 = execSync('curl -sL --max-time 30 ' + JSON.stringify(u), { maxBuffer: 8 * 1024 * 1024 });
      if (b64 && b64.length > 200) {
        const sig = b64.slice(0, 4).toString('hex');
        const ext = sig === '89504e47' ? 'png' : sig.startsWith('ffd8') ? 'jpeg' : sig === '474946' ? 'gif' : sig === '524946' ? 'webp' : 'png';
        row.imageData = 'data:image/' + ext + ';base64,' + b64.toString('base64');
      }
    } catch (e) { /* leave image as the link if download fails */ }
  });
})();

// Embed product videos as base64 data URIs so they play WITHOUT Google sign-in.
// Same server-side download trick as images (curl from lh3 serves public Drive
// files as bytes; private files redirect to sign-in and are skipped gracefully).
// If the Drive files are NOT publicly shared, videoUrl stays as the /file/d/ link
// and the dashboard falls back to an iframe preview (which may require sign-in).
(function embedProductVideos() {
  const { execSync } = require('child_process');
  const direct = u => {
    u = (u || '').replace(/&amp;/g, '&');
    const m = u.match(/drive\.google\.com\/file\/d\/([^\/?]+)/) || u.match(/drive\.google\.com\/open\?id=([^&]+)/) || u.match(/drive\.google\.com\/uc\?[^&]*id=([^&]+)/);
    return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : u;
  };
  (out.products || []).forEach(row => {
    if (!Array.isArray(row.video) || !row.video.length) return;
    row.video.forEach(v => {
      if (!v || !v.url) return;
      const u = direct(v.url);
      if (!/lh3\.googleusercontent\.com|drive\.google\.com|\.(mp4|webm|mov|mkv|avi)/i.test(u)) return;
      try {
        const b64 = execSync('curl -sL --max-time 30 ' + JSON.stringify(u), { maxBuffer: 64 * 1024 * 1024 });
        if (b64 && b64.length > 500) {
          const sig = b64.slice(0, 12).toString('hex');
          // Check for common video container signatures
          const isMp4 = sig.startsWith('000000') && b64.slice(4, 8).toString() === 'ftyp';
          const isWebm = sig.startsWith('1a45') || sig.startsWith('1a4d');
          const isMov = sig.startsWith('000000') && b64.slice(4, 12).toString() === 'moovfree';
          if (isMp4 || isWebm || isMov) {
            v.videoData = 'data:video/mp4;base64,' + b64.toString('base64');
          }
        }
      } catch (e) { /* leave videoUrl as link if download fails */ }
    });
  });
})();

// Manual photos are rendered directly from their Drive URLs in the browser
// (Google serves public files as images to a real browser UA; see extractDriveLinks
// in Parsers4.gs which sets src = uc?export=view and url = /preview viewer).
// No server-side download/embed - it is unreliable from CI runners and bloats
// data.js. The pink "Click here to view document" CTA opens the Drive viewer.

const before = {}; Object.keys(out).forEach(k=>{ if(Array.isArray(out[k])) before[k]=out[k].length; });
restrictToYear(out, DATA_YEAR);
// Scorecards stay full-history (WEEKLY SCORECARD reaches back to January);
// every other dataset is trimmed to on/after DATA_FROM (August).
const scorecardsFull = out.scorecards;
restrictFrom(out, DATA_FROM);
out.scorecards = scorecardsFull;
// Schedule-type datasets capped at DATA_TO (August) so future roster weeks drop.
['teamSchedule', 'otSchedule', 'otRendered', 'breakSchedule'].forEach(k => {
  if (Array.isArray(out[k])) out[k] = out[k].filter(r => rowFrom(r, DATA_FROM) && beforeTo(r, DATA_TO));
});
out.dataYear = DATA_YEAR;
out.dataFrom = DATA_FROM;
out.dataTo = DATA_TO;
console.log('year filter (before -> after):');
Object.keys(before).forEach(k=>{ if(before[k]!==out[k].length) console.log('  '+k+': '+before[k]+' -> '+out[k].length); });
fs.writeFileSync(path.join(__dirname, '..', 'mock-api.json'), JSON.stringify(out));
console.log('wrote mock-api.json');
Object.keys(out).forEach(k => { if (Array.isArray(out[k])) console.log('  ' + k, out[k].length); });
console.log('  officialScorecard.weekly', os.weekly.length, 'monthly', os.monthly.length);
