/*!
 * Alter Ego — Transición "Mariposa" (inicio → test)
 * ---------------------------------------------------------------------------
 * Un único módulo, cargado por index.html y test.html.
 *
 *  INDEX  → AlterTransition.play(url)
 *           Una mariposa holográfica (SVG) aparece, despliega las alas y crece.
 *           Su silueta es la MÁSCARA que revela el fondo claro del test sobre el
 *           negro del inicio. Cuando la máscara cubre el viewport, se navega.
 *
 *  TEST   → AlterTransition.arrive(callback)
 *           Llega ya sobre el fondo claro. La mariposa se "disuelve" en
 *           partículas luminosas y deja visible la interfaz del test.
 *
 * Seguridad:
 *  - Si falta GSAP, hay movimiento reducido o algo falla → navegación normal.
 *  - Un watchdog garantiza que la navegación ocurra aunque la animación se trabe.
 *  - El <a href> sigue funcionando sin JS.
 * ------------------------------------------------------------------------ */
(function (global) {
  'use strict';

  /* ======================================================================
   * 0. CONFIGURACIÓN
   * ==================================================================== */
  var LIGHT = '#F8F7F5';          // = --bg del test en su estado "lienzo en blanco"
  var KEY = 'ae:arrive';          // marca en sessionStorage: "vengo de la transición"
  var R_IN = 26.5;                // radio (en unidades de mariposa) 100% cubierto alrededor del origen
  var ORIGIN_Y = 3;               // punto de expansión: centro del "manto" donde se funden las alas
  var HALF_SPAN = 120;            // semi-envergadura de la mariposa en unidades

  function mq(q) { try { return !!(global.matchMedia && global.matchMedia(q).matches); } catch (e) { return false; } }
  function isReduced() { return mq('(prefers-reduced-motion: reduce)'); }
  function isMobile() { return mq('(max-width: 768px)') || mq('(pointer: coarse)'); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ss(x, a, b) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }   // smoothstep
  function rand(a, b) { return a + Math.random() * (b - a); }
  function hash(i, k) { var x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }

  /* ======================================================================
   * 1. GEOMETRÍA DE LA MARIPOSA (fuente única de verdad)
   *    Mitad derecha en coordenadas ±120 × ±110. La izquierda se espeja.
   *    Las alas arrancan en el eje (x = 0) para fundirse en un "manto" central:
   *    eso garantiza que, al escalar, la máscara cubra TODO el viewport.
   * ==================================================================== */
  var WING = {
    fore: { m: [0, -26], c: [[10, -44, 40, -82, 92, -100], [108, -105, 120, -98, 116, -84], [110, -60, 90, -30, 62, -12], [44, -2, 22, 4, 0, 6]] },
    hind: { m: [0, 2],   c: [[26, -2, 58, 4, 78, 22], [94, 36, 96, 58, 86, 74], [82, 82, 78, 96, 70, 112], [64, 100, 52, 92, 42, 84], [22, 70, 6, 46, 0, 30]] }
  };
  // Nervaduras: raíz + puntos [segmento, t] sobre el borde del ala
  var VEIN = {
    fore: { root: [0, -6],  ends: [[0, .45], [0, .82], [1, .55], [2, .18], [2, .5], [2, .8]] },
    hind: { root: [0, 12],  ends: [[0, .7], [1, .25], [1, .7], [2, .5], [3, .45]] }
  };

  function dOf(w) {
    var d = 'M' + w.m.join(' ');
    w.c.forEach(function (s) { d += ' C' + s.join(' '); });
    return d + ' Z';
  }
  function bez(p0, s, t) {
    var u = 1 - t;
    return [u * u * u * p0[0] + 3 * u * u * t * s[0] + 3 * u * t * t * s[2] + t * t * t * s[4],
            u * u * u * p0[1] + 3 * u * u * t * s[1] + 3 * u * t * t * s[3] + t * t * t * s[5]];
  }
  function qbez(a, c, b, t) {
    var u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
  }
  function segStart(w, i) { return i === 0 ? w.m : [w.c[i - 1][4], w.c[i - 1][5]]; }
  function pointAt(w, seg, t) { return bez(segStart(w, seg), w.c[seg], t); }
  function flatten(w, n) {
    var pts = [];
    w.c.forEach(function (s, i) { for (var k = 0; k < n; k++) pts.push(bez(segStart(w, i), s, k / n)); });
    return pts;
  }
  function inPoly(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  /* Partes decorativas de un ala: nervaduras (curvas) + facetas (triángulos "low-poly") */
  function wingParts(name) {
    var w = WING[name], v = VEIN[name], root = v.root;
    var ends = v.ends.map(function (e) { return pointAt(w, e[0], e[1]); });
    var veins = '', mids = [];
    ends.forEach(function (p, i) {
      var dx = p[0] - root[0], dy = p[1] - root[1], l = Math.hypot(dx, dy) || 1, bow = (i % 2 ? 1 : -1) * l * .08;
      var c = [(root[0] + p[0]) / 2 - dy / l * bow, (root[1] + p[1]) / 2 + dx / l * bow];
      mids.push(qbez(root, c, p, .55));
      veins += '<path d="M' + root[0] + ' ' + root[1] + ' Q' + c[0].toFixed(1) + ' ' + c[1].toFixed(1) + ' ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1) + '"/>';
    });
    var facets = '';
    for (var i = 0; i < ends.length - 1; i++) {
      [[root, mids[i], mids[i + 1]], [mids[i], mids[i + 1], ends[i + 1]], [mids[i], ends[i], ends[i + 1]]].forEach(function (t, k) {
        facets += '<polygon points="' + t.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') +
                  '" fill="' + ((i + k) % 2 ? '#c9f1ff' : '#ffd6f6') + '" fill-opacity="' + (.07 + .3 * hash(i, k)).toFixed(3) + '"/>';
      });
    }
    return { veins: veins, facets: facets };
  }

  /* ======================================================================
   * 2. MOTOR DE PARTÍCULAS (canvas 2D, compartido por inicio y test)
   * ==================================================================== */
  function makeEngine(z) {
    var cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:' + z;
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    var list = [], dpr = 1, W = 0, H = 0, max = isMobile() ? 320 : 640;

    function resize() {
      dpr = Math.min(global.devicePixelRatio || 1, isMobile() ? 1.5 : 2);
      W = global.innerWidth; H = global.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    }
    resize();
    global.addEventListener('resize', resize);

    return {
      canvas: cv,
      size: function () { return [W, H]; },
      add: function (p) {
        if (list.length >= max) list.shift();
        p.age = 0; p.hold = p.hold || 0; p.fin = p.fin || .2;
        list.push(p);
      },
      update: function (dt) {
        for (var i = list.length - 1; i >= 0; i--) {
          var p = list[i];
          p.age += dt;
          if (p.age > p.hold) {
            p.vx += Math.sin(p.age * 2.1 + p.h) * 9 * dt;
            p.vy += Math.cos(p.age * 1.7 + p.h) * 9 * dt - 6 * dt;     // deriva suave hacia arriba
            p.vx *= .992; p.vy *= .992;
            p.x += p.vx * dt; p.y += p.vy * dt;
            if (p.age - p.hold > p.life) list.splice(i, 1);
          }
        }
      },
      // light: 0 = sobre negro (aditivo, brillos) · 1 = sobre claro (colores saturados)
      draw: function (light, halo) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = light < .5 ? 'lighter' : 'source-over';
        if (halo) halo(ctx, light);
        for (var i = 0; i < list.length; i++) {
          var p = list[i], a = Math.min(1, p.age / p.fin);
          if (p.age > p.hold) { var k = (p.age - p.hold) / p.life; a *= (1 - k) * (1 - k); }
          if (a < .01) continue;
          var tw = .75 + .25 * Math.sin(p.age * 9 + p.h);                 // titileo
          var col = light < .5 ? 'hsla(' + p.h + ',100%,72%,' : 'hsla(' + p.h + ',88%,58%,';
          ctx.fillStyle = col + (a * .16 * tw).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.4, 0, 6.2832); ctx.fill();   // halo
          ctx.fillStyle = col + (a * tw).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();         // núcleo
        }
      },
      destroy: function () {
        global.removeEventListener('resize', resize);
        if (cv.parentNode) cv.parentNode.removeChild(cv);
      }
    };
  }
  function iridescentHue() { return (190 + Math.random() * 150) % 360; }   // cian → violeta → magenta

  /* ======================================================================
   * 3. INDEX — secuencia principal
   * ==================================================================== */
  var running = false, active = null;

  function play(url) {
    if (running) return;
    running = true;
    var navigated = false;

    function go(withFlag) {
      if (navigated) return;
      navigated = true;
      if (withFlag) { try { global.sessionStorage.setItem(KEY, String(Date.now())); } catch (e) {} }
      global.location.href = url;
    }

    // Sin GSAP o con movimiento reducido: navegación directa, sin transición
    if (isReduced() || !global.gsap) { go(false); return; }

    // Watchdog: pase lo que pase, la navegación no queda bloqueada
    var watchdog = setTimeout(function () { go(true); }, 9000);

    try {
      active = build(function () { clearTimeout(watchdog); setTimeout(function () { go(true); }, 160); });
    } catch (err) {
      clearTimeout(watchdog);
      try { console.warn('[AlterTransition] falló, navegación normal:', err); } catch (e) {}
      cleanup();
      go(false);
    }
  }

  function build(onDone) {
    var gsap = global.gsap;
    var mobile = isMobile();
    var W, H, cx, cy, s0, ratio;

    /* --- DOM --------------------------------------------------------------- */
    var host = document.createElement('div');
    host.id = 'ae-transition';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:2147483000;pointer-events:auto;overflow:hidden;touch-action:none;';
    var sr = document.createElement('div');                                  // aviso accesible
    sr.setAttribute('role', 'status');
    sr.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);';
    sr.textContent = 'Iniciando la experiencia…';

    var fore = dOf(WING.fore), hind = dOf(WING.hind), F = wingParts('fore'), Hd = wingParts('hind');

    var wingSvg =
      '<g class="ae-fill">' +
        '<path d="' + fore + '" fill="url(#aeGrad)" fill-opacity=".74"/><path d="' + hind + '" fill="url(#aeGrad)" fill-opacity=".74"/>' +
        '<path d="' + fore + '" fill="url(#aeSheen)"/><path d="' + hind + '" fill="url(#aeSheen)"/>' +
      '</g>' +
      '<g class="ae-facets"><g clip-path="url(#aeClipF)">' + F.facets + '</g><g clip-path="url(#aeClipH)">' + Hd.facets + '</g></g>' +
      '<g class="ae-veins" fill="none" stroke="#fff" stroke-width=".9" stroke-opacity=".75" stroke-linecap="round">' + F.veins + Hd.veins + '</g>' +
      '<g class="ae-rim" fill="none" stroke-linejoin="round">' +
        [fore, hind].map(function (d) {
          return '<path d="' + d + '" stroke="url(#aeRim)" stroke-width="11" stroke-opacity=".09"/>' +
                 '<path d="' + d + '" stroke="url(#aeRim)" stroke-width="5" stroke-opacity=".2"/>' +
                 '<path d="' + d + '" stroke="url(#aeRim)" stroke-width="1.5" stroke-opacity=".95"/>';
        }).join('') +
      '</g>';

    var maskWing = '<path d="' + fore + '" fill="#fff"/><path d="' + hind + '" fill="#fff"/>';

    var svgMarkup =
      '<style>#ae-transition path,#ae-transition line{vector-effect:non-scaling-stroke}</style>' +
      '<svg id="aeSvg" xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:0;top:0;display:block" role="presentation">' +
        '<defs>' +
          '<linearGradient id="aeGrad" gradientUnits="userSpaceOnUse" x1="-10" y1="-100" x2="130" y2="110">' +
            '<stop offset="0" stop-color="#2fe3ff"/><stop offset=".32" stop-color="#6b5cff"/><stop offset=".62" stop-color="#ff3fc8"/>' +
            '<stop offset=".86" stop-color="#ffb04a"/><stop offset="1" stop-color="#4dffc4"/>' +
          '</linearGradient>' +
          '<linearGradient id="aeSheen" gradientUnits="userSpaceOnUse" x1="-30" y1="0" x2="30" y2="0">' +
            '<stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
          '</linearGradient>' +
          '<linearGradient id="aeRim" gradientUnits="userSpaceOnUse" x1="0" y1="-100" x2="120" y2="110">' +
            '<stop offset="0" stop-color="#9ff3ff"/><stop offset=".4" stop-color="#ffffff"/><stop offset=".7" stop-color="#ff9be6"/><stop offset="1" stop-color="#ffe3a0"/>' +
          '</linearGradient>' +
          '<linearGradient id="aeBodyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#b9a8ff"/></linearGradient>' +
          '<clipPath id="aeClipF"><path d="' + fore + '"/></clipPath>' +
          '<clipPath id="aeClipH"><path d="' + hind + '"/></clipPath>' +
          // Máscara: la silueta de la mariposa (alas + manto central + cuerpo)
          '<mask id="aeMask" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">' +
            '<g id="aeMaskRoot">' +
              '<g class="aeMW" data-sx="1">' + maskWing + '</g>' +
              '<g class="aeMW" data-sx="-1">' + maskWing + '</g>' +
              '<rect x="-5" y="-27" width="10" height="58" fill="#fff"/>' +
              '<ellipse cx="0" cy="-4" rx="4.4" ry="17" fill="#fff"/>' +
            '</g>' +
            '<rect id="aeMaskFull" x="0" y="0" width="100" height="100" fill="#fff" opacity="0"/>' +
          '</mask>' +
        '</defs>' +
        // Capa clara (fondo del test) revelada por la máscara
        '<rect id="aeLight" x="0" y="0" width="100" height="100" fill="' + LIGHT + '" mask="url(#aeMask)" opacity="0"/>' +
        // La mariposa visible
        '<g id="aeRoot" opacity="0">' +
          '<g class="ae-body">' +
            '<path d="M-3.6 10 C-3.2 28 -2 46 0 64 C2 46 3.2 28 3.6 10 Z" fill="url(#aeBodyG)"/>' +
            '<ellipse cx="0" cy="-4" rx="4.4" ry="17" fill="url(#aeBodyG)"/>' +
            '<circle cx="0" cy="-24" r="3.8" fill="#fff" fill-opacity=".92"/>' +
            '<path d="M-1.6 -27 C-6 -50 -20 -70 -34 -80 M1.6 -27 C6 -50 20 -70 34 -80" fill="none" stroke="#e8f6ff" stroke-width="1" stroke-opacity=".85"/>' +
            '<circle cx="-34" cy="-80" r="1.5" fill="#fff"/><circle cx="34" cy="-80" r="1.5" fill="#fff"/>' +
          '</g>' +
          '<g class="aeW" data-sx="1">' + wingSvg + '</g>' +
          '<g class="aeW" data-sx="-1">' + wingSvg + '</g>' +
        '</g>' +
        '<g id="aeHud" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="' + (mobile ? 8 : 9) + '" fill="#fff" opacity="0"></g>' +
      '</svg>';

    host.innerHTML = svgMarkup;
    host.appendChild(sr);
    document.body.appendChild(host);

    var svg = host.querySelector('#aeSvg');
    var $root = host.querySelector('#aeRoot'), $maskRoot = host.querySelector('#aeMaskRoot');
    var $light = host.querySelector('#aeLight'), $full = host.querySelector('#aeMaskFull'), $mask = host.querySelector('#aeMask');
    var $hud = host.querySelector('#aeHud');
    var $wings = [].slice.call(host.querySelectorAll('.aeW')), $mw = [].slice.call(host.querySelectorAll('.aeMW'));
    function all(sel) { return [].slice.call($root.querySelectorAll(sel)); }
    var $fill = all('.ae-fill'), $facets = all('.ae-facets'), $veins = all('.ae-veins'), $rim = all('.ae-rim'), $body = all('.ae-body');
    var $grad = host.querySelector('#aeGrad'), $sheen = host.querySelector('#aeSheen');

    // HUD estilo "tracking" (coordenadas vivas junto a la mariposa)
    var HUD = [
      { p: [116, -84], sx: 1 }, { p: [92, -100], sx: -1 }, { p: [86, 74], sx: 1 }, { p: [70, 112], sx: -1 }, { p: [0, -26], sx: 1 }
    ].slice(0, mobile ? 3 : 5).map(function (h) {
      var g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.innerHTML = '<rect x="-3" y="-3" width="6" height="6" fill="none" stroke="#fff" stroke-opacity=".8"/>' +
                    '<text x="' + (h.sx > 0 ? 10 : -10) + '" y="3" text-anchor="' + (h.sx > 0 ? 'start' : 'end') + '" fill-opacity=".8"></text>';
      $hud.appendChild(g);
      h.g = g; h.t = g.querySelector('text');
      return h;
    });

    var eng = makeEngine(2147483001);

    /* --- Layout ------------------------------------------------------------ */
    function layout() {
      W = global.innerWidth; H = global.innerHeight; cx = W / 2; cy = H / 2;
      var half = Math.min(W * .42, H * .4, 380);
      s0 = half / HALF_SPAN;
      ratio = Math.max(2, (Math.hypot(W, H) / 2 / R_IN * 1.06) / s0);       // escala final: cubre la diagonal
      svg.setAttribute('width', W); svg.setAttribute('height', H);
      $mask.setAttribute('width', W); $mask.setAttribute('height', H);
      $light.setAttribute('width', W); $light.setAttribute('height', H);
      $full.setAttribute('width', W); $full.setAttribute('height', H);
    }
    layout();
    global.addEventListener('resize', layout);

    /* --- Estado animable (GSAP tweenea S, render() lo pinta) ---------------- */
    var S = { appear: 0, sz: s0 * .7, u: .03, flap: 0, p: 0, emit: 0, hud: 0, full: 0 };
    var acc = 0;

    function render(time) {
      var ue = Math.max(.025, S.u * (1 - S.flap));
      var s = S.sz * Math.pow(ratio, S.p);
      var T = 'translate(' + cx + ' ' + cy + ') scale(' + s.toFixed(4) + ') translate(0 ' + (-ORIGIN_Y) + ')';
      $root.setAttribute('transform', T);
      $maskRoot.setAttribute('transform', T);
      $wings.forEach(function (w) { w.setAttribute('transform', 'scale(' + (w.getAttribute('data-sx') * ue).toFixed(4) + ' 1)'); });
      $mw.forEach(function (w) { w.setAttribute('transform', 'scale(' + (w.getAttribute('data-sx') * ue).toFixed(4) + ' 1)'); });

      var p = S.p;
      $root.setAttribute('opacity', S.appear.toFixed(3));
      $light.setAttribute('opacity', ss(p, .03, .45).toFixed(3));             // el interior pasa de iridiscente a claro
      $full.setAttribute('opacity', S.full.toFixed(3));                       // red de seguridad: cobertura total
      setOp($fill, 1 - ss(p, .12, .62));
      setOp($facets, .95 * (1 - ss(p, .35, .8)));
      setOp($veins, 1 - ss(p, .72, .98));
      setOp($rim, 1 - ss(p, .8, .99));
      setOp($body, 1 - ss(p, .05, .3));

      // Iridiscencia viva: gira el gradiente y barre un destello
      $grad.setAttribute('gradientTransform', 'rotate(' + ((time * 26) % 360).toFixed(1) + ' 60 5)');
      $sheen.setAttribute('gradientTransform', 'translate(' + (((time * 55) % 260) - 70).toFixed(1) + ' 0) rotate(25)');

      // HUD
      var hudA = S.hud * (1 - ss(p, 0, .15));
      $hud.setAttribute('opacity', hudA.toFixed(3));
      if (hudA > .01) HUD.forEach(function (h) {
        var x = cx + h.sx * h.p[0] * ue * s, y = cy + (h.p[1] - ORIGIN_Y) * s;
        h.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')');
        h.t.textContent = 'x: ' + Math.round(x) + '  y: ' + Math.round(y);
      });
      return { s: s, ue: ue };
    }
    function setOp(nodes, v) { var o = v.toFixed(3); for (var i = 0; i < nodes.length; i++) nodes[i].setAttribute('opacity', o); }

    function emitN(n, s, ue) {
      for (var i = 0; i < n; i++) {
        var w = Math.random() < .55 ? WING.fore : WING.hind;
        var seg = (Math.random() * w.c.length) | 0, pt = pointAt(w, seg, Math.random());
        var sx = Math.random() < .5 ? 1 : -1;
        var x = cx + sx * pt[0] * ue * s, y = cy + (pt[1] - ORIGIN_Y) * s;
        if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;       // fuera de pantalla: no gastar partículas
        var dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1, sp = rand(20, 70);
        eng.add({ x: x, y: y, vx: dx / d * sp + rand(-10, 10), vy: dy / d * sp + rand(-10, 10), life: rand(1, 2.1), r: rand(.6, 1.9), h: iridescentHue(), fin: .15 });
      }
    }

    function halo(ctx) {
      var a = S.appear * (1 - ss(S.p, .45, .9));
      if (a < .01) return;
      var s = S.sz * Math.pow(ratio, S.p), R = Math.min(s * 150, Math.max(W, H) * 1.1);
      var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      g.addColorStop(0, 'rgba(120,200,255,' + (.26 * a).toFixed(3) + ')');
      g.addColorStop(.45, 'rgba(150,100,255,' + (.14 * a).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,90,200,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    function tick(time, dtMs) {
      var dt = Math.min(.05, (dtMs || 16) / 1000);
      var r = render(time);
      if (S.emit > 0) { acc += S.emit * dt; var n = acc | 0; acc -= n; emitN(n, r.s, r.ue); }
      eng.update(dt);
      eng.draw(ss(S.p, .25, .75), halo);
    }
    gsap.ticker.add(tick);
    render(0);

    /* --- Línea de tiempo --------------------------------------------------- */
    // Ocultar la UI del inicio (las estrellas quedan: la máscara las cubre al expandirse)
    var ui = ['.icon-nav', '#logo', '#discoverBtn', '.intro-container'].map(function (q) { return document.querySelector(q); }).filter(Boolean);
    if (ui.length) gsap.to(ui, { opacity: 0, duration: .6, ease: 'power2.out', overwrite: 'auto' });

    var rate = mobile ? 60 : 110;
    var tl = gsap.timeline({ defaults: { overwrite: false }, onComplete: onDone });
    tl.to(S, { appear: 1, duration: .9, ease: 'power2.out' }, .2)               // 1. aparece, holográfica, en el centro
      .to(S, { sz: s0, duration: 2.0, ease: 'power2.out' }, .2)
      .to(S, { u: 1, duration: 1.5, ease: 'power3.out' }, .6)                   // 2. despliega las alas
      .to(S, { hud: 1, duration: .5, ease: 'none' }, 1.1)
      .to(S, { emit: rate, duration: .6, ease: 'none' }, 1.0)
      .to(S, { flap: .2, duration: .3, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 1.9)   // aleteo
      .to(S, { p: 1, duration: 2.6, ease: 'power2.in' }, 2.1)                   // 3-5. expansión: la silueta se vuelve máscara
      .to(S, { emit: 0, duration: .4, ease: 'none' }, 4.2)
      .to(S, { full: 1, duration: .1, ease: 'none' }, 4.62);                    // cobertura total garantizada

    return { host: host, eng: eng, tick: tick, tl: tl, onResize: layout };
  }

  function cleanup() {
    if (!active) return;
    try { global.gsap.ticker.remove(active.tick); } catch (e) {}
    try { active.tl.kill(); } catch (e) {}
    try { global.removeEventListener('resize', active.onResize); } catch (e) {}
    try { active.eng.destroy(); } catch (e) {}
    if (active.host && active.host.parentNode) active.host.parentNode.removeChild(active.host);
    active = null;
  }

  /* Volver con "atrás" (bfcache) no debe dejar la pantalla tapada */
  function reset() {
    cleanup();
    running = false;
    var gsap = global.gsap;
    ['.icon-nav', '#logo', '#discoverBtn'].forEach(function (q) {
      var el = document.querySelector(q);
      if (el && gsap) gsap.set(el, { opacity: 1, clearProps: 'opacity' });
    });
  }

  /* ======================================================================
   * 4. TEST — llegada: la mariposa se disuelve en partículas
   * ==================================================================== */
  function unhide() {
    var h = document.documentElement;
    if (!h.classList.contains('ae-arriving')) return;
    var nav = document.querySelector('.nav');
    h.classList.remove('ae-arriving');
    if (nav && global.gsap) global.gsap.fromTo(nav, { opacity: 0 }, { opacity: 1, duration: 1.2, ease: 'power2.out', clearProps: 'opacity' });
  }

  function arrive(cb) {
    var called = false;
    function done() { if (called) return; called = true; try { cb(); } catch (e) { try { console.error(e); } catch (_) {} } }

    var t = 0;
    try { t = +global.sessionStorage.getItem(KEY) || 0; global.sessionStorage.removeItem(KEY); } catch (e) {}
    var arriving = t && (Date.now() - t) < 20000 && !isReduced() && global.gsap;

    if (!arriving) { unhide(); done(); return false; }

    setTimeout(function () { unhide(); done(); }, 3500);                       // failsafe: la UI siempre aparece
    try { dissolve(done); } catch (err) { try { console.warn('[AlterTransition]', err); } catch (e) {} unhide(); done(); }
    return true;
  }

  function dissolve(done) {
    var gsap = global.gsap, mobile = isMobile();
    var W = global.innerWidth, H = global.innerHeight, cx = W / 2, cy = H / 2;
    var s = Math.min(W * .42, H * .4, 380) / HALF_SPAN;
    var eng = makeEngine(2147483001);

    // Muestreo de la silueta: contorno + relleno de ambas alas
    var polys = [flatten(WING.fore, 16), flatten(WING.hind, 16)];
    var count = mobile ? 300 : 620, pts = [], guard = 0;
    while (pts.length < count && guard++ < count * 40) {
      var onEdge = Math.random() < .4, p;
      if (onEdge) {
        var w = Math.random() < .55 ? WING.fore : WING.hind, seg = (Math.random() * w.c.length) | 0;
        p = pointAt(w, seg, Math.random());
      } else {
        var q = polys[Math.random() < .5 ? 0 : 1];
        p = [rand(0, 120), rand(-105, 112)];
        if (!inPoly(p, q)) continue;
      }
      pts.push([p[0] * (Math.random() < .5 ? 1 : -1), p[1]]);
    }

    var rmax = Math.hypot(120, 110);
    pts.forEach(function (p) {
      var x = cx + p[0] * s, y = cy + (p[1] - ORIGIN_Y) * s;
      var dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1, r = d / (rmax * s), sp = rand(14, 60);
      eng.add({
        x: x, y: y, vx: dx / d * sp + rand(-8, 8), vy: dy / d * sp - rand(8, 26),
        hold: .3 + r * .7 + rand(0, .15),              // se disuelve desde el centro hacia las puntas
        fin: .28, life: rand(1.2, 2.3), r: rand(.9, 2.5), h: iridescentHue()
      });
    });

    function tick(time, dtMs) { eng.update(Math.min(.05, (dtMs || 16) / 1000)); eng.draw(1, null); }
    gsap.ticker.add(tick);

    // Mientras la mariposa se desintegra, aparece la interfaz del test
    gsap.delayedCall(1.0, function () { unhide(); done(); });
    function end() { try { gsap.ticker.remove(tick); } catch (e) {} eng.destroy(); }
    gsap.delayedCall(3.4, end);
    setTimeout(end, 6000);                                                     // por si la pestaña estaba en segundo plano
  }

  /* ======================================================================
   * 5. ENGANCHE DE LINKS Y API
   * ==================================================================== */
  function hook() {
    [].slice.call(document.querySelectorAll('a[href$="test.html"]')).forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (a.target && a.target !== '_self') return;
        if (!global.gsap) return;                                              // sin GSAP: enlace normal
        e.preventDefault();
        play(a.href);
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hook); else hook();
  global.addEventListener('pageshow', function (e) { if (e.persisted) reset(); });

  global.AlterTransition = { play: play, arrive: arrive, reset: reset };
})(window);
