/* The motion illustration interpolates 96 poses of a retargeted character. Frame times and scores refer to the original clip. */
(function () {
  'use strict';

  var art = document.querySelector('.hero-art');
  if (!art) return;
  var canvas = art.querySelector('.hero-canvas');
  var under = art.querySelector('.hero-under');
  var over = art.querySelector('.hero-over');
  var tagBox = art.querySelector('.hero-tags');
  if (!canvas || !under || !over || !tagBox) return;

  var SVGNS = 'http://www.w3.org/2000/svg';
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');

  var YAW = 0.30;                         // three-quarter view
  var LAST = 19;
  var DUR = 3800;  // Keep the authored beat of each heel strike.
  var GHOST_N = 8000;                     // points are shuffled, so the first N are an even subsample
  var INK = [33 / 255, 33 / 255, 48 / 255];
  var HAND = [0.751, -0.387, 0.127];      // right hand at the last pose
  var REACH_FROM = 13;                    // the hand leaves the hip here

  // The clip's three measured moments; values are re-read from media/observations.js when present.
  var MOM = [
    { f: 5, t: 12.4, p: 0.03, c: 0.05, dx: -0.44, rgb: [176 / 255, 171 / 255, 197 / 255], a: 0.92 },
    { f: 12, t: 13.8, p: 0.20, c: 0.15, dx: -0.60, rgb: [108 / 255, 103 / 255, 136 / 255], a: 0.96 },
    { f: 19, t: 15.2, p: 0.53, c: 0.94, dx: 0, rgb: INK, a: 1 }
  ];

  // Composition in projected units at YAW, measured from the data (refined on load).
  var G = {
    feet: [1.285, 1.109, 1.010],                                   // lowest point of each pose
    footX: [[-0.556, -0.308], [-0.180, 0.035], [0.086, 0.355]],     // its feet, before the shift
    hand: [0.746, -0.391],                                          // the hand at the last pose
    door: { x0: 0.70, x1: 1.10, top: -0.95 },
    x0: -1.59, x1: 1.12, y0: -0.98, y1: 1.03
  };

  var R = null, N = 0, TR = null, HIDX = null;
  var gl = null, ctx2d = null, prog = null, buf = null, loc = {};
  var W = 1, H = 1, dpr = 1, compact = false;
  var geo = { s: 200, ox: 0, oy: 0 };
  var st = { f: 0, yaw: YAW, yawT: YAW, ink: 0, ghost: [0, 0], seen: 0, ringK: 0, dotK: 0 };
  var visible = true, playing = false, done = false, raf = 0, lastT = 0, t0 = 0;

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function easeOut(t) { t = clamp(t, 0, 1); var u = 1 - t; return 1 - u * u * u; }
  function easeBack(t) {
    t = clamp(t, 0, 1);
    var c1 = 1.6, c3 = c1 + 1, u = t - 1;
    return 1 + c3 * u * u * u + c1 * u * u;
  }
  function warp(u) { return u; }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  /* ------------------------------------------------------------ overlay */

  function svgEl(tag, cls, parent) {
    var n = document.createElementNS(SVGNS, tag);
    if (cls) n.setAttribute('class', cls);
    parent.appendChild(n);
    return n;
  }
  var ground = svgEl('path', 'h-ground', under);
  var floor = svgEl('path', 'h-floor', under);
  var door = svgEl('rect', 'h-door', under);
  var trail = svgEl('polyline', 'h-trail', over);
  var ring = svgEl('circle', 'h-ring', over);
  var halo = svgEl('circle', 'h-halo', over);
  var dot = svgEl('circle', 'h-dot', over);
  door.setAttribute('rx', '3');

  function tag(cls) {
    var s = document.createElement('span');
    s.className = 'hl ' + cls;
    tagBox.appendChild(s);
    return s;
  }
  var tags = [tag('hl-m'), tag('hl-m'), tag('hl-m hl-last')];
  var doorTag = tag('hl-door is-on');
  var contactTag = tag('hl-contact');
  doorTag.textContent = 'Door';

  function fillTags() {
    for (var i = 0; i < MOM.length; i++) {
      tags[i].innerHTML = '<span class="hl-t">' + MOM[i].t.toFixed(1) + ' s</span>' +
        '<span class="hl-p"><span class="hl-k"><i>P</i>(door)</span><b>' + MOM[i].p.toFixed(2) + '</b></span>';
    }
    contactTag.innerHTML = 'contact <b>' + MOM[2].c.toFixed(2) + '</b>';
  }

  function readObs() {
    var O = window.OBS;
    if (!O || !O.moments) return;
    for (var i = 0; i < MOM.length; i++) {
      for (var j = 0; j < O.moments.length; j++) {
        var m = O.moments[j];
        if (Math.abs(m.t - MOM[i].t) > 0.05) continue;
        var k = m.names ? m.names.indexOf('door') : -1;
        if (k >= 0 && m.prior && isFinite(m.prior[k])) MOM[i].p = Math.round(m.prior[k] * 100) / 100;
        if (isFinite(m.contact)) MOM[i].c = Math.round(m.contact * 100) / 100;
      }
    }
    fillTags();
  }

  function X(u) { return geo.ox + u * geo.s; }
  function Y(v) { return geo.oy + v * geo.s; }
  function place(node, x, y) { node.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; }

  // Floor under each pose (the climb), the sketched door, and the moment labels.
  function drawStatic() {
    var fA = G.feet[0] + 0.012, fB = G.feet[1] + 0.012, fM = G.feet[2] + 0.012;
    var xAB = (G.footX[0][1] + MOM[0].dx + G.footX[1][0] + MOM[1].dx) / 2;
    var xBM = (G.footX[1][1] + MOM[1].dx + G.footX[2][0]) / 2;
    var pts = [[G.x0 + 0.02, fA], [xAB, fA], [xAB, fB], [xBM, fB], [xBM, fM], [G.x1, fM]];
    var d = '';
    for (var i = 0; i < pts.length; i++) d += (i ? 'L' : 'M') + X(pts[i][0]).toFixed(1) + ' ' + Y(pts[i][1]).toFixed(1);
    floor.setAttribute('d', d);
    ground.setAttribute('d', d + 'L' + X(G.x1).toFixed(1) + ' ' + H.toFixed(1) + 'L' + X(G.x0 + 0.02).toFixed(1) + ' ' + H.toFixed(1) + 'Z');
    door.setAttribute('x', X(G.door.x0).toFixed(1));
    door.setAttribute('y', Y(G.door.top).toFixed(1));
    door.setAttribute('width', ((G.door.x1 - G.door.x0) * geo.s).toFixed(1));
    door.setAttribute('height', (Y(fM) - Y(G.door.top)).toFixed(1));
    var feet = [fA, fB, fM];
    for (var k = 0; k < 3; k++) place(tags[k], X(G.footX[k][0] + MOM[k].dx), Y(feet[k]) + 10);
    place(doorTag, X(G.door.x0) + 10, Y(G.door.top) + 11);
  }

  // The illustrated hand position at (fractional) frame f, at the current yaw.
  function handAt(f) {
    if (!TR) return G.hand;
    var coord = clamp(f, 0, LAST) * (R.dense ? R.substeps : 1);
    var a = Math.floor(coord), b = Math.min(TR.length - 1, a + 1), t = coord - a;
    var c = Math.cos(st.yaw), s = Math.sin(st.yaw);
    var x = TR[a][0] + (TR[b][0] - TR[a][0]) * t;
    var y = TR[a][1] + (TR[b][1] - TR[a][1]) * t;
    var z = TR[a][2] + (TR[b][2] - TR[a][2]) * t;
    return [c * x + s * z, y];
  }

  function drawMarks() {
    var p = st.seen ? MOM[st.seen - 1].p : 0;
    door.style.fillOpacity = (0.8 * p).toFixed(3);
    for (var i = 0; i < 3; i++) tags[i].classList.toggle('is-on', st.seen > i);

    // the reach: the hand's path from the hip to the door
    if (TR && st.f > REACH_FROM) {
      var pts = [];
      for (var f = REACH_FROM; f < st.f; f += 0.5) {
        var q = handAt(f);
        pts.push(X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1));
      }
      var e = handAt(st.f);
      pts.push(X(e[0]).toFixed(1) + ',' + Y(e[1]).toFixed(1));
      trail.setAttribute('points', pts.join(' '));
      trail.style.opacity = '1';
    } else {
      trail.style.opacity = '0';
    }

    var h = handAt(LAST), hx = X(h[0]), hy = Y(h[1]);
    var rk = st.ringK, dk = st.dotK;
    ring.setAttribute('cx', hx.toFixed(1));
    ring.setAttribute('cy', hy.toFixed(1));
    ring.setAttribute('r', (10 + 30 * (1 - easeOut(rk))).toFixed(2));
    ring.style.opacity = (rk > 0 ? (dk > 0 ? 1 - dk : Math.min(1, rk / 0.2)) : 0).toFixed(3);
    var sc = dk > 0 ? 0.3 + 0.7 * easeBack(dk) : 0;
    var r0 = clamp(geo.s * 0.024, 5, 8);
    halo.setAttribute('cx', hx.toFixed(1));
    halo.setAttribute('cy', hy.toFixed(1));
    halo.setAttribute('r', ((r0 + 3) * sc).toFixed(2));
    dot.setAttribute('cx', hx.toFixed(1));
    dot.setAttribute('cy', hy.toFixed(1));
    dot.setAttribute('r', (r0 * sc).toFixed(2));

    var on = dk >= 1;
    contactTag.classList.toggle('is-on', on);
    if (on) {
      var w = contactTag.offsetWidth || 100, th = contactTag.offsetHeight || 24;
      var lx = hx + r0 + 10, ly = hy + r0 + 6;
      if (lx + w > W - 2) {                        // no room on the right: sit above the hand, on the door
        lx = clamp(hx - w / 2, 2, W - 2 - w);
        ly = hy - r0 - 10 - th;
        if (geo.s < 171) {
          lx = Math.max(2, Math.min(W - w - 1, X(G.door.x0 + 0.20) - w / 2));
          ly = hy + geo.s * 0.43;
        }
      }
      place(contactTag, lx, ly);
    }
  }

  /* ------------------------------------------------------------- layout */

  function sizeSvg(svg) {
    svg.setAttribute('viewBox', '0 0 ' + W.toFixed(1) + ' ' + H.toFixed(1));
  }

  function layout() {
    W = Math.max(1, art.clientWidth);
    H = Math.max(1, art.clientHeight);
    var labelH = 50, top = 6, side = 4;
    var s = Math.min((W - 2 * side) / (G.x1 - G.x0), (H - top - labelH) / (G.y1 - G.y0));
    var free = Math.max(0, H - top - labelH - s * (G.y1 - G.y0));
    geo.s = Math.max(20, s);
    geo.ox = side + ((W - 2 * side) - geo.s * (G.x1 - G.x0)) / 2 - geo.s * G.x0;
    geo.oy = top + free * 0.55 - geo.s * G.y0;
    compact = geo.s < 190;
    art.classList.toggle('is-compact', compact);
    art.classList.toggle('is-tiny', geo.s < 146);    // too narrow even for the first P(door) key
    dpr = clamp(window.devicePixelRatio || 1, 1.5, 2);
    var cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    sizeSvg(under);
    sizeSvg(over);
    drawStatic();
  }

  /* --------------------------------------------------------------- data */

  function frameBox(f) {
    var d = R.data, j = f * N * 4, c = Math.cos(YAW), s = Math.sin(YAW);
    var ys = new Float32Array(N), xs = new Float32Array(N);
    var x0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < N; i++, j += 4) {
      var x = (c * d[j] + s * d[j + 2]) / 10000, y = d[j + 1] / 10000;
      xs[i] = x; ys[i] = y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    // feet: the lowest 3% of points
    var sorted = Array.prototype.slice.call(ys).sort(function (a, b) { return a - b; });
    var cut = sorted[Math.floor(N * 0.97)], fx0 = 1e9, fx1 = -1e9;
    for (var k = 0; k < N; k++) {
      if (ys[k] > cut) {
        if (xs[k] < fx0) fx0 = xs[k];
        if (xs[k] > fx1) fx1 = xs[k];
      }
    }
    return { x0: x0, x1: x1, y1: y1, fx0: fx0, fx1: fx1 };
  }

  function measure() {
    var d = R.dense || R.data, i;
    var resolution = R.dense ? R.substeps : 1;
    for (var m = 0; m < MOM.length; m++) {
      var b = frameBox(MOM[m].f);
      if (isFinite(b.y1)) G.feet[m] = b.y1;
      if (isFinite(b.fx0) && isFinite(b.fx1)) G.footX[m] = [b.fx0, b.fx1];
    }
    // the hand: points within 6 cm of it at the last pose, followed through every frame
    HIDX = [];
    var j = LAST * resolution * N * 4;
    for (i = 0; i < N; i++, j += 4) {
      var dx = d[j] / 10000 - HAND[0], dy = d[j + 1] / 10000 - HAND[1], dz = d[j + 2] / 10000 - HAND[2];
      if (dx * dx + dy * dy + dz * dz < 0.0036) HIDX.push(i);
    }
    if (HIDX.length < 8) { HIDX = null; return; }
    TR = [];
    for (var f = 0; f <= LAST * resolution; f++) {
      var sx = 0, sy = 0, sz = 0;
      for (var k = 0; k < HIDX.length; k++) {
        var o = (f * N + HIDX[k]) * 4;
        sx += d[o]; sy += d[o + 1]; sz += d[o + 2];
      }
      TR.push([sx / HIDX.length / 10000, sy / HIDX.length / 10000, sz / HIDX.length / 10000]);
    }
    var c = Math.cos(YAW), s = Math.sin(YAW), last = TR[LAST * resolution];
    G.hand = [c * last[0] + s * last[2], last[1]];
  }

  /* -------------------------------------------------------------- WebGL */

  var VS = [
    'attribute vec4 aA;',
    'attribute vec4 aB;',
    'uniform float uT;',
    'uniform vec2 uRot;',
    'uniform vec4 uMap;',
    'uniform float uShift;',
    'uniform float uSize;',
    'uniform float uAlpha;',
    'varying float vA;',
    'void main() {',
    '  vec4 p = mix(aA, aB, uT);',
    '  vec3 q = p.xyz * 0.0001;',
    '  float shade = 1.0 - clamp(p.w * 0.001, 0.0, 1.0);',
    '  float x = uRot.x * q.x + uRot.y * q.z + uShift;',
    '  float z = -uRot.y * q.x + uRot.x * q.z;',
    '  float d = clamp((z + 0.45) / 0.9, 0.0, 1.0);',
    '  gl_Position = vec4(uMap.x + x * uMap.z, uMap.y + q.y * uMap.w, 0.0, 1.0);',
    '  vA = uAlpha * (0.5 + 0.5 * pow(shade + 0.0001, 0.85)) * (1.0 - 0.3 * d);',
    '  gl_PointSize = uSize * (0.86 + 0.34 * shade) * (1.0 - 0.12 * d);',
    '}'
  ].join('\n');

  var FS = [
    'precision mediump float;',
    'uniform vec3 uColor;',
    'varying float vA;',
    'void main() {',
    '  float r = length(gl_PointCoord - vec2(0.5));',
    '  float a = vA * (1.0 - smoothstep(0.32, 0.5, r));',
    '  gl_FragColor = vec4(uColor * a, a);',
    '}'
  ].join('\n');

  function shader(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  function initGL() {
    try {
      gl = canvas.getContext('webgl', {
        alpha: true, premultipliedAlpha: true, antialias: false, depth: false,
        stencil: false, preserveDrawingBuffer: false, powerPreference: 'low-power'
      }) || canvas.getContext('experimental-webgl');
    } catch (e) { gl = null; }
    if (!gl) { ctx2d = canvas.getContext('2d'); return; }
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      var names = ['uT', 'uRot', 'uMap', 'uShift', 'uSize', 'uAlpha', 'uColor'];
      for (var i = 0; i < names.length; i++) loc[names[i]] = gl.getUniformLocation(prog, names[i]);
      loc.aA = gl.getAttribLocation(prog, 'aA');
      loc.aB = gl.getAttribLocation(prog, 'aB');
      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, R.dense || R.data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc.aA);
      gl.enableVertexAttribArray(loc.aB);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.DEPTH_TEST);
    } catch (err) {
      gl = null;
      ctx2d = canvas.getContext('2d');
    }
  }

  function drawFigure(fa, fb, t, shift, color, alpha, size, count) {
    // Map the twenty annotation landmarks to the full-rate performance.
    if (R.dense) {
      var frame = (fa + (fb - fa) * t) * R.substeps;
      fa = Math.floor(frame);
      fb = Math.min(fa + 1, R.frames - 1);
      t = frame - fa;
    }
    var stride = N * 8;
    gl.vertexAttribPointer(loc.aA, 4, gl.SHORT, false, 8, fa * stride);
    gl.vertexAttribPointer(loc.aB, 4, gl.SHORT, false, 8, fb * stride);
    gl.uniform1f(loc.uT, t);
    gl.uniform1f(loc.uShift, shift);
    gl.uniform3f(loc.uColor, color[0], color[1], color[2]);
    gl.uniform1f(loc.uAlpha, alpha);
    gl.uniform1f(loc.uSize, size);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  function dotSize() { return clamp(geo.s * 0.0098, 1.15, 3.6); }

  function render() {
    drawMarks();
    if (!R || (!gl && !ctx2d)) return;
    var c = Math.cos(st.yaw), s = Math.sin(st.yaw);
    if (gl) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.uniform2f(loc.uRot, c, s);
      gl.uniform4f(loc.uMap, geo.ox / W * 2 - 1, 1 - geo.oy / H * 2, 2 * geo.s / W, -2 * geo.s / H);
      var base = dotSize() * dpr;
      for (var g = 0; g < 2; g++) {
        var k = st.ghost[g];
        if (k <= 0.001) continue;
        var m = MOM[g];
        drawFigure(m.f, m.f, 0, m.dx, m.rgb, m.a * Math.min(1, k * 1.6), base * 0.94, Math.min(N, GHOST_N));
      }
      var fa = Math.floor(st.f), fb = Math.min(LAST, fa + 1);
      drawFigure(fa, fb, st.f - fa, 0, mix3(MOM[1].rgb, INK, st.ink), 0.62 + 0.38 * st.ink, base, N);
    } else {
      draw2d(c, s);
    }
  }

  // Without WebGL: the final composition, drawn once.
  function draw2d(c, s) {
    var ctx = ctx2d, d = R.data;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    function fig(f, shift, rgb, alpha, size, count) {
      ctx.fillStyle = 'rgb(' + Math.round(rgb[0] * 255) + ',' + Math.round(rgb[1] * 255) + ',' + Math.round(rgb[2] * 255) + ')';
      var j = f * N * 4;
      for (var i = 0; i < count; i++, j += 4) {
        var x = (c * d[j] + s * d[j + 2]) / 10000 + shift;
        var y = d[j + 1] / 10000;
        var sh = 1 - clamp(d[j + 3] / 1000, 0, 1);
        var z = (-s * d[j] + c * d[j + 2]) / 10000;
        var dd = clamp((z + 0.45) / 0.9, 0, 1);
        ctx.globalAlpha = alpha * (0.5 + 0.5 * sh) * (1 - 0.3 * dd);
        var sz = size * (0.86 + 0.34 * sh) * dpr;
        ctx.fillRect((geo.ox + x * geo.s) * dpr - sz / 2, (geo.oy + y * geo.s) * dpr - sz / 2, sz, sz);
      }
    }
    var base = dotSize() * 0.9;
    fig(MOM[0].f, MOM[0].dx, MOM[0].rgb, MOM[0].a, base * 0.94, Math.min(N, GHOST_N));
    fig(MOM[1].f, MOM[1].dx, MOM[1].rgb, MOM[1].a, base * 0.94, Math.min(N, GHOST_N));
    fig(LAST, 0, INK, 1, base, N);
    ctx.globalAlpha = 1;
  }

  /* ----------------------------------------------------------- timeline */

  function applyF(f) {
    st.f = clamp(f, 0, LAST);
    st.ink = smooth((st.f - 1.5) / 12);
    st.ghost[0] = clamp((st.f - MOM[0].f - 0.3) / 3.2, 0, 1);
    st.ghost[1] = clamp((st.f - MOM[1].f - 0.3) / 3.2, 0, 1);
    st.seen = st.f >= LAST - 0.05 ? 3 : (st.f >= MOM[1].f ? 2 : (st.f >= MOM[0].f ? 1 : 0));
    st.ringK = clamp((st.f - 12.8) / 2.9, 0, 1);    // the target tightens during the reach...
    st.dotK = clamp((st.f - 15.5) / 1.0, 0, 1);     // ...and lands as the hand arrives
  }

  function kick() { if (!raf) raf = window.requestAnimationFrame(loop); }

  function loop(now) {
    raf = 0;
    var dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 1 / 60;
    lastT = now;
    var busy = false;
    if (playing) {
      var u = clamp((now - t0) / DUR, 0, 1);
      applyF(LAST * warp(u));
      if (u >= 1) {
        playing = false;
        done = true;
        art.classList.add('is-done');
      } else {
        busy = true;
      }
    }
    var dy = st.yawT - st.yaw;
    if (Math.abs(dy) > 1e-4) {
      st.yaw += dy * (1 - Math.exp(-dt / 0.32));
      busy = true;
    } else {
      st.yaw = st.yawT;
    }
    if (visible) render();
    if (busy) raf = window.requestAnimationFrame(loop);
    else lastT = 0;
  }

  function play() {
    applyF(0);
    t0 = performance.now() + 120;
    playing = true;
    done = false;
    art.classList.remove('is-done');
    kick();
  }

  function settle() {
    applyF(LAST);
    playing = false;
    done = true;
    art.classList.add('is-done');
    render();
  }

  function inView() {
    var r = art.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight);
  }

  /* -------------------------------------------------------------- start */

  function start() {
    R = window.REACH;
    if (!R || !R.data || !R.n) { fail(); return; }
    N = R.n;
    readObs();
    try { measure(); } catch (e) { TR = null; }
    initGL();
    layout();
    art.classList.remove('is-wait');
    art.classList.add('is-drawn');
    if (replayButton && !gl) replayButton.hidden = true;
    if (mqReduce.matches || !gl || !inView()) settle();
    else play();
  }

  function fail() {
    R = null;
    art.classList.remove('is-wait');
    art.classList.add('no-figure');
    readObs();
    settle();
  }

  function load() {
    if (window.REACH && window.REACH.data) { start(); return; }
    var s = document.createElement('script');
    s.src = 'media/motion.js';
    s.onload = start;
    s.onerror = fail;
    document.head.appendChild(s);
  }

  /* ------------------------------------------------------------- events */

  function onResize() {
    layout();
    render();
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(function () { onResize(); }).observe(art);
  } else {
    window.addEventListener('resize', onResize);
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) {
      visible = es[es.length - 1].isIntersecting;
      if (visible) { render(); kick(); }
    }).observe(art);
  }

  window.addEventListener('pointermove', function (e) {
    if (!done || !visible || !mqFine.matches || mqReduce.matches || e.pointerType === 'touch') return;
    var nx = clamp(e.clientX / Math.max(1, window.innerWidth) * 2 - 1, -1, 1);
    st.yawT = YAW + 0.05 * nx;
    kick();
  }, { passive: true });

  document.documentElement.addEventListener('pointerleave', function () {
    st.yawT = YAW;
    kick();
  });

  // Click the figure to watch it again.
  art.addEventListener('click', function () {
    if (!R || !gl || playing || mqReduce.matches) return;
    st.yawT = YAW;
    play();
  });

  var replayButton = document.querySelector('.motion-repeat');
  if (replayButton) replayButton.addEventListener('click', function () {
    if (!R || !gl || mqReduce.matches) return;
    st.yawT = YAW;
    play();
  });
  if (mqReduce.addEventListener) {
    mqReduce.addEventListener('change', function () { if (mqReduce.matches) settle(); });
  }

  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); }, false);
  canvas.addEventListener('webglcontextrestored', function () { if (R) { initGL(); render(); } }, false);

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { render(); });
  }

  art.classList.add('is-wait');
  fillTags();
  layout();
  render();
  load();
})();
