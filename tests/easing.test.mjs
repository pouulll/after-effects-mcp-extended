// applyEasing: the generated expressions and native eases reproduce Remotion's curves
// (reference values in remotion-reference.json were computed with the remotion@4 package).
import fs from 'fs';
import assert from 'assert';
import { makeEnv, layer, comp, keyedProp, evalExpression, aeBezierValue } from './aemock.mjs';
const ref = JSON.parse(fs.readFileSync(new URL('./remotion-reference.json', import.meta.url)));
const frames = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30];

function setup(prop) {
  const g = makeEnv();
  const L = layer(g, 'ShapeLayer', 'Box', {});
  const tf = L.property('ADBE Transform Group');
  const orig = tf.property; tf.property = k => (k === prop.name || k === prop.matchName) ? prop : orig.call(tf, k);
  comp(g, [L], { duration: 5 });
  return g;
}
function check(name, got, want, tol) {
  const err = Math.max(...got.map((v, i) => Math.abs(v - want[i])));
  assert(err < tol, `${name}: max error ${err} (got ${got.map(v => v.toFixed(2))})`);
  console.log(`${name}: max error ${err.toExponential(2)}`);
}
const run = (g, a) => JSON.parse(g.commandRegistry.applyEasing({ layerName: 'Box', ...a }));

// 1. overshooting bezier -> expression
{ const keys = [[1, 100], [2, 500]]; const p = keyedProp('Rotation', 'ADBE Rotate Z', keys); const g = setup(p);
  const r = run(g, { path: 'Transform/Rotation', curve: 'backOut' }); assert.equal(r.results[0].method, 'expression');
  check('backOut expression', frames.map(f => evalExpression(p.expression, keys, 1 + f / 30)), ref.backOut, 1e-3); }
// 2. perceptual scale
{ const keys = [[0, [20, 20]], [1, [100, 100]]]; const p = keyedProp('Scale', 'ADBE Scale', keys, 4); const g = setup(p);
  run(g, { path: 'Transform/Scale', curve: 'expoOut', perceptual: true });
  check('expoOut perceptual scale', frames.map(f => evalExpression(p.expression, keys, f / 30)[0]), ref.expoOutScalePerceptual, 1e-3); }
// 3. Easing.spring fit
for (const [cfg, name] of [[{ damping: 200 }, 'springFitDamping200'], [{}, 'springFitDefault']]) {
  const keys = [[0, 0], [1, 1000]]; const p = keyedProp('Opacity', 'ADBE Opacity', keys); const g = setup(p);
  run(g, { path: 'Transform/Opacity', spring: cfg });
  check(name, frames.map(f => evalExpression(p.expression, keys, f / 30)), ref[name], 0.5);
}
// 4. physical spring()
{ const keys = [[0, 0], [0, 0]]; keys[1] = [0.0001, 1000];
  const p = keyedProp('Opacity', 'ADBE Opacity', [[0, 0], [0, 1000]]); const g = setup(p);
  run(g, { path: 'Transform/Opacity', spring: { damping: 12, stiffness: 200 }, springMode: 'physical' });
  const ks = [[-1, 0], [0, 1000]];
  check('physical spring', [0, 3, 6, 9, 12, 15, 20, 30, 45].map(f => evalExpression(p.expression, ks, f / 30)), ref.springPhysical_d12_k200, 0.5); }
// 5. native eases reproduce a non-overshooting curve under AE's bezier model, both directions
for (const [v0, v1] of [[0, 960], [960, 100]]) {
  const keys = [[0.5, v0], [1.5, v1]]; const p = keyedProp('Rotation', 'ADBE Rotate Z', keys); const g = setup(p);
  const r = run(g, { path: 'Transform/Rotation', curve: 'expoOut' }); assert.equal(r.results[0].method, 'native');
  const K = p._keys;
  const got = frames.map(f => aeBezierValue(0.5, v0, K[0].outEase[0], 1.5, v1, K[1].inEase[0], 0.5 + f / 30));
  const x1 = 0.16, y1 = 1, x2 = 0.3, y2 = 1; // reference: exact cubic-bezier
  const cb = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  const want = frames.map(f => { const u = f / 30; let lo = 0, hi = 1, s = 0.5; for (let i = 0; i < 60; i++) { s = (lo + hi) / 2; if (cb(x1, x2, s) < u) lo = s; else hi = s; } return v0 + (v1 - v0) * cb(y1, y2, s); });
  check(`native expoOut ${v0}->${v1}`, got, want, 0.05);
  assert.equal(K[0].outType, 6613); assert.equal(K[1].inType, 6613);
}
// 6. guards
{ const p = keyedProp('Rotation', 'ADBE Rotate Z', [[0, 0], [1, 1]]); p.expression = 'wiggle(1,1)'; const g = setup(p);
  const r = run(g, { path: 'Transform/Rotation', curve: 'backOut' }); assert.equal(r.status, 'error'); assert(/already has an expression/.test(r.message)); }
{ const p = keyedProp('Rotation', 'ADBE Rotate Z', [[0, 0], [1, 1]]); const g = setup(p);
  const r = run(g, { path: 'Transform/Rotation', curve: 'backOut', method: 'native' }); assert.equal(r.status, 'error'); }
console.log('applyEasing tests passed');
