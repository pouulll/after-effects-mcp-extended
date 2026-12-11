import { makeEnv, layer, comp, lin, expoOut, springTo } from './aemock.mjs';
import assert from 'assert';
function run(build) { const g = makeEnv(); build(g); return JSON.parse(g.commandRegistry.lintMotion({})); }
// FLAT: static bg, 4 layers start together, linear 15f moves, short hold on title
const flat = run(g => comp(g, [
  layer(g, 'TextLayer', 'Title', { pos: t => [lin(t, 0.5, 1.0, 0, 960), lin(t, 3.5, 3.6, 540, 540) + (t > 1.25 ? lin(t, 1.25, 1.75, 0, 400) : 0)], text: 'Happy new year to all of you' }),
  layer(g, 'TextLayer', 'Sub', { pos: t => [lin(t, 0.5, 1.0, 0, 960), 700] }),
  layer(g, 'ShapeLayer', 'Bar', { pos: t => [lin(t, 0.5, 1.0, 0, 960), 800] }),
  layer(g, 'ShapeLayer', 'Dot', { pos: t => [lin(t, 0.5, 1.0, 0, 960), 900] }),
  layer(g, 'ShapeLayer', 'Logo', { pos: t => [lin(t, 2.0, 2.5, 0, 960), 300] }),
  layer(g, 'AVLayer', 'BG', { full: true }),
]));
const types = flat.issues.map(i => i.type);
console.log('FLAT', flat.warnings, 'warns:', [...new Set(types)].join(','), 'moves', flat.moveCount, 'distinct', flat.distinctMoveFrames);
for (const t of ['constantSpeed', 'simultaneousStart', 'uniformTiming', 'staticBackground', 'shortTextHold', 'noOvershoot']) assert(types.includes(t), 'missing ' + t);
// GOOD: drifting bg, staggered expo/spring moves, varied durations, long holds
const good = run(g => comp(g, [
  layer(g, 'TextLayer', 'Title', { pos: t => [expoOut(t, 0.5, 1.4, 0, 960), 540], text: 'Happy new year' }),
  layer(g, 'TextLayer', 'Sub', { pos: t => [expoOut(t, 0.6, 1.1, 0, 960), 700] }),
  layer(g, 'ShapeLayer', 'Bar', { scale: t => { const s = springTo(t, 0.7, 0, 100); return [s, s]; } }),
  layer(g, 'ShapeLayer', 'Dot', { pos: t => [springTo(t, 0.8, 0, 960, 18, 0.5), 900] }),
  layer(g, 'ShapeLayer', 'Logo', { pos: t => [expoOut(t, 2.0, 2.3, 0, 960), 300] }),
  layer(g, 'AVLayer', 'BG', { full: true, pos: t => [960 + 20 * Math.sin(t * 1.3), 540 + 12 * Math.sin(t * 0.9)] }),
]));
console.log('GOOD', good.warnings, JSON.stringify(good.issues.map(i => i.type + ':' + (i.layer || '') + ':' + i.detail)), 'distinct', good.distinctMoveFrames);
assert.strictEqual(good.warnings, 0, 'good comp should have no warnings');
console.log('lintMotion tests passed');
// slow drift counts as alive; bg that stops mid-way is flagged
const drift = run(g => comp(g, [ layer(g, 'AVLayer', 'BG', { full: true, pos: t => [960 + 6 * Math.sin(t * 2 * Math.PI * 0.2), 540] }) ]));
assert(!drift.issues.some(i => i.type.startsWith('static') || i.type === 'backgroundStops'), 'slow drift should be alive: ' + JSON.stringify(drift.issues));
const stops = run(g => comp(g, [ layer(g, 'AVLayer', 'BG', { full: true, pos: t => [t < 2 ? 960 + 40 * Math.sin(t * 3) : 960 + 40 * Math.sin(6), 540] }) ]));
assert(stops.issues.some(i => i.type === 'backgroundStops'), 'bg stop not detected');
console.log('background tests passed', stops.issues.find(i => i.type === 'backgroundStops').detail);
const fast = run(g => comp(g, [ layer(g, 'ShapeLayer', 'Zip', { pos: t => [expoOut(t, 0.5, 1.0, 0, 1900), 540] }) ]));
assert(fast.issues.some(i => i.type === 'missingMotionBlur'), 'motion blur not flagged');
console.log('motion blur test passed');
