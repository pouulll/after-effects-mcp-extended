// Regressions for the bugs found in the first real-AE run (2026-12-11).
import { makeEnv, layer, comp, lin, expoOut, springTo, keyedProp, group } from './aemock.mjs';
import assert from 'assert';

const lint = build => { const g = makeEnv(); build(g); return JSON.parse(g.commandRegistry.lintMotion({})); };

// uniformTiming now fires on 3 equal moves
const three = lint(g => comp(g, [
  layer(g, 'ShapeLayer', 'A', { pos: t => [expoOut(t, 0.5, 1.03, 0, 960), 300] }),
  layer(g, 'ShapeLayer', 'B', { pos: t => [expoOut(t, 1.2, 1.73, 0, 960), 500] }),
  layer(g, 'ShapeLayer', 'C', { pos: t => [expoOut(t, 2.0, 2.53, 0, 960), 700] }),
]));
assert(three.issues.some(i => i.type === 'uniformTiming'), '3 equal moves not flagged: ' + JSON.stringify(three.issues.map(i => i.type)));

// popOn: a layer entering at 1 s fully visible with no move is a hard pop; one that slides in from its in-point is not
const pop = lint(g => comp(g, [
  layer(g, 'TextLayer', 'Popper', { inPoint: 1, text: 'Hi' }),
  layer(g, 'ShapeLayer', 'Slider', { inPoint: 1, pos: t => [expoOut(t, 1, 1.6, 0, 960), 400] }),
  layer(g, 'ShapeLayer', 'Fader', { inPoint: 1, op: t => lin(t, 1, 1.4, 0, 100) }),
]));
const pops = pop.issues.filter(i => i.type === 'popOn').map(i => i.layer);
assert.deepStrictEqual(pops, ['Popper'], 'popOn: ' + JSON.stringify(pops));
console.log('lint fixes passed');

// listAnimatedProperties: slots spread across layers, backgrounds last
{
  const g = makeEnv();
  comp(g, [
    layer(g, 'AVLayer', 'BG', { full: true, pos: t => [960 + 20 * Math.sin(t), 540], scale: t => [100 + t, 100 + t], rot: t => t }),
    layer(g, 'ShapeLayer', 'Hero', { pos: t => [expoOut(t, 0.5, 1, 0, 960), 540], scale: t => { const s = springTo(t, 0.7, 0, 100); return [s, s]; }, rot: t => t * 10, op: t => lin(t, 0, 0.3, 0, 100) }),
    layer(g, 'ShapeLayer', 'Bar', { scale: t => { const s = springTo(t, 0.9, 0, 100); return [s, s]; } }),
  ]);
  const r = JSON.parse(g.commandRegistry.listAnimatedProperties({ max: 4 }));
  const picked = r.properties.map(p => p.layerName + ':' + p.kind);
  assert(picked.includes('Bar:scale'), 'bar scale crowded out: ' + picked);
  assert(!picked.some(p => p.startsWith('BG')), 'background took a slot: ' + picked);
  assert.strictEqual(r.totalAnimated, 8);
  console.log('listAnimatedProperties passed', picked.join(', '));
}

// staggerLayers default ("keys" for shape/text layers) shifts keys, keeps in-points and eases
{
  const g = makeEnv();
  const mk = (name) => {
    const p = keyedProp('Position', 'ADBE Position', [[0.5, [0, 0]], [1.0, [960, 540]]], 3);
    p._keys[0].outEase = [{ speed: 0, influence: 75 }];
    p.isSpatial = false;
    p.setValueAtTime = function (t, v) { this._keys.push({ time: t, value: v, inType: 6612, outType: 6612, inEase: null, outEase: null }); this._keys.sort((a, b) => a.time - b.time); };
    p.removeKey = function (k) { this._keys.splice(k - 1, 1); };
    const tf = group('Transform', 'ADBE Transform Group', [p]);
    const L = new g.ShapeLayer();
    Object.assign(L, { name, inPoint: 0, outPoint: 5, startTime: 0, locked: false, source: null, numProperties: 1, property: k => (k === 1 || k === 'ADBE Transform Group') ? tf : null, _p: p });
    return L;
  };
  const ls = [mk('A'), mk('B'), mk('C')];
  comp(g, ls);
  const r = JSON.parse(g.commandRegistry.staggerLayers({ offsetSeconds: 0.1 }));
  assert.strictEqual(r.status, 'success', JSON.stringify(r));
  assert.deepStrictEqual(ls.map(l => l.inPoint), [0, 0, 0], 'in-points moved');
  assert.deepStrictEqual(ls.map(l => +l._p.keyTime(1).toFixed(3)), [0.5, 0.6, 0.7]);
  assert.deepStrictEqual(ls[2]._p.keyOutTemporalEase(1), [{ speed: 0, influence: 75 }], 'ease lost');
  assert.deepStrictEqual(r.layers.map(l => l.mode), ['keys', 'keys', 'keys']);
  const r2 = JSON.parse(g.commandRegistry.staggerLayers({ offsetSeconds: 0.1, mode: 'startTime', layerIndices: [1, 2] }));
  assert.strictEqual(ls[1].startTime, 0.1);
  console.log('staggerLayers passed');
}

// addToRenderQueue: no template + .mp4 → picks an H.264 output module; listRenderQueue on an empty queue still lists templates
{
  const TEMPLATES = ['High Quality', 'H.264 - Match Render Settings -  5 Mbps', 'High Quality with Alpha', 'H.264 - Match Render Settings - 15 Mbps', 'Lossless', 'PNG Sequence', '_HIDDEN X'];
  const items = [];
  const mkItem = () => {
    const om = { templates: TEMPLATES, file: null, applied: null, applyTemplate(t) { this.applied = t; } };
    return { templates: ['Best Settings'], outputModule: () => om, remove() { items.splice(items.indexOf(this), 1); }, _om: om };
  };
  const g = makeEnv(g => {
    g.File = class { constructor(p) { this.fsName = p; } };
    g.describeRQItem = (it, i) => ({ index: i });
    g.addToRenderQueue = args => {
      const it = mkItem(); items.push(it);
      // like AE: the default module (NotchLC .mov) swaps the extension
      it._om.file = new g.File(String(args.outputPath).replace(/\.\w+$/, '.mov'));
      if (args.outputModuleTemplate) it._om.applyTemplate(args.outputModuleTemplate);
      return JSON.stringify({ status: 'success', warnings: [] });
    };
    g.listRenderQueue = () => JSON.stringify(items.length ? { status: 'success', count: items.length, availableOutputModuleTemplates: TEMPLATES } : { status: 'success', count: 0, items: [] });
  });
  const C = comp(g, []);
  g.app.project = { renderQueue: { get numItems() { return items.length; }, item: i => items[i - 1], items: { add: () => { const it = mkItem(); items.push(it); return it; } } },
    activeItem: C, numItems: 1, item: () => C };
  const r = JSON.parse(g.commandRegistry.addToRenderQueue({ outputPath: '/tmp/out.mp4' }));
  assert.strictEqual(r.autoOutputModuleTemplate, 'H.264 - Match Render Settings - 15 Mbps', JSON.stringify(r));
  assert.strictEqual(r.outputFile, '/tmp/out.mp4');
  const r2 = JSON.parse(g.commandRegistry.addToRenderQueue({ outputPath: '/tmp/out.mp4', outputModuleTemplate: 'High Quality' }));
  assert(r2.warnings.some(w => /not \.mp4/.test(w)), 'extension swap not warned: ' + JSON.stringify(r2));
  items.length = 0;
  const l = JSON.parse(g.commandRegistry.listRenderQueue({}));
  assert.deepStrictEqual(l.availableOutputModuleTemplates, TEMPLATES);
  assert.strictEqual(items.length, 0, 'temporary queue item left behind');
  console.log('render queue passed');
}
