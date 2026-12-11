// Run: npm test
// Minimal After Effects object-model mock for exercising commands.jsx in Node.
import fs from 'fs';
import vm from 'vm';
export function makeEnv(pre) {
  const g = {};
  g.commandRegistry = {};
  g.PropertyType = { PROPERTY: 6012, INDEXED_GROUP: 6013, NAMED_GROUP: 6014 };
  g.PropertyValueType = { NO_VALUE: 0, ThreeD_SPATIAL: 1, ThreeD: 2, TwoD_SPATIAL: 3, TwoD: 4, OneD: 5, COLOR: 6, CUSTOM_VALUE: 7, MARKER: 8, LAYER_INDEX: 9, MASK_INDEX: 10, SHAPE: 11, TEXT_DOCUMENT: 12 };
  g.KeyframeInterpolationType = { LINEAR: 6612, BEZIER: 6613, HOLD: 6614 };
  class AVLayer {} class TextLayer extends AVLayer {} class ShapeLayer extends AVLayer {} class CameraLayer {} class LightLayer {}
  class CompItem {} class FootageItem {} class Shape {} class TextDocument {} class MarkerValue {}
  Object.assign(g, { AVLayer, TextLayer, ShapeLayer, CameraLayer, LightLayer, CompItem, FootageItem, Shape, TextDocument, MarkerValue });
  g.undoLog = [];
  g.app = { beginUndoGroup: n => g.undoLog.push('begin ' + n), endUndoGroup: () => g.undoLog.push('end'), version: '27.0', project: {} };
  g.findCompByArgs = () => g.__comp;
  g.findLayerInComp = (comp, idx, name) => { for (let i = 1; i <= comp.numLayers; i++) { const l = comp.layer(i); if ((name && l.name === name) || (idx && l.index === idx)) return l; } return null; };
  g.KeyframeEase = class KeyframeEase { constructor(speed, influence) { this.speed = speed; this.influence = influence; } };
  g.CloseOptions = { DO_NOT_SAVE_CHANGES: 1, SAVE_CHANGES: 2, PROMPT_TO_SAVE_CHANGES: 3 };
  g.console = console; g.Math = Math; g.JSON = JSON; g.Infinity = Infinity;
  if (pre) pre(g);
  vm.createContext(g);
  vm.runInContext(fs.readFileSync(process.env.CMDS || new URL('../src/scripts/commands.jsx', import.meta.url), 'utf8'), g);
  return g;
}
export function leaf(name, matchName, fn, opts = {}) {
  return Object.assign({ propertyType: 6012, name, matchName, numKeys: opts.numKeys ?? 2, expression: opts.expression || '', expressionEnabled: !!opts.expression,
    propertyValueType: opts.vt ?? 3, valueAtTime: (t) => fn(t), get value() { return fn(0); }, dimensionsSeparated: false, enabled: true, canSetExpression: true }, opts.extra || {});
}
export function group(name, matchName, children) {
  return { propertyType: 6014, name, matchName, get numProperties() { return children.length; },
    property(k) { if (typeof k === 'number') return children[k - 1]; return children.find(c => c.matchName === k || c.name === k) || null; } };
}
export function layer(g, Cls, name, opts) {
  const L = new g[Cls]();
  const tf = group('Transform', 'ADBE Transform Group', [
    leaf('Position', 'ADBE Position', opts.pos || (() => [960, 540]), { numKeys: opts.pos ? 2 : 0 }),
    leaf('Scale', 'ADBE Scale', opts.scale || (() => [100, 100]), { numKeys: opts.scale ? 2 : 0, vt: 2 }),
    leaf('Rotation', 'ADBE Rotate Z', opts.rot || (() => 0), { numKeys: opts.rot ? 2 : 0, vt: 5 }),
    leaf('Opacity', 'ADBE Opacity', opts.op || (() => 100), { numKeys: opts.op ? 2 : 0, vt: 5 }),
  ]);
  const groups = [tf];
  if (Cls === 'TextLayer') groups.push(group('Text', 'ADBE Text Properties', [leaf('Source Text', 'ADBE Text Document', () => ({ text: opts.text || 'Hello world' }), { numKeys: 0, vt: 12 })]));
  Object.assign(L, { name, index: 0, inPoint: opts.inPoint ?? 0, outPoint: opts.outPoint ?? 5, enabled: true, guideLayer: false, source: opts.source || null,
    property: (k) => groups.find(x => x.matchName === k || x.name === k) || null,
    sourceRectAtTime: () => opts.full ? { left: 0, top: 0, width: 1920, height: 1080 } : { left: -100, top: -30, width: 200, height: 60 },
    sourcePointToComp: (p) => { if (opts.full) return p; const P = (opts.pos || (() => [960, 540]))(0); return [p[0] + P[0], p[1] + P[1]]; } });
  return L;
}
export function comp(g, layers, o = {}) {
  layers.forEach((l, i) => l.index = i + 1);
  const C = new g.CompItem();
  Object.assign(C, { name: o.name || 'Main', id: 1, frameRate: 30, frameDuration: 1 / 30, duration: o.duration ?? 5, width: 1920, height: 1080, time: 0,
    workAreaStart: 0, workAreaDuration: o.duration ?? 5, numLayers: layers.length, layer: i => layers[i - 1] });
  g.__comp = C; return C;
}
export const lin = (t, a, b, v0, v1) => t <= a ? v0 : t >= b ? v1 : v0 + (v1 - v0) * (t - a) / (b - a);
export const expoOut = (t, a, b, v0, v1) => { if (t <= a) return v0; if (t >= b) return v1; const u = (t - a) / (b - a); return v0 + (v1 - v0) * (1 - Math.pow(2, -10 * u)); };
export const springTo = (t, a, v0, v1, w = 14, z = 0.6) => { if (t <= a) return v0; const tt = t - a, wd = w * Math.sqrt(1 - z * z); return v0 + (v1 - v0) * (1 - Math.exp(-z * w * tt) * (Math.cos(wd * tt) + z * w / wd * Math.sin(wd * tt))); };

// A keyframed leaf property with the keyframe API applyEasing uses
export function keyedProp(name, matchName, keys, vt = 5) {
  const K = keys.map(k => ({ time: k[0], value: k[1], inType: 6612, outType: 6612, inEase: null, outEase: null }));
  return {
    propertyType: 6012, name, matchName, propertyValueType: vt, canSetExpression: true, _expr: '', expressionEnabled: false, expressionError: '',
    get expression() { return this._expr; }, set expression(v) { this._expr = v; this.expressionEnabled = v !== ''; },
    get numKeys() { return K.length; }, keyTime: k => K[k - 1].time, keyValue: k => K[k - 1].value,
    keyInInterpolationType: k => K[k - 1].inType, keyOutInterpolationType: k => K[k - 1].outType,
    setInterpolationTypeAtKey(k, i, o) { K[k - 1].inType = i; K[k - 1].outType = o ?? i; },
    keyInTemporalEase: k => K[k - 1].inEase, keyOutTemporalEase: k => K[k - 1].outEase,
    setTemporalEaseAtKey(k, i, o) { K[k - 1].inEase = i; K[k - 1].outEase = o ?? i; },
    _keys: K, valueAtTime: () => K[0].value
  };
}

// Evaluate an After Effects expression the way AE would for one property (enough for MCP's expressions)
export function evalExpression(src, keys, time) {
  const key = i => ({ time: keys[i - 1][0], value: keys[i - 1][1] });
  const last = keys.filter(k => k[0] <= time).pop() || keys[0];
  const add = (a, b) => Array.isArray(a) ? a.map((x, i) => x + b[i]) : a + b;
  const sub = (a, b) => Array.isArray(a) ? a.map((x, i) => x - b[i]) : a - b;
  const mul = (a, s) => Array.isArray(a) ? a.map(x => x * s) : a * s;
  // AE returns the value of the last evaluated statement; emulate with eval() inside a function scope
  const f = new Function('key', 'numKeys', 'time', 'value', 'add', 'sub', 'mul', 'return eval(arguments[7]);');
  return f(key, keys.length, time, last[1], add, sub, mul, src);
}

// Value of a 1D segment under AE's temporal bezier (influence = fraction of the gap, speed = slope at the key)
export function aeBezierValue(t0, v0, outEase, t1, v1, inEase, t) {
  const T = t1 - t0;
  const P1 = [t0 + outEase.influence / 100 * T, v0 + outEase.speed * outEase.influence / 100 * T];
  const P2 = [t1 - inEase.influence / 100 * T, v1 - inEase.speed * inEase.influence / 100 * T];
  const bz = (a, b, c, d, s) => (1 - s) ** 3 * a + 3 * (1 - s) ** 2 * s * b + 3 * (1 - s) * s * s * c + s ** 3 * d;
  let lo = 0, hi = 1, s = 0.5;
  for (let i = 0; i < 60; i++) { s = (lo + hi) / 2; if (bz(t0, P1[0], P2[0], t1, s) < t) lo = s; else hi = s; }
  return bz(v0, P1[1], P2[1], v1, s);
}

// ExtendScript File/Folder backed by the real filesystem, and a project that lives in a file
export function installFs(g, projectPath) {
  const path = require_path();
  class File {
    constructor(p) { this.fsName = String(p); }
    get name() { return path.basename(this.fsName); }
    get parent() { return new Folder(path.dirname(this.fsName)); }
    get exists() { return fsm.existsSync(this.fsName); }
    copy(target) { try { fsm.copyFileSync(this.fsName, typeof target === 'string' ? target : target.fsName); return true; } catch { return false; } }
    remove() { try { fsm.unlinkSync(this.fsName); return true; } catch { return false; } }
    rename(newName) { try { const t = path.join(path.dirname(this.fsName), newName); fsm.renameSync(this.fsName, t); this.fsName = t; return true; } catch { return false; } }
  }
  class Folder {
    constructor(p) { this.fsName = String(p); }
    get exists() { return fsm.existsSync(this.fsName); }
    create() { fsm.mkdirSync(this.fsName, { recursive: true }); return true; }
    getFiles(mask) { const re = new RegExp('^' + String(mask || '*').replace(/\./g, '\\.').replace(/\*/g, '.*') + '$'); return fsm.readdirSync(this.fsName).filter(n => re.test(n)).map(n => fsm.statSync(path.join(this.fsName, n)).isDirectory() ? new Folder(path.join(this.fsName, n)) : new File(path.join(this.fsName, n))); }
  }
  g.File = File; g.Folder = Folder;
  const state = { opened: [], closed: 0, content: 'v1' };
  const proj = () => ({ file: new File(projectPath), numItems: 3,
    save() { fsm.writeFileSync(projectPath, state.content); },
    close() { state.closed++; g.app.project = { file: null }; } });
  g.app.project = proj();
  g.app.open = f => { state.opened.push(f.fsName); g.app.project = proj(); state.content = fsm.readFileSync(f.fsName, 'utf8'); return g.app.project; };
  return state;
}
import fsm from 'fs';
import { createRequire } from 'module';
const require_path = () => createRequire(import.meta.url)('path');
