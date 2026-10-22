// Squash on every contact (the Position keyframes), stretch with speed in flight. Area stays constant.
// Put the anchor point on the contact edge (bottom centre) so the squash sits on the surface.
var squash = 0.25;     // 0.25 = 1.25 x 0.8 on impact
var stretch = 0.15;    // max stretch in flight
var topSpeed = 2500;   // px/s at which stretch is full
var pos = transform.position, e = 0, since = 1e9;
function slideAt(t) {   // a key that ends a "slide" segment is not an impact
  var m = thisLayer.marker;
  for (var j = 1; j <= m.numKeys; j++) { if (Math.abs(m.key(j).time - t) < thisComp.frameDuration / 2 && m.key(j).comment == "slide") return true; }
  return false;
}
for (var i = pos.numKeys; i >= 1; i--) {
  if (pos.key(i).time <= time) {
    since = time - pos.key(i).time;
    var impact = (i === 1) || !slideAt(pos.key(i - 1).time);
    if (impact) e = squash * Math.exp(-since * 30) * Math.cos(since * 35);   // ~60 ms squash, springs back
    break;
  }
}
var v = pos.velocity, speed = Math.sqrt(v[0] * v[0] + v[1] * v[1]);
var fadeIn = 1 - Math.exp(-since * 25);   // no stretch during the squash itself
e -= fadeIn * stretch * Math.min(speed / topSpeed, 1) * Math.abs(v[1]) / Math.max(speed, 1);
var sx = 1 + e, sy = 1 / (1 + e);
[value[0] * sx, value[1] * sy];
