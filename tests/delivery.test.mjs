// lintLayout, checkLoop, preflightDelivery
import { makeEnv, layer, comp, leaf, group } from './aemock.mjs';
import assert from 'assert';

const call = (g, name, args = {}) => { const r = JSON.parse(g.commandRegistry[name](args)); assert.equal(r.status, 'success', name + ': ' + r.message); return r; };
const kinds = r => r.issues.map(i => i.type);

// A text layer with a fixed comp-space box
function textBox(g, name, box, o = {}) {
  const L = layer(g, 'TextLayer', name, { inPoint: o.inPoint, outPoint: o.outPoint, op: o.op });
  const doc = { text: o.text ?? name, font: o.font ?? 'Lexend-Bold', fontSize: o.fontSize ?? 60, fontObject: o.fontObject };
  const src = group('Text', 'ADBE Text Properties', [leaf('Source Text', 'ADBE Text Document', () => doc, { numKeys: 0, vt: 12 })]);
  const base = L.property;
  L.property = k => (k === 'ADBE Text Properties' || k === 'Text') ? src : base(k);
  L.sourceRectAtTime = () => ({ left: 0, top: 0, width: box[2], height: box[3] });
  L.sourcePointToComp = p => [box[0] + p[0], box[1] + p[1]];
  return L;
}

{ // layout
  const g = makeEnv();
  comp(g, [
    textBox(g, 'Good', [200, 200, 600, 80]),
    textBox(g, 'Edge', [30, 400, 400, 80]),
    textBox(g, 'Cut', [1700, 500, 400, 80]),
    textBox(g, 'Tiny', [200, 700, 200, 20], { fontSize: 14 }),
    textBox(g, 'Over', [500, 230, 600, 80]),
    textBox(g, 'NearLeft', [203, 850, 300, 80]),
    textBox(g, 'Hidden', [-500, 0, 100, 50], { op: () => 0 }),
  ]);
  const r = call(g, 'lintLayout');
  const by = t => r.issues.filter(i => i.type === t).map(i => i.layer);
  assert.deepEqual(by('outsideSafeArea'), ['Edge']);
  assert.deepEqual(by('clipped'), ['Cut']);
  assert.deepEqual(by('smallText'), ['Tiny']);
  assert.deepEqual(r.issues.filter(i => i.type === 'textOverlap').map(i => i.layer + '+' + i.other), ['Good+Over']);
  assert(r.issues.some(i => i.type === 'almostAligned' && i.other === 'NearLeft'));
  assert(!JSON.stringify(r.issues).includes('Hidden'), 'invisible layers are ignored');
  // layers that never share the screen don't overlap
  const h = makeEnv();
  comp(h, [textBox(h, 'A', [200, 200, 600, 80], { outPoint: 2 }), textBox(h, 'B', [200, 200, 600, 80], { inPoint: 2 })]);
  assert.deepEqual(kinds(call(h, 'lintLayout')), []);
}

{ // loops: comp is 5 s at 30 fps
  const TAU = 2 * Math.PI;
  const run = (...ls) => { const g = makeEnv(); comp(g, ls.map(f => f(g))); return call(g, 'checkLoop'); };
  assert.equal(run(g => layer(g, 'AVLayer', 'Sine', { pos: t => [960 + 40 * Math.sin(TAU * t / 5), 540] })).seamless, true);
  const spin = run(g => layer(g, 'AVLayer', 'Spin', { rot: t => 72 * t }));
  assert.equal(spin.seamless, true, 'a full turn closes: ' + JSON.stringify(spin.issues));
  assert.deepEqual(kinds(run(g => layer(g, 'AVLayer', 'Part', { rot: t => 50 * t }))), ['valueJump']);
  assert.deepEqual(kinds(run(g => layer(g, 'AVLayer', 'Drift', { pos: t => [100 * t, 540] }))), ['valueJump']);
  // same value at both ends, opposite speed: hitch
  assert.deepEqual(kinds(run(g => layer(g, 'AVLayer', 'VShape', { pos: t => [960 + 100 * Math.abs(t - 2.5), 540] }))), ['speedJump']);
  assert.deepEqual(kinds(run(g => layer(g, 'AVLayer', 'Late', { inPoint: 1 }))), ['layerPops']);
  assert.deepEqual(kinds(run(g => layer(g, 'AVLayer', 'LateFaded', { inPoint: 1, op: () => 0 }))), []);
  // jump inside a precomp is found through its offset
  const g = makeEnv();
  const inner = comp(g, [layer(g, 'AVLayer', 'Inner', { pos: t => [100 * t, 0] })], { name: 'Pre' });
  const pre = layer(g, 'AVLayer', 'PreLayer', { source: inner }); pre.startTime = 0; pre.stretch = 100;
  comp(g, [pre]);
  const nested = call(g, 'checkLoop');
  assert.equal(nested.issues[0].layer, 'PreLayer > Inner');
  pre.timeRemapEnabled = true;
  assert.equal(call(g, 'checkLoop').seamless, 'unproven');
}

{ // preflight
  const g = makeEnv();
  const foot = (id, name, p, missing) => Object.assign(new g.FootageItem(), { id, name, file: { fsName: p }, footageMissing: !!missing, mainSource: { isStill: false } });
  const withFx = (L, ...fx) => { const base = L.property; const grp = group('Effects', 'ADBE Effect Parade', fx.map(m => group(m, m, []))); L.property = k => k === 'ADBE Effect Parade' ? grp : base(k);
    L.numProperties = 1; const only = base('ADBE Transform Group'); const p0 = L.property; L.property = k => k === 1 ? only : p0(k); return L; };
  const C = comp(g, [
    textBox(g, 'Name', [200, 200, 600, 80], { font: 'LSMLexendDeca-Bold', fontObject: { familyName: 'LSM Lexend Deca', styleName: 'Bold', isFromAdobeFonts: false, isSubstitute: false } }),
    textBox(g, 'Lost', [200, 400, 600, 80], { font: 'Gone', fontObject: { isSubstitute: true } }),
    layer(g, 'AVLayer', 'Curtain', { source: foot(1, 'cilpa.mov', '/private/tmp/cilpa.mov') }),
    layer(g, 'AVLayer', 'Fine', { source: foot(2, 'cilpa.mp4', '/Users/p/Projects/x/cilpa.mp4') }),
    layer(g, 'AVLayer', 'Offline', { source: foot(3, 'gone.png', '/x/gone.png', true) }),
    withFx(layer(g, 'AVLayer', 'Fx', {}), 'ADBE Glo2', 'CC Light Sweep', 'Keylight 906', 'VIDEOCOPILOT OpticalFlares'),
  ]);
  Object.assign(C, { motionGraphicsTemplateControllerCount: 1, getMotionGraphicsTemplateControllerName: () => 'Name', motionGraphicsTemplateName: 'LT',
    markerProperty: { numKeys: 0 } });
  const r = call(g, 'preflightDelivery');
  assert.equal(r.ready, false);
  assert.deepEqual(kinds(r).sort(), ['fontNotEmbedded', 'missingFont', 'missingFootage', 'newVersion', 'noProtectedRegion', 'riskyFootageFormat', 'temporaryPath', 'thirdPartyEffect'].sort());
  assert(r.issues.find(i => i.type === 'thirdPartyEffect').detail.includes('OpticalFlares'));
  assert.deepEqual(r.controls, ['Name']);
  const ren = kinds(call(g, 'preflightDelivery', { target: 'render' }));
  assert(!ren.includes('riskyFootageFormat') && !ren.includes('noProtectedRegion') && ren.includes('missingFont'));
}
console.log('delivery checks passed');
