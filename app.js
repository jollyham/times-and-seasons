'use strict';
/* Times and Seasons — renewals and deadlines with reminders that come early. */

// Don't run inside another site's frame.
if (typeof window !== 'undefined' && window.top !== window.self) { document.documentElement.hidden = true; throw new Error('framed'); }

const APP_VERSION = '1.3.0';

/* safety:start */
// Nothing read from storage, a backup or the data repo is trusted to have the right shape.
// Good items come back as the very same object, so loading never rewrites or re-syncs them.
const UNITS = ['day', 'week', 'month', 'year'];
const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const isDate = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isText = x => typeof x === 'string' || (typeof x === 'number' && isFinite(x));

function cleanSpan(s, min, fallback) {
  if (isObj(s) && UNITS.includes(s.unit)) {
    if (Number.isInteger(s.n) && s.n >= min && s.n <= 100000) return s;
    if (typeof s.n === 'string' && /^\d{1,5}$/.test(s.n) && +s.n >= min) return { ...s, n: +s.n };
  }
  return fallback;
}

function cleanItem(it) {
  if (!isObj(it) || typeof it.id !== 'string' || !it.id) return null;
  if (it.deleted) return it;
  const bad = {};
  if (typeof it.name !== 'string') bad.name = isText(it.name) ? String(it.name) : 'Unnamed item';
  if (typeof it.category !== 'string') bad.category = 'other';
  if (it.due !== undefined && it.due !== null && it.due !== '' && !isDate(it.due)) bad.due = null;
  if (it.repeat) { const r = cleanSpan(it.repeat, 1, null); if (r !== it.repeat) bad.repeat = r; }
  const warn = cleanSpan(it.warn, 0, { n: 1, unit: 'month' });
  if (warn !== it.warn) bad.warn = warn;
  if (it.details !== undefined && it.details !== null) {
    const d = isObj(it.details) ? Object.entries(it.details).filter(([, v]) => isText(v)) : [];
    if (!isObj(it.details) || d.length !== Object.keys(it.details).length) bad.details = Object.fromEntries(d);
  }
  if (it.history !== undefined) {
    const h = Array.isArray(it.history) ? it.history.filter(x => isObj(x) && isDate(x.on) && (!x.due || isDate(x.due)) && (x.cost === undefined || isText(x.cost))) : [];
    if (!Array.isArray(it.history) || h.length !== it.history.length) bad.history = h;
  }
  for (const k of ['created', 'updated']) if (it[k] !== undefined && typeof it[k] !== 'string') bad[k] = '';
  return Object.keys(bad).length ? { ...it, ...bad } : it;
}

const cleanItems = list => (Array.isArray(list) ? list : []).map(cleanItem).filter(Boolean);
/* safety:end */

// Public half of the Web Push signing key; the private half is a secret in the data repo.
const VAPID_PUBLIC = 'BNtTFZQXas0eEWmwaQFBmhMrnq4gJUSIKrujWWi9aU7ahPQ-Mb7_tmRVe3LCd0a5u2P2D-387voqtWP0B_EcqsQ';

/* =========================================================
   Icons
   ========================================================= */
const S = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const ICONS = {
  documents: S('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.8 16c.6-1.3 1.6-2 2.7-2s2.1.7 2.7 2"/><path d="M14 10h4.5M14 13.5h3"/>'),
  vehicle: S('<path d="M4.5 16.5v-4l1.7-4.4A2 2 0 0 1 8.1 6.8h7.8a2 2 0 0 1 1.9 1.3l1.7 4.4v4"/><path d="M3.5 12.5h17v4a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/><path d="M7 15h.01M17 15h.01" stroke-width="2.6"/><path d="M6 17.5v1.2M18 17.5v1.2"/>'),
  insurance: S('<path d="M12 3.2 19 6v5.2c0 4.3-2.9 8-7 9.6-4.1-1.6-7-5.3-7-9.6V6z"/><path d="m9 12 2 2 4-4"/>'),
  money: S('<rect x="2.8" y="6" width="18.4" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.2 9.2h.01M17.8 14.8h.01" stroke-width="2.6"/>'),
  health: S('<path d="M12 20s-7.2-4.4-7.2-10A4.1 4.1 0 0 1 12 7.3 4.1 4.1 0 0 1 19.2 10c0 5.6-7.2 10-7.2 10z"/><path d="M8.6 12.5h2l1-1.8 1.6 3.4 1-1.6h1.4"/>'),
  home: S('<path d="M4 11 12 4.5l8 6.5"/><path d="M6 9.5V19a1 1 0 0 0 1 1h3.5v-5h3v5H17a1 1 0 0 0 1-1V9.5"/>'),
  pets: S('<circle cx="6.5" cy="10.5" r="1.7"/><circle cx="9.8" cy="6.5" r="1.7"/><circle cx="14.2" cy="6.5" r="1.7"/><circle cx="17.5" cy="10.5" r="1.7"/><path d="M12 11.8c-2.6 0-4.6 2.6-4.6 4.7 0 1.5 1.2 2.6 2.6 2.6.8 0 1.3-.4 2-.4s1.2.4 2 .4c1.4 0 2.6-1.1 2.6-2.6 0-2.1-2-4.7-4.6-4.7z"/>'),
  other: S('<path d="M12 3.6l2.5 5.1 5.6.8-4 4 1 5.6L12 16.4l-5.1 2.7 1-5.6-4-4 5.6-.8z"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>', 'stroke-width="2.4"'),
  gear: S('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  search: S('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', 'stroke-width="2.2"'),
  chev: S('<path d="m9 6 6 6-6 6"/>', 'stroke-width="2.4"'),
  check: S('<path d="m5 12.5 4.5 4.5L19 7.5"/>', 'stroke-width="3"'),
  x: S('<path d="M6 6l12 12M18 6 6 18"/>', 'stroke-width="2.4"'),
  sync: S('<path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v3.5h3.5"/><path d="M4 13a8 8 0 0 0 14.6 4.5M20 20v-3.5h-3.5"/>'),
  cloudOk: S('<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.4 7.5z"/><path d="m9.5 13.5 2 2 3.5-3.5"/>'),
  cloudErr: S('<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.4 7.5z"/><path d="M12 10.5v3M12 16h.01"/>'),
  phone: S('<path d="M6.6 3.5h2.5l1.4 4-2 1.4a11 11 0 0 0 5.6 5.6l1.4-2 4 1.4v2.5A2 2 0 0 1 17.4 18 14.5 14.5 0 0 1 4.6 5.6 2 2 0 0 1 6.6 3.5z"/>'),
  link: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  copy: S('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>'),
  camera: S('<path d="M4 8.5A2 2 0 0 1 6 6.5h1.8l1.4-2h5.6l1.4 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><circle cx="12" cy="12.5" r="3.4"/>'),
  barcode: S('<path d="M4 7V5.5A1.5 1.5 0 0 1 5.5 4H7M17 4h1.5A1.5 1.5 0 0 1 20 5.5V7M20 17v1.5a1.5 1.5 0 0 1-1.5 1.5H17M7 20H5.5A1.5 1.5 0 0 1 4 18.5V17"/><path d="M7.5 8v8M10 8v8M13 8v8M16.5 8v8" stroke-width="1.6"/>'),
  list: S('<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" stroke-width="2.8"/>'),
  hourglass: S('<path d="M7 3.5h10M7 20.5h10"/><path d="M8 3.5v3.2a4 4 0 0 0 1.6 3.2L12 12l2.4-2.1A4 4 0 0 0 16 6.7V3.5"/><path d="M8 20.5v-3.2a4 4 0 0 1 1.6-3.2L12 12l2.4 2.1a4 4 0 0 1 1.6 3.2v3.2"/>'),
};

/* =========================================================
   Categories, statuses, starter list
   ========================================================= */
const CATEGORIES = [
  { id: 'documents', label: 'Documents', color: '#0a84ff' },
  { id: 'vehicle', label: 'Vehicle', color: '#ff9f0a' },
  { id: 'insurance', label: 'Insurance', color: '#30b0c7' },
  { id: 'money', label: 'Money', color: '#30c75e' },
  { id: 'health', label: 'Health', color: '#ff375f' },
  { id: 'home', label: 'Home', color: '#d4a20a' },
  { id: 'pets', label: 'Pets', color: '#a463f2' },
  { id: 'other', label: 'Other', color: '#8e8e93' },
];
const CAT = Object.fromEntries(CATEGORIES.map(c => [c.id, c]));

const STATUSES = {
  nodate: { label: 'Needs a date', short: 'No date' },
  overdue: { label: 'Overdue', short: 'Overdue' },
  act: { label: 'Act now', short: 'Act now' },
  soon: { label: 'Coming up', short: 'Soon' },
  ok: { label: 'All set', short: 'All set' },
  archived: { label: 'Done', short: 'Done' },
};
const GROUP_ORDER = ['nodate', 'overdue', 'act', 'soon', 'ok', 'archived'];
const SOON_DAYS = 60; // "Coming up" = the reminder window opens within this many days

const y = n => ({ n, unit: 'year' });
const m = n => ({ n, unit: 'month' });
const w = n => ({ n, unit: 'week' });
const STARTER = [
  { name: 'Passport', category: 'documents', repeat: y(10), warn: m(9), hint: 'Many countries require 6+ months of validity to enter' },
  { name: "Driver's license", category: 'documents', repeat: y(4), warn: m(2), hint: 'Renewal interval varies by state — adjust' },
  { name: 'Global Entry / TSA PreCheck', category: 'documents', repeat: y(5), warn: m(6), hint: 'Global Entry can be renewed up to a year early' },
  { name: 'Professional license / certification', category: 'documents', repeat: y(2), warn: m(3), hint: 'Leave time for continuing-ed credits' },
  { name: 'Vehicle registration', category: 'vehicle', repeat: y(1), warn: m(1) },
  { name: 'Vehicle inspection / emissions', category: 'vehicle', repeat: y(1), warn: m(1), hint: 'Required in some states' },
  { name: 'Auto insurance', category: 'insurance', repeat: m(6), warn: m(1), hint: 'Time to compare rates before it renews' },
  { name: 'Home / renters insurance', category: 'insurance', repeat: y(1), warn: m(1) },
  { name: 'Health insurance open enrollment', category: 'insurance', repeat: y(1), warn: w(3), hint: 'Usually opens in November' },
  { name: 'Life / umbrella policy', category: 'insurance', repeat: y(1), warn: m(1) },
  { name: 'Tax filing', category: 'money', repeat: y(1), warn: w(6), hint: 'Federal deadline is usually April 15' },
  { name: 'Estimated quarterly taxes', category: 'money', repeat: m(3), warn: w(2), hint: 'If you are self-employed' },
  { name: 'FSA / HSA spend-down', category: 'money', repeat: y(1), warn: m(2), hint: 'Use-it-or-lose-it deadline' },
  { name: 'Credit report check', category: 'money', repeat: m(4), warn: w(1), hint: 'Rotate between the three bureaus' },
  { name: 'Annual subscriptions / domains', category: 'money', repeat: y(1), warn: w(2), hint: 'Cancel or keep before it auto-renews' },
  { name: 'Physical', category: 'health', repeat: y(1), warn: m(1) },
  { name: 'Dental cleaning', category: 'health', repeat: m(6), warn: w(3) },
  { name: 'Eye exam / contacts prescription', category: 'health', repeat: y(1), warn: m(1) },
  { name: 'Tetanus booster', category: 'health', repeat: y(10), warn: m(1) },
  { name: 'Pet rabies vaccine / license', category: 'pets', repeat: y(1), warn: m(1) },
];

/* =========================================================
   Dates (all dates are local YYYY-MM-DD strings)
   ========================================================= */
const pad = n => String(n).padStart(2, '0');
const toStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [Y, M, D] = s.split('-').map(Number); return new Date(Y, M - 1, D); };
const todayStr = () => toStr(new Date());
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

function addInterval(s, n, unit) {
  const d = parse(s);
  if (unit === 'day') d.setDate(d.getDate() + n);
  else if (unit === 'week') d.setDate(d.getDate() + 7 * n);
  else {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + (unit === 'year' ? 12 * n : n));
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return toStr(d);
}

const fmtDate = (s, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => parse(s).toLocaleDateString(undefined, opts);
const fmtLong = s => fmtDate(s, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' });

function span(days) {
  const a = Math.abs(days);
  if (a < 14) return `${a} day${a === 1 ? '' : 's'}`;
  if (a < 60) { const n = Math.round(a / 7); return `${n} week${n === 1 ? '' : 's'}`; }
  if (a < 548) { const n = Math.round(a / 30.44); return `${n} month${n === 1 ? '' : 's'}`; }
  const n = Math.round(a / 365.25 * 2) / 2;
  return `${n} year${n === 1 ? '' : 's'}`;
}
function spanShort(days) {
  const a = Math.abs(days);
  if (a < 14) return `${a}d`;
  if (a < 60) return `${Math.round(a / 7)}w`;
  if (a < 548) return `${Math.round(a / 30.44)}mo`;
  return `${Math.round(a / 365.25 * 2) / 2}y`;
}
function relText(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return days > 0 ? `in ${span(days)}` : `${span(days)} ago`;
}
function relShort(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return days > 0 ? `in ${spanShort(days)}` : `${spanShort(days)} late`;
}
const unitLabel = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;
function repeatText(r) {
  if (!r) return "Doesn't repeat";
  if (r.n === 1) return `Every ${r.unit}`;
  return `Every ${unitLabel(r.n, r.unit)}`;
}

/* =========================================================
   Item logic
   ========================================================= */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const nowIso = () => new Date().toISOString();

function newItem(fields) {
  const t = nowIso();
  return {
    id: uid(), name: '', category: 'other', due: null,
    repeat: null, warn: { n: 1, unit: 'month' },
    details: {}, history: [], archived: false,
    created: t, updated: t,
    ...fields,
  };
}

const warnStart = it => addInterval(it.due, -it.warn.n, it.warn.unit);

function statusOf(it, today = todayStr()) {
  if (it.archived) return 'archived';
  if (!it.due) return 'nodate';
  if (it.due < today) return 'overdue';
  const ws = warnStart(it);
  if (today >= ws) return 'act';
  if (daysBetween(today, ws) <= SOON_DAYS) return 'soon';
  return 'ok';
}

/* =========================================================
   Storage + state
   ========================================================= */
const LS = {
  get(k, fallback) { try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  del(k) { localStorage.removeItem(k); },
};

const state = {
  items: cleanItems(LS.get('lt.items', [])),           // includes tombstones { id, deleted: true, updated }
  filter: { status: null, category: 'all', q: '' },
  sync: LS.get('lt.sync', null),           // { owner, repo, path, token, sha, lastSync }
  syncState: 'off',
};

const live = () => state.items.filter(i => !i.deleted);
const byId = id => state.items.find(i => i.id === id && !i.deleted);

function save() {
  LS.set('lt.items', state.items);
  render();
  Sync.schedule();
}
function upsert(item) {
  item.updated = nowIso();
  const i = state.items.findIndex(x => x.id === item.id);
  if (i >= 0) state.items[i] = item; else state.items.push(item);
  save();
}
function removeItem(id) {
  const i = state.items.findIndex(x => x.id === id);
  if (i >= 0) state.items[i] = { id, deleted: true, updated: nowIso() };
  save();
}

/* =========================================================
   GitHub sync
   ========================================================= */
const Sync = {
  timer: null, running: false, again: false,

  enabled() { return !!(state.sync && state.sync.token && state.sync.owner && state.sync.repo); },

  url() {
    const s = state.sync;
    return `https://api.github.com/repos/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.repo)}/contents/${s.path.split('/').map(encodeURIComponent).join('/')}`;
  },

  headers() {
    return {
      Authorization: `Bearer ${state.sync.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
  },

  setState(s, msg) {
    state.syncState = s;
    state.syncMsg = msg || '';
    renderSyncBtn();
  },

  schedule(delay = 1200) {
    if (!this.enabled()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), delay);
  },

  async fetchRemote() {
    const res = await fetch(this.url() + `?ref=${encodeURIComponent(state.sync.branch || 'main')}&t=${Date.now()}`, { headers: this.headers(), cache: 'no-store' });
    if (res.status === 404) {
      // Either the file doesn't exist yet, or the repo/branch can't be seen.
      return { items: [], sha: null, missing: true };
    }
    if (!res.ok) throw await this.err(res);
    const j = await res.json();
    const text = b64decode(j.content || '');
    let data = { items: [] };
    if (text.trim()) data = JSON.parse(text);
    return { items: cleanItems(data.items), sha: j.sha, data };
  },

  async putRemote(items, sha) {
    const body = {
      message: `Update items (${new Date().toLocaleString()})`,
      content: b64encode(JSON.stringify({ app: 'times-and-seasons', version: 1, updated: nowIso(), items }, null, 2) + '\n'),
      branch: state.sync.branch || 'main',
    };
    if (sha) body.sha = sha;
    const res = await fetch(this.url(), { method: 'PUT', headers: { ...this.headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 409 || res.status === 422) return { conflict: true, status: res.status, detail: await res.text() };
    if (!res.ok) throw await this.err(res);
    const j = await res.json();
    return { sha: j.content.sha };
  },

  async err(res) {
    let msg = `GitHub error ${res.status}`;
    try { const j = await res.json(); if (j.message) msg += `: ${j.message}`; } catch {}
    if (res.status === 401) msg = 'GitHub rejected the token (expired or revoked?)';
    if (res.status === 403) msg = 'Token lacks permission for this repo (needs Contents: read & write)';
    const e = new Error(msg); e.status = res.status; return e;
  },

  async run() {
    if (!this.enabled()) return;
    if (this.running) { this.again = true; return; }
    if (!navigator.onLine) { this.setState('error', 'Offline — changes will sync when you reconnect'); return; }
    this.running = true;
    this.setState('syncing');
    try {
      await this.test(state.sync);
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await this.fetchRemote();
        const merged = mergeItems(state.items, remote.items);
        const remoteJson = stable(remote.items);
        const mergedJson = stable(merged);
        let sha = remote.sha;
        if (mergedJson !== remoteJson || remote.missing) {
          const put = await this.putRemote(merged, remote.sha);
          if (put.conflict) {
            // 422 with no sha usually means the file appeared meanwhile; 409 = stale sha. Re-read and retry.
            if (attempt === 3) throw new Error('Could not save — the file kept changing. Try again.');
            continue;
          }
          sha = put.sha;
        }
        // Re-merge with anything edited locally while we were talking to GitHub.
        state.items = mergeItems(state.items, merged);
        LS.set('lt.items', state.items);
        state.sync.sha = sha;
        state.sync.lastSync = nowIso();
        LS.set('lt.sync', state.sync);
        render();
        this.setState('ok');
        break;
      }
    } catch (e) {
      console.error(e);
      this.setState('error', e.message || String(e));
    } finally {
      this.running = false;
      if (this.again) { this.again = false; this.schedule(200); }
    }
  },

  async test(cfg) {
    // Validate repo access before saving settings.
    const h = { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    const res = await fetch(`https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`, { headers: h, cache: 'no-store' });
    if (res.status === 401) throw new Error('GitHub rejected the token.');
    if (res.status === 404) throw new Error(`Can't see ${cfg.owner}/${cfg.repo}. Check the names and that the token has access to this repo.`);
    if (!res.ok) throw new Error(`GitHub error ${res.status}`);
    const repo = await res.json();
    if (repo.private !== true) throw new Error('That repo is public. Use a private repo so your items stay private.');
    if (repo.permissions && !repo.permissions.push) throw new Error('This token can read the repo but not write to it. Give it Contents: Read and write.');
    return repo;
  },
};

// Last-write-wins per item, tombstones included. Drops tombstones older than 180 days.
function mergeItems(a, b) {
  const map = new Map();
  for (const it of [...a, ...b]) {
    const cur = map.get(it.id);
    if (!cur || (it.updated || '') > (cur.updated || '')) map.set(it.id, it);
  }
  const cutoff = new Date(Date.now() - 180 * 86400000).toISOString();
  return [...map.values()]
    .filter(it => !(it.deleted && it.updated < cutoff))
    .sort((x, y2) => (x.created || x.updated || '').localeCompare(y2.created || y2.updated || '') || x.id.localeCompare(y2.id));
}
const stable = items => JSON.stringify([...items].sort((a, b) => a.id.localeCompare(b.id)));

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/* =========================================================
   Rendering helpers
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

function catIcon(catId, cls = 'ico') {
  const c = CAT[catId] || CAT.other;
  return `<span class="${cls}" style="--c:${c.color}">${ICONS[c.id] || ICONS.other}</span>`;
}

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), ms);
}

/* =========================================================
   Main view
   ========================================================= */
function render() {
  const today = todayStr();
  const items = live();
  const withStatus = items.map(it => ({ it, st: statusOf(it, today) }));

  renderSubtitle(withStatus, today);
  renderSummary(withStatus);
  renderChips(items);
  renderList(withStatus, today);
}

function renderSubtitle(ws, today) {
  const sub = $('#subtitle');
  const dateTxt = parse(today).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const over = ws.filter(x => x.st === 'overdue').length;
  const act = ws.filter(x => x.st === 'act').length;
  let msg = '';
  if (ws.length) {
    if (over) msg = ` · ${over} overdue`;
    else if (act) msg = ` · ${act} to handle`;
    else msg = ' · Nothing needs you';
  }
  sub.textContent = dateTxt + msg;
}

function renderSummary(ws) {
  const counts = { overdue: 0, act: 0, soon: 0, ok: 0 };
  ws.forEach(x => { if (x.st in counts) counts[x.st]++; });
  const tiles = [
    ['overdue', 'Overdue', 'var(--overdue)'],
    ['act', 'Act now', 'var(--act)'],
    ['soon', 'Soon', 'var(--soon)'],
    ['ok', 'All set', 'var(--ok)'],
  ];
  $('#summary').classList.toggle('hidden', !ws.length);
  $('#summary').innerHTML = tiles.map(([k, label, c]) => `
    <button class="glass tile ${counts[k] ? '' : 'zero'} ${state.filter.status === k ? 'on' : ''}" data-status="${k}" style="--c:${c}">
      <span class="dot"></span>
      <div class="n">${counts[k]}</div>
      <div class="l">${label}</div>
    </button>`).join('');
}

function renderChips(items) {
  const used = new Set(items.map(i => i.category));
  const cats = CATEGORIES.filter(c => used.has(c.id));
  if (state.filter.category !== 'all' && !used.has(state.filter.category)) state.filter.category = 'all';
  const chips = [`<button class="glass chip ${state.filter.category === 'all' ? 'on' : ''}" data-cat="all">All</button>`]
    .concat(cats.map(c => `<button class="glass chip ${state.filter.category === c.id ? 'on' : ''}" data-cat="${c.id}" style="--c:${c.color}">${ICONS[c.id]}${c.label}</button>`));
  $('#chips').innerHTML = chips.join('');
  $('#chips').classList.toggle('hidden', cats.length < 2);
}

function renderList(ws, today) {
  const list = $('#list');
  if (!ws.length) {
    list.innerHTML = `
      <div class="glass welcome">
        <span class="ico art" style="--c:#0a84ff;border-radius:22px">${ICONS.hourglass}</span>
        <h2>Never miss a renewal</h2>
        <p>Track passports, registrations, policies and more — with reminders that arrive early enough to act.</p>
        <button class="btn btn-primary" data-act="starter">${ICONS.list}Start from a list</button>
        <button class="btn btn-secondary" data-act="add">Add your own</button>
      </div>`;
    return;
  }

  const q = state.filter.q.trim().toLowerCase();
  let rows = ws.filter(({ it, st }) => {
    if (state.filter.status && st !== state.filter.status) return false;
    if (state.filter.category !== 'all' && it.category !== state.filter.category) return false;
    if (q) {
      const hay = [it.name, CAT[it.category]?.label, it.details?.provider, it.details?.number, it.details?.notes].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!rows.length) {
    list.innerHTML = `<div class="empty-note">${q ? `No results for “${esc(state.filter.q)}”` : 'Nothing here.'}</div>`;
    return;
  }

  const groups = {};
  rows.forEach(r => (groups[r.st] ||= []).push(r));
  list.innerHTML = GROUP_ORDER.filter(g => groups[g]).map(g => {
    const items = groups[g].sort((a, b) => g === 'nodate' || g === 'archived'
      ? a.it.name.localeCompare(b.it.name)
      : a.it.due.localeCompare(b.it.due));
    return `
      <section class="group st-${g}">
        <h2 class="group-h"><span class="gdot"></span>${STATUSES[g].label}<span class="cnt">${items.length}</span></h2>
        <div class="glass card">${items.map(({ it, st }) => rowHtml(it, st, today)).join('')}</div>
      </section>`;
  }).join('');
}

function rowHtml(it, st, today) {
  const cat = CAT[it.category] || CAT.other;
  const subParts = [cat.label];
  if (it.details?.provider) subParts.push(it.details.provider);
  let rel, date;
  if (st === 'nodate') { rel = 'Set date'; date = repeatText(it.repeat); }
  else if (st === 'archived') { rel = 'Done'; date = it.history?.[0] ? fmtDate(it.history[0].on) : ''; }
  else { const d = daysBetween(today, it.due); rel = relShort(d); date = fmtDate(it.due); }
  return `
    <button class="row st-${st}" data-id="${esc(it.id)}">
      ${catIcon(it.category)}
      <span class="main-col"><span class="name">${esc(it.name)}</span><span class="sub">${esc(subParts.join(' · '))}</span></span>
      <span class="when"><span class="rel">${esc(rel)}</span><span class="date">${esc(date)}</span></span>
      <span class="chev">${ICONS.chev}</span>
    </button>`;
}

function renderSyncBtn() {
  const b = $('#syncBtn');
  const s = Sync.enabled() ? state.syncState : 'off';
  b.dataset.state = s;
  b.innerHTML = s === 'syncing' ? ICONS.sync : s === 'error' ? ICONS.cloudErr : ICONS.cloudOk;
  b.setAttribute('aria-label', s === 'error' ? `Sync problem: ${state.syncMsg}` : s === 'syncing' ? 'Syncing' : 'Synced');
}

/* =========================================================
   Sheets
   ========================================================= */
const sheetStack = [];

function openSheet({ title = '', left, right, body, tall = false, onClose }) {
  const wrap = el(`
    <div class="sheet-wrap">
      <div class="scrim"></div>
      <div class="sheet ${tall ? 'tall' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="grabber"></div>
        <div class="sheet-head"><div class="l"></div><h3>${esc(title)}</h3><div class="r"></div></div>
        <div class="sheet-body"></div>
      </div>
    </div>`);
  const sheet = $('.sheet', wrap);
  const api = {
    wrap, sheet, body: $('.sheet-body', wrap),
    close() {
      const i = sheetStack.indexOf(api);
      if (i < 0) return;
      sheetStack.splice(i, 1);
      wrap.classList.remove('open');
      sheetStack[sheetStack.length - 1]?.wrap.classList.remove('behind');
      setTimeout(() => wrap.remove(), 450);
      document.body.classList.toggle('sheet-open', sheetStack.length > 0);
      onClose && onClose();
    },
    setTitle(t) { $('h3', wrap).textContent = t; },
  };

  const mkBtn = (cfg, slot) => {
    if (!cfg) return;
    const b = el(`<button class="hbtn ${cfg.primary ? 'prim' : ''} ${cfg.icon ? 'round' : ''}" aria-label="${esc(cfg.label || '')}">${cfg.icon ? ICONS[cfg.icon] : esc(cfg.label)}</button>`);
    b.addEventListener('click', () => cfg.onClick ? cfg.onClick(api, b) : api.close());
    $(slot, wrap).appendChild(b);
    api[slot === '.l' ? 'leftBtn' : 'rightBtn'] = b;
  };
  mkBtn(left === undefined ? { icon: 'x', label: 'Close' } : left, '.l');
  mkBtn(right, '.r');

  if (typeof body === 'string') api.body.innerHTML = body; else if (body) api.body.appendChild(body);

  $('.scrim', wrap).addEventListener('click', () => api.close());
  enableDrag(api);

  sheetStack[sheetStack.length - 1]?.wrap.classList.add('behind');
  sheetStack.push(api);
  $('#sheets').appendChild(wrap);
  document.body.classList.add('sheet-open');
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return api;
}

function enableDrag(api) {
  const { sheet } = api;
  let startY = null, dy = 0, fromBody = false;
  const start = (e) => {
    const t = e.touches ? e.touches[0] : e;
    fromBody = api.body.contains(e.target);
    if (fromBody && api.body.scrollTop > 0) return;
    if (e.target.closest('input, textarea, select, .hbtn')) return;
    startY = t.clientY; dy = 0;
  };
  const move = (e) => {
    if (startY == null) return;
    const t = e.touches ? e.touches[0] : e;
    dy = t.clientY - startY;
    if (dy <= 0) { if (fromBody) startY = null; dy = 0; sheet.style.transform = ''; return; }
    if (fromBody && api.body.scrollTop > 0) { startY = null; return; }
    sheet.classList.add('dragging');
    sheet.style.transform = `translateY(${dy}px)`;
    if (e.cancelable) e.preventDefault();
  };
  const end = () => {
    if (startY == null) return;
    sheet.classList.remove('dragging');
    sheet.style.transform = '';
    if (dy > 110) api.close();
    startY = null; dy = 0;
  };
  sheet.addEventListener('touchstart', start, { passive: true });
  sheet.addEventListener('touchmove', move, { passive: false });
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

/* =========================================================
   Detail sheet
   ========================================================= */
function openDetail(id) {
  const it = byId(id);
  if (!it) return;
  const sh = openSheet({
    title: '',
    right: { label: 'Edit', onClick: () => openEdit(it.id, () => refreshDetail()) },
    tall: true,
  });
  function refreshDetail() {
    const cur = byId(id);
    if (!cur) { sh.close(); return; }
    sh.body.innerHTML = detailHtml(cur);
    bindDetail(cur);
  }
  function bindDetail(cur) {
    $('[data-act="renew"]', sh.body)?.addEventListener('click', () => openRenew(cur.id, refreshDetail));
    $('[data-act="setdate"]', sh.body)?.addEventListener('click', () => openEdit(cur.id, refreshDetail, 'due'));
    $('[data-act="unarchive"]', sh.body)?.addEventListener('click', () => { cur.archived = false; upsert(cur); refreshDetail(); });
    $$('[data-copy]', sh.body).forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast('Copy failed'); }
    }));
    $$('[data-undo]', sh.body).forEach(b => b.addEventListener('click', () => undoRenewal(cur.id, refreshDetail)));
  }
  refreshDetail();
}

function detailHtml(it) {
  const today = todayStr();
  const st = statusOf(it, today);
  const cat = CAT[it.category] || CAT.other;
  let hero = '';
  if (st === 'nodate') {
    hero = `<div class="big" style="font-size:24px">No date yet</div>`;
  } else if (st === 'archived') {
    hero = `<div class="big" style="font-size:28px">Done</div><div class="hdate">${it.history?.[0] ? 'Completed ' + esc(fmtLong(it.history[0].on)) : ''}</div>`;
  } else {
    const d = daysBetween(today, it.due);
    const big = d === 0 ? 'Due today' : d > 0 ? `in ${span(d)}` : `${span(d)} overdue`;
    const ws = warnStart(it);
    let meter = '';
    if (it.repeat) {
      const prev = addInterval(it.due, -it.repeat.n, it.repeat.unit);
      const total = Math.max(1, daysBetween(prev, it.due));
      const pct = Math.max(0, Math.min(100, (daysBetween(prev, today) / total) * 100));
      meter = `<div class="meter"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="meter-l"><span>${esc(fmtDate(prev, { month: 'short', year: 'numeric' }))}</span><span>${esc(fmtDate(it.due, { month: 'short', year: 'numeric' }))}</span></div>`;
    }
    const remind = st === 'ok' || st === 'soon'
      ? `Reminders start ${esc(fmtDate(ws))}`
      : `Reminders started ${esc(fmtDate(ws))}`;
    hero = `<div class="big">${esc(big)}</div><div class="hdate">${esc(fmtLong(it.due))}</div>
      <div class="pill">${esc(STATUSES[st].label)}</div>${meter}
      <div class="hdate" style="margin-top:12px;font-size:13.5px">${remind}</div>`;
  }

  const action = st === 'nodate'
    ? `<button class="btn btn-primary" data-act="setdate">Set due date</button>`
    : st === 'archived'
      ? `<button class="btn btn-secondary" data-act="unarchive">Move back to active</button>`
      : `<button class="btn btn-primary" data-act="renew">${ICONS.check}${it.repeat ? 'Mark as renewed' : 'Mark as done'}</button>`;

  const d = it.details || {};
  const info = [];
  if (d.provider) info.push(`<div class="frow"><span class="k">Issuer</span><span class="v">${esc(d.provider)}</span></div>`);
  if (d.number) info.push(`<div class="frow tap" data-copy="${esc(d.number)}"><span class="k">Number</span><span class="v mono">${esc(d.number)}</span><span class="ri">${ICONS.copy}</span></div>`);
  if (d.phone) info.push(`<div class="frow"><span class="k">Phone</span><a class="v" href="tel:${esc(d.phone.replace(/[^\d+]/g, ''))}">${esc(d.phone)}</a><span class="ri">${ICONS.phone}</span></div>`);
  if (d.link) {
    const href = /^https?:\/\//i.test(d.link) ? d.link : 'https://' + d.link;
    let host = d.link; try { host = new URL(href).hostname.replace(/^www\./, ''); } catch {}
    info.push(`<div class="frow"><span class="k">Website</span><a class="v" href="${esc(href)}" target="_blank" rel="noopener">${esc(host)}</a><span class="ri">${ICONS.link}</span></div>`);
  }
  if (d.cost) info.push(`<div class="frow"><span class="k">Cost</span><span class="v">${esc(money(d.cost))}</span></div>`);
  if (d.notes) info.push(`<div class="frow full"><span class="v" style="text-align:left;white-space:pre-wrap;color:var(--text)">${esc(d.notes)}</span></div>`);

  const sched = `
    <div class="frow"><span class="k">Repeats</span><span class="v">${esc(repeatText(it.repeat))}</span></div>
    <div class="frow"><span class="k">Remind me</span><span class="v">${esc(unitLabel(it.warn.n, it.warn.unit))} before</span></div>`;

  const hist = (it.history || []).map((h, i) => `
    <div class="frow hist">
      <span class="v">${esc(fmtDate(h.on))}${h.due ? `<div style="font-size:13px;color:var(--text-2)">for ${esc(fmtDate(h.due))} due date</div>` : ''}</span>
      ${h.cost ? `<span class="c">${esc(money(h.cost))}</span>` : ''}
      ${i === 0 ? `<button class="hbtn" style="height:30px;font-size:14px" data-undo>Undo</button>` : ''}
    </div>`).join('');

  return `
    <div class="hero st-${st}">
      ${catIcon(it.category)}
      <h2>${esc(it.name)}</h2>
      <div class="hsub">${esc(cat.label)}</div>
      ${hero}
    </div>
    <div style="margin-bottom:22px">${action}</div>
    <div class="flabel">Schedule</div>
    <div class="fgroup">${sched}</div>
    ${info.length ? `<div class="flabel">Details</div><div class="fgroup">${info.join('')}</div>` : ''}
    ${hist ? `<div class="flabel">History</div><div class="fgroup">${hist}</div>` : ''}
  `;
}

function money(v) {
  const n = Number(String(v).replace(/[^\d.]/g, ''));
  if (!isFinite(n) || String(v).trim() === '') return String(v);
  return n.toLocaleString(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: n % 1 ? 2 : 0 });
}

function undoRenewal(id, after) {
  const it = byId(id);
  if (!it?.history?.length) return;
  const h = it.history.shift();
  if (h.due) it.due = h.due;
  it.archived = false;
  upsert(it);
  toast('Renewal undone');
  after && after();
}

/* =========================================================
   Add / edit sheet
   ========================================================= */
function unitOptions(sel, units = ['day', 'week', 'month', 'year']) {
  return units.map(u => `<option value="${u}" ${u === sel ? 'selected' : ''}>${u}s</option>`).join('');
}

function openEdit(id, after, focus, prefill) {
  const existing = id ? byId(id) : null;
  const it = existing ? structuredClone(existing) : newItem({ category: state.filter.category !== 'all' ? state.filter.category : 'documents', repeat: { n: 1, unit: 'year' } });
  if (prefill) {
    const { details: pd, ...rest } = prefill;
    Object.assign(it, rest);
    it.details = { ...it.details, ...pd };
  }
  const d = it.details || {};
  const form = el(`
    <form autocomplete="off">
      ${existing || prefill ? '' : `
      <div class="scan-row">
        <button type="button" class="glass scan-btn" data-scan="passport">${ICONS.camera}<span>Scan passport</span></button>
        <button type="button" class="glass scan-btn" data-scan="license">${ICONS.barcode}<span>Scan license</span></button>
      </div>
      <p class="fnote" style="margin:-6px 6px 18px">Fills in the expiry date and number. For a license, photograph the barcode on the back. Photos are read on this phone and never saved.</p>`}
      <div class="fgroup">
        <div class="frow full"><input name="name" placeholder="Name (e.g. Passport)" value="${esc(it.name)}" required maxlength="80" style="font-size:18px;font-weight:600"></div>
        <div class="frow"><label>Category</label>
          <select name="category">${CATEGORIES.map(c => `<option value="${c.id}" ${c.id === it.category ? 'selected' : ''}>${c.label}</option>`).join('')}</select>
        </div>
      </div>

      <div class="flabel">When</div>
      <div class="fgroup">
        <div class="frow"><label>Due / expires</label><input type="date" name="due" value="${esc(it.due || '')}"></div>
        <div class="frow"><label>Repeats</label>
          <div class="pair">
            <input class="num" name="repeatN" type="number" inputmode="numeric" min="1" max="99" value="${esc(it.repeat ? it.repeat.n : 1)}">
            <select name="repeatUnit"><option value="none" ${!it.repeat ? 'selected' : ''}>never</option>${unitOptions(it.repeat?.unit, ['week', 'month', 'year'])}</select>
          </div>
        </div>
        <div class="frow"><label>Remind me</label>
          <div class="pair">
            <input class="num" name="warnN" type="number" inputmode="numeric" min="0" max="99" value="${esc(it.warn.n)}">
            <select name="warnUnit">${unitOptions(it.warn.unit)}</select>
            <span style="color:var(--text-2)">before</span>
          </div>
        </div>
      </div>
      <p class="fnote">Reminders begin this far ahead of the due date and repeat until you mark it renewed.</p>

      <div class="flabel">Details</div>
      <div class="fgroup">
        <div class="frow"><label>Issuer</label><input name="provider" placeholder="e.g. State of PA" value="${esc(d.provider || '')}"></div>
        <div class="frow"><label>Number</label><input name="number" placeholder="Policy / doc #" value="${esc(d.number || '')}" autocapitalize="characters" spellcheck="false"></div>
        <div class="frow"><label>Phone</label><input name="phone" type="tel" placeholder="Optional" value="${esc(d.phone || '')}"></div>
        <div class="frow"><label>Website</label><input name="link" type="url" inputmode="url" placeholder="Renewal page" value="${esc(d.link || '')}" autocapitalize="off" spellcheck="false"></div>
        <div class="frow"><label>Cost</label><input name="cost" inputmode="decimal" placeholder="$0" value="${esc(d.cost || '')}"></div>
        <div class="frow full"><textarea name="notes" placeholder="Notes — what to bring, where to go…">${esc(d.notes || '')}</textarea></div>
      </div>
      ${existing ? `<button type="button" class="btn btn-danger" data-act="delete">Delete</button>` : ''}
    </form>`);

  const syncRepeatUi = () => { form.repeatN.style.visibility = form.repeatUnit.value === 'none' ? 'hidden' : ''; };
  form.repeatUnit.addEventListener('change', syncRepeatUi);
  syncRepeatUi();

  const sh = openSheet({
    title: existing ? 'Edit' : 'New Item',
    left: { label: 'Cancel' },
    right: { label: existing ? 'Done' : 'Add', primary: true, onClick: () => submit() },
    body: form, tall: true,
  });
  const nameInput = form.name;
  const updateBtn = () => { sh.rightBtn.disabled = !nameInput.value.trim(); };
  nameInput.addEventListener('input', updateBtn); updateBtn();

  form.addEventListener('submit', e => { e.preventDefault(); submit(); });
  $$('[data-scan]', form).forEach(b => b.addEventListener('click', () => {
    const kind = b.dataset.scan;
    startScan(kind, r => {
      const pre = scanPrefill(kind, r);
      const match = live().find(i => kind === 'passport' ? /passport/i.test(i.name) : /driver|licen[cs]e/i.test(i.name));
      sh.close();
      if (match) {
        // Update the existing item instead of making a duplicate.
        const { name, category, ...upd } = pre;
        if (match.details?.provider) delete upd.details.provider;
        openEdit(match.id, after, null, upd);
        toast(`Updating your ${match.name}. Check it, then tap Done`, 3500);
      } else {
        openEdit(null, after, null, pre);
        toast('Check the details, then tap Add', 3000);
      }
    });
  }));
  if (prefill) $$('input[name="due"], input[name="number"]', form).forEach(i => i.closest('.frow').classList.add('filled'));
  $('[data-act="delete"]', form)?.addEventListener('click', () => {
    if (!confirm(`Delete “${it.name}”?`)) return;
    removeItem(it.id);
    sh.close();
    sheetStack[sheetStack.length - 1]?.close();
    toast('Deleted');
  });

  if (focus === 'due') setTimeout(() => form.due.focus(), 450);
  else if (!existing && !prefill) setTimeout(() => nameInput.focus(), 450);

  function submit() {
    const f = form;
    const name = f.name.value.trim();
    if (!name) return;
    const clampN = (v, min) => Math.max(min, Math.min(99, parseInt(v, 10) || min));
    it.name = name;
    it.category = f.category.value;
    it.due = f.due.value || null;
    it.repeat = f.repeatUnit.value === 'none' ? null : { n: clampN(f.repeatN.value, 1), unit: f.repeatUnit.value };
    it.warn = { n: clampN(f.warnN.value, 0), unit: f.warnUnit.value };
    const details = {};
    for (const k of ['provider', 'number', 'phone', 'link', 'cost', 'notes']) { const v = f[k].value.trim(); if (v) details[k] = v; }
    it.details = details;
    if (it.due && it.archived && it.due >= todayStr()) it.archived = false;
    upsert(it);
    sh.close();
    toast(existing ? 'Saved' : 'Added');
    after && after(it);
  }
}

/* =========================================================
   Scanning (scan.js loads on first use)
   ========================================================= */
function loadScanner() {
  return loadScanner.p ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'scan.js';
    s.onload = () => res(window.Scanner);
    s.onerror = () => { loadScanner.p = null; rej(new Error('Could not load the scanner. Are you online?')); };
    document.head.appendChild(s);
  });
}

// Opens the camera / photo picker (must run inside a tap), then reads the photo.
function startScan(kind, onResult) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.style.display = 'none';
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.parentNode && input.parentNode.removeChild(input);
    if (!file) return;
    const body = el(`<div class="scanning"><div class="spinner"></div><p>Preparing…</p><span>${kind === 'passport' ? 'Reading the two lines of &lt;&lt;&lt; text at the bottom of the photo page' : 'Reading the barcode on the back of the card'}</span></div>`);
    const sh = openSheet({ title: kind === 'passport' ? 'Scanning passport' : 'Scanning license', left: null, body });
    const say = t => { $('p', body).textContent = t; };
    try {
      const S = await loadScanner();
      const r = kind === 'passport' ? await S.scanPassport(file, say) : await S.scanLicense(file, say);
      sh.close();
      onResult(r);
    } catch (err) {
      console.error(err);
      sh.close();
      toast(err.message || 'Scan failed', 5500);
    }
  }, { once: true });
  input.click();
}

function scanPrefill(kind, r) {
  if (kind === 'passport') {
    const issuer = r.nationality === 'USA' || r.issuer === 'USA' ? 'U.S. Department of State' : (r.issuer || r.nationality || '');
    return { name: 'Passport', category: 'documents', due: r.expiry, repeat: { n: 10, unit: 'year' }, warn: { n: 9, unit: 'month' }, details: { ...(issuer ? { provider: issuer } : {}), ...(r.number ? { number: r.number } : {}) } };
  }
  return { name: "Driver's license", category: 'documents', due: r.expiry, repeat: { n: r.years || 4, unit: 'year' }, warn: { n: 2, unit: 'month' }, details: { ...(r.issuer ? { provider: r.issuer } : {}), ...(r.number ? { number: r.number } : {}) } };
}

/* =========================================================
   Renew sheet
   ========================================================= */
function openRenew(id, after) {
  const it = byId(id);
  if (!it) return;
  const next = it.repeat ? addInterval(it.due, it.repeat.n, it.repeat.unit) : '';
  const scanKind = /passport/i.test(it.name) ? 'passport' : /driver|licen[cs]e/i.test(it.name) ? 'license' : null;
  let scanned = null;
  const form = el(`
    <form>
      <div class="fgroup">
        <div class="frow"><label>Completed</label><input type="date" name="on" value="${todayStr()}" required></div>
        <div class="frow"><label>Cost</label><input name="cost" inputmode="decimal" placeholder="Optional" value="${esc(it.details?.cost || '')}"></div>
      </div>
      <div class="flabel">${it.repeat ? 'Next due date' : 'Next due date (optional)'}</div>
      <div class="fgroup">
        <div class="frow"><label>New expiry</label><input type="date" name="next" value="${esc(next)}"></div>
      </div>
      ${scanKind ? `<button type="button" class="glass scan-btn wide" data-scan="${scanKind}" style="margin:-6px 0 18px">${ICONS[scanKind === 'passport' ? 'camera' : 'barcode']}<span>Scan the new ${scanKind === 'passport' ? 'passport' : 'license'}</span></button>` : ''}
      <p class="fnote">${it.repeat
        ? `Pre-filled ${esc(repeatText(it.repeat).toLowerCase())} after the last due date. If the new card or document shows a different date, use that.`
        : 'This doesn\u2019t repeat. Leave the date empty and it moves to Done.'}</p>
      <button class="btn btn-primary" type="submit">${ICONS.check}Save</button>
    </form>`);
  const sh = openSheet({ title: it.repeat ? 'Mark as renewed' : 'Mark as done', left: { label: 'Cancel' }, body: form });
  $('[data-scan]', form)?.addEventListener('click', () => startScan(scanKind, r => {
    scanned = r;
    form.next.value = r.expiry;
    const row = form.next.closest('.frow');
    row.classList.remove('filled'); void row.offsetWidth; row.classList.add('filled');
    toast(`New expiry: ${fmtDate(r.expiry)}`);
  }));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const cost = form.cost.value.trim();
    if (scanned?.number && form.next.value === scanned.expiry) it.details = { ...it.details, number: scanned.number };
    it.history = [{ on: form.on.value || todayStr(), due: it.due, ...(cost ? { cost } : {}) }, ...(it.history || [])];
    if (cost) it.details = { ...it.details, cost };
    const nx = form.next.value;
    if (nx) { it.due = nx; it.archived = false; } else { it.archived = true; }
    upsert(it);
    sh.close();
    toast(nx ? `Next due ${fmtDate(nx)}` : 'Marked done');
    after && after();
  });
}

/* =========================================================
   Starter list sheet
   ========================================================= */
function openStarter() {
  const have = new Set(live().map(i => i.name.toLowerCase()));
  const byCat = CATEGORIES.map(c => ({ c, items: STARTER.filter(s => s.category === c.id) })).filter(g => g.items.length);
  const form = el(`
    <form>
      <p class="fnote" style="margin:0 4px 18px">Pick what applies. You'll add your actual dates next — each one shows as <b>Needs a date</b> until you do. Intervals and reminder times are typical defaults you can change.</p>
      ${byCat.map(({ c, items }) => `
        <div class="flabel">${c.label}</div>
        <div class="fgroup">
          ${items.map((s, i) => {
            const owned = have.has(s.name.toLowerCase());
            return `
            <label class="frow check">
              ${catIcon(s.category)}
              <span class="txt"><div class="t1">${esc(s.name)}</div><div class="t2">${esc(repeatText(s.repeat))} · remind ${esc(unitLabel(s.warn.n, s.warn.unit))} ahead${s.hint ? ' · ' + esc(s.hint) : ''}</div></span>
              <input type="checkbox" name="s" value="${STARTER.indexOf(s)}" ${owned ? 'checked disabled' : ''}>
              <span class="box">${ICONS.check}</span>
            </label>`;
          }).join('')}
        </div>`).join('')}
      <div class="sticky-foot"><button class="btn btn-primary" type="submit" disabled>Add items</button></div>
    </form>`);
  const sh = openSheet({ title: 'Starter List', left: { label: 'Cancel' }, body: form, tall: true });
  const btn = $('button[type="submit"]', form);
  const update = () => {
    const n = $$('input[name="s"]:checked:not(:disabled)', form).length;
    btn.disabled = !n;
    btn.textContent = n ? `Add ${n} item${n === 1 ? '' : 's'}` : 'Add items';
  };
  form.addEventListener('change', update);
  form.addEventListener('submit', e => {
    e.preventDefault();
    const picks = $$('input[name="s"]:checked:not(:disabled)', form).map(i => STARTER[+i.value]);
    const base = Date.now();
    picks.forEach((s, i) => {
      const t = new Date(base + i).toISOString();
      state.items.push(newItem({ name: s.name, category: s.category, repeat: { ...s.repeat }, warn: { ...s.warn }, created: t, updated: t }));
    });
    save();
    sh.close();
    toast(`Added ${picks.length} — now add their dates`);
  });
}

/* =========================================================
   Settings sheet
   ========================================================= */
function openSettings() {
  const sh = openSheet({ title: 'Settings', left: { label: 'Done' }, tall: true });
  const draw = () => { sh.body.innerHTML = settingsHtml(); bind(); };

  function settingsHtml() {
    const s = state.sync;
    const syncBlock = Sync.enabled() ? `
      <div class="flabel">Sync</div>
      <div class="fgroup">
        <div class="frow"><span class="k">Repository</span><span class="v mono">${esc(s.owner)}/${esc(s.repo)}</span></div>
        <div class="frow"><span class="k">Status</span><span class="v" style="color:${state.syncState === 'error' ? 'var(--overdue)' : 'var(--text-2)'}">${
          state.syncState === 'error' ? esc(state.syncMsg) : state.syncState === 'syncing' ? 'Syncing…' : s.lastSync ? 'Synced ' + esc(timeAgo(s.lastSync)) : 'Not yet synced'}</span></div>
      </div>
      <button class="btn btn-secondary" data-act="syncnow">${ICONS.sync}Sync now</button>
      <button class="btn btn-danger" data-act="disconnect" style="margin-bottom:24px">Disconnect this device</button>
    ` : `
      <div class="flabel">Sync with GitHub</div>
      <form class="fgroup" id="syncForm" autocomplete="off">
        <div class="frow"><label>Owner</label><input name="owner" placeholder="your-username" value="${esc(s?.owner || '')}" autocapitalize="off" spellcheck="false" required></div>
        <div class="frow"><label>Repository</label><input name="repo" placeholder="times-and-seasons-data" value="${esc(s?.repo || 'times-and-seasons-data')}" autocapitalize="off" spellcheck="false" required></div>
        <div class="frow"><label>Token</label><input name="token" type="password" placeholder="github_pat_…" autocapitalize="off" spellcheck="false" required></div>
      </form>
      <p class="fnote">Your items are saved as <span class="mono">items.json</span> in a private repo, so every device you connect sees the same list. Use a fine-grained token limited to that one repo with <b>Contents: Read and write</b>. It is stored only on this device.</p>
      <button class="btn btn-primary" data-act="connect" style="margin-bottom:24px">Connect</button>
    `;
    return `
      ${syncBlock}
      ${notifBlock()}
      <div class="flabel">Data</div>
      <div class="fgroup">
        <button class="frow tap" data-act="starter" style="width:100%"><span class="k">Add from starter list</span><span class="v"></span><span class="chev">${ICONS.chev}</span></button>
        <button class="frow tap" data-act="export" style="width:100%"><span class="k">Export backup</span><span class="v"></span><span class="chev">${ICONS.chev}</span></button>
        <label class="frow tap" style="width:100%"><span class="k">Import backup</span><span class="v"></span><span class="chev">${ICONS.chev}</span><input type="file" accept="application/json,.json" data-act="import" hidden></label>
      </div>
      <p class="fnote">${live().length} item${live().length === 1 ? '' : 's'} on this device.</p>
      <div class="flabel">About</div>
      <div class="fgroup">
        <div class="frow"><span class="k">Version</span><span class="v">${APP_VERSION}</span></div>
        <div class="frow"><span class="k">"Coming up"</span><span class="v">Reminders start within ${SOON_DAYS} days</span></div>
      </div>
    `;
  }

  function notifBlock() {
    let inner;
    if (!Push.supported()) {
      inner = Push.isIOS() && !Push.standalone()
        ? `<p class="fnote" style="margin-top:0">Open Times &amp; Seasons from your Home Screen to turn on notifications. iOS only allows them for Home Screen apps.</p>`
        : `<p class="fnote" style="margin-top:0">This browser doesn't support push notifications.</p>`;
    } else if (!Sync.enabled()) {
      inner = `<p class="fnote" style="margin-top:0">Connect sync above first. Reminders are sent each morning from your data repo.</p>`;
    } else if (Push.on()) {
      inner = `
        <div class="fgroup">
          <div class="frow"><span class="k">This ${esc(Push.deviceName())}</span><span class="v" style="color:var(--ok);font-weight:600">On</span></div>
        </div>
        <p class="fnote">Each morning you'll hear about anything in its reminder window: when the window opens, then every week or two, daily in the last 3 days, and every 3 days once overdue.</p>
        <button class="btn btn-secondary" data-act="pushtest">Show a sample notification</button>
        <button class="btn btn-danger" data-act="pushoff" style="margin-bottom:24px">Turn off on this ${esc(Push.deviceName())}</button>`;
    } else {
      inner = `
        <p class="fnote" style="margin-top:0">Get a nudge on this ${esc(Push.deviceName())} when something enters its reminder window.</p>
        <button class="btn btn-primary" data-act="pushon" style="margin-bottom:24px">Turn on notifications</button>`;
    }
    return `<div class="flabel">Notifications</div>${inner}`;
  }

  function bind() {
    const on = (act, fn, ev = 'click') => $(`[data-act="${act}"]`, sh.body)?.addEventListener(ev, fn);
    on('pushon', async (e) => {
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Turning on…';
      try { await Push.enable(); toast('Notifications on'); } catch (err) { toast(err.message || String(err), 5000); }
      draw();
    });
    on('pushoff', async (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      try { await Push.disable(); toast('Notifications off'); } catch (err) { toast(err.message || String(err), 5000); }
      draw();
    });
    on('pushtest', async () => {
      const reg = await navigator.serviceWorker.ready;
      const sample = live().filter(i => ['act', 'overdue'].includes(statusOf(i))).sort((a, b) => a.due.localeCompare(b.due))[0];
      const body = sample ? notifBody(sample) : 'This is what a reminder looks like.';
      await reg.showNotification(sample ? sample.name : 'Times and Seasons', { body, tag: 'sample', icon: 'icons/icon-192.png', data: { item: sample?.id } });
    });
    on('connect', async (e) => {
      const f = $('#syncForm', sh.body);
      const cfg = { owner: f.owner.value.trim(), repo: f.repo.value.trim(), token: f.token.value.trim(), path: 'items.json', branch: 'main' };
      if (!cfg.owner || !cfg.repo || !cfg.token) { toast('Fill in all three fields'); return; }
      const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Connecting…';
      try {
        const repo = await Sync.test(cfg);
        cfg.branch = repo.default_branch || 'main';
        state.sync = cfg;
        LS.set('lt.sync', cfg);
        await Sync.run();
        toast(state.syncState === 'error' ? state.syncMsg : `Connected · ${live().length} items`);
      } catch (err) {
        toast(err.message, 4500);
      }
      draw();
    });
    on('syncnow', async () => { await Sync.run(); draw(); toast(state.syncState === 'error' ? state.syncMsg : 'Up to date'); });
    on('disconnect', () => {
      if (!confirm('Disconnect this device? Your items stay here and in GitHub; this just removes the token from this device.')) return;
      state.sync = null; LS.del('lt.sync'); Sync.setState('off'); draw();
    });
    on('starter', () => openStarter());
    on('export', () => {
      const blob = new Blob([JSON.stringify({ app: 'times-and-seasons', version: 1, exported: nowIso(), items: state.items }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `times-and-seasons-${todayStr()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    on('import', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        const items = Array.isArray(data) ? data : data.items;
        if (!Array.isArray(items) || items.some(i => !i.id)) throw new Error('bad');
        state.items = mergeItems(state.items, cleanItems(items));
        save();
        toast(`Imported ${items.filter(i => !i.deleted).length} items`);
        draw();
      } catch { toast('That file isn\u2019t a Times and Seasons backup'); }
    }, 'change');
  }
  draw();
}

/* =========================================================
   Push notifications
   The daily GitHub Action in the data repo reads items.json and
   subscriptions.json, and sends pushes to every registered device.
   ========================================================= */
const Push = {
  supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; },
  standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  deviceId() { let id = LS.get('lt.device', null); if (!id) { id = uid(); LS.set('lt.device', id); } return id; },
  deviceName() {
    const ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    if (/Mac/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows PC';
    return 'Browser';
  },
  on() { return !!LS.get('lt.push', null)?.on && this.supported() && Notification.permission === 'granted'; },

  async enable() {
    // Must be the first await in a tap handler: iOS only asks inside a user gesture.
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications are blocked. Turn them on in iOS Settings → Notifications → Times & Seasons.');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const key = b64urlToBytes(VAPID_PUBLIC);
    if (sub) {
      const cur = sub.options?.applicationServerKey;
      if (cur && !sameBytes(new Uint8Array(cur), key)) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const j = sub.toJSON();
    const device = this.deviceId();
    await this.updateRemote(list => [
      ...list.filter(x => x.device !== device && x.endpoint !== j.endpoint),
      { device, name: this.deviceName(), endpoint: j.endpoint, keys: j.keys, added: nowIso() },
    ], `Turn on notifications (${this.deviceName()})`);
    LS.set('lt.push', { on: true, endpoint: j.endpoint });
  },

  async disable() {
    const device = this.deviceId();
    try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch {}
    await this.updateRemote(list => list.filter(x => x.device !== device), `Turn off notifications (${this.deviceName()})`);
    LS.del('lt.push');
  },

  // Read-modify-write subscriptions.json with retry on conflicting writes.
  async updateRemote(mutate, message) {
    if (!Sync.enabled()) throw new Error('Connect sync first: reminders are sent from your data repo.');
    const s = state.sync;
    const url = `https://api.github.com/repos/${encodeURIComponent(s.owner)}/${encodeURIComponent(s.repo)}/contents/subscriptions.json`;
    await Sync.test(s);
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch(`${url}?ref=${encodeURIComponent(s.branch || 'main')}&t=${Date.now()}`, { headers: Sync.headers(), cache: 'no-store' });
      let list = [], sha;
      if (res.ok) { const j = await res.json(); sha = j.sha; try { list = JSON.parse(b64decode(j.content || '')).devices || []; } catch {} }
      else if (res.status !== 404) throw await Sync.err(res);
      const devices = mutate(list);
      const body = { message, branch: s.branch || 'main', content: b64encode(JSON.stringify({ devices }, null, 2) + '\n'), ...(sha ? { sha } : {}) };
      const put = await fetch(url, { method: 'PUT', headers: { ...Sync.headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (put.ok) return;
      if (put.status !== 409 && put.status !== 422) throw await Sync.err(put);
    }
    throw new Error('Could not save — try again.');
  },
};
function b64urlToBytes(s) {
  const b64 = (s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function timeAgo(iso) {
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  return new Date(iso).toLocaleDateString();
}

/* =========================================================
   Wiring
   ========================================================= */
function init() {
  $('#settingsBtn').innerHTML = ICONS.gear;
  $('#addBtn').innerHTML = ICONS.plus;
  $('.search-ico').innerHTML = ICONS.search;

  $('#addBtn').addEventListener('click', () => openEdit(null));
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#syncBtn').addEventListener('click', () => {
    if (state.syncState === 'error') toast(state.syncMsg, 4000);
    Sync.run();
  });

  $('#summary').addEventListener('click', e => {
    const t = e.target.closest('[data-status]');
    if (!t) return;
    state.filter.status = state.filter.status === t.dataset.status ? null : t.dataset.status;
    render();
  });
  $('#chips').addEventListener('click', e => {
    const t = e.target.closest('[data-cat]');
    if (!t) return;
    state.filter.category = t.dataset.cat;
    render();
  });
  $('#list').addEventListener('click', e => {
    const row = e.target.closest('.row[data-id]');
    if (row) return openDetail(row.dataset.id);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'starter') openStarter();
    if (act === 'add') openEdit(null);
  });
  const search = $('#search');
  search.addEventListener('input', () => { state.filter.q = search.value; render(); });
  search.addEventListener('keydown', e => { if (e.key === 'Enter') search.blur(); });

  const topbar = $('#topbar');
  const onScroll = () => topbar.classList.toggle('show', window.scrollY > 44);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Pull fresh data whenever the app comes back to the foreground.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { render(); Sync.schedule(100); }
  });
  window.addEventListener('online', () => Sync.schedule(100));

  // Re-render at midnight so statuses roll over.
  const scheduleMidnight = () => {
    const n = new Date(); const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5);
    setTimeout(() => { render(); scheduleMidnight(); }, next - n);
  };
  scheduleMidnight();

  if (Sync.enabled()) Sync.setState('ok');
  renderSyncBtn();
  render();
  Sync.schedule(50);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    // A tapped notification while the app is already open.
    navigator.serviceWorker.addEventListener('message', e => { if (e.data?.openItem) openFromNotification(e.data.openItem); });
  }
  // A tapped notification that launched the app.
  const itemParam = new URLSearchParams(location.search).get('item');
  if (itemParam) {
    history.replaceState(null, '', location.pathname);
    openFromNotification(itemParam);
  }
}

function openFromNotification(id) {
  const tryOpen = (n) => {
    if (byId(id)) { while (sheetStack.length) sheetStack[sheetStack.length - 1].close(); openDetail(id); }
    else if (n > 0) setTimeout(() => tryOpen(n - 1), 600); // item may arrive with the first sync
  };
  tryOpen(8);
}

// Same wording as the daily reminder job.
function notifBody(it, today = todayStr()) {
  const d = daysBetween(today, it.due);
  const date = fmtDate(it.due, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  if (d < 0) return `Overdue by ${span(d)} (was due ${date})`;
  if (d === 0) return `Due today`;
  if (d === 1) return `Due tomorrow`;
  return `Due in ${span(d)} — ${date}`;
}

if (typeof document !== 'undefined') init();
if (typeof module !== 'undefined') module.exports = { addInterval, statusOf, daysBetween, mergeItems, relShort, span, warnStart };
