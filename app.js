/* My Fuhrpark – Oberfläche. Alle Daten liegen in der IndexedDB dieses Browsers. */
(() => {
  'use strict';
  const L = Logic, $ = (s, r = document) => r.querySelector(s), app = $('#app');
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let vehicles = [], installEvent = null, urls = [], swReg = null;

  /* ---- HTML mit automatischer Maskierung ---- */
  class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const put = v => v == null || v === false ? '' : Array.isArray(v) ? v.map(put).join('') : v instanceof Raw ? v.s : esc(v);
  const h = (s, ...v) => new Raw(s.reduce((a, b, i) => a + put(v[i - 1]) + b));
  const svg = (body, box = '0 0 24 24', cls = '') => new Raw(`<svg class="${cls}" viewBox="${box}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`);
  const I = {
    back: svg('<path d="M15 5l-7 7 7 7"/>'), chev: svg('<path d="M9 5l7 7-7 7"/>', '0 0 24 24', 'chev'),
    gear: svg('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/>'),
    trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>'),
    rot: svg('<path d="M20 11a8 8 0 1 0-2.3 6.6M20 4v7h-7"/>'), edit: svg('<path d="M4 20l1-4L16 5l3 3L8 19z"/>')
  };
  const BOLT = '<path d="M55 1l-6 8h5l-2 7 7-9h-5z" fill="currentColor" stroke-width="1"/>';
  const CAR = '<path d="M9 31H5c-1 0-2-1-2-2v-5c0-2 1-3 3-3.500l8-2 7-7c1-1 2-1.500 4-1.500h13c2 0 3 .5 4 1.500l8 7 8 2.500c2 .5 3 2 3 4v4c0 1-1 2-2 2h-3M20 31h24"/><circle cx="14.500" cy="31" r="5.500"/><circle cx="49.500" cy="31" r="5.500"/><path d="M20 18.500h27M33 11v7.500"/>';
  const MOTO = '<circle cx="12" cy="29" r="8"/><circle cx="52" cy="29" r="8"/><circle cx="12" cy="29" r="2" fill="currentColor"/><circle cx="52" cy="29" r="2" fill="currentColor"/><path d="M52 29L44.500 9.500 39 7.500M12 29l13-3M8 13.500l8 0 5 4h6"/><path d="M26.500 17.500c1.500-5 9-7 16.500-4l1.500 4.500-14 2z" fill="currentColor"/><path d="M25 23h14l2.500 4-4 5.500H27z" fill="currentColor"/><circle cx="48.500" cy="13" r="2" fill="currentColor"/><path d="M29 36H19"/>';
  const vicon = type => svg((L.TYPES[type].moto ? MOTO : CAR) + (L.TYPES[type].electric ? BOLT : ''), '0 0 64 40', 'vicon');

  /* TÜV-Plakette: Der fällige Monat steht oben, die Farbe wechselt mit dem Jahr. */
  const YEAR = [['blau', '#2f6fc4', '#fff'], ['gelb', '#f4cb1c', '#15182c'], ['braun', '#8d5a34', '#fff'], ['rosa', '#ef9ab4', '#15182c'], ['grün', '#3c9d57', '#fff'], ['orange', '#ef8420', '#15182c']];
  function plakette(date) {
    const [y, m] = L.parts(date), [cn, bg, fg] = YEAR[((y - 2025) % 6 + 6) % 6], P = (a, r) => [50 + r * Math.sin(a), 50 - r * Math.cos(a)];
    let t = '';
    for (let k = 1; k <= 12; k++) {
      const a = -(k - m) * Math.PI / 6, [x, yy] = P(a, 37.5);
      t += `<text x="${x.toFixed(1)}" y="${yy.toFixed(1)}" transform="rotate(${-(k - m) * 30} ${x.toFixed(1)} ${yy.toFixed(1)})" text-anchor="middle" dominant-baseline="central" font-size="12">${k}</text>`;
    }
    const c = -(12 - m) * Math.PI / 6, [x1, y1] = P(c - .8, 47.2), [x2, y2] = P(c + .8, 47.2);
    return new Raw(`<svg class="plak" viewBox="0 0 100 100" role="img" aria-label="TÜV fällig ${String(m).padStart(2, '0')}/${y}"><title>TÜV fällig ${String(m).padStart(2, '0')}/${y}, Plakette ${cn}</title><circle cx="50" cy="50" r="49" fill="${bg}"/><path d="M${x1} ${y1}A47.200 47.200 0 0 1 ${x2} ${y2}" stroke="#15182c" stroke-width="3.600" fill="none"/><circle cx="50" cy="50" r="27.500" fill="none" stroke="${fg}" stroke-width="1.400"/><g fill="${fg}" font-family="Barlow Condensed,Barlow,sans-serif" font-weight="600">${t}<text x="50" y="51.500" text-anchor="middle" dominant-baseline="central" font-size="34">${String(y).slice(2)}</text></g></svg>`);
  }
  const huOf = v => { const t = v.tasks.find(t => t.key === 'hu'); if (!t || !t.enabled) return null; const i = L.dueInfo(v, { ...t, snoozeUntil: null }); return i.due || null; };

  /* ---- Fahrzeugdaten ---- */
  const FIELDS = [
    { k: 'ps', l: 'Leistung', u: 'PS', n: 1 }, { k: 'nm', l: 'Drehmoment', u: 'Nm', n: 1 },
    { k: 'weight', l: 'Leergewicht', u: 'kg', n: 0 }, { k: 'accel', l: 'Beschleunigung 0–100 km/h', u: 's', n: 1 },
    { k: 'vmax', l: 'Höchstgeschwindigkeit', u: 'km/h', n: 0 }, { k: 'consumption', l: 'Verbrauch', u: 'cons', n: 1 },
    { k: 'pFront', l: 'Reifendruck vorn', u: 'bar', n: 1 }, { k: 'pRear', l: 'Reifendruck hinten', u: 'bar', n: 1 },
    { k: 'tireSize', l: 'Reifengröße' }, { k: 'vin', l: 'FIN', up: 1, max: 17 }, { k: 'hsn', l: 'HSN', up: 1, max: 4 }, { k: 'tsn', l: 'TSN', up: 1, max: 9 },
    { k: 'firstReg', l: 'Erstzulassung', date: 1 }, { k: 'year', l: 'Baujahr', n: 0, plain: 1 }, { k: 'plate', l: 'Kennzeichen', up: 1, max: 12 }
  ];
  const F = k => FIELDS.find(f => f.k === k);
  const unit = (f, v) => f.u === 'cons' ? (L.TYPES[v.type].electric ? 'kWh/100 km' : 'l/100 km') : f.u;
  const show = (k, v) => { const f = F(k), x = v.data[k]; return x == null || x === '' ? null : f.date ? L.fmtDate(x) : f.n != null ? (f.plain ? String(x) : L.fmtNum(x, 2)) + (f.u ? ' ' + unit(f, v) : '') : x; };
  /* Deutsche Eingaben: "1.395" als ganze Zahl, "7,9" oder "7.9" als Kommazahl */
  function parseNum(s, dec) {
    s = String(s).trim().replace(/\s/g, ''); if (!s) return null;
    if (!dec || /,/.test(s)) s = s.replace(/\./g, '');
    s = s.replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    return dec ? +s : Math.round(+s);
  }
  const numStr = (x, plain) => x == null ? '' : plain ? String(x) : String(x).replace('.', ',');
  function input(f, v, val = v.data[f.k]) {
    if (f.date) return h`<label class="f"><span>${f.l}</span><input type="date" name="${f.k}" value="${val || ''}" max="${L.today()}"></label>`;
    if (f.n != null) return h`<label class="f"><span>${f.l}</span><span class="unit" style="display:block;margin:0"><input name="${f.k}" inputmode="${f.n ? 'decimal' : 'numeric'}" autocomplete="off" value="${numStr(val)}">${f.u && h`<em>${unit(f, v)}</em>`}</span></label>`;
    return h`<label class="f"><span>${f.l}</span><input name="${f.k}" autocomplete="off" autocapitalize="${f.up ? 'characters' : 'off'}" spellcheck="false" maxlength="${f.max || 60}" value="${val || ''}"></label>`;
  }
  /* Liest ein Feld aus einem Formular; gibt bei Fehlern einen Text zurück */
  function readField(f, form, out) {
    const raw = form.elements[f.k] ? form.elements[f.k].value : '';
    if (f.n != null) {
      const n = parseNum(raw, f.n); if (Number.isNaN(n)) return `„${f.l}“ bitte als Zahl eingeben.`;
      if (f.k === 'year' && n != null && (n < 1880 || n > new Date().getFullYear() + 1)) return 'Das Baujahr bitte vierstellig eingeben.';
      out[f.k] = n;
    } else if (f.date) out[f.k] = L.isDate(raw) ? raw : null;
    else { let s = raw.trim(); if (f.up) s = s.toUpperCase(); if (f.k === 'vin') s = s.replace(/\s/g, ''); out[f.k] = s || null; }
  }

  /* Alle bekannten Kilometerstände, älteste zuerst: eigene Einträge, aktueller Stand und Wartungen */
  function kmPoints(v) {
    const d = v.data, m = new Map();
    const at = (date, km) => { const k = date + '|' + km; if (!m.has(k)) m.set(k, { date, km, names: [], log: null }); return m.get(k); };
    for (const e of d.kmLog || []) at(e.date, e.km).log = e.id;
    for (const t of v.tasks) for (const e of t.history) if (e.km != null) at(e.date, e.km).names.push(t.name);
    if (d.km != null && d.kmDate) at(d.kmDate, d.km).now = true;
    return [...m.values()].sort((a, b) => a.date.localeCompare(b.date) || a.km - b.km);
  }

  /* ---- Speichern ---- */
  const byId = id => vehicles.find(v => v.id === id);
  async function save(v) {
    await DB.put('vehicles', v);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    badge();
  }
  async function guard(fn) {
    try { return await fn(); } catch (e) {
      console.error(e);
      toast(e && e.name === 'QuotaExceededError' ? 'Der Speicher des Geräts ist voll. Lösche Dateien oder gib Speicher frei.' : 'Das hat nicht geklappt: ' + (e && e.message || 'unbekannter Fehler'));
    }
  }
  function badge() {
    if (!navigator.setAppBadge) return;
    const n = vehicles.reduce((s, v) => s + L.counts(v).due, 0);
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }
  async function unwarn(v, t) { const w = await DB.get('meta', 'warned') || {}; delete w[L.warnKey(v, t)]; await DB.put('meta', w, 'warned'); }
  let toastT;
  function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4000); }

  /* ---- Dialog ---- */
  function sheet(title, body, { ok = 'Speichern', cancel = 'Abbrechen', danger, onSubmit, onClose } = {}) {
    const d = document.createElement('dialog');
    d.innerHTML = h`<form method="dialog" novalidate aria-label="${title}"><div class="stack"><h2>${title}</h2>${body}<p class="err" role="alert"></p></div>
      <div class="btns">${cancel && h`<button type="button" class="btn sec" data-x>${cancel}</button>`}${ok && h`<button class="btn ${danger ? 'danger' : ''}">${ok}</button>`}</div></form>`.s;
    document.body.append(d);
    const form = $('form', d);
    let busy = false;
    form.onsubmit = async e => {
      e.preventDefault(); if (busy) return; busy = true;
      try {
        const err = onSubmit ? await onSubmit(form) : null;
        if (typeof err === 'string') { $('.err', d).textContent = err; $('.err', d).scrollIntoView({ block: 'nearest' }); } else d.close();
      } catch (x) { console.error(x); $('.err', d).textContent = x.name === 'QuotaExceededError' ? 'Der Speicher des Geräts ist voll.' : x.message; }
      busy = false;
    };
    d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-x]')) d.close(); });
    d.addEventListener('close', () => { d.remove(); if (onClose) onClose(); });
    d.showModal();
    return d;
  }
  const confirmSheet = (title, text, ok, onSubmit) => sheet(title, h`<p>${text}</p>`, { ok, danger: true, onSubmit });

  /* ---- Dateien ---- */
  const blobUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
  const isImg = t => /^image\/(jpeg|png|webp|gif|avif|bmp)$/.test(t);
  async function shrink(blob, max, rot = 0, quality = .86) {
    const bmp = await createImageBitmap(blob), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), g = Math.round(bmp.height * k), q = rot % 180 !== 0;
    const c = document.createElement('canvas'); c.width = q ? g : w; c.height = q ? w : g;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(bmp, -w / 2, -g / 2, w, g); bmp.close();
    return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Bild konnte nicht verarbeitet werden')), 'image/jpeg', quality));
  }
  async function addFiles(vid, owner, list, max = 2200) {
    let n = 0, bad = 0;
    for (const f of list) {
      let blob = f, type = f.type || 'application/octet-stream', name = f.name || 'Datei';
      if (type.startsWith('image/') && type !== 'image/svg+xml') {
        try { blob = await shrink(f, max, 0, owner === 'schein' ? .95 : .86); type = 'image/jpeg'; name = name.replace(/\.[^.]+$/, '') + '.jpg'; } catch { if (owner === 'schein') { bad++; continue; } }
      } else if (owner === 'schein') { bad++; continue; }
      await DB.put('files', { id: L.uid(), vid, owner, name, type, blob: blob === f ? new Blob([await f.arrayBuffer()], { type }) : blob, created: Date.now() + n });
      n++;
    }
    if (bad) toast(bad === 1 ? 'Eine Datei ist kein lesbares Bild und wurde ausgelassen.' : bad + ' Dateien sind keine lesbaren Bilder und wurden ausgelassen.');
    return n;
  }
  const filesFor = async (vid, owner) => (await DB.filesOf(vid)).filter(f => f.owner === owner).sort((a, b) => a.created - b.created);
  const size = b => b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + ' KB' : L.fmtNum(b / 1e6, 1) + ' MB';
  function viewImage(blob) {
    const u = URL.createObjectURL(blob), d = document.createElement('dialog'); d.className = 'view';
    d.innerHTML = '<div class="pan"><img alt="Vergrößertes Bild"></div><button class="close">Schließen</button>'; $('img', d).src = u;
    $('img', d).onclick = () => { d.classList.toggle('big'); const p = $('.pan', d); p.scrollTo((p.scrollWidth - p.clientWidth) / 2, 0); };
    $('.close', d).onclick = () => d.close(); d.onclose = () => { d.remove(); URL.revokeObjectURL(u); };
    document.body.append(d); d.showModal();
  }
  function download(blob, name) {
    const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4);
  }
  /* Auf dem iPhone über das Teilen-Menü ("In Dateien sichern"), sonst als Download */
  async function handOver(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (IOS && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    }
    download(blob, name); return true;
  }
  async function openFile(id) {
    const f = await DB.get('files', id); if (!f) return;
    if (isImg(f.type)) return viewImage(f.blob);
    if (f.type === 'application/pdf' && !IOS) { const u = URL.createObjectURL(new Blob([f.blob], { type: 'application/pdf' })); if (window.open(u, '_blank')) { setTimeout(() => URL.revokeObjectURL(u), 3e5); return; } }
    await handOver(new Blob([f.blob], { type: f.type }), f.name);
  }

  /* ---- Ansichten ---- */
  const top = (back, label, right) => h`<nav class="top"><a href="${back}">${I.back}${label}</a><span class="sp"></span>${right}</nav>`;
  const status = (t, i) => h`<span class="st ${i.status}">${L.dueText(t, i)}</span>`;
  function summary(v) {
    const c = L.counts(v), a = [];
    if (c.due) a.push(h`<span class="st due">${c.due} fällig</span>`);
    if (c.soon) a.push(h`<span class="st soon">${c.soon} bald fällig</span>`);
    if (!a.length && c.ok) a.push(h`<span class="st ok">Nichts fällig</span>`);
    if (!a.length && c.unknown) a.push(h`<span class="st">Noch keine Wartungen eingetragen</span>`);
    return a;
  }

  async function vHome() {
    const lastExport = await DB.get('meta', 'lastExport');
    const stale = vehicles.length > 0 && (!lastExport || L.diffDays(lastExport, L.today()) > 60);
    return h`<nav class="top"><span class="sp"></span><a href="#/einstellungen">${I.gear}Einstellungen</a></nav>
      <header class="brand"><span class="mark" aria-hidden="true"></span><h1>My Fuhrpark</h1></header>
      ${IOS && !STANDALONE && h`<div class="note" style="margin-bottom:1rem"><b>Zuerst auf den Home-Bildschirm legen</b><p>Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Die App auf dem Home-Bildschirm hat einen eigenen Speicher: Was du hier im Browser einträgst, erscheint dort nicht.</p></div>`}
      ${vehicles.length ? h`<ul class="list">${vehicles.map(v => { const hu = huOf(v); return h`<li><a class="row veh" href="#/v/${v.id}">${vicon(v.type)}<span class="g"><b>${v.name}</b><span class="muted">${L.TYPES[v.type].label}</span><span class="sts">${summary(v)}</span></span>${hu ? plakette(hu) : I.chev}</a></li>`; })}</ul>`
        : h`<div class="note"><h2>Noch kein Fahrzeug</h2><p>Lege dein erstes Auto oder Motorrad an. Die passenden Wartungen stehen danach schon bereit.</p></div>`}
      <p style="margin-top:1rem"><a class="btn wide" href="#/neu">Fahrzeug hinzufügen</a></p>
      ${stale && h`<p class="small muted" style="margin-top:1.25rem">${lastExport ? 'Letztes Backup am ' + L.fmtDate(lastExport) + '.' : 'Du hast noch kein Backup.'} Deine Daten liegen nur auf diesem Gerät. <a href="#/einstellungen">Backup erstellen</a></p>`}`;
  }

  function vVehicle(v) {
    const d = v.data, el = L.TYPES[v.type].electric;
    const cell = (l, x, cls = '') => h`<div class="${cls}"><dt>${l}</dt><dd class="${x == null ? 'none' : ''}">${x == null ? 'Nicht eingetragen' : x}</dd></div>`;
    const ratio = d.ps && d.weight ? L.fmtNum(d.weight / d.ps, 1) + ' kg/PS' : null;
    const bar = [d.pFront, d.pRear], press = bar[0] == null && bar[1] == null ? null : 'vorn ' + (bar[0] == null ? '?' : L.fmtNum(bar[0], 2)) + ', hinten ' + (bar[1] == null ? '?' : L.fmtNum(bar[1], 2));
    const empty = !['ps', 'vin', 'hsn', 'weight'].some(k => d[k] != null), hu = huOf(v), s = summary(v);
    return h`${top('#/', 'Fahrzeuge', h`<a href="#/v/${v.id}/edit">${I.edit}Bearbeiten</a>`)}
      <header class="hero"><div>${vicon(v.type)}</div>${hu && plakette(hu)}<div><h1>${v.name}</h1><p class="muted">${L.TYPES[v.type].label}${L.TYPES[v.type].moto ? ' mit ' + L.DRIVES[v.drive] : ''}</p>${d.plate && h`<span class="plate"><i></i><span>${d.plate}</span></span>`}</div></header>
      <div class="km"><div><span class="muted small">Kilometerstand${d.kmDate && d.km != null ? ' vom ' + L.fmtDate(d.kmDate) : ''}</span><br><strong>${d.km == null ? 'Unbekannt' : L.fmtNum(d.km, 0) + ' km'}</strong></div><div class="kmb"><button class="btn sec" data-act="km" data-v="${v.id}">Aktualisieren</button><a class="btn sec" href="#/v/${v.id}/km">Historie</a></div></div>
      <dl class="data">
        ${cell('Leistung', show('ps', v))}${cell('Drehmoment', show('nm', v))}${cell('Leergewicht', show('weight', v))}
        ${cell('Leistungsgewicht', ratio)}${cell('0–100 km/h', show('accel', v))}${cell('Höchstgeschwindigkeit', show('vmax', v))}
        ${cell('Verbrauch', show('consumption', v))}${cell('Reifendruck in bar', press)}${cell('Reifengröße', show('tireSize', v))}
        ${cell('HSN / TSN', d.hsn || d.tsn ? (d.hsn || '?') + ' / ' + (d.tsn || '?') : null)}${cell('Erstzulassung', show('firstReg', v))}${cell('Baujahr', show('year', v))}
        ${cell('FIN', show('vin', v), 'full')}${d.notes && h`<div class="full"><dt>Notizen</dt><dd class="pre">${d.notes}</dd></div>`}
      </dl>
      ${empty && h`<p class="small muted" style="margin-top:.75rem">Lade ein Foto des Fahrzeugscheins hoch, um einen Teil der Daten automatisch auszulesen, oder <a href="#/v/${v.id}/edit">trage sie selbst ein</a>.</p>`}
      <ul class="list" style="margin-top:1.25rem">
        <li><a class="row" href="#/v/${v.id}/schein"><span class="g"><b>Fahrzeugschein öffnen</b></span>${I.chev}</a></li>
        <li><a class="row" href="#/v/${v.id}/wartung"><span class="g"><b>Wartungsübersicht</b><span class="sts">${s}</span></span>${I.chev}</a></li>
      </ul>`;
  }

  function vKm(v) {
    const p = kmPoints(v), n = p.length, a = p[0], z = p[n - 1], days = n > 1 ? L.diffDays(a.date, z.date) : 0, total = n > 1 ? z.km - a.km : 0;
    const dd = x => x === 1 ? 'ein Tag' : x + ' Tage';
    return h`${top('#/v/' + v.id, v.name)}<h1>Kilometer-Historie</h1>
      ${total > 0 && days > 0 && h`<dl class="data" style="border-radius:.75rem;margin-top:1.1rem;grid-template-columns:1fr 1fr"><div><dt>Seit ${L.fmtDate(a.date)}</dt><dd>${L.fmtNum(total, 0)} km</dd></div>${days >= 14 && h`<div><dt>Durchschnitt pro Monat</dt><dd>${L.fmtNum(total / days * 30.44, 0)} km</dd></div>`}</dl>`}
      <p style="margin-top:1rem"><button class="btn sec wide" data-act="kmAdd" data-v="${v.id}">Früheren Stand nachtragen</button></p>
      ${n ? h`<section><h2>Gefahrene Kilometer</h2><ul class="list">${p.map((x, i) => {
        const q = p[i - 1], diff = q && x.km - q.km, t = q && L.diffDays(q.date, x.date);
        return h`<li class="file"><div class="row" style="cursor:default;background:none"><span class="g"><b>${!q ? 'Erster Eintrag' : diff < 0 ? 'Stand niedriger als davor' : L.fmtNum(diff, 0) + ' km gefahren'}</b>
          <span class="muted">${!q ? L.fmtDate(x.date) : t === 0 ? 'am ' + L.fmtDate(x.date) : L.fmtDate(q.date) + ' bis ' + L.fmtDate(x.date) + ' '}${q && t > 0 && h`<span style="white-space:nowrap">(${dd(t)})</span>`}</span><br><span class="muted small">Stand ${L.fmtNum(x.km, 0)} km${x.names.length ? ', eingetragen bei: ' + [...new Set(x.names)].join(', ') : ''}</span></span></div>${!x.names.length && h`<button class="icobtn" data-act="delKm" data-v="${v.id}" data-date="${x.date}" data-km="${x.km}" aria-label="Stand vom ${L.fmtDate(x.date)} löschen">${I.trash}</button>`}</li>`;
      }).reverse()}</ul></section>${n === 1 ? h`<p class="small muted" style="margin-top:.75rem">Sobald ein zweiter Stand erfasst ist, siehst du hier die gefahrenen Kilometer.</p>` : ''}`
        : h`<div class="note" style="margin-top:1rem"><p>Noch kein Kilometerstand erfasst. Jeder Stand, den du einträgst, erscheint hier mit Datum.</p></div>`}`;
  }

  const kindFields = v => h`
    <div data-if="moto"><label class="f"><span>Antrieb zum Hinterrad</span><select name="drive">${Object.entries(L.DRIVES).map(([k, n]) => h`<option value="${k}" ${v.drive === k ? new Raw('selected') : ''}>${n}</option>`)}</select><small>Bestimmt, ob Kette, Riemen oder Kardanöl in der Wartungsliste steht.</small></label></div>
    <div data-if="car"><label class="f"><span>Kraftstoff</span><select name="fuel">${Object.entries(L.FUELS).map(([k, n]) => h`<option value="${k}" ${v.fuel === k ? new Raw('selected') : ''}>${n}</option>`)}</select></label></div>`;
  function vEdit(v, isNew) {
    const f = k => input(F(k), v);
    return h`${top(isNew ? '#/' : '#/v/' + v.id, 'Zurück')}
      <h1>${isNew ? 'Neues Fahrzeug' : 'Fahrzeug bearbeiten'}</h1>
      <form data-form="vehicle" data-v="${isNew ? '' : v.id}" class="stack" style="margin-top:1.25rem" novalidate>
        <div class="types" role="radiogroup" aria-label="Fahrzeugtyp">${Object.entries(L.TYPES).map(([k, t]) => h`<label><input type="radio" name="type" value="${k}" ${v.type === k ? new Raw('checked') : ''}>${vicon(k)}${t.label}</label>`)}</div>
        <label class="f"><span>Name</span><input name="name" maxlength="60" autocomplete="off" value="${v.name}" placeholder="z. B. Golf oder Zero SR"></label>
        ${kindFields(v)}
        <label class="f"><span>Kilometerstand</span><span class="unit" style="display:block;margin:0"><input name="km" inputmode="numeric" autocomplete="off" value="${numStr(v.data.km)}"><em>km</em></span></label>
        ${isNew ? h`<p class="muted small">Alle weiteren Daten kannst du danach aus dem Fahrzeugschein auslesen oder selbst eintragen.</p>` : h`
        <section><h2>Leistung und Gewicht</h2><div class="grid2">${f('ps')}${f('nm')}${f('weight')}${f('vmax')}${f('accel')}${f('consumption')}</div></section>
        <section><h2>Reifen</h2><div class="grid2">${f('pFront')}${f('pRear')}</div><div style="margin-top:1rem">${f('tireSize')}</div></section>
        <section><h2>Papiere</h2><div class="stack">${f('vin')}<div class="grid2">${f('hsn')}${f('tsn')}${f('firstReg')}${f('year')}</div>${f('plate')}</div></section>
        <section><h2>Notizen</h2><textarea name="notes" aria-label="Notizen" maxlength="5000">${v.data.notes || ''}</textarea></section>`}
        <p class="err" role="alert"></p>
        <button class="btn wide">${isNew ? 'Fahrzeug anlegen' : 'Speichern'}</button>
        ${!isNew && h`<button type="button" class="btn danger wide" data-act="delVehicle" data-v="${v.id}">Fahrzeug löschen</button>`}
      </form>`;
  }

  const picker = (act, v, label, o = {}) => h`<label class="btn ${o.sec ? 'sec' : ''} wide">${label}<input type="file" class="pick" data-change="${act}" data-v="${v.id}" data-t="${o.t || ''}" accept="${o.accept || ''}" multiple style="position:absolute;opacity:0;width:1px;height:1px"></label>`;
  async function vSchein(v) {
    const fs = await filesFor(v.id, 'schein');
    return h`${top('#/v/' + v.id, v.name)}<h1>Fahrzeugschein</h1><div style="margin-top:1.25rem">
      ${fs.length ? h`${fs.map((f, i) => h`<div class="page"><button data-act="open" data-f="${f.id}" aria-label="Bild ${i + 1} vergrößern"><img src="${blobUrl(f.blob)}" alt="Fahrzeugschein, Bild ${i + 1}"></button><div class="bar"><span class="muted small">Bild ${i + 1} von ${fs.length}</span><span style="display:flex"><button class="icobtn" data-act="rotate" data-f="${f.id}" aria-label="Bild drehen">${I.rot}</button><button class="icobtn" data-act="delFile" data-f="${f.id}" aria-label="Bild löschen">${I.trash}</button></span></div></div>`)}
        <div class="btns" style="margin-top:1rem"><button class="btn" data-act="ocr" data-v="${v.id}">Daten auslesen</button>${picker('schein', v, 'Bilder hinzufügen', { sec: 1, accept: 'image/*' })}</div>`
        : h`<div class="note"><h2>Noch keine Bilder</h2><p>Fotografiere den aufgeklappten Fahrzeugschein flach, gerade und ohne Schatten. Die App liest danach FIN, HSN/TSN, Leistung und weitere Daten aus. Das passiert auf deinem Gerät, das Bild wird nirgendwohin geschickt.</p></div><p style="margin-top:1rem">${picker('schein', v, 'Bilder hochladen', { accept: 'image/*' })}</p>`}</div>`;
  }

  function vTasks(v) {
    const list = v.tasks.map(t => ({ t, i: L.dueInfo(v, t) })).sort((a, b) => L.byUrgency(a, b));
    const groups = [['due', 'Fällig'], ['soon', 'Bald fällig'], ['unknown', 'Noch ohne Datum'], ['snoozed', 'Aufgeschoben'], ['ok', 'Später fällig'], ['off', 'Deaktiviert']];
    return h`${top('#/v/' + v.id, v.name)}<h1>Wartungsübersicht</h1>
      <p style="margin-top:1rem"><button class="btn sec wide" data-act="addTask" data-v="${v.id}">Eigene Wartung hinzufügen</button></p>
      ${groups.map(([s, title]) => { const g = list.filter(x => x.i.status === s); return g.length && h`<section><h2>${title}</h2>${s === 'unknown' && h`<p class="small muted" style="margin-bottom:.6rem">Trage ein, wann die Wartung zuletzt gemacht wurde. Erst dann kann die App daran erinnern.</p>`}
        <ul class="list">${g.map(({ t, i }) => h`<li><a class="row ${s === 'off' ? 'off' : ''}" href="#/v/${v.id}/wartung/${t.id}"><span class="g"><b>${t.name}</b>${s === 'unknown' || s === 'off' ? h`<span class="muted">${L.intervalText(t)}</span>` : status(t, i)}</span>${I.chev}</a></li>`)}</ul></section>` || ''; })}
      <p class="small muted" style="margin-top:1.5rem">Die Abstände sind übliche Richtwerte. Verbindlich ist das Serviceheft deines Fahrzeugs. Jeden Abstand kannst du ändern.</p>`;
  }

  async function vTask(v, t) {
    const i = L.dueInfo(v, t), T = t.key && L.tpl(t.key), l = L.last(t), fs = await filesFor(v.id, t.id);
    const hint = T && (L.TYPES[v.type].moto && T.hintMoto || T.hint);
    const D = `data-v="${v.id}" data-t="${t.id}"`, at = new Raw(D);
    const facts = [['Abstand', L.intervalText(t)], ['Zuletzt', l ? L.fmtDate(l.date) + (l.km != null ? ' bei ' + L.fmtNum(l.km, 0) + ' km' : '') : null]];
    if (t.enabled && i.due) facts.push([i.status === 'snoozed' ? 'Aufgeschoben bis' : 'Nächster Termin', L.fmtDate(i.due)]);
    if (t.enabled && i.dueKm != null) facts.push(['Nächster Kilometerstand', L.fmtNum(i.dueKm, 0) + ' km']);
    return h`${top('#/v/' + v.id + '/wartung', 'Wartungen', h`<button data-act="editTask" ${at}>${I.edit}Bearbeiten</button>`)}
      <h1>${t.name}</h1><p style="margin-top:.5rem">${status(t, i)}</p>
      ${i.est && h`<p class="small muted" style="margin-top:.4rem">Berechnet aus der Erstzulassung. War das Fahrzeug schon beim TÜV, trage den letzten Termin ein.</p>`}
      ${hint && h`<p class="muted" style="margin-top:.6rem">${hint}</p>`}
      <dl class="data" style="border-radius:.75rem;margin-top:1.1rem;grid-template-columns:1fr 1fr">${facts.map(([a, b]) => h`<div><dt>${a}</dt><dd class="${b ? '' : 'none'}">${b || 'Unbekannt'}</dd></div>`)}</dl>
      ${t.enabled ? h`<div class="btns" style="margin-top:1rem"><button class="btn" data-act="done" ${at}>Als erledigt markieren</button>${i.due || i.dueKm != null ? h`<button class="btn sec" data-act="snooze" ${at}>Aufschieben</button>` : ''}</div>`
        : h`<p style="margin-top:1rem"><button class="btn wide" data-act="toggle" ${at}>Wieder aktivieren</button></p>`}
      ${t.enabled && t.snoozeUntil && h`<button class="link" data-act="unsnooze" ${at}>Aufschub aufheben</button>`}
      ${t.key === 'tires' && h`<section><h2>Aktuelle Reifen</h2><div class="stack"><label class="f"><span>Typ</span><select data-change="tireType" ${at}><option value="">Nicht angegeben</option>${Object.entries(L.TIRES).map(([k, n]) => h`<option value="${k}" ${t.tireType === k ? new Raw('selected') : ''}>${n}</option>`)}</select></label>
        <label class="f"><span>Bezeichnung</span><input data-change="tireName" ${at} maxlength="100" autocomplete="off" placeholder="z. B. Michelin CrossClimate 2" value="${(t.tireNames || {})[t.tireType] || ''}"></label></div></section>`}
      <section><h2>Notizen</h2><textarea data-change="notes" ${at} aria-label="Notizen" maxlength="5000">${t.notes}</textarea></section>
      <section><h2>Dokumente und Bilder</h2>${fs.length ? h`<ul class="list" style="margin-bottom:.75rem">${fs.map(f => h`<li class="file"><button class="row" data-act="open" data-f="${f.id}">${isImg(f.type) ? h`<img class="thumb" src="${blobUrl(f.blob)}" alt="">` : h`<span class="thumb">${(f.name.match(/\.([^.]{1,4})$/) || [0, 'Datei'])[1].toUpperCase()}</span>`}<span class="g"><b>${f.name}</b><span class="muted small">${size(f.blob.size)}, ${L.fmtDate(L.iso(new Date(f.created)))}</span></span></button><button class="icobtn" data-act="delFile" data-f="${f.id}" aria-label="${f.name} löschen">${I.trash}</button></li>`)}</ul>` : ''}${picker('taskFiles', v, 'Dateien hinzufügen', { sec: 1, t: t.id })}</section>
      ${t.history.length > 0 && h`<section><h2>Verlauf</h2><ul class="list">${[...t.history].sort((a, b) => b.date.localeCompare(a.date)).map(e => h`<li class="file"><div class="row" style="cursor:default;background:none"><span class="g"><b>${L.fmtDate(e.date)}${e.km != null ? ' bei ' + L.fmtNum(e.km, 0) + ' km' : ''}</b>${e.note && h`<span class="muted">${e.note}</span>`}</span></div><button class="icobtn" data-act="delEntry" ${at} data-e="${e.id}" aria-label="Eintrag vom ${L.fmtDate(e.date)} löschen">${I.trash}</button></li>`)}</ul></section>`}
      <section class="btns">${t.enabled && h`<button class="btn sec" data-act="toggle" ${at}>Deaktivieren</button>`}${!t.key && h`<button class="btn danger" data-act="delTask" ${at}>Wartung löschen</button>`}</section>`;
  }

  async function vSettings() {
    const [lastExport, bg] = [await DB.get('meta', 'lastExport'), await bgState()];
    let used = ''; try { const e = await navigator.storage.estimate(); used = size(e.usage || 0); } catch {}
    const theme = getTheme();
    return h`${top('#/', 'Fahrzeuge')}<h1>Einstellungen</h1>
      <section><h2>Backup</h2><p>Deine Daten liegen nur in diesem Browser auf diesem Gerät. Ein Backup enthält alle Fahrzeuge, Wartungen, Fotos und Dokumente in einer Datei. Damit ziehst du auch auf ein neues Gerät um.</p>
        <p class="muted small" style="margin:.4rem 0 .9rem">${lastExport ? 'Letztes Backup am ' + L.fmtDate(lastExport) + '.' : 'Noch kein Backup erstellt.'}${used && ' Belegter Speicher: ' + used + '.'} Die Datei ist nicht verschlüsselt.</p>
        <div class="btns"><button class="btn" data-act="export" ${vehicles.length ? '' : new Raw('disabled')}>Exportieren</button><label class="btn sec">Importieren<input type="file" class="pick" data-change="import" accept=".zip,application/zip" style="position:absolute;opacity:0;width:1px;height:1px"></label></div></section>
      <section><h2>Erinnerungen</h2><p>Fällige Wartungen meldet die App beim Öffnen, danach jede Woche erneut, bis du sie erledigst, aufschiebst oder deaktivierst.</p>
        ${bg === 'on' ? h`<p class="st ok" style="margin-top:.6rem">Die Prüfung im Hintergrund ist eingeschaltet. Wie oft sie läuft, entscheidet dein Browser.</p>` : bg === 'can' ? h`<p style="margin:.6rem 0 .9rem">Dieses Gerät kann zusätzlich im Hintergrund prüfen und dir eine Benachrichtigung schicken. Wie oft das passiert, entscheidet der Browser.</p><button class="btn sec wide" data-act="bg">Benachrichtigungen einschalten</button>` : h`<p style="margin-top:.6rem">Bei geschlossener App kann sich dieser Browser nicht melden. Übernimm die Termine deshalb in deinen Kalender.${/Android/.test(navigator.userAgent) && !STANDALONE ? ' Unter Android funktioniert die Prüfung im Hintergrund mit Chrome, sobald die App installiert ist.' : ''}</p>`}
        ${bg === 'badge' && h`<p style="margin-top:.9rem"><button class="btn sec wide" data-act="perm">Zahl am App-Symbol anzeigen</button></p>`}
        <p style="margin-top:.9rem"><button class="btn sec wide" data-act="ics">Termine für den Kalender exportieren</button></p><p class="small muted" style="margin-top:.4rem">Verschiebt sich ein Termin, ändert sich der Kalender nicht von selbst. Lösche dann den alten Eintrag und exportiere neu.</p></section>
      ${!STANDALONE && h`<section><h2>Als App installieren</h2>${installEvent ? h`<button class="btn sec wide" data-act="install">My Fuhrpark installieren</button>` : IOS ? h`<p>Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“.</p>` : h`<p>Öffne das Browsermenü und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.</p>`}</section>`}
      <section><h2>Darstellung</h2><select data-change="theme" aria-label="Darstellung">${[['', 'Wie das Gerät'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([k, n]) => h`<option value="${k}" ${theme === k ? new Raw('selected') : ''}>${n}</option>`)}</select></section>`;
  }

  /* ---- Navigation ---- */
  let current = null, seq = 0;
  async function render(keep) {
    const my = ++seq, hash = location.hash.replace(/^#/, '') || '/', p = hash.split('/').filter(Boolean), y = scrollY;
    const old = urls; urls = [];
    let out, title = 'My Fuhrpark';
    try {
      if (!p.length) out = await vHome();
      else if (p[0] === 'neu') out = vEdit({ type: 'car', name: '', drive: 'chain', fuel: 'petrol', data: {}, tasks: [] }, true);
      else if (p[0] === 'einstellungen') out = await vSettings();
      else if (p[0] === 'v') {
        const v = byId(p[1]), t = v && p[3] && v.tasks.find(t => t.id === p[3]);
        if (!v || (p[3] && !t)) { location.replace(v ? '#/v/' + v.id + '/wartung' : '#/'); return; }
        title = v.name;
        out = p[2] === 'edit' ? vEdit(v) : p[2] === 'schein' ? await vSchein(v) : p[2] === 'km' ? vKm(v) : p[2] === 'wartung' ? (t ? await vTask(v, t) : vTasks(v)) : vVehicle(v);
      } else { location.replace('#/'); return; }
    } catch (e) { console.error(e); out = h`<h1>Fehler</h1><p>Die Seite konnte nicht geladen werden: ${e.message}</p><p><a href="#/">Zur Startseite</a></p>`; }
    if (my !== seq) return;
    app.innerHTML = out.s; document.title = title === 'My Fuhrpark' ? title : title + ' – My Fuhrpark';
    old.forEach(u => URL.revokeObjectURL(u));
    const same = keep || current === hash; current = hash;
    scrollTo(0, same ? y : 0); toggleKind();
  }
  function toggleKind() {
    const f = $('form[data-form=vehicle]'); if (!f) return;
    const ty = f.elements.type.value;
    $('[data-if=moto]', f).hidden = !L.TYPES[ty].moto; $('[data-if=car]', f).hidden = ty !== 'car';
  }

  /* ---- Aktionen ---- */
  const ctx = el => { const v = byId(el.dataset.v); return { v, t: v && v.tasks.find(t => t.id === el.dataset.t) }; };
  /* Neuer Kilometerstand. Der bisherige bleibt in der Historie; pro Tag gibt es einen Eintrag.
     log = false: Der Stand steht schon im Verlauf einer Wartung. */
  function setKm(v, km, date = L.today(), log = true) {
    const d = v.data, known = kmPoints(v).some(p => p.date === d.kmDate && p.km === d.km && (p.log || p.names.length));
    if (d.km != null && d.kmDate && d.kmDate !== date && !known) d.kmLog = [...(d.kmLog || []), { id: L.uid(), date: d.kmDate, km: d.km }];
    if (log) { d.kmLog = (d.kmLog || []).filter(e => e.date !== date); if (km != null) d.kmLog.push({ id: L.uid(), date, km }); }
    d.km = km; d.kmDate = date;
  }
  const act = {
    km(el) {
      const { v } = ctx(el); let warned = false;
      sheet('Kilometerstand', h`<label class="f"><span>Aktueller Stand</span><span class="unit" style="display:block;margin:0"><input name="km" inputmode="numeric" autocomplete="off" value="${numStr(v.data.km)}"><em>km</em></span></label>`, {
        onSubmit: async f => {
          const n = parseNum(f.elements.km.value, 0);
          if (n == null || Number.isNaN(n) || n > 9999999) return 'Bitte eine ganze Zahl eingeben.';
          if (v.data.km != null && n < v.data.km && !warned) { warned = true; return 'Das ist weniger als bisher (' + L.fmtNum(v.data.km, 0) + ' km). Zum Übernehmen noch einmal speichern.'; }
          setKm(v, n); await save(v); await render(1); checkWarnings();
        }
      }).querySelector('input').select();
    },
    kmAdd(el) {
      const { v } = ctx(el); let warned = '';
      sheet('Früheren Stand nachtragen', h`<label class="f"><span>Datum</span><input type="date" name="date" max="${L.today()}"></label><label class="f"><span>Kilometerstand</span><span class="unit" style="display:block;margin:0"><input name="km" inputmode="numeric" autocomplete="off"><em>km</em></span></label>`, {
        onSubmit: async f => {
          const date = f.elements.date.value, n = parseNum(f.elements.km.value, 0);
          if (!L.isDate(date) || date > L.today()) return 'Bitte ein Datum bis heute wählen.';
          if (n == null || Number.isNaN(n) || n > 9999999) return 'Bitte eine ganze Zahl eingeben.';
          const p = kmPoints(v).filter(x => x.date !== date), bad = p.filter(x => x.date < date).some(x => x.km > n) || p.some(x => x.date > date && x.km < n);
          if (bad && warned !== date + n) { warned = date + n; return 'Der Stand passt nicht zu den anderen Einträgen. Zum Übernehmen noch einmal speichern.'; }
          if (v.data.km == null || !v.data.kmDate || date >= v.data.kmDate) setKm(v, n, date);
          else v.data.kmLog = [...(v.data.kmLog || []).filter(e => e.date !== date), { id: L.uid(), date, km: n }];
          await save(v); await render(1); toast('Stand gespeichert');
        }
      });
    },
    delKm(el) {
      const { v } = ctx(el), date = el.dataset.date, km = +el.dataset.km;
      confirmSheet('Stand löschen?', 'Der Eintrag vom ' + L.fmtDate(date) + ' mit ' + L.fmtNum(km, 0) + ' km wird entfernt.', 'Löschen', async () => {
        const d = v.data; d.kmLog = (d.kmLog || []).filter(e => !(e.date === date && e.km === km));
        if (d.km === km && d.kmDate === date) { d.km = d.kmDate = null; const l = kmPoints(v).pop(); if (l) { d.km = l.km; d.kmDate = l.date; } }
        await save(v); await render(1); toast('Stand gelöscht');
      });
    },
    delVehicle(el) {
      const { v } = ctx(el);
      confirmSheet(v.name + ' löschen?', 'Alle Daten, Wartungen, Fotos und Dokumente dieses Fahrzeugs werden von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.', 'Endgültig löschen', async () => {
        const fs = await DB.filesOf(v.id);
        await DB.run(['vehicles', 'files'], 'readwrite', tx => { tx.objectStore('vehicles').delete(v.id); fs.forEach(f => tx.objectStore('files').delete(f.id)); });
        vehicles = vehicles.filter(x => x !== v); badge(); location.hash = '#/'; toast('Fahrzeug gelöscht');
      });
    },
    open: el => guard(() => openFile(el.dataset.f)),
    delFile(el) {
      confirmSheet('Datei löschen?', 'Die Datei wird von diesem Gerät gelöscht.', 'Löschen', async () => { await DB.del('files', el.dataset.f); await render(1); toast('Datei gelöscht'); });
    },
    rotate: el => guard(async () => { const f = await DB.get('files', el.dataset.f); f.blob = await shrink(f.blob, 4000, 90, .95); f.type = 'image/jpeg'; await DB.put('files', f); await render(1); }),
    ocr: el => scan(ctx(el).v),
    usePeak(el) { el.closest('form').elements.ps.value = el.dataset.ps; },
    addTask(el) { taskSheet(ctx(el).v, null); },
    editTask(el) { const { v, t } = ctx(el); taskSheet(v, t); },
    async toggle(el) {
      const { v, t } = ctx(el); t.enabled = !t.enabled;
      await guard(async () => { await save(v); await unwarn(v, t); await render(1); toast(t.enabled ? 'Wartung aktiviert' : 'Wartung deaktiviert. Du wirst nicht mehr daran erinnert.'); });
    },
    async unsnooze(el) { const { v, t } = ctx(el); t.snoozeUntil = null; await guard(async () => { await save(v); await render(1); }); },
    delTask(el) {
      const { v, t } = ctx(el);
      confirmSheet(t.name + ' löschen?', 'Verlauf, Notizen und Dokumente dieser Wartung werden mit gelöscht.', 'Löschen', async () => {
        const fs = await filesFor(v.id, t.id);
        v.tasks = v.tasks.filter(x => x !== t);
        await DB.run(['vehicles', 'files'], 'readwrite', tx => { tx.objectStore('vehicles').put(v); fs.forEach(f => tx.objectStore('files').delete(f.id)); });
        badge(); location.hash = '#/v/' + v.id + '/wartung'; toast('Wartung gelöscht');
      });
    },
    delEntry(el) {
      const { v, t } = ctx(el), e = t.history.find(x => x.id === el.dataset.e);
      confirmSheet('Eintrag löschen?', 'Der Eintrag vom ' + L.fmtDate(e.date) + ' wird entfernt und der nächste Termin neu berechnet.', 'Löschen', async () => { t.history = t.history.filter(x => x !== e); await save(v); await render(1); });
    },
    snooze(el) {
      const { v, t } = ctx(el), hu = t.key === 'hu';
      const d = sheet(t.name + ' aufschieben', h`<div class="grid2"><label class="f"><span>Um</span><input name="n" inputmode="numeric" value="2"></label><label class="f"><span>Zeitraum</span><select name="u"><option value="weeks">Wochen</option><option value="months">Monate</option></select></label></div><p data-out></p>${hu && h`<p class="small muted">Aufschieben ändert nur die Erinnerung. Die gesetzliche Frist bleibt bestehen.</p>`}`, {
        ok: 'Aufschieben', onSubmit: async f => {
          const n = parseNum(f.elements.n.value, 0); if (!(n >= 1 && n <= 520)) return 'Bitte eine Zahl ab 1 eingeben.';
          t.snoozeUntil = L.snoozeDate(v, t, n, f.elements.u.value); await save(v); await unwarn(v, t); await render(1); toast('Aufgeschoben bis ' + L.fmtDate(t.snoozeUntil));
        }
      });
      const upd = () => { const f = $('form', d), n = parseNum(f.elements.n.value, 0); $('[data-out]', d).textContent = n >= 1 && n <= 520 ? 'Neue Erinnerung am ' + L.fmtDate(L.snoozeDate(v, t, n, f.elements.u.value)) + '.' : ''; };
      d.addEventListener('input', upd); upd();
    },
    done(el) {
      const { v, t } = ctx(el), tires = t.key === 'tires', swap = { summer: 'winter', winter: 'summer' };
      const nt = tires ? (t.season && swap[t.tireType]) || t.tireType : '';
      const d = sheet(t.name + ' erledigt', h`<label class="f"><span>Datum</span><input type="date" name="date" value="${L.today()}" max="${L.today()}"></label>
        <label class="f"><span>Kilometerstand</span><span class="unit" style="display:block;margin:0"><input name="km" inputmode="numeric" autocomplete="off" value="${numStr(v.data.km)}"><em>km</em></span></label>
        ${tires && h`<label class="f"><span>Jetzt montiert</span><select name="tt"><option value="">Nicht angegeben</option>${Object.entries(L.TIRES).map(([k, n]) => h`<option value="${k}" ${nt === k ? new Raw('selected') : ''}>${n}</option>`)}</select></label><label class="f"><span>Bezeichnung</span><input name="tn" maxlength="100" autocomplete="off" value="${(t.tireNames || {})[nt] || ''}"></label>`}
        <label class="f"><span>Bemerkung</span><input name="note" maxlength="300" autocomplete="off" placeholder="z. B. Werkstatt oder Kosten"></label>
        <label class="f"><span>Rechnung oder Bericht anhängen</span><input type="file" name="files" multiple></label>`, {
        ok: 'Erledigt', onSubmit: async f => {
          const date = f.elements.date.value, km = parseNum(f.elements.km.value, 0);
          if (!L.isDate(date) || date > L.today()) return 'Bitte ein Datum bis heute wählen.';
          if (Number.isNaN(km)) return 'Den Kilometerstand bitte als Zahl eingeben.';
          const prev = L.last(t), newest = !prev || date >= prev.date;
          const tt = tires ? f.elements.tt.value : '', tn = tires ? f.elements.tn.value.trim() : '';
          const note = [tires && [L.TIRES[tt], tn].filter(Boolean).join(' '), f.elements.note.value.trim()].filter(Boolean).join(', ');
          t.history.push({ id: L.uid(), date, km, note });
          if (newest) {
            t.snoozeUntil = null; t.dueOverride = null;
            if (tires) { t.tireType = tt; t.tireNames = { ...t.tireNames, [tt]: tn }; t.tireSince = null; }
            if (km != null && (v.data.km == null || km > v.data.km)) setKm(v, km, date, false);
          }
          await save(v); await unwarn(v, t);
          if (f.elements.files.files.length) await addFiles(v.id, t.id, f.elements.files.files);
          await render(1); const i = L.dueInfo(v, t); toast(i.due ? 'Gespeichert. Nächster Termin: ' + L.fmtDate(i.due) : 'Gespeichert');
        }
      });
      if (tires) $('[name=tt]', d).onchange = e => { $('[name=tn]', d).value = (t.tireNames || {})[e.target.value] || ''; };
    },
    export: () => exportAll(),
    ics: () => exportIcs(),
    async install() { installEvent.prompt(); await installEvent.userChoice; installEvent = null; render(1); },
    async perm() { const p = await Notification.requestPermission(); if (p === 'granted') { badge(); toast('Die Zahl erscheint, sobald etwas fällig ist.'); } else toast('Der Browser hat Mitteilungen nicht erlaubt.'); render(1); },
    async bg() {
      const p = await Notification.requestPermission();
      if (p !== 'granted') return toast('Der Browser hat Benachrichtigungen nicht erlaubt.');
      await guard(async () => { await swReg.periodicSync.register('wartung', { minInterval: 864e5 }); toast('Benachrichtigungen eingeschaltet'); }); render(1);
    }
  };

  function taskSheet(v, t) {
    const isNew = !t, custom = isNew || !t.key, yr = t && t.months && t.months % 12 === 0;
    const months = t ? t.months : null, seasonal = t && t.key === 'tires' && !L.TYPES[v.type].moto;
    sheet(isNew ? 'Eigene Wartung' : t.name + ' bearbeiten', h`
      ${custom && h`<label class="f"><span>Bezeichnung</span><input name="name" maxlength="80" autocomplete="off" value="${t ? t.name : ''}" placeholder="z. B. Unterbodenschutz"></label>`}
      ${seasonal && h`<label class="check"><input type="checkbox" name="season" ${t.season ? new Raw('checked') : ''}>Saisonwechsel im April und Oktober</label><p class="small muted" style="margin-top:0">Ist das eingeschaltet, gilt der Abstand unten nicht.</p>`}
      <div class="grid2"><label class="f"><span>Fällig alle</span><input name="n" inputmode="numeric" autocomplete="off" value="${months ? (yr ? months / 12 : months) : isNew ? 1 : ''}"></label><label class="f"><span>Zeitraum</span><select name="u"><option value="1">Monate</option><option value="12" ${isNew || yr ? new Raw('selected') : ''}>Jahre</option></select></label></div>
      <label class="f"><span>oder nach</span><span class="unit" style="display:block;margin:0"><input name="km" inputmode="numeric" autocomplete="off" value="${t ? numStr(t.km) : ''}"><em>km</em></span><small>Freiwillig. Es zählt, was zuerst eintritt.</small></label>
      ${isNew ? h`<label class="f"><span>Zuletzt erledigt</span><input type="date" name="last" max="${L.today()}" value="${L.today()}"></label>`
        : h`<label class="f"><span>Nächsten Termin selbst festlegen</span><input type="date" name="due" value="${t.dueOverride || ''}"><small>${t.key === 'hu' ? 'Praktisch, wenn du nur die Plakette kennst: Wähle einen beliebigen Tag im fälligen Monat.' : 'Gilt bis zur nächsten Erledigung.'}</small></label>`}`, {
      ok: isNew ? 'Hinzufügen' : 'Speichern', onSubmit: async f => {
        const e = f.elements, name = custom ? e.name.value.trim() : t.name;
        if (!name) return 'Bitte eine Bezeichnung eingeben.';
        const n = parseNum(e.n.value, 0), km = parseNum(e.km.value, 0), season = seasonal && e.season.checked;
        if (Number.isNaN(n) || Number.isNaN(km) || n * e.u.value > 1200) return 'Bitte beim Abstand nur Zahlen eingeben.';
        if (!n && !km && !season) return 'Bitte einen Abstand in Monaten, Jahren oder Kilometern angeben.';
        if (!isNew && e.due.value && !L.isDate(e.due.value)) return 'Bitte ein gültiges Datum wählen.';
        const x = t || { id: L.uid(), key: null, enabled: true, notes: '', history: [], snoozeUntil: null, dueOverride: null };
        x.name = name; x.months = n ? n * e.u.value : null; x.km = km || null;
        if (seasonal) x.season = season;
        if (isNew) { if (L.isDate(e.last.value) && e.last.value <= L.today()) x.history.push({ id: L.uid(), date: e.last.value, km: e.last.value === L.today() && v.data.km != null ? v.data.km : null, note: '' }); v.tasks.push(x); }
        else { const o = e.due.value || null; if (o !== x.dueOverride) { x.dueOverride = o; x.snoozeUntil = null; } }
        await save(v); await unwarn(v, x); await render(1); toast(isNew ? 'Wartung hinzugefügt' : 'Gespeichert');
      }
    });
  }

  /* ---- Fahrzeugschein auslesen ---- */
  async function scan(v) {
    const fs = await filesFor(v.id, 'schein'); if (!fs.length) return;
    let cancelled = false;
    const d = sheet('Fahrzeugschein wird gelesen', h`<p data-step>Texterkennung wird geladen</p><progress max="1" value="0"></progress><p class="small muted">Das kann auf dem Handy eine Minute dauern. Das Bild bleibt auf deinem Gerät.</p>`, { ok: '', onClose: () => { cancelled = true; } });
    let r;
    try {
      r = await OCR.run(fs.map(f => f.blob), (s, p) => { if (!cancelled) { $('[data-step]', d).textContent = s; $('progress', d).value = p; } }, () => cancelled, L.TYPES[v.type].moto);
    } catch (e) { console.error(e); if (!cancelled) { d.close(); toast('Die Texterkennung konnte nicht starten. Beim ersten Mal braucht sie eine Internetverbindung.'); } return; }
    if (cancelled || !r) return;
    d.close();
    const peakPs = r.peak ? Math.round(r.peak * 1.35962) : null;
    if (r.ps == null && peakPs) { r.ps = peakPs; r.kw = r.peak; }
    if (r.whkm && L.TYPES[v.type].electric) r.consumption = r.whkm / 10;
    const keys = ['vin', 'hsn', 'tsn', 'firstReg', 'plate', 'ps', 'vmax', 'weight', 'consumption', 'tireSize'].filter(k => r[k] != null);
    // Feld X: nächste HU, wird zum Termin der TÜV-Wartung
    const huT = v.tasks.find(t => t.key === 'hu'), huI = huT && L.dueInfo(v, { ...huT, enabled: true, snoozeUntil: null }), huOld = huI && !huI.est && huI.due || null;
    const hu = huT && r.hu && r.hu !== huOld ? r.hu : null;
    if (!keys.length && !hu) return sheet('Nichts Lesbares gefunden', h`<p>Am besten klappt ein scharfes Foto von oben, bei dem der Schein das ganze Bild füllt. Du kannst alle Daten auch selbst eintragen.</p>`, { ok: 'Selbst eintragen', cancel: 'Schließen', onSubmit: () => { location.hash = '#/v/' + v.id + '/edit'; } });
    const same = k => String(v.data[k]) === String(r[k]);
    sheet('Gefundene Daten prüfen', h`<p>Vergleiche die Werte mit dem Schein. Die Texterkennung verwechselt manchmal Zeichen. Übernommen wird, was angehakt ist.</p>
      ${keys.map(k => { const has = v.data[k] != null && !same(k); return h`<div style="display:flex;gap:.75rem;align-items:flex-start"><input type="checkbox" name="use_${k}" aria-label="${F(k).l} übernehmen" style="margin-top:2.45rem" ${has ? '' : new Raw('checked')}><div style="flex:1;min-width:0">${input(F(k), v, r[k])}${has && h`<p class="small muted">Bisher eingetragen: ${show(k, v)}</p>`}${k === 'ps' && h`<p class="small muted">Umgerechnet aus ${r.kw} kW.${L.TYPES[v.type].electric ? ' Bei Elektrofahrzeugen steht im Schein meist die niedrigere Dauerleistung.' : ''}</p>${peakPs && peakPs !== r.ps && h`<button type="button" class="link" data-act="usePeak" data-ps="${peakPs}">Spitzenleistung übernehmen: ${peakPs} PS (${r.peak} kW)</button>`}`}${k === 'consumption' && h`<p class="small muted">Umgerechnet aus ${r.whkm} Wh/km.</p>`}</div></div>`; })}
      ${hu && h`<div style="display:flex;gap:.75rem;align-items:flex-start"><input type="checkbox" name="use_hu" aria-label="Nächsten TÜV-Termin übernehmen" style="margin-top:2.45rem" ${huOld && huOld > hu || hu < L.today() ? '' : new Raw('checked')}><div style="flex:1;min-width:0"><label class="f"><span>Nächste HU (TÜV)</span><input type="date" name="hu" value="${hu}"><small>${hu < L.today() ? 'Dieser Termin ist vorbei. War das Fahrzeug seitdem beim TÜV, trage den Monat von der Plakette ein und setze den Haken.' : huOld ? 'Bisher eingetragen: ' + L.fmtDate(huOld) : 'Es zählt der Monat.'}</small></label></div></div>`}`, {
      ok: 'Übernehmen', onSubmit: async f => {
        const out = {};
        for (const k of keys) if (f.elements['use_' + k].checked) { const err = readField(F(k), f, out); if (err) return err; }
        let n = Object.keys(out).length;
        if (hu && f.elements.use_hu.checked) {
          if (!L.isDate(f.elements.hu.value)) return 'Bitte den TÜV-Termin als Datum eingeben.';
          huT.dueOverride = L.endOfMonth(f.elements.hu.value); huT.snoozeUntil = null; await unwarn(v, huT); n++;
        }
        Object.assign(v.data, out);
        if (out.firstReg && !v.data.year) v.data.year = +out.firstReg.slice(0, 4);
        await save(v); location.hash = '#/v/' + v.id; toast(n === 1 ? 'Ein Wert übernommen' : n + ' Werte übernommen');
      }
    });
  }

  /* ---- Export und Import ---- */
  const stamp = () => L.today();
  async function deliver(blob, name, title, text, after) {
    // iOS verlangt für das Teilen-Menü ein frisches Antippen, deshalb der Zwischenschritt.
    if (IOS) return sheet(title, h`<p>${text}</p>`, { ok: 'Sichern', onSubmit: async () => { if (await handOver(blob, name) && after) await after(); } });
    download(blob, name); if (after) await after(); toast(title);
  }
  const exportAll = () => guard(async () => {
    toast('Backup wird erstellt');
    const files = await DB.all('files'), entries = [], meta = [];
    for (const f of files) {
      const path = 'dateien/' + f.id + '_' + f.name.replace(/[^\wäöüÄÖÜß.\- ]/g, '_').slice(-60);
      meta.push({ id: f.id, vid: f.vid, owner: f.owner, name: f.name, type: f.type, created: f.created, path }); entries.push({ name: path, blob: f.blob });
    }
    entries.unshift({ name: 'daten.json', blob: new Blob([JSON.stringify({ app: 'my-fuhrpark', version: 1, exported: new Date().toISOString(), vehicles, files: meta }, null, 1)]) });
    const zip = await Zip.write(entries);
    await deliver(zip, 'my-fuhrpark-backup-' + stamp() + '.zip', 'Backup erstellt', 'Sichere die Datei zum Beispiel in „Dateien“ oder in deiner Cloud (' + size(zip.size) + ').', async () => { await DB.put('meta', L.today(), 'lastExport'); render(1); });
  });

  /* Fremde Dateien werden Feld für Feld geprüft, nichts wird ungesehen übernommen. */
  const okId = s => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);
  const str = (s, n) => typeof s === 'string' ? s.slice(0, n) : '';
  const num = n => typeof n === 'number' && isFinite(n) && n >= 0 ? n : null;
  const date = s => L.isDate(s) ? s : null;
  function cleanVehicle(r) {
    if (!r || !okId(r.id) || !L.TYPES[r.type] || !Array.isArray(r.tasks)) throw new Error('Ein Fahrzeug im Backup ist unvollständig.');
    const d = r.data || {}, data = { km: num(d.km), kmDate: date(d.kmDate), kmLog: (Array.isArray(d.kmLog) ? d.kmLog : []).filter(e => e && L.isDate(e.date) && num(e.km) != null).map(e => ({ id: okId(e.id) ? e.id : L.uid(), date: e.date, km: e.km })), notes: str(d.notes, 5000) };
    for (const f of FIELDS) data[f.k] = f.n != null ? num(d[f.k]) : f.date ? date(d[f.k]) : str(d[f.k], 60) || null;
    const tasks = r.tasks.map(t => {
      if (!t || !okId(t.id)) throw new Error('Eine Wartung im Backup ist unvollständig.');
      const x = { id: t.id, key: L.tpl(t.key) ? t.key : null, name: str(t.name, 80) || 'Wartung', months: num(t.months) ? Math.min(1200, Math.round(t.months)) : null, km: num(t.km) || null, enabled: t.enabled !== false, notes: str(t.notes, 5000), snoozeUntil: date(t.snoozeUntil), dueOverride: date(t.dueOverride),
        history: (Array.isArray(t.history) ? t.history : []).filter(e => e && L.isDate(e.date)).map(e => ({ id: okId(e.id) ? e.id : L.uid(), date: e.date, km: num(e.km), note: str(e.note, 500) })) };
      if (x.key === 'tires') { x.season = !!t.season; x.tireType = Object.hasOwn(L.TIRES, t.tireType) ? t.tireType : ''; x.tireSince = date(t.tireSince); x.tireNames = {}; for (const k of ['', ...Object.keys(L.TIRES)]) if (t.tireNames && t.tireNames[k]) x.tireNames[k] = str(t.tireNames[k], 100); }
      return x;
    });
    return L.syncTasks({ id: r.id, type: r.type, name: str(r.name, 60) || L.TYPES[r.type].label, drive: Object.hasOwn(L.DRIVES, r.drive) ? r.drive : 'chain', fuel: Object.hasOwn(L.FUELS, r.fuel) ? r.fuel : 'petrol', created: num(r.created) || Date.now(), data, tasks }, () => true);
  }
  const importFile = file => guard(async () => {
    let vs, fs = [], when;
    try {
      const zip = await Zip.read(file); if (!zip.has('daten.json')) throw 0;
      const j = JSON.parse(await (await zip.get('daten.json')()).text());
      if (j.app !== 'my-fuhrpark' || !Array.isArray(j.vehicles)) throw 0;
      if (j.version > 1) return toast('Dieses Backup stammt aus einer neueren Version der App. Lade die App neu und versuche es noch einmal.');
      vs = j.vehicles.map(cleanVehicle); when = str(j.exported, 10);
      const ids = new Set(vs.map(v => v.id));
      for (const m of j.files || []) {
        if (!okId(m.id) || !ids.has(m.vid) || !okId(m.owner) || !zip.has(m.path)) continue;
        const type = /^[\w.+-]+\/[\w.+-]+$/.test(m.type) ? m.type : 'application/octet-stream';
        fs.push({ id: m.id, vid: m.vid, owner: m.owner, name: str(m.name, 200) || 'Datei', type, created: num(m.created) || Date.now(), blob: new Blob([await zip.get(m.path)()], { type }) });
      }
    } catch (e) { console.error(e); return toast(e && e.message && !/JSON|Unexpected|kein ZIP/.test(e.message) ? 'Import abgebrochen: ' + e.message : 'Das ist kein Backup von My Fuhrpark.'); }
    const has = vehicles.length, dup = vs.filter(v => byId(v.id)).length;
    sheet('Backup importieren', h`<p>Das Backup${L.isDate(when) ? ' vom ' + L.fmtDate(when) : ''} enthält ${vs.length === 1 ? 'ein Fahrzeug' : vs.length + ' Fahrzeuge'} und ${fs.length === 1 ? 'eine Datei' : fs.length + ' Dateien'}.</p>
      ${has > 0 && h`<label class="check"><input type="radio" name="m" value="merge" checked>Zu meinen Fahrzeugen hinzufügen</label>${dup > 0 && h`<p class="small muted" style="margin-top:0">${dup === 1 ? 'Ein Fahrzeug ist' : dup + ' Fahrzeuge sind'} schon vorhanden und ${dup === 1 ? 'wird' : 'werden'} durch den Stand aus dem Backup ersetzt.</p>`}<label class="check" style="margin-top:0"><input type="radio" name="m" value="replace">Alles auf diesem Gerät löschen und ersetzen</label>`}`, {
      ok: 'Importieren', onSubmit: async f => {
        const rep = has && f.elements.m.value === 'replace', ids = new Set(vs.map(v => v.id));
        const drop = (await DB.all('files')).filter(x => rep || ids.has(x.vid)).map(x => x.id);
        await DB.run(['vehicles', 'files', 'meta'], 'readwrite', tx => {
          const V = tx.objectStore('vehicles'), X = tx.objectStore('files');
          if (rep) V.clear(); drop.forEach(i => X.delete(i)); vs.forEach(v => V.put(v)); fs.forEach(x => X.put(x)); tx.objectStore('meta').delete('warned');
        });
        await loadAll(); badge(); location.hash = '#/'; await render(); toast('Backup importiert');
      }
    });
  });
  const exportIcs = () => guard(async () => {
    const e = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'), c = d => d.replace(/-/g, ''), now = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), out = [];
    for (const v of vehicles) for (const t of v.tasks) {
      const i = L.dueInfo(v, t); if (!i.due || !['ok', 'soon', 'due', 'snoozed'].includes(i.status)) continue;
      const d = i.due < L.today() ? L.today() : i.due, lead = t.snoozeUntil ? 0 : L.leadDays(t), s = t.name + ': ' + v.name;
      out.push('BEGIN:VEVENT', 'UID:' + t.id + '-' + c(d) + '@my-fuhrpark', 'DTSTAMP:' + now, 'DTSTART;VALUE=DATE:' + c(d), 'DTEND;VALUE=DATE:' + c(L.addDays(d, 1)), 'SUMMARY:' + e(s), 'TRANSP:TRANSPARENT',
        ...(lead ? ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e(s), 'TRIGGER:-P' + (lead - 1) + 'DT15H', 'END:VALARM'] : []),
        'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + e(s), 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT');
    }
    if (!out.length) return toast('Es gibt noch keine Termine. Trage zuerst ein, wann die Wartungen zuletzt gemacht wurden.');
    const enc = new TextEncoder(), fold = l => { let r = '', n = 0; for (const ch of l) { const b = enc.encode(ch).length; if (n + b > 73) { r += '\r\n '; n = 1; } r += ch; n += b; } return r; };
    const txt = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//My Fuhrpark//DE', 'CALSCALE:GREGORIAN', ...out, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
    await deliver(new Blob([txt], { type: 'text/calendar' }), 'my-fuhrpark-termine.ics', 'Kalenderdatei erstellt', 'Öffne die Datei mit deinem Kalender, um die Termine zu übernehmen.');
  });

  /* ---- Erinnerungen ---- */
  async function bgState() {
    if (!('Notification' in window)) return 'no';
    const reg = swReg;
    if (reg && reg.periodicSync) {
      const s = await navigator.permissions.query({ name: 'periodic-background-sync' }).then(p => p.state, () => 'denied');
      if (s === 'granted') return Notification.permission === 'granted' && (await reg.periodicSync.getTags()).includes('wartung') ? 'on' : 'can';
    }
    return IOS && STANDALONE && navigator.setAppBadge && Notification.permission === 'default' ? 'badge' : 'no';
  }
  async function checkWarnings() {
    if ($('dialog[open]') || $('form[data-form]')) return;
    const w = await DB.get('meta', 'warned') || {}, list = L.pendingWarnings(vehicles, w);
    if (!list.length || $('dialog[open]')) return;
    list.forEach(({ v, t }) => { w[L.warnKey(v, t)] = L.today(); }); await DB.put('meta', w, 'warned');
    const d = sheet(list.length === 1 ? 'Eine Wartung steht an' : list.length + ' Wartungen stehen an', h`<ul class="list">${list.map(({ v, t, i }) => h`<li><a class="row" href="#/v/${v.id}/wartung/${t.id}"><span class="g"><b>${t.name}</b><span class="muted">${v.name}</span><span class="sts">${status(t, i)}</span></span>${I.chev}</a></li>`)}</ul><p class="small muted">Die App erinnert dich in einer Woche wieder, solange etwas offen ist.</p>`, { ok: '', cancel: 'Schließen' });
    d.addEventListener('click', e => { if (e.target.closest('a')) d.close(); });
  }

  // Einstellungen im Hintergrund auffrischen, aber nie, während eine Dateiauswahl offen sein kann
  let picking = false;
  document.addEventListener('click', e => { if (e.target.matches('input[type=file]')) picking = true; });
  const refresh = () => { if (location.hash === '#/einstellungen' && !picking) render(1); };

  /* ---- Ereignisse ---- */
  document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) { e.preventDefault(); act[el.dataset.act](el); } });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('form[data-form=vehicle]'); if (!f) return; e.preventDefault();
    const bad = s => { $('.err', f).textContent = s; $('.err', f).scrollIntoView({ block: 'center' }); };
    const isNew = !f.dataset.v, v = isNew ? { id: L.uid(), created: Date.now(), data: {}, tasks: [] } : byId(f.dataset.v), E = f.elements;
    if (!E.name.value.trim()) return bad('Bitte gib dem Fahrzeug einen Namen.');
    const km = parseNum(E.km.value, 0); if (Number.isNaN(km)) return bad('Den Kilometerstand bitte als Zahl eingeben.');
    const out = {};
    if (!isNew) for (const x of FIELDS) { const err = readField(x, f, out); if (err) return bad(err); }
    await guard(async () => {
      Object.assign(v.data, out); if (E.notes) v.data.notes = E.notes.value.trim();
      if (km !== (v.data.km ?? null)) setKm(v, km);
      v.type = E.type.value; v.name = E.name.value.trim(); v.drive = E.drive.value; v.fuel = E.fuel.value;
      const own = new Set((await DB.filesOf(v.id)).map(x => x.owner));
      L.syncTasks(v, id => own.has(id));
      await save(v); if (isNew) vehicles.push(v);
      location.replace('#/v/' + v.id); toast(isNew ? 'Fahrzeug angelegt' : 'Gespeichert');
    });
  });
  document.addEventListener('change', e => {
    const el = e.target; if (el.name === 'type') toggleKind();
    const k = el.dataset.change; if (!k) return;
    const { v, t } = ctx(el);
    guard(async () => {
      if (k === 'theme') { setTheme(el.value); return; }
      if (k === 'import') { const f = el.files[0]; el.value = ''; if (f) await importFile(f); return; }
      if (k === 'schein' || k === 'taskFiles') {
        const list = [...el.files]; el.value = ''; if (!list.length) return;
        toast('Dateien werden gespeichert');
        const n = await addFiles(v.id, k === 'schein' ? 'schein' : t.id, list, k === 'schein' ? 3000 : 2200);
        await render(1); if (n) { toast(n === 1 ? 'Datei gespeichert' : n + ' Dateien gespeichert'); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); if (k === 'schein') scan(v); }
        return;
      }
      if (k === 'notes') t.notes = el.value;
      if (k === 'tireType') { t.tireType = el.value; t.tireSince = L.today(); }
      if (k === 'tireName') t.tireNames = { ...t.tireNames, [t.tireType]: el.value.trim() };
      await save(v); if (k === 'tireType') await render(1); else toast('Gespeichert');
    });
  });
  // Notizen auch ohne Verlassen des Feldes sichern
  let noteT;
  document.addEventListener('input', e => { const el = e.target; if (el.dataset.change !== 'notes') return; clearTimeout(noteT); noteT = setTimeout(() => { const { v, t } = ctx(el); if (t) { t.notes = el.value; guard(() => save(v)); } }, 600); });
  addEventListener('hashchange', () => render());
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; refresh(); });
  let day = L.today();
  document.addEventListener('visibilitychange', async () => { if (!document.hidden && L.today() !== day) { day = L.today(); if (!$('form')) await render(1); checkWarnings(); badge(); } });

  const getTheme = () => { try { return localStorage.getItem('mf-theme') || ''; } catch { return ''; } };
  function setTheme(t) {
    try { t ? localStorage.setItem('mf-theme', t) : localStorage.removeItem('mf-theme'); } catch {}
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }
  async function loadAll() { vehicles = (await DB.all('vehicles')).sort((a, b) => (a.created || 0) - (b.created || 0)); }
  (async () => {
    setTheme(getTheme()); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => setTheme(getTheme()));
    try { await loadAll(); } catch (e) { console.error(e); app.innerHTML = '<h1>Kein Zugriff auf den Speicher</h1><p>Die App kann in diesem Browser nichts speichern. Öffne sie nicht im privaten Modus.</p>'; return; }
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', e => { if (e.data && typeof e.data.go === 'string') location.hash = e.data.go; });
      navigator.serviceWorker.register('sw.js').then(r => { swReg = r; refresh(); }).catch(e => console.warn('Offline-Modus nicht verfügbar', e));
    }
    await render(); badge(); checkWarnings();
  })();
})();
