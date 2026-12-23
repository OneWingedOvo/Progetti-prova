import { heightCm, marginCm, takeoffSpeed, features, findJumps, windowOf, refine, standingRatio } from './analysis.js';
import { frameTimes } from './mp4.js';

const $ = id => document.getElementById(id);
const num = (x, d = 1) => x.toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d });
const wait = ms => new Promise(r => setTimeout(r, ms));
const press = (box, on) => { for (const b of box.children) b.setAttribute('aria-pressed', on(b)); };
const TYPES = { libere: 'braccia libere', fianchi: 'mani sui fianchi' };
function show(id) { for (const m of ['home', 'camera', 'review']) $(m).hidden = m !== id; scrollTo(0, 0); if (id === 'home') render(); }
let toastTimer;
function toast(text, label, act) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  if (label) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { t.hidden = true; act(); }; t.append(b); }
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, label ? 8000 : 3500);
}

/* ---------- Archivio: sul telefono, e nello spazio privato della pagina quando c'è ---------- */
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
let jumps = ls.get('salto.jumps', []), pref = ls.get('salto.pref', { type: 'libere', delay: '10' }), remote = null;
const store = () => ls.set('salto.jumps', jumps);
const push = j => remote?.doc(j.id).set({ at: j.at, cm: j.cm, ms: j.ms, err: j.err, type: j.type, ...(j.tot ? { tot: j.tot } : {}) }).then(() => { j.synced = true; store(); }).catch(() => {});
function add(j) { jumps.push(j); jumps.sort((a, b) => a.at - b.at); const ok = store(); push(j); return ok || !!remote; }
function drop(j) { jumps = jumps.filter(x => x.id !== j.id); store(); remote?.doc(j.id).delete().catch(() => {}); render(); }
(async () => {
  try {
    const [db, user] = await Promise.all([window.claude?.use('db'), window.claude?.use('user')]);
    const id = await user?.id(); if (!db || !id) return;
    remote = db.collection('data/users/' + id);
    remote.onSnapshot(snap => {
      if (snap.metadata?.fromCache) return;
      const there = snap.docs.map(d => ({ id: d.id, ...d.data(), synced: true })), ids = new Set(there.map(d => d.id));
      const mine = jumps.filter(j => !j.synced && !ids.has(j.id));
      jumps = [...there, ...mine].filter(j => j.cm > 0).sort((a, b) => a.at - b.at); store(); mine.forEach(push);
      if (!$('home').hidden) render();
    }, () => {});
  } catch { /* senza archivio della pagina si usa solo il telefono */ }
})();

/* ---------- Muro graduato ---------- */
let tipFor = null;
const day = at => new Date(at).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
function render() {
  press($('filter'), b => b.dataset.t === pref.type);
  press($('mode'), b => b.dataset.m === (pref.mode || 'volo'));
  const all = pref.mode === 'tot', set = jumps.filter(j => j.type === pref.type && (!all || j.tot)).map(j => ({ ...j, cm: all ? j.tot : j.cm })), best = set.reduce((a, j) => !a || j.cm > a.cm ? j : a, null);
  const last = set.at(-1), three = set.slice(-3);
  $('score').innerHTML = best
    ? `<strong>${num(best.cm)}<small>cm</small></strong><p>Il tuo record, ${day(best.at)}<br>${set.length > 1 ? `Ultimo salto ${num(last.cm)} cm, media degli ultimi ${three.length}: ${num(three.reduce((s, j) => s + j.cm, 0) / three.length)} cm` : `Margine ± ${num(best.err)} cm`}</p>`
    : `<p class="empty">${all && jumps.length ? 'Nessun salto con questa misura. Riapri un video per averla.' : 'Il muro è vuoto. Lascia il primo segno.'}</p>`;
  drawBoard(set, best);
  $('log').hidden = !jumps.length;
  $('list').replaceChildren(...[...jumps].reverse().map(j => {
    const li = document.createElement('li');
    li.innerHTML = `<b>${num(j.cm)} <small>cm</small></b><span>${day(j.at)}, ${new Date(j.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}<br>${j.tot ? `${num(j.tot)} cm da in piedi (stima)<br>` : ''}${TYPES[j.type] || ''}, volo ${Math.round(j.ms)} ms, ± ${num(j.err)} cm</span>`;
    const b = document.createElement('button'); b.textContent = 'Elimina'; b.className = 'quiet';
    b.onclick = () => { drop(j); toast('Salto eliminato', 'Annulla', () => { add({ ...j, synced: false }); render(); }); };
    li.append(b); return li;
  }));
}
function drawBoard(set, best) {
  const box = $('board'), W = box.clientWidth, H = 270, pad = 14, L = 34;
  if (!W) return;
  const pts = set.slice(-Math.max(6, Math.floor((W - L) / 34)));
  const max = Math.max(50, Math.ceil(((best?.cm || 0) + 8) / 10) * 10), y = cm => H - 6 - cm / max * (H - pad - 6);
  let s = '';
  for (let c = 0; c <= max; c += 5) { const big = c % 10 === 0; s += `<path d="M${L} ${y(c)}H${big ? W : L + 10}" stroke="#fff" stroke-opacity="${big ? .32 : .6}" stroke-width="${c ? 1 : 3}"/>`; if (big && (max <= 60 || c % 20 === 0)) s += `<text x="${L - 8}" y="${y(c) + 5}" text-anchor="end">${c}</text>`; }
  const n = Math.max(pts.length, 6), gap = (W - L - 20) / n, w = Math.min(34, gap * .72);
  pts.forEach((j, i) => {
    const x = L + 14 + gap * (i + .5), top = j === best;
    s += `<path d="M${x - w / 2} ${y(j.cm)}h${w}" stroke="${top ? '#ffd84a' : '#fff'}" stroke-width="7" stroke-linecap="round"/>`;
    if (top || i === pts.length - 1) s += `<text x="${x}" y="${y(j.cm) - 10}" text-anchor="middle">${num(j.cm)}</text>`;
    s += `<rect class="hit" data-id="${i}" x="${x - gap / 2}" y="0" width="${gap}" height="${H}"/>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Altezza in centimetri degli ultimi ${pts.length} salti, in ordine di tempo. I valori sono nell'elenco dei tentativi.">${s}</svg>`;
  const tip = e => {
    const r = e.target.closest?.('.hit'); box.querySelector('.tip')?.remove(); if (!r) return;
    const j = pts[+r.dataset.id], d = document.createElement('div'); d.className = 'tip';
    d.textContent = `${num(j.cm)} cm ± ${num(j.err)}, ${day(j.at)}`; box.append(d);
    d.style.left = Math.min(W - d.offsetWidth, Math.max(0, +r.getAttribute('x') + gap / 2 - d.offsetWidth / 2)) + 'px';
    d.style.top = Math.min(H - 40, y(j.cm) + 14) + 'px';
  };
  box.onpointermove = box.onclick = tip; box.onpointerleave = () => box.querySelector('.tip')?.remove();
}
const boardSize = new ResizeObserver(() => { if (!$('home').hidden) render(); }); boardSize.observe($('board'));
$('filter').onclick = e => { const t = e.target.dataset.t; if (t) { pref.type = t; ls.set('salto.pref', pref); render(); } };
$('mode').onclick = e => { const m = e.target.dataset.m; if (m) { pref.mode = m; ls.set('salto.pref', pref); render(); } };
$('copy').onclick = async () => {
  const text = ['data\ttipo\tdallo stacco cm\tda in piedi cm (stima)\tmargine cm\tvolo ms', ...jumps.map(j => [new Date(j.at).toLocaleString('it-IT'), TYPES[j.type], num(j.cm), j.tot ? num(j.tot) : '', num(j.err), Math.round(j.ms)].join('\t'))].join('\n');
  try { await navigator.clipboard.writeText(text); toast('Copiato: incollalo in un foglio di calcolo'); } catch { toast('Il browser non permette di copiare da qui'); }
};
$('bars').innerHTML = [[240, 'fotogrammi/s, rallentatore'], [120, 'fotogrammi/s, rallentatore'], [60, 'fotogrammi/s'], [30, 'fotogrammi/s']].map(([f, t]) => { const m = marginCm(.5, 1 / f); return `<span>${f} ${t.split(',')[0]}</span><div><i style="width:${m / 4.2 * 62}%"></i>± ${num(m)} cm</div>`; }).join('');

/* ---------- Riconoscimento del corpo ---------- */
let poseReady, onLoad = () => {};
function loadPose() {
  return poseReady ??= (async () => {
    const res = await fetch('./vendor/pose_landmarker_lite.bin'); if (!res.ok) throw new Error('modello');
    const buf = new Uint8Array(5777746), rd = res.body.getReader(); let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; if (n + value.length > buf.length) throw new Error('modello'); buf.set(value, n); n += value.length; onLoad(n / buf.length); }
    const { PoseLandmarker } = await import('./vendor/vision_bundle.js');
    const at = f => new URL('./vendor/' + f, import.meta.url).href;
    return PoseLandmarker.createFromOptions({ wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') },
      { baseOptions: { modelAssetBuffer: buf.subarray(0, n), delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1 });
  })().catch(e => { poseReady = null; throw e; });
}

/* ---------- Video e fotogrammi ---------- */
const vid = $('vid'), cv = $('cv'), small = document.createElement('canvas');
let S = null; // sessione di misura in corso
const once = (el, ev, ms) => new Promise((ok, no) => { const t = setTimeout(() => done(no), ms), done = f => { clearTimeout(t); el.removeEventListener(ev, y); el.removeEventListener('error', n); f(); }, y = () => done(ok), n = () => done(no); el.addEventListener(ev, y); el.addEventListener('error', n); });
async function seek(t) {
  t = Math.min(Math.max(t, 0), Math.max(0, vid.duration - 1e-3));
  if (Math.abs(vid.currentTime - t) < 1e-5) return;
  const shown = vid.requestVideoFrameCallback ? new Promise(r => vid.requestVideoFrameCallback(r)) : wait(60);
  const done = once(vid, 'seeked', 4000).catch(() => {}); vid.currentTime = t; await done;
  await Promise.race([shown, wait(120)]);
}
// Punta a metà del fotogramma, così gli arrotondamenti non fanno vedere quello accanto
const mid = i => { const T = S.times; return i + 1 < T.length ? (T[i] + T[i + 1]) / 2 : T[i] + S.dt / 3; };
const nearest = t => { let a = 0, b = S.times.length - 1; while (a < b) { const m = (a + b) >> 1; if (S.times[m] < t) a = m + 1; else b = m; } return a; };

// Senza tempi nel file: si riproduce piano e si annota l'istante di ogni fotogramma mostrato.
// A velocità normale il telefono ne salta, e un video a 60 fps sembrerebbe a 30.
async function watch(from, to) {
  if (!vid.requestVideoFrameCallback) return [];
  const m = []; let go = true; const f = (_, d) => { m.push(d.mediaTime); if (go) vid.requestVideoFrameCallback(f); };
  await seek(from); vid.playbackRate = .25; vid.requestVideoFrameCallback(f);
  const stop = performance.now() + (to - from) * 4000 + 1500;
  await vid.play().catch(() => {});
  while (vid.currentTime < to && !vid.ended && performance.now() < stop) await wait(30);
  go = false; vid.pause(); vid.playbackRate = 1;
  return [...new Set(m)].sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > .002);
}
async function measureRate() {
  const m = await watch(0, Math.min(.8, vid.duration)), d = m.slice(1).map((x, i) => x - m[i]).sort((a, b) => a - b);
  return d.length > 5 ? d[d.length >> 1] : 1 / 60;
}
async function open(blob) {
  const me = S = { marks: [0, 0], which: 0, speed: 1, times: [0, 1], dt: 1, zoom: null, jumps: [], stop: false };
  show('review'); press($('which'), b => b.dataset.w === '0');
  $('msg').textContent = $('hint').textContent = $('result').textContent = ''; $('jumps').replaceChildren(); $('type').value = pref.type;
  cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); busy('Apro il video', 0); $('save').disabled = true;
  if (vid.src) URL.revokeObjectURL(vid.src);
  try {
    const ready = once(vid, 'loadeddata', 20000); vid.src = URL.createObjectURL(blob); vid.load();
    vid.play().then(() => vid.pause()).catch(() => {}); // iOS mostra i fotogrammi solo dopo un avvio
    await ready; vid.pause();
    if (!isFinite(vid.duration)) { vid.currentTime = 1e7; await once(vid, 'durationchange', 4000).catch(() => {}); await wait(150); vid.currentTime = 0; await wait(150); }
    if (!isFinite(vid.duration) || !vid.videoWidth) throw 0;
  } catch { if (S !== me) return; fail(); return; }
  let times = await frameTimes(blob);
  times = times?.filter(t => t < vid.duration + .05);
  if (!times || times.length < 5) { const dt = await measureRate(); times = Array.from({ length: Math.max(5, Math.floor(vid.duration / dt)) }, (_, i) => i * dt); me.guess = true; }
  if (S !== me) return;
  me.times = times; me.dt = (times.at(-1) - times[0]) / (times.length - 1);
  $('pos').max = times.length - 1; $('save').disabled = false;
  try { await analyse(me); } catch (e) { if (S === me && !me.stop) { console.warn(e); manual('Il riconoscimento automatico non è partito. Puoi segnare i due momenti a mano.'); } }
}
function fail() { $('busy').hidden = true; $('msg').textContent = 'Questo video non si apre nel browser. Prova a registrarlo in formato «più compatibile» (H.264) dalle impostazioni della fotocamera.'; }
function busy(t, v) { $('busy').hidden = false; $('busyMsg').textContent = t; $('bar').value = v; }
function manual(text) { S.stop = true; $('busy').hidden = true; S.marks = [Math.floor(S.times.length * .4), Math.floor(S.times.length * .6)]; $('msg').textContent = text; S.manual = true; S.ratio = null; sync(); }
$('skip').onclick = () => { if (S.times.length < 5) return; manual('Trova a mano i due momenti. Tocca i piedi nell\'immagine per ingrandirli.'); };

async function sample(me, pose, t) {
  await seek(t);
  const k = Math.min(1, 640 / Math.max(vid.videoWidth, vid.videoHeight)), w = small.width = Math.round(vid.videoWidth * k), h = small.height = Math.round(vid.videoHeight * k);
  small.getContext('2d').drawImage(vid, 0, 0, w, h);
  const f = features(vid.currentTime, pose.detect(small).landmarks[0], w, h); me.k = k; return f;
}
async function scan(me, pose, times, text) {
  const out = [];
  for (let i = 0; i < times.length; i++) { if (me.stop || S !== me) return null; out.push(await sample(me, pose, times[i])); busy(text, (i + 1) / times.length); if (i % 4 === 0) await wait(0); }
  return out;
}
async function analyse(me) {
  onLoad = p => { if (S === me && !me.stop) busy('Carico il riconoscimento del corpo (la prima volta sono circa 15 MB)', p); };
  const pose = await loadPose(); if (me.stop || S !== me) return;
  const a = me.times[0], D = me.times.at(-1) - a, n = Math.round(Math.min(360, Math.max(30, D / .1), me.times.length));
  me.step = D / n;
  const rough = await scan(me, pose, Array.from({ length: n }, (_, i) => a + (i + .5) * me.step), 'Cerco i salti'); if (!rough) return;
  me.rough = rough; me.jumps = findJumps(rough);
  if (!me.jumps.length) return manual(rough.filter(Boolean).length < n / 3 ? 'Non riesco a vedere tutto il corpo. Puoi segnare i due momenti a mano, oppure rifare il video un po\' più lontano.' : 'Non ho trovato un salto. Puoi segnare i due momenti a mano.');
  $('jumps').replaceChildren(...(me.jumps.length > 1 ? me.jumps.map((_, i) => { const b = document.createElement('button'); b.textContent = `Salto ${i + 1}`; b.onclick = () => pickJump(me, pose, i); return b; }) : []));
  await pickJump(me, pose, 0);
}
async function pickJump(me, pose, i) {
  if (me.working) return; me.working = true; me.stop = false;
  try {
    press($('jumps'), b => b === $('jumps').children[i]);
    const j = me.jumps[i]; const span = windowOf(j, me.step);
    if (me.guess && !j.fine) {
      busy('Leggo i fotogrammi del salto', 0);
      const real = await watch(Math.max(0, span[0]), Math.min(vid.duration, span[1])); if (S !== me || me.stop) return;
      if (real.length > 8) { me.times = [...me.times.filter(t => t < real[0] - .002), ...real, ...me.times.filter(t => t > real.at(-1) + .002)]; $('pos').max = me.times.length - 1; j.real = true; }
    }
    me.exact = !me.guess || !!j.real;
    const [a, b] = span.map(nearest);
    const every = Math.max(1, Math.ceil((b - a) / 72)), at = []; for (let k = a; k <= b; k += every) at.push(mid(k));
    const fine = j.fine ??= await scan(me, pose, at, 'Misuro stacco e atterraggio'); if (!fine) return;
    const r = refine(fine, j.L), k = me.k;
    me.ratio = r && standingRatio([...me.rough, ...fine], r, j.L); me.saved = null;
    me.manual = !r; me.which = 0; press($('which'), b => b.dataset.w === '0');
    me.marks = r ? [nearest(r.t0), nearest(r.t1)] : [nearest(j.from), nearest(j.to)];
    me.zoom = { x: j.x / k, y: (r?.ground ?? fine.find(Boolean).low) / k, s: j.L / k * .55 }; me.ground = r ? r.ground / k : null;
    if (r) { me.speed = r.speed; $('speed').value = r.speed; }
    $('msg').textContent = !r || !r.sure ? 'Ho trovato il salto, ma il riconoscimento è incerto: controlla bene i due fotogrammi e la velocità del video.' : r.speed > 1 ? `Salto trovato. Il video sembra rallentato ${r.speed}×: ne tengo conto nel calcolo.` : 'Salto trovato. Controlla i due fotogrammi prima di salvare.';
    $('busy').hidden = true; sync();
  } finally { me.working = false; }
}

/* ---------- Revisione ---------- */
let drawing = false, again = false;
async function draw() {
  if (drawing) { again = true; return; } drawing = true;
  do {
    again = false; const me = S; if (!me) break; await seek(mid(me.marks[me.which])); if (S !== me) break;
    const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 2); cv.width = r.width * d; cv.height = r.height * d;
    const c = cv.getContext('2d'), vw = vid.videoWidth, vh = vid.videoHeight, z = me.zoom && !me.full ? me.zoom : null;
    const k = z ? Math.min(cv.width, cv.height) / z.s : Math.min(cv.width / vw, cv.height / vh);
    const ox = cv.width / 2 - k * (z ? z.x : vw / 2), oy = z ? cv.height * .72 - k * z.y : cv.height / 2 - k * vh / 2;
    c.fillStyle = '#120b09'; c.fillRect(0, 0, cv.width, cv.height); c.drawImage(vid, ox, oy, vw * k, vh * k);
    if (me.ground != null) { c.strokeStyle = '#ffd84a'; c.lineWidth = 2 * d; c.setLineDash([8 * d, 6 * d]); c.beginPath(); c.moveTo(0, oy + me.ground * k); c.lineTo(cv.width, oy + me.ground * k); c.stroke(); }
    me.map = { k: k / d, ox: ox / d, oy: oy / d };
  } while (again);
  drawing = false;
}
function sync() {
  const me = S, i = me.marks[me.which];
  $('pos').value = i; $('zoom').hidden = !me.zoom; $('zoom').textContent = me.full ? 'Ingrandisci i piedi' : 'Tutta l\'immagine';
  $('hint').textContent = me.which ? 'Cerca il primo fotogramma in cui un piede tocca di nuovo terra.' : 'Cerca il primo fotogramma in cui nessuno dei due piedi tocca terra.';
  result(); draw();
}
function result() {
  const me = S, [a, b] = me.marks, t = (me.times[b] - me.times[a]) / me.speed, box = $('result');
  if (!(t > 0)) { box.innerHTML = '<div class="warn">L\'atterraggio deve venire dopo lo stacco.</div>'; $('save').disabled = true; me.out = null; return; }
  const cm = heightCm(t), dt = (me.times[b] - me.times[a]) / (b - a) / me.speed, err = marginCm(t, dt), bad = cm > 100 || t < .1;
  const tot = me.ratio ? cm * me.ratio : null, fps = Math.round(1 / dt); me.out = { cm, ms: t * 1000, err, tot }; $('save').disabled = bad;
  box.innerHTML = `<strong>${cm > 999 ? '—' : num(cm)}<small> cm</small></strong><div>dallo stacco, ± ${num(Math.min(err, 999))} cm per ogni fotogramma<br>${tot && cm < 100 ? `<b>circa ${num(tot, 0)} cm da in piedi</b> (stima)<br>` : ''}volo ${Math.round(t * 1000)} ms, stacco a ${num(takeoffSpeed(t))} m/s</div>`
    + (cm > 100 ? '<div class="warn">Più di un metro: quasi di sicuro il video è rallentato. Cambia la velocità qui sotto.</div>' : t < .1 ? '<div class="warn">Volo troppo breve per essere un salto. Controlla fotogrammi e velocità.</div>' : '')
    + (fps < 50 && me.exact !== false && !me.guess ? `<div class="warn">Video a ${fps} fotogrammi al secondo: troppo pochi per una misura precisa. Rifallo al rallentatore con la fotocamera del telefono.</div>` : '')
    + (me.guess && !me.exact ? '<div class="warn">Fotogrammi al secondo stimati: con questo formato la misura è meno affidabile.</div>' : '');
}
const move = i => { if (!$('busy').hidden) return; S.marks[S.which] = Math.min(S.times.length - 1, Math.max(0, i)); sync(); };
$('which').onclick = e => { const w = e.target.dataset.w; if (w) { S.which = +w; press($('which'), b => b.dataset.w === w); if ($('busy').hidden) sync(); } };
$('pos').oninput = e => move(+e.target.value);
document.querySelector('.steps').onclick = e => { const s = +e.target.dataset.s; if (s) move(S.marks[S.which] + s); };
$('speed').onchange = e => { S.speed = +e.target.value; result(); };
$('zoom').onclick = () => { S.full = !S.full; sync(); };
cv.onclick = e => { if (!S?.map || !(S.manual || S.full)) return; const r = cv.getBoundingClientRect(), m = S.map; S.zoom = { x: (e.clientX - r.left - m.ox) / m.k, y: (e.clientY - r.top - m.oy) / m.k, s: Math.min(vid.videoWidth, vid.videoHeight) * .4 }; S.full = false; sync(); };
addEventListener('keydown', e => { if ($('review').hidden || /SELECT|INPUT/.test(e.target.tagName)) return; const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); move(S.marks[S.which] + d * (e.shiftKey ? 10 : 1)); } });
addEventListener('resize', () => { if (!$('review').hidden && $('busy').hidden && S) draw(); });
$('save').onclick = () => {
  if (!S?.out) return;
  const key = S.marks.join() + S.speed; if (S.saved === key) return toast('Questo salto è già salvato'); S.saved = key;
  pref.type = $('type').value; ls.set('salto.pref', pref);
  const old = Math.max(0, ...jumps.filter(j => j.type === pref.type).map(j => j.cm)), o = S.out;
  const ok = add({ id: 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), cm: +o.cm.toFixed(2), ms: +o.ms.toFixed(1), err: +o.err.toFixed(2), type: pref.type, ...(o.tot ? { tot: +o.tot.toFixed(1) } : {}) });
  const more = S.jumps.length > 1; if (!more) close();
  toast(!ok ? 'Il browser non conserva i dati: copia il risultato prima di chiudere' : !old ? 'Primo segno sul muro' : o.cm - old > o.err ? `Nuovo record: ${num(o.cm - old)} cm in più` : o.cm > old ? 'Più alto del record, ma entro il margine di errore' : more ? 'Salvato. Puoi misurare un altro salto di questo video' : 'Salto salvato');
};
function close() { if (S) S.stop = true; S = null; vid.pause(); show('home'); }
$('back').onclick = close;
$('pick').onclick = () => $('file').click();
$('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };

/* ---------- Registrazione dentro l'app ---------- */
let stream = null, face = 'environment', run = 0, audio;
$('delay').value = pref.delay; $('delay').onchange = e => { pref.delay = e.target.value; ls.set('salto.pref', pref); };
const beep = (hz, ms) => { if (!audio) return; const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = hz; g.gain.value = .25; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + ms / 1000); };
function camOff() { run++; stream?.getTracks().forEach(t => t.stop()); stream = null; $('live').srcObject = null; $('count').textContent = ''; $('start').disabled = $('flip').disabled = false; }
async function camOn() {
  camOff(); const me = run;
  // Molti telefoni danno 30 fps se i 60 sono solo «graditi»: prima li si pretende
  const ask = frameRate => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate } });
  const s = await ask({ min: 50, ideal: 60 }).catch(e => { if (e.name === 'NotAllowedError') throw e; return ask({ ideal: 60 }); });
  if (me !== run) return s.getTracks().forEach(t => t.stop());
  const fps = Math.round(s.getVideoTracks()[0].getSettings().frameRate || 0);
  $('camFps').textContent = fps && fps < 50 ? `Qui la fotocamera arriva solo a ${fps} fotogrammi al secondo: un fotogramma sbagliato sposta il risultato di 4-5 cm. Per un numero affidabile usa il rallentatore del telefono e poi «Scegli un video».` : '';
  stream = s; $('live').srcObject = s; $('live').play().catch(() => {});
}
async function camera() {
  try { if (!window.MediaRecorder) throw 0; await camOn(); show('camera'); loadPose().catch(() => {}); }
  catch { camOff(); show('home'); toast('Qui la fotocamera non è disponibile. Registra con quella del telefono e poi scegli il video.'); }
}
$('rec').onclick = camera;
$('flip').onclick = () => { face = face === 'user' ? 'environment' : 'user'; camera(); };
$('camBack').onclick = () => { camOff(); show('home'); };
$('start').onclick = async () => {
  if (!stream) return; const me = run; $('start').disabled = $('flip').disabled = true;
  try { audio ??= new (window.AudioContext || webkitAudioContext)(); audio.resume(); } catch { /* senza suono */ }
  for (let n = +$('delay').value; n > 0; n--) { $('count').textContent = n; if (n <= 3) beep(660, 120); await wait(1000); if (me !== run) return; }
  const mime = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }), parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const end = new Promise(r => rec.onstop = r); rec.start(); beep(990, 400); $('count').textContent = 'Salta';
  await wait(8000); if (rec.state !== 'inactive') rec.stop(); await end; beep(440, 300); if (me !== run) return;
  camOff(); open(new Blob(parts, { type: mime }));
};

render();
if ('serviceWorker' in navigator && !window.claude && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
