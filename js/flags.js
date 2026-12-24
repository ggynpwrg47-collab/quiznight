/* Zeichnet einfache Flaggen als SVG – Flaggen-Emojis zeigen manche Browser (z. B. Windows)
 * nur als Buchstaben an ("DE") und würden so die Lösung verraten.
 * Spezifikation als kurzer Text:
 *   h:farbe,farbe,…     waagerechte Streifen (farbe*2 = doppelt so breit)
 *   v:farbe,farbe,…     senkrechte Streifen
 *   c:grund,kreis[,dx]  Scheibe in der Mitte (dx verschiebt zur Stange hin, z. B. Bangladesch)
 *   x:grund,kreuz[,innen]  Skandinavisches Kreuz
 *   s:grund,kreuz       Schweizer Kreuz (quadratische Flagge)  */
var Flags = (function () {
  function parts(list) {
    var out = [];
    list.split(',').forEach(function (p) {
      var m = p.split('*');
      out.push({ c: m[0], w: +m[1] || 1 });
    });
    return out;
  }
  function rect(x, y, w, h, c) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + c + '"/>';
  }
  function svg(spec) {
    var t = String(spec || '').split(':');
    var kind = t[0], args = t[1] || '';
    var W = 30, H = 20, body = '';
    if (kind === 'h' || kind === 'v') {
      var ps = parts(args), total = 0, pos = 0;
      ps.forEach(function (p) { total += p.w; });
      ps.forEach(function (p) {
        var size = (kind === 'h' ? H : W) * p.w / total;
        body += kind === 'h' ? rect(0, pos, W, size + 0.05, p.c) : rect(pos, 0, size + 0.05, H, p.c);
        pos += size;
      });
    } else if (kind === 'c') {
      var c = args.split(',');
      body = rect(0, 0, W, H, c[0]) + '<circle cx="' + (15 - (+c[2] || 0)) + '" cy="10" r="6" fill="' + c[1] + '"/>';
    } else if (kind === 'x') {
      var x = args.split(',');
      body = rect(0, 0, W, H, x[0]) + rect(8, 0, 4, H, x[1]) + rect(0, 8, W, 4, x[1]);
      if (x[2]) body += rect(9, 0, 2, H, x[2]) + rect(0, 9, W, 2, x[2]);
    } else if (kind === 's') {
      var s = args.split(',');
      W = 20;
      body = rect(0, 0, 20, 20, s[0]) + rect(8, 4, 4, 12, s[1]) + rect(4, 8, 12, 4, s[1]);
    }
    return '<svg class="flag" width="' + W * 6 + '" height="' + H * 6 + '" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">' + body + '</svg>';
  }
  return { svg: svg };
})();
