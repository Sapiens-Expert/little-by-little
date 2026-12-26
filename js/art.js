/* Little by Little: the meadow. Every repetition makes the path a little clearer; a miss lets some grass
   creep back but never erases it. Only numbers go into the markup, never anything the user typed. */
(function (root) {
  'use strict';

  var SEGMENTS = [
    [[196, 272], [112, 232], [322, 208], [246, 170]],
    [[246, 170], [192, 143], [246, 138], [264, 128]]
  ];

  function bezier(seg, t) {
    var u = 1 - t;
    var a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [
      a * seg[0][0] + b * seg[1][0] + c * seg[2][0] + d * seg[3][0],
      a * seg[0][1] + b * seg[1][1] + c * seg[2][1] + d * seg[3][1]
    ];
  }

  // t runs from 0 (at your feet) to 1 (at the tree)
  function point(t) {
    var split = 0.68;
    if (t <= split) return bezier(SEGMENTS[0], t / split);
    return bezier(SEGMENTS[1], (t - split) / (1 - split));
  }

  function normal(t) {
    var a = point(Math.max(0, t - 0.01)), b = point(Math.min(1, t + 0.01));
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len, dx / len, dy / len];
  }

  function widthAt(t) { return 56 * Math.pow(1 - t, 1.5) + 4; }

  function r1(n) { return Math.round(n * 10) / 10; }

  function ribbon(scale) {
    var left = [], right = [];
    for (var i = 0; i <= 48; i++) {
      var t = i / 48, p = point(t), n = normal(t), w = (widthAt(t) * scale) / 2;
      left.push(r1(p[0] + n[0] * w) + ' ' + r1(p[1] + n[1] * w));
      right.unshift(r1(p[0] - n[0] * w) + ' ' + r1(p[1] - n[1] * w));
    }
    return 'M' + left.concat(right).join(' L') + 'Z';
  }

  function rng(seed) {
    return function () {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  }

  function tuft(x, y, s, cls) {
    return '<path class="' + cls + '" d="M' + r1(x - 3 * s) + ' ' + r1(y) + ' q' + r1(1.4 * s) + ' ' + r1(-3 * s) + ' ' +
      r1(1 * s) + ' ' + r1(-7 * s) + ' q' + r1(1.6 * s) + ' ' + r1(3 * s) + ' ' + r1(2 * s) + ' ' + r1(5 * s) +
      ' q' + r1(0.6 * s) + ' ' + r1(-4 * s) + ' ' + r1(2.6 * s) + ' ' + r1(-6 * s) + ' q' + r1(-0.6 * s) + ' ' +
      r1(5 * s) + ' ' + r1(0.6 * s) + ' ' + r1(8 * s) + 'Z"/>';
  }

  function tree(x, y, s, blossom) {
    var out = '<g transform="translate(' + x + ' ' + y + ') scale(' + r1(s * 100) / 100 + ')">' +
      '<path class="a-trunk" d="M-3 4 L-2 -18 L2 -18 L3 4Z"/>' +
      '<circle class="a-leaf" cx="-9" cy="-22" r="11"/><circle class="a-leaf" cx="9" cy="-23" r="11"/>' +
      '<circle class="a-leaf-top" cx="0" cy="-32" r="13"/>';
    if (blossom) {
      [[-10, -26], [6, -36], [11, -19], [-1, -22], [-5, -38]].forEach(function (p) {
        out += '<circle class="a-blossom-' + blossom + '" cx="' + p[0] + '" cy="' + p[1] + '" r="2.4"/>';
      });
    }
    return out + '</g>';
  }

  /**
   * opts: { reps, wear (0..1), misses (recent unplanned misses), fresh (done today), graduated (count) }
   */
  function scene(opts) {
    var reps = opts.reps || 0;
    var wear = Math.max(0, Math.min(1, opts.wear || 0));
    var misses = Math.min(4, opts.misses || 0);
    var out = [];

    var label = reps === 0
      ? 'A meadow with a faint line where your path will be.'
      : 'A meadow with a path to a tree, made by ' + reps + (reps === 1 ? ' visit.' : ' visits.');

    out.push('<svg class="scene" viewBox="0 0 400 260" role="img" preserveAspectRatio="xMidYMid slice" aria-label="' + label + '">');
    out.push('<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" class="a-sky-top"/><stop offset="1" class="a-sky-bottom"/></linearGradient></defs>');
    out.push('<rect width="400" height="260" fill="url(#sky)"/>');
    out.push('<circle class="a-sun" cx="78" cy="52" r="19"/>');
    out.push('<path class="a-hill" d="M0 118 Q58 82 138 108 T284 100 Q340 86 400 104 V260 H0Z"/>');
    out.push('<path class="a-meadow" d="M0 136 Q92 114 204 126 T400 128 V260 H0Z"/>');
    out.push('<path class="a-meadow-front" d="M0 214 Q104 188 212 216 T400 206 V260 H0Z"/>');

    // the path itself
    out.push('<path class="a-trample" opacity="' + r1((0.16 + 0.6 * wear) * 100) / 100 + '" d="' + ribbon(1.22) + '"/>');
    if (reps > 0) {
      out.push('<path class="a-dirt" opacity="' + Math.min(1, 0.22 + wear).toFixed(2) + '" d="' + ribbon(0.3 + 0.7 * wear) + '"/>');
    } else {
      var guide = [];
      for (var g = 0; g <= 30; g++) { var gp = point(g / 30); guide.push(r1(gp[0]) + ' ' + r1(gp[1])); }
      out.push('<path class="a-guide" d="M' + guide.join(' L') + '"/>');
    }

    // stepping stones appear once the path is well used
    var stones = Math.max(0, Math.min(11, Math.floor((reps - 18) / 4)));
    for (var s = 0; s < stones; s++) {
      var st = 0.05 + s * 0.08, sp = point(st), sn = normal(st), side = s % 2 ? 1 : -1, sw = widthAt(st);
      out.push('<ellipse class="a-stone" cx="' + r1(sp[0] + sn[0] * sw * 0.44 * side) + '" cy="' +
        r1(sp[1] + sn[1] * sw * 0.44 * side) + '" rx="' + r1(1.4 + sw * 0.07) + '" ry="' + r1(1 + sw * 0.038) + '"/>');
    }

    // grass: on the path it wears away, beside it it stays
    var rand = rng(7);
    for (var i = 0; i < 70; i++) {
      var t = rand() * 0.96, offset = (rand() - 0.5) * 2.6, threshold = rand();
      var p = point(t), n = normal(t), w = widthAt(t);
      var onPath = Math.abs(offset) < 0.55;
      if (onPath && threshold < wear * 1.25) continue;
      var size = 0.35 + (1 - t) * 0.85;
      out.push(tuft(p[0] + n[0] * w * offset, p[1] + n[1] * w * offset, size, 'a-grass'));
    }
    for (var m = 0; m < misses * 3; m++) {
      var mt = 0.04 + rand() * 0.6, mp = point(mt), mn = normal(mt), mo = (rand() - 0.5) * 0.8;
      out.push(tuft(mp[0] + mn[0] * widthAt(mt) * mo, mp[1] + mn[1] * widthAt(mt) * mo, 0.4 + (1 - mt) * 0.6, 'a-grass'));
    }

    // footprints: each repetition walks one step further towards the tree
    var steps = Math.min(16, reps);
    for (var f = 0; f < steps; f++) {
      var ft = 0.14 + f * 0.047, fp = point(ft), fn = normal(ft), fw = widthAt(ft), fs = f % 2 ? 1 : -1;
      var x = fp[0] + fn[0] * fw * 0.17 * fs, y = fp[1] + fn[1] * fw * 0.17 * fs;
      var angle = r1((Math.atan2(fn[3], fn[2]) * 180) / Math.PI + 90);
      var cls = 'a-print' + (opts.fresh && f === steps - 1 ? ' a-print-fresh' : '');
      out.push('<g transform="translate(' + r1(x) + ' ' + r1(y) + ') rotate(' + angle + ')"><ellipse class="' + cls +
        '" rx="' + r1(Math.max(1.5, fw * 0.09)) + '" ry="' + r1(Math.max(2.4, fw * 0.15)) + '"/></g>');
    }

    out.push(tree(268, 128, 0.72 + 0.55 * wear, 0));
    var spots = [[46, 136, 0.62], [108, 124, 0.48], [346, 134, 0.66], [378, 148, 0.54], [164, 124, 0.42]];
    for (var k = 0; k < Math.min(spots.length, opts.graduated || 0); k++) {
      out.push(tree(spots[k][0], spots[k][1], spots[k][2], (k % 3) + 1));
    }

    out.push('</svg>');
    return out.join('');
  }

  var api = { scene: scene };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WP.art = api;
})(typeof window !== 'undefined' ? window : this);
