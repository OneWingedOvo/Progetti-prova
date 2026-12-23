// Legge dai file MP4/MOV e WebM l'istante esatto di ogni fotogramma, senza decodificare il video.
// Restituisce i secondi in ordine crescente, oppure null se il formato non è riconosciuto.
export async function frameTimes(blob) {
  try {
    if (new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0) === 0x1A45DFA3) return webm(new DataView(await blob.arrayBuffer()));
    let moov, moofs = [];
    for (let p = 0; p + 8 <= blob.size;) {
      const h = new DataView(await blob.slice(p, p + 16).arrayBuffer());
      let size = h.getUint32(0); const type = tag(h, 4);
      if (p === 0 && !['ftyp', 'wide', 'moov', 'mdat', 'free', 'skip'].includes(type)) return null;
      if (size === 1) size = Number(h.getBigUint64(8)); else if (size === 0) size = blob.size - p;
      if (size < 8) break;
      if (type === 'moov' || type === 'moof') {
        const v = new DataView(await blob.slice(p, p + size).arrayBuffer());
        if (type === 'moov') moov = v; else moofs.push(v);
      }
      p += size;
    }
    return moov ? read(moov, moofs) : null;
  } catch { return null; }
}

// WebM, il formato del registratore di molti browser Android
function webm(v) {
  const OPEN = new Set([0x18538067, 0x1F43B675, 0x1549A966, 0x1654AE6B, 0xAE, 0xA0]);
  const uint = (p, n) => { let x = 0; while (n--) x = x * 256 + v.getUint8(p++); return x; };
  let p = 0, scale = 1e6, base = 0, num = 0, track = 0; const out = [];
  while (p + 2 < v.byteLength) {
    const idLen = Math.clz32(v.getUint8(p)) - 23; if (idLen > 4) break;
    const id = uint(p, idLen); p += idLen;
    const n = Math.clz32(v.getUint8(p)) - 23; if (n > 8) break;
    let size = v.getUint8(p) & (0xff >> n), open = size === 0xff >> n;
    for (let i = 1; i < n; i++) { const b = v.getUint8(p + i); size = size * 256 + b; open &&= b === 255; }
    p += n;
    if (OPEN.has(id)) continue; // si entra: i figli vengono letti di seguito
    if (open) break;
    if (id === 0x2AD7B1) scale = uint(p, size);
    else if (id === 0xE7) base = uint(p, size);
    else if (id === 0xD7) num = uint(p, size);
    else if (id === 0x83 && v.getUint8(p) === 1) track ||= num;
    else if ((id === 0xA3 || id === 0xA1) && (v.getUint8(p) & 127) === track) out.push((base + v.getInt16(p + 1)) * scale / 1e9);
    p += size;
  }
  return out.length < 5 ? null : out.sort((a, b) => a - b);
}

const tag = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));
function kids(b) {
  const out = [], { v } = b;
  for (let p = b.p; p + 8 <= b.end;) {
    let n = v.getUint32(p), head = 8;
    if (n === 1) { n = Number(v.getBigUint64(p + 8)); head = 16; } else if (n === 0) n = b.end - p;
    if (n < head) break;
    out.push({ v, type: tag(v, p + 4), p: p + head, end: Math.min(p + n, b.end) }); p += n;
  }
  return out;
}
const get = (b, ...path) => path.reduce((x, t) => x && kids(x).find(k => k.type === t), b);
const root = v => ({ v, p: 8, end: v.byteLength });

function read(mv, moofs) {
  const moov = root(mv);
  const trak = kids(moov).filter(k => k.type === 'trak').find(t => { const h = get(t, 'mdia', 'hdlr'); return h && tag(mv, h.p + 8) === 'vide'; });
  if (!trak) return null;
  const md = get(trak, 'mdia', 'mdhd'), scale = mv.getUint32(md.p + (mv.getUint8(md.p) ? 20 : 12));
  const tk = get(trak, 'tkhd'), id = mv.getUint32(tk.p + (mv.getUint8(tk.p) ? 20 : 12));
  const movieScale = (b => mv.getUint32(b.p + (mv.getUint8(b.p) ? 20 : 12)))(get(moov, 'mvhd'));
  const ticks = [];
  const stbl = get(trak, 'mdia', 'minf', 'stbl'), stts = get(stbl, 'stts'), ctts = get(stbl, 'ctts');
  let t = 0;
  if (stts) for (let i = 0, n = mv.getUint32(stts.p + 4); i < n; i++) {
    const c = mv.getUint32(stts.p + 8 + i * 8), d = mv.getUint32(stts.p + 12 + i * 8);
    for (let k = 0; k < c; k++) { ticks.push(t); t += d; }
  }
  if (ctts) for (let i = 0, s = 0, n = mv.getUint32(ctts.p + 4); i < n; i++) {
    const c = mv.getUint32(ctts.p + 8 + i * 8), o = mv.getInt32(ctts.p + 12 + i * 8);
    for (let k = 0; k < c && s < ticks.length; k++) ticks[s++] += o;
  }
  // File frammentati, come quelli creati dal registratore del browser
  const trex = get(moov, 'mvex') && kids(get(moov, 'mvex')).find(k => k.type === 'trex' && mv.getUint32(k.p + 4) === id);
  for (const v of moofs) for (const traf of kids(root(v)).filter(k => k.type === 'traf')) {
    const h = get(traf, 'tfhd'), f = v.getUint32(h.p) & 0xffffff;
    if (v.getUint32(h.p + 4) !== id) continue;
    let q = h.p + 8 + (f & 1 ? 8 : 0) + (f & 2 ? 4 : 0);
    const dflt = f & 8 ? v.getUint32(q) : trex ? mv.getUint32(trex.p + 12) : 0;
    const td = get(traf, 'tfdt');
    if (td) t = v.getUint8(td.p) ? Number(v.getBigUint64(td.p + 4)) : v.getUint32(td.p + 4);
    for (const r of kids(traf).filter(k => k.type === 'trun')) {
      const g = v.getUint32(r.p) & 0xffffff, n = v.getUint32(r.p + 4);
      let p = r.p + 8 + (g & 1 ? 4 : 0) + (g & 4 ? 4 : 0);
      for (let i = 0; i < n; i++) {
        const d = g & 0x100 ? v.getUint32(p) : dflt; if (g & 0x100) p += 4;
        if (g & 0x200) p += 4; if (g & 0x400) p += 4;
        const o = g & 0x800 ? v.getInt32(p) : 0; if (g & 0x800) p += 4;
        ticks.push(t + o); t += d;
      }
    }
  }
  if (ticks.length < 5) return null;
  ticks.sort((a, b) => a - b);
  // Edit list: ritardo iniziale e punto di inizio dei video tagliati
  let start = ticks[0], delay = 0, end = Infinity;
  const el = get(trak, 'edts', 'elst');
  if (el) {
    const v1 = mv.getUint8(el.p), n = mv.getUint32(el.p + 4), w = v1 ? 20 : 12; let real = 0;
    for (let i = 0; i < n; i++) {
      const p = el.p + 8 + i * w;
      const dur = v1 ? Number(mv.getBigUint64(p)) : mv.getUint32(p), media = v1 ? Number(mv.getBigInt64(p + 8)) : mv.getInt32(p + 4);
      if (media < 0) delay += dur / movieScale;
      else { real++; start = Math.max(start, media); if (dur && !moofs.length) end = media + dur / movieScale * scale; }
    }
    if (real > 1) return null; // montaggio con più spezzoni: tempi non ricavabili da qui
  }
  const out = ticks.filter(x => x >= start && x < end).map(x => (x - start) / scale + delay);
  return out.length < 5 ? null : out;
}
