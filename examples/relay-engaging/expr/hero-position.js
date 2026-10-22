// Ballistic hops between position keyframes (each key = a contact point on a beat).
// x moves linearly; y falls under constant gravity g and lands on the next key exactly at its time.
// Layer marker comments at a key's time change the segment that starts there:
//   "slide"         the segment slides (eased) instead of hopping
//   "slowmo <T>"    the hop is a real <T>-second flight played over the whole segment,
//                   slowest at its apex (a launch that hangs in the air)
var g = 4000;   // px/s², +down. Keep one value for the whole video.
function markerAt(t) {
  var m = thisLayer.marker;
  for (var j = 1; j <= m.numKeys; j++) { if (Math.abs(m.key(j).time - t) < thisComp.frameDuration / 2) return m.key(j).comment; }
  return "";
}
if (numKeys < 2 || time <= key(1).time || time >= key(numKeys).time) { value; } else {
  var i = 1;
  while (i < numKeys && key(i + 1).time <= time) i++;
  var a = key(i), b = key(i + 1), T = b.time - a.time, u = (time - a.time) / T;
  var cm = markerAt(a.time);
  if (cm == "slide") {
    ease(time, a.time, b.time, a.value, b.value);
  } else {
    var Tr = T, s = u;
    var dy = b.value[1] - a.value[1];
    if (cm.indexOf("slowmo") === 0) {
      Tr = parseFloat(cm.split(" ")[1]) || T;
      // speed dips to 15 % around the apex; invert the cumulative time to find physics progress s
      var vy0 = (dy - 0.5 * g * Tr * Tr) / Tr;
      var sa = Math.min(1, Math.max(0, -vy0 / g / Tr));
      var N = 80, acc = [0], total = 0;
      for (var k = 1; k <= N; k++) {
        var sk = (k - 0.5) / N, d = (sk - sa) / 0.22;
        total += 1 / (1 - 0.85 * Math.exp(-d * d));
        acc.push(total);
      }
      var want = u * total, j2 = 1;
      while (j2 < N && acc[j2] < want) j2++;
      s = (j2 - 1 + (want - acc[j2 - 1]) / (acc[j2] - acc[j2 - 1])) / N;
    }
    var tp = s * Tr;
    var x = a.value[0] + (b.value[0] - a.value[0]) * s;
    var vy = (dy - 0.5 * g * Tr * Tr) / Tr;
    var y = a.value[1] + vy * tp + 0.5 * g * tp * tp;
    value.length > 2 ? [x, y, value[2]] : [x, y];
  }
}
