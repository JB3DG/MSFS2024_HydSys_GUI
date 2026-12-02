'use strict';
/* ===== Schema: MSFS 2024 SDK, Modular Hydraulic System ([HYDRAULICS_SYSTEM_EX1]) ===== */
const PUMP_TYPES = ['EngineDriven', 'Electric', 'APUDriven', 'Manual'];
const VALVE_TYPES = ['ShutOff', 'PressureRelief', 'PressureReducer', 'Priority', 'Differential'];
const ACT_TYPES = ['LandingGear', 'Brakes', 'Rudder', 'Elevator', 'LeftAilerons', 'RightAilerons', 'Flaps', 'Spoilers', 'ThrustReverser', 'Hoist', 'TailRotorPitch', 'CyclicLeftRoll', 'CyclicRightRoll', 'CyclicPitch', 'CyclicMixed', 'Rotor', 'Collective', 'LaunchBar', 'AntiSkid', 'TailHook', 'LiquidDroppingDoor', 'Custom'];
const PTU_PORTS = ['MotorInput', 'MotorOutput', 'MotorRelief', 'PumpInput', 'PumpOutput', 'PumpRelief'];
const EFFECTS = { StartPump: 'pump', ShutdownPump: 'pump', OpenValve: 'valve', CloseValve: 'valve' };
const F = (k, t, d, o) => Object.assign({ k, t, d }, o || {});
const G = (title, f, o) => Object.assign({ title, f }, o || {});
const NAME = F('Name', 'name', 'The reference lines, triggers, SimVars and the FLT file use. Letters, digits and underscores only.', { req: 1 });
const WEAR = F('WearAndTearCollision', 'list', 'Damage profile names from [COLLISION_DAMAGE], comma separated.');
const ptype = v => e => low(get(e, 'Type')) === low(v);
const TYPES = {
  reservoir: { label: 'Reservoir', key: 'Reservoir', node: 1, groups: [G('', [NAME, F('MaxCapacity', 'num', 'Capacity. The fill level is set per flight in the FLT file.', { u: 'L', req: 1 }), WEAR])] },
  valve: { label: 'Valve', key: 'Valve', lib: 1, groups: [G('', [NAME, F('Type', 'enum', 'ShutOff closes the line. PressureRelief opens above the threshold. PressureReducer limits output pressure. Priority closes below the threshold. Differential holds an input/output difference.', { opts: VALVE_TYPES, def: 'ShutOff' }),
    F('PressureThreshold', 'num', 'Used by every type except ShutOff.', { u: 'psi', def: '0.9', when: e => !ptype('ShutOff')(e) && !!get(e, 'Type') }),
    F('Circuit', 'str', 'Name of a CIRCUIT_HYDRAULIC_VALVE circuit in [ELECTRICAL].'), F('CircuitIndex', 'num', 'Legacy. Leave empty when Circuit is set.', { when: e => !get(e, 'Circuit') }),
    F('RestPosition', 'num', 'Position when unpowered: 0 closed, 1 open, -1 holds where it is.', { def: '0', when: e => !get(e, 'Type') || ptype('ShutOff')(e) }), WEAR])] },
  pump: { label: 'Pump', key: 'Pump', node: 1, src: 1, groups: [G('', [NAME, F('Type', 'enum', 'Manual runs one iteration per HYDRAULIC_SWITCH_TOGGLE. Only one APUDriven pump per aircraft.', { opts: PUMP_TYPES, req: 1 }),
    F('NormalPressure', 'num', 'Pressure the pump builds.', { u: 'psi', req: 1 }), F('NominalDisplacement', 'num', 'Higher reaches pressure faster and feeds more actuators at once.', { u: 'ml/s', req: 1 }),
    F('LiquidCapacity', 'num', 'Defaults to NominalDisplacement.', { u: 'ml' }), F('Index', 'num', 'Engine number, from 1.', { when: ptype('EngineDriven'), req: 1 }),
    F('Circuit', 'str', 'Name of a CIRCUIT_HYDRAULIC_PUMP circuit in [ELECTRICAL]. One circuit per pump.', { when: ptype('Electric') }),
    F('CircuitIndex', 'num', 'Legacy. Leave empty when Circuit is set.', { when: e => ptype('Electric')(e) && !get(e, 'Circuit') }),
    F('Mode', 'enum', 'Auto switches the pump on and off to hold pressure.', { opts: ['Default', 'Auto'], def: 'Default', when: ptype('Electric') }),
    F('PressureThresholdPct', 'num', 'Fraction of NormalPressure below which an Auto pump starts.', { u: '0–1', def: '0.9', when: e => low(get(e, 'Mode')) === 'auto' }), WEAR])] },
  ptu: { label: 'PTU', key: 'PTU', node: 1, groups: [G('', [NAME, F('NormalPressure', 'num', 'Pump-side pressure, and the motor pressure needed for full speed.', { u: 'psi', req: 1 }),
    F('NominalDisplacement', 'num', 'Flow at full speed.', { u: 'ml/s', req: 1 }), F('Reversible', 'bool', 'Either side can drive the other. Needs MotorOutput connected.', { def: 'false' }), WEAR])] },
  accumulator: { label: 'Accumulator', key: 'Accumulator', lib: 1, groups: [G('', [NAME, F('NormalPressure', 'num', 'Pressure at which it holds its full capacity.', { u: 'psi', req: 1 }),
    F('InitialPressure', 'num', 'Gas pre-charge. Stores nothing while line pressure is below this.', { u: 'psi', req: 1 }),
    F('Capacity', 'num', 'The SDK syntax says litres; its examples use ml-sized values.', { req: 1 }), WEAR])] },
  actuator: { label: 'Actuator', key: 'Actuator', node: 1, groups: [G('', [NAME, F('Type', 'enum', 'What the actuator moves in the sim.', { opts: ACT_TYPES, req: 1 }),
    F('MinimalPressure', 'num', 'Pressure for full speed. Half the pressure gives half the speed.', { u: 'psi', req: 1 }),
    F('LiquidConsumption', 'num', 'Fluid used per movement. Replaces the legacy FluidVolume.', { u: 'ml' }), F('LiquidCapacity', 'num', 'Defaults to LiquidConsumption.', { u: 'ml' }),
    F('DropPressure', 'num', 'Integrity is 0% below this. Version 2 and later.', { u: 'psi', def: '10% of MinimalPressure' }),
    F('Redundancy', 'num', 'Number of copies, each fed on its own as Name_1, Name_2…', { def: '1' }),
    F('AssistancePct', 'num', '0.8 keeps 20% speed when this actuator fails.', { u: '0–1' }),
    F('MasterCylinder', 'bool', 'For brakes: pressure follows pedal force instead of pump pressure.', { def: 'false' }),
    F('Index', 'num', 'Documented as not currently used.'), WEAR])] },
  junction: { label: 'Junction', key: 'Junction', node: 1, groups: [G('', [NAME, WEAR])] },
  line: { label: 'Line', key: 'Line', groups: [G('', [NAME, F('Inputs', 'ends', 'Where fluid enters: reservoirs, pump outlets, junctions, actuator returns, relief ports.', { req: 1, dir: 'in' }),
    F('Outputs', 'ends', 'Where fluid goes: pump suction, junctions, actuator supplies, reservoirs.', { req: 1, dir: 'out' }),
    F('Valves', 'reflist', 'Valves on this line, in flow order.', { to: ['valve'] }), F('Accumulator', 'ref', 'One accumulator on this line.', { to: ['accumulator'] }),
    F('NonReturn', 'flag', 'Fluid flows only from inputs to outputs.'), WEAR])] },
  trigger: { label: 'Trigger', key: 'Trigger', lib: 1, groups: [G('', [F('Condition', 'enum', 'AutoStart runs on Ctrl+E, AutoShutdown on Ctrl+Shift+E.', { opts: ['AutoStart', 'AutoShutdown'], req: 1 }),
    F('Effects', 'effects', 'StartPump / ShutdownPump on a pump, OpenValve / CloseValve on a valve.', { req: 1 })])] }
};
const ORDER = Object.keys(TYPES);
const LIBS = ['valve', 'accumulator', 'trigger'];
const NODET = ORDER.filter(t => TYPES[t].node);
const fieldsOf = t => TYPES[t].groups.flatMap(g => g.f);
const low = s => (s == null ? '' : String(s)).trim().toLowerCase();

/* ===== Document: every source line is kept; untouched lines are written back verbatim ===== */
let S = null, C = null;
const touch = () => { C = null; };
function blank() { return { lines: [], eol: '\r\n', enc: 'utf-8', bom: false, name: 'systems.cfg', pos: {}, next: 1, orig: [] }; }
function decodeBytes(u8) {
  const bom = u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF;
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? u8.subarray(3) : u8), enc: 'utf-8', bom }; }
  catch (_) { let s = ''; for (const c of u8) s += String.fromCharCode(c); return { text: s, enc: 'latin1', bom: false }; }
}
function encodeText(text) {
  if (S.enc === 'latin1') return Uint8Array.from(text.split(''), c => { const n = c.charCodeAt(0); return n < 256 ? n : 63; });
  const b = new TextEncoder().encode(text); if (!S.bom) return b;
  const o = new Uint8Array(b.length + 3); o.set([0xEF, 0xBB, 0xBF]); o.set(b, 3); return o;
}
function cutComment(s) {
  let i = s.length; for (const m of [';', '//', '/*']) { const j = s.indexOf(m); if (j >= 0 && j < i) i = j; }
  return [s.slice(0, i), s.slice(i)];
}
function parseSeg(raw) {
  let q = /^(\s*)([^:\s]+)(\s*:\s*)([\s\S]*?)(\s*)$/.exec(raw);
  if (q) return { lead: q[1], key: q[2], sep: q[3], value: q[4], trail: q[5] };
  q = /^(\s*)([A-Za-z_]\w*)(\s*)$/.exec(raw); // a bare key such as #NonReturn
  return q ? { lead: q[1], key: q[2], sep: '', value: '', trail: q[3], flag: true } : { raw };
}
function parseEntry(text) {
  const m = /^(\s*)([A-Za-z]+)\.(\d+)(\s*=)([\s\S]*)$/.exec(text); if (!m) return null;
  const type = m[2].toLowerCase(); if (!ORDER.includes(type)) return null;
  const [body, comment] = cutComment(m[5]);
  return { k: 'e', type, typeRaw: m[2], index: +m[3], head: m[1], eq: m[4], segs: body.split('#').map(parseSeg), comment, raw: text, dirty: false };
}
const segText = s => s.raw != null ? s.raw : s.lead + s.key + s.sep + s.value + s.trail;
function lineText(l) {
  if (l.k !== 'e' || !l.dirty) return l.raw;
  return l.head + l.typeRaw + '.' + l.index + l.eq + l.segs.map(segText).join('#') + l.comment;
}
function parseDoc(text) {
  const d = blank(), parts = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) || [];
  if (parts[parts.length - 1] === '') parts.pop();
  let inE = false, block = false, crlf = 0, lf = 0;
  for (const p of parts) {
    const eol = /(\r\n|\n|\r)$/.exec(p), t = eol ? p.slice(0, eol.index) : p;
    if (eol) eol[0] === '\r\n' ? crlf++ : lf++;
    let l = null;
    if (block) { if (t.includes('*/')) block = false; }
    else {
      const sec = /^\s*\[([^\]]+)\]/.exec(t);
      if (sec) inE = low(sec[1]) === 'hydraulics_system_ex1';
      else if (inE) l = parseEntry(t);
      const cm = cutComment(t)[1]; if (cm.startsWith('/*') && !cm.includes('*/')) block = true;
    }
    l = l || { k: 'r', raw: t }; l.id = d.next++; l.eol = eol ? eol[0] : ''; l.el = inE; d.lines.push(l);
  }
  d.eol = crlf || !lf ? '\r\n' : '\n';
  d.orig = d.lines.map(l => ({ id: l.id, text: l.raw }));
  return d;
}
const docText = () => S.lines.map(l => lineText(l) + l.eol).join('');
const seg = (e, key) => e.segs.find(s => s.raw == null && low(s.key) === low(key));
const get = (e, key) => { const s = seg(e, key); return s ? (s.flag ? 'true' : s.value.trim()) : undefined; };
const nm = e => get(e, 'Name') || (e.type + '.' + e.index);
const numv = v => { if (v == null || v === '') return undefined; return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?f?$/i.test(v.trim()) ? parseFloat(v) : NaN; };
const num = (e, k, d) => { const n = numv(get(e, k)); return n === undefined || Number.isNaN(n) ? d : n; };
const boolv = (v, d) => v == null || v === '' ? d : /^(1|true|yes)$/i.test(v.trim());
function cache() {
  if (C) return C;
  C = { all: [], type: {}, id: new Map(), name: new Map(), ends: new Map(), adj: new Map(), feat: new Map() };
  for (const t of ORDER) C.type[t] = [];
  for (const l of S.lines) if (l.k === 'e') {
    C.all.push(l); C.type[l.type].push(l); C.id.set(l.id, l);
    const n = low(get(l, 'Name')); if (n) { if (!C.name.has(n)) C.name.set(n, []); C.name.get(n).push(l); }
  }
  for (const l of C.type.line) {
    const side = k => listv(get(l, k)).map(ref => Object.assign({ ref }, resolveEnd(ref) || { n: null, port: '' }));
    const x = { ins: side('Inputs'), outs: side('Outputs'), valves: listv(get(l, 'Valves')).map(r => resolve(r, ['valve'])).filter(Boolean), acc: resolve(get(l, 'Accumulator'), ['accumulator']), nr: !!seg(l, 'NonReturn') && boolv(get(l, 'NonReturn'), true) };
    C.ends.set(l.id, x);
    for (const n of new Set([...x.ins, ...x.outs].map(q => q.n).filter(Boolean))) { if (!C.adj.has(n.id)) C.adj.set(n.id, []); C.adj.get(n.id).push(l); }
    for (const f of [...x.valves, x.acc].filter(Boolean)) { if (!C.feat.has(f.id)) C.feat.set(f.id, []); if (!C.feat.get(f.id).includes(l)) C.feat.get(f.id).push(l); }
  }
  return C;
}
const entries = t => t ? cache().type[t] : cache().all;
const byId = id => cache().id.get(id);

function set(e, key, val) {
  val = val == null ? '' : String(val).replace(/[#;\r\n]|\/\/|\/\*/g, '').trim(); // these would break the hash map
  const s = seg(e, key);
  if (s ? s.value === val && !s.flag : val === '') return;
  e.dirty = true; touch();
  const last = e.segs[e.segs.length - 1];
  if (s && val === '') {
    const i = e.segs.indexOf(s); e.segs.splice(i, 1);
    if (!e.segs.length) e.segs.push({ raw: ' ' });
    else if (i === 0 && e.segs[0].raw == null) e.segs[0].lead = s.lead;
    else if (i === e.segs.length) { const q = e.segs[i - 1]; if (q.raw == null) q.trail = s.trail; }
    return;
  }
  if (s) {
    if (s.flag) { s.flag = false; s.sep = ':'; }
    if (s.trail.length > 1 && !s.trail.includes('\t')) s.trail = ' '.repeat(Math.max(1, s.trail.length + s.value.length - val.length)); // keep columns lined up
    if (s === last && !e.comment) s.trail = '';
    s.value = val; return;
  }
  const n = { lead: '', key, sep: ':', value: val, trail: e.comment ? ' ' : '' };
  if (last.raw != null && !last.raw.trim()) { e.segs.pop(); if (!e.segs.length) n.lead = ' '; }
  else if (last.raw == null) { if (e.comment && last.trail) n.trail = last.trail; last.trail = ' '; }
  e.segs.push(n);
}
function setFlag(e, key, on) { // bare keys such as #NonReturn
  const s = seg(e, key);
  if (!on) { if (s) set(e, key, ''); return; }
  if (s) { if (!s.flag) { s.flag = true; s.sep = ''; s.value = ''; e.dirty = true; touch(); } return; }
  set(e, key, 'x'); const n = seg(e, key); n.flag = true; n.sep = ''; n.value = '';
}
function setIndex(e, i) { if (i > 0 && i !== e.index) { e.index = i; e.dirty = true; touch(); } }
function setComment(e, t) {
  t = t.replace(/[\r\n]/g, ' ').trim(); const c = t ? (/^(;|\/\/|\/\*)/.test(t) ? t : '; ' + t) : '';
  if (c === e.comment.trim()) return; e.dirty = true;
  const s = e.segs[e.segs.length - 1]; if (c && s.raw == null && !s.trail) s.trail = ' '; e.comment = c;
}
function freeIndex(t) { const u = new Set(entries(t).map(e => e.index)); let i = 1; while (u.has(i)) i++; return i; }
const hasSection = () => S.lines.some(l => l.el);
const rawLine = text => ({ k: 'r', raw: text, id: S.next++, eol: S.eol, el: true });
function insertAt(i, l) {
  if (i > 0 && !S.lines[i - 1].eol) { S.lines[i - 1].eol = S.eol; l.eol = ''; }
  S.lines.splice(i, 0, l); touch();
}
function ensureSection() {
  if (hasSection()) return;
  if (S.lines.length && S.lines[S.lines.length - 1].raw.trim()) { const l = rawLine(''); l.el = false; insertAt(S.lines.length, l); }
  ['[HYDRAULICS_SYSTEM_EX1]', 'Version = 2'].forEach(t => insertAt(S.lines.length, rawLine(t)));
}
function addEntry(type, props) {
  ensureSection();
  const body = Object.entries(props).filter(p => p[1] !== '' && p[1] != null && p[1] !== false).map(p => p[1] === true ? p[0] : p[0] + ':' + p[1]).join(' #');
  const l = parseEntry(TYPES[type].key + '.' + freeIndex(type) + ' = ' + body);
  l.id = S.next++; l.eol = S.eol; l.el = true;
  let at = -1;
  for (let o = ORDER.indexOf(type); o >= 0 && at < 0; o--) S.lines.forEach((x, i) => { if (x.k === 'e' && x.type === ORDER[o]) at = i; });
  if (at < 0) {
    const first = S.lines.findIndex(x => x.k === 'e');
    if (first >= 0) at = first - 1; else S.lines.forEach((x, i) => { if (x.el && x.raw.trim()) at = i; });
  }
  insertAt(at + 1, l); return l;
}
function version() {
  for (const l of S.lines) if (l.el && l.k === 'r') { const m = /^\s*version\s*=\s*(\S+)/i.exec(cutComment(l.raw)[0]); if (m) return m[1]; }
  return undefined;
}
function setVersion(v) {
  ensureSection();
  const l = S.lines.find(x => x.el && x.k === 'r' && /^\s*version\s*=/i.test(x.raw));
  if (l) l.raw = l.raw.replace(/(=\s*)\S*/, '$1' + v);
  else insertAt(S.lines.findIndex(x => x.el) + 1, rawLine('Version = ' + v));
}

/* ----- references ----- */
function resolve(ref, types) {
  ref = (ref || '').trim(); if (!ref) return null;
  const ok = e => !types || types.includes(e.type), hits = (cache().name.get(low(ref)) || []).filter(ok);
  if (hits.length) return hits.find(e => get(e, 'Name') === ref) || hits[0];
  const m = /^([a-z]+)\.(\d+)$/i.exec(ref), pick = f => cache().all.find(e => ok(e) && f(e)) || null;
  if (m) return pick(e => e.type === m[1].toLowerCase() && e.index === +m[2]);
  return null;
}
const copies = n => n && n.type === 'actuator' ? Math.max(1, Math.min(12, Math.round(num(n, 'Redundancy', 1)) || 1)) : 1;
/* A line end is "Name", "Pump.Relief", "PTU.PumpOutput" or "Actuator_2" (one copy of a redundant actuator). */
function resolveEnd(ref) {
  ref = (ref || '').trim(); if (!ref) return null;
  let n = resolve(ref, NODET); if (n) return { n, port: '' };
  const d = ref.lastIndexOf('.');
  if (d > 0) {
    n = resolve(ref.slice(0, d), ['pump', 'ptu']); const p = ref.slice(d + 1);
    if (n && n.type === 'pump' && low(p) === 'relief') return { n, port: 'Relief' };
    if (n && n.type === 'ptu') { const P = PTU_PORTS.find(x => low(x) === low(p)); if (P) return { n, port: P }; }
  }
  const m = /^(.*)_(\d+)$/.exec(ref); if (m) { n = resolve(m[1], ['actuator']); if (n) return { n, port: m[2] }; }
  return null;
}
const endRef = (n, port) => !port ? nm(n) : n.type === 'actuator' ? nm(n) + '_' + port : nm(n) + '.' + port;
/* What a reference may legally mean on each side of a line. Returns '' when fine, else the reason. */
function endProblem(q, dir) {
  const { n, port } = q, t = n.type;
  if (t === 'pump') return dir === 'in' ? '' : port ? 'a pump relief port only feeds a line' : '';
  if (t === 'ptu') { if (!port) return 'a PTU needs a port, e.g. ' + nm(n) + '.PumpOutput'; const inn = port === 'MotorInput' || port === 'PumpInput'; return inn === (dir === 'out') ? '' : port + ' cannot be a line ' + (dir === 'in' ? 'input' : 'output'); }
  if (t === 'actuator') { if (dir === 'in' && port) return 'the return of a redundant actuator is ' + nm(n) + ', without a copy number'; if (dir === 'out' && copies(n) > 1 && !port) return nm(n) + ' has ' + copies(n) + ' copies; feed them as ' + nm(n) + '_1 … _' + copies(n); if (port && +port > copies(n)) return 'copy ' + port + ' does not exist (Redundancy is ' + copies(n) + ')'; return ''; }
  return '';
}
/* Ports a reference can use, for the pickers. dir 'in' lists what can feed a line, 'out' what a line can feed. */
function endOptions(dir) {
  const o = [];
  for (const t of NODET) for (const n of entries(t)) {
    if (t === 'pump') { o.push(nm(n)); if (dir === 'in') o.push(nm(n) + '.Relief'); }
    else if (t === 'ptu') PTU_PORTS.filter(p => (p === 'MotorInput' || p === 'PumpInput') === (dir === 'out')).forEach(p => o.push(nm(n) + '.' + p));
    else if (t === 'actuator' && dir === 'out' && copies(n) > 1) for (let k = 1; k <= copies(n); k++) o.push(nm(n) + '_' + k);
    else o.push(nm(n));
  }
  return o;
}
const listv = v => (v || '').split(',').map(s => s.trim()).filter(Boolean);
const effv = v => listv(v).map(s => { const i = s.indexOf('.'); return { raw: s, eff: i > 0 ? s.slice(0, i) : s, ref: i > 0 ? s.slice(i + 1) : '' }; });
const effTarget = x => { const k = Object.keys(EFFECTS).find(y => low(y) === low(x.eff)); return k ? resolve(x.ref, [EFFECTS[k]]) : null; };
/* Rewrite every reference to target. fn(ref) returns the new name, or null to drop the reference. */
function mapRefs(target, fn) {
  const plan = [];
  for (const e of entries()) {
    if (e.type === 'line') {
      for (const k of ['Inputs', 'Outputs']) {
        const a = listv(get(e, k)); if (!a.some(r => (resolveEnd(r) || {}).n === target)) continue;
        const out = a.map(r => { const q = resolveEnd(r); if (!q || q.n !== target) return r; const to = fn(nm(target)); return to ? (q.port ? (target.type === 'actuator' ? to + '_' + q.port : to + '.' + q.port) : to) : null; }).filter(Boolean).join(',');
        plan.push(() => set(e, k, out));
      }
    }
    if (e.type === 'trigger') {
      const a = effv(get(e, 'Effects')); if (a.some(x => effTarget(x) === target)) { const out = a.map(x => effTarget(x) === target ? (fn(x.ref) ? x.eff + '.' + fn(x.ref) : null) : x.raw).filter(Boolean).join(', '); plan.push(() => set(e, 'Effects', out)); }
    }
    for (const f of fieldsOf(e.type)) {
      const v = get(e, f.k); if (v == null || !f.to || !f.to.includes(target.type)) continue;
      if (f.t === 'ref' && resolve(v, f.to) === target) plan.push(() => set(e, f.k, fn(v) || ''));
      if (f.t === 'reflist') { const a = listv(v); if (a.some(x => resolve(x, f.to) === target)) { const out = a.map(x => resolve(x, f.to) === target ? fn(x) : x).filter(Boolean).join(','); plan.push(() => set(e, f.k, out)); } }
    }
  }
  plan.forEach(p => p()); return plan.length;
}
function users(target) {
  const out = [];
  for (const e of entries()) {
    if (e.type === 'trigger' && effv(get(e, 'Effects')).some(x => effTarget(x) === target)) out.push(e);
    for (const f of fieldsOf(e.type)) { if (!f.to || !f.to.includes(target.type)) continue; const v = get(e, f.k); if (v == null) continue; if ((f.t === 'reflist' ? listv(v) : [v]).some(r => resolve(r, f.to) === target)) out.push(e); }
  }
  return out;
}
function rename(e, to) {
  to = to.trim().replace(/\W/g, '_'); if (!to) return 'A name is required.'; if (to === get(e, 'Name')) return '';
  if (entries().some(x => x !== e && low(get(x, 'Name')) === low(to))) return '"' + to + '" is already in use.';
  mapRefs(e, () => to); set(e, 'Name', to); return '';
}
function uniqueName(base) {
  base = base.replace(/\W/g, '_'); const u = cache().name; if (!u.has(low(base))) return base;
  const b = base.replace(/_?\d+$/, ''); let i = 1; while (u.has(low(b + '_' + i))) i++; return b + '_' + i;
}
const lineEnds = l => { cache(); return C.ends.get(l.id); };
const linesOf = node => { cache(); return C.adj.get(node.id) || []; };
const featLines = f => { cache(); return C.feat.get(f.id) || []; };
function removeEntry(e) {
  if (!S.lines.includes(e)) return;
  if (e.type !== 'line') mapRefs(e, () => null);
  if (TYPES[e.type].node) for (const l of entries('line').slice()) { const x = lineEnds(l); if (!x.ins.some(q => q.n) || !x.outs.some(q => q.n)) dropLine(l); }
  dropLine(e);
}
function dropLine(e) { const i = S.lines.indexOf(e); if (i < 0) return; if (i === S.lines.length - 1 && !e.eol && i > 0) S.lines[i - 1].eol = ''; S.lines.splice(i, 1); delete S.pos[e.id]; touch(); }

/* ===== Trace: which parts hold pressure, roughly how much ===== */
let simSw = new Map(); // "type:name" → true/false, set by hand: pump running, valve open, accumulator charged
const key = e => e.type + ':' + low(nm(e));
const defOn = e => e.type === 'pump' ? low(get(e, 'Type')) !== 'manual' : true;
function isOn(e, mode) { // 'all': every pump running and valve open, no stored charge. 'cold': pumps stopped, valves and accumulators as switched
  if (mode === 'all') return e.type !== 'accumulator';
  if (mode === 'charge') return e.type === 'pump' ? defOn(e) : e.type !== 'accumulator'; // what the engine pumps reach, without the hand pump
  if (mode === 'cold' && e.type === 'pump') return false;
  if (mode === 'run' && e.type === 'pump') return defOn(e);
  return simSw.has(key(e)) ? simSw.get(key(e)) : defOn(e);
}
function valvePass(v, p, open) {
  if (!open || !(p > 0)) return 0; const t = low(get(v, 'Type') || 'shutoff'), th = num(v, 'PressureThreshold', 0.9);
  return t === 'pressurerelief' ? p > th ? p : 0 : t === 'pressurereducer' ? Math.min(p, th) : t === 'priority' ? p >= th ? p : 0 : t === 'differential' ? Math.max(0, p - th) : p;
}
let chargeCache = null;
function trace(mode) {
  const L = entries('line').map(l => Object.assign({ l }, lineEnds(l))), J = new Map(), A = new Map(), Pin = new Map(), Pout = new Map();
  const charge = mode === 'all' || mode === 'charge' ? new Map() : chargeLevels(), vo = new Map(entries('valve').map(v => [v.id, isOn(v, mode)]));
  const run = new Map(entries('pump').map(p => [p.id, isOn(p, mode)]));
  const port = (n, p) => n.id + '|' + p, bump = (m, k, v) => { if (v > (m.get(k) || 0) + 1e-6) { m.set(k, v); return true; } return false; };
  const outP = q => { const n = q.n; if (!n) return 0;
    if (n.type === 'pump') return !q.port && run.get(n.id) ? num(n, 'NormalPressure', 0) : 0;
    if (n.type === 'junction') return J.get(n.id) || 0;
    if (n.type === 'ptu') { const m = A.get(port(n, 'MotorInput')) || 0, np = num(n, 'NormalPressure', 0); return q.port === 'PumpOutput' ? Math.min(np, m) : 0; }
    return 0; };
  const deliver = (q, p) => { const n = q.n; if (!n || !(p > 0)) return false;
    if (n.type === 'junction') return bump(J, n.id, p);
    if (n.type === 'actuator') return bump(A, port(n, q.port || '1'), p);
    if (n.type === 'ptu') return bump(A, port(n, q.port), p);
    return false; };
  const chainF = (x, p) => { for (const v of x.valves) p = valvePass(v, p, vo.get(v.id)); if (x.acc) p = Math.max(p, charge.get(x.acc.id) || 0); return p; };
  const chainR = (x, p) => { for (const v of x.valves.slice().reverse()) p = valvePass(v, p, vo.get(v.id)); return p; };
  for (let it = 0, ch = true; ch && it < 400; it++) {
    ch = false;
    for (const x of L) {
      const pin = Math.max(0, ...x.ins.map(outP)), pout = chainF(x, pin);
      Pin.set(x.l.id, Math.max(Pin.get(x.l.id) || 0, pin)); Pout.set(x.l.id, Math.max(Pout.get(x.l.id) || 0, pout));
      for (const q of x.outs) if (deliver(q, pout)) ch = true;
      if (!x.nr) { const back = chainR(x, Math.max(0, ...x.outs.filter(q => q.n && q.n.type === 'junction').map(outP))); for (const q of x.ins) if (q.n && q.n.type === 'junction' && deliver(q, back)) ch = true; }
    }
  }
  return { J, A, Pin, Pout, vo, run, charge, mode: mode || '' };
}
function chargeLevels() { // a charged accumulator holds what its line reaches with everything running
  if (chargeCache && chargeCache.doc === S && chargeCache.text === docText()) return chargeCache.m;
  const t = trace('charge'), m = new Map();
  for (const a of entries('accumulator')) { if (!isOn(a)) continue; const ls = featLines(a); const p = Math.max(0, ...ls.map(l => t.Pout.get(l.id) || 0)); m.set(a.id, Math.min(num(a, 'NormalPressure', p), p)); }
  chargeCache = { doc: S, text: docText(), m }; return m;
}
const portP = (T, n, p) => T.A.get(n.id + '|' + p) || 0;
function nodeP(T, n) {
  if (n.type === 'junction') return T.J.get(n.id) || 0;
  if (n.type === 'pump') return T.run.get(n.id) ? num(n, 'NormalPressure', 0) : 0;
  if (n.type === 'actuator') { let m = 0; for (let k = 1; k <= copies(n); k++) m = Math.max(m, portP(T, n, String(k))); return m; }
  if (n.type === 'ptu') return Math.min(num(n, 'NormalPressure', 0), portP(T, n, 'MotorInput'));
  return 0;
}
function nodeState(T, n) { // live, low, dead or '' (not traced)
  if (n.type === 'reservoir') return '';
  const p = nodeP(T, n); if (!(p > 0)) return 'dead';
  if (n.type === 'actuator' && !boolv(get(n, 'MasterCylinder'), false) && p < num(n, 'MinimalPressure', 0)) return 'low';
  return 'live';
}

/* ===== FLT file: [HYDRAULICS_SYSTEM_EX1.0] ===== */
const SETTLE = 0.975, AMB = 14.5; // EX1 pumps settle at 97.5% of NormalPressure; empty lines read ambient 14.5 psi
function flt(T, fill) {
  const f = x => (+x).toFixed(3), P = x => f(x > 0 ? Math.max(AMB, x * SETTLE) : AMB), o = [];
  o.push('[HYDRAULICS_SYSTEM_EX1.0]');
  for (const r of entries('reservoir')) o.push(`Reservoir[${nm(r)}] = FillRatio:${f(fill)}`);
  for (const p of entries('pump')) { const t = low(get(p, 'Type')), on = T.run.get(p.id); o.push(`Pump[${nm(p)}] = FillRatio:1.000 #Pressure:${P(on ? num(p, 'NormalPressure', 0) : 0)} #Active:${t === 'manual' ? 'False' : t === 'electric' ? (on ? 'True' : 'False') : 'True'}`); }
  for (const a of entries('actuator')) { const r = copies(a); for (let k = 1; k <= r; k++) o.push(`Actuator[${r > 1 ? nm(a) + '_' + k : nm(a)}] = FillRatio:1.000 #Pressure:${P(portP(T, a, String(k)))}`); }
  for (const j of entries('junction')) o.push(`Junction[${nm(j)}] = FillRatio:1.000 #Pressure:${P(T.J.get(j.id) || 0)}`);
  for (const a of entries('accumulator')) {
    const lp = Math.max(0, ...featLines(a).map(l => (T.Pout.get(l.id) || 0) * SETTLE)), p = Math.max(lp, T.charge.get(a.id) || 0), i0 = num(a, 'InitialPressure', 0), n0 = num(a, 'NormalPressure', 1);
    const fr = p > i0 && n0 > i0 ? Math.min(1, (1 - i0 / p) / (1 - i0 / n0)) : 0; o.push(`Accumulator[${nm(a)}] = FillRatio:${f(fr)} #Pressure:${f(Math.max(AMB, p))}`);
  }
  for (const v of entries('valve')) o.push(`Valve[${nm(v)}] = Status:${T.vo.get(v.id) ? '1.000' : '0.000'}`);
  for (const l of entries('line')) o.push(`Line[${nm(l)}] = InputFillRatio:1.000 #InputPressure:${P(T.Pin.get(l.id) || 0)} #OutputFillRatio:1.000 #OutputPressure:${P(T.Pout.get(l.id) || 0)}`);
  return o;
}

/* ===== Checks ===== */
function check() {
  const out = [], add = (sev, e, rule, msg) => out.push({ sev, id: e ? e.id : 0, rule, msg: (e ? nm(e) + ': ' : '') + msg });
  if (!S || !hasSection()) return out;
  const ver = version(), es = entries(), idx = {};
  if (ver === undefined) add('error', null, 'Version', 'Version is missing. Use Version = 2.');
  else if (!/^[12]$/.test(ver)) add('warn', null, 'Version', 'Version = ' + ver + '. The SDK documents 1 and 2.');
  for (const e of es) (idx[e.type + '.' + e.index] = idx[e.type + '.' + e.index] || []).push(e);
  for (const a of cache().name.values()) a.slice(1).forEach(e => add('error', e, 'Duplicate name', e.type + '.' + e.index + ' shares its name with ' + a.filter(x => x !== e).map(x => x.type + '.' + x.index).join(', ') + '. Names must be unique across the system.'));
  for (const [k, a] of Object.entries(idx)) a.slice(1).forEach(e => add('error', e, 'Duplicate index', k + ' is defined ' + a.length + ' times'));
  for (const t of ORDER) {
    const n = new Set(entries(t).map(e => e.index)), max = Math.max(0, ...n), gap = []; for (let i = 1; i < max; i++) if (!n.has(i)) gap.push(i);
    if (gap.length) add('info', null, 'Index gap', TYPES[t].key + ' skips ' + gap.slice(0, 6).join(', ') + (gap.length > 6 ? '…' : '') + '. The SDK does not say whether gaps are safe.');
  }
  let apu = 0;
  for (const e of es) {
    const fs = fieldsOf(e.type), known = new Map(); for (const f of fs) if (!known.has(low(f.k))) known.set(low(f.k), f);
    for (const f of fs) if (f.req && !get(e, f.k) && (!f.when || f.when(e)) && !(e.type === 'actuator' && f.k === 'MinimalPressure' && boolv(get(e, 'MasterCylinder'), false))) add('error', e, 'Missing key', TYPES[e.type].key + '.' + e.index + ' needs ' + f.k);
    const n = get(e, 'Name'), seen = new Set(); if (n && /\W/.test(n)) add('error', e, 'Invalid name', 'names cannot contain spaces or special characters');
    for (const s of e.segs) {
      if (s.raw != null) { if (s.raw.trim()) add('warn', e, 'Unparsed text', '"' + s.raw.trim().slice(0, 40) + '" is not a Key:Value pair'); continue; }
      const f = known.get(low(s.key)), v = s.flag ? 'true' : s.value.trim();
      if (seen.has(low(s.key))) add('warn', e, 'Repeated key', s.key + ' appears twice'); seen.add(low(s.key));
      if (!f) { add(low(s.key) === 'fluidvolume' ? 'warn' : 'info', e, low(s.key) === 'fluidvolume' ? 'Legacy key' : 'Undocumented key', low(s.key) === 'fluidvolume' ? 'FluidVolume is the legacy name. Use LiquidConsumption.' : s.key + ' is not documented for ' + e.type); continue; }
      if (f.k !== s.key) add('info', e, 'Key spelling', s.key + ' is documented as ' + f.k);
      if (s.flag && f.t !== 'flag') { add('error', e, 'Empty value', s.key + ' has no value'); continue; }
      if (v === '') { add('warn', e, 'Empty value', s.key + ' has no value'); continue; }
      if (f.t === 'num' && Number.isNaN(numv(v)) && !/^\[.*\]$/.test(v)) add('error', e, 'Not a number', s.key + ' = "' + v + '"');
      if (f.t === 'bool' && !/^(0|1|true|false|yes|no)$/i.test(v)) add('warn', e, 'Boolean', s.key + ' = "' + v + '"');
      if (f.t === 'enum' && !f.opts.includes(v)) { const m = f.opts.find(o => low(o) === low(v)); const sdk = e.type === 'pump' && /^(RATDriven|AirDriven)$/i.test(v); add(m || sdk ? 'warn' : 'error', e, m ? 'Value spelling' : sdk ? 'Not simulated' : 'Unknown value', m ? v + ' is documented as ' + m : sdk ? v + ' pumps are listed in the SDK but not simulated' : s.key + ' = "' + v + '" is not a documented value'); }
      if (f.t === 'ref' && !resolve(v, f.to)) add('error', e, 'Broken reference', f.k + ' points at "' + v + '", which is not a ' + f.to.join('/'));
      if (f.t === 'ref' && listv(v).length > 1) add('error', e, 'One accumulator', 'a line holds only one accumulator');
      if (f.t === 'reflist') for (const r of listv(v)) if (!resolve(r, f.to)) { const w = resolve(r); add('error', e, 'Broken reference', f.k + ' lists "' + r + '", ' + (w ? 'which is a ' + w.type : 'which does not exist')); }
      if (f.t === 'ends') for (const r of listv(v)) { const q = resolveEnd(r); if (!q) add('error', e, 'Broken line', f.k + ' lists "' + r + '", which matches no component'); else { const why = endProblem(q, f.dir); if (why) add('error', e, 'Wrong port', f.k + ' "' + r + '": ' + why); } }
      if (f.t === 'effects') for (const x of effv(v)) { const k = Object.keys(EFFECTS).find(y => low(y) === low(x.eff)); if (!k) add('error', e, 'Trigger', '"' + x.eff + '" is not an effect'); else if (!effTarget(x)) add('error', e, 'Broken reference', k + ' needs a ' + EFFECTS[k] + '; "' + x.ref + '" is not one'); }
    }
    const p = k => num(e, k);
    if (e.type === 'pump') {
      const t = low(get(e, 'Type')); if (t === 'apudriven') apu++;
      if (t === 'electric' && !get(e, 'Circuit') && !get(e, 'CircuitIndex')) add('warn', e, 'No power', 'an electric pump needs a Circuit');
      if (get(e, 'Circuit') && get(e, 'CircuitIndex')) add('warn', e, 'Circuit', 'set Circuit or CircuitIndex, not both');
      const L = linesOf(e).map(lineEnds);
      if (!L.some(x => x.outs.some(q => q.n === e))) add('warn', e, 'Not connected', 'no suction line from a reservoir');
      if (!L.some(x => x.ins.some(q => q.n === e && !q.port))) add('warn', e, 'Not connected', 'the pressure port feeds no line');
    }
    if (e.type === 'ptu') {
      const used = new Set(linesOf(e).flatMap(l => { const x = lineEnds(l); return [...x.ins, ...x.outs].filter(q => q.n === e).map(q => q.port); }));
      for (const pp of ['MotorInput', 'PumpInput', 'PumpOutput']) if (!used.has(pp)) add('error', e, 'Not connected', pp + ' must be connected');
      if (boolv(get(e, 'Reversible'), false) && !used.has('MotorOutput')) add('error', e, 'Not connected', 'a reversible PTU needs MotorOutput connected');
    }
    if (e.type === 'actuator') {
      const fed = new Set(linesOf(e).flatMap(l => lineEnds(l).outs.filter(q => q.n === e).map(q => q.port || '1')));
      for (let k = 1; k <= copies(e); k++) if (!fed.has(String(k))) add('warn', e, 'Not connected', copies(e) > 1 ? nm(e) + '_' + k + ' is not fed by any line' : 'not fed by any line');
      if (get(e, 'DropPressure') && version() === '1') add('info', e, 'Version', 'DropPressure is ignored with Version 1');
      if (!boolv(get(e, 'MasterCylinder'), false) && !get(e, 'LiquidConsumption') && !get(e, 'FluidVolume')) add('warn', e, 'Missing key', 'LiquidConsumption is not set');
    }
    if (e.type === 'junction') { const L = linesOf(e).map(lineEnds); if (!L.some(x => x.outs.some(q => q.n === e)) || !L.some(x => x.ins.some(q => q.n === e))) add('warn', e, 'Not connected', 'a junction needs a line in and a line out'); }
    if (e.type === 'reservoir' && !linesOf(e).some(l => lineEnds(l).ins.some(q => q.n === e))) add('warn', e, 'Not connected', 'feeds nothing. Connect it to a pump suction line.');
    if (e.type === 'line') {
      const x = lineEnds(e);
      if (!x.ins.length) add('error', e, 'Broken line', 'no Inputs'); if (!x.outs.length) add('error', e, 'Broken line', 'no Outputs');
      const both = x.ins.filter(q => q.n && x.outs.some(o => o.n === q.n && o.port === q.port)); if (both.length) add('error', e, 'Broken line', nm(both[0].n) + ' is on both sides');
    }
    if (e.type === 'valve' || e.type === 'accumulator') {
      const L = featLines(e); if (!L.length) add('warn', e, 'Not on a line', e.type + ' is not on any line');
      else if (L.length > 1) add('info', e, 'Shared', 'on ' + L.length + ' lines (' + L.map(nm).join(', ') + '). The SDK does not say whether one ' + e.type + ' can serve several lines.');
    }
    if (e.type === 'valve' && !get(e, 'Circuit') && !get(e, 'CircuitIndex') && (!get(e, 'Type') || low(get(e, 'Type')) === 'shutoff')) add('info', e, 'No circuit', 'only key events, triggers and code can move it');
    if (e.type === 'valve' && get(e, 'Type') && low(get(e, 'Type')) !== 'shutoff' && !get(e, 'PressureThreshold')) add('warn', e, 'Missing key', get(e, 'Type') + ' valve has no PressureThreshold; the SDK default is 0.9 psi');
    if (e.type === 'accumulator' && p('InitialPressure') >= p('NormalPressure')) add('warn', e, 'Pressure', 'InitialPressure should be below NormalPressure');
    if (e.type === 'trigger' && !effv(get(e, 'Effects')).length) add('warn', e, 'Trigger', 'has no effects');
  }
  if (apu > 1) add('error', null, 'APU pump', 'only one APUDriven pump is allowed per aircraft');
  // every connected group needs a reservoir; the two sides of a PTU are separate groups
  const par = new Map(), find = a => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; }, grp = q => q.n.type === 'ptu' ? q.n.id + (q.port.startsWith('Motor') ? 'm' : 'p') : String(q.n.id);
  for (const t of NODET) for (const n of entries(t)) for (const g of t === 'ptu' ? [n.id + 'm', n.id + 'p'] : [String(n.id)]) par.set(g, g);
  for (const l of entries('line')) { const x = lineEnds(l), g = [...x.ins, ...x.outs].filter(q => q.n).map(grp); for (const h of g.slice(1)) { const a = find(g[0]), b = find(h); if (a !== b) par.set(b, a); } }
  const withRes = new Set(entries('reservoir').map(r => find(String(r.id)))), flagged = new Set();
  for (const t of NODET) for (const n of entries(t)) { if (t === 'reservoir' || !linesOf(n).length) continue; const r = find(t === 'ptu' ? n.id + 'p' : String(n.id)); if (!withRes.has(r) && !flagged.has(r)) { flagged.add(r); add('warn', n, 'No reservoir', 'this group of components has no reservoir. Every system needs one.'); } }
  const T = trace('all');
  for (const a of entries('actuator')) { if (!linesOf(a).length || boolv(get(a, 'MasterCylinder'), false)) continue; const pmax = nodeP(T, a), need = num(a, 'MinimalPressure', 0); if (!(pmax > 0)) add('warn', a, 'No pressure path', 'never pressurised, even with every pump running and every valve open'); else if (pmax < need) add('warn', a, 'Low pressure', 'needs ' + need + ' psi, gets at most ' + +pmax.toPrecision(4)); }
  const rank = { error: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}
function changes() { // ordered diff of the opened file against the current document
  const o = S.orig, cur = new Set(S.lines.map(l => l.id)), om = new Map(o.map(x => [x.id, x.text])), out = []; let i = 0;
  for (const l of S.lines) {
    const t = lineText(l); if (!om.has(l.id)) { out.push(['+', t]); continue; }
    while (i < o.length && o[i].id !== l.id) { if (!cur.has(o[i].id)) out.push(['-', o[i].text]); i++; }
    i++; if (t !== om.get(l.id)) out.push(['-', om.get(l.id)], ['+', t]);
  }
  for (; i < o.length; i++) if (!cur.has(o[i].id)) out.push(['-', o[i].text]);
  return out;
}
