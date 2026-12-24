/* Texterkennung für die Zulassungsbescheinigung Teil I. Läuft komplett auf dem Gerät. */
const OCR = (() => {
  const A = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
  /* Fahrgestellnummern enthalten nie I, O oder Q. */
  const fixVin = s => s.toUpperCase().replace(/[OQ]/g, '0').replace(/[IL|]/g, m => m === 'L' ? 'L' : '1');
  const digits = s => s.replace(/[OQD]/gi, '0').replace(/[Il|]/g, '1');

  function findVin(lines) {
    let best = null;
    for (const line of lines) {
      const up = line.toUpperCase().replace(/[^A-Z0-9| ]/g, ' ');
      const cands = [];
      for (const w of up.split(/\s+/)) if (w.length >= 17 && w.length <= 20) cands.push([w, 2]);
      const toks = up.split(/\s+/).filter(Boolean);
      for (let i = 0; i < toks.length; i++) for (let j = i + 2; j <= Math.min(toks.length, i + 5); j++) {
        const w = toks.slice(i, j).join(''); if (w.length === 17) cands.push([w, -2]);
      }
      for (const [w, base] of cands) for (let i = 0; i + 17 <= w.length; i++) {
        const c = fixVin(w.slice(i, i + 17)).replace(/^WWWZZZ/, 'WVWZZZ'); // V wird gern als W gelesen, WWW gibt es nicht
        const nDigits = (c.match(/\d/g) || []).length, nLetters = 17 - nDigits;
        if ([...c].some(x => !A.includes(x)) || nDigits < 5 || nLetters < 3 || !/\d{4}$/.test(c)) continue;
        let score = base + (/^[SVWZTUYXJKLM1-7]/.test(c) ? 1 : 0) + (/\d{6}$/.test(c) ? 2 : 0) + (/^(W|VF|TM|ZF|ZA|JH|JY|KM|KN|SA|VS|UU|YV)/.test(c) ? 1 : 0) - (i > 0 ? .5 : 0);
        if (!best || score > best.score) best = { v: c, score };
      }
    }
    return best && best.v;
  }

  function parse(text) {
    const lines = text.split(/\n/).map(l => l.trim()).filter(Boolean), out = {};
    const vin = findVin(lines); if (vin) out.vin = vin;

    // Feld B: Erstzulassung = frühestes plausibles Datum
    const now = new Date(), dates = [];
    for (const m of text.matchAll(/(?<!\d)([0-3]?\d)\s?[.,]\s?([01]?\d)\s?[.,]\s?((?:19|20)\d{2})(?!\d)/g)) {
      const d = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
      if (Logic.isDate(d) && new Date(d) <= now && +m[3] > 1930) dates.push(d);
    }
    if (dates.length) out.firstReg = dates.sort()[0];

    /* Rechts neben dem Datum stehen 2.1 (HSN, 4 Ziffern) und 2.2 (TSN, 3 Zeichen + 5 bis 6 Ziffern).
       Die winzigen Feldnummern kleben oft vorne am Wert ("210603" = 2.1 + 0603). */
    if (out.firstReg) {
      const [y, m, d] = out.firstReg.split('-');
      for (const hit of text.matchAll(new RegExp(d + '\\s?[.,]\\s?' + m + '\\s?[.,]\\s?' + y, 'g'))) {
        for (const tok of text.slice(hit.index + hit[0].length, hit.index + hit[0].length + 60).split(/\s+/)) {
          const t = tok.toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (!out.hsn) { if (/^(2|21)?[\dO]{4}$/.test(t)) out.hsn = digits(t.slice(-4)); else if (/\d{4}/.test(t)) break; }
          else if (!out.tsn) { const k = t.match(/^.{0,3}?([A-Z0-9]{3})[\dO]{6}$/) || t.match(/^.{0,3}?([A-Z0-9]{3})[\dO]{5}$/); if (k) out.tsn = k[1]; if (t.length > 2) break; }
        }
        if (out.tsn) break;
      }
    }

    // Feld P.2/P.4: Leistung in kW / Drehzahl
    for (const m of text.matchAll(/(?<![\d/])([\dO]{2,5})\s?[/|]\s?([\dO]{3,5})(?![\d/])/g)) {
      const kw = +digits(m[1]), rpm = +digits(m[2]);
      if (kw >= 4 && kw <= 900 && rpm >= 1000 && rpm <= 20000) {
        out.ps = Math.round(kw * 1.35962); out.kw = kw;
        // Feld T steht rechts daneben; ein vorangestelltes "T" wird gern als 7 gelesen
        const t = text.slice(m.index + m[0].length).match(/^\s*\D{0,3}(\d{2,4})(?!\d)/);
        if (t) { let n = +t[1]; if (n > 420 && /^[71]/.test(t[1])) n = +t[1].slice(1); if (n >= 45 && n <= 420) out.vmax = n; }
        break;
      }
    }
    // Feld T und G über ihre Kürzel, falls lesbar
    if (!out.vmax) { const m = text.match(/\bT\s+0?(\d{2,3})\b(?!\s?[/.])/); if (m && +m[1] >= 45 && +m[1] <= 420) out.vmax = +m[1]; }
    const g = text.match(/(?:^|\s)G[\s|:]+0{0,2}(\d{3,4})(?:\s?-\s?0{0,2}\d{3,4})?\b/m);
    if (g && +g[1] >= 80 && +g[1] <= 4500) out.weight = +g[1];

    // Sonst über die Nachbarn: 18 Länge, 19 Breite, 20 Höhe, danach G
    if (!out.weight) for (const l of lines) {
      const n = l.split(/\s+/).map(x => x.replace(/\D/g, '')).filter(x => x.length >= 3 && x.length <= 6), k = i => +n[i].slice(-4);
      for (let i = 0; i + 3 < n.length; i++) if (k(i) >= 1500 && k(i) <= 6500 && k(i + 1) >= 500 && k(i + 1) <= 2200 && k(i + 2) >= 800 && k(i + 2) <= 2300) {
        const w = k(i + 3); if (w >= (k(i) >= 3000 ? 500 : 80) && w <= 4500) { out.weight = w; break; }
      }
      if (out.weight) break;
    }

    // Feld 15.1: Reifengröße
    const t = text.match(/\b(\d{2,3})\s?\/\s?(\d{2,3})\s?-?\s?(?:(ZR|R|B)\s?-?|-)\s?(\d{2})\s*(\(?\d{2,3}\s?[A-Z]\)?)?/);
    if (t && +t[1] >= 60 && +t[1] <= 355 && +t[2] >= 25 && +t[2] <= 100) out.tireSize = t[1] + '/' + t[2] + ' ' + (t[3] || '-') + (t[3] ? '' : ' ') + t[4] + (t[5] ? ' ' + t[5].replace(/\s/g, '') : '');
    return out;
  }

  /* Bild drehen, auf brauchbare Größe bringen und Sicherheitsmuster/Schatten ausgleichen */
  async function prepare(blob, rot, clean) {
    const bmp = await createImageBitmap(blob);
    const side = Math.max(bmp.width, bmp.height), k = side > 3000 ? 3000 / side : side < 1600 ? Math.min(2, 1600 / side) : 1;
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k), q = rot % 180 !== 0;
    const c = document.createElement('canvas'); c.width = q ? h : w; c.height = q ? w : h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(bmp, -w / 2, -h / 2, w, h); x.setTransform(1, 0, 0, 1, 0, 0);
    bmp.close();
    if (!clean) return c;
    const s = document.createElement('canvas'); s.width = Math.ceil(c.width / 40); s.height = Math.ceil(c.height / 40);
    const sx = s.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(c, 0, 0, s.width, s.height);
    const b = document.createElement('canvas'); b.width = c.width; b.height = c.height;
    const bx = b.getContext('2d', { willReadFrequently: true }); bx.imageSmoothingQuality = 'high'; bx.drawImage(s, 0, 0, b.width, b.height);
    const im = x.getImageData(0, 0, c.width, c.height), bg = bx.getImageData(0, 0, c.width, c.height).data, d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, m = bg[i] * .3 + bg[i + 1] * .59 + bg[i + 2] * .11;
      let v = l / Math.max(m, 30); v = (v - .45) / .42 * 255;
      d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    x.putImageData(im, 0, 0);
    return c;
  }

  let lib;
  const load = () => lib || (lib = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'vendor/tesseract.min.js'; s.onload = ok;
    s.onerror = () => { lib = null; no(new Error('Texterkennung konnte nicht geladen werden')); }; document.head.append(s);
  }));

  /* blobs: Bilder des Fahrzeugscheins. onStep(text, anteil) meldet den Fortschritt. */
  async function run(blobs, onStep, isCancelled = () => false) {
    onStep('Texterkennung wird geladen', 0);
    await load();
    const base = new URL('vendor/', document.baseURI).href;
    let pass = 0; const PASSES = [[false, '4'], [true, '11'], [false, '11']], total = blobs.length * PASSES.length;
    const worker = await Tesseract.createWorker('deu', 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base, workerBlobURL: false,
      logger: m => { if (m.status === 'recognizing text') onStep('Text wird gelesen', Math.min(.98, (pass + m.progress) / total)); }
    });
    const read = async (blob, rot, [clean, mode]) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      return parse((await worker.recognize(await prepare(blob, rot, clean))).data.text);
    };
    const found = {};
    try {
      for (const [n, blob] of blobs.entries()) {
        // Ausrichtung finden: die Drehung, in der am meisten erkannt wird
        let rot = 0, first = {};
        for (const r of [0, 90, 270, 180]) {
          if (isCancelled()) return null;
          pass = n * PASSES.length;
          const x = await read(blob, r, PASSES[0]);
          if (Object.keys(x).length > Object.keys(first).length) { first = x; rot = r; }
          if (Object.keys(first).length >= 3) break;
        }
        // Drei Durchgänge, je Feld gewinnt der häufigste Wert
        const all = [first];
        for (let k = 1; k < PASSES.length; k++) {
          if (isCancelled()) return null;
          pass = n * PASSES.length + k; all.push(await read(blob, rot, PASSES[k]));
        }
        for (const k of ['vin', 'firstReg', 'hsn', 'tsn', 'kw', 'vmax', 'weight', 'tireSize']) {
          if (k in found) continue;
          const vals = all.map(x => x[k]).filter(x => x != null); if (!vals.length) continue;
          const count = x => vals.filter(y => y === x).length;
          found[k] = vals.reduce((a, b) => count(b) > count(a) ? b : a);
        }
      }
      if (found.kw) found.ps = Math.round(found.kw * 1.35962);
    } finally { worker.terminate(); }
    return found;
  }
  return { run, parse };
})();
