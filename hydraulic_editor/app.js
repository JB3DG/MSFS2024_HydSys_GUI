'use strict';
/* global S:writable, simSw:writable */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n === undefined || Number.isNaN(n) ? '?' : String(+(+n).toPrecision(4));
const avg = a => a.length ? a.reduce((t, v) => t + v, 0) / a.length : 0;
let view = { x: 40, y: 40, k: 1 }, sel = new Set(), undo = [], redo = [], handle = null, diskTime = 0, simOn = false, tab = 'inspect', issues = [], T = null, libFilter = '', saved = '', dragLib = null, fltMode = '', fltFill = 0.7;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('msfsHyd.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('msfsHyd.' + k, JSON.stringify(v)); } catch (_) { /* private mode */ } } };

/* ===== State changes ===== */
const snap = () => JSON.stringify({ lines: S.lines, pos: S.pos, next: S.next });
function restore(t) { Object.assign(S, JSON.parse(t)); touch(); sel = new Set([...sel].filter(byId)); }
function edit(fn) {
  const before = snap(); fn(); touch();
  if (snap() !== before) { undo.push(before); if (undo.length > 100) undo.shift(); redo.length = 0; saveLayout(); }
  refresh();
}
function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); saveLayout(); refresh(); }
function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); saveLayout(); refresh(); }
const dirty = () => S && docText() !== saved;

/* ===== Tabs: each open file keeps its own document, view, selection, undo and file handle ===== */
let docs = [], cur = -1;
const BLANK = '[HYDRAULICS_SYSTEM_EX1]\r\nVersion = 2\r\n';
function stash() { if (cur >= 0 && docs[cur]) Object.assign(docs[cur], { S, view, sel, undo, redo, handle, diskTime, simSw, saved, simOn, dirty: dirty() }); }
function fresh(h, time) { view = { x: 40, y: 40, k: 1 }; sel = new Set(); undo = []; redo = []; handle = h || null; diskTime = time || 0; simSw = new Map(); simOn = false; saved = docText(); }
function show(i) {
  if (i === cur || !docs[i]) return; stash(); cur = i; const d = docs[i];
  ({ S, view, sel, undo, redo, handle, diskTime, simSw, saved, simOn } = d); touch(); hideMenu(); refresh();
}
function blankTab() { stash(); S = parseDoc(BLANK); touch(); fresh(); docs.push({ label: '' }); cur = docs.length - 1; refresh(); }
const docDirty = i => i === cur ? dirty() : docs[i].dirty;
const docName = i => (i === cur ? S : docs[i].S).name;
async function closeTab(i) {
  if (!docs[i]) return;
  if (docDirty(i) && !await ask('Close without saving?', `<p>${esc(tabLabels()[i])} has changes that were not saved.</p>`, 'Close')) return;
  if (i === cur) { docs.splice(i, 1); cur = -1; if (!docs.length) blankTab(); else show(Math.min(i, docs.length - 1)); }
  else { docs.splice(i, 1); if (i < cur) cur--; drawTabs(); }
  rememberTabs();
}
function tabLabels() {
  const base = docs.map((d, i) => d.label || docName(i)), seen = {};
  return base.map(b => { const n = base.filter(x => x === b).length; seen[b] = (seen[b] || 0) + 1; return n > 1 ? b + ' (' + seen[b] + ')' : b; });
}
function drawTabs() {
  const L = tabLabels();
  $('#tabs').innerHTML = docs.map((d, i) => `<div class="tabi ${i === cur ? 'on' : ''}" role="tab" aria-selected="${i === cur}" tabindex="0" data-doc="${i}" title="${esc(docName(i) + (d.label ? ' · ' + d.label : '') + '\nDouble-click to rename the tab. Middle-click to close.')}"><span>${esc(L[i])}</span>${docDirty(i) ? '<b aria-label="unsaved">•</b>' : ''}<button data-close="${i}" aria-label="Close ${esc(L[i])}" title="Close">×</button></div>`).join('') + '<button id="tabNew" title="New tab" aria-label="New tab">+</button>';
}
async function renameTab(i) {
  if (!await ask('Rename tab', `<p>Only the tab label changes, not the file name.</p><input id="tabName" value="${esc(docs[i].label || '')}" placeholder="${esc(docName(i))}" style="width:100%" spellcheck="false">`, 'Rename')) return;
  docs[i].label = ($('#tabName') || {}).value.trim(); drawTabs(); rememberTabs();
}
function rememberTabs() { stash(); idb('put', docs.filter(d => d.handle).map(d => ({ h: d.handle, label: d.label || '' })), 'tabs'); }

/* ===== Layout memory (kept outside the cfg) ===== */
const layoutOf = () => Object.fromEntries(Object.entries(S.pos).filter(([i]) => byId(+i)).map(([i, p]) => [key(byId(+i)), [Math.round(p.x), Math.round(p.y)]]));
function saveLayout() {
  if (!S || !Object.keys(S.pos).length) return; const all = store.get('layouts', []), me = { file: S.name, keys: layoutOf(), t: Date.now() };
  const i = all.findIndex(l => l.file === S.name && overlap(l.keys, me.keys) > 0.5); if (i >= 0) all.splice(i, 1);
  all.unshift(me); store.set('layouts', all.slice(0, 20));
}
function overlap(a, b) { const A = Object.keys(a), n = A.filter(k => k in b).length, u = new Set([...A, ...Object.keys(b)]).size; return u ? n / u : 0; }
function applyLayout(keys) { let n = 0; for (const t of NODET) for (const e of entries(t)) { const p = keys[key(e)]; if (p) { S.pos[e.id] = { x: p[0], y: p[1] }; n++; } } return n; }
function initLayout() {
  const want = Object.fromEntries(NODET.flatMap(t => entries(t)).map(e => [key(e), 1]));
  const best = store.get('layouts', []).filter(l => l.file === S.name).map(l => [overlap(l.keys, want), l]).sort((a, b) => b[0] - a[0])[0];
  S.pos = {}; autoLayout(); if (best && best[0] > 0.5) applyLayout(best[1].keys);
}

/* ===== Geometry ===== */
const W = 176;
function size(e) {
  if (e.type === 'junction') return { w: 14, h: 14 };
  if (e.type === 'reservoir') return { w: 150, h: 58 };
  if (e.type === 'ptu') return { w: W, h: 80 };
  if (e.type === 'actuator') return { w: W, h: Math.max(52, 16 + 20 * copies(e)) };
  return { w: W, h: 56 };
}
const centerOf = n => { const p = S.pos[n.id] || { x: 0, y: 0 }, z = size(n); return { x: p.x + z.w / 2, y: p.y + z.h / 2 }; };
function hubOf(l) { const x = lineEnds(l), c = [...x.ins, ...x.outs].filter(q => q.n).map(q => centerOf(q.n)); return { x: avg(c.map(p => p.x)), y: avg(c.map(p => p.y)) }; }
let G2 = null; // per-render geometry cache: which side of a reservoir each line uses
function geo() {
  if (G2) return G2; G2 = new Map(entries('reservoir').map(r => [r.id, { L: [], R: [] }]));
  for (const l of entries('line')) { const x = lineEnds(l), h = hubOf(l); for (const q of [...x.ins, ...x.outs]) if (q.n && q.n.type === 'reservoir') G2.get(q.n.id)[h.x >= centerOf(q.n).x ? 'R' : 'L'].push({ q, y: h.y }); }
  for (const [, s] of G2) for (const k of ['L', 'R']) s[k].sort((a, b) => a.y - b.y);
  return G2;
}
/* Fixed connection points. role 'src': the node feeds the line (it is in Inputs). 'dst': the line feeds the node. */
function portAt(n, role, port) {
  const h = size(n).h;
  if (n.type === 'pump') return role === 'dst' ? { r: 0, y: 24 } : port === 'Relief' ? { r: 1, y: h - 10 } : { r: 1, y: 24 };
  if (n.type === 'ptu') { const m = h / 2 - 13, p = h / 2 + 13; return { MotorInput: { r: 0, y: m }, MotorOutput: { r: 1, y: m - 6 }, MotorRelief: { r: 1, y: m + 6 }, PumpInput: { r: 0, y: p }, PumpOutput: { r: 1, y: p - 6 }, PumpRelief: { r: 1, y: p + 6 } }[port] || (role === 'src' ? { r: 1, y: p - 6 } : { r: 0, y: m }); }
  if (n.type === 'actuator') { if (role === 'src') return { r: 1, y: h / 2 }; const c = copies(n), k = Math.min(c, Math.max(1, +port || 1)); return { r: 0, y: 8 + (k - 0.5) * ((h - 16) / c) }; }
  if (n.type === 'reservoir') return { r: role === 'src' ? 1 : 0, y: 14 };
  return { r: role === 'src' ? 1 : 0, y: h / 2 };
}
function anchor(n, l, q, role) {
  const p = S.pos[n.id], z = size(n);
  if (n.type === 'junction') return { x: p.x + 7, y: p.y + 7, d: hubOf(l).x >= p.x + 7 ? 1 : -1 };
  if (n.type === 'reservoir') { const s = geo().get(n.id), k = s.L.some(a => a.q === q) ? 'L' : 'R', a = s[k], i = Math.max(0, a.findIndex(o => o.q === q)); return { x: p.x + (k === 'R' ? z.w : 0), y: p.y + 22 + (i + 0.5) * ((z.h - 26) / Math.max(1, a.length)), d: k === 'R' ? 1 : -1 }; }
  const f = portAt(n, role, q.port); return { x: p.x + (f.r ? z.w : 0), y: p.y + f.y, d: f.r ? 1 : -1 };
}
function cub(A, B) { const r = Math.max(30, Math.min(140, Math.hypot(A.x - B.x, A.y - B.y) / 2)); return [A, { x: A.x + A.d * r, y: A.y }, { x: B.x + B.d * r, y: B.y }, B]; }
const pd = P => `M${P[0].x} ${P[0].y}C${P[1].x} ${P[1].y} ${P[2].x} ${P[2].y} ${P[3].x} ${P[3].y}`;
function halve(P) { const m = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }), a1 = m(P[0], P[1]), a2 = m(P[1], P[2]), a3 = m(P[2], P[3]), b1 = m(a1, a2), b2 = m(a2, a3), c = m(b1, b2); return { h1: [P[0], a1, b1, c], h2: [c, b2, a3, P[3]], c, dx: b2.x - b1.x }; }
function wireGeo(l) {
  const x = lineEnds(l), I = x.ins.filter(q => q.n), O = x.outs.filter(q => q.n); if (!I.length || !O.length) return null;
  const A = I.map(q => anchor(q.n, l, q, 'src')), B = O.map(q => anchor(q.n, l, q, 'dst')), ch = chipsOf(l, x), cw = ch.reduce((t, c) => t + c.w + 4, -4);
  if (A.length === 1 && B.length === 1) { const h = halve(cub(A[0], B[0])); return { inP: [pd(h.h1)], outP: [pd(h.h2)], mx: h.c.x, my: h.c.y, fwd: h.dx >= 0 ? 1 : -1, ch, cw, hubs: [] }; }
  const ax = avg(A.map(a => a.x)), bx = avg(B.map(b => b.x)), dir = bx >= ax ? 1 : -1, m = (ax + bx) / 2, y = Math.round(avg([...A, ...B].map(p => p.y))), t = ch.length ? cw / 2 + 10 : 0;
  const Sp = { x: m - dir * t, y, d: -dir }, Ep = { x: m + dir * t, y, d: dir }, inP = A.map(a => pd(cub(a, Sp))), outP = B.map(b => pd(cub(Ep, b)));
  if (t) { inP.push(`M${Sp.x} ${y}L${m} ${y}`); outP.push(`M${m} ${y}L${Ep.x} ${y}`); }
  const hubs = []; if (A.length > 1 || (!t && A.length + B.length > 2)) hubs.push(['in', Sp]); if (t && B.length > 1) hubs.push(['out', Ep]);
  return { inP, outP, mx: m, my: y, fwd: dir, ch, cw, hubs };
}
function lineKind(l) { // ASME: drain lines are short dashes; return and suction lines are drawn lighter
  const x = lineEnds(l), I = x.ins.filter(q => q.n), O = x.outs.filter(q => q.n);
  if (I.length && I.every(q => /Relief$/.test(q.port))) return 'drain';
  if ((O.length && O.every(q => q.n.type === 'reservoir')) || (I.length && I.every(q => q.n.type === 'reservoir' || (q.n.type === 'actuator')))) return 'ret';
  return '';
}

/* ===== ASME Y32.10 / ISO 1219 symbols, drawn about (0,0) ===== */
const SYM = {
  reservoir: () => '<path d="M-15-8v17h30V-8"/><path d="M-6-15v19M6-15v10"/>',
  pump: e => { // fixed displacement pump: outlet triangle points out; drive below on a double-line shaft
    const t = e ? low(get(e, 'Type')) : ''; let s = '<circle r="10"/><path class="f" d="M10 0 4-4v8z"/>';
    if (t === 'electric') return s + '<path d="M-1.5 10v4M1.5 10v4"/><circle cy="19.5" r="5.5"/><text class="t" y="22.3">M</text>';
    if (t === 'manual') return s + '<path d="M0 10v5l-9 4"/><circle class="f" cx="-9" cy="19" r="1.6"/>';
    return s + '<path d="M-1.5 10v8M1.5 10v8"/>' + (e ? `<text class="t" x="11" y="19">${esc(t === 'apudriven' ? 'APU' : t === 'enginedriven' ? 'E' + (get(e, 'Index') || '') : '')}</text>` : '');
  },
  ptu: e => { // hydraulic motor (triangle in) on a shaft with a pump (triangle out)
    const r = e && boolv(get(e, 'Reversible'), false);
    return '<circle cy="-13" r="9"/><circle cy="13" r="9"/><path d="M-1.5-4v8M1.5-4v8"/><path class="f" d="M-9-16.5l5 3.5-5 3.5z"/><path class="f" d="M4 9.5l5 3.5-5 3.5z"/>' + (r ? '<path class="f" d="M4-16.5l5 3.5-5 3.5z"/><path class="f" d="M-9 9.5l5 3.5-5 3.5z"/>' : '');
  },
  actuator: e => /^(rotor|hoist)$/i.test(e ? get(e, 'Type') || '' : '') ? '<circle r="10"/><path class="f" d="M-10-3.5l5.5 3.5-5.5 3.5z"/><path d="M10 0h6"/>'
    : '<rect x="-16" y="-7" width="22" height="14"/><path d="M-6-7v14M-6 0h20"/>',
  junction: () => '<path d="M-14 0h28M0-14v28"/><circle class="f" r="3.5"/>'
};
const VSYM = { // valves on a line, flow left to right; [width, top, bottom, svg]
  check: () => [18, -9, 9, '<path d="M0 0h3M15 0h3"/><path d="M9-6 3 0l6 6"/><circle cx="10" r="4.6"/>'],
  accumulator: () => [18, -26, 6, '<path d="M0 0h18M9 0v-5"/><rect x="4" y="-23" width="10" height="18" rx="5"/><path d="M4-14h10"/><path class="f" d="M9-21.6l-2.4 3.6h4.8z"/>'],
  shutoff: (e, shut) => [24, -17, 9, '<path d="M0 0h4M20 0h4"/><path d="M4-6v12L12 0zM20-6v12L12 0z"/>' + (shut ? '<path class="f" d="M4-6v12L12 0zM20-6v12L12 0z"/>' : '') + (get(e, 'Circuit') || get(e, 'CircuitIndex') ? '<path d="M12 0v-9M7-15h10v6H7zM7-9l10-6"/>' : '<path d="M12 0v-8M8-8h8"/>')],
  pressurerelief: () => [24, -17, 12, PV.base + PV.nc + PV.spring + PV.pin],
  pressurereducer: () => [24, -17, 12, PV.base + PV.no + PV.spring + PV.pout],
  priority: () => [24, -17, 12, PV.base + PV.nc + PV.spring + PV.pin + '<path class="dash" d="M19-5h4v-9"/>'],
  differential: () => [24, -17, 12, PV.base + PV.no + PV.spring + PV.pin + PV.pout]
};
const PV = { base: '<path d="M0 0h5M19 0h5"/><rect x="5" y="-7" width="14" height="14"/>', nc: '<path d="M7-3.5h9"/><path class="f" d="M17-3.5l-3.6-2.2v4.4z"/>', no: '<path d="M7 0h9"/><path class="f" d="M17 0l-3.6-2.2v4.4z"/>',
  spring: '<path d="M12-7l-3-1.6 6-1.6-6-1.6 6-1.6-3-1.6"/>', pin: '<path class="dash" d="M2 0v10h10V7"/>', pout: '<path class="dash" d="M22 0v10H12V7"/>' };
function chipsOf(l, x) {
  const o = x.valves.map(v => { const k = low(get(v, 'Type') || 'shutoff'), shut = simOn ? !T.vo.get(v.id) : low(get(v, 'Type') || 'shutoff') === 'shutoff' && num(v, 'RestPosition', 0) === 0; const [w, t, b, svg] = (VSYM[k] || VSYM.shutoff)(v, shut); return { e: v, kind: 'valve', w, t, b, svg, st: simOn ? (T.vo.get(v.id) ? 'open' : 'shut') : '' }; });
  if (x.acc) { const [w, t, b, svg] = VSYM.accumulator(); o.push({ e: x.acc, kind: 'accumulator', w, t, b, svg, st: simOn && (T.charge.get(x.acc.id) || 0) > 0 ? 'chg' : '' }); }
  if (x.nr) { const [w, t, b, svg] = VSYM.check(); o.push({ e: null, kind: 'check', w, t, b, svg, st: '' }); }
  return o;
}

/* ===== Automatic layout: columns follow the flow from the reservoirs ===== */
const isReturnEnd = q => q.n.type === 'actuator' || /Relief$/.test(q.port) || q.port === 'MotorOutput';
function autoLayout() {
  const nodes = NODET.flatMap(t => entries(t)), succ = new Map(nodes.map(n => [n.id, new Set()])), pred = new Map(nodes.map(n => [n.id, new Set()])), linked = new Set(); S.pos = {};
  for (const l of entries('line')) { const x = lineEnds(l); for (const a of x.ins) for (const b of x.outs) { if (!a.n || !b.n || a.n === b.n) continue; linked.add(a.n.id); linked.add(b.n.id); if (isReturnEnd(a) || b.n.type === 'reservoir') continue; succ.get(a.n.id).add(b.n); pred.get(b.n.id).add(a.n); } }
  const back = new Set(), state = new Map(), roots = nodes.filter(n => n.type === 'reservoir' || !pred.get(n.id).size);
  const dfs = n => { state.set(n.id, 1); for (const m of succ.get(n.id)) { const s = state.get(m.id); if (s === 1) back.add(n.id + '>' + m.id); else if (!s) dfs(m); } state.set(n.id, 2); };
  [...roots, ...nodes].forEach(n => { if (!state.get(n.id)) dfs(n); });
  const rank = new Map(), indeg = new Map(nodes.map(n => [n.id, [...pred.get(n.id)].filter(p => !back.has(p.id + '>' + n.id)).length])), q = nodes.filter(n => !indeg.get(n.id));
  q.forEach(n => rank.set(n.id, n.type === 'reservoir' ? 0 : pred.get(n.id).size ? 1 : n.type === 'pump' || n.type === 'ptu' ? 1 : 0));
  while (q.length) { const n = q.shift(); for (const m of succ.get(n.id)) { if (back.has(n.id + '>' + m.id)) continue; rank.set(m.id, Math.max(rank.get(m.id) || 0, rank.get(n.id) + 1)); indeg.set(m.id, indeg.get(m.id) - 1); if (!indeg.get(m.id)) q.push(m); } }
  const lone = nodes.filter(n => !linked.has(n.id)), cols = [];
  for (const n of nodes) if (linked.has(n.id)) { const r = rank.get(n.id) || 0; (cols[r] = cols[r] || []).push(n); }
  const X = r => r * 250, cy = n => S.pos[n.id] ? S.pos[n.id].y + size(n).h / 2 : null, GAP = 22;
  const place = (r, keyOf) => {
    const c = cols[r]; if (!c) return; const k = c.map((n, i) => ({ n, k: keyOf(n), i })).sort((a, b) => (a.k ?? 1e9) - (b.k ?? 1e9) || a.i - b.i); let y = 0;
    for (const { n, k: want } of k) { const h = size(n).h, top = Math.max(y, want != null ? want - h / 2 : y); S.pos[n.id] = { x: X(r) + (n.type === 'junction' ? 80 : 0), y: Math.round(top) }; y = top + h + GAP; }
    cols[r] = k.map(o => o.n);
  };
  const near = set => { const v = [...set].map(cy).filter(v => v != null); return v.length ? avg(v) : null; };
  for (let r = 0; r < cols.length; r++) place(r, () => null);
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 1; r < cols.length; r++) place(r, n => near(pred.get(n.id)));
    for (let r = cols.length - 2; r >= 0; r--) place(r, n => near(succ.get(n.id)) ?? cy(n));
  }
  const y0 = Math.min(0, ...Object.values(S.pos).map(p => p.y)); for (const id in S.pos) S.pos[id].y -= y0;
  let y = Math.max(0, ...nodes.filter(n => S.pos[n.id]).map(n => S.pos[n.id].y + size(n).h)) + 60;
  lone.forEach((n, i) => { S.pos[n.id] = { x: (i % 6) * 200, y: y + Math.floor(i / 6) * 80 }; });
}

/* ===== Drawing ===== */
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
function subline(e) {
  const t = get(e, 'Type') || '';
  if (e.type === 'reservoir') return fmt(num(e, 'MaxCapacity')) + ' L';
  if (e.type === 'pump') { const lt = low(t); return (t.replace('Driven', '') || 'no type') + (lt === 'enginedriven' ? ' ' + (get(e, 'Index') || '?') : lt === 'electric' ? ' · ' + (get(e, 'Circuit') || 'no circuit') : '') + ' · ' + fmt(num(e, 'NormalPressure')) + ' psi'; }
  if (e.type === 'ptu') return fmt(num(e, 'NormalPressure')) + ' psi' + (boolv(get(e, 'Reversible'), false) ? ' · reversible' : '');
  if (e.type === 'actuator') return (t || 'no type') + ' · ' + (boolv(get(e, 'MasterCylinder'), false) ? 'master cyl' : fmt(num(e, 'MinimalPressure')) + ' psi') + (copies(e) > 1 ? ' · ×' + copies(e) : '');
  return '';
}
const stateOf = e => simOn ? nodeState(T, e) : '';
function portsOf(e) { // [role, port, label] for the drag handles
  if (e.type === 'pump') return [['dst', '', ''], ['src', '', ''], ['src', 'Relief', 'R']];
  if (e.type === 'ptu') return PTU_PORTS.map(p => [p === 'MotorInput' || p === 'PumpInput' ? 'dst' : 'src', p, p.replace(/^(Motor|Pump)/, m => m[0]).replace('Input', ' in').replace('Output', ' out').replace('Relief', ' rel')]);
  if (e.type === 'actuator') { const c = copies(e), o = []; for (let k = 1; k <= c; k++) o.push(['dst', c > 1 ? String(k) : '', c > 1 ? String(k) : '']); return [...o, ['src', '', '']]; }
  if (e.type === 'reservoir') return [['dst', '', ''], ['src', '', '']];
  return [];
}
function drawNode(e, bad) {
  const p = S.pos[e.id], z = size(e), st = stateOf(e), cls = [e.type, st, sel.has(e.id) ? 'sel' : '', bad ? 'bad-' + bad : ''].join(' '), P = simOn ? nodeP(T, e) : 0;
  const title = `<title>${esc(TYPES[e.type].key + '.' + e.index + '  ' + nm(e))}${simOn ? esc('\n' + fmt(P) + ' psi') : ''}</title>`;
  if (e.type === 'junction') return `<g class="jn ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<circle class="jring" data-port="any|" cx="7" cy="7" r="11"/><circle class="jdot" cx="7" cy="7" r="5.5"/><text x="7" y="-7">${esc(clip(nm(e), 22))}${simOn ? ' · ' + fmt(P) : ''}</text></g>`;
  let s = `<g class="node ${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})">${title}<rect class="box" width="${z.w}" height="${z.h}" rx="6"/>`;
  const sy = e.type === 'pump' ? 24 : e.type === 'reservoir' ? z.h / 2 + 4 : z.h / 2;
  const sub = simOn && e.type !== 'reservoir' ? `<text class="psi" x="56" y="35">${fmt(P)} psi${e.type === 'actuator' && !boolv(get(e, 'MasterCylinder'), false) ? ' · needs ' + fmt(num(e, 'MinimalPressure')) : ''}</text>` : `<text class="sub" x="56" y="${e.type === 'reservoir' ? 41 : 35}">${esc(clip(subline(e), 23))}</text>`;
  s += `<g class="sym" transform="translate(${e.type === 'reservoir' ? 26 : 28} ${sy})">${SYM[e.type](e)}</g><text class="nm" x="56" y="${e.type === 'reservoir' ? 26 : 20}">${esc(clip(nm(e), 17))}</text>${sub}`;
  if (simOn && e.type === 'pump') { const on = T.run.get(e.id); s += `<g class="sw ${on ? 'on' : ''}" data-sw="${e.id}" transform="translate(${z.w - 40} ${z.h - 17})"><title>${on ? 'Running. Click to stop.' : 'Stopped. Click to run.'}</title><rect width="26" height="13" rx="6.5"/><circle cx="${on ? 19 : 7}" cy="6.5" r="4.5"/></g>`; }
  for (const [role, port, lab] of portsOf(e)) {
    const f = portAt(e, role, port), x = f.r ? z.w : 0;
    s += `<circle class="port" data-port="${role}|${port}" cx="${x}" cy="${f.y}" r="5"><title>${esc(endRef(e, port) + (role === 'src' ? ' (feeds a line)' : ' (fed by a line)'))}</title></circle>`;
    if (lab) s += `<text class="plab" x="${f.r ? x - 8 : x + 8}" y="${f.y + 3}" text-anchor="${f.r ? 'end' : 'start'}">${esc(lab)}</text>`;
  }
  return s + '</g>';
}
function drawLine(l, bad) {
  const g = wireGeo(l); if (!g) return '';
  const x = lineEnds(l), kind = lineKind(l), pi = simOn ? T.Pin.get(l.id) || 0 : 0, po = simOn ? T.Pout.get(l.id) || 0 : 0, ci = simOn ? pi > 0 ? 'live' : 'dead' : '', co = simOn ? po > 0 ? 'live' : 'dead' : '';
  const tip = 'Line.' + l.index + '  ' + nm(l) + '\n' + x.ins.map(q => q.ref).join(', ') + '  →  ' + x.outs.map(q => q.ref).join(', ') + (simOn ? '\nin ' + fmt(pi) + ' psi, out ' + fmt(po) + ' psi' : '');
  let s = `<g class="wire ${sel.has(l.id) ? 'sel' : ''} ${bad ? 'bad-' + bad : ''} ${simOn ? 'sim' : ''}" data-id="${l.id}"><title>${esc(tip)}</title>`;
  s += [...g.inP, ...g.outP].map(d => `<path class="hit" d="${d}"/>`).join('') + g.inP.map(d => `<path class="ln ${kind} ${ci}" d="${d}"/>`).join('') + g.outP.map(d => `<path class="ln ${kind} ${co}" d="${d}"/>`).join('');
  s += g.hubs.map(([k, p]) => `<circle class="hub ${k === 'in' ? ci : co}" cx="${p.x}" cy="${p.y}" r="3.5"/>`).join('');
  if (g.ch.length) {
    let cx = g.mx - g.cw / 2;
    for (const c of g.fwd > 0 ? g.ch : g.ch.slice().reverse()) {
      const b = c.e && issues.find(i => i.id === c.e.id && i.sev !== 'info'), tt = c.e ? TYPES[c.e.type].label + ' ' + nm(c.e) + (c.kind === 'valve' ? ' · ' + (get(c.e, 'Type') || 'ShutOff') : '') + (simOn && c.kind !== 'check' ? '\nClick to ' + (c.kind === 'valve' ? (c.st === 'open' ? 'close' : 'open') : (c.st === 'chg' ? 'discharge' : 'charge')) : '') : 'Non-return: flows from inputs to outputs only';
      s += `<g class="chip ${c.kind} ${c.st} ${c.e && sel.has(c.e.id) ? 'sel' : ''} ${b ? 'bad-' + b.sev : ''}" ${c.e ? `data-chip="${c.e.id}"` : ''} transform="translate(${cx} ${g.my})${g.fwd < 0 ? ` translate(${c.w} 0) scale(-1 1)` : ''}"><title>${esc(tt)}</title><rect class="bg" x="-2" y="${c.t}" width="${c.w + 4}" height="${c.b - c.t}" rx="3"/><g class="sym">${c.svg}</g></g>`;
      cx += c.w + 4;
    }
  } else s += `<path class="arr" transform="translate(${g.mx} ${g.my})${g.fwd < 0 ? ' scale(-1 1)' : ''}" d="M-3-4 4 0-3 4z"/>`;
  return s + '</g>';
}
function draw() {
  G2 = null; if (!S) return;
  const bad = new Map(); for (const i of issues) if (i.id && i.sev !== 'info' && !(bad.get(i.id) === 'error')) bad.set(i.id, i.sev);
  let i = 0; for (const t of NODET) for (const e of entries(t)) if (!S.pos[e.id]) S.pos[e.id] = { x: 40 + 20 * i, y: 40 + 20 * i++ };
  $('#world').innerHTML = entries('line').slice().sort((a, b) => sel.has(a.id) - sel.has(b.id)).map(l => drawLine(l, bad.get(l.id))).join('') + NODET.flatMap(t => entries(t)).map(e => drawNode(e, bad.get(e.id))).join('');
  setView();
}
function setView() {
  $('#world').setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  const g = $('#grid'); g.setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k < 0.4 ? view.k * 5 : view.k})`); $('#zoom').textContent = Math.round(view.k * 100) + '%';
}
function bounds(ids) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const t of NODET) for (const e of entries(t)) { if (ids && !ids.has(e.id)) continue; const p = S.pos[e.id], z = size(e); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y - 14); x1 = Math.max(x1, p.x + z.w); y1 = Math.max(y1, p.y + z.h); } return x1 < x0 ? null : { x0, y0, x1, y1 }; }
function fit(ids, max) {
  const b = bounds(ids), r = $('#canvas').getBoundingClientRect(); if (!b || !r.width) return;
  view.k = Math.max(0.08, Math.min(max || 1.2, (r.width - 80) / (b.x1 - b.x0), (r.height - 80) / (b.y1 - b.y0))); view.x = (r.width - (b.x0 + b.x1) * view.k) / 2; view.y = (r.height - (b.y0 + b.y1) * view.k) / 2; setView();
}
function focusOn(id) {
  const e = byId(id); if (!e) return; sel = new Set([id]); let ids = [id];
  if (e.type === 'line') { const x = lineEnds(e); ids = [...x.ins, ...x.outs].filter(q => q.n).map(q => q.n.id); }
  else if (e.type === 'valve' || e.type === 'accumulator') ids = featLines(e).flatMap(l => { const x = lineEnds(l); return [...x.ins, ...x.outs].filter(q => q.n).map(q => q.n.id); });
  else if (!TYPES[e.type].node) ids = [];
  if (ids.length) { const b = bounds(new Set(ids)), r = $('#canvas').getBoundingClientRect(); view.k = Math.max(view.k, 0.8); view.x = r.width / 2 - (b.x0 + b.x1) / 2 * view.k; view.y = r.height / 2 - (b.y0 + b.y1) / 2 * view.k; }
  refresh();
}

/* ===== Panels ===== */
function refresh() {
  if (!S) return; issues = check(); T = simOn ? trace() : null; draw(); drawLib(); drawPanel(); drawBar();
}
const KEYS = `<span class="key"><svg viewBox="0 -7 34 14"><path class="sym" style="stroke:var(--fg)" d="M0 0h34"/></svg>pressure</span><span class="key"><svg viewBox="0 -7 34 14"><path class="sym" style="stroke:var(--fg);stroke-width:1.1" d="M0 0h34"/></svg>return / suction</span><span class="key"><svg viewBox="0 -7 34 14"><path class="sym" style="stroke:var(--fg);stroke-dasharray:5 3" d="M0 0h34"/></svg>drain</span>`;
function drawBar() {
  const n = c => issues.filter(i => i.sev === c).length;
  drawTabs(); document.title = (dirty() ? '• ' : '') + (tabLabels()[cur] || S.name) + ' – Hydraulics editor';
  $('#badge').innerHTML = n('error') || n('warn') ? (n('error') ? `<b class="error">${n('error')}</b>` : '') + (n('warn') ? `<b class="warn">${n('warn')}</b>` : '') : '';
  const v = version(); $('#ver').value = /^[12]$/.test(v || '') ? v : ''; $('#bUndo').disabled = !undo.length; $('#bRedo').disabled = !redo.length;
  $('#bSave').disabled = !dirty(); $('#bSim').setAttribute('aria-pressed', simOn);
  $('#legend').hidden = !entries().length;
  if (simOn) {
    const st = entries('actuator').map(stateOf), k = x => st.filter(y => y === x).length;
    $('#legend').innerHTML = `<span class="live">${k('live')} actuators pressurised</span><span class="low">${k('low')} below MinimalPressure</span><span class="dead">${k('dead')} dead</span><button id="simReset" title="Every pump except Manual running, every valve open, accumulators charged">Reset switches</button><button id="simRest" title="ShutOff valves at RestPosition: 0 closed, 1 open, -1 left open">Valves at rest</button><em>Click a pump switch, valve or accumulator to change it. Pressures follow the SDK rules roughly, not the sim’s solver.</em>`;
  } else $('#legend').innerHTML = KEYS + '<em>Symbols after ASME Y32.10 / ISO 1219. A dot joins three or more lines.</em>';
  $('#empty').hidden = entries().length > 0;
}
function libInfo(e) {
  if (e.type === 'valve') { const t = get(e, 'Type') || 'ShutOff'; return t === 'ShutOff' ? (get(e, 'Circuit') ? 'solenoid' : 'shut-off') : t.replace('Pressure', '') + ' ' + fmt(num(e, 'PressureThreshold', 0.9)); }
  if (e.type === 'accumulator') return fmt(num(e, 'NormalPressure')) + ' psi';
  if (e.type === 'trigger') return (get(e, 'Condition') || '?') + ' · ' + effv(get(e, 'Effects')).length;
  return '';
}
function drawLib() {
  const q = low(libFilter);
  $('#libs').innerHTML = LIBS.map(t => {
    const L = entries(t).filter(e => !q || low(nm(e)).includes(q));
    return `<section><h3>${TYPES[t].label}s<button data-new="${t}" aria-label="Add ${t}">+</button></h3>${L.map(e => `<div class="lib ${sel.has(e.id) ? 'sel' : ''}" draggable="${t !== 'trigger'}" tabindex="0" data-lib="${e.id}" title="${esc(nm(e) + (t === 'trigger' ? '' : ' · on ' + featLines(e).length + ' line(s)'))}"><span>${esc(nm(e))}</span><i>${esc(clip(libInfo(e), 16))}</i></div>`).join('') || (q ? '' : '<p>None</p>')}</section>`;
  }).join('');
}
function parts(f, items, ok) {
  return `<div class="f col"><label title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}</label><div class="parts" data-list="${f.k}">${items.map((r, i) => `<span class="part ${ok[i] ? '' : 'broken'}"><button class="lnk" data-go="${ok[i] && ok[i].id ? ok[i].id : ''}" title="${esc(ok[i] && ok[i].why ? ok[i].why : '')}">${esc(r)}</button><button data-mv="${i}" title="Move earlier" aria-label="Move ${esc(r)} earlier" ${i ? '' : 'disabled'}>◂</button><button data-rm="${i}" title="Remove" aria-label="Remove ${esc(r)}">×</button></span>`).join('')}`;
}
function field(e, f) {
  const s = seg(e, f.k), v = s ? (s.flag ? 'true' : s.value.trim()) : '', id = 'f_' + f.k, lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.req ? '<sup>*</sup>' : ''}${f.u ? `<i>${f.u}</i>` : ''}</label>`;
  if (f.t === 'ends') {
    const a = listv(v), ok = a.map(r => { const q = resolveEnd(r); if (!q) return null; const why = endProblem(q, f.dir); return why ? null : { id: q.n.id }; });
    return parts(f, a, ok) + `<select data-addpart="${f.k}" aria-label="Add ${f.k}"><option value="">Add…</option>${endOptions(f.dir).filter(o => !a.includes(o)).map(o => `<option>${esc(o)}</option>`).join('')}</select></div></div>`;
  }
  if (f.t === 'reflist') { const a = listv(v), ok = a.map(r => resolve(r, f.to)); return parts(f, a, ok) + `<select data-addpart="${f.k}" aria-label="Add ${f.k}"><option value="">Add…</option>${entries(f.to[0]).filter(x => !a.includes(nm(x))).map(x => `<option>${esc(nm(x))}</option>`).join('')}</select></div></div>`; }
  if (f.t === 'effects') {
    const a = effv(v), ok = a.map(effTarget), opts = Object.keys(EFFECTS).flatMap(k => entries(EFFECTS[k]).map(x => k + '.' + nm(x)));
    return parts(f, a.map(x => x.raw), ok) + `<select data-addpart="${f.k}" aria-label="Add effect"><option value="">Add…</option>${opts.map(o => `<option>${esc(o)}</option>`).join('')}</select></div></div>`;
  }
  if (f.t === 'flag') return `<div class="f">${lab}<span><input id="${id}" type="checkbox" data-flag="${f.k}" ${v ? 'checked' : ''} style="width:auto"></span></div>`;
  if (f.t === 'ref') { const t = resolve(v, f.to), o = f.to.flatMap(x => entries(x)); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${v && !t ? 'broken' : ''}"><option value="">—</option>${v && !o.some(x => nm(x) === v) ? `<option selected>${esc(v)}</option>` : ''}${o.map(x => `<option ${nm(x) === v ? 'selected' : ''}>${esc(nm(x))}</option>`).join('')}</select>${t ? `<button data-go="${t.id}" title="Go to ${esc(nm(t))}" aria-label="Go to ${esc(nm(t))}">→</button>` : ''}</span></div>`; }
  if (f.t === 'enum' && f.opts.length < 12) return `<div class="f">${lab}<select id="${id}" data-k="${f.k}"><option value="">${f.def ? f.def + ' (default)' : '—'}</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
  if (f.t === 'enum') return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" list="dl_${f.k}" value="${esc(v)}" spellcheck="false"><datalist id="dl_${f.k}">${f.opts.map(o => `<option value="${o}">`).join('')}</datalist></div>`;
  if (f.t === 'bool') { const u = low(v); return `<div class="f">${lab}<select id="${id}" data-k="${f.k}"><option value="">${f.def} (default)</option>${['true', 'false', 'Yes', 'No', '1', '0'].map(o => `<option ${low(o) === u ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`; }
  return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" placeholder="${esc(f.def || '')}" spellcheck="false"></div>`;
}
function fltPanel() {
  const t = trace(fltMode || undefined), text = flt(t, fltFill).join('\r\n');
  return `<div class="flt"><div class="f"><label for="fltMode">State</label><select id="fltMode"><option value="">Trace switches</option><option value="cold" ${fltMode === 'cold' ? 'selected' : ''}>Cold and dark</option><option value="run" ${fltMode === 'run' ? 'selected' : ''}>Engines running</option></select></div>
  <div class="f"><label for="fltFill">Reservoir fill</label><input id="fltFill" type="number" min="0" max="1" step="0.05" value="${fltFill}"></div>
  <p class="hint">Paste over the [HYDRAULICS_SYSTEM_EX1.0] section of each FLT. Pressures are 97.5% of NormalPressure, where EX1 pumps settle; parts without pressure read 14.5 psi. Valves, accumulators and Manual or Electric pumps follow the trace switches. PTUs are left out.</p>
  <textarea readonly spellcheck="false" aria-label="FLT section">${esc(text)}</textarea><div class="row"><button data-act="fltcopy">Copy</button><span class="hint">${text.split('\r\n').length - 1} entries</span></div></div>`;
}
function drawPanel() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const P = $('#panel');
  if (tab === 'issues') {
    const by = {}; for (const i of issues) (by[i.sev + '|' + i.rule] = by[i.sev + '|' + i.rule] || []).push(i);
    P.innerHTML = Object.entries(by).map(([k, a]) => { const [s, r] = k.split('|'); return `<details class="iss" ${s !== 'info' && a.length < 12 ? 'open' : ''}><summary><b class="${s}"></b>${esc(r)}<i>${a.length}</i></summary>${a.map(i => `<button data-go="${i.id || ''}">${esc(i.msg)}</button>`).join('')}</details>`; }).join('') || '<p class="hint">No problems found.</p>'; return;
  }
  if (tab === 'cfg') { const c = changes(); P.innerHTML = `<p class="hint">${c.length ? 'Lines that differ from the opened file.' : 'No changes yet.'}</p>${diffHtml(c)}<div class="row"><button data-act="copy">Copy [HYDRAULICS_SYSTEM_EX1] section</button></div>`; return; }
  if (tab === 'flt') { const keep = P.scrollTop; P.innerHTML = fltPanel(); P.dataset.for = ''; P.scrollTop = keep; return; }
  const ids = [...sel], e = ids.length === 1 ? byId(ids[0]) : null;
  if (!e) {
    P.innerHTML = ids.length > 1 ? `<p class="hint">${ids.length} selected</p><div class="row"><button data-act="del" class="danger">Delete</button><button data-act="dup">Duplicate</button></div>`
      : `<p class="hint">Select a component or line to edit it.</p><ul class="hint"><li>Drag from a port to another component to add a line. Drop on a line to add another input or output to it.</li><li>Drag a valve or accumulator from the left onto a line.</li><li>Shift-drag to box select. Right-click to add.</li><li>Trace pressure (T) shows where pressure reaches. Click pumps, valves and accumulators to switch them.</li></ul>`; P.dataset.for = ''; return;
  }
  const u = TYPES[e.type].lib ? users(e) : [], mine = issues.filter(i => i.id === e.id);
  let h = `<header><span class="tag">${TYPES[e.type].label}</span><label>${e.typeRaw}.<input id="idx" type="number" min="1" value="${e.index}" aria-label="Index"></label></header>`;
  if (mine.length) h += `<div class="mine">${mine.map(i => `<p><b class="${i.sev}"></b><span>${esc(i.msg.replace(nm(e) + ': ', ''))}</span></p>`).join('')}</div>`;
  for (const g of TYPES[e.type].groups) h += `<div class="group">${g.title ? `<h4>${g.title}</h4>` : ''}${g.f.filter(f => !f.when || f.when(e) || seg(e, f.k)).map(f => field(e, f)).join('')}</div>`;
  const known = new Set(fieldsOf(e.type).map(f => low(f.k))), extra = e.segs.filter(s => s.raw == null && !known.has(low(s.key)));
  if (extra.length) h += `<div class="group"><h4>Other keys</h4>${extra.map(s => field(e, { k: s.key, t: s.flag ? 'flag' : 'str', d: 'Not in the SDK page for this component' })).join('')}</div>`;
  if (simOn && TYPES[e.type].node && e.type !== 'reservoir') h += `<div class="group"><h4>Trace</h4>${e.type === 'actuator' && copies(e) > 1 ? Array.from({ length: copies(e) }, (_, k) => `<div class="f"><label>${esc(nm(e) + '_' + (k + 1))}</label><span>${fmt(portP(T, e, String(k + 1)))} psi</span></div>`).join('') : `<div class="f"><label>Pressure</label><span>${fmt(nodeP(T, e))} psi</span></div>`}</div>`;
  if (simOn && e.type === 'line') h += `<div class="group"><h4>Trace</h4><div class="f"><label>Input side</label><span>${fmt(T.Pin.get(e.id) || 0)} psi</span></div><div class="f"><label>Output side</label><span>${fmt(T.Pout.get(e.id) || 0)} psi</span></div></div>`;
  if (TYPES[e.type].node) { const L = linesOf(e); if (L.length) h += `<div class="group"><h4>Lines</h4>${L.map(l => { const x = lineEnds(l), feeds = x.ins.some(q => q.n === e), o = (feeds ? x.outs : x.ins).filter(q => q.n).map(q => nm(q.n)).join(', '); return `<button class="lnk blk" data-go="${l.id}">${feeds ? '→' : '←'} ${esc(o || '?')} <i>${esc(nm(l))}</i></button>`; }).join('')}</div>`; }
  if (e.type === 'valve' || e.type === 'accumulator') { const L = featLines(e); if (L.length) h += `<div class="group"><h4>On lines</h4>${L.map(l => `<button class="lnk blk" data-go="${l.id}">${esc(nm(l))}</button>`).join('')}</div>`; }
  if (u.length && e.type === 'valve') { const tg = u.filter(x => x.type === 'trigger'); if (tg.length) h += `<div class="group"><h4>Triggers</h4>${tg.map(x => `<button class="lnk blk" data-go="${x.id}">${esc(nm(x))} <i>${esc(get(x, 'Condition') || '')}</i></button>`).join('')}</div>`; }
  if (e.type === 'pump') { const tg = users(e); if (tg.length) h += `<div class="group"><h4>Triggers</h4>${tg.map(x => `<button class="lnk blk" data-go="${x.id}">${esc(nm(x))} <i>${esc(get(x, 'Condition') || '')}</i></button>`).join('')}</div>`; }
  h += `<div class="group"><div class="f"><label for="cmt">Comment</label><input id="cmt" value="${esc(e.comment.trim().replace(/^(;|\/\/)\s*/, ''))}"></div><pre>${esc(lineText(e))}</pre></div><div class="row">${e.type === 'line' ? '<button data-act="rev">Swap direction</button>' : '<button data-act="dup">Duplicate</button>'}<button data-act="del" class="danger">Delete</button></div>`;
  const keep = document.activeElement && P.contains(document.activeElement) ? document.activeElement.id : '', top = P.dataset.for === String(e.id) ? P.scrollTop : 0;
  P.innerHTML = h; P.dataset.for = e.id; P.scrollTop = top; if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}
const diffHtml = c => `<pre class="diff">${c.map(([s, t]) => `<span class="${s === '+' ? 'add' : 'del'}">${s} ${esc(t)}</span>`).join('')}</pre>`;
let toastT; function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = bad ? 'bad show' : 'show'; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad ? 6000 : 2600); }
function ask(title, html, ok) {
  return new Promise(res => { const d = $('#dlg'); d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><div class="body">${html}</div><div class="row end"><button value="">Cancel</button><button value="ok" class="pri">${esc(ok)}</button></div></form>`; d.firstChild.onsubmit = ev => { ev.preventDefault(); d.close(); res(!!ev.submitter && ev.submitter.value === 'ok'); }; d.oncancel = () => res(false); d.showModal(); });
}

/* ===== Editing actions ===== */
const DEF = { reservoir: { Name: 'Reservoir', MaxCapacity: 10 }, pump: { Name: 'Pump', Type: 'EngineDriven', NormalPressure: 3000, NominalDisplacement: 1800, Index: 1 }, ptu: { Name: 'PTU', NormalPressure: 3000, NominalDisplacement: 1200 },
  actuator: { Name: 'Actuator', Type: 'Custom', MinimalPressure: 1000, LiquidConsumption: 100 }, junction: { Name: 'Junction' }, valve: { Name: 'Valve', Type: 'ShutOff' },
  accumulator: { Name: 'Accumulator', NormalPressure: 3000, InitialPressure: 1000, Capacity: 800 }, trigger: { Condition: 'AutoStart' } };
const props = t => Object.assign({}, DEF[t], DEF[t].Name ? { Name: uniqueName(DEF[t].Name) } : {});
function create(type, x, y) {
  edit(() => { const e = addEntry(type, props(type)); if (TYPES[type].node) { const z = size(e); S.pos[e.id] = { x: snapG(x - z.w / 2), y: snapG(y - z.h / 2) }; } sel = new Set([e.id]); tab = 'inspect'; });
}
const snapG = v => Math.round(v / 10) * 10;
function defPort(n, role) {
  if (n.type === 'ptu') return role === 'src' ? 'PumpOutput' : 'MotorInput';
  if (n.type === 'actuator' && role === 'dst' && copies(n) > 1) { const fed = new Set(linesOf(n).flatMap(l => lineEnds(l).outs.filter(q => q.n === n).map(q => q.port))); for (let k = 1; k <= copies(n); k++) if (!fed.has(String(k))) return String(k); return '1'; }
  return '';
}
function connect(a, b) { // a feeds b; each {n, port}
  if (a.n === b.n) return;
  edit(() => { const l = addEntry('line', { Name: uniqueName(nm(a.n) + 'To' + nm(b.n)), Inputs: endRef(a.n, a.port), Outputs: endRef(b.n, b.port) }); sel = new Set([l.id]); tab = 'inspect'; });
}
function addEnd(l, k, ref) { const a = listv(get(l, k)); if (a.includes(ref)) return toast(ref + ' is already on ' + nm(l) + '.'); edit(() => { set(l, k, [...a, ref].join(',')); sel = new Set([l.id]); tab = 'inspect'; }); }
function dropOn(lib, target) {
  if (!target) return; const t = lib.type;
  if (target.type === 'line') {
    if (t === 'valve') { const a = listv(get(target, 'Valves')); if (a.includes(nm(lib))) return toast(nm(lib) + ' is already on this line.'); return edit(() => { set(target, 'Valves', [...a, nm(lib)].join(',')); sel = new Set([target.id]); }); }
    if (t === 'accumulator') { const was = get(target, 'Accumulator'); if (was) toast('Replaced ' + was + '. A line holds one accumulator.'); return edit(() => { set(target, 'Accumulator', nm(lib)); sel = new Set([target.id]); }); }
  }
  toast('A ' + t + ' goes on a line.', true);
}
function insertJunction(l, w) {
  edit(() => { const j = addEntry('junction', { Name: uniqueName(nm(l) + '_J') }); S.pos[j.id] = { x: snapG(w.x - 7), y: snapG(w.y - 7) }; const outs = get(l, 'Outputs'); set(l, 'Outputs', nm(j)); addEntry('line', { Name: uniqueName(nm(j) + 'Out'), Inputs: nm(j), Outputs: outs }); sel = new Set([j.id]); });
}
const swapLine = e => edit(() => { const i = get(e, 'Inputs') || '', o = get(e, 'Outputs') || ''; set(e, 'Inputs', o); set(e, 'Outputs', i); });
function delSel() { if (!sel.size) return; const n = sel.size; edit(() => { [...sel].map(byId).filter(Boolean).forEach(removeEntry); sel.clear(); }); toast('Deleted ' + n + '. Ctrl+Z brings it back.'); }
function dupSel() {
  const src = [...sel].map(byId).filter(e => e && e.type !== 'line'); if (!src.length) return;
  edit(() => { sel = new Set(src.map(e => { const p = {}; e.segs.forEach(s => { if (s.raw == null) p[s.key] = s.flag ? true : s.value; }); if (p.Name) p.Name = uniqueName(nm(e)); const n = addEntry(e.type, p); if (S.pos[e.id]) S.pos[n.id] = { x: S.pos[e.id].x + 30, y: S.pos[e.id].y + 60 }; return n.id; })); });
}

/* ===== File handling ===== */
async function load_(name, bytes, h, time, label) {
  if (h) for (let i = 0; i < docs.length; i++) {
    const o = i === cur ? handle : docs[i].handle; if (o && o.isSameEntry && await o.isSameEntry(h).catch(() => false)) { show(i); toast(tabLabels()[i] + ' is already open.'); return false; }
  }
  const d = decodeBytes(bytes), doc = parseDoc(d.text); doc.enc = d.enc; doc.bom = d.bom; doc.name = name;
  const reuse = cur >= 0 && !handle && !dirty() && !entries().length && !docs[cur].label;
  stash(); S = doc; touch();
  fresh(h, time); if (reuse) docs[cur] = { label: label || '' }; else { docs.push({ label: label || '' }); cur = docs.length - 1; }
  initLayout(); refresh(); fit();
  if (!hasSection()) toast(name + (/^\s*\[HYDRAULIC_SYSTEM\]/im.test(d.text) ? ' has only the legacy [HYDRAULIC_SYSTEM] section.' : ' has no [HYDRAULICS_SYSTEM_EX1] section.') + ' One is added with the first component.');
  if (h) rememberTabs(); return true;
}
async function openFile() {
  try {
    if (window.showOpenFilePicker) { const hs = await showOpenFilePicker({ multiple: true, types: [{ description: 'systems.cfg', accept: { 'text/plain': ['.cfg'] } }] }); for (const h of hs) await openHandle(h); }
    else $('#pick').click();
  } catch (x) { if (x.name !== 'AbortError') toast(x.message, true); }
}
async function openHandle(h, label) { const f = await h.getFile(); return load_(f.name, new Uint8Array(await f.arrayBuffer()), h, f.lastModified, label); }
async function saveFile(as) {
  if (!S) return; const c = changes();
  if (!as && !c.length) return;
  const err = issues.filter(i => i.sev === 'error').length;
  if (!await ask(as ? 'Save as' : 'Save ' + S.name, (err ? `<p><b class="error"></b> ${err} error${err > 1 ? 's' : ''} still open on the Issues tab.</p>` : '') + `<p>${c.filter(x => x[0] === '+').length} lines added or changed, ${c.filter(x => x[0] === '-').length} replaced or removed. Everything else is written back unchanged.</p>` + diffHtml(c), handle && !as ? 'Write to disk' : 'Choose location')) return;
  const bytes = encodeText(docText());
  try {
    let h = handle;
    if (!window.showSaveFilePicker && (as || !h)) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = S.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    else {
      if (as || !h) h = await showSaveFilePicker({ suggestedName: S.name, types: [{ description: 'cfg', accept: { 'text/plain': ['.cfg'] } }] });
      else if ((await h.getFile()).lastModified !== diskTime && !await ask('The file changed on disk', '<p>Another program edited it since you opened it. Writing now replaces those edits.</p>', 'Replace')) return;
      const w = await h.createWritable(); await w.write(bytes); await w.close(); handle = h; const f = await h.getFile(); diskTime = f.lastModified; S.name = f.name;
    }
    saved = docText(); S.lines.forEach(l => { if (l.k === 'e') { l.raw = lineText(l); l.dirty = false; } }); S.orig = S.lines.map(l => ({ id: l.id, text: l.raw })); undo = []; redo = []; saveLayout(); refresh(); rememberTabs(); toast('Saved ' + S.name);
  } catch (x) { if (x.name !== 'AbortError') toast('Not saved: ' + x.message, true); }
}
function idb(op, v, k = 'last') { return new Promise(res => { try { const r = indexedDB.open('msfsHyd', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onerror = () => res(null); r.onsuccess = () => { try { const t = r.result.transaction('h', 'readwrite').objectStore('h'), q = op === 'put' ? t.put(v, k) : t.get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } }; } catch (_) { res(null); } }); }
function exportLayout() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ file: S.name, layout: layoutOf() }, null, 1)], { type: 'application/json' })); a.download = S.name.replace(/\.cfg$/i, '') + '.hyd-layout.json'; a.click(); }

/* ===== Canvas input ===== */
const cv = $('#canvas'), toWorld = ev => { const r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k }; };
const hitEl = ev => document.elementFromPoint(ev.clientX, ev.clientY);
const hitEntry = ev => { const el = hitEl(ev), g = el && el.closest('[data-id]'); return g ? byId(+g.dataset.id) : null; };
cv.addEventListener('wheel', ev => { ev.preventDefault(); const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, k = Math.max(0.08, Math.min(3, view.k * Math.exp(-ev.deltaY * 0.0015))); view.x = mx - (mx - view.x) * k / view.k; view.y = my - (my - view.y) * k / view.k; view.k = k; setView(); }, { passive: false });
let raf = 0; const redrawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
function portPoint(e, role, port) { const p = S.pos[e.id], z = size(e); if (e.type === 'junction') return { x: p.x + 7, y: p.y + 7, d: 1 }; const f = portAt(e, role, port); return { x: p.x + (f.r ? z.w : 0), y: p.y + f.y, d: f.r ? 1 : -1 }; }
const flip = id => { const e = byId(id), k = key(e), on = e.type === 'pump' ? T.run.get(e.id) : e.type === 'valve' ? T.vo.get(e.id) : (T.charge.get(e.id) || 0) > 0; simSw.set(k, !on); chargeCache = null; refresh(); };
cv.addEventListener('pointerdown', ev => {
  hideMenu(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (!S || ev.button > 1) return; const sw = ev.target.closest('[data-sw]'), chip = ev.target.closest('[data-chip]'), port = ev.target.closest('[data-port]'), g = ev.target.closest('[data-id]'), w0 = toWorld(ev), p0 = { x: ev.clientX, y: ev.clientY };
  let e = g && byId(+g.dataset.id);
  if (sw) return flip(+sw.dataset.sw);
  if (chip && ev.button === 0 && simOn && !ev.shiftKey) return flip(+chip.dataset.chip);
  if (chip && ev.button === 0) e = byId(+chip.dataset.chip);
  let mode = 'pan', start, moved = false;
  if (ev.button === 0 && port && e && !chip) mode = 'wire';
  else if (ev.button === 0 && e && TYPES[e.type].node) {
    mode = 'move'; if (ev.shiftKey || ev.ctrlKey) { sel.has(e.id) ? sel.delete(e.id) : sel.add(e.id); } else if (!sel.has(e.id)) sel = new Set([e.id]);
    start = new Map([...sel].filter(i => S.pos[i]).map(i => [i, Object.assign({}, S.pos[i])])); if (tab !== 'inspect') tab = 'inspect'; refresh();
  } else if (ev.button === 0 && e) mode = 'line';
  else if (ev.button === 0 && ev.shiftKey) mode = 'box';
  const before = snap(), v0 = { x: view.x, y: view.y }, over = $('#over'); cv.setPointerCapture(ev.pointerId); cv.classList.add('drag-' + mode);
  const [role0, port0] = port ? port.dataset.port.split('|') : ['', ''], role = role0 === 'any' ? 'src' : role0;
  const move = m => {
    const w = toWorld(m); if (!moved && Math.hypot(m.clientX - p0.x, m.clientY - p0.y) < 4) return; moved = true;
    if (mode === 'pan' || mode === 'line') { view.x = v0.x + m.clientX - p0.x; view.y = v0.y + m.clientY - p0.y; setView(); }
    else if (mode === 'move') { for (const [i, p] of start) S.pos[i] = { x: snapG(p.x + w.x - w0.x), y: snapG(p.y + w.y - w0.y) }; redrawSoon(); }
    else if (mode === 'box') over.innerHTML = `<rect class="sbox" x="${Math.min(w.x, w0.x)}" y="${Math.min(w.y, w0.y)}" width="${Math.abs(w.x - w0.x)}" height="${Math.abs(w.y - w0.y)}"/>`;
    else if (mode === 'wire') { const a = portPoint(e, role, port0), t = hitEntry(m), ok = t && t !== e && (TYPES[t.type].node || t.type === 'line'); over.innerHTML = `<path class="pend ${ok ? 'ok' : ''}" d="${pd(cub(a, { x: w.x, y: w.y, d: -a.d }))}"/>`; }
    over.setAttribute('transform', $('#world').getAttribute('transform'));
  };
  const up = m => {
    cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.classList.remove('drag-' + mode); over.innerHTML = '';
    try { cv.releasePointerCapture(ev.pointerId); } catch (_) { /* already released */ }
    if (mode === 'move' && moved) { undo.push(before); redo.length = 0; saveLayout(); refresh(); }
    else if (mode === 'line' && !moved) { if (m.shiftKey) sel.add(e.id); else sel = new Set([e.id]); tab = tab === 'cfg' || tab === 'flt' ? tab : 'inspect'; refresh(); }
    else if (mode === 'pan' && !moved && ev.button === 0) { sel.clear(); refresh(); }
    else if (mode === 'box' && moved) { const w = toWorld(m), [x0, x1] = [w0.x, w.x].sort((a, b) => a - b), [y0, y1] = [w0.y, w.y].sort((a, b) => a - b); for (const t of NODET) for (const n of entries(t)) { const p = S.pos[n.id], z = size(n); if (p.x < x1 && p.x + z.w > x0 && p.y < y1 && p.y + z.h > y0) sel.add(n.id); } refresh(); }
    else if (mode === 'wire' && moved) {
      const t = hitEntry(m), tp = (hitEl(m) || { closest: () => null }).closest('[data-port]'), [tr, tport] = tp ? tp.dataset.port.split('|') : ['', ''];
      if (!t || t === e) return;
      const me = { n: e, port: port0 };
      if (t.type === 'line') return addEnd(t, role === 'src' ? 'Inputs' : 'Outputs', endRef(e, port0));
      if (!TYPES[t.type].node) return;
      if (role === 'src') connect(me, { n: t, port: tp && tr !== 'src' ? tport : defPort(t, 'dst') });
      else connect({ n: t, port: tp && tr !== 'dst' ? tport : defPort(t, 'src') }, me);
    }
    else if (mode === 'wire') { sel = new Set([e.id]); refresh(); }
  };
  cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
});
cv.addEventListener('contextmenu', ev => {
  ev.preventDefault(); if (!S) return; const chipEl = ev.target.closest('[data-chip]'), chip = chipEl && byId(+chipEl.dataset.chip), e = hitEntry(ev), w = toWorld(ev), items = [];
  if (chip && e && e.type === 'line') {
    sel = new Set([chip.id]); refresh();
    items.push(['Remove from ' + nm(e), () => edit(() => { if (chip.type === 'valve') set(e, 'Valves', listv(get(e, 'Valves')).filter(x => resolve(x, ['valve']) !== chip).join(',')); else set(e, 'Accumulator', ''); })], ['Delete ' + nm(chip), delSel]);
  } else {
    if (e && !sel.has(e.id)) { sel = new Set([e.id]); refresh(); }
    if (e && e.type === 'line') {
      items.push(['Swap direction', () => swapLine(e)], [lineEnds(e).nr ? 'Allow return flow' : 'Make non-return', () => edit(() => setFlag(e, 'NonReturn', !lineEnds(e).nr))]);
      for (const [lab, ty] of [['shut-off valve', 'ShutOff'], ['pressure relief valve', 'PressureRelief'], ['pressure reducer', 'PressureReducer']]) items.push(['Add new ' + lab, () => edit(() => { const v = addEntry('valve', Object.assign(props('valve'), { Type: ty }, ty === 'ShutOff' ? {} : { PressureThreshold: 3000 })); set(e, 'Valves', [...listv(get(e, 'Valves')), nm(v)].join(',')); sel = new Set([v.id]); tab = 'inspect'; })]);
      if (!lineEnds(e).acc) items.push(['Add new accumulator', () => edit(() => { const a = addEntry('accumulator', props('accumulator')); set(e, 'Accumulator', nm(a)); sel = new Set([a.id]); tab = 'inspect'; })]);
      items.push(['Insert junction here', () => insertJunction(e, w)]);
    } else if (e) items.push(['Duplicate', dupSel], ['Disconnect all lines', () => edit(() => { mapRefs(e, () => null); for (const l of entries('line').slice()) { const x = lineEnds(l); if (!x.ins.some(q => q.n) || !x.outs.some(q => q.n)) dropLine(l); } })]);
    if (e) items.push(['Delete', delSel]); else NODET.forEach(t => items.push(['Add ' + TYPES[t].label.toLowerCase(), () => create(t, w.x, w.y)]));
  }
  const m = $('#menu'); m.innerHTML = items.map((i, n) => `<button data-n="${n}">${esc(i[0])}</button>`).join(''); m.hidden = false;
  m.style.left = Math.min(ev.clientX, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(ev.clientY, innerHeight - m.offsetHeight - 8) + 'px';
  m.onclick = c => { const b = c.target.closest('[data-n]'); hideMenu(); if (b) items[+b.dataset.n][1](); };
});
const hideMenu = () => { $('#menu').hidden = true; };
addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) hideMenu(); });

/* ===== Library, palette, panel, toolbar ===== */
document.addEventListener('dragstart', ev => { const l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]'); dragLib = l ? { lib: +l.dataset.lib } : p ? { type: p.dataset.pal } : null; if (dragLib) ev.dataTransfer.setData('text/plain', 'x'); });
addEventListener('dragover', ev => { ev.preventDefault(); const e = dragLib && dragLib.lib && hitEntry(ev); document.querySelectorAll('.droph').forEach(x => x.classList.remove('droph')); if (e) { const g = document.querySelector(`#world [data-id="${e.id}"]`); if (g) g.classList.add('droph'); } });
addEventListener('dragend', () => { dragLib = null; });
addEventListener('drop', async ev => {
  ev.preventDefault();
  const its = [...(ev.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => [i.getAsFile(), i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null]);
  if (its.length) { for (const [f, hp] of its) { if (/\.json$/i.test(f.name)) { await importLayout(f); continue; } await load_(f.name, new Uint8Array(await f.arrayBuffer()), await hp, f.lastModified); } return; }
  const d = dragLib; dragLib = null; document.querySelectorAll('.droph').forEach(x => x.classList.remove('droph')); if (!d || !ev.target.closest('#canvas')) return; const w = toWorld(ev); d.type ? create(d.type, w.x, w.y) : dropOn(byId(d.lib), hitEntry(ev));
});
async function importLayout(f) { try { const j = JSON.parse(await f.text()); edit(() => { const n = applyLayout(j.layout); toast('Placed ' + n + ' components'); }); fit(); } catch (x) { toast('Not a layout file: ' + x.message, true); } }
$('#left').addEventListener('click', ev => {
  const n = ev.target.closest('[data-new]'), l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]');
  if (n) create(n.dataset.new); else if (l) { sel = new Set([+l.dataset.lib]); tab = 'inspect'; refresh(); }
  else if (p) { const r = cv.getBoundingClientRect(), c = toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); create(p.dataset.pal, c.x, c.y); }
});
$('#left').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset.lib) ev.target.click(); });
$('#find').addEventListener('input', ev => { libFilter = ev.target.value; drawLib(); drawFind(); });
$('#find').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const b = $('#found button'); if (b) b.click(); } if (ev.key === 'Escape') { ev.target.value = libFilter = ''; drawLib(); drawFind(); ev.target.blur(); } });
function drawFind() { const q = low(libFilter); $('#found').innerHTML = q ? entries().filter(e => !TYPES[e.type].lib && low(nm(e) + ' ' + (get(e, 'Type') || '')).includes(q)).slice(0, 14).map(e => `<button class="lnk blk" data-go="${e.id}">${esc(nm(e))} <i>${e.type}.${e.index}</i></button>`).join('') : ''; }
const copyText = (t, what) => navigator.clipboard.writeText(t).then(() => toast('Copied ' + what), x => toast(x.message, true));
document.addEventListener('click', ev => {
  const g = ev.target.closest('[data-go]'), a = ev.target.closest('[data-act]'), t = ev.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; drawPanel(); }
  else if (g && g.dataset.go) { if (tab === 'issues') { focusOn(+g.dataset.go); tab = 'issues'; drawPanel(); } else focusOn(+g.dataset.go); }
  else if (a) ({ del: delSel, dup: dupSel, rev: () => swapLine(byId([...sel][0])), copy: () => copyText(S.lines.filter(l => l.el).map(l => lineText(l) + l.eol).join(''), 'the section'), fltcopy: () => copyText($('.flt textarea').value + '\r\n', 'the FLT section') })[a.dataset.act]();
  if (ev.target.id === 'simReset') { simSw.clear(); chargeCache = null; refresh(); }
  if (ev.target.id === 'simRest') { for (const v of entries('valve')) if (low(get(v, 'Type') || 'shutoff') === 'shutoff') simSw.set(key(v), num(v, 'RestPosition', 0) !== 0); chargeCache = null; refresh(); }
});
$('#panel').addEventListener('click', ev => {
  const e = byId([...sel][0]), r = ev.target.closest('[data-rm]'), m = ev.target.closest('[data-mv]'); if (!e || (!r && !m)) return;
  const k = ev.target.closest('[data-list]').dataset.list, join = k === 'Effects' ? ', ' : ',';
  edit(() => { const a = listv(get(e, k)); if (r) a.splice(+r.dataset.rm, 1); else { const i = +m.dataset.mv; [a[i - 1], a[i]] = [a[i], a[i - 1]]; } set(e, k, a.join(join)); });
});
$('#panel').addEventListener('change', ev => {
  const el = ev.target;
  if (el.id === 'fltMode') { fltMode = el.value; return drawPanel(); }
  if (el.id === 'fltFill') { const v = parseFloat(el.value); fltFill = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.7; return drawPanel(); }
  const e = byId(+$('#panel').dataset.for) && sel.has(+$('#panel').dataset.for) ? byId(+$('#panel').dataset.for) : null; if (!e) return; let msg = '';
  edit(() => {
    if (el.id === 'idx') { const n = parseInt(el.value, 10); if (entries(e.type).some(x => x !== e && x.index === n)) msg = TYPES[e.type].key + '.' + n + ' already exists.'; else setIndex(e, n); }
    else if (el.id === 'cmt') setComment(e, el.value);
    else if (el.dataset.addpart) { const k = el.dataset.addpart; if (el.value) set(e, k, [...listv(get(e, k)), el.value].join(k === 'Effects' ? ', ' : ',')); }
    else if (el.dataset.flag) setFlag(e, el.dataset.flag, el.checked);
    else if (el.dataset.k === 'Name') msg = rename(e, el.value);
    else if (el.dataset.k) set(e, el.dataset.k, el.value);
  });
  if (msg) toast(msg, true);
});
const act = { bNew: blankTab, bOpen: openFile, bSave: () => saveFile(false), bSaveAs: () => saveFile(true), bUndo: doUndo, bRedo: doRedo, bFit: () => fit(), bLayout: () => { edit(autoLayout); fit(); }, bSim: () => { simOn = !simOn; chargeCache = null; refresh(); }, bLayOut: exportLayout, bLayIn: () => $('#pickLay').click(), bTheme: () => { const d = document.documentElement, n = d.dataset.theme === 'light' ? 'dark' : 'light'; d.dataset.theme = n; store.set('theme', n); } };
for (const k in act) $('#' + k).addEventListener('click', act[k]);
$('#ver').addEventListener('change', ev => { if (ev.target.value) edit(() => setVersion(ev.target.value)); });
$('#pick').addEventListener('change', async ev => { const fs = [...ev.target.files]; ev.target.value = ''; for (const f of fs) await load_(f.name, new Uint8Array(await f.arrayBuffer()), null, 0); });
$('#tabs').addEventListener('click', ev => { const x = ev.target.closest('[data-close]'), t = ev.target.closest('[data-doc]'); if (ev.target.id === 'tabNew') blankTab(); else if (x) closeTab(+x.dataset.close); else if (t) show(+t.dataset.doc); });
$('#tabs').addEventListener('auxclick', ev => { const t = ev.target.closest('[data-doc]'); if (ev.button === 1 && t) { ev.preventDefault(); closeTab(+t.dataset.doc); } });
$('#tabs').addEventListener('dblclick', ev => { const t = ev.target.closest('[data-doc]'); if (t && !ev.target.closest('[data-close]')) renameTab(+t.dataset.doc); });
$('#tabs').addEventListener('keydown', ev => { const t = ev.target.closest('[data-doc]'); if (!t || ev.target !== t) return; const i = +t.dataset.doc; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); show(i); } else if (ev.key === 'Delete') closeTab(i); else if (ev.key === 'F2') renameTab(i); else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { const n = (i + (ev.key === 'ArrowRight' ? 1 : -1) + docs.length) % docs.length; show(n); const el = $(`[data-doc="${n}"]`); if (el) el.focus(); } });
const nextTab = d => { if (docs.length > 1) show((cur + d + docs.length) % docs.length); };
$('#pickLay').addEventListener('change', ev => { if (ev.target.files[0]) importLayout(ev.target.files[0]); ev.target.value = ''; });
addEventListener('keydown', ev => {
  if ($('#dlg').open) return; const typing = /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName), c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  const run = f => { ev.preventDefault(); f(); };
  if (ev.altKey && !c && (ev.key === 'PageDown' || ev.key === 'PageUp')) return run(() => nextTab(ev.key === 'PageDown' ? 1 : -1));
  if (c && k === 's') { if (typing) ev.target.blur(); return run(() => saveFile(ev.shiftKey)); } if (c && k === 'o') return run(openFile); if (c && k === 'f') return run(() => $('#find').focus());
  if (typing) return;
  if (c && k === 'z') return run(ev.shiftKey ? doRedo : doUndo); if (c && k === 'y') return run(doRedo); if (c && k === 'd') return run(dupSel); if (c && k === 'a') return run(() => { sel = new Set(NODET.flatMap(t => entries(t)).map(e => e.id)); refresh(); });
  if (c) return; if (k === 'delete' || k === 'backspace') return run(delSel); if (k === 'f') return run(() => fit(sel.size && bounds(sel) ? sel : null)); if (k === 't') return run(act.bSim); if (k === 'escape') { hideMenu(); sel.clear(); refresh(); }
});
addEventListener('beforeunload', ev => { if (docs.some((d, i) => docDirty(i))) ev.preventDefault(); });

/* ===== Start ===== */
document.documentElement.dataset.theme = store.get('theme', 'dark');
$('#palette').innerHTML = NODET.map(t => `<button draggable="true" data-pal="${t}" class="${t}" title="${esc(TYPES[t].label)}"><svg viewBox="-22 -22 44 44"><g class="sym">${SYM[t](null)}</g></svg>${TYPES[t].label}</button>`).join('');
blankTab();
(async () => {
  let list = await idb('get', null, 'tabs'); list = Array.isArray(list) ? list.filter(x => x && x.h && x.h.getFile) : []; if (!list.length) return;
  const b = $('#bLast'), label = () => { b.textContent = list.length === 1 ? 'Reopen ' + list[0].h.name : 'Reopen ' + list.length + ' files'; b.title = list.map(x => x.label || x.h.name).join('\n'); };
  b.hidden = false; label();
  b.onclick = async () => {
    while (list.length) {
      const { h, label: l } = list[0]; let p;
      try { p = await h.queryPermission({ mode: 'readwrite' }); if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' }); } catch (x) { break; }
      list.shift(); if (p === 'granted') { try { await openHandle(h, l); } catch (x) { toast(h.name + ': ' + x.message, true); } }
    }
    if (list.length) { label(); b.hidden = false; toast('Click again to reopen the rest.'); } else b.hidden = true;
  };
})();
