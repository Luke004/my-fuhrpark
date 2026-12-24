/* Fahrzeugtypen, Wartungsvorlagen und Fälligkeitsberechnung.
   Wird von der Seite und vom Service Worker benutzt (kein DOM-Zugriff). */
const Logic = (() => {
  const TYPES = {
    car:   { label: 'Auto',       electric: false, moto: false },
    ecar:  { label: 'E-Auto',     electric: true,  moto: false },
    moto:  { label: 'Motorrad',   electric: false, moto: true },
    emoto: { label: 'E-Motorrad', electric: true,  moto: true }
  };
  const DRIVES = { chain: 'Kette', belt: 'Riemen', shaft: 'Kardan' };
  const FUELS = { petrol: 'Benzin', diesel: 'Diesel' };
  const TIRES = { summer: 'Sommerreifen', winter: 'Winterreifen', all: 'Allwetterreifen', other: 'Andere' };

  /* int: Fahrzeugtyp -> [Monate, Kilometer]; null = kein Kilometer-Intervall */
  const TEMPLATES = [
    { key: 'hu', name: 'TÜV-Untersuchung', hint: 'Hauptuntersuchung inklusive Abgasuntersuchung bei Verbrennern. Den fälligen Monat zeigt die Plakette am Kennzeichen.',
      int: { car: [24], ecar: [24], moto: [24], emoto: [24] } },
    { key: 'inspection', name: 'Inspektion', hint: 'Umfang und Abstand gibt der Hersteller im Serviceheft vor.',
      int: { car: [12, 15000], ecar: [24, 30000], moto: [12, 10000], emoto: [12, 8000] } },
    { key: 'tires', name: 'Reifenwechsel', hint: 'Beim Auto im April und Oktober. Mit Allwetterreifen erinnert die App stattdessen einmal im Jahr an die Prüfung von Profil und Alter.',
      hintMoto: 'Einmal im Jahr Profiltiefe und Alter der Reifen prüfen und bei Bedarf wechseln.',
      int: { car: [6], ecar: [6], moto: [12], emoto: [12] } },
    { key: 'pressure', name: 'Reifendruck prüfen', hint: 'Bei kalten Reifen messen.',
      int: { car: [1], ecar: [1], moto: [1], emoto: [1] } },
    { key: 'oil', name: 'Ölwechsel', hint: 'Motoröl und Ölfilter.', int: { car: [12, 15000], moto: [12, 10000] } },
    { key: 'brakefluid', name: 'Bremsflüssigkeit', hint: 'Nimmt mit der Zeit Wasser auf, unabhängig von der Fahrleistung.',
      int: { car: [24], ecar: [24], moto: [24], emoto: [24] } },
    { key: 'brakes', name: 'Bremsbeläge und Bremsscheiben', hint: 'Verschleiß prüfen. Bei Elektrofahrzeugen auch auf Rost achten, weil die Bremse seltener benutzt wird.',
      int: { car: [12], ecar: [12], moto: [12], emoto: [12] } },
    { key: 'chain', name: 'Kette', hint: 'Reinigen, schmieren und Spannung prüfen.', when: v => v.drive === 'chain', int: { moto: [1, 500], emoto: [1, 500] } },
    { key: 'belt', name: 'Riemen', hint: 'Riemenspannung prüfen, Riemen auf Risse und fehlende Zähne kontrollieren.', when: v => v.drive === 'belt', int: { moto: [6, 8000], emoto: [6, 6000] } },
    { key: 'shaft', name: 'Kardanöl', hint: 'Öl im Endantrieb wechseln.', when: v => v.drive === 'shaft', int: { moto: [24, 20000], emoto: [24, 20000] } },
    { key: 'coolant', name: 'Kühlmittel', hint: 'Stand und Frostschutz prüfen, nach Herstellervorgabe wechseln. Bei Luftkühlung diese Wartung deaktivieren.',
      int: { car: [36, 50000], ecar: [48, 60000], moto: [24], emoto: [48] } },
    { key: 'airfilter', name: 'Luftfilter', hint: 'Luftfilter des Motors.', int: { car: [24, 30000], moto: [24, 20000] } },
    { key: 'cabinfilter', name: 'Innenraumfilter', hint: 'Pollenfilter der Lüftung.', int: { car: [12, 20000], ecar: [12, 20000] } },
    { key: 'spark', name: 'Zündkerzen', hint: 'Nur bei Benzinern.', when: v => v.fuel !== 'diesel', int: { car: [48, 60000], moto: [24, 20000] } },
    { key: 'fuelfilter', name: 'Kraftstofffilter', hint: 'Diesel meist früher als Benziner.', int: { car: [48, 50000] } },
    { key: 'timing', name: 'Zahnriemen', hint: 'Abstand unbedingt im Serviceheft nachsehen. Hat dein Motor eine Steuerkette, diese Wartung deaktivieren.', int: { car: [120, 100000] } },
    { key: 'valves', name: 'Ventilspiel', hint: 'Prüfen und bei Bedarf einstellen.', int: { moto: [24, 20000] } },
    { key: 'fork', name: 'Gabelöl', hint: 'Öl der Telegabel wechseln.', int: { moto: [36, 30000], emoto: [36, 30000] } },
    { key: 'bearings', name: 'Lenkkopf- und Radlager', hint: 'Auf Spiel und Leichtgängigkeit prüfen.', int: { moto: [12], emoto: [12] } },
    { key: 'ac', name: 'Klimaanlage', hint: 'Kältemittel prüfen, Anlage reinigen.', int: { car: [24], ecar: [24] } },
    { key: 'wipers', name: 'Scheibenwischer', hint: 'Wischerblätter erneuern, sobald sie schmieren.', int: { car: [12], ecar: [12] } },
    { key: 'battery', name: '12-V-Batterie', hint: 'Spannung und Kontakte prüfen.', int: { car: [12], ecar: [12], moto: [12], emoto: [12] } },
    { key: 'hv', name: 'Hochvolt-Akku und Ladekabel', hint: 'Ladekabel und Anschluss ansehen, Akkuzustand auslesen lassen, Softwareupdates einspielen. Arbeiten am Hochvoltsystem nur in der Fachwerkstatt.',
      int: { ecar: [12], emoto: [12] } }
  ];
  const tpl = key => TEMPLATES.find(t => t.key === key);
  const uid = () => (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);

  /* ---- Datum: immer 'JJJJ-MM-TT' in Ortszeit ---- */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(new Date());
  const parts = s => s.split('-').map(Number);
  const serial = s => { const [y, m, d] = parts(s); return Date.UTC(y, m - 1, d) / 864e5; };
  const diffDays = (a, b) => serial(b) - serial(a);
  const addDays = (s, n) => new Date((serial(s) + n) * 864e5).toISOString().slice(0, 10);
  const addMonths = (s, n) => {
    const [y, m, d] = parts(s), t = y * 12 + (m - 1) + n, Y = Math.floor(t / 12), M = t - Y * 12;
    return Y + '-' + pad(M + 1) + '-' + pad(Math.min(d, new Date(Date.UTC(Y, M + 1, 0)).getUTCDate()));
  };
  const endOfMonth = s => { const [y, m] = parts(s); return y + '-' + pad(m) + '-' + pad(new Date(Date.UTC(y, m, 0)).getUTCDate()); };
  const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

  /* ---- Wartungen je Fahrzeug ---- */
  const applies = (t, v) => !!t.int[v.type] && (!t.when || t.when(v));
  function makeTask(t, v) {
    const [months, km] = t.int[v.type];
    const task = { id: uid(), key: t.key, name: t.name, months, km: km || null, enabled: true, notes: '', history: [], snoozeUntil: null, dueOverride: null };
    if (t.key === 'fuelfilter' && v.fuel === 'diesel') task.km = 30000;
    if (t.key === 'tires') { task.season = !TYPES[v.type].moto; task.tireType = ''; task.tireNames = {}; task.tireSince = null; }
    return task;
  }
  /* Nach Typ- oder Antriebswechsel: Fehlendes ergänzen, Unpassendes entfernen.
     Hat der User dort schon etwas eingetragen, bleibt der Punkt als eigene Wartung erhalten. */
  function syncTasks(v, hasFiles = () => false) {
    const out = [];
    for (const t of v.tasks || []) {
      const T = t.key && tpl(t.key);
      if (!T || applies(T, v)) { out.push(t); continue; }
      if (t.history.length || t.notes || hasFiles(t.id)) { t.key = null; out.push(t); }
    }
    for (const T of TEMPLATES) if (applies(T, v) && !out.some(t => t.key === T.key)) out.push(makeTask(T, v));
    const tires = out.find(t => t.key === 'tires');
    if (tires && TYPES[v.type].moto && tires.season) { tires.season = false; tires.months = 12; }
    v.tasks = out;
    return v;
  }

  const last = t => t.history.reduce((a, b) => !a || b.date > a.date ? b : a, null);

  /* Nächster Saisontermin (1. April oder 1. Oktober) */
  function seasonDue(t, ref) {
    const [y] = parts(ref);
    const want = t.tireType === 'summer' ? ['10'] : t.tireType === 'winter' ? ['04'] : ['04', '10'];
    // Wer kurz vor dem Termin wechselt, soll nicht gleich wieder erinnert werden.
    const min = t.tireType === 'summer' || t.tireType === 'winter' ? addDays(ref, 1) : addDays(ref, 60);
    for (let Y = y; Y < y + 3; Y++) for (const m of want) { const d = Y + '-' + m + '-01'; if (d >= min) return d; }
  }

  function dueInfo(v, t, now = today()) {
    if (!t.enabled) return { status: 'off' };
    const l = last(t), hu = t.key === 'hu';
    let due = null, est = false;
    if (t.dueOverride) due = t.dueOverride;
    else if (t.key === 'tires' && t.season && t.tireType !== 'all') {
      const ref = [l && l.date, t.tireSince].filter(Boolean).sort().pop();
      if (ref) due = seasonDue(t, ref);
    } else if (l && t.months) due = addMonths(l.date, t.key === 'tires' && t.season ? 12 : t.months);
    else if (!l && hu && isDate(v.data.firstReg)) {
      const first = endOfMonth(addMonths(v.data.firstReg, TYPES[v.type].moto ? 24 : 36));
      // Bei älteren Fahrzeugen gab es sicher schon eine HU: dann nachfragen statt falsch warnen.
      if (first >= addMonths(now, -24)) { due = first; est = true; }
    }
    if (due && hu) due = endOfMonth(due);
    const dueKm = !t.dueOverride && l && l.km != null && t.km ? l.km + t.km : null;
    if (!due && dueKm == null) return { status: 'unknown' };

    const info = { due, dueKm, est, by: 'date' };
    if (t.snoozeUntil) {
      info.due = t.snoozeUntil; info.dueKm = null;
      info.status = now < t.snoozeUntil ? 'snoozed' : 'due';
      info.days = diffDays(now, t.snoozeUntil);
      return info;
    }
    let rank = 0;
    if (due) {
      info.days = diffDays(now, due);
      info.lead = leadDays(t);
      rank = info.days <= 0 ? 2 : info.days <= info.lead ? 1 : 0;
    }
    if (dueKm != null && v.data.km != null) {
      info.kmLeft = dueKm - v.data.km;
      const r = info.kmLeft <= 0 ? 2 : info.kmLeft <= Math.min(1000, t.km * .1) ? 1 : 0;
      if (r > rank || !due) { rank = Math.max(r, rank); info.by = 'km'; }
    }
    info.status = ['ok', 'soon', 'due'][rank];
    return info;
  }
  /* Vorwarnzeit: TÜV 4 Wochen, sonst 2 Wochen; bei sehr kurzen Abständen höchstens ein Viertel davon. */
  function leadDays(t) {
    const base = t.key === 'hu' ? 28 : 14;
    return t.months ? Math.min(base, Math.max(1, Math.floor(t.months * 30 / 4))) : base;
  }
  /* Aufschieben zählt ab Fälligkeit, bei Überfälligem ab heute. */
  function snoozeDate(v, t, n, unit, now = today()) {
    const i = dueInfo(v, t, now);
    const from = i.status !== 'due' && i.due && i.due > now ? i.due : now;
    return unit === 'months' ? addMonths(from, n) : addDays(from, n * 7);
  }
  const warnKey = (v, t) => v.id + ':' + t.id;
  /* Liefert alles, wovor jetzt gewarnt werden soll: fällig oder bald fällig,
     und in den letzten sieben Tagen noch nicht gemeldet. */
  function pendingWarnings(vehicles, warned, now = today()) {
    const out = [];
    for (const v of vehicles) for (const t of v.tasks) {
      const i = dueInfo(v, t, now);
      if (i.status !== 'due' && i.status !== 'soon') continue;
      const w = warned[warnKey(v, t)];
      if (!w || w > now || diffDays(w, now) >= 7) out.push({ v, t, i });
    }
    return out.sort(byUrgency);
  }
  const RANK = { due: 0, soon: 1, unknown: 2, snoozed: 3, ok: 4, off: 5 };
  const byUrgency = (a, b) => RANK[a.i.status] - RANK[b.i.status] || (a.i.due || '9999').localeCompare(b.i.due || '9999');
  function counts(v, now) {
    const c = { due: 0, soon: 0, unknown: 0, snoozed: 0, ok: 0, off: 0 };
    for (const t of v.tasks) c[dueInfo(v, t, now).status]++;
    return c;
  }
  const fmtDate = s => { const [y, m, d] = parts(s); return pad(d) + '.' + pad(m) + '.' + y; };
  const fmtNum = (n, dec = 1) => n == null ? '' : n.toLocaleString('de-DE', { maximumFractionDigits: dec });
  function dueText(t, i) {
    const n = (x, one, many) => x === 1 ? one : x + ' ' + many;
    switch (i.status) {
      case 'off': return 'Deaktiviert';
      case 'unknown': return 'Letzte Wartung unbekannt';
      case 'snoozed': return 'Aufgeschoben bis ' + fmtDate(i.due);
    }
    if (i.by === 'km') return i.kmLeft == null ? 'Bei ' + fmtNum(i.dueKm, 0) + ' km' : i.kmLeft <= 0 ? 'Fällig seit ' + fmtNum(i.dueKm, 0) + ' km' : 'In ' + fmtNum(i.kmLeft, 0) + ' km';
    if (i.days < 0) return 'Überfällig seit ' + n(-i.days, 'einem Tag', 'Tagen');
    if (i.days === 0) return 'Heute fällig';
    if (i.days <= 60) return 'Fällig in ' + n(i.days, 'einem Tag', 'Tagen');
    return 'Fällig am ' + fmtDate(i.due);
  }
  function intervalText(t) {
    if (t.key === 'tires' && t.season) return t.tireType === 'all' ? 'Jährliche Prüfung' : 'April und Oktober';
    const a = [];
    if (t.months) a.push(t.months === 1 ? 'jeden Monat' : t.months === 12 ? 'jedes Jahr' : t.months % 12 === 0 ? 'alle ' + t.months / 12 + ' Jahre' : 'alle ' + t.months + ' Monate');
    if (t.km) a.push('alle ' + fmtNum(t.km, 0) + ' km');
    const s = a.join(' oder ');
    return s ? s[0].toUpperCase() + s.slice(1) : 'Kein Abstand festgelegt';
  }
  return { TYPES, DRIVES, FUELS, TIRES, TEMPLATES, tpl, uid, today, iso, parts, diffDays, addDays, addMonths, endOfMonth, isDate, makeTask, syncTasks, last, dueInfo, leadDays, snoozeDate, warnKey, pendingWarnings, byUrgency, counts, fmtDate, fmtNum, dueText, intervalText };
})();

/* ---- IndexedDB ---- */
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((ok, no) => {
    const r = indexedDB.open('my-fuhrpark', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('vehicles', { keyPath: 'id' });
      d.createObjectStore('files', { keyPath: 'id' }).createIndex('vid', 'vid');
      d.createObjectStore('meta');
    };
    r.onsuccess = () => { r.result.onclose = () => { p = null; }; ok(r.result); };
    r.onerror = () => { p = null; no(r.error); };
  }));
  const run = async (stores, mode, fn) => {
    const d = await open();
    return new Promise((ok, no) => {
      const tx = d.transaction(stores, mode); let out;
      tx.oncomplete = () => ok(out && 'result' in out ? out.result : out);
      tx.onerror = tx.onabort = () => no(tx.error || new Error('Speichern abgebrochen'));
      out = fn(tx);
    });
  };
  return {
    run,
    all: s => run([s], 'readonly', tx => tx.objectStore(s).getAll()),
    get: (s, k) => run([s], 'readonly', tx => tx.objectStore(s).get(k)),
    put: (s, v, k) => run([s], 'readwrite', tx => { tx.objectStore(s).put(v, k); }),
    del: (s, k) => run([s], 'readwrite', tx => { tx.objectStore(s).delete(k); }),
    filesOf: vid => run(['files'], 'readonly', tx => tx.objectStore('files').index('vid').getAll(vid))
  };
})();
if (typeof module !== 'undefined') module.exports = { Logic };
