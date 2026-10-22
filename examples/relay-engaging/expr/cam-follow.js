// Camera follow with station anchors: blend the hero (+ lead) toward a fixed station anchor,
// then smooth the blend with a critically damped spring. Needs on this layer:
//   Point Control "Anchor" (hold keys: one framing point per station)
//   Slider "Anchor weight" (0.7 interacting, 0.15 in flight, 0.85 on the payoff hold, 1 = locked to the anchor)
var target = thisComp.layer("Hero").transform.position;
var anchor = effect("Anchor")("Point"), weight = effect("Anchor weight")("Slider");
var w = 6, lead = 0.15, win = 1.5, dt = thisComp.frameDuration;
var loop = true;    // true for a seamless loop: before 0 s, read the end of the loop instead of clamping
var sum = [0, 0], wsum = 0;
for (var tau = 0; tau <= win; tau += dt) {
  var t = time - tau;
  if (t < 0) t = loop ? t + thisComp.duration : 0;
  var k = tau * Math.exp(-w * tau);
  var p = target.valueAtTime(t), v = target.velocityAtTime(t), a = anchor.valueAtTime(t);
  var wg = Math.min(1, Math.max(0, weight.valueAtTime(t)));
  var hx = p[0] + v[0] * lead, hy = p[1] + v[1] * lead;
  sum = add(sum, mul([hx + (a[0] - hx) * wg, hy + (a[1] - hy) * wg], k));
  wsum += k;
}
var s = div(sum, wsum);
value.length > 2 ? [s[0], s[1], value[2]] : s;
