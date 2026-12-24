/* Kleiner ZIP-Schreiber/-Leser für Backups (ohne Kompression, Fotos sind schon komprimiert). */
const Zip = (() => {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const enc = new TextEncoder(), dec = new TextDecoder();
  const head = (sig, size, set) => { const b = new DataView(new ArrayBuffer(size)); b.setUint32(0, sig, true); set((o, v) => b.setUint16(o, v, true), (o, v) => b.setUint32(o, v, true)); return b.buffer; };

  /* entries: [{ name, blob }] */
  async function write(entries) {
    const parts = [], central = []; let off = 0;
    for (const { name, blob } of entries) {
      const n = enc.encode(name), c = crc(new Uint8Array(await blob.arrayBuffer())), z = blob.size;
      parts.push(head(0x04034b50, 30, (s, l) => { s(4, 20); s(6, 0x800); s(12, 0x21); l(14, c); l(18, z); l(22, z); s(26, n.length); }), n, blob);
      central.push(head(0x02014b50, 46, (s, l) => { s(4, 20); s(6, 20); s(8, 0x800); s(14, 0x21); l(16, c); l(20, z); l(24, z); s(28, n.length); l(42, off); }), n);
      off += 30 + n.length + z;
    }
    const size = central.reduce((a, b) => a + b.byteLength, 0);
    return new Blob([...parts, ...central, head(0x06054b50, 22, (s, l) => { s(8, entries.length); s(10, entries.length); l(12, size); l(16, off); })], { type: 'application/zip' });
  }

  /* Liefert Map(name -> async () => Blob) */
  async function read(file) {
    const tailAt = Math.max(0, file.size - 65557);
    const tail = new DataView(await file.slice(tailAt).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('kein ZIP');
    const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), start = tail.getUint32(e + 16, true);
    const buf = await file.slice(start, start + size).arrayBuffer(), d = new DataView(buf), out = new Map();
    for (let i = 0, p = 0; i < count; i++) {
      if (d.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP beschädigt');
      const method = d.getUint16(p + 10, true), c = d.getUint32(p + 16, true), z = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), at = d.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nl));
      out.set(name, async () => {
        const h = new DataView(await file.slice(at, at + 30).arrayBuffer());
        const s = at + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        let b = file.slice(s, s + z);
        if (method === 8) b = await new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        else if (method !== 0) throw new Error('ZIP-Verfahren nicht unterstützt');
        const bytes = await b.arrayBuffer();
        if (crc(new Uint8Array(bytes)) !== c) throw new Error('Datei beschädigt: ' + name);
        return new Blob([bytes]);
      });
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return out;
  }
  return { write, read };
})();
