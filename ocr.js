/* Texterkennung für die Zulassungsbescheinigung Teil I. Läuft komplett auf dem Gerät.
   Hauptweg: grau eingedruckte Werte vom grünen Formular trennen, Feld für Feld lesen und nach Lage zuordnen.
   Ersatzweg (z. B. Schwarz-Weiß-Kopien): ganze Seite lesen und nach Mustern suchen. */
const OCR = (() => {
  const A = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
  /* Fahrgestellnummern enthalten nie I, O oder Q. */
  const fixVin = s => s.toUpperCase().replace(/[OQ]/g, '0').replace(/[IL|]/g, m => m === 'L' ? 'L' : '1');
  const digits = s => s.replace(/[OQD]/gi, '0').replace(/[Il|]/g, '1');

  /* Prüfziffer an Stelle 9 (Pflicht in Nordamerika, sonst oft nicht belegt) */
  function checkDigit(v) {
    const val = c => /\d/.test(c) ? +c : 'ABCDEFGH'.includes(c) ? 'ABCDEFGH'.indexOf(c) + 1 : 'JKLMNPR'.includes(c) ? [1, 2, 3, 4, 5, 7, 9]['JKLMNPR'.indexOf(c)] : 'STUVWXYZ'.indexOf(c) + 2;
    const sum = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2].reduce((a, w, i) => a + w * val(v[i]), 0) % 11;
    return v[8] === (sum === 10 ? 'X' : String(sum));
  }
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
      // Ein Zeichen zu viel: weglassen, wenn dann die Prüfziffer stimmt
      for (const [w] of cands.slice()) if (w.length === 18) for (let i = 0; i < 18; i++) { const c = fixVin(w.slice(0, i) + w.slice(i + 1)); if ([...c].every(x => A.includes(x)) && checkDigit(c)) cands.push([c, 1]); }
      for (const [w, base] of cands) for (let i = 0; i + 17 <= w.length; i++) {
        const c = fixVin(w.slice(i, i + 17)).replace(/^WWWZZZ/, 'WVWZZZ'); // V wird gern als W gelesen, WWW gibt es nicht
        const nDigits = (c.match(/\d/g) || []).length, nLetters = 17 - nDigits;
        if ([...c].some(x => !A.includes(x)) || nDigits < 5 || nLetters < 3 || !/\d{4}$/.test(c)) continue;
        let score = base + (/^[SVWZTUYXJKLM1-7]/.test(c) ? 1 : 0) + (/\d{6}$/.test(c) ? 2 : 0) + (/^(W|VF|TM|ZF|ZA|JH|JY|KM|KN|SA|VS|UU|YV|538|LB|MD|RF|TR)/.test(c) ? 1 : 0) - (i > 0 ? .5 : 0);
        if (w.length === 17) score += 2;
        if (checkDigit(c)) score += 3;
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
    const lead = dates.find(d => { const [y, m, t] = d.split('-'); return new RegExp(t + '\\s?[.,]\\s?' + m + '\\s?[.,]\\s?' + y + '\\s+\\S{0,5}?[\\dO]{4}\\s').test(text); });
    if (lead || new Set(dates).size === 1) out.firstReg = lead || dates[0];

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
      if (kw >= 4 && kw <= 900 && rpm >= 1000 && rpm <= 20000 && !(kw <= 12 && rpm >= 1980 && rpm <= 2060)) {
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

  /* Schritt 1: Nur die eingedruckten Werte übrig lassen. Das Formular ist grün, die Werte sind grau:
     Farbe trennt beides, auch wenn die Schrift auf den Linien sitzt. */
  function inkMap(c) {
    const W = c.width, H = c.height, x = c.getContext('2d', { willReadFrequently: true }), d = x.getImageData(0, 0, W, H).data;
    const S = 8, w = Math.ceil(W / S), h = Math.ceil(H / S), lum = new Float32Array(w * h), grn = new Float32Array(w * h), cnt = new Float32Array(w * h);
    for (let y = 0; y < H; y++) for (let X = 0, i = y * W * 4, r = (y >> 3) * w; X < W; X++, i += 4) {
      const L = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11, k = r + (X >> 3);
      lum[k] += L; grn[k] += (d[i + 1] - (d[i] + d[i + 2]) / 2) / (L + 8); cnt[k]++;
    }
    for (let k = 0; k < w * h; k++) { lum[k] /= cnt[k]; grn[k] /= cnt[k]; }
    // Papierhelligkeit und Grundfärbung der Umgebung
    const pass = (a, r, fn) => { for (const v of [0, 1]) { const o = a.slice(); for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { let s = null, n = 0; for (let t = -r; t <= r; t++) { const xx = v ? X : X + t, yy = v ? y + t : y; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const q = o[yy * w + xx]; s = s === null ? q : fn(s, q); n++; } a[y * w + X] = fn === add ? s / n : s; } } };
    const add = (a, b) => a + b;
    pass(lum, 2, Math.max); pass(lum, 3, add); pass(grn, 6, add);
    const ink = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let X = 0, i = y * W * 4, r = (y >> 3) * w; X < W; X++, i += 4) {
      const k = r + (X >> 3), L = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
      const dark = 1 - L / (lum[k] + 1), g = (d[i + 1] - (d[i] + d[i + 2]) / 2) / (L + 8) - grn[k];
      const keep = g < 0 ? 1 : g > .045 ? 0 : 1 - g / .045;
      const v = (dark - .1) * 3.6 * keep; ink[y * W + X] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255;
    }
    return { ink, W, H };
  }

  /* Schritt 2: Zeichen suchen und zu Feldinhalten zusammenfassen */
  function segments({ ink: raw, W, H }) {
    // leicht glätten, damit blasse Zeichen nicht zerfallen
    const ink = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let p = y * W + 1, e = p + W - 2; p < e; p++) ink[p] = (raw[p] * 2 + raw[p - 1] + raw[p + 1] + raw[p - W] + raw[p + W]) / 6;
    const T = 62, seen = new Uint8Array(W * H), st = new Int32Array(W * H), comps = [];
    for (let p0 = 0; p0 < W * H; p0++) {
      if (seen[p0] || ink[p0] < T) continue;
      let n = 0, a = W, b = 0, t = H, u = 0, area = 0; st[n++] = p0; seen[p0] = 1;
      while (n) {
        const p = st[--n], X = p % W, y = (p - X) / W; area++;
        if (X < a) a = X; if (X > b) b = X; if (y < t) t = y; if (y > u) u = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = X + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const q = yy * W + xx; if (!seen[q] && ink[q] >= T) { seen[q] = 1; st[n++] = q; }
        }
      }
      comps.push({ a, b, t, u, area, h: u - t + 1, w: b - a + 1 });
    }
    // Übliche Zeichenhöhe: häufigster Wert unter den zeichenförmigen Flecken
    const hist = new Float32Array(200);
    for (const c of comps) if (c.h >= 11 && c.h < 120 && c.w >= c.h * .12 && c.w <= c.h * 1.6 && c.area > c.h * 2) for (let k = -2; k <= 2; k++) hist[c.h + k] += 1;
    let ch = 0; for (let k = 11; k < 120; k++) if (hist[k] > hist[ch]) ch = k;
    if (!ch) return { segs: [], ch: 0 };
    const main = comps.filter(c => c.h >= ch * .62 && c.h <= ch * 2.2 && c.w <= ch * 14 && c.area > ch * 1.2).sort((p, q) => p.a - q.a);
    const small = comps.filter(c => c.h < ch * .62 && c.area >= ch * .25 && c.w <= ch * 1.2);
    const segs = [];
    for (const c of main) {
      const cy = (c.t + c.u) / 2; let best = null, bd = 1e9;
      for (const s of segs) { const l = s.last, gap = c.a - s.b; if (gap > ch * 1.15 || gap < -ch * .8) continue; const dy = Math.abs(cy - (l.t + l.u) / 2); if (dy < ch * .42 && dy + Math.max(0, gap) * .3 < bd) { bd = dy + Math.max(0, gap) * .3; best = s; } }
      if (best) { best.c.push(c); best.last = c; best.b = Math.max(best.b, c.b); } else segs.push({ c: [c], last: c, a: c.a, b: c.b });
    }
    for (const s of segs) {
      // Grundlinie als Gerade, damit gewölbtes Papier ausgeglichen wird
      let n = 0, sx = 0, sy = 0, xx = 0, xy = 0;
      for (const c of s.c) { const X = (c.a + c.b) / 2, y = (c.t + c.u) / 2; n++; sx += X; sy += y; xx += X * X; xy += X * y; }
      const den = n * xx - sx * sx; s.m = s.b - s.a > ch * 3.4 && n > 2 && den ? Math.max(-.25, Math.min(.25, (n * xy - sx * sy) / den)) : 0; s.k = (sy - s.m * sx) / n;
      // Punkte, Striche und Kommas gehören dazu
      s.a0 = s.a; s.b0 = s.b; // ohne angehängte Striche
      for (const c of small.slice().reverse()) if (c.h > ch * .3 && c.a < s.a && s.a - c.b < ch * .5 && Math.abs((c.t + c.u) / 2 - (s.m * s.a + s.k)) < ch * .5) s.a = s.a0 = c.a;
      for (const c of small) { const X = (c.a + c.b) / 2; if (X > s.a - ch * .6 && X < s.b + ch * 1.6 && Math.abs((c.t + c.u) / 2 - (s.m * X + s.k)) < ch * .75 && c.b > s.b && c.a - s.b < ch * .9) s.b = c.b; }
      s.x = s.a; s.y = s.m * (s.a + s.b) / 2 + s.k; s.w = s.b - s.a + 1; s.n = n;
    }
    return { segs: segs.filter(s => s.w >= ch * .35), ch };
  }

  /* Schritt 3: Feldinhalt gerade ausschneiden und vergrößern */
  function cut({ ink, W, H }, s, ch, core, size = 34) {
    const z = size / ch, pad = Math.round(ch * .5), w = (core ? s.b0 - s.a + 1 : s.w) + 2 * pad, h = Math.round(ch * 1.9);
    const a = document.createElement('canvas'); a.width = w; a.height = h;
    const x = a.getContext('2d'), im = x.createImageData(w, h);
    // blasse Felder kräftiger machen, schwaches Rauschen unterdrücken
    const hist = new Uint32Array(256); let tot = 0;
    for (let X = s.a; X <= s.b0; X++) { const y0 = Math.round(s.m * X + s.k - ch / 2); for (let y = 0; y < ch; y++) { const v = ink[(y0 + y) * W + X]; if (v > 40) { hist[v]++; tot++; } } }
    let pk = 255, acc = 0; while (pk > 60 && (acc += hist[pk]) < tot * .25) pk--;
    for (let X = 0; X < w; X++) { const sx = s.a - pad + X, y0 = Math.round(s.m * sx + s.k - h / 2); for (let y = 0; y < h; y++) { const yy = y0 + y, i = (y * w + X) * 4; const v = sx < 0 || core && sx > s.b0 || sx >= W || yy < 0 || yy >= H ? 0 : ink[yy * W + sx]; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255 - Math.max(0, Math.min(255, (v / pk - .18) * 330)); im.data[i + 3] = 255; } }
    x.putImageData(im, 0, 0);
    const c = document.createElement('canvas'); c.width = Math.round(w * z); c.height = Math.round(h * z) + 16;
    const o = c.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, c.width, c.height); o.imageSmoothingQuality = 'high'; o.drawImage(a, 0, 8, c.width, c.height - 16);
    return c;
  }

  /* Schritt 4: Feldinhalte nach Form und Lage zuordnen. segs: [{ t, x, y, w }], ch = Zeichenhöhe */
  function parseFields(segs, ch, now = new Date()) {
    const L = Logic, out = {};
    // Schieflage der ganzen Seite herausrechnen
    const ms = segs.filter(s => s.w > ch * 6).map(s => s.m).sort((a, b) => a - b), tilt = ms.length ? ms[ms.length >> 1] : 0;
    segs = segs.map(s => ({ ...s, y: s.y - tilt * (s.x + s.w / 2), raw: s }));
    const top = (a, b) => a.y - b.y;
    // Nächster Wert rechts in derselben Zeile
    const right = s => segs.filter(o => o.x > s.x + s.w && Math.abs(o.y - s.y) < ch * 1.05 && /[A-Z0-9]/i.test(o.t + (o.d || ''))).sort((a, b) => a.x - b.x)[0];
    const nt = s => s.d && /\d/.test(s.d) ? s.d : s.t; // Lesart als Zahl
    const num = s => s ? digits(nt(s)).replace(/^[^\d]+/, '') : '';
    const toDate = t => { const m = t.match(/(\d{2})[.,]\s?(\d{2})[.,]\s?((?:19|20)\d{2})/); const d = m && m[3] + '-' + m[2] + '-' + m[1]; return d && L.isDate(d) && new Date(d) <= now ? d : null; };

    // Feld B oben links im Mittelteil, daneben 2.1 (HSN) und 2.2 (TSN)
    const dates = segs.filter(s => toDate(s.t)).sort(top);
    const B = dates.find(s => /^[\dO]{4}$/.test(num(right(s)).trim())) || dates[0];
    if (B) {
      const h = right(B), hsn = h && num(h).trim();
      if (hsn && /^\d{4}$/.test(hsn)) {
        out.firstReg = toDate(B.t); out.hsn = hsn;
        const t = right(h), v = t && t.t.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (v && v.length >= 7 && v.length <= 10) out.tsn = v.replace(/[^0O]/g, '').length >= v.length - 1 ? '000' : v.slice(0, 3);
      } else if (dates.length === 1 || B.y < dates[1].y - ch * 3) out.firstReg = toDate(B.t);
    }
    const vin = findVin(segs.map(s => s.t)); if (vin) out.vin = vin;
    const E = vin && segs.find(s => findVin([s.t]) === vin), mid = B ? B.x : E ? E.x : null;

    // Linker Teil: Kennzeichen und Monat der nächsten HU
    const left = mid == null ? [] : segs.filter(s => s.x + s.w < mid);
    for (const s of left.sort(top)) {
      const p = s.t.toUpperCase().trim().match(/^([A-ZÄÖÜ]{1,3})[\s-]+([A-Z]{1,2})[\s-]*(\d{1,4}[EH]?)$/);
      if (p && !out.plate) out.plate = p[1] + '-' + p[2] + ' ' + p[3];
      const m = s.t.match(/(?:^|\D)(0[1-9]|1[0-2])\s?\/\s?(20\d{2})(?!\d)/);
      if (m && Math.abs(+m[2] - now.getFullYear()) <= 4) out.hu = L.endOfMonth(m[2] + '-' + m[1] + '-01');
    }

    // Rechter Teil: P.2/P.4 ganz oben, rechts daneben T
    const rs = mid == null ? segs : segs.filter(s => s.x > mid + ch * 8);
    const P = rs.filter(s => /^\W{0,2}[\dO]{2,5}(?:[.,]\d)?\s?[\/|]\s?(?:[\dO]{3,5}|\W*)\s*$/.test(nt(s)) && !/^\W*(0[1-9]|1[0-2])\/20\d\d$/.test(nt(s))).sort(top)[0];
    if (P) {
      const kw = Math.round(parseFloat(digits(nt(P)).replace(/^\D+/, '').replace(',', '.')));
      if (kw >= 1 && kw <= 1500) out.kw = kw;
    }
    // 18 Länge / 19 Breite als Anker: darüber P.2 und T, darunter 20 Höhe / G Leermasse
    const val = s => +(num(s).match(/^\d+/) || [0])[0];
    const len = rs.filter(s => val(s) >= 1500 && val(s) <= 6900 && /^\D?\d{4}\D?$/.test(nt(s).trim())).sort(top).find(s => { const w = val(right(s)); return w >= 500 && w <= 2600; });
    let ank = len && { x: len.x, y: len.y, x2: right(len).x }, hgt = null;
    if (!ank) { // Zeile 18/19 unlesbar: Zeile 20/G nehmen und eine Zeile höher rechnen
      hgt = rs.filter(s => val(s) >= 800 && val(s) <= 2300 && /^\D?\d{4}\D?$/.test(nt(s).trim()) && val(right(s)) >= 50).sort(top)[0];
      if (hgt) ank = { x: hgt.x, y: hgt.y - ch * 1.6, x2: right(hgt).x };
    }
    let row = P;
    if (!row && ank) row = rs.filter(s => s.x > ank.x + ch * 6 && s.x < ank.x2 + ch * 1.5 && s.w > ch * 1.2 && s.w < ch * 8 && s.y < ank.y - ch * .7 && s.y > ank.y - ch * 3.2).sort((a, b) => b.y - a.y)[0];
    if (row) {
      const t = [right(row), ank && rs.filter(s => s.x > ank.x2 + ch * 4 && s.y < ank.y - ch * .5 && s.y > ank.y - ch * 5 && /^\W*\d{2,3}\W*$/.test(nt(s))).sort((a, b) => b.y - a.y)[0]]
        .map(s => num(s).match(/^0?(\d{2,3})(?!\d)/)).find(t => t && +t[1] >= 25 && +t[1] <= 450);
      if (t) out.vmax = +t[1];
      if (out.kw == null) out.power = row.raw; // steht da, war aber nicht als Zahl lesbar ("40/---")
    }
    // Feld Q (nur Motorräder): Leistung je kg, dient als Gegenprobe
    const q = rs.map(s => s.t.trim().match(/^[0OÖ][.,](\d{2})$/)).find(Boolean); if (q) out.q = +q[1] / 100;
    if (len) hgt = segs.filter(s => Math.abs(s.x - len.x) < ch * 1.6 && s.y > len.y + ch * .8 && s.y < len.y + ch * 2.6 && val(s) >= 500).sort(top)[0];
    if (hgt) {
      const g = num(right(hgt)).match(/^0{0,2}(\d{2,4})(?!\d)/);
      if (g && +g[1] >= 50 && +g[1] <= 5000) out.weight = +g[1];
    }

    // 15.1 und 15.2: Bereifung vorn und hinten
    const tires = [];
    for (const s of segs.slice().sort(top)) {
      const m = s.t.toUpperCase().replace(/7T(?=\d)|T7(?=\d)/g, '7').replace(/^\W*(\d{3})7(\d{2})(?=\s?-?\s?Z?R)/, '$1/$2').replace(/(R\s?-?\s?)([\dIL|T]{2})(?![\dA-Z])/, (_, a, b) => a + b.replace(/[IL|]/g, '1').replace('T', '7')).match(/(\d{2,3})\s?\/\s?(\d{2,3})\s?-?\s?(ZR|R|B|-)?\s?-?\s?(\d{2})(?!\d)(.*)$/);
      if (!m || +m[1] < 60 || +m[1] > 355 || +m[2] < 25 || +m[2] > 100 || +m[4] < 8 || +m[4] > 24) continue;
      const n = right(s), ix = (m[5] + ' ' + (n && n.x - s.x - s.w < ch * 2 ? n.t.toUpperCase() : '')).match(/(\d{2,3})\s?([A-Z])\b/);
      tires.push(m[1] + '/' + m[2] + ' ' + (m[3] && m[3] !== '-' ? m[3] : '-') + (m[3] && m[3] !== '-' ? '' : ' ') + m[4] + (ix ? ' ' + ix[1] + ix[2] : ''));
    }
    if (tires.length) out.tireSize = tires[1] && tires[1] !== tires[0] ? 'vorn ' + tires[0] + ', hinten ' + tires[1] : tires[0];

    // Feld 22: Stromverbrauch in Wh/km, falls eingetragen
    const wh = segs.map(s => s.t).join(' ').toUpperCase().match(/BRAUCH\W{0,3}(\d{2,3})\s?WH\/KM/);
    if (wh) out.whkm = +wh[1];
    return out;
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
    let from = 0, span = 1, live = true;
    const worker = await Tesseract.createWorker('deu', 1, {
      workerPath: base + 'worker.min.js', corePath: base, langPath: base, workerBlobURL: false,
      logger: m => { if (live && m.status === 'recognizing text') onStep('Text wird gelesen', Math.min(.98, from + m.progress * span)); }
    });
    const line = async (map, s, ch, core) => { let r = (await worker.recognize(cut(map, s, ch, core))).data;
      // unsicher: noch einmal in anderer Größe
      if (r.confidence < 60 && s.w > ch * 1.5) { const q = (await worker.recognize(cut(map, s, ch, core, 27))).data; if (q.confidence > r.confidence) r = q; }
      return { t: r.text.trim(), conf: r.confidence }; };

    /* Hauptweg */
    async function readFields(blob, start, share) {
      live = false;
      await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '' });
      let best = null;
      for (const rot of [0, 90, 270, 180]) {
        if (isCancelled()) return {};
        const map = inkMap(await prepare(blob, rot)), { segs, ch } = segments(map);
        // Kurze Probe an den Feldern mit den meisten Zeichen: Steht die Schrift richtig herum?
        const probe = segs.filter(s => s.n >= 5).sort((a, b) => b.n - a.n).slice(0, 8);
        let sum = 0; for (const s of probe) { Object.assign(s, await line(map, s, ch)); sum += s.conf; }
        const score = probe.length >= 3 ? sum / probe.length * Math.min(1, probe.length / 6) : 0;
        if (!best || score > best.score) best = { map, segs, ch, score };
        if (score > 62) break;
      }
      if (best.score < 25) return {};
      const { map, ch } = best, list = best.segs.filter(s => s.w >= ch * 1.2).sort((a, b) => b.w - a.w).slice(0, 110);
      for (const [i, s] of list.entries()) {
        if (isCancelled()) return {};
        if (s.t == null) Object.assign(s, await line(map, s, ch));
        onStep('Text wird gelesen', start + share * (i + 1) / list.length);
      }
      // Kurze Felder sind fast immer Zahlen: zweiter Versuch nur mit Ziffern und Schrägstrich
      await worker.setParameters({ tessedit_char_whitelist: '0123456789/-' });
      for (const s of list) if (s.w < ch * 7.5 && !(s.conf > 80 && /^[\d.,/-]+$/.test(s.t))) { if (isCancelled()) return {}; const q = await line(map, s, ch, true); s.d = q.t; s.dconf = q.conf; }
      const good = list.map(s => ({ ...s, t: s.conf > 5 ? s.t : '', d: s.dconf > 20 ? s.d : '' })), r = parseFields(good, ch);
      // Leistung ohne Drehzahl ("40/---", üblich bei Elektro): nur die Ziffern vor dem Schrägstrich lesen
      if (r.power) {
        const s = r.power, digit = ch * .777, k0 = Math.max(1, Math.round((s.b0 - s.a - ch * .3) / digit)), votes = {};
        await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
        for (const k of [k0, k0 + 1]) for (const e of [.02, .1, .18]) {
          if (k > 5 || isCancelled()) continue;
          const o = await line(map, { ...s, b0: Math.round(s.a + (k * .777 - e) * ch) }, ch, true), m = o.t.match(/^\d{1,5}$/);
          if (m && m[0].length === k && +m[0] >= 1 && +m[0] <= 1500) votes[+m[0]] = (votes[+m[0]] || 0) + (k === k0 ? 1 : .6) * (o.conf + 20) / 100;
        }
        const c = Object.keys(votes).sort((a, b) => votes[b] - votes[a]);
        const fit = r.q && r.weight ? c.filter(v => Math.abs(v / r.weight - r.q) <= .012) : null;
        // Lieber nichts anzeigen als eine unsichere Leistung
        if (fit) { if (fit.length) r.kw = +fit[0]; } else if (c.length && votes[c[0]] >= 1.4 && votes[c[0]] >= 1.8 * (votes[c[1]] || 0)) r.kw = +c[0];
      }
      if (r.kw && r.q && r.weight && Math.abs(r.kw / r.weight - r.q) > .03) delete r.kw;
      delete r.power; delete r.q;
      // FIN zur Sicherheit noch einmal nur mit den erlaubten Zeichen lesen
      const E = good.find(s => /^[A-Z0-9 ]{15,20}$/i.test(s.t) && /\d{3}/.test(s.t));
      if (E) {
        await worker.setParameters({ tessedit_char_whitelist: A });
        const again = await line(map, E, ch), v = findVin([E.t, again.t]);
        await worker.setParameters({ tessedit_char_whitelist: '' });
        if (v) r.vin = v;
      }
      return r;
    }

    /* Ersatzweg */
    async function readPage(blob, start, share) {
      live = true;
      const PASSES = [[false, '4'], [true, '11'], [false, '11']];
      const read = async (rot, k) => {
        from = start + share * k / 3; span = share / 3;
        await worker.setParameters({ tessedit_pageseg_mode: PASSES[k][1], tessedit_char_whitelist: '' });
        return parse((await worker.recognize(await prepare(blob, rot, PASSES[k][0]))).data.text);
      };
      let rot = 0, first = {};
      for (const r of [0, 90, 270, 180]) {
        if (isCancelled()) return {};
        const x = await read(r, 0);
        if (Object.keys(x).length > Object.keys(first).length) { first = x; rot = r; }
        if (Object.keys(first).length >= 3) break;
      }
      const all = [first];
      for (let k = 1; k < 3; k++) { if (isCancelled()) return {}; all.push(await read(rot, k)); }
      const res = {}; // je Feld gewinnt der häufigste Wert
      for (const k of ['vin', 'firstReg', 'hsn', 'tsn', 'kw', 'vmax', 'weight', 'tireSize']) {
        const vals = all.map(x => x[k]).filter(x => x != null), count = x => vals.filter(y => y === x).length;
        if (vals.length) res[k] = vals.reduce((a, b) => count(b) > count(a) ? b : a);
      }
      return res;
    }

    const found = {}, N = blobs.length, merge = r => { for (const k in r) if (!(k in found)) found[k] = r[k]; };
    try {
      for (const [n, blob] of blobs.entries()) {
        const r = await readFields(blob, n / N, .9 / N); if (isCancelled()) return null; merge(r);
        if (Object.keys(r).length < 5 && Object.keys(found).length < 5) { merge(await readPage(blob, (n + .5) / N, .5 / N)); if (isCancelled()) return null; }
      }
      if (found.kw) found.ps = Math.round(found.kw * 1.35962);
    } finally { worker.terminate(); }
    return found;
  }
  return { run, parse, parseFields };
})();
