// listFontAxes, animateFontAxis, styleTextRange, createParametricMesh, setTrackMatte, addProtectedRegion
import { makeEnv, layer, comp } from './aemock.mjs';
import assert from 'assert';
const raw = (g, n, a) => JSON.parse(g.commandRegistry[n](a));
const ok = (g, n, a) => { const r = raw(g, n, a); assert.equal(r.status, 'success', n + ': ' + r.message); return r; };
const bad = (g, n, a, re) => { const r = raw(g, n, a); assert.equal(r.status, 'error'); assert.match(r.message, re); };

// Growable property tree. Adding a sibling to an indexed group invalidates earlier references, as in After Effects.
function node(name, matchName, parent, extra = {}) {
  const kids = [];
  const n = { name, matchName, propertyType: 6014, parentProperty: parent, valid: true, get numProperties() { return kids.length; }, kids,
    property(k) { assert(n.valid, 'stale reference to ' + name); return typeof k === 'number' ? kids[k - 1] : kids.find(c => c.matchName === k || c.name === k) || null; },
    add(c) { kids.push(c); return c; }, ...extra };
  return n;
}
function prop(name, matchName, parent) {
  return { name, matchName, parentProperty: parent, propertyType: 6012, keys: [], v: null, setValue(v) { this.v = v; }, setValueAtTime(t, v) { this.keys.push([t, v]); } };
}
function axisLayer(g, axes, withApi = true) {
  const L = layer(g, 'TextLayer', 'Title', {});
  const doc = { text: 'Hello', font: 'Var', fontSize: 80, fontObject: { designAxesData: axes } };
  const text = node('Text', 'ADBE Text Properties', L);
  text.add({ name: 'Source Text', matchName: 'ADBE Text Document', valueAtTime: () => doc, value: doc });
  const anims = text.add(node('Animators', 'ADBE Text Animators', text));
  anims.addProperty = m => {
    const a = anims.add(node('Animator 1', m, anims)); a.remove = () => anims.kids.pop();
    const props = a.add(node('Properties', 'ADBE Text Animator Properties', a));
    if (withApi) props.addVariableFontAxis = tag => props.add(prop(tag, 'ADBE Text VF Axis', props));
    const sels = a.add(node('Selectors', 'ADBE Text Selectors', a));
    sels.addProperty = sm => { props.valid = false; const s = sels.add(node('Range Selector 1', sm, sels)); s.add(prop('Start', 'ADBE Text Percent Start', s)); return s; };
    return a;
  };
  const base = L.property; L.property = k => k === 'ADBE Text Properties' ? text : base(k);
  return { L, anims };
}
const WGHT = [{ tag: 'wght', name: 'Weight', min: 100, max: 900, default: 400 }];

{
  const g = makeEnv(); const { L, anims } = axisLayer(g, WGHT); comp(g, [L]);
  assert.deepEqual(ok(g, 'listFontAxes', { layerName: 'Title' }).axes, [{ tag: 'wght', name: 'Weight', min: 100, max: 900, defaultValue: 400 }]);
  const r = ok(g, 'animateFontAxis', { layerName: 'Title', axis: 'wght', from: 200, to: 800, start: 1, duration: 0.5 });
  assert.deepEqual(anims.kids[0].kids[0].kids[0].keys, [[1, 200], [1.5, 800]]);
  assert.equal(r.keyedPath[r.keyedPath.length - 1], 'wght');
  const c = ok(g, 'animateFontAxis', { layerName: 'Title', from: 900, mode: 'characters', start: 0, duration: 1, name: 'Sweep' });
  assert.deepEqual(anims.kids[1].kids[1].kids[0].kids[0].keys, [[0, 0], [1, 100]]);
  assert.equal(c.keyedPath[c.keyedPath.length - 1], 'Start');
  bad(g, 'animateFontAxis', { layerName: 'Title', from: 1000 }, /outside this font's range/);
  bad(g, 'animateFontAxis', { layerName: 'Title', axis: 'wdth', from: 100 }, /no 'wdth' axis/);
  // Adobe's help page spells the fields differently
  const h = makeEnv(); const v = axisLayer(h, [{ tag: 'wght', name: 'Weight', minValue: 1, maxValue: 9, defaultValue: 4 }]); comp(h, [v.L]);
  assert.equal(ok(h, 'listFontAxes', { layerName: 'Title' }).axes[0].max, 9);
  // old After Effects: clear message and nothing left behind
  const o = makeEnv(); const old = axisLayer(o, WGHT, false); comp(o, [old.L]);
  bad(o, 'animateFontAxis', { layerName: 'Title', from: 200 }, /26\.0 or newer/);
  assert.equal(old.anims.kids.length, 0);
}

{ // ranges
  const g = makeEnv();
  const styled = []; let written = null;
  const doc = { text: 'Laimīgu 2027 un 2027', font: 'A', characterRange: (a, b) => { const c = { a, b }; styled.push(c); return c; } };
  const L = layer(g, 'TextLayer', 'T', {});
  const src = { numKeys: 0, value: doc, setValue: d => { written = d; } };
  const base = L.property; L.property = k => k === 'ADBE Text Properties' ? { property: () => src } : base(k);
  comp(g, [L]);
  ok(g, 'styleTextRange', { layerName: 'T', ranges: [{ match: '2027', occurrence: 2, fontSize: 90, fillColor: [1, 0.8, 0.3] }, { start: 0, end: 7, tracking: 20 }] });
  assert.deepEqual(styled[0], { a: 16, b: 20, fontSize: 90, applyFill: true, fillColor: [1, 0.8, 0.3] });
  assert.deepEqual(styled[1], { a: 0, b: 7, tracking: 20 });
  assert.equal(written, doc);
  bad(g, 'styleTextRange', { layerName: 'T', ranges: [{ match: '2028' }] }, /not found/);
  bad(g, 'styleTextRange', { layerName: 'T', ranges: [{ start: 5, end: 99 }] }, /outside the text/);
}

{ // mesh
  const g = makeEnv(h => { h.ParametricMeshType = { CUBE: 1, SPHERE: 2 }; });
  const M = layer(g, 'AVLayer', 'm', {}); const width = prop('Width', 'w', null);
  M.parametricMeshOptions = { width, height: 5 }; M.parametricBevelOptions = { radius: 0 };
  const C = comp(g, []); C.layers = { addParametricMesh: (n, t) => { M.name = n; M.type = t; return M; } };
  const r = ok(g, 'createParametricMesh', { type: 'cube', name: 'Box', options: { width: 300, height: 100, nope: 1 }, bevel: { radius: 12 } });
  assert.equal(width.v, 300); assert.equal(M.parametricMeshOptions.height, 100); assert.equal(M.parametricBevelOptions.radius, 12);
  assert.deepEqual(r.failed.map(f => f.option), ['options.nope']);
  bad(g, 'createParametricMesh', { type: 'sphere', bevel: { radius: 1 } }, /bevelled/);
  bad(makeEnv(h => { h.findCompByArgs = null; }) && (() => { const x = makeEnv(); comp(x, []); return x; })(), 'createParametricMesh', {}, /26\.3 or newer/);
}

{ // mattes and protected regions
  const g = makeEnv(h => { h.TrackMatteType = { ALPHA: 1, ALPHA_INVERTED: 2, LUMA: 3, LUMA_INVERTED: 4 }; });
  const A = layer(g, 'AVLayer', 'Fill', {}), B = layer(g, 'AVLayer', 'Shape', {});
  A.setTrackMatte = (m, t) => { A.matte = [m.name, t]; };
  const C = comp(g, [A, B]);
  ok(g, 'setTrackMatte', { layerName: 'Fill', matteLayer: 'Shape', type: 'lumaInverted', hideMatte: true });
  assert.deepEqual(A.matte, ['Shape', 4]); assert.equal(B.enabled, false);
  bad(g, 'setTrackMatte', { layerName: 'Fill', matteLayer: 'Fill' }, /own matte/);
  const set = []; C.markerProperty = { setValueAtTime: (t, m) => set.push([t, m.duration, m.protectedRegion]) };
  ok(g, 'addProtectedRegion', { start: 0, end: 0.6 });
  assert.deepEqual(set, [[0, 0.6, true]]);
  bad(g, 'addProtectedRegion', { start: 4, end: 9 }, /inside the comp/);
}
console.log('type, 3D and matte commands passed');
