// Run: npm test
// Minimal After Effects object-model mock for exercising commands.jsx in Node.
import fs from 'fs';
import vm from 'vm';
export function makeEnv() {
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
  g.console = console; g.Math = Math; g.JSON = JSON; g.Infinity = Infinity;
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
