// Spring between keyframes: each keyframe is a new target, reached with a damped spring.
var w = 14, z = 0.82;   // speed: 8 slow, 14 normal, 22 snappy. damping: 1 = no overshoot
function spring(t) {
  if (t <= 0) return 0;
  if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
  var wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}
if (numKeys < 2) { value; } else {
  var v = key(1).value;
  for (var i = 2; i <= numKeys; i++) {
    v = add(v, mul(sub(key(i).value, key(i - 1).value), spring(time - key(i).time)));
  }
  v;
}
