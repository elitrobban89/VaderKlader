/* Resultatet i 3D (Väder & Kläder)
 * (c) 2026 Robert Andersson Kopler. Alla rättigheter förbehållna.
 *
 * Pluginet visar vädret som textrader. Den här filen lägger en ny vy ovanpå: en 3D-scen med
 * vädret just nu (regn, snö, dimma, sol, natt), en figur som bär det AI:n råder till, mätvärden
 * som brickor, och timmar och dagar som går att jämföra med ögat. Siffrorna är pluginets egna:
 * de läses ur samma sparade svar (localStorage) som det själv visar. Saknas det står den gamla
 * vyn kvar. Utan WebGL visas allt utom själva 3D-figuren.
 */
(function () {
  'use strict';
  if (window.vkResultat) return;
  window.vkResultat = true;

  var SPARAT = 'vk_last_result';
  var lugnt = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function tal(x, d) { return Number(x).toFixed(d || 0).replace('.', ',').replace(/^-/, '−'); }

  // ─── Tolka svaret ──────────────────────────────────────────────────────────────
  function minuter(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function tolka(d) {
    var ikon = d.hourlyForecast && d.hourlyForecast[0] ? d.hourlyForecast[0].icon : '', txt = (d.precipitationDescription || '').toLowerCase(),
        nu = new Date(), m = nu.getHours() * 60 + nu.getMinutes(), upp = minuter(d.sunrise), ned = minuter(d.sunset),
        beskrivet = txt && !/ingen|okänd/.test(txt), v;
    // Det som faller just nu går före ikonen, som gäller om en timme
    if (beskrivet) v = /dimma/.test(txt) ? 'dimma' : /åska/.test(txt) ? 'aska' : /snö/.test(txt) ? 'sno' : 'regn';
    else if (d.precipitation > 0) v = d.temperature < 0 ? 'sno' : 'regn';
    else v = /🌫/.test(ikon) ? 'dimma' : /☀|🌞/.test(ikon) ? 'sol' : /🌤|⛅|🌥/.test(ikon) ? 'halvklart' : 'moln';
    return { vader: v, natt: upp != null && ned != null ? m < upp || m > ned : nu.getHours() < 7 || nu.getHours() > 20,
      text: { sol: 'Klart', halvklart: 'Halvklart', moln: 'Molnigt' }[v] || (beskrivet ? d.precipitationDescription : 'Nederbörd'),
      mangd: Math.min(1, (/kraftig/.test(txt) ? .8 : /lätt|dugg/.test(txt) ? .35 : .5) + (d.precipitation || 0) / 6), upp: upp, ned: ned, nu: m };
  }

  // Plaggen AI:n nämner. Hittas inget alls kläs figuren efter hur kallt det känns.
  var PLAGG = [
    ['mossa', /mössa|mössor/i, '🧢', 'Mössa'], ['halsduk', /halsduk|\bbuff\b/i, '🧣', 'Halsduk'], ['vantar', /handsk|vant(?:e|ar)/i, '🧤', 'Handskar'],
    ['tjock', /parkas|vinterjacka|dunjacka|täckjacka|vinterrock/i, '🧥', 'Varm jacka'], ['regn', /regnjacka|regnkläder|vattentät jacka|skaljacka/i, '🧥', 'Regnjacka'],
    ['underst', /underställ/i, '👖', 'Underställ'], ['troja', /stickad|fleece|ulltröja|hoodie|collegetröja|tjocktröja/i, '🧶', 'Varm tröja'],
    ['tshirt', /t-shirt|t-tröja|linne\b|kortärmad/i, '👕', 'T-shirt'], ['shorts', /shorts/i, '🩳', 'Shorts'],
    ['stovlar', /stövl|kängor|vinterskor|vattentäta/i, '🥾', 'Kängor'], ['solglasogon', /solglasögon/i, '🕶️', 'Solglasögon'], ['paraply', /paraply/i, '☂️', 'Paraply']
  ];
  // "Glöm inte paraply" är ett råd, "du behöver inte paraply" är ett nej
  function klader(d, v) {
    var rad = d.outfitSuggestion || '', o = {}, chips = [], k = d.feelsLike != null ? d.feelsLike : d.temperature;
    PLAGG.forEach(function (p) {
      if (!p[1].test(rad) || new RegExp('(?:(?:^|[^m]\\s)inte|ingen|inget|utan|hoppa över)\\s+(?:\\S+\\s+)?(?:' + p[1].source + ')', 'i').test(rad)) return;
      o[p[0]] = true; chips.push([p[2], p[3]]);
    });
    if (!chips.length) { o.tjock = k < 5; o.mossa = o.vantar = o.halsduk = k < 3; o.stovlar = k < 2; o.tshirt = k > 18; o.shorts = k > 22; }
    if (v.vader !== 'regn' && v.vader !== 'aska') o.paraply = false;          // inget uppfällt paraply i uppehåll
    if (d.windSpeed > 10) o.paraply = false;
    if (k < 10) o.tshirt = o.shorts = false;                                  // "t-shirt under tröjan" är ingen t-shirtdag
    if (v.natt) o.solglasogon = false;
    o.jacka = o.regn ? '#ffd54f' : o.tjock ? '#42a5f5' : o.tshirt ? '#f472b6' : '#4db6ac';
    return { o: o, chips: chips };
  }

  // ─── 3D-scenen ────────────────────────────────────────────────────────────────
  // mitt = ön mitt i bild (splashen) i stället för till höger om temperaturen
  function vaderscen(T, delar, d, v, plagg, fard, mitt) {
    var s = new T.Scene(), varld = new T.Group(), mat = delar.mat, lagg = delar.lagg, sno = v.vader === 'sno' || d.temperature < -3,
        vind = d.windSpeed || 0, rorliga = [];
    var dag = v.natt ? .42 : v.vader === 'sol' || v.vader === 'halvklart' ? 1 : .74;
    s.add(new T.HemisphereLight(v.natt ? '#8fa8e8' : '#e6f1ff', '#3b3a55', 2 * dag + .3));
    var sol = new T.DirectionalLight(v.natt ? '#b9ccff' : '#fff1d2', 3 * dag); sol.position.set(-2.5, 5, 5); s.add(sol);
    var kant = new T.DirectionalLight('#7cc4ff', 1); kant.position.set(4, 2, -3); s.add(kant);

    var fram = new T.DirectionalLight('#fff4e4', v.natt ? 1.5 : .7); fram.position.set(1, 1.2, 7); s.add(fram);

    // En rund bit av platsen
    var gras = mat(sno ? '#eef5ff' : d.temperature < 4 ? '#6f8f6a' : '#4a9d63', { r: 1 });
    lagg(varld, new T.CylinderGeometry(2.35, 2.2, .2, 48), gras, 0, -.1, 0);
    lagg(varld, new T.CylinderGeometry(2.2, 1.9, .24, 48), mat('#5b4a3d', { r: 1 }), 0, -.32, 0);
    lagg(varld, new T.BoxGeometry(4.1, .02, .78), mat(sno ? '#d4deec' : '#8d97a6', { r: 1 }), 0, .005, .5);
    function trad(x, z, h) {
      var g = new T.Group();
      lagg(g, new T.CylinderGeometry(.05, .075, .4, 8), mat('#6d4c33', { r: 1 }), 0, .2, 0);
      [[.42, .62, .66], [.33, .52, 1.02], [.22, .42, 1.36]].forEach(function (k) {
        lagg(g, new T.ConeGeometry(k[0], k[1], 10), mat('#2f7d4f', { r: 1 }), 0, k[2], 0);
        if (sno) lagg(g, new T.ConeGeometry(k[0] * .72, k[1] * .5, 10), mat('#ffffff', { r: 1 }), 0, k[2] + k[1] * .27, 0);
      });
      g.position.set(x, 0, z); g.scale.setScalar(h); varld.add(g);
      rorliga.push(function (t) { g.rotation.z = -Math.min(.16, vind * .011) * (1 + Math.sin(t * 2.1 + x * 3) * .6); });
    }
    trad(-1.45, -.95, 1); trad(1.6, -.75, .82); trad(.95, -1.5, 1.1);
    // Lyktan lyser när det är mörkt ute
    lagg(varld, new T.CylinderGeometry(.03, .045, 1.7, 8), mat('#39465c', { m: .5 }), -1.62, .85, .05);
    lagg(varld, new T.SphereGeometry(.12, 14, 10), v.natt ? mat('#fff3c4', { e: '#ffdf8a', ei: 2.4 }) : mat('#e8eef7'), -1.62, 1.75, .05);
    if (v.natt) { var lykta = new T.PointLight('#ffd68a', 9, 5); lykta.position.set(-1.5, 1.7, .4); varld.add(lykta); }

    // Färdmedlet står bakom figuren, planet flyger förbi
    var gar = fard === 'gång' || !delar.bygg[fard];
    if (!gar) {
      var f = delar.bygg[fard](window.vk3d.VAL[fard].f), fl = fard === 'flyg';
      f.g.scale.setScalar(fl ? .62 : fard === 'cykel' ? .95 : .92);
      f.g.position.set(fl ? 0 : fard === 'cykel' ? -.95 : -.15, fl ? 1.5 : 0, fl ? -1.1 : fard === 'cykel' ? .35 : -.45);
      varld.add(f.g);
      rorliga.push(function (t) { if (fl) { f.kor(t); f.g.position.x = Math.sin(t * .35) * .7; } });
    }
    var man = delar.person(Object.assign({ vaska: gar }, plagg));
    man.g.position.set(gar ? 0 : .75, .02, .55); if (!gar) man.g.rotation.y = -.75;
    varld.add(man.g);
    rorliga.push(function (t) { man.kor(gar ? t * .8 : t, !gar, vind); });

    // ── Himlen ──
    function plupp(farg, kraft) {
      var c = document.createElement('canvas'); c.width = c.height = 64;
      var x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, farg); r.addColorStop(kraft, farg); r.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64);
      return new T.CanvasTexture(c);
    }
    if (v.vader === 'sol' || v.vader === 'halvklart') {
      var klot = new T.Group(); klot.position.set(1.35, 1.95, -2.4); s.add(klot);
      lagg(klot, new T.SphereGeometry(v.natt ? .3 : .38, 28, 20), v.natt ? mat('#f3f1e4', { e: '#cfd6ee', ei: .55 }) : mat('#ffd54f', { e: '#ffb300', ei: 1.5 }));
      var gl = new T.Sprite(new T.SpriteMaterial({ map: plupp(v.natt ? 'rgba(190,205,255,.35)' : 'rgba(255,214,110,.55)', .05), transparent: true, depthWrite: false })); gl.scale.setScalar(v.natt ? 1.7 : 2.6); klot.add(gl);
      if (!v.natt) { var str = new T.Group(); for (var i = 0; i < 10; i++) { var a = i / 10 * Math.PI * 2; lagg(str, new T.BoxGeometry(.2, .035, .035), mat('#ffe082', { e: '#ffca28', ei: 1 }), Math.cos(a) * .62, Math.sin(a) * .62, 0, 0, 0, a); } klot.add(str); rorliga.push(function (t) { str.rotation.z = t * .25; }); }
    }
    var antal = { sol: 0, halvklart: 2, moln: 4, regn: 4, sno: 4, aska: 5, dimma: 2 }[v.vader],
        moln = mat(v.natt ? '#8c9abf' : v.vader === 'regn' ? '#a9b7cc' : v.vader === 'aska' ? '#6d7893' : '#ffffff', { r: 1 });
    [[-1.35, 1.85, -1.4, .85], [.35, 2.1, -1.7, 1], [1.7, 1.75, -1.1, .72], [-.45, 1.75, -.6, .66], [.95, 2, -.5, .64]].slice(0, antal).forEach(function (c, n) {
      var g = new T.Group();
      [[0, 0, .34], [.36, -.06, .26], [-.37, -.07, .25], [.12, .16, .25], [-.16, .12, .22]].forEach(function (k) { lagg(g, new T.SphereGeometry(k[2], 16, 12), moln, k[0], k[1], 0); });
      g.scale.setScalar(c[3]); g.position.set(c[0], c[1], c[2]); s.add(g);
      rorliga.push(function (t) { g.position.x = c[0] + Math.sin(t * (.12 + vind * .015) + n * 2) * (.18 + vind * .03); });
    });

    // ── Det som faller ──
    var faller = v.vader === 'regn' || v.vader === 'aska' ? 'regn' : v.vader === 'sno' ? 'sno' : null;
    if (faller) {
      var N = Math.round((faller === 'regn' ? 420 : 300) * v.mangd), B = 2.1, H = 2.75, lut = Math.min(.5, vind * .035), P = [], per = faller === 'regn' ? 6 : 3,
          buf = new Float32Array(N * per), geo = new T.BufferGeometry();
      for (var q = 0; q < N; q++) { var r = Math.sqrt(Math.random()) * B, w = Math.random() * Math.PI * 2; P.push([Math.cos(w) * r, Math.random() * H, Math.sin(w) * r * .9, .7 + Math.random() * .6]); }
      geo.setAttribute('position', new T.BufferAttribute(buf, 3));
      var nat = faller === 'regn' ? new T.LineSegments(geo, new T.LineBasicMaterial({ color: '#a8d4ff', transparent: true, opacity: .6 }))
        : new T.Points(geo, new T.PointsMaterial({ map: plupp('#ffffff', .4), size: .12, transparent: true, depthWrite: false }));
      nat.frustumCulled = false; varld.add(nat);
      var fart = faller === 'regn' ? 4.6 : .62;
      rorliga.push(function (t) {
        P.forEach(function (p, n) {
          var y = H - (((H - p[1]) + t * fart * p[3]) % H), ner = H - y, x = p[0] + lut * (ner - H / 2) * (faller === 'regn' ? 1 : 1.6), z = p[2];
          if (faller === 'sno') { x += Math.sin(t * 1.3 + n) * .09; z += Math.cos(t * 1.1 + n) * .07; buf[n * 3] = x; buf[n * 3 + 1] = y; buf[n * 3 + 2] = z; return; }
          var k = n * 6; buf[k] = x; buf[k + 1] = y; buf[k + 2] = z; buf[k + 3] = x - lut * .15; buf[k + 4] = y + .15; buf[k + 5] = z;
        });
        geo.attributes.position.needsUpdate = true;
      });
    }
    if (v.vader === 'aska' && !lugnt) {
      var blixt = new T.PointLight('#cfe0ff', 0, 14); blixt.position.set(0, 2.6, -.5); s.add(blixt);
      rorliga.push(function (t) { var p = t % 5.3; blixt.intensity = p < .08 || (p > .16 && p < .22) ? 34 : 0; });
    }
    if (v.vader === 'dimma') for (var m = 0; m < 6; m++) (function (n) {
      var sp = new T.Sprite(new T.SpriteMaterial({ map: plupp('rgba(225,234,246,.42)', .02), transparent: true, depthWrite: false }));
      sp.scale.set(3.4, 1.1, 1); s.add(sp);
      rorliga.push(function (t) { sp.position.set(Math.sin(t * .18 + n * 1.7) * 1.5, -.35 + n * .2, 1.1 - n * .38); });
    })(m);

    varld.position.y = -1.02; s.add(varld);
    var kam = new T.PerspectiveCamera(30, 1, .1, 40);
    return { scen: s, kam: kam, lx: 0, ly: 0, tx: 0, ty: 0, snurr: 0, skala: 1,
      rita: function (dt, t, b, h) {
        this.lx += (this.tx - this.lx) * Math.min(1, dt * 6); this.ly += (this.ty - this.ly) * Math.min(1, dt * 6);
        rorliga.forEach(function (r) { r(t); });
        varld.rotation.y = -.32 + Math.sin(t * .4) * .1 + this.lx * .6 + this.snurr; varld.scale.setScalar(this.skala);
        kam.aspect = b / h;
        kam.position.set(0, 1.35 - this.ly * .5, 9.3); kam.lookAt(0, .36, 0);
        if (mitt) {                                                             // backa tills hela ön ryms på bredden
          var av = Math.max(9, 4.9 / (2 * Math.tan(Math.PI / 12) * kam.aspect) + 2.2);
          kam.position.set(0, 1.5, av); kam.lookAt(0, .36, 0); kam.updateProjectionMatrix(); return;
        }
        // Platsen ligger till höger, temperaturen får plats till vänster
        kam.setViewOffset(b, h, -b * (b < 420 ? .17 : .2), 0, b, h);
        kam.updateProjectionMatrix();
      } };
  }

  window.vkVaderscen = vaderscen;                                             // splashen visar samma ö

  // ─── Markup ───────────────────────────────────────────────────────────────────
  var GRADER = { nord: 0, nordnordost: 22, nordost: 45, ostnordost: 67, ost: 90, 'öst': 90, ostsydost: 112, sydost: 135, sydsydost: 157, syd: 180, sydsydväst: 202,
    sydväst: 225, västsydväst: 247, 'väst': 270, västnordväst: 292, nordväst: 315, nordnordväst: 337 };
  function solbage(v, d) {
    if (v.upp == null || v.ned == null) return '';
    var p = Math.max(0, Math.min(1, (v.nu - v.upp) / (v.ned - v.upp))), a = Math.PI * (1 - p), x = 30 + 24 * Math.cos(a), y = 29 - 24 * Math.sin(a);
    return '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><path d="M6 29a24 24 0 0 1 48 0" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="2.5" stroke-dasharray="2 3.4" stroke-linecap="round"/>' +
      '<path d="M2 29h56" stroke="rgba(255,255,255,.3)" stroke-width="1.5"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="' + (v.natt ? '#7f8db3' : '#ffca28') + '"/></svg>' +
      '<b>' + esc(d.sunrise) + '–' + esc(d.sunset) + '</b><span>Sol upp och ned</span></div>';
  }
  function brickor(d, v) {
    var g = GRADER[(d.windDirection || '').toLowerCase()], fukt = Math.round(d.humidity);
    return '<div class="vkr-brickor">' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><circle cx="30" cy="16.5" r="14.5" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="2"/>' +
        (g == null ? '' : '<g class="vkr-pil" style="--g:' + ((g + 180) % 360) + 'deg"><path d="M30 5l5.6 13.4L30 15.6l-5.6 2.8z" fill="#7cc4ff"/><path d="M30 15.6V27" stroke="#7cc4ff" stroke-width="2.2" stroke-linecap="round"/></g>') + '</svg>' +
        '<b>' + tal(d.windSpeed, 1) + ' m/s</b><span>' + (d.windDirection ? 'Vind från ' + esc(d.windDirection.toLowerCase()) : 'Vind') + '</span></div>' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><defs><clipPath id="vkr-d"><path d="M30 2c6 8 10 12.500 10 18a10 10 0 0 1-20 0c0-5.500 4-10 10-18z"/></clipPath></defs>' +
        '<g clip-path="url(#vkr-d)"><rect x="18" y="0" width="24" height="33" fill="rgba(255,255,255,.14)"/><rect x="18" y="' + (30 - 27 * fukt / 100).toFixed(1) + '" width="24" height="33" fill="#4dd0e1"/></g></svg>' +
        '<b>' + fukt + ' %</b><span>Luftfuktighet</span></div>' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><path d="M20 19a7 7 0 0 1 1-14 9.500 9.500 0 0 1 18 1.800A6.200 6.200 0 0 1 39 19z" fill="' + (d.precipitation > 0 ? '#9fb4d0' : 'rgba(255,255,255,.28)') + '"/>' +
        (d.precipitation > 0 ? '<g class="vkr-droppar" stroke="#64b5f6" stroke-width="2.4" stroke-linecap="round"><path d="M23 23l-1.600 5"/><path d="M30 23l-1.600 5"/><path d="M37 23l-1.600 5"/></g>' : '') + '</svg>' +
        '<b>' + (d.precipitation > 0 ? tal(d.precipitation, 1) + ' mm' : 'Uppehåll') + '</b><span>' + (d.precipitation > 0 ? esc(d.precipitationDescription) : 'Nederbörd nu') + '</span></div>' +
      solbage(v, d) + '</div>';
  }
  function timmar(lista) {
    if (!lista || lista.length < 2) return '';
    var T = lista.map(function (h) { return h.temperature; }), lo = Math.min.apply(0, T), sp = Math.max(2, Math.max.apply(0, T) - lo), n = lista.length,
        p = T.map(function (t, i) { return [(i + .5) / n * 600, 46 - (t - lo) / sp * 32]; });
    var linje = p.map(function (q, i) { if (!i) return 'M' + q[0] + ' ' + q[1].toFixed(1); var f = p[i - 1], m = (f[0] + q[0]) / 2; return 'C' + m + ' ' + f[1].toFixed(1) + ' ' + m + ' ' + q[1].toFixed(1) + ' ' + q[0] + ' ' + q[1].toFixed(1); }).join('');
    return '<section class="vkr-ruta"><h4>Närmaste timmarna</h4><div class="vkr-timmar" style="--n:' + n + '">' +
      '<svg class="vkr-kurva" viewBox="0 0 600 60" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="vkr-g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ffca28" stop-opacity=".45"/><stop offset="1" stop-color="#ffca28" stop-opacity="0"/></linearGradient></defs>' +
        '<path d="' + linje + 'L' + p[n - 1][0] + ' 60L' + p[0][0] + ' 60Z" fill="url(#vkr-g)"/><path d="' + linje + '" fill="none" stroke="#ffca28" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg>' +
      lista.map(function (h, i) {
        return '<div class="vkr-timme" style="--i:' + i + '"><span class="vkr-om">+' + h.hoursFromNow + ' h</span><span class="vkr-ikon">' + esc(h.icon) + '</span><b>' + tal(h.temperature) + '°</b>' +
          '<span class="vkr-regn' + (h.precipitationProbability >= 10 ? '' : ' torr') + '"><i style="width:' + h.precipitationProbability + '%"></i></span><span class="vkr-pr">' + h.precipitationProbability + ' %</span></div>';
      }).join('') + '</div></section>';
  }
  function dagar(lista) {
    if (!lista || !lista.length) return '';
    var lo = Math.min.apply(0, lista.map(function (d) { return d.tempMin; })), sp = Math.max(1, Math.max.apply(0, lista.map(function (d) { return d.tempMax; })) - lo);
    return '<section class="vkr-ruta"><h4>Veckan</h4><div class="vkr-dagar">' + lista.map(function (d, i) {
      return '<div class="vkr-dag" style="--i:' + i + '"><b>' + esc(d.dayName) + '</b><span class="vkr-ikon">' + esc(d.icon) + '</span><span class="vkr-lag">' + tal(d.tempMin) + '°</span>' +
        '<span class="vkr-spann"><i style="left:' + ((d.tempMin - lo) / sp * 100).toFixed(0) + '%;right:' + (100 - (d.tempMax - lo) / sp * 100).toFixed(0) + '%"></i></span><span class="vkr-hog">' + tal(d.tempMax) + '°</span>' +
        '<span class="vkr-plagg">' + esc(d.outfit) + '</span></div>';
    }).join('') + '</div></section>';
  }

  function visa(res) {
    var sparat = null;
    try { sparat = JSON.parse(localStorage.getItem(SPARAT)); } catch (e) { /* privat läge */ }
    var d = sparat && sparat.data, temp = document.getElementById(res.id.replace('-result', '-temp'));
    // Samma svar som pluginet just visade? Annars får den gamla vyn stå kvar.
    if (!d || d.temperature == null || !temp || temp.textContent !== d.temperature.toFixed(1)) { res.classList.remove('vkr-pa'); return; }
    var v = tolka(d), k = klader(d, v), gammal = res.querySelector('.vkr'), efter = res.querySelector('.vkr-efter');
    if (gammal) gammal.remove();
    if (efter) efter.remove();

    var skillnad = d.feelsLike == null ? 0 : d.temperature - d.feelsLike, varning = d.forecastWarning ||
      (skillnad > 4 ? 'Vinden gör att det känns ' + Math.round(skillnad) + '° kallare. Klä dig varmare än termometern säger.' : '');
    var topp = document.createElement('div'); topp.className = 'vkr';
    topp.innerHTML = '<div class="vkr-hjalte" data-v="' + v.vader + '"' + (v.natt ? ' data-natt' : '') + '><span class="vkr-yta"></span><div class="vkr-matare"><span class="vkr-nu">Just nu hos dig</span>' +
      '<strong class="vkr-grad">' + tal(d.temperature) + '<i>°</i></strong><span class="vkr-lage">' + esc(v.text) + '</span>' +
      (d.feelsLike == null ? '' : '<span class="vkr-kanns">Känns som ' + tal(d.feelsLike) + '°</span>') + (d.uvIndex >= 3 ? '<span class="vkr-kanns">UV-index ' + tal(d.uvIndex) + '</span>' : '') + '</div></div>' +
      (varning ? '<p class="vkr-varning">⚠️ ' + esc(varning) + '</p>' : '') + brickor(d, v);
    res.insertBefore(topp, res.firstChild);

    var outfit = res.querySelector('.vk-outfit'), chips = outfit && outfit.querySelector('.vkr-chips');
    if (chips) chips.remove();
    if (outfit && k.chips.length) {
      chips = document.createElement('div'); chips.className = 'vkr-chips';
      chips.innerHTML = k.chips.map(function (c, i) { return '<span style="--i:' + i + '">' + c[0] + ' ' + c[1] + '</span>'; }).join('');
      outfit.insertBefore(chips, outfit.querySelector('.vk-outfit-text'));
    }
    efter = document.createElement('div'); efter.className = 'vkr-efter';
    efter.innerHTML = timmar(d.hourlyForecast) + dagar(d.dailyForecast);
    if (outfit) outfit.insertAdjacentElement('afterend', efter); else res.appendChild(efter);
    res.classList.add('vkr-pa');

    if (!window.vk3d) return;
    var hjalte = topp.querySelector('.vkr-hjalte'), yta = topp.querySelector('.vkr-yta');
    window.vk3d.ladda().then(function (T) {
      if (!hjalte.isConnected) return;
      var scen = vaderscen(T, window.vk3d.verkstad(T).delar, d, v, k.o, sparat.transport);
      window.vk3d.ritare(T, hjalte, [{ el: yta, scen: scen }]);
      requestAnimationFrame(function () { hjalte.classList.add('vkr-tand'); });
      if (!lugnt) hjalte.addEventListener('pointermove', function (e) {
        var b = hjalte.getBoundingClientRect(); scen.tx = (e.clientX - b.left) / b.width - .5; scen.ty = (e.clientY - b.top) / b.height - .5;
      });
      hjalte.addEventListener('pointerleave', function () { scen.tx = scen.ty = 0; });
    }).catch(function () { /* utan WebGL: siffrorna räcker */ });
  }

  function stil() {
    var s = document.createElement('style');
    s.textContent =
      '.vkr-pa .vk-now,.vkr-pa [id$="-daily-label"],.vkr-pa [id$="-daily-strip"]{display:none!important;}' +
      '.vkr-hjalte{position:relative;height:310px;border-radius:20px;overflow:hidden;color:#fff;border:1px solid rgba(255,255,255,.18);box-shadow:0 18px 40px rgba(4,12,28,.42);background:linear-gradient(180deg,#3d8fd9 0%,#7fc0ee 62%,#cfe8f7 100%);}' +
      '.vkr-hjalte[data-v=moln],.vkr-hjalte[data-v=dimma]{background:linear-gradient(180deg,#4d6b8d 0%,#7f9ab6 65%,#b3c4d4 100%);}' +
      '.vkr-hjalte[data-v=regn]{background:linear-gradient(180deg,#27405f 0%,#4a6a8d 65%,#7590ac 100%);}' +
      '.vkr-hjalte[data-v=aska]{background:linear-gradient(180deg,#1a2238 0%,#37456a 65%,#5a6a90 100%);}' +
      '.vkr-hjalte[data-v=sno]{background:linear-gradient(180deg,#5f7fa6 0%,#9db8d4 65%,#dfeaf5 100%);}' +
      '.vkr-hjalte[data-natt]{background:radial-gradient(1.5px 1.5px at 14% 20%,#fff,transparent),radial-gradient(1.5px 1.5px at 38% 9%,#dfe8ff,transparent),radial-gradient(1.5px 1.5px at 56% 24%,#fff,transparent),radial-gradient(1.5px 1.5px at 73% 8%,#fff,transparent),radial-gradient(1.5px 1.5px at 91% 27%,#dfe8ff,transparent),linear-gradient(180deg,#0a1330 0%,#1b2c5c 62%,#34497f 100%);}' +
      '.vkr-hjalte[data-natt][data-v=moln],.vkr-hjalte[data-natt][data-v=regn],.vkr-hjalte[data-natt][data-v=aska],.vkr-hjalte[data-natt][data-v=dimma],.vkr-hjalte[data-natt][data-v=sno]{background:linear-gradient(180deg,#0e1730 0%,#22335a 62%,#3b4f78 100%);}' +
      '.vkr-yta{position:absolute;inset:0;}.vkr-hjalte .vkf-duk{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .7s;z-index:1;}.vkr-tand .vkf-duk{opacity:1;}' +
      '.vkr-matare{position:absolute;left:20px;top:18px;z-index:2;display:flex;flex-direction:column;text-shadow:0 2px 12px rgba(6,18,40,.55);pointer-events:none;}' +
      '.vkr-nu{font-size:12.5px;font-weight:700;opacity:.92;}.vkr-grad{font-size:82px;line-height:.98;font-weight:800;letter-spacing:-4px;color:#fff;}.vkr-grad i{font-style:normal;font-weight:400;letter-spacing:0;}' +
      '.vkr-lage{font-size:19px;font-weight:800;margin-top:6px;}.vkr-kanns{font-size:14px;font-weight:600;margin-top:3px;}' +
      '.vkr-varning{margin:10px 0 0;padding:10px 14px;border-radius:12px;background:#4a3508;border:1px solid #a87a14;color:#ffe7a6;font-size:14px;line-height:1.5;}' +
      '.vkr-brickor{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0 14px;perspective:800px;}' +
      '.vkr-bricka{display:flex;flex-direction:column;align-items:center;text-align:center;padding:11px 6px 10px;border-radius:14px;color:#eaf4ff;background:linear-gradient(180deg,#1f4470,#122a48);border:1px solid rgba(125,190,255,.22);' +
        'box-shadow:0 3px 0 #0a1a30,0 10px 18px rgba(4,12,28,.3),inset 0 1px 0 rgba(255,255,255,.13);transition:transform .25s;}' +
      '.vkr-bricka:hover{transform:translateY(-3px) rotateX(9deg);}.vkr-bricka svg{width:60px;height:33px;margin-bottom:5px;}.vkr-bricka b{font-size:14px;white-space:nowrap;}.vkr-bricka span{font-size:11.5px;line-height:1.3;color:#b4d7f7;margin-top:2px;}' +
      '.vkr-pil{transform:rotate(var(--g));transform-origin:30px 16.5px;animation:vkr-pil 3.4s ease-in-out infinite;}@keyframes vkr-pil{0%,100%{transform:rotate(calc(var(--g) - 5deg));}50%{transform:rotate(calc(var(--g) + 5deg));}}' +
      '.vkr-droppar{animation:vkr-droppar 1s linear infinite;}@keyframes vkr-droppar{0%{transform:translateY(-3px);opacity:0;}40%{opacity:1;}100%{transform:translateY(3px);opacity:0;}}' +
      '.vkr-pa .vk-outfit{border-radius:18px;border:1px solid rgba(125,190,255,.22);box-shadow:0 14px 32px rgba(4,12,28,.35);}' +
      '.vkr-chips{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 12px;}.vkr-chips span{padding:6px 11px;border-radius:12px;font-size:13px;font-weight:700;color:#fff;background:linear-gradient(180deg,#2f6aa8,#1d4674);box-shadow:0 2px 0 #0d2542,inset 0 1px 0 rgba(255,255,255,.2);' +
        'animation:vkr-in .45s cubic-bezier(.2,.9,.3,1.2) backwards;animation-delay:calc(.25s + var(--i)*70ms);}' +
      '.vkr-ruta{margin-top:14px;padding:14px 14px 12px;border-radius:18px;color:#eaf4ff;background:linear-gradient(160deg,#17375c,#0e2039);border:1px solid rgba(125,190,255,.2);box-shadow:0 12px 28px rgba(4,12,28,.3);}' +
      '.vkr-ruta h4{margin:0 0 10px;font-size:15px;font-weight:800;color:#dcedff;}' +
      '.vkr-timmar{position:relative;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));}.vkr-kurva{position:absolute;left:0;top:50px;width:100%;height:44px;}' +
      '.vkr-timme{position:relative;display:flex;flex-direction:column;align-items:center;animation:vkr-in .45s cubic-bezier(.2,.9,.3,1.1) backwards;animation-delay:calc(var(--i)*60ms);}' +
      '.vkr-om{font-size:12px;color:#b4d7f7;}.vkr-ikon{font-size:22px;line-height:1.25;}.vkr-timme b{margin-top:48px;font-size:15px;}' +
      '.vkr-regn{width:70%;height:5px;margin-top:6px;border-radius:3px;background:rgba(255,255,255,.13);overflow:hidden;}.vkr-regn i{display:block;height:100%;border-radius:3px;background:#64b5f6;}.vkr-pr{font-size:11.5px;color:#b4d7f7;margin-top:3px;}' +
      '.vkr-dag{display:grid;grid-template-columns:66px 28px 30px minmax(50px,1fr) 30px minmax(0,1.35fr);align-items:center;gap:7px;padding:6px 0;font-size:14px;animation:vkr-in .4s ease-out backwards;animation-delay:calc(var(--i)*55ms);}' +
      '.vkr-dag+.vkr-dag{border-top:1px solid rgba(255,255,255,.08);}.vkr-dag .vkr-ikon{font-size:19px;}.vkr-lag{color:#b4d7f7;text-align:right;}.vkr-hog{font-weight:800;}' +
      '.vkr-spann{position:relative;height:6px;border-radius:3px;background:rgba(255,255,255,.12);}.vkr-spann i{position:absolute;top:0;bottom:0;min-width:6px;border-radius:3px;background:linear-gradient(90deg,#4fc3f7,#ffca28);}' +
      '.vkr-plagg{font-size:12px;line-height:1.3;color:#cfe4f8;}' +
      '.vkr-pa button[onclick*="_reset"],.vkr-pa button[onclick*="_refresh"],.vkr-pa button[onclick*="_share"]{padding:11px 16px!important;border-radius:12px!important;font-weight:700!important;border:none!important;color:#eaf4ff!important;' +
        'background:linear-gradient(180deg,#27568c,#17365b)!important;box-shadow:0 3px 0 #0a1a30,0 8px 16px rgba(4,12,28,.25);transition:transform .12s,box-shadow .12s;}' +
      '.vkr-pa button[onclick*="_reset"]{background:linear-gradient(180deg,#ffd54f,#ffa726)!important;color:#2b1a00!important;box-shadow:0 3px 0 #a86400,0 8px 16px rgba(4,12,28,.25);}' +
      '.vkr-pa button[onclick*="_re"]:active,.vkr-pa button[onclick*="_share"]:active{transform:translateY(3px);box-shadow:none;}' +
      '@keyframes vkr-in{from{opacity:0;transform:translateY(12px) scale(.95);}}' +
      '@media(max-width:430px){.vkr-hjalte{height:290px;}.vkr-matare{left:15px;top:15px;}.vkr-grad{font-size:66px;letter-spacing:-3px;}.vkr-lage{font-size:17px;}.vkr-brickor{grid-template-columns:repeat(2,minmax(0,1fr));}' +
        '.vkr-dag{grid-template-columns:62px 26px 28px minmax(40px,1fr) 28px;row-gap:1px;}.vkr-plagg{grid-column:2/-1;}}' +
      '@media(prefers-reduced-motion:reduce){.vkr *,.vkr-efter *,.vkr-chips span{animation:none!important;transition:none!important;}}';
    document.head.appendChild(s);
  }

  function boot() {
    var rutor = document.querySelectorAll('[id^="vk_"][id$="-result"]');
    if (!rutor.length || !window.MutationObserver) return;
    stil();
    rutor.forEach(function (res) {
      var syntes = false;
      function kolla() { var syns = res.style.display !== 'none'; if (syns && !syntes) visa(res); syntes = syns; }
      new MutationObserver(kolla).observe(res, { attributes: true, attributeFilter: ['style'] });
      kolla();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
