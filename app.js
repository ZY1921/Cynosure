/* Cynosure — page behaviour: reading bar, film, pipeline tour, walkthrough, real frames, zoom. */
(function () {
  'use strict';

  var doc = document;
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var SVGNS = 'http://www.w3.org/2000/svg';
  var XLINK = 'http://www.w3.org/1999/xlink';
  var PRIOR_RGB = [85 / 255, 67 / 255, 136 / 255];          // #554388, the motion prior
  var BRASS = '#b98a3e', INK = '#212130', WHITE = '#ffffff';
  var ATT = [[169, 190, 221], [78, 119, 176], [37, 44, 92]];  // attention: fog, steel #4E77B0, indigo #252C5C

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function easeOut(t) { t = clamp(t, 0, 1); var u = 1 - t; return 1 - u * u * u; }
  function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
  function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }
  function el(tag, attrs, parent) {
    var n = doc.createElementNS(SVGNS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
      }
    }
    if (parent) parent.appendChild(n);
    return n;
  }
  function onChange(mq, fn) {
    if (mq.addEventListener) mq.addEventListener('change', fn);
    else if (mq.addListener) mq.addListener(fn);
  }
  function reduced() { return mqReduce.matches; }
  function barH() {
    var b = doc.getElementById('bar');
    return b ? b.getBoundingClientRect().height : 0;
  }
  function goTo(target) {
    if (!target) return;
    var y = target.getBoundingClientRect().top + (window.pageYOffset || 0) - barH() + 1;
    try { window.scrollTo({ top: y, behavior: reduced() ? 'auto' : 'smooth' }); } catch (e) { window.scrollTo(0, y); }
  }

  /* ============================================================ reading bar
     Progress line, the section in view, and a compact menu on small screens. */
  (function () {
    var bar = doc.getElementById('bar');
    if (!bar) return;
    var prog = $('.bar-progress', bar);
    var links = $$('.toc a[href^="#"]', bar);
    var secs = links.map(function (a) { return doc.getElementById(a.getAttribute('href').slice(1)); });
    var btn = $('.menu-btn', bar);
    var ticking = false;

    function update() {
      ticking = false;
      var max = doc.documentElement.scrollHeight - window.innerHeight;
      var p = max > 0 ? clamp((window.pageYOffset || 0) / max, 0, 1) : 0;
      if (prog) prog.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      var mark = window.innerHeight * 0.38, on = -1;
      for (var i = 0; i < secs.length; i++) {
        if (secs[i] && secs[i].getBoundingClientRect().top <= mark) on = i;
      }
      if (p > 0.995) on = secs.length - 1;
      for (var j = 0; j < links.length; j++) {
        links[j].classList.toggle('is-on', j === on);
        if (j === on) links[j].setAttribute('aria-current', 'true');
        else links[j].removeAttribute('aria-current');
      }
    }
    function req() {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }
    window.addEventListener('scroll', req, { passive: true });
    window.addEventListener('resize', req);
    update();

    function close() {
      bar.classList.remove('is-open');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    if (btn) {
      btn.addEventListener('click', function () {
        var open = !bar.classList.contains('is-open');
        bar.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', String(open));
      });
      links.forEach(function (a) { a.addEventListener('click', close); });
      doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
      doc.addEventListener('click', function (e) { if (!bar.contains(e.target)) close(); });
    }
  })();

  /* =================================================================== zoom
     Full-size figures: fit, zoom in and out, drag or scroll to pan. */
  var Zoom = (function () {
    var dlg = doc.getElementById('zoom');
    if (!dlg || typeof dlg.showModal !== 'function') return null;
    var stage = $('.zoom-stage', dlg), img = $('.zoom-img', dlg), title = $('.zoom-t', dlg);
    var z = 1, fit = 1, opener = null, drag = null;

    function nat() { return { w: img.naturalWidth || 1, h: img.naturalHeight || 1 }; }
    function measureFit() {
      var n = nat();
      fit = Math.min((stage.clientWidth - 24) / n.w, (stage.clientHeight - 24) / n.h, 1);
      fit = Math.max(0.02, fit);
    }
    function apply(scale, px, py) {
      var n = nat();
      var rs = stage.getBoundingClientRect(), ri = img.getBoundingClientRect();
      if (px == null) { px = rs.width / 2; py = rs.height / 2; }
      var fx = ri.width ? (rs.left + px - ri.left) / ri.width : 0.5;
      var fy = ri.height ? (rs.top + py - ri.top) / ri.height : 0.5;
      z = clamp(scale, fit, Math.max(fit, 2));
      img.style.width = Math.round(n.w * z) + 'px';
      img.style.height = Math.round(n.h * z) + 'px';
      var r2 = img.getBoundingClientRect();
      stage.scrollLeft += (r2.left + fx * r2.width) - (rs.left + px);
      stage.scrollTop += (r2.top + fy * r2.height) - (rs.top + py);
      dlg.classList.toggle('is-fit', z <= fit * 1.001);
    }
    function ready() {
      measureFit();
      apply(fit);
    }
    function open(src, label, trigger) {
      opener = trigger || null;
      title.textContent = label || 'Figure';
      img.alt = label || '';
      dlg.showModal();
      doc.documentElement.classList.add('is-zoom');
      if (img.getAttribute('src') !== src) {
        img.style.width = '';
        img.style.height = '';
        img.onload = ready;
        img.src = src;
      } else if (img.complete && img.naturalWidth) {
        ready();
      }
    }
    dlg.addEventListener('close', function () {
      doc.documentElement.classList.remove('is-zoom');
      if (opener && opener.focus) {
        try { opener.focus({ preventScroll: true }); } catch (e) { opener.focus(); }
      }
    });
    dlg.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-z]') : null;
      if (!b) return;
      var k = b.getAttribute('data-z');
      if (k === 'close') dlg.close();
      else if (k === 'fit') apply(fit);
      else if (k === 'in') apply(z * 1.5);
      else if (k === 'out') apply(z / 1.5);
    });
    dlg.addEventListener('keydown', function (e) {
      if (e.key === '+' || e.key === '=') apply(z * 1.5);
      else if (e.key === '-' || e.key === '_') apply(z / 1.5);
      else if (e.key === '0') apply(fit);
    });
    stage.addEventListener('dblclick', function (e) {
      var r = stage.getBoundingClientRect();
      apply(z > fit * 1.05 ? fit : Math.max(1, fit * 2.5), e.clientX - r.left, e.clientY - r.top);
    });
    stage.addEventListener('wheel', function (e) {
      if (!e.ctrlKey) return;                       // trackpad pinch
      e.preventDefault();
      var r = stage.getBoundingClientRect();
      apply(z * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop };
      stage.classList.add('is-drag');
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag) return;
      stage.scrollLeft = drag.l - (e.clientX - drag.x);
      stage.scrollTop = drag.t - (e.clientY - drag.y);
    });
    function endDrag() {
      drag = null;
      stage.classList.remove('is-drag');
    }
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', function () {
      if (!dlg.open) return;
      var atFit = z <= fit * 1.001;
      measureFit();
      apply(atFit ? fit : z);
    });
    return { open: open };
  })();

  $$('[data-zoom]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!Zoom || e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
      e.preventDefault();
      Zoom.open(a.getAttribute('href'), a.getAttribute('data-zoom'), a);
    });
  });

  /* =================================================================== film
     Plays muted once it is mostly in view, pauses off screen, and one tap
     restarts it with the narration. Native controls stay without script. */
  var Film = (function () {
    var box = $('.player');
    var v = box ? $('video', box) : null;
    if (!v || typeof v.play !== 'function') return null;
    var big = $('.pl-big', box), bigLabel = $('.pl-big-label', box), chip = $('.pl-sound', box);
    var barEl = $('.pl-bar', box), bPlay = $('.pl-play', box), bMute = $('.pl-mute', box), bFull = $('.pl-full', box);
    var range = $('.pl-range', box), fill = $('.pl-fill', box), buf = $('.pl-buf', box);
    var tCur = $('.pl-cur', box), tDur = $('.pl-dur', box);
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    var saveData = !!(conn && conn.saveData);
    var mode = 'idle';                  // idle | preview (muted, automatic) | sound (chosen by the reader)
    var userPaused = false, autoPaused = false, seeking = false, inView = false, idleT = 0, holdUntil = 0;

    v.controls = false;
    v.removeAttribute('controls');
    v.muted = true;
    box.classList.add('is-custom');
    barEl.hidden = false;

    function fmt(t) {
      t = Math.max(0, Math.floor(t || 0));
      return Math.floor(t / 60) + ':' + ('0' + (t % 60)).slice(-2);
    }
    function dur() { return isFinite(v.duration) && v.duration > 0 ? v.duration : 215; }
    function paint(t) {
      var d = dur();
      fill.style.transform = 'scaleX(' + clamp(t / d, 0, 1).toFixed(4) + ')';
      tCur.textContent = fmt(t);
    }
    function sync() {
      var d = dur(), t = v.currentTime || 0;
      range.max = d.toFixed(2);
      if (!seeking) {
        range.value = t;
        paint(t);
      }
      tDur.textContent = fmt(d);
      range.setAttribute('aria-valuetext', fmt(t) + ' of ' + fmt(d));
      var b = 0;
      try { if (v.buffered.length) b = v.buffered.end(v.buffered.length - 1); } catch (e) {}
      buf.style.transform = 'scaleX(' + clamp(b / d, 0, 1).toFixed(4) + ')';
    }
    function wake() {
      box.classList.remove('is-idle');
      clearTimeout(idleT);
      if (!v.paused && mqFine.matches) {
        idleT = setTimeout(function () { if (!v.paused) box.classList.add('is-idle'); }, 2600);
      }
    }
    function setUI() {
      var paused = v.paused || v.ended;
      box.classList.toggle('is-playing', !paused);
      box.classList.toggle('is-muted', v.muted);
      box.setAttribute('data-mode', mode);
      bPlay.setAttribute('aria-label', paused ? 'Play' : 'Pause');
      bMute.setAttribute('aria-label', v.muted ? 'Turn sound on' : 'Mute');
      chip.hidden = !(mode === 'preview' && !paused);
      big.hidden = !paused;
      bigLabel.textContent = v.ended ? 'Play again' : (mode === 'sound' && v.currentTime > 1 ? 'Resume' : 'Play with sound');
      wake();
    }
    function play() {
      var p;
      try { p = v.play(); } catch (e) { p = null; }
      if (p && typeof p.then === 'function') {
        p.then(null, function () {
          if (mode === 'preview') mode = 'idle';
          setUI();
        });
      }
    }
    function preview() {
      if (mode !== 'idle' || userPaused || reduced() || saveData) return;
      mode = 'preview';
      v.muted = true;
      play();
    }
    function withSound(fromStart) {
      if (fromStart || v.ended) {
        try { v.currentTime = 0; } catch (e) {}
      }
      mode = 'sound';
      userPaused = false;
      autoPaused = false;
      holdUntil = Date.now() + 2000;      // let a scroll to the player finish before checking visibility
      v.muted = false;
      play();
      setUI();
    }
    function toggle() {
      if (v.paused || v.ended) {
        userPaused = false;
        if (mode === 'idle') mode = v.muted ? 'preview' : 'sound';
        play();
      } else {
        userPaused = true;
        v.pause();
      }
    }

    big.addEventListener('click', function () { withSound(mode !== 'sound'); });
    chip.addEventListener('click', function () { withSound(true); });
    v.addEventListener('click', function () {
      if (mode !== 'sound') withSound(true);
      else toggle();
    });
    bPlay.addEventListener('click', toggle);
    bMute.addEventListener('click', function () {
      v.muted = !v.muted;
      if (!v.muted) mode = 'sound';
      setUI();
    });

    function fsEl() { return doc.fullscreenElement || doc.webkitFullscreenElement || null; }
    bFull.addEventListener('click', function () {
      if (fsEl()) {
        var ex = doc.exitFullscreen || doc.webkitExitFullscreen;
        if (ex) ex.call(doc);
        return;
      }
      if (box.requestFullscreen) {
        var r = box.requestFullscreen();
        if (r && r.catch) r.catch(function () {});
      } else if (box.webkitRequestFullscreen) {
        box.webkitRequestFullscreen();
      } else if (v.webkitEnterFullscreen) {
        v.webkitEnterFullscreen();
      }
    });
    function onFs() {
      var on = fsEl() === box;
      box.classList.toggle('is-full', on);
      bFull.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    }
    doc.addEventListener('fullscreenchange', onFs);
    doc.addEventListener('webkitfullscreenchange', onFs);

    range.addEventListener('input', function () {
      seeking = true;
      var t = +range.value;
      try { v.currentTime = t; } catch (e) {}
      paint(t);
      if (mode === 'idle') mode = v.muted ? 'preview' : 'sound';
    });
    ['change', 'pointerup', 'touchend', 'blur'].forEach(function (ev) {
      range.addEventListener(ev, function () { seeking = false; });
    });

    box.addEventListener('keydown', function (e) {
      var k = e.key, tgt = e.target;
      if (tgt === range && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home' || k === 'End')) return;
      if (k === ' ' || k === 'k' || k === 'K') {
        if (tgt.tagName === 'BUTTON' && k === ' ') return;
        e.preventDefault();
        toggle();
      } else if (k === 'm' || k === 'M') {
        bMute.click();
      } else if (k === 'f' || k === 'F') {
        bFull.click();
      } else if (k === 'ArrowRight' || k === 'ArrowLeft') {
        e.preventDefault();
        try { v.currentTime = clamp(v.currentTime + (k === 'ArrowRight' ? 5 : -5), 0, dur()); } catch (err) {}
      }
      wake();
    });
    box.addEventListener('pointermove', wake);
    box.addEventListener('focusin', wake);
    box.addEventListener('pointerleave', function () {
      if (!v.paused && mqFine.matches) box.classList.add('is-idle');
    });

    ['play', 'pause', 'ended', 'volumechange', 'playing'].forEach(function (ev) { v.addEventListener(ev, setUI); });
    ['timeupdate', 'progress', 'loadedmetadata', 'durationchange', 'seeked'].forEach(function (ev) { v.addEventListener(ev, sync); });
    v.addEventListener('ended', function () {
      if (mode === 'preview') mode = 'idle';
      userPaused = true;
      setUI();
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        if (es[es.length - 1].isIntersecting && v.preload === 'none') v.preload = 'metadata';
      }, { rootMargin: '600px 0px' }).observe(box);
      new IntersectionObserver(function (es) {
        var e = es[es.length - 1], r = e.isIntersecting ? e.intersectionRatio : 0;
        inView = r >= 0.5;
        if (inView) {
          if (autoPaused && mode === 'preview') {
            autoPaused = false;
            play();
          } else if (mode === 'idle') {
            preview();
          }
        } else if (r < 0.2 && !v.paused && Date.now() > holdUntil) {
          v.pause();
          autoPaused = true;
        }
      }, { threshold: [0, 0.2, 0.5, 0.75] }).observe(box);
    }
    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        if (!v.paused && mode === 'preview') {
          v.pause();
          autoPaused = true;
        }
      } else if (autoPaused && mode === 'preview' && inView) {
        autoPaused = false;
        play();
      }
    });
    onChange(mqReduce, function () {
      if (reduced() && mode === 'preview' && !v.paused) {
        v.pause();
        mode = 'idle';
        userPaused = true;
      }
    });

    sync();
    setUI();
    return { withSound: withSound };
  })();

  $$('[data-film-play]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!Film) return;
      e.preventDefault();
      goTo(doc.getElementById('film'));
      Film.withSound(true);
    });
  });

  /* ========================================================= pipeline tour
     The real figure, with a spotlight that walks its three steps. On small
     screens the figure stays pinned and zooms into whichever line is read. */
  (function () {
    var tour = $('[data-tour]');
    if (!tour) return;
    var win = $('.tour-win', tour), img = $('.tour-img', tour), spot = $('.spot', tour);
    var steps = $$('.tstep', tour), heads = $$('.tstep-h', tour), stops = $$('.stop', tour);
    var autoBtn = $('.tool-auto', tour), allBtn = $('.tool-all', tour);
    var mqCam = window.matchMedia('(max-width: 759px)');
    var ASPECT = 3950 / 1695;
    // whole panels, as fractions of the figure (measured from its borders)
    var STEP_R = [[0.0005, 0.0015, 0.3465, 0.9955], [0.3505, 0.0005, 0.4280, 0.9980], [0.7810, 0.0015, 0.2185, 0.9955]];
    var RECT = stops.map(function (b) { return b.getAttribute('data-r').trim().split(/\s+/).map(Number); });
    var STEP = stops.map(function (b) { return +b.closest('.tstep').getAttribute('data-step'); });
    // The two layers share one decoded image. Move the crisp cutout and its border together.
    var sharpWindow = doc.createElement('span');
    sharpWindow.className = 'tour-sharp';
    sharpWindow.setAttribute('aria-hidden','true');
    var sharpImg = img.cloneNode(false);
    sharpImg.alt = '';
    sharpImg.removeAttribute('id');
    sharpWindow.appendChild(sharpImg);
    win.insertBefore(sharpWindow,spot);
    var startTimer = 0, gatherTimer = 0, watchRaf = 0;
    var DWELL = 4600;    // each later frame, as before
    var GATHER = 1600;   // the whole figure closes softly onto the first panel (style.css .is-gather)
    var FIRST = 7000;    // then the first panel holds this long, so it can be read
    var SETTLE = 650;    // the figure must rest near the middle this long before anything starts
    var FULL = [0, 0, 1, 1];
    var cur = -1, curStep = -1, auto = false, timer = 0, due = 0, left = 0;
    var cam = false, seen = false, touched = false, inView = false, lastScroll = -2;

    function rectNow() {
      if (cur >= 0) return RECT[cur];
      if (curStep >= 0) return STEP_R[curStep];
      return null;
    }

    function camera(r) {
      var ww = win.clientWidth, wh = win.clientHeight;
      if (!ww || !wh) return null;
      var iw = ww, ih = ww / ASPECT, k, tx, ty;
      if (!r) {
        k = 1;
        tx = 0;
        ty = (wh - ih) / 2;
      } else {
        var pw = r[2] * iw + 10, ph = r[3] * ih + 10;
        k = clamp(Math.min(ww / pw, wh / ph), 1, 8);
        tx = ww / 2 - k * (r[0] + r[2] / 2) * iw;
        ty = wh / 2 - k * (r[1] + r[3] / 2) * ih;
        tx = clamp(tx, ww - k * iw, 0);
        ty = k * ih >= wh ? clamp(ty, wh - k * ih, 0) : (wh - k * ih) / 2;
      }
      img.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) scale(' + k.toFixed(4) + ')';
      return { k: k, tx: tx, ty: ty, iw: iw, ih: ih };
    }

    function render(r) {
      if (r === undefined) r = rectNow();
      steps.forEach(function (s, i) { s.classList.toggle('is-on', i === curStep); });
      stops.forEach(function (b, i) { b.setAttribute('aria-pressed', String(i === cur)); b.classList.toggle('is-on', i === cur); });
      if (cam) {
        var c = camera(r);
        if (r && c) {
          spot.style.left = (c.tx + c.k * r[0] * c.iw).toFixed(1) + 'px';
          spot.style.top = (c.ty + c.k * r[1] * c.ih).toFixed(1) + 'px';
          spot.style.width = (c.k * r[2] * c.iw).toFixed(1) + 'px';
          spot.style.height = (c.k * r[3] * c.ih).toFixed(1) + 'px';
        }
      } else {
        img.style.transform = '';
        var f = r || FULL;   // no frame: it rests on the whole figure, so it never returns from an old panel
        spot.style.left = (f[0] * 100).toFixed(3) + '%';
        spot.style.top = (f[1] * 100).toFixed(3) + '%';
        spot.style.width = (f[2] * 100).toFixed(3) + '%';
        spot.style.height = (f[3] * 100).toFixed(3) + '%';
      }
      sharpImg.style.transform = img.style.transform;
      if (r || !cam) {
        var L = spot.style.left, T = spot.style.top, W = spot.style.width, H = spot.style.height;
        sharpWindow.style.clipPath = 'inset(' + T + ' calc(100% - ' + L + ' - ' + W + ') calc(100% - ' + T + ' - ' + H + ') ' + L + ' round 10px)';
      }
      tour.classList.toggle('is-spot', !!r);
    }

    function select(i) {
      cur = i;
      curStep = i >= 0 ? STEP[i] : -1;
      render();
    }
    function selectStep(s) {
      cur = -1;
      curStep = s;
      render();
    }

    function run(wait, dur) {
      stops.forEach(function (b) { b.classList.remove('is-run'); });
      if (!auto || cur < 0) return;
      var b = stops[cur];
      b.style.setProperty('--wait', (wait || 0) + 'ms');   // the progress line waits for the gather
      b.style.setProperty('--run', (dur || DWELL) + 'ms');
      void b.offsetWidth;
      b.classList.add('is-run');
    }
    function arm(ms) {
      clearTimeout(timer);
      timer = 0;
      if (!inView || doc.hidden) {        // never count down off screen; keep the time for later
        left = ms;
        tour.classList.add('is-held');
        return;
      }
      due = Date.now() + ms;
      timer = setTimeout(next, ms);
    }

    // First focus. The frame is set on the whole figure without a transition (so it
    // never slides in from an old panel), then closes onto the first panel in one long,
    // soft move. The crisp window moves with the frame, so the first panel stays sharp;
    // outside it, the veil and the blur come up a beat later and more slowly.
    function gather() {
      endGather();
      tour.classList.add('is-snap');
      cur = -1;
      curStep = -1;
      render(null);
      void win.offsetWidth;
      tour.classList.remove('is-snap');
      tour.classList.add('is-gather');
      gatherTimer = setTimeout(endGather, GATHER + 200);
      select(0);
    }
    function endGather() {
      clearTimeout(gatherTimer);
      gatherTimer = 0;
      tour.classList.remove('is-gather');
    }
    function next() {
      timer = 0;
      if (!auto) return;
      if (cur >= stops.length - 1) {              // one pass, then the whole figure again
        setAuto(false);
        select(-1);
        return;
      }
      select(cur + 1);
      run();
      arm(DWELL);
    }
    function setAuto(on) {
      auto = !!on && !reduced() && !cam;
      tour.classList.toggle('is-auto', auto);
      tour.classList.remove('is-held');
      if (autoBtn) autoBtn.setAttribute('aria-pressed', String(auto));
      clearTimeout(timer);
      timer = 0;
      left = 0;
      if (auto) {
        if (cur < 0 && curStep < 0) {     // from the whole figure: gather into the first panel
          gather();
          run(GATHER, FIRST);
          arm(GATHER + FIRST);
          return;
        }
        if (cur < 0 || cur >= stops.length - 1) select(0);
        run();
        arm(DWELL);
      } else {
        run();
      }
    }
    function hold() {
      if (!auto || !timer) return;
      clearTimeout(timer);
      timer = 0;
      left = Math.max(400, due - Date.now());
      tour.classList.add('is-held');
    }
    function resume() {
      if (!auto || timer || !inView || doc.hidden) return;
      tour.classList.remove('is-held');
      arm(left || DWELL);
    }
    function userTook() {
      clearTimeout(startTimer);
      startTimer = 0;
      touched = true;
      endGather();
      if (auto) setAuto(false);
    }

    heads.forEach(function (h, i) {
      h.addEventListener('click', function () {
        userTook();
        selectStep(i);
      });
    });
    stops.forEach(function (b, i) {
      b.addEventListener('click', function () {
        userTook();
        select(i);
      });
      b.addEventListener('mouseenter', function () {
        if (cam || !mqFine.matches) return;
        endGather();
        hold();
        render(RECT[i]);
      });
      b.addEventListener('mouseleave', function () {
        if (cam || !mqFine.matches) return;
        render();
        resume();
      });
    });
    if (autoBtn) autoBtn.addEventListener('click', function () {
      touched = true;
      setAuto(!auto);
    });
    if (allBtn) allBtn.addEventListener('click', function () {
      userTook();
      select(-1);
    });
    win.addEventListener('click', function () { userTook(); });
    var openZoom = $('.tool-zoom', tour);
    if (openZoom) openZoom.addEventListener('click', userTook);

    // reading path in the opening: jump straight to a step
    $$('.path a[data-step]').forEach(function (a) {
      a.addEventListener('click', function () {
        userTook();
        selectStep(+a.getAttribute('data-step'));
      });
    });

    // small screens: the pinned figure follows the line being read
    function onScroll() {
      if (!cam) return;
      var fb = win.getBoundingClientRect().bottom;
      var line = fb + (window.innerHeight - fb) * 0.42, idx = -1;
      for (var i = 0; i < stops.length; i++) {
        if (stops[i].getBoundingClientRect().top <= line) idx = i;
      }
      var tb = tour.getBoundingClientRect();
      if (tb.bottom < fb + 40) idx = lastScroll;  // leaving: keep the last one
      if (idx !== lastScroll) {
        lastScroll = idx;
        select(idx);
      }
    }

    function setMode() {
      cam = mqCam.matches;
      tour.classList.toggle('is-cam', cam);
      if (cam) {
        clearTimeout(startTimer);
        startTimer = 0;
        endGather();
        if (auto) setAuto(false);
      }
      lastScroll = -2;
      if (cam) onScroll();
      render();
      watchSoon();
    }

    // Wide screens, measured from the whole figure and the page area below the sticky bar.
    // Approaching, the figure stays whole and crisp. It starts only after resting near the
    // middle (SETTLE), so reading above it or flicking past never starts or advances it.
    // Mostly on screen, the tour runs; otherwise it waits in place. Once it drops below the
    // screen (the reader went back up), it returns to the whole figure, ready to gather again.
    // A manual choice (a frame, a step, Whole figure, Tour, Zoom) always wins.
    function measure() {
      var top = barH(), bot = window.innerHeight || doc.documentElement.clientHeight;
      var r = img.getBoundingClientRect();
      var span = Math.min(r.height, bot - top);
      if (!r.height || span <= 0) return null;
      return {
        shown: clamp((Math.min(r.bottom, bot) - Math.max(r.top, top)) / span, 0, 1),   // 1 = all that can fit
        off: ((r.top + r.bottom) / 2 - (top + bot) / 2) / (bot - top)                   // 0 = centred, > 0 = lower
      };
    }
    function centred(m) { return !!m && m.shown >= 0.9 && Math.abs(m.off) <= 0.12; }
    function canStart() {
      return !seen && !touched && !auto && !cam && !reduced() && !doc.hidden && img.complete && img.naturalWidth > 0;
    }
    function reset() {
      clearTimeout(startTimer);
      startTimer = 0;
      endGather();
      if (auto) setAuto(false);
      seen = false;
      if (cur >= 0 || curStep >= 0) select(-1);
    }
    function watch() {
      watchRaf = 0;
      if (cam) return;
      var m = measure();
      if (!m) return;
      var was = inView;
      inView = m.shown >= (was ? 0.45 : 0.6);    // a margin either way, so small scrolls never flicker
      if (was && !inView) hold();
      else if (!was && inView) resume();
      if (m.shown < 0.3 && m.off > 0 && !touched && (seen || auto)) reset();
      if (!centred(m) || !canStart()) {
        clearTimeout(startTimer);
        startTimer = 0;
        return;
      }
      if (!startTimer) startTimer = setTimeout(function () {
        startTimer = 0;
        if (centred(measure()) && canStart()) {
          seen = true;
          setAuto(true);
        }
      }, SETTLE);
    }
    function watchSoon() { if (!watchRaf) watchRaf = window.requestAnimationFrame(watch); }

    img.addEventListener('load', watchSoon);
    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) { clearTimeout(startTimer); startTimer = 0; hold(); }
      else { watchSoon(); resume(); }
    });

    window.addEventListener('scroll', function () { onScroll(); watchSoon(); }, { passive: true });
    window.addEventListener('resize', function () { render(); watchSoon(); });
    if ('ResizeObserver' in window) new ResizeObserver(function () { render(); }).observe(win);
    onChange(mqCam, setMode);
    onChange(mqReduce, function () { if (reduced()) { endGather(); setAuto(false); } });
    setMode();
  })();

  /* ============================================================ walkthrough
     A pinned stage. Scroll drives the modeled scene: the clip's motion
     (frames 0-19) turns, climbs and reaches while the camera closes in on
     the hand and the knob; a brass ring settles on the knob; then the two
     answers are set under one word. */
  (function () {
    var stage = doc.getElementById('stage');
    if (!stage) return;
    var track = $('.stage-track', stage);
    var pin = $('.stage-pin', stage);
    var view = $('.stage-view', stage);
    var host = $('.stage-host', stage);
    var fallback = $('.stage-fallback', stage);
    var ring = $('.stage-ring', stage);
    var ringC = ring ? $('circle', ring) : null;
    var timeEl = $('.stage-time', stage);
    var fillEl = $('.stage-fill', stage);
    var ticks = $$('.stage-scale b', stage);
    var beats = $$('.beat', stage);

    //   scroll p   progress  yaw     focus
    var KEYS = [
      [0.00, 0.00, -0.26, 0.00],   // wide view: the turn
      [0.05, 0.00, -0.26, 0.00],
      [0.48, 0.63, -0.04, 0.05],   // the climb (frame 12, 13.8 s)
      [0.54, 0.68, -0.02, 0.10],
      [0.76, 1.00, 0.12, 1.00],    // the reach; the camera closes on hand and knob
      [1.00, 1.00, 0.12, 1.00]     // hold for the answer
    ];
    var BEAT_AT = [0, 0.30, 0.56, 0.80];
    var MOMENTS = [0.263, 0.632, 1];    // progress at 12.4, 13.8 and 15.2 s
    var STILL = { pr: 1, yaw: 0.06, fo: 0.6 };
    var T = { pr: 0, yaw: -0.26, fo: 0 };
    var C = { pr: 0, yaw: -0.26, fo: 0 };
    var ptr = { t: 0, c: 0 };
    var raf = 0, lastT = 0, tail = 0, still = false, shownTime = '', curBeat = -1;
    var scene = null;

    if (fallback) {
      var lost = function () { fallback.classList.add('is-missing'); };
      fallback.addEventListener('error', lost);
      if (fallback.complete && !fallback.naturalWidth) lost();
    }

    // Mount once the opening figure has its data (or after 2.5 s, or as soon as
    // the reader nears the stage), so the large model never delays the first screen.
    var mounted = false, waited = 0;
    function mount() {
      if (mounted) return;
      mounted = true;
      var CS = window.CynoStage;
      if (!CS || typeof CS.mount !== 'function') return;
      try {
        scene = CS.mount(host, {
          onReady: function () {
            stage.classList.add('is-live');      // fade the still render out, no double image
            tail = 30;
            kick();
          }
        }) || null;
      } catch (err) {
        scene = null;
      }
      tail = 30;
      kick();
    }
    function near() {
      var r = track.getBoundingClientRect();
      var vh = window.innerHeight || doc.documentElement.clientHeight;
      return r.top < 1.6 * vh && r.bottom > -vh;
    }
    function waitForHero() {
      if (mounted) return;
      if (window.REACH || near() || waited >= 2500) { mount(); return; }
      waited += 250;
      window.setTimeout(waitForHero, 250);
    }

    function sample(p) {
      for (var i = 1; i < KEYS.length; i++) {
        var a = KEYS[i - 1], b = KEYS[i];
        if (p <= b[0] || i === KEYS.length - 1) {
          var u = clamp((p - a[0]) / ((b[0] - a[0]) || 1), 0, 1), e = smooth(u);
          return { pr: lerp(a[1], b[1], u), yaw: lerp(a[2], b[2], e), fo: lerp(a[3], b[3], e) };
        }
      }
      return { pr: 1, yaw: 0.12, fo: 1 };
    }

    function readP() {
      var r = track.getBoundingClientRect();
      var span = r.height - pin.offsetHeight;
      if (span <= 1) return 1;
      return clamp((barH() - r.top) / span, 0, 1);
    }

    function setBeat(b) {
      if (b === curBeat) return;
      curBeat = b;
      for (var i = 0; i < beats.length; i++) {
        beats[i].classList.toggle('is-on', still || i === b);
        beats[i].classList.toggle('is-past', !still && i < b);
      }
    }

    function setStates(p) {
      var b = 0;
      for (var i = 0; i < BEAT_AT.length; i++) if (p >= BEAT_AT[i]) b = i;
      setBeat(b);
      stage.classList.toggle('is-ask', p >= 0.80);
      stage.classList.toggle('is-door', p >= 0.85);
      stage.classList.toggle('is-knob', p >= 0.92);
    }

    function placeRing() {
      if (!ring || !ringC) return;
      var k = still ? 1 : clamp((C.pr - 0.76) / 0.11, 0, 1);   // lands near frame 16.5; the hand arrives near 17.6
      var pt = (scene && typeof scene.point === 'function') ? scene.point() : null;
      var w = view.clientWidth, h = view.clientHeight;
      if (k <= 0 || !pt || !isFinite(pt.x) || !isFinite(pt.y) ||
          pt.x < 0 || pt.y < 0 || pt.x > w || pt.y > h) {
        ring.style.opacity = '0';
        return;
      }
      var rEnd = 12 + 12 * clamp(C.fo, 0, 1);          // the knob grows as the camera closes in
      ringC.setAttribute('r', (rEnd + 22 * (1 - easeOut(k))).toFixed(2));
      ring.style.opacity = Math.min(1, k / 0.25).toFixed(3);
      ring.style.transform = 'translate3d(' + pt.x.toFixed(1) + 'px,' + pt.y.toFixed(1) + 'px,0)';
    }

    function showTime() {
      var s = (11.4 + 3.8 * C.pr).toFixed(1) + ' s';
      if (timeEl && s !== shownTime) {
        timeEl.textContent = s;
        shownTime = s;
      }
      if (fillEl) fillEl.style.transform = 'scaleX(' + clamp(C.pr, 0, 1).toFixed(4) + ')';
      for (var i = 0; i < ticks.length; i++) ticks[i].classList.toggle('is-on', C.pr >= MOMENTS[i] - 0.003);
    }

    function push() {
      var yaw = clamp(C.yaw + ptr.c, -0.36, 0.36);
      if (scene && typeof scene.set === 'function') scene.set(C.pr, yaw, C.fo);
      placeRing();
      showTime();
    }

    function approach(cur, tgt, k, cap) {
      var d = (tgt - cur) * k;
      if (d > cap) d = cap;
      else if (d < -cap) d = -cap;
      return cur + d;
    }

    function kick() { if (!raf) raf = window.requestAnimationFrame(loop); }

    function loop(now) {
      raf = 0;
      var dt = lastT ? Math.min(0.25, (now - lastT) / 1000) : 1 / 60;
      lastT = now;
      var k = 1 - Math.exp(-dt / 0.14);
      C.pr = approach(C.pr, T.pr, k, 1.1 * dt);    // a hard flick still takes about a second per sweep
      C.yaw = approach(C.yaw, T.yaw, k, 0.9 * dt);
      C.fo = approach(C.fo, T.fo, k, 1.5 * dt);
      ptr.c += (ptr.t - ptr.c) * (1 - Math.exp(-dt / 0.35));
      var busy = Math.abs(T.pr - C.pr) > 1e-4 || Math.abs(T.yaw - C.yaw) > 1e-4 ||
        Math.abs(T.fo - C.fo) > 1e-4 || Math.abs(ptr.t - ptr.c) > 1e-4;
      if (!busy) {
        C.pr = T.pr; C.yaw = T.yaw; C.fo = T.fo; ptr.c = ptr.t;
      }
      push();
      if (busy) {
        tail = Math.max(tail, 8);
        raf = window.requestAnimationFrame(loop);
      } else if (tail > 0) {
        tail--;                                    // keep the ring on the knob while the renderer settles
        raf = window.requestAnimationFrame(loop);
      } else {
        lastT = 0;
      }
    }

    function onScroll() {
      if (!mounted && near()) mount();
      if (still) return;
      var r = track.getBoundingClientRect();
      var vh = window.innerHeight || doc.documentElement.clientHeight;
      var p = readP();
      var s = sample(p);
      setStates(p);
      if (s.pr !== T.pr || s.yaw !== T.yaw || s.fo !== T.fo) {
        T.pr = s.pr; T.yaw = s.yaw; T.fo = s.fo;
        if (r.bottom <= 0 || r.top >= vh) {          // off screen (e.g. a jump link): no catch-up replay later
          C.pr = T.pr; C.yaw = T.yaw; C.fo = T.fo;
        }
        kick();
      }
    }

    function mode() {
      still = reduced();
      stage.classList.toggle('is-still', still);
      curBeat = -1;
      if (still) {
        T.pr = C.pr = STILL.pr; T.yaw = C.yaw = STILL.yaw; T.fo = C.fo = STILL.fo;
        ptr.t = ptr.c = 0;
        setBeat(3);
        stage.classList.add('is-ask');
        stage.classList.add('is-door');
        stage.classList.add('is-knob');
      } else {
        var p = readP(), s = sample(p);
        T.pr = C.pr = s.pr; T.yaw = C.yaw = s.yaw; T.fo = C.fo = s.fo;   // start where the reader is
        setStates(p);
      }
      fit();
      tail = 30;
      kick();
    }

    // Side column: list all four beats when they fit the pinned screen. If not,
    // drop the dek, then tighten, then show the current beat alone. Measured, so
    // nothing is ever cut off at the bottom; the classes never change per beat.
    var mqRail = window.matchMedia('(min-width: 700px) and (min-aspect-ratio: 5/4), (min-width: 1000px) and (min-aspect-ratio: 1/1)');
    var FIT = ['is-snug', 'is-compact', 'is-tight'], fitRaf = 0;
    function fit() {
      for (var i = 0; i < FIT.length; i++) stage.classList.remove(FIT[i]);
      if (still || !mqRail.matches) return;
      for (var j = 0; j < FIT.length && pin.scrollHeight > pin.clientHeight + 1; j++) {
        stage.classList.add(FIT[j]);
      }
    }
    function fitSoon() {
      if (!fitRaf) fitRaf = window.requestAnimationFrame(function () { fitRaf = 0; fit(); });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { onScroll(); fitSoon(); tail = 12; kick(); });
    window.addEventListener('load', fitSoon);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(fitSoon);
    onChange(mqRail, fitSoon);
    onChange(mqReduce, mode);

    pin.addEventListener('pointermove', function (e) {
      if (still || !mqFine.matches || e.pointerType === 'touch') return;
      var r = view.getBoundingClientRect();
      ptr.t = 0.045 * clamp((e.clientX - r.left) / Math.max(1, r.width) * 2 - 1, -1, 1);
      kick();
    }, { passive: true });
    pin.addEventListener('pointerleave', function () { ptr.t = 0; kick(); });

    mode();
    waitForHero();
  })();

  /* ============================================================ real frames
     Only measured values: the motion prior's probability for each candidate
     object, painted flat, and each model's attention on one shared 0-255 scale. */
  (function () {
    var O = window.OBS;
    if (!O || !O.moments || !O.moments.length) return;
    var moments = O.moments;
    var size = O.size || [640, 360];
    var grid = O.grid || [11, 20];
    var VB = '0 0 ' + size[0] + ' ' + size[1];
    var uid = 0;

    function overlay(ph) {
      return el('svg', {
        'class': 'ov', viewBox: VB, preserveAspectRatio: 'none',
        'aria-hidden': 'true', focusable: 'false'
      }, ph);
    }

    // The hand, marked as in the paper's figures: a brass ring on a white halo.
    function handRing(svg, xy) {
      el('circle', {
        cx: xy[0], cy: xy[1], r: 15, fill: 'none', stroke: WHITE, 'stroke-opacity': '0.92',
        'stroke-width': '5', 'vector-effect': 'non-scaling-stroke'
      }, svg);
      el('circle', {
        cx: xy[0], cy: xy[1], r: 15, fill: 'none', stroke: BRASS,
        'stroke-width': '2.2', 'vector-effect': 'non-scaling-stroke'
      }, svg);
      el('circle', { cx: xy[0], cy: xy[1], r: 4.2, fill: INK }, svg);
    }

    // The motion prior: every candidate painted flat by its probability.
    // Label k in the mask PNG is names[k-1]; a discrete alpha table maps it to 0.86 x P.
    function cue(ph, m) {
      var svg = overlay(ph);
      var fid = 'prior-' + (uid++);
      var filt = el('filter', {
        id: fid, x: '0', y: '0', width: '1', height: '1',
        filterUnits: 'objectBoundingBox', 'color-interpolation-filters': 'sRGB'
      }, el('defs', null, svg));
      el('feColorMatrix', {
        type: 'matrix',
        values: '0 0 0 0 ' + PRIOR_RGB[0].toFixed(3) + '  0 0 0 0 ' + PRIOR_RGB[1].toFixed(3) +
          '  0 0 0 0 ' + PRIOR_RGB[2].toFixed(3) + '  1 0 0 0 0'
      }, filt);
      var table = [];
      for (var v = 0; v < 256; v++) table.push(0);
      for (var j = 0; j < m.names.length && j < 255; j++) {
        table[j + 1] = Math.round(0.86 * m.prior[j] * 1000) / 1000;
      }
      el('feFuncA', { type: 'discrete', tableValues: table.join(' ') }, el('feComponentTransfer', null, filt));
      var img = el('image', {
        x: 0, y: 0, width: size[0], height: size[1],
        preserveAspectRatio: 'none', filter: 'url(#' + fid + ')'
      }, svg);
      img.setAttributeNS(XLINK, 'xlink:href', m.mask);
      img.setAttribute('href', m.mask);
      if (m.ring) handRing(svg, m.ring);
    }

    function ramp(w) {
      var a, b, t;
      if (w < 0.5) { a = ATT[0]; b = ATT[1]; t = w / 0.5; }
      else { a = ATT[1]; b = ATT[2]; t = (w - 0.5) / 0.5; }
      return 'rgb(' + Math.round(lerp(a[0], b[0], t)) + ',' + Math.round(lerp(a[1], b[1], t)) + ',' + Math.round(lerp(a[2], b[2], t)) + ')';
    }

    // Where a model looks: every cell gets a dot; area and depth of blue follow the weight.
    function attention(ph, m, vals) {
      var rows = grid[0], cols = grid[1];
      var cw = size[0] / cols, ch = size[1] / rows;
      var rmax = 0.5 * Math.min(cw, ch);
      var svg = overlay(ph);
      var empty = el('g', { fill: WHITE, 'fill-opacity': '0.72' }, svg);
      var hot = el('g', { stroke: WHITE, 'stroke-opacity': '0.8', 'stroke-width': '0.9', 'vector-effect': 'non-scaling-stroke' }, svg);
      var order = [];
      for (var i = 0; i < vals.length; i++) {
        var x = ((i % cols) + 0.5) * cw;
        var y = (Math.floor(i / cols) + 0.5) * ch;
        if (vals[i] > 0) order.push(i);
        else el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: '1.3' }, empty);
      }
      order.sort(function (a, b) { return vals[a] - vals[b]; });   // the strongest on top
      for (var n = 0; n < order.length; n++) {
        var c = order[n], w = vals[c] / 255;
        el('circle', {
          cx: (((c % cols) + 0.5) * cw).toFixed(1),
          cy: ((Math.floor(c / cols) + 0.5) * ch).toFixed(1),
          r: Math.max(2.2, rmax * Math.sqrt(w)).toFixed(2),
          fill: ramp(w)
        }, hot);
      }
      if (m.ring) handRing(svg, m.ring);
    }

    $$('.shot[data-m]').forEach(function (fig) {
      var m = moments[+fig.getAttribute('data-m')];
      var ph = $('.ph', fig);
      var kind = fig.getAttribute('data-kind');
      if (!m || !ph) return;
      if (kind === 'cue') cue(ph, m);
      else if (m[kind]) attention(ph, m, m[kind]);
    });
  })();

  /* ================================================================= reveal */
  (function () {
    var items = $$('.reveal');
    if (!('IntersectionObserver' in window) || reduced()) {
      items.forEach(function (n) { n.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (es) {
      for (var k = 0; k < es.length; k++) {
        if (es[k].isIntersecting) {
          es[k].target.classList.add('is-in');
          io.unobserve(es[k].target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (n) { io.observe(n); });
  })();
})();
