import assert from 'assert';
import { makeEnv, layer, comp } from './aemock.mjs';
const g = makeEnv();
comp(g, [layer(g, 'AVLayer', 'BG', { full: true })]);
let created = 0;
g.commandRegistry.createNullObject = () => { created++; };
g.app.project = { numItems: 1, item: () => g.__comp };
g.app.fonts = { getFontsByPostScriptName: n => n === 'LexendDeca-Bold' ? [{}] : [] };
g.app.effects = [{ matchName: 'ADBE Glow', displayName: 'Glow' }, { matchName: 'ADBE Gaussian Blur 2', displayName: 'Gaussian Blur' }];
const spec = { comp: { name: 'Main', width: 1920, height: 1080, duration: 5, frameRate: 25 }, dryRun: true, layers: [
  { type: 'text', name: 'Title', args: { text: 'Hi', fontFamily: 'LexendDeca-Bold' }, effects: [{ matchName: 'ADBE Glow' }],
    keyframes: [{ path: 'Position', keys: [{ time: 0, value: [0, 0] }, { time: 7, value: [1, 1] }] }],
    expressions: [{ path: 'Opacity', expression: 'thisComp.layer("Ctrl").effect("x")(1)' }] },
  { type: 'text', name: 'Sub', args: { text: 'x', fontFamily: 'Comic' } },
  { type: 'shape', name: 'Sub', effects: [{ matchName: 'ADBE Nope' }], parent: 'Ghost' },
  { type: 'sparkle' }
] };
const r = JSON.parse(g.commandRegistry.buildComposition(spec));
assert.equal(r.dryRun, true); assert.equal(r.valid, false);
const e = r.errors.join('\n'), w = r.warnings.join('\n');
for (const want of [/layer 'Ctrl'/, /font 'Comic'/, /duplicate layer name/, /'ADBE Nope' is not installed/, /parent 'Ghost'/, /unknown type 'sparkle'/]) assert(want.test(e), 'missing error ' + want + '\n' + e);
assert(/outside the comp/.test(w) && /already exists/.test(w) && /no name/.test(w), w);
assert.equal(created, 0, 'dry run must not create anything');
assert.equal(g.undoLog.length, 0, 'dry run must not open an undo group');
const ok = JSON.parse(g.commandRegistry.buildComposition({ comp: { name: 'Other', duration: 3 }, dryRun: true, layers: [{ type: 'null', name: 'Ctrl' }] }));
assert.equal(ok.valid, true, JSON.stringify(ok));
console.log('dry run tests passed');
