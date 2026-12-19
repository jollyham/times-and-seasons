'use strict';
/* Times and Seasons — document scanning, entirely on-device.
   Passport: reads the two machine-readable lines (MRZ) with Tesseract and
   validates them with the ICAO check digits.
   Driver's license: decodes the PDF417 barcode on the back (AAMVA format).
   Photos are never stored or uploaded. */

(function (global) {
  const base = () => new URL('vendor/', document.baseURI).href;

  /* ---------------- shared helpers ---------------- */
  const loaded = {};
  function loadScript(src) {
    return loaded[src] ||= new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = res;
      s.onerror = () => { delete loaded[src]; rej(new Error('Could not load the scanner. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
  }

  async function fileToCanvas(file, maxSide = 2200) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Could not open that photo.')); img.src = url; });
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function rotate(src, deg) {
    if (!deg) return src;
    const c = document.createElement('canvas');
    const swap = deg === 90 || deg === 270;
    c.width = swap ? src.height : src.width;
    c.height = swap ? src.width : src.height;
    const g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2);
    g.rotate(deg * Math.PI / 180);
    g.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }

  // Crop a vertical band (fractions of height) and convert to high-contrast grayscale.
  function band(src, top, bottom) {
    const y = Math.round(src.height * top), h = Math.round(src.height * (bottom - top));
    const c = document.createElement('canvas');
    c.width = src.width; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, y, src.width, h, 0, 0, src.width, h);
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
    let lo = 255, hi = 0;
    const lum = new Uint8ClampedArray(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      lum[j] = v; if (v < lo) lo = v; if (v > hi) hi = v;
    }
    const span = Math.max(1, hi - lo);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const v = ((lum[j] - lo) / span) * 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(im, 0, 0);
    return c;
  }

  const pad = n => String(n).padStart(2, '0');
  function validDate(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  /* ---------------- passport (MRZ, ICAO 9303 TD3) ---------------- */
  const CH = c => c === '<' ? 0 : c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.charCodeAt(0) - 55;
  const checkDigit = s => String([...s].reduce((sum, c, i) => sum + CH(c) * [7, 3, 1][i % 3], 0) % 10);
  const TO_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6', A: '4' };
  const TO_ALPHA = { 0: 'O', 1: 'I', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 8: 'B' };
  const digits = s => s.replace(/[A-Z]/g, c => TO_DIGIT[c] || c);
  const alphas = s => s.replace(/[0-9]/g, c => TO_ALPHA[c] || c);

  function yymmdd(s, future) {
    const yy = +s.slice(0, 2), mm = +s.slice(2, 4), dd = +s.slice(4, 6);
    const now = new Date().getFullYear();
    let y = 2000 + yy;
    if (future ? y > now + 30 : y > now) y -= 100;
    return validDate(y, mm, dd) ? `${y}-${pad(mm)}-${pad(dd)}` : null;
  }

  // Line 2: number(9) ck nat(3) dob(6) ck sex exp(6) ck optional(14) ck ck
  // Anchored on the nationality field rather than the line start, so a dropped
  // or extra character at the left edge doesn't shift everything. Only the
  // expiry (and its check digit) is required; other fields are kept only when
  // their own check digits pass.
  function parseMrzLine2(raw) {
    const s = raw.toUpperCase().replace(/[^A-Z0-9<]/g, '');
    if (s.length < 22) return null;
    for (let i = 6; i <= Math.min(14, s.length - 18); i++) {
      const nat = alphas(s.slice(i, i + 3));
      if (!/^[A-Z<]{3}$/.test(nat) || nat === '<<<') continue;
      const sex = s[i + 10];
      if (!/[MFX<]/.test(sex)) continue;
      const exp = digits(s.slice(i + 11, i + 17)), expCk = digits(s[i + 17]);
      if (!/^\d{6}$/.test(exp) || checkDigit(exp) !== expCk) continue;
      const expiry = yymmdd(exp, true);
      if (!expiry) continue;

      const dob = digits(s.slice(i + 3, i + 9));
      const birth = /^\d{6}$/.test(dob) && checkDigit(dob) === digits(s[i + 9]) ? yymmdd(dob, false) : null;

      let number = '', numberVerified = false;
      if (i >= 10) {
        const raw9 = s.slice(i - 10, i - 1), ck = digits(s[i - 1]);
        for (const cand of [raw9, digits(raw9)]) {
          if (checkDigit(cand) === ck) { number = cand.replace(/</g, ''); numberVerified = true; break; }
        }
      }
      return { number, numberVerified, nationality: nat.replace(/</g, ''), birth, expiry, sex: sex === '<' ? '' : sex };
    }
    return null;
  }

  function parseMrzLine1(raw) {
    const s = raw.toUpperCase().replace(/[^A-Z0-9<]/g, '');
    const i = s.indexOf('P');
    if (i < 0 || i > 2) return null;
    const t = s.slice(i);
    if (t.length < 10) return null;
    const issuer = alphas(t.slice(2, 5)).replace(/</g, '');
    const [sur = '', given = ''] = alphas(t.slice(5)).split(/<<+/);
    const clean = x => x.replace(/<+/g, ' ').trim();
    return { issuer, surname: clean(sur), given: clean(given) };
  }

  function findMrz(text) {
    const lines = text.split(/\n+/).map(l => l.replace(/\s+/g, ''));
    for (let i = 0; i < lines.length; i++) {
      const l2 = parseMrzLine2(lines[i]);
      if (l2) return { ...l2, ...(i > 0 && parseMrzLine1(lines[i - 1]) || {}) };
    }
    return null;
  }

  let worker = null, idle = null;
  async function getWorker(onProgress) {
    clearTimeout(idle);
    if (worker) return worker;
    onProgress && onProgress('Loading scanner (first time takes a moment)…');
    await loadScript(base() + 'tesseract/tesseract.min.js');
    worker = await global.Tesseract.createWorker('eng', 1, {
      workerPath: base() + 'tesseract/worker.min.js',
      corePath: base() + 'tesseract/',
      langPath: base() + 'tesseract/lang',
      gzip: true,
      cacheMethod: 'write',
    }, { load_system_dawg: '0', load_freq_dawg: '0' });
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<',
      tessedit_pageseg_mode: '6',
      preserve_interword_spaces: '0',
    });
    return worker;
  }
  function releaseLater() {
    clearTimeout(idle);
    idle = setTimeout(() => { worker && worker.terminate(); worker = null; }, 90000);
  }

  async function scanPassport(file, onProgress) {
    const src = await fileToCanvas(file);
    const w = await getWorker(onProgress);
    // Most likely first: photo page upright with MRZ at the bottom.
    const attempts = [
      [0, 0.55, 1], [0, 0.35, 1], [0, 0, 1],
      [180, 0.55, 1],
      [90, 0.5, 1], [270, 0.5, 1], [90, 0, 1], [270, 0, 1],
    ];
    try {
      for (let i = 0; i < attempts.length; i++) {
        const [deg, top, bottom] = attempts[i];
        onProgress && onProgress(i === 0 ? 'Reading passport…' : 'Looking a little harder…');
        const img = band(rotate(src, deg), top, bottom);
        const { data } = await w.recognize(img);
        const r = findMrz(data.text || '');
        if (r) return r;
      }
    } finally {
      releaseLater();
    }
    throw new Error('Couldn\u2019t find the two lines of <<< text. Lay the passport flat, photo page up, fill the frame, and avoid glare.');
  }

  /* ---------------- driver's license (AAMVA PDF417) ---------------- */
  const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };

  function aamvaDate(s, canada) {
    if (!/^\d{8}$/.test(s || '')) return null;
    let y, m, d;
    if (canada || +s.slice(0, 4) > 1900 && +s.slice(4, 6) <= 12 && +s.slice(0, 2) > 12) { y = +s.slice(0, 4); m = +s.slice(4, 6); d = +s.slice(6, 8); }
    else { m = +s.slice(0, 2); d = +s.slice(2, 4); y = +s.slice(4, 8); }
    return validDate(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }

  function parseAamva(text) {
    text = text.replace(/<(LF|CR|RS|GS|FS)>/g, '\n');
    if (!/DAQ|DBA/.test(text)) return null;
    const f = {};
    for (let line of text.split(/[\n\r\x1e]+/)) {
      // The first element shares its line with the header: "ANSI 6360...DL00410278ZA03190008DLDAQ123".
      if (/ANSI|AAMVA/.test(line) || /^DLD[A-Z]{2}/.test(line)) {
        const hdr = [...line.matchAll(/DL(?=D[A-Z]{2})/g)].pop();
        if (!hdr) continue;
        line = line.slice(hdr.index + 2);
      }
      const m = line.match(/^(D[A-Z]{2})(.*)$/);
      if (m && !(m[1] in f)) f[m[1]] = m[2].trim();
    }
    const canada = f.DCG === 'CAN';
    const expiry = aamvaDate(f.DBA, canada);
    if (!expiry) return null;
    const issued = aamvaDate(f.DBD, canada);
    let years = null;
    if (issued) {
      const yrs = (new Date(expiry) - new Date(issued)) / (365.25 * 86400000);
      if (yrs > 0.5 && yrs < 13) years = Math.round(yrs);
    }
    const state = f.DAJ || '';
    return {
      number: f.DAQ || '',
      expiry, issued, years,
      state,
      issuer: STATES[state] ? `${STATES[state]} DMV` : state,
      surname: f.DCS || '',
      given: f.DAC || f.DCT || '',
    };
  }

  let zxingReady = null;
  function getZxing(onProgress) {
    return zxingReady ||= (async () => {
      onProgress && onProgress('Loading scanner…');
      await loadScript(base() + 'zxing/reader.js');
      const Z = global.ZXingWASM;
      Z.prepareZXingModule({ overrides: { locateFile: (p, prefix) => p.endsWith('.wasm') ? base() + 'zxing/zxing_reader.wasm' : prefix + p }, fireImmediately: true });
      return Z;
    })().catch(e => { zxingReady = null; throw e; });
  }

  async function scanLicense(file, onProgress) {
    const Z = await getZxing(onProgress);
    onProgress && onProgress('Reading barcode…');
    const opts = { formats: ['PDF417'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 1, textMode: 'Plain' };
    for (const side of [2400, 1600, 3600]) {
      const c = await fileToCanvas(file, side);
      const im = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
      const res = await Z.readBarcodes(im, opts);
      const hit = res.find(r => r.isValid && r.text);
      if (hit) {
        const parsed = parseAamva(hit.text);
        if (parsed) return parsed;
        throw new Error('Found a barcode, but it isn\u2019t a driver\u2019s license barcode.');
      }
    }
    throw new Error('Couldn\u2019t read the barcode. Photograph the back of the card so the wide barcode fills most of the frame, in good light.');
  }

  global.Scanner = { scanPassport, scanLicense, _test: { parseMrzLine2, parseMrzLine1, findMrz, parseAamva, checkDigit } };
})(typeof window !== 'undefined' ? window : globalThis);
