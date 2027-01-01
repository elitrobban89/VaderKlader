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
  function tal(x, d) { return Number(x).toFixed(d || 0).replace('.', ',').replace(/^-(?=.*[1-9])/, '−').replace('-', ''); }

  // ─── Tolka svaret ──────────────────────────────────────────────────────────────
  function minuter(t) { var m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }
  function arNatt(polar, upp, ned, m) {
    return polar ? polar === 'natt' : upp != null && ned != null ? m < upp || m > ned : m < 420 || m >= 1260;
  }
  function tolka(d) {
    var ikon = d.hourlyForecast && d.hourlyForecast[0] ? d.hourlyForecast[0].icon : '', txt = (d.precipitationDescription || '').toLowerCase(),
        nu = new Date(), m = nu.getHours() * 60 + nu.getMinutes(), upp = minuter(d.sunrise), ned = minuter(d.sunset),
        beskrivet = txt && !/ingen|okänd/.test(txt), v;
    // Det som faller just nu går före ikonen, som gäller om en timme
    if (beskrivet) v = /dimma/.test(txt) ? 'dimma' : /åska/.test(txt) ? 'aska' : /snö/.test(txt) ? 'sno' : 'regn';
    else if (d.precipitation > 0) v = d.temperature < 0 ? 'sno' : 'regn';
    else v = /🌫/.test(ikon) ? 'dimma' : /☀|🌞/.test(ikon) ? 'sol' : /🌤|⛅|🌥/.test(ikon) ? 'halvklart' : 'moln';
    // 00:00–00:00 är polarnatt och 00:00–24:00 midnattssol (OpenMeteoService)
    var polar = upp != null && upp === ned ? 'natt' : upp === 0 && ned === 1440 ? 'sol' : '';
    return { vader: v, polar: polar, natt: arNatt(polar, upp, ned, m),
      text: { sol: 'Klart', halvklart: 'Halvklart', moln: 'Molnigt', dimma: 'Dimma' }[v] || (beskrivet ? d.precipitationDescription : 'Nederbörd'),
      mangd: Math.min(1, (/kraftig/.test(txt) ? .8 : /lätt|dugg/.test(txt) ? .35 : .5) + (d.precipitation || 0) / 6), upp: upp, ned: ned, nu: m };
  }

  // Plaggen AI:n nämner. Hittas inget alls kläs figuren efter hur kallt det känns.
  var PLAGG = [
    ['mossa', /mössa|mössor/i, 'Mössa'], ['halsduk', /halsduk|\bbuff\b/i, 'Halsduk'], ['vantar', /handsk|vant(?:e|ar)/i, 'Handskar'],
    ['tjock', /parkas|vinterjacka|dunjacka|täckjacka|vinterrock/i, 'Varm jacka'], ['regn', /regnjacka|regnkläder|vattentät jacka|skaljacka/i, 'Regnjacka'],
    ['underst', /underställ/i, 'Underställ'], ['troja', /stickad|fleece|ulltröja|hoodie|collegetröja|tjocktröja/i, 'Varm tröja'],
    ['tshirt', /t-shirt|t-tröja|linne\b|kortärmad/i, 'T-shirt'], ['shorts', /shorts/i, 'Shorts'],
    ['stovlar', /stövl|kängor|vinterskor|vattentäta/i, 'Kängor'], ['solglasogon', /solglasögon/i, 'Solglasögon'], ['paraply', /paraply/i, 'Paraply']
  ];
  // "Glöm inte paraply" är ett råd, "du behöver inte paraply" är ett nej
  function klader(d, v) {
    var rad = d.outfitSuggestion || '', o = {}, chips = [], k = d.feelsLike != null ? d.feelsLike : d.temperature;
    PLAGG.forEach(function (p) {
      if (!p[1].test(rad) || new RegExp('(?:(?:^|[^m]\\s)inte|ingen|inget|utan|hoppa över)\\s+(?:\\S+\\s+)?(?:' + p[1].source + ')', 'i').test(rad)) return;
      o[p[0]] = true; chips.push([p[0], p[2]]);
    });
    if (!chips.length) { o.tjock = k < 5; o.mossa = o.vantar = o.halsduk = k < 3; o.stovlar = k < 2; o.tshirt = k > 18; o.shorts = k > 22; }
    if (v.vader !== 'regn' && v.vader !== 'aska') o.paraply = false;          // inget uppfällt paraply i uppehåll
    if (d.windSpeed > 10) o.paraply = false;
    if (k < 10) o.tshirt = o.shorts = false;                                  // "t-shirt under tröjan" är ingen t-shirtdag
    if (v.natt) o.solglasogon = false;
    o.jacka = o.regn ? '#ffd54f' : o.tjock ? '#42a5f5' : o.tshirt ? '#f472b6' : '#4db6ac';
    return { o: o, chips: chips };
  }

  // Plaggen ritade i samma färger som figuren bär dem
  var ARM = 'M13 9l-8 7 4 7 4-3v15h14V20l4 3 4-7-8-7-3-1a4.500 4.500 0 0 1-8 0z', JACKA = 'M14 8l-7 5-3 16 6 1 1-7v12h18V23l1 7 6-1-3-16-7-5-3-1h-6z';
  var RITAT = {
    mossa: '<path d="M7 26a13 13 0 0 1 26 0z" fill="#ffb74d"/><path d="M14 25q0-8 3-11M20 25V13M26 25q0-8-3-11" stroke="#f08c2e" stroke-width="1.500" fill="none"/><rect x="5" y="24" width="30" height="8" rx="4" fill="#f08c2e"/><circle cx="20" cy="10" r="4.500" fill="#fff"/>',
    halsduk: '<path d="M22 18l5 17h-9l-2-15z" fill="#f08c2e"/><path d="M18.500 31h7.500M18 27h7" stroke="#ffd9a0" stroke-width="1.600"/><rect x="6" y="9" width="28" height="12" rx="6" fill="#ffb74d"/><path d="M11 11.500q9 5 18 0" stroke="#f08c2e" stroke-width="1.600" fill="none"/>',
    vantar: '<path d="M7 31V16a5.500 5.500 0 0 1 11 0v15zM18 22l2-3a2.200 2.200 0 0 1 3 3l-5 6z" fill="#ffb74d"/><path d="M33 31V16a5.500 5.500 0 0 0-8-4.900V31z" fill="#f59f3d"/><rect x="6" y="28" width="13" height="6" rx="2.500" fill="#f08c2e"/><rect x="24" y="28" width="10" height="6" rx="2.500" fill="#d97a22"/>',
    tjock: '<path d="' + JACKA + '" fill="#42a5f5"/><path d="M11 18h18M11 24h18M11 30h18" stroke="#1f6fb8" stroke-width="1.500"/><path d="M20 8v27" stroke="#124a80" stroke-width="1.800"/><path d="M15 8q5 5 10 0l-1-3h-8z" fill="#1f6fb8"/>',
    regn: '<path d="' + JACKA + '" fill="#ffd54f"/><path d="M20 9v26" stroke="#b8860b" stroke-width="1.800"/><path d="M13.500 9a6.800 6.800 0 0 1 13 0q-6.500 6-13 0z" fill="#f2b91f"/><path d="M13 27h4M23 27h4" stroke="#b8860b" stroke-width="1.800" stroke-linecap="round"/><path d="M34 4c1.600 2.200 2.500 3.300 2.500 4.600a2.500 2.500 0 0 1-5 0C31.500 7.300 32.400 6.200 34 4z" fill="#7cc4ff"/>',
    underst: '<path d="M13 6h14l2 28h-6l-3-18-3 18h-6z" fill="#cfd8ea"/><path d="M13 6h14l.3 4H12.700z" fill="#8fa3c7"/>',
    troja: '<path d="' + JACKA + '" fill="#4db6ac"/><path d="M12 19l2.700 2.500L17.300 19l2.700 2.500 2.700-2.500 2.600 2.500L28 19M12 25l2.700 2.500 2.600-2.500 2.700 2.500 2.700-2.500 2.600 2.500L28 25" stroke="#c9f2ec" stroke-width="1.500" fill="none"/><path d="M11 32h18v3H11zM15 8q5 5 10 0l-1-2h-8z" fill="#2f8a81"/>',
    tshirt: '<path d="' + ARM + '" fill="#f472b6"/><path d="M15 8.500a5.200 5.200 0 0 0 10 0" stroke="#b83280" stroke-width="1.800" fill="none"/>',
    shorts: '<path d="M9 9h22l3 22H22l-2-11-2 11H6z" fill="#5c7fc9"/><path d="M9 9h22l.6 4.500H8.400z" fill="#34497a"/><path d="M20 13.500V20" stroke="#34497a" stroke-width="1.500"/>',
    stovlar: '<path d="M11 6h12v15l9 4a5 5 0 0 1 3 5v1H11z" fill="#96613f"/><rect x="9.500" y="4.500" width="15" height="5.500" rx="2.700" fill="#e8d3b4"/><path d="M11 30.500h24V34H11z" fill="#3a271b"/><path d="M18 14.500h5M18 18.500h5" stroke="#f3e3cb" stroke-width="1.700" stroke-linecap="round"/>',
    solglasogon: '<path d="M4 15h32" stroke="#ffca28" stroke-width="2.600" stroke-linecap="round"/><path d="M5 15h13v5a6.500 6.500 0 0 1-13 0zM22 15h13v5a6.500 6.500 0 0 1-13 0z" fill="#101a2e" stroke="#ffca28" stroke-width="1.600"/><path d="M8.500 18l4 5M25.500 18l4 5" stroke="#8fc7ff" stroke-width="1.800" stroke-linecap="round"/>',
    paraply: '<path d="M20 6v25a3.500 3.500 0 0 0 7 0" stroke="#c9d3e0" stroke-width="2.200" fill="none" stroke-linecap="round"/><path d="M4 21a16 16 0 0 1 32 0q-2.700-3-5.300 0-2.700-3-5.400 0-2.600-3-5.300 0-2.700-3-5.300 0-2.700-3-5.400 0-2.600-3-5.300 0z" fill="#ef5350"/><path d="M20 6q-5 6-5.300 15M20 6q5 6 5.300 15" stroke="#b93432" stroke-width="1.200" fill="none"/>'
  };
  var KNAPPAR = { _reset: ['M4 12a8 8 0 1 0 2.600-5.900M4 4v5h5', 'Välj nytt färdmedel'], _refresh: ['M20 11a8 8 0 0 0-14.500-3.500M4 13a8 8 0 0 0 14.500 3.500M5 3v5h5M19 21v-5h-5', 'Uppdatera'], _share: ['M12 15V3M8 7l4-4 4 4M5 12v8h14v-8', 'Dela'] };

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
    lagg(varld, new T.SphereGeometry(.12, 14, 10), v.natt || v.vader === 'dimma' ? mat('#fff3c4', { e: '#ffdf8a', ei: 2.4 }) : mat('#e8eef7'), -1.62, 1.75, .05);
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
    /** En fransig dimbank: många mjuka fläckar, tätast i mitten. Fröet ger samma bank varje gång. */
    function dimbank(fro) {
      var c = document.createElement('canvas'); c.width = 256; c.height = 128;
      var x = c.getContext('2d'), slump = function () { fro = (fro * 16807) % 2147483647; return fro / 2147483647; };
      slump(); slump();
      for (var i = 0; i < 46; i++) {
        var u = slump() + slump() - 1, px = 128 + u * 92, py = 70 + (slump() + slump() - 1) * 30 * (1 - Math.abs(u) * .6), r = 14 + slump() * 24 * (1.15 - Math.abs(u)), g = x.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, 'rgba(255,255,255,.2)'); g.addColorStop(.5, 'rgba(255,255,255,.09)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
      }
      return new T.CanvasTexture(c);
    }
    if (v.vader === 'sol' || v.vader === 'halvklart') {
      var klot = new T.Group(); klot.position.set(1.35, 1.95, -2.4); s.add(klot);
      lagg(klot, new T.SphereGeometry(v.natt ? .3 : .38, 28, 20), v.natt ? mat('#f3f1e4', { e: '#cfd6ee', ei: .55 }) : mat('#ffd54f', { e: '#ffb300', ei: 1.5 }));
      var gl = new T.Sprite(new T.SpriteMaterial({ map: plupp(v.natt ? 'rgba(190,205,255,.35)' : 'rgba(255,214,110,.55)', .05), transparent: true, depthWrite: false })); gl.scale.setScalar(v.natt ? 1.7 : 2.6); klot.add(gl);
      if (!v.natt) { var str = new T.Group(); for (var i = 0; i < 10; i++) { var a = i / 10 * Math.PI * 2; lagg(str, new T.BoxGeometry(.2, .035, .035), mat('#ffe082', { e: '#ffca28', ei: 1 }), Math.cos(a) * .62, Math.sin(a) * .62, 0, 0, 0, a); } klot.add(str); rorliga.push(function (t) { str.rotation.z = t * .25; }); }
    }
    var antal = { sol: 0, halvklart: 2, moln: 4, regn: 4, sno: 4, aska: 5, dimma: 0 }[v.vader],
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
    // ── Dimman (2027-01-01) ── scenen bleknar på djupet, tre lager dimbankar driver runt ön i vindens takt,
    // solen eller månen är en blek skiva bakom dem och lyktan får en gloria
    if (v.vader === 'dimma') {
      var ton = v.natt ? '#5b6d96' : '#c6d3df';
      s.fog = new T.Fog(ton, 8.5, v.natt ? 11.9 : 11.5);
      var bank = [dimbank(3), dimbank(11), dimbank(23)], puff = function (karta, farg, kraft, b, h) {
        var sp = new T.Sprite(new T.SpriteMaterial({ map: karta, color: farg, transparent: true, opacity: kraft, depthWrite: false, fog: false })); sp.scale.set(b, h, 1); return sp;
      };
      var skiva = puff(plupp(v.natt ? 'rgba(226,234,255,.9)' : 'rgba(255,246,220,.95)', .32), '#ffffff', v.natt ? .5 : .8, .95, .95), sken = puff(plupp(v.natt ? 'rgba(170,190,240,.32)' : 'rgba(255,236,190,.5)', .02), '#ffffff', 1, 3.6, 3.6);
      skiva.position.set(1.25, 1.75, -2.9); sken.position.set(1.25, 1.75, -3); s.add(sken); s.add(skiva);
      var gloria = puff(plupp('rgba(255,222,140,.6)', .03), '#ffffff', v.natt ? 1 : .75, 1.5, 1.5); gloria.position.set(-1.62, 1.75, .1); varld.add(gloria);
      rorliga.push(function (t) { gloria.scale.setScalar(1.5 + Math.sin(t * .9) * .09); skiva.material.opacity = (v.natt ? .5 : .8) * (.8 + Math.sin(t * .23) * .2); });
      // [antal, avstånd från mitten, höjd, bredd, tjocklek, täthet]: bakom träden, runt benen och framför ön
      [[9, 2.3, .8, 3.6, 1.7, .8], [10, 1.6, .22, 2.6, .8, .7], [8, 2.5, -.2, 3.2, 1, .85]].forEach(function (l, n) {
        for (var i = 0; i < l[0]; i++) (function (i) {
          var fas = i / l[0] * Math.PI * 2 + n, sp = puff(bank[(i + n) % 3], v.natt ? '#a9b9df' : '#f4f8fc', 0, l[3] * (.85 + (i * 37 % 10) / 30), l[4] * (.85 + (i * 53 % 10) / 30)), hall = (.05 + Math.min(.12, vind * .012)) * (n === 1 ? -1 : 1);
          if (i % 2) sp.scale.x *= -1;
          s.add(sp);
          rorliga.push(function (t) {
            var a = fas + t * hall, x = Math.cos(a) * l[1] * 1.15, z = Math.sin(a) * l[1];
            if (n === 0) z = -1.5 - Math.abs(z) * .5; if (n === 2) z = 1.1 + Math.abs(z) * .25;
            sp.position.set(x, -1.02 + l[2] + Math.sin(t * .3 + fas * 2) * .07, z);
            // Bankarna tonar in och ut i kanterna, så att ingen dyker upp från ingenstans
            sp.material.opacity = l[5] * (.72 + Math.sin(t * .37 + i * 1.9) * .28) * Math.min(1, (l[1] * 1.3 - Math.abs(x)) / (l[1] * .55));
          });
        })(i);
      });
    }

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
          if (this.nara) av *= .98;                                               // startvyn är låg och bred
          kam.position.set(0, 1.5, av); kam.lookAt(0, this.nara ? .2 : .36, 0); kam.updateProjectionMatrix(); return;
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
  var MANE = 'M33 7a8.500 8.500 0 1 0 6 13.500A7.200 7.200 0 0 1 33 7z';
  function stjarnor(p) { return p.map(function (q, i) { return '<circle class="vkr-stjarna" style="--i:' + i + '" cx="' + q[0] + '" cy="' + q[1] + '" r="' + (i % 2 ? .8 : 1.1) + '" fill="#fff"/>'; }).join(''); }
  function solbage(v, d) {
    if (v.upp == null || v.ned == null) return '';
    var p = v.polar ? .5 : Math.max(0, Math.min(1, (v.nu - v.upp) / (v.ned - v.upp)));
    return '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><path d="M6 29a24 24 0 0 1 48 0" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="2.5" stroke-dasharray="2 3.4" stroke-linecap="round"/>' +
      '<path d="M2 29h56" stroke="rgba(255,255,255,.3)" stroke-width="1.5"/>' +
      (v.natt ? stjarnor([[17, 20], [22, 11], [44, 14], [41, 24]]) + '<path class="vkr-mane" d="' + MANE + '" fill="#e6ecff"/>' :
        // Solen står vid horisonten i grundläget och vandrar upp till klockslaget
        '<g class="vkr-solgang" style="--s:' + (p * 180).toFixed(1) + 'deg"><circle class="vkr-solsken" cx="6" cy="29" r="8.500" fill="#ffca28"/><circle cx="6" cy="29" r="5" fill="#ffd54f"/></g>') + '</svg>' +
      (v.polar ? '<b>' + (v.polar === 'natt' ? 'Polarnatt' : 'Midnattssol') + '</b><span>Solen går inte ' + (v.polar === 'natt' ? 'upp' : 'ned') + '</span></div>' :
        '<b>' + esc(d.sunrise) + '–' + esc(d.sunset) + '</b><span>Sol upp och ned</span></div>');
  }
  var MOLN = 'M20 19a7 7 0 0 1 1-14 9.500 9.500 0 0 1 18 1.800A6.200 6.200 0 0 1 39 19z';
  /** Himlen just nu: det som faller, eller sol, måne och moln i uppehåll. */
  function himmelsikon(d, v) {
    var faller = d.precipitation > 0, klart = v.vader === 'sol' || v.vader === 'halvklart';
    if (v.vader === 'dimma' && !faller) return '<circle class="vkr-dimsol" cx="30" cy="12" r="' + (v.natt ? 6 : 7) + '" fill="' + (v.natt ? '#dfe6fb' : '#ffe9ad') + '"/><g fill="none" stroke-linecap="round">' +
      [['M17 11.500h16', '#dbe6f1', 2.6], ['M12 17.500q5-2.600 10 0t10 0 10 0 6 0', '#eef4fa', 3], ['M17 24q5-2.600 10 0t10 0 10 0', '#cfdcea', 2.8], ['M10 30q5-2.400 10 0t10 0 9 0', '#b5c6d8', 2.4]].map(function (p, i) {
        return '<path class="vkr-slinga' + (i % 2 ? ' mot' : '') + '" style="--i:' + i + '" d="' + p[0] + '" stroke="' + p[1] + '" stroke-width="' + p[2] + '"/>'; }).join('') + '</g>';
    if (faller) return (v.vader === 'aska' ? '<path class="vkr-blixt" d="M32 17l-6 8.500h4.500L28 33l8.500-10H32l3-6z" fill="#ffd54f"/>' : '') + '<g class="vkr-moln"><path d="' + MOLN + '" fill="#b3c6e0"/></g>' + (v.vader === 'sno' ?
      '<g fill="#fff">' + [22, 28, 34, 39].map(function (x, i) { return '<circle class="vkr-flinga" style="--i:' + i + '" cx="' + x + '" cy="22" r="1.700"/>'; }).join('') + '</g>' :
      '<g stroke="#64b5f6" stroke-width="2.2" stroke-linecap="round">' + [22, 28, 34, 39].map(function (x, i) { return '<path class="vkr-droppe" style="--i:' + i + '" d="M' + x + ' 21l-1.300 4"/>'; }).join('') + '</g>');
    if (klart && v.natt) return stjarnor([[12, 9], [20, 23], [46, 8], [50, 21], [16, 16]]) + '<path class="vkr-mane" d="' + MANE + '" fill="#e6ecff"/>' + (v.vader === 'sol' ? '' : '<g class="vkr-moln"><path transform="translate(10 13) scale(.8)" d="' + MOLN + '" fill="#a9b8dc"/></g>');
    if (klart) return '<g class="vkr-stralar" stroke="#ffca28" stroke-width="2.2" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) { return '<path d="M30 5.500V2.500" transform="rotate(' + a + ' 30 16.500)"/>'; }).join('') + '</g>' +
      '<circle class="vkr-sol" cx="30" cy="16.500" r="7.500" fill="#ffd54f"/>' + (v.vader === 'sol' ? '' : '<g class="vkr-moln"><path transform="translate(12 12) scale(.85)" d="' + MOLN + '" fill="#eef5ff"/></g>');
    return '<g class="vkr-moln bak"><path transform="translate(17 1) scale(.75)" d="' + MOLN + '" fill="#8ea6c6"/></g><g class="vkr-moln"><path transform="translate(-6 7)" d="' + MOLN + '" fill="#dbe7f6"/></g>';
  }
  function brickor(d, v) {
    var g = GRADER[(d.windDirection || '').toLowerCase()], fukt = Math.round(d.humidity), yta = 30 - 27 * fukt / 100, vind = Math.max(.7, 3.2 - (d.windSpeed || 0) * .2);
    return '<div class="vkr-brickor">' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true" style="--v:' + vind.toFixed(2) + 's">' +
        '<g fill="none" stroke="#a9d8ff" stroke-width="1.6" stroke-linecap="round">' + ['M1 9h11', 'M46 13h12', 'M3 24h9', 'M45 25h9'].map(function (p, i) { return '<path class="vkr-strak" style="--i:' + i + '" d="' + p + '"/>'; }).join('') + '</g>' +
        '<circle cx="30" cy="16.5" r="14.5" fill="rgba(10,26,48,.55)" stroke="rgba(255,255,255,.28)" stroke-width="1.6"/><path d="M30 3.500v2.500M30 27v2.500M17 16.500h2.500M40.500 16.500H43" stroke="rgba(255,255,255,.45)" stroke-width="1.3" stroke-linecap="round"/>' +
        (g == null ? '' : '<g class="vkr-pil" style="--g:' + ((g + 180) % 360) + 'deg"><path d="M30 5l5.6 13.4L30 15.6l-5.6 2.8z" fill="#7cc4ff"/><path d="M30 15.6V27" stroke="#7cc4ff" stroke-width="2.2" stroke-linecap="round"/></g>') + '</svg>' +
        '<b>' + tal(d.windSpeed, 1) + ' m/s</b><span>' + (d.windDirection ? 'Vind från ' + esc(d.windDirection.toLowerCase()) : 'Vind') + '</span></div>' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true"><defs><clipPath id="vkr-d"><path d="M30 2c6 8 10 12.500 10 18a10 10 0 0 1-20 0c0-5.500 4-10 10-18z"/></clipPath></defs>' +
        // Vattnet står lika högt som luftfuktigheten och skvalpar
        '<g class="vkr-dropp"><g clip-path="url(#vkr-d)"><rect x="18" y="0" width="24" height="33" fill="rgba(255,255,255,.16)"/><g class="vkr-stiger"><g transform="translate(0 ' + yta.toFixed(1) + ')">' +
          '<path class="vkr-vag bak" d="M8 0q4-2.600 8 0t8 0 8 0 8 0 8 0 8 0V40H8z" fill="#2aa5bd"/><path class="vkr-vag" d="M8 .8q4-2.600 8 0t8 0 8 0 8 0 8 0 8 0V40H8z" fill="#4dd0e1"/></g></g>' +
          [[27, 0], [33, 1], [30, 2]].map(function (q) { return '<circle class="vkr-bubbla" style="--i:' + q[1] + '" cx="' + q[0] + '" cy="28" r="1.100" fill="#e6fbff"/>'; }).join('') + '</g>' +
          '<path d="M30 2c6 8 10 12.500 10 18a10 10 0 0 1-20 0c0-5.500 4-10 10-18z" fill="none" stroke="rgba(190,240,255,.65)" stroke-width="1.2"/><path d="M24 20a6 6 0 0 0 3 5.200" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.500" stroke-linecap="round"/></g></svg>' +
        '<b>' + fukt + ' %</b><span>Luftfuktighet</span></div>' +
      '<div class="vkr-bricka"><svg viewBox="0 0 60 33" aria-hidden="true">' + himmelsikon(d, v) + '</svg>' +
        '<b>' + (d.precipitation > 0 ? tal(d.precipitation, 1) + ' mm' : 'Uppehåll') + '</b><span>' + (d.precipitation > 0 ? esc(d.precipitationDescription) : 'Nederbörd nu') + '</span></div>' +
      solbage(v, d) + '</div>';
  }
  // ─── Timmarna och veckan ──────────────────────────────────────────────────────
  /** Prognosens emoji (weatherCodeToIcon i OpenMeteoService) som väderslag. Tomt = okänd, då visas emojin. */
  function slag(ikon) {
    ikon = ikon || '';
    return /⛈/.test(ikon) ? 'aska' : /🌧|🌦/.test(ikon) ? 'regn' : /❄/.test(ikon) ? 'sno' : /🌫/.test(ikon) ? 'dimma' : /☀/.test(ikon) ? 'sol' : /🌤/.test(ikon) ? 'halvklart' : /☁/.test(ikon) ? 'moln' : '';
  }
  function prognosikon(ikon, natt) {
    var w = slag(ikon);
    return '<span class="vkr-ikon">' + (w ? '<svg viewBox="0 0 60 35" aria-hidden="true">' + himmelsikon({ precipitation: w === 'regn' || w === 'sno' || w === 'aska' ? 1 : 0 }, { vader: w, natt: natt }) + '</svg>' : esc(ikon)) + '</span>';
  }
  // Samma grad har samma färg i kurvan och i veckans staplar
  var SKALA = [[-15, 150, 150, 255], [-5, 90, 169, 255], [3, 77, 208, 225], [10, 123, 216, 143], [17, 255, 213, 79], [24, 255, 159, 67], [30, 255, 107, 94]];
  function tempfarg(t) {
    for (var i = 1; i < SKALA.length - 1 && t > SKALA[i][0]; i++);
    var a = SKALA[i - 1], b = SKALA[i], k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])));
    return 'rgb(' + [1, 2, 3].map(function (n) { return Math.round(a[n] + (b[n] - a[n]) * k); }).join(',') + ')';
  }
  /** Regn eller snö genom hela rutan: tätare ju större risken är, snedare ju mer det blåser. */
  function fall(w, risk, vind) {
    if (w !== 'regn' && w !== 'sno' && w !== 'aska') return '';
    var ut = '', antal = 4 + Math.round(risk / 100 * 10);
    for (var i = 0; i < antal; i++) ut += '<i style="left:' + (i * 37 + 9) % 100 + '%;--d:' + -(i * .71 % 1).toFixed(2) + '"></i>';
    return '<span class="vkr-fall ' + (w === 'sno' ? 'sno' : 'regn') + '" style="transform:rotate(' + Math.min(28, vind * 2).toFixed(0) + 'deg)">' + ut + '</span>' + (w === 'aska' ? '<span class="vkr-sken"></span>' : '');
  }
  /**
   * Gråvädrets himmel (2026-12-26): en molnbank som driver i vindens takt, och sol eller månsken som vandrar
   * bakom den. Lagren är lika breda som hela raden, så molnen glider från timme till timme.
   */
  function tacke(w, i, n, vind) {
    if (!w || w === 'sol' || w === 'halvklart') return '';
    return '<span class="vkr-tacke" style="--sida:' + -i * 100 + '%;--bredd:' + n * 100 + '%;--fart:' + Math.max(7, 26 - vind * 1.6).toFixed(0) + 's"><i class="vkr-genom"></i><i class="vkr-bank bak"></i><i class="vkr-bank"></i>' + (w === 'dimma' ? '<i class="vkr-dis bak"></i><i class="vkr-dis"></i>' : '') + '</span>';
  }
  var OVAN = 66;                                                              // klockslag + ikon ovanför kurvan, samma i stil()
  function timmar(lista, v) {
    if (!lista || lista.length < 2) return '';
    var T = lista.map(function (h) { return h.temperature; }), lo = Math.min.apply(0, T), sp = Math.max(2, Math.max.apply(0, T) - lo), n = lista.length,
        p = T.map(function (t, i) { return [(i + .5) / n * 600, 62 - (t - lo) / sp * 34]; });
    var linje = p.map(function (q, i) { if (!i) return 'M' + q[0] + ' ' + q[1].toFixed(1); var f = p[i - 1], m = (f[0] + q[0]) / 2; return 'C' + m + ' ' + f[1].toFixed(1) + ' ' + m + ' ' + q[1].toFixed(1) + ' ' + q[0] + ' ' + q[1].toFixed(1); }).join('');
    // Ljuspunkten följer samma kurva: x går jämnt mellan två timmar, y mjukt
    var steg = [], N = (n - 1) * 8;
    for (var s = 0; s <= N; s++) {
      var a = Math.min(n - 2, Math.floor(s / 8)), u = s / 8 - a, w = u;
      for (var r = 0; r < 6; r++) w -= (1.5 * w * (1 - w) + w * w * w - u) / (1.5 - 3 * w + 3 * w * w);   // kurvans parameter vid x = u
      steg.push((8 + s / N * 72).toFixed(2) + '%{opacity:1;transform:translate(' + ((p[a][0] + (p[a + 1][0] - p[a][0]) * u) / 6).toFixed(2) + '%,' + (p[a][1] + (p[a + 1][1] - p[a][1]) * w * w * (3 - 2 * w)).toFixed(1) + 'px);}');
    }
    var borjan = 'transform:translate(' + (p[0][0] / 6).toFixed(2) + '%,' + p[0][1].toFixed(1) + 'px);', slut = 'transform:translate(' + (p[n - 1][0] / 6).toFixed(2) + '%,' + p[n - 1][1].toFixed(1) + 'px);';
    return '<section class="vkr-ruta"><h4>Närmaste timmarna</h4><style>@keyframes vkr-far{0%,4%{opacity:0;' + borjan + '}' + steg.join('') + '86%,100%{opacity:0;' + slut + '}}</style><div class="vkr-timmar" style="--n:' + n + '">' +
      lista.map(function (h, i) {
        var m = (Math.floor(v.nu / 60) + h.hoursFromNow) % 24 * 60, natt = arNatt(v.polar, v.upp, v.ned, m), w = slag(h.icon), vind = h.windSpeed || 0, risk = h.precipitationProbability || 0,
            skymning = (w === 'sol' || w === 'halvklart') && !v.polar && v.upp != null && v.ned != null && Math.min(Math.abs(m - v.upp), Math.abs(m - v.ned)) <= 45;
        return '<div class="vkr-timme" data-v="' + w + '"' + (natt ? ' data-natt' : '') + (skymning ? ' data-skymning' : '') + ' style="--i:' + i + ';--m:' + Math.max(1.6, 7 - vind * .45).toFixed(1) + 's">' + tacke(w, i, n, vind) + fall(w, risk, vind) +
          '<span class="vkr-om">+' + h.hoursFromNow + ' h</span>' + prognosikon(h.icon, natt) +
          '<span class="vkr-falt"><b style="top:' + (p[i][1] - 27).toFixed(1) + 'px">' + tal(h.temperature) + '°</b></span>' +
          '<span class="vkr-pr' + (risk >= 10 ? '' : ' torr') + '"><svg viewBox="0 0 20 24" aria-hidden="true"><defs><clipPath id="vkr-r' + i + '"><path d="M10 1c4.500 6 8 9.500 8 14a8 8 0 0 1-16 0c0-4.500 3.500-8 8-14z"/></clipPath></defs>' +
            '<g clip-path="url(#vkr-r' + i + ')"><path d="M0 0h20v24H0z" fill="rgba(255,255,255,.24)"/><g class="vkr-stiger"><path d="M0 ' + (23 - risk * .22).toFixed(1) + 'h20v40H0z" fill="#7cc8ff"/></g></g></svg>' + risk + ' %</span>' +
          (h.windSpeed == null ? '' : '<span class="vkr-blas">' + tal(vind) + ' m/s</span>') + '</div>';
      }).join('') +
      '<svg class="vkr-kurva" viewBox="0 0 600 74" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="vkr-g" gradientUnits="userSpaceOnUse" x1="' + p[0][0] + '" x2="' + p[n - 1][0] + '" y1="0" y2="0">' +
        T.map(function (t, i) { return '<stop offset="' + (i / (n - 1)).toFixed(3) + '" stop-color="' + tempfarg(t) + '"/>'; }).join('') + '</linearGradient></defs>' +
        '<path d="' + linje + 'L' + p[n - 1][0] + ' 74L' + p[0][0] + ' 74Z" fill="url(#vkr-g)" opacity=".2"/><path d="' + linje + '" fill="none" stroke="url(#vkr-g)" stroke-width="3.500" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg>' +
      p.map(function (q, i) { return '<i class="vkr-punkt" style="--i:' + i + ';left:' + (q[0] / 6).toFixed(2) + '%;top:' + (OVAN + q[1]).toFixed(1) + 'px;background:' + tempfarg(T[i]) + '"></i>'; }).join('') +
      '<span class="vkr-far"><i></i></span></div></section>';
  }
  var DAGPLAGG = [[/regn/i, 'regn'], [/jacka/i, 'tjock'], [/t-shirt/i, 'tshirt'], [/tröja/i, 'troja'], [/shorts/i, 'shorts'], [/stövl/i, 'stovlar'], [/lager/i, 'underst']];
  function dagplagg(rad) {
    return (rad || '').split('+').map(function (del) {
      var t = DAGPLAGG.filter(function (q) { return q[0].test(del); })[0];
      return t ? '<svg viewBox="0 0 40 40" aria-hidden="true">' + RITAT[t[1]] + '</svg>' : '';
    }).join('');
  }
  function dagar(lista, v, nu) {
    if (!lista || !lista.length) return '';
    var lo = Math.min.apply(0, lista.map(function (d) { return d.tempMin; })), sp = Math.max(1, Math.max.apply(0, lista.map(function (d) { return d.tempMax; })) - lo);
    function lage(t) { return Math.max(0, Math.min(100, (t - lo) / sp * 100)).toFixed(0); }
    return '<section class="vkr-ruta"><h4>Veckan</h4><div class="vkr-dagar">' + lista.map(function (d, i) {
      return '<div class="vkr-dag" data-v="' + slag(d.icon) + '" style="--i:' + i + '"><span class="vkr-dagvader">' + tacke(slag(d.icon), 0, 1, 5) + fall(slag(d.icon), 60, 4) + '</span><b>' + esc(d.dayName) + '</b>' + prognosikon(d.icon, v.polar === 'natt') + '<span class="vkr-lag">' + tal(d.tempMin) + '°</span>' +
        '<span class="vkr-spann"><i class="vkr-stapel" style="left:' + lage(d.tempMin) + '%;right:' + (100 - lage(d.tempMax)) + '%;background:linear-gradient(90deg,' + tempfarg(d.tempMin) + ',' + tempfarg(d.tempMax) + ')"><i class="vkr-glimt"></i></i>' +
          (i || nu == null ? '' : '<i class="vkr-nupunkt" style="left:' + lage(nu) + '%"></i>') + '</span><span class="vkr-hog">' + tal(d.tempMax) + '°</span>' +
        '<span class="vkr-plagg">' + dagplagg(d.outfit) + '<span>' + esc(d.outfit) + '</span></span></div>';
    }).join('') + '</div></section>';
  }
  /** Rutorna ligger under vikkanten: de spelar upp när de syns och vilar annars. */
  function vackVidSyn(efter) {
    var rutor = efter.querySelectorAll('.vkr-ruta');
    if (!window.IntersectionObserver) { rutor.forEach(function (r) { r.classList.add('vkr-syn'); }); return; }
    var o = new IntersectionObserver(function (e) { e.forEach(function (x) { x.target.classList.toggle('vkr-syn', x.isIntersecting); }); }, { rootMargin: '0px 0px -50px' });
    rutor.forEach(function (r) { o.observe(r); });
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
      (varning ? '<p class="vkr-varning">⚠️ ' + esc(varning) + '</p>' : '');
    res.insertBefore(topp, res.firstChild);

    var outfit = res.querySelector('.vk-outfit'), chips = outfit && outfit.querySelector('.vkr-chips');
    if (chips) chips.remove();
    if (outfit) {
      outfit.classList.add('vkr-rad');
      var rubrik = outfit.querySelector('.vk-outfit-title'), etikett = rubrik && rubrik.querySelector('[id$="-transport-label"]');
      if (etikett && !rubrik.querySelector('.vkr-rubrik')) {               // pluginets etikett flyttas, byts inte ut: den fylls på vid varje val
        rubrik.textContent = '';
        rubrik.insertAdjacentHTML('beforeend', '<span class="vkr-rubrik">Klä dig så här</span>');
        rubrik.appendChild(etikett);
      }
    }
    if (outfit && k.chips.length) {
      chips = document.createElement('div'); chips.className = 'vkr-chips';
      chips.innerHTML = k.chips.map(function (c, i) { return '<span style="--i:' + i + '"><svg viewBox="0 0 40 40" aria-hidden="true">' + RITAT[c[0]] + '</svg>' + c[1] + '</span>'; }).join('');
      outfit.insertBefore(chips, outfit.querySelector('.vk-outfit-text'));
    }
    efter = document.createElement('div'); efter.className = 'vkr-efter';
    efter.innerHTML = brickor(d, v) + timmar(d.hourlyForecast, v) + dagar(d.dailyForecast, v, d.temperature);
    if (outfit) outfit.insertAdjacentElement('afterend', efter); else res.appendChild(efter);
    vackVidSyn(efter);
    Object.keys(KNAPPAR).forEach(function (n) {
      var b = res.querySelector('button[onclick*="' + n + '"]'); if (!b) return;
      if (n === '_reset') b.parentNode.parentNode.classList.add('vkr-val');
      if (!b.querySelector('svg')) b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + KNAPPAR[n][0] + '"/></svg>' + KNAPPAR[n][1];
    });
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

  // ─── Startvyn ─────────────────────────────────────────────────────────────────
  // Pluginets egen knapp får en scen med figuren ovanför sig, och huvudet en ikon som rör sig.
  // Knappen, dess onclick och alla id:n är orörda.
  function startvy(steg) {
    var knapp = steg.querySelector('.vk-start-btn'), widget = document.getElementById(steg.id.replace('-step-start', '-widget'));
    if (!knapp || steg.classList.contains('vkr-start')) return;
    if (widget) {
      widget.classList.add('vkr-app');
      var ikoner = widget.querySelector('.vk-header-icons');
      if (ikoner) {
        ikoner.setAttribute('aria-hidden', 'true');
        ikoner.innerHTML = '<svg viewBox="8 0 44 33">' + himmelsikon({ precipitation: 0 }, { vader: 'halvklart' }) + '</svg>';
      }
    }
    steg.classList.add('vkr-start');
    var scenruta = document.createElement('div'); scenruta.className = 'vkr-startscen'; scenruta.setAttribute('aria-hidden', 'true'); scenruta.innerHTML = '<span class="vkr-yta"></span>';
    var text = document.createElement('div'); text.className = 'vkr-starttext'; text.innerHTML = '<strong>Vad ska du ha på dig idag?</strong><span>Vi kollar vädret där du är och föreslår kläder för vägen dit.</span>';
    steg.insertBefore(text, steg.firstChild); steg.insertBefore(scenruta, text);
    knapp.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.600A2.600 2.600 0 1 1 12 6.400a2.600 2.600 0 0 1 0 5.200z"/></svg><span>Hämta klädförslag</span>';

    new IntersectionObserver(function (e, o) {
      if (!e[e.length - 1].isIntersecting) return;
      o.disconnect();
      if (!window.vk3d) return scenruta.remove();
      window.vk3d.ladda().then(function (T) {
        var h = new Date().getHours(), scen = vaderscen(T, window.vk3d.verkstad(T).delar, { temperature: 12, windSpeed: 3 }, { vader: 'halvklart', natt: h < 7 || h > 20 },
          { jacka: '#4db6ac', halsduk: true }, 'cykel', true);
        if (h < 7 || h > 20) scenruta.setAttribute('data-natt', '');
        scen.nara = true;
        window.vk3d.ritare(T, scenruta, [{ el: scenruta.firstChild, scen: scen }]);
        requestAnimationFrame(function () { scenruta.classList.add('vkr-tand'); });
      }).catch(function () { scenruta.remove(); });                 // utan WebGL: texten och knappen räcker
    }).observe(steg);
  }

  function stil() {
    var molnbank = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 66" preserveAspectRatio="none"><linearGradient id="g" x2="0" y2="1"><stop offset=".25" stop-color="#dfe9fb"/><stop offset="1" stop-color="#dfe9fb" stop-opacity="0"/></linearGradient><path fill="url(#g)" d="M0 66V40c10-10 24-12 34-5 6-17 30-22 42-8 10-7 24-4 29 7 12-7 24-3 29 6 6-15 28-19 39-6 9-7 22-5 27 4 12-7 28-6 40 2v26z"/></svg>') + '")';
    // Dimbanken upprepas utan skarv: varje fläck som når över kanten ritas också på andra sidan
    var flackar = [[10, 48, 46, 20], [70, 36, 52, 17], [128, 54, 60, 19], [190, 38, 50, 16], [236, 56, 44, 18], [40, 66, 70, 16], [160, 70, 80, 16]].map(function (p) {
      return [-260, 0, 260].map(function (d) { return '<ellipse cx="' + (p[0] + d) + '" cy="' + p[1] + '" rx="' + p[2] + '" ry="' + p[3] + '"/>'; }).join(''); }).join('');
    var dis = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="260" height="90" viewBox="0 0 260 90" preserveAspectRatio="none"><radialGradient id="g"><stop stop-color="#f2f7fc" stop-opacity=".62"/><stop offset=".55" stop-color="#e6eef7" stop-opacity=".26"/><stop offset="1" stop-color="#e6eef7" stop-opacity="0"/></radialGradient><g fill="url(#g)">' + flackar + '</g></svg>') + '")';
    var s = document.createElement('style');
    s.textContent =
      '.vkr-pa .vk-now,.vkr-pa [id$="-daily-label"],.vkr-pa [id$="-daily-strip"]{display:none!important;}' +
      '.vkr-hjalte{position:relative;height:310px;border-radius:20px;overflow:hidden;color:#fff;border:1px solid rgba(255,255,255,.18);box-shadow:0 18px 40px rgba(4,12,28,.42);background:linear-gradient(180deg,#3d8fd9 0%,#7fc0ee 62%,#cfe8f7 100%);}' +
      '.vkr-hjalte[data-v=moln]{background:linear-gradient(180deg,#4d6b8d 0%,#7f9ab6 65%,#b3c4d4 100%);}' +
      '.vkr-hjalte[data-v=dimma]{background:radial-gradient(48% 62% at 76% 30%,rgba(255,240,205,.5),transparent),linear-gradient(180deg,#5d7690 0%,#8399ae 52%,#a9bac9 100%);}' +
      // Två dimbankar driver åt var sitt håll, en bakom ön och en framför
      '.vkr-hjalte[data-v=dimma]::before,.vkr-hjalte[data-v=dimma]::after{content:"";position:absolute;left:0;right:-520px;pointer-events:none;background:' + dis + ' repeat-x 0 100%/520px 100%;animation:vkr-dis 46s linear infinite;}' +
      '.vkr-hjalte[data-v=dimma]::before{top:70px;height:190px;opacity:.55;}.vkr-hjalte[data-v=dimma]::after{z-index:1;bottom:-30px;height:120px;opacity:.85;animation-duration:31s;animation-direction:reverse;}@keyframes vkr-dis{from{transform:translateX(-520px);}to{transform:translateX(0);}}' +
      '.vkr-hjalte[data-v=dimma][data-natt]::before,.vkr-hjalte[data-v=dimma][data-natt]::after{opacity:.26;}' +
      '.vkr-hjalte[data-v=regn]{background:linear-gradient(180deg,#27405f 0%,#4a6a8d 65%,#7590ac 100%);}' +
      '.vkr-hjalte[data-v=aska]{background:linear-gradient(180deg,#1a2238 0%,#37456a 65%,#5a6a90 100%);}' +
      '.vkr-hjalte[data-v=sno]{background:linear-gradient(180deg,#5f7fa6 0%,#9db8d4 65%,#dfeaf5 100%);}' +
      '.vkr-hjalte[data-natt]{background:radial-gradient(1.5px 1.5px at 14% 20%,#fff,transparent),radial-gradient(1.5px 1.5px at 38% 9%,#dfe8ff,transparent),radial-gradient(1.5px 1.5px at 56% 24%,#fff,transparent),radial-gradient(1.5px 1.5px at 73% 8%,#fff,transparent),radial-gradient(1.5px 1.5px at 91% 27%,#dfe8ff,transparent),linear-gradient(180deg,#0a1330 0%,#1b2c5c 62%,#34497f 100%);}' +
      '.vkr-hjalte[data-natt][data-v=moln],.vkr-hjalte[data-natt][data-v=regn],.vkr-hjalte[data-natt][data-v=aska],.vkr-hjalte[data-natt][data-v=sno]{background:linear-gradient(180deg,#0e1730 0%,#22335a 62%,#3b4f78 100%);}' +
      '.vkr-hjalte[data-natt][data-v=dimma]{background:radial-gradient(46% 60% at 76% 30%,rgba(176,196,246,.3),transparent),linear-gradient(180deg,#141f3d 0%,#2c3d63 60%,#4b5e86 100%);}' +
      '.vkr-yta{position:absolute;inset:0;}.vkr-hjalte .vkf-duk{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .7s;z-index:1;}.vkr-tand .vkf-duk{opacity:1;}' +
      '.vkr-matare{position:absolute;left:20px;top:18px;z-index:2;display:flex;flex-direction:column;text-shadow:0 2px 12px rgba(6,18,40,.55);pointer-events:none;}' +
      '.vkr-nu{font-size:12.5px;font-weight:700;opacity:.92;}.vkr-grad{font-size:82px;line-height:.98;font-weight:800;letter-spacing:-4px;color:#fff;}.vkr-grad i{font-style:normal;font-weight:400;letter-spacing:0;}' +
      '.vkr-lage{font-size:19px;font-weight:800;margin-top:6px;}.vkr-kanns{font-size:14px;font-weight:600;margin-top:3px;}' +
      '.vkr-varning{margin:12px 0 0;padding:13px 16px;border-radius:15px;background:linear-gradient(110deg,#6b4a06,#3d2b06);border:1px solid #d79b1e;box-shadow:0 8px 20px rgba(4,12,28,.25);color:#ffefc2;font-weight:600;font-size:15px;line-height:1.5;}' +
      '.vkr-brickor{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0 14px;perspective:800px;}' +
      '.vkr-bricka{display:flex;flex-direction:column;align-items:center;text-align:center;padding:11px 6px 10px;border-radius:14px;color:#eaf4ff;background:linear-gradient(180deg,#1f4470,#122a48);border:1px solid rgba(125,190,255,.22);' +
        'box-shadow:0 3px 0 #0a1a30,0 10px 18px rgba(4,12,28,.3),inset 0 1px 0 rgba(255,255,255,.13);transition:transform .25s;}' +
      '.vkr-bricka:hover{transform:translateY(-3px) rotateX(9deg);}.vkr-bricka svg{width:88px;height:48px;margin-bottom:6px;overflow:visible;}.vkr-bricka b{font-size:14px;white-space:nowrap;}.vkr-bricka span{font-size:11.5px;line-height:1.3;color:#b4d7f7;margin-top:2px;}' +
      '.vkr-pil{transform:rotate(var(--g));transform-origin:30px 16.5px;animation:vkr-pil 3.4s ease-in-out infinite;}@keyframes vkr-pil{0%,100%{transform:rotate(calc(var(--g) - 5deg));}50%{transform:rotate(calc(var(--g) + 5deg));}}' +
      '.vkr-strak{animation:vkr-strak var(--v) linear infinite;animation-delay:calc(var(--i)*var(--v)*-.27);}@keyframes vkr-strak{0%{transform:translateX(-7px);opacity:0;}45%{opacity:.9;}100%{transform:translateX(8px);opacity:0;}}' +
      '.vkr-dropp{transform-origin:30px 32px;animation:vkr-dropp 3.6s ease-in-out infinite;}@keyframes vkr-dropp{0%,100%{transform:rotate(-3deg);}50%{transform:rotate(3deg) scaleY(1.03);}}' +
      '.vkr-stiger{animation:vkr-stiger 1.6s cubic-bezier(.2,.8,.3,1) backwards;}@keyframes vkr-stiger{from{transform:translateY(30px);}}' +
      '.vkr-vag{animation:vkr-vag 2.2s linear infinite;}.vkr-vag.bak{animation-duration:3.4s;animation-direction:reverse;}@keyframes vkr-vag{from{transform:translateX(0);}to{transform:translateX(-16px);}}' +
      '.vkr-vag{transform-box:view-box;}.vkr-bubbla{opacity:0;animation:vkr-bubbla 2.7s ease-in infinite;animation-delay:calc(var(--i)*.9s);}@keyframes vkr-bubbla{0%{transform:translateY(0);opacity:0;}20%{opacity:.9;}100%{transform:translateY(-13px);opacity:0;}}' +
      '.vkr-moln{animation:vkr-moln 5s ease-in-out infinite;}.vkr-moln.bak{animation-duration:7s;animation-direction:reverse;}@keyframes vkr-moln{0%,100%{transform:translateX(-3px);}50%{transform:translateX(4px);}}' +
      '.vkr-stralar{transform-origin:30px 16.5px;animation:vkr-snurr 14s linear infinite;}@keyframes vkr-snurr{to{transform:rotate(360deg);}}' +
      '.vkr-sol{transform-origin:30px 16.5px;filter:drop-shadow(0 0 4px rgba(255,202,40,.9));animation:vkr-puls 2.6s ease-in-out infinite;}@keyframes vkr-puls{50%{transform:scale(1.1);}}' +
      '.vkr-mane{transform-origin:30px 16px;filter:drop-shadow(0 0 4px rgba(200,215,255,.8));animation:vkr-mane 5s ease-in-out infinite;}@keyframes vkr-mane{0%,100%{transform:rotate(-7deg);}50%{transform:rotate(7deg);}}' +
      '.vkr-stjarna{animation:vkr-blink 2.4s ease-in-out infinite;animation-delay:calc(var(--i)*-.7s);}@keyframes vkr-blink{50%{opacity:.15;}}' +
      '.vkr-droppe{animation:vkr-droppe .9s linear infinite;animation-delay:calc(var(--i)*-.37s);}@keyframes vkr-droppe{0%{transform:translate(1px,-3px);opacity:0;}30%{opacity:1;}100%{transform:translate(-2px,7px);opacity:0;}}' +
      '.vkr-flinga{animation:vkr-flinga 2.6s linear infinite;animation-delay:calc(var(--i)*-.8s);}@keyframes vkr-flinga{0%{transform:translate(0,-3px);opacity:0;}25%{opacity:1;}50%{transform:translate(2.5px,3px);}100%{transform:translate(-1px,10px);opacity:0;}}' +
      '.vkr-solgang{transform:rotate(var(--s));transform-origin:30px 29px;animation:vkr-solgang 1.8s cubic-bezier(.3,.7,.3,1) backwards;}@keyframes vkr-solgang{from{transform:rotate(0);}}' +
      '.vkr-solsken{opacity:.35;animation:vkr-sken 2.6s ease-in-out infinite;}@keyframes vkr-sken{50%{opacity:.12;}}' +
      '.vkr-pa .vk-outfit{border-radius:18px;border:1px solid rgba(125,190,255,.22);box-shadow:0 14px 32px rgba(4,12,28,.35);}' +
      // Klädrådet är svaret på frågan och får guldkant
      '.vkr-pa .vk-outfit.vkr-rad{margin:14px 0 0;padding:18px 16px 14px;border:1.5px solid rgba(255,202,40,.5);animation:none;background:radial-gradient(110% 80% at 100% 0,rgba(255,202,40,.2),transparent 60%),radial-gradient(120% 90% at 0 0,#2b66ab 0%,#143157 55%,#0a1729 100%);background-size:auto;box-shadow:0 14px 34px rgba(4,12,28,.4),0 0 26px rgba(255,202,40,.16);}.vkr-rad.vk-outfit::before{display:none;}' +
      '.vkr-rad .vk-outfit-title{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin:0 0 14px;white-space:normal;overflow:visible;color:#fff;font-size:20px;line-height:1.25;}' +
      '.vkr-rad [id$="-transport-label"]{padding:5px 12px;border-radius:99px;font-size:14px;color:#ffe9a8;background:rgba(255,202,40,.15);border:1px solid rgba(255,202,40,.4);}' +
      '.vkr-chips{display:flex;flex-wrap:wrap;gap:9px;margin:0 0 16px;}.vkr-chips span{flex:1 1 92px;display:flex;flex-direction:column;align-items:center;gap:7px;padding:12px 6px 10px;border-radius:15px;font-size:14px;font-weight:700;line-height:1.2;text-align:center;color:#fff;background:linear-gradient(180deg,rgba(255,255,255,.15),rgba(255,255,255,.05));border:1px solid rgba(170,210,255,.28);box-shadow:0 3px 0 rgba(4,12,28,.45),inset 0 1px 0 rgba(255,255,255,.15);' +
        'animation:vkr-in .45s cubic-bezier(.2,.9,.3,1.2) backwards;animation-delay:calc(.25s + var(--i)*70ms);}' +
      '.vkr-chips svg{width:50px;height:50px;filter:drop-shadow(0 4px 6px rgba(4,12,28,.45));transform-origin:50% 10%;animation:vkr-hang 3.4s ease-in-out infinite;animation-delay:calc(var(--i)*-.6s);}@keyframes vkr-hang{0%,100%{transform:rotate(-4deg);}50%{transform:rotate(4deg);}}' +
      '.vkr-rad .vk-outfit-text{font-size:16px;line-height:1.6;color:#f2f8ff;margin-bottom:12px;}' +
      '.vkr-efter .vkr-brickor{margin:14px 0 0;}' +
      '.vkr-dag:first-of-type>b{color:#ffe082;}' +
      // Knapparna i en egen panel: det vanligaste valet överst
      '.vkr-val{display:block!important;margin-top:14px!important;padding:16px;border-radius:18px;text-align:center;border:1px solid rgba(125,190,255,.26);background:radial-gradient(120% 90% at 50% 0,#24508a 0%,#12294a 52%,#0a1729 100%);box-shadow:0 14px 34px rgba(4,12,28,.35);}' +
      '.vkr-val>div{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px!important;}.vkr-val button{display:flex;align-items:center;justify-content:center;gap:9px;min-height:50px;font-size:15px!important;}.vkr-val button[onclick*="_reset"]{grid-column:1/-1;min-height:56px;font-size:17px!important;}' +
      '.vkr-val button svg{flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.300;stroke-linecap:round;stroke-linejoin:round;transition:transform .4s;}.vkr-val button[onclick*="_re"]:hover svg{transform:rotate(-180deg);}.vkr-val button:focus-visible{outline:3px solid #fff;outline-offset:2px;}' +
      '.vkr-val [id$="-rate-info"]{margin-top:12px;font-size:13px!important;}.vkr-val [id$="-rate-info"]:not([style*="none"]){display:block!important;}.vkr-val [id$="-rate-info"][style*="136, 136, 136"]{color:#b4d7f7!important;}' +
      '.vkr-ruta{margin-top:14px;padding:16px 14px 12px;border-radius:18px;color:#eaf4ff;background:radial-gradient(120% 90% at 50% 0,#24508a 0%,#12294a 52%,#0a1729 100%);border:1px solid rgba(125,190,255,.26);box-shadow:0 12px 28px rgba(4,12,28,.3);}' +
      '.vkr-ruta h4{margin:0 0 12px;font-size:17px;font-weight:800;color:#fff;}' +
      '.vkr-ruta:not(.vkr-syn) *{animation-play-state:paused!important;}' +
      // Timmarna: en himmel per timme, med kurvan dragen tvärs över
      '.vkr-timmar{position:relative;overflow:hidden;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));margin:0 -6px;}' +
      '.vkr-timme{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;margin:0 2px;padding:8px 0 9px;border-radius:13px;background:linear-gradient(180deg,#2a72b8,#1a4478);box-shadow:inset 0 0 0 1px rgba(170,210,255,.16);animation:vkr-in .5s cubic-bezier(.2,.9,.3,1.1) backwards;animation-delay:calc(var(--i)*80ms);}' +
      '.vkr-timme[data-v=moln]{background:linear-gradient(180deg,#3f6396 0%,#4a5488 60%,#6a5480 100%);}.vkr-timme[data-v=dimma]{background:linear-gradient(180deg,#4a6684 0%,#5b7189 55%,#6d7f93 100%);}.vkr-timme[data-v=regn]{background:linear-gradient(180deg,#2a5583,#173f66 60%,#12586e 100%);}.vkr-timme[data-v=sno]{background:linear-gradient(180deg,#4f6c90,#2f4a6c);}.vkr-timme[data-v=aska]{background:linear-gradient(180deg,#2b3150,#1a2038);}' +
      '.vkr-timme[data-natt]{background:linear-gradient(180deg,#0b1434,#1f3164);}.vkr-timme[data-natt]:not([data-v=sol]):not([data-v=halvklart]){background:linear-gradient(180deg,#141d48 0%,#2f2f6c 58%,#5c3f73 100%);}.vkr-timme[data-natt][data-v=regn]{background:linear-gradient(180deg,#0f1c42 0%,#173a66 60%,#155468 100%);}' +
      '.vkr-timme[data-natt][data-v=dimma]:not([data-v=sol]){background:linear-gradient(180deg,#17224a 0%,#2c3c66 58%,#465a80 100%);}' +
      '.vkr-timme[data-skymning]{background:linear-gradient(180deg,#2b2f66 0%,#7a4169 58%,#a3523f 100%);}' +
      '.vkr-timme>*{position:relative;}.vkr-om{height:18px;font-size:12px;line-height:18px;font-weight:600;color:#dcecfc;}.vkr-ikon{font-size:22px;line-height:1.25;}.vkr-timme .vkr-ikon{height:40px;line-height:40px;}.vkr-ikon svg{display:block;overflow:visible;}.vkr-timme .vkr-ikon svg{width:62px;max-width:100%;height:40px;}' +
      '.vkr-timme .vkr-moln{animation-duration:var(--m);}' +
      '.vkr-tacke{position:absolute;inset:0;overflow:hidden;border-radius:inherit;}.vkr-timme .vkr-tacke,.vkr-dagvader{position:absolute;}.vkr-tacke i{position:absolute;left:var(--sida);width:var(--bredd);}' +
      '.vkr-bank{top:16px;height:66px;margin-right:-240px;padding-right:240px;opacity:.3;background:' + molnbank + ' repeat-x 0 0/240px 66px;animation:vkr-driv var(--fart) linear infinite;}.vkr-bank.bak{top:0;opacity:.16;background-size:240px 50px;background-position:90px 0;animation-duration:calc(var(--fart)*1.9);}@keyframes vkr-driv{from{transform:translateX(-240px);}to{transform:translateX(0);}}' +
      '.vkr-genom{top:-14px;height:120px;animation:vkr-genom 13s ease-in-out infinite alternate;}.vkr-genom::before{content:"";position:absolute;left:-60px;top:0;width:120px;height:120px;border-radius:50%;background:radial-gradient(circle,rgba(255,226,140,.95) 0,rgba(255,196,90,.42) 32%,transparent 70%);}[data-natt] .vkr-genom::before{background:radial-gradient(circle,rgba(226,236,255,.9) 0,rgba(150,170,255,.4) 32%,transparent 70%);}@keyframes vkr-genom{from{transform:translateX(4%);}to{transform:translateX(96%);}}' +
      '.vkr-dis{bottom:-14px;height:86px;margin-right:-260px;padding-right:260px;opacity:.5;background:' + dis + ' repeat-x 0 0/260px 86px;animation:vkr-driv2 calc(var(--fart)*1.25) linear infinite;}.vkr-dis.bak{bottom:34px;opacity:.34;animation-duration:calc(var(--fart)*2);animation-direction:reverse;}@keyframes vkr-driv2{from{transform:translateX(-260px);}to{transform:translateX(0);}}' +
      '[data-natt] .vkr-dis{opacity:.26;}.vkr-dagvader .vkr-dis{bottom:-34px;}.vkr-dagvader .vkr-dis.bak{bottom:-16px;}' +
      '[data-v=regn] .vkr-genom,[data-v=aska] .vkr-genom,[data-v=sno] .vkr-genom{opacity:.4;}' +
      '.vkr-falt{width:100%;height:74px;}.vkr-falt b{position:absolute;left:0;right:0;text-align:center;font-size:15px;line-height:18px;text-indent:.25em;text-shadow:0 1px 4px rgba(4,12,28,.7);}' +
      '.vkr-kurva{position:absolute;left:0;top:66px;width:100%;height:74px;pointer-events:none;filter:drop-shadow(0 2px 4px rgba(4,12,28,.45));animation:vkr-dra 1.5s .35s cubic-bezier(.5,0,.3,1) backwards;}@keyframes vkr-dra{from{clip-path:inset(-10px 100% -10px 0);}to{clip-path:inset(-10px 0 -10px 0);}}' +
      '.vkr-punkt{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;box-shadow:0 0 0 2px #0f2341;animation:vkr-poppa .4s cubic-bezier(.2,.9,.3,1.6) backwards;animation-delay:calc(.45s + var(--i)*.2s);}@keyframes vkr-poppa{from{transform:scale(0);}}' +
      '.vkr-far{position:absolute;left:0;top:66px;width:100%;height:0;pointer-events:none;opacity:0;animation:vkr-far 7s 2s linear infinite;}.vkr-far i{position:absolute;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;box-shadow:0 0 10px 4px rgba(255,255,255,.65);}' +
      '.vkr-timme .vkr-fall{position:absolute;inset:-20px -34px;}.vkr-fall i{position:absolute;top:0;opacity:0;width:2px;height:16px;border-radius:1px;background:linear-gradient(180deg,rgba(190,226,255,0),#bee2ff);animation:vkr-fall .95s linear infinite;animation-delay:calc(var(--d)*.95s);}' +
      '.vkr-fall.sno i{width:4px;height:4px;border-radius:50%;background:#fff;animation-name:vkr-snoa;animation-duration:4.5s;animation-delay:calc(var(--d)*4.5s);}' +
      '@keyframes vkr-fall{0%{transform:translateY(0);opacity:0;}15%,80%{opacity:.7;}100%{transform:translateY(225px);opacity:0;}}@keyframes vkr-snoa{0%{transform:translate(0,0);opacity:0;}15%{opacity:.75;}50%{transform:translate(7px,112px);}80%{opacity:.75;}100%{transform:translate(0,225px);opacity:0;}}' +
      '.vkr-timme .vkr-sken{position:absolute;inset:0;opacity:0;background:radial-gradient(90% 60% at 50% 20%,rgba(214,224,255,.75),transparent);animation:vkr-aska 5.3s linear infinite;animation-delay:calc(var(--i)*-1.3s);}' +
      '.vkr-blixt{animation:vkr-blixt 5.3s linear infinite;animation-delay:calc(var(--i,0)*-1.3s);}@keyframes vkr-aska{0%,3%,8%,100%{opacity:0;}1%{opacity:.8;}5%{opacity:.5;}}@keyframes vkr-blixt{0%,8%{opacity:1;}16%,96%{opacity:.6;}}' +
      '.vkr-slinga{animation:vkr-slinga 5s ease-in-out infinite;animation-delay:calc(var(--i)*-1.7s);}@keyframes vkr-slinga{0%,100%{transform:translateX(-4px);}50%{transform:translateX(5px);opacity:.55;}}.vkr-slinga.mot{animation-direction:reverse;}.vkr-dimsol{opacity:.85;filter:drop-shadow(0 0 5px rgba(255,236,180,.7));animation:vkr-dimsol 6s ease-in-out infinite;}@keyframes vkr-dimsol{50%{opacity:.5;}}' +
      '.vkr-pr{display:flex;align-items:center;gap:3px;margin-top:5px;font-size:12px;font-weight:600;white-space:nowrap;color:#e2f1ff;}.vkr-pr svg{width:11px;height:13px;}.vkr-pr.torr{font-weight:400;color:#d0e2f4;}.vkr-blas{margin-top:2px;font-size:11.5px;white-space:nowrap;color:#d0e2f4;}' +
      // Veckan
      '.vkr-dagvader{left:0;top:0;bottom:0;width:190px;max-width:55%;overflow:hidden;border-radius:12px;-webkit-mask:linear-gradient(90deg,#000 45%,transparent);mask:linear-gradient(90deg,#000 45%,transparent);pointer-events:none;}.vkr-dag>*:not(.vkr-dagvader){position:relative;}.vkr-dagvader .vkr-tacke{border-radius:0;}.vkr-dagvader .vkr-genom{top:-42px;opacity:.65;animation-name:vkr-daggenom;animation-delay:calc(var(--i)*-3.7s);}@keyframes vkr-daggenom{from{transform:translateX(56%);}to{transform:translateX(98%);}}.vkr-dag>b{text-shadow:0 1px 3px rgba(4,12,28,.75);}.vkr-dagvader .vkr-bank{top:-8px;animation-delay:calc(var(--i)*-5s);}' +
      '.vkr-dagvader .vkr-fall{position:absolute;inset:-14px -10px;}.vkr-dagvader .vkr-fall i{height:11px;animation-name:vkr-dagfall;}.vkr-dagvader .vkr-fall.sno i{height:4px;animation-name:vkr-dagfall;animation-duration:3.4s;}@keyframes vkr-dagfall{0%{transform:translateY(0);opacity:0;}20%,80%{opacity:.6;}100%{transform:translateY(66px);opacity:0;}}' +
      '.vkr-dag{position:relative;display:grid;grid-template-columns:62px 44px 30px minmax(50px,1fr) 30px minmax(0,1.5fr);align-items:center;gap:7px;margin-top:5px;padding:7px 9px;border-radius:12px;font-size:14px;background:linear-gradient(90deg,rgba(90,150,215,.3),rgba(90,150,215,.07) 60%);animation:vkr-in .45s ease-out backwards;animation-delay:calc(var(--i)*70ms);}' +
      '.vkr-dag[data-v=moln]{background:linear-gradient(90deg,#4f629c,#3b4377 38%,rgba(120,110,190,.12) 78%);}.vkr-dag[data-v=dimma]{background:linear-gradient(90deg,#56708d,#37516e 38%,rgba(150,180,210,.12) 78%);}.vkr-dag[data-v=regn]{background:linear-gradient(90deg,#23659c,#1b4f7d 38%,rgba(40,140,180,.14) 78%);}' +
      '.vkr-dag[data-v=sol],.vkr-dag[data-v=halvklart]{background:linear-gradient(90deg,rgba(255,202,40,.24),rgba(90,150,215,.09) 60%);}.vkr-dag[data-v=sno]{background:linear-gradient(90deg,rgba(214,230,250,.3),rgba(90,150,215,.09) 60%);}.vkr-dag[data-v=aska]{background:linear-gradient(90deg,rgba(150,130,235,.36),rgba(90,150,215,.09) 60%);}' +
      '.vkr-dag .vkr-ikon{font-size:19px;}.vkr-dag .vkr-ikon svg{width:44px;height:26px;}.vkr-lag{color:#cfe4f8;text-align:right;}.vkr-hog{font-weight:800;}' +
      '.vkr-spann{position:relative;height:8px;border-radius:4px;background:rgba(255,255,255,.14);}.vkr-stapel{position:absolute;top:0;bottom:0;min-width:8px;border-radius:4px;overflow:hidden;transform-origin:0 50%;animation:vkr-vax .8s cubic-bezier(.2,.8,.3,1) backwards;animation-delay:calc(.25s + var(--i)*70ms);}@keyframes vkr-vax{from{transform:scaleX(0);}}' +
      '.vkr-glimt{position:absolute;inset:0;opacity:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.75),transparent);animation:vkr-glimt 6s ease-in-out infinite;animation-delay:calc(1.4s + var(--i)*.18s);}@keyframes vkr-glimt{0%{transform:translateX(-100%);opacity:1;}22%,100%{transform:translateX(100%);opacity:1;}}' +
      '.vkr-nupunkt{position:absolute;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;box-shadow:0 0 0 2.5px #17365f;}.vkr-nupunkt::after{content:"";position:absolute;inset:0;border-radius:50%;background:#fff;opacity:0;animation:vkr-ring 2.4s ease-out infinite;}@keyframes vkr-ring{0%{transform:scale(1);opacity:.7;}80%,100%{transform:scale(2.6);opacity:0;}}' +
      '.vkr-plagg{display:flex;align-items:center;gap:3px;min-width:0;font-size:12px;line-height:1.25;color:#dcecfc;}.vkr-plagg svg{flex:none;width:25px;height:25px;filter:drop-shadow(0 2px 3px rgba(4,12,28,.4));}.vkr-plagg>span{margin-left:4px;}' +
      '.vkr-pa button[onclick*="_reset"],.vkr-pa button[onclick*="_refresh"],.vkr-pa button[onclick*="_share"]{padding:11px 16px!important;border-radius:12px!important;font-weight:700!important;border:none!important;color:#eaf4ff!important;' +
        'background:linear-gradient(180deg,#27568c,#17365b)!important;box-shadow:0 3px 0 #0a1a30,0 8px 16px rgba(4,12,28,.25);transition:transform .12s,box-shadow .12s;}' +
      '.vkr-pa button[onclick*="_reset"]{background:linear-gradient(180deg,#ffd54f,#ffa726)!important;color:#2b1a00!important;box-shadow:0 3px 0 #a86400,0 8px 16px rgba(4,12,28,.25);}' +
      '.vkr-pa button[onclick*="_re"]:active,.vkr-pa button[onclick*="_share"]:active{transform:translateY(3px);box-shadow:none;}' +
      '@keyframes vkr-in{from{opacity:0;transform:translateY(12px) scale(.95);}}' +
      '@media(max-width:430px){.vkr-hjalte{height:290px;}.vkr-matare{left:15px;top:15px;}.vkr-grad{font-size:66px;letter-spacing:-3px;}.vkr-lage{font-size:17px;}.vkr-brickor{grid-template-columns:repeat(2,minmax(0,1fr));}' +
        '.vkr-dag{grid-template-columns:58px 40px 28px minmax(40px,1fr) 28px;row-gap:3px;}.vkr-dag .vkr-ikon svg{width:40px;}.vkr-plagg{grid-column:2/-1;}.vkr-pr{font-size:11px;gap:2px;}.vkr-blas{font-size:11px;}}' +
      // Startvyn, huvudet och rutorna runt omkring
      '.vkr-app .vk-header{gap:14px;padding:14px 16px;border-radius:18px;border:1px solid rgba(125,190,255,.26);background:radial-gradient(90% 160% at 0 0,#2f69ad 0%,#17365f 48%,#0c1c34 100%);box-shadow:0 12px 30px rgba(4,12,28,.4),inset 0 1px 0 rgba(255,255,255,.14);}' +
      '.vkr-app .vk-header-icons{flex:none;width:58px;height:50px;overflow:visible;background:none;-webkit-mask:none;mask:none;}.vkr-app .vk-header-icons::before,.vkr-app .vk-header-icons::after{display:none;}.vkr-app .vk-header-icons svg{display:block;width:58px;height:50px;overflow:visible;}' +
      '.vkr-app .vk-header-title{font-size:21px;font-weight:800;}.vkr-app .vk-header-sub{font-size:13px;line-height:1.6;color:#cbe3fb;}' +
      '.vkr-app .vk-groq-badge{background:rgba(255,202,40,.16);border:1px solid rgba(255,202,40,.5);color:#ffe082!important;animation:none;white-space:nowrap;}' +
      '.vkr-start{position:relative;overflow:hidden;padding:0 18px 22px;border-radius:20px;text-align:center;color:#fff;border:1px solid rgba(125,190,255,.26);background:radial-gradient(120% 90% at 50% 0,#2b66ab 0%,#143157 52%,#0a1729 100%);box-shadow:0 16px 40px rgba(4,12,28,.45),inset 0 1px 0 rgba(255,255,255,.12);}' +
      '.vkr-startscen{position:relative;height:256px;margin:0 -18px 8px;}.vkr-startscen .vkf-duk{position:absolute;inset:0;opacity:0;transition:opacity .7s;pointer-events:none;}.vkr-startscen.vkr-tand .vkf-duk{opacity:1;}' +
      '.vkr-starttext{padding-top:14px;}.vkr-startscen+.vkr-starttext{padding-top:0;}.vkr-starttext strong{display:block;text-wrap:balance;font-size:clamp(19px,5.3vw,22px);line-height:1.25;font-weight:800;}.vkr-starttext span{display:block;max-width:34ch;margin:6px auto 18px;font-size:14.5px;line-height:1.5;color:#cbe3fb;}' +
      '.vkr-start .vk-start-btn{position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;max-width:340px;min-height:58px;margin:0 auto;padding:14px 22px;border:0;border-radius:16px;cursor:pointer;color:#2b1a00;font-size:18px;font-weight:800;letter-spacing:0;text-transform:none;text-shadow:none;' +
        'background:linear-gradient(180deg,#ffe27a 0%,#ffca28 45%,#ffa31a 100%);animation:vkr-glod 2.8s ease-in-out infinite;transition:transform .15s,filter .2s;}' +
      '@keyframes vkr-glod{0%,100%{box-shadow:0 4px 0 #a86400,0 10px 22px rgba(4,12,28,.4),0 0 16px rgba(255,202,40,.35),inset 0 1px 0 rgba(255,255,255,.7);}50%{box-shadow:0 4px 0 #a86400,0 10px 22px rgba(4,12,28,.4),0 0 38px rgba(255,202,40,.75),inset 0 1px 0 rgba(255,255,255,.7);}}' +
      '.vkr-start .vk-start-btn svg{flex:none;width:24px;height:24px;fill:#2b1a00;transform-origin:50% 100%;animation:vkr-nal 2.8s ease-in-out infinite;}@keyframes vkr-nal{0%,55%,100%{transform:none;}65%{transform:translateY(-5px);}75%{transform:scaleY(.88);}84%{transform:translateY(-2px);}}' +
      '.vkr-start .vk-start-btn::after{content:"";position:absolute;inset:0 auto 0 0;width:38%;height:auto;border:0;border-radius:0;opacity:1;background:linear-gradient(100deg,transparent,rgba(255,255,255,.6),transparent);transform:translateX(-160%) skewX(-18deg);animation:vkr-glans 4.2s ease-in-out infinite;}@keyframes vkr-glans{0%,60%{transform:translateX(-160%) skewX(-18deg);}100%{transform:translateX(420%) skewX(-18deg);}}' +
      '.vkr-start .vk-start-btn:hover{transform:translateY(-2px);filter:brightness(1.06);}.vkr-start .vk-start-btn:active{transform:translateY(4px);}.vkr-start .vk-start-btn:focus-visible{outline:3px solid #fff;outline-offset:3px;}' +
      '.vkr-app [id$="-loading-gps"],.vkr-app [id$="-no-gps"]{padding:22px 18px!important;border-radius:20px!important;border:1px solid rgba(125,190,255,.26)!important;background:radial-gradient(120% 90% at 50% 0,#24508a 0%,#12294a 52%,#0a1729 100%)!important;box-shadow:0 14px 38px rgba(4,12,28,.4);}' +
      '.vkr-app [id$="-loading-gps"] p{color:#e3f2fd!important;font-size:15px!important;font-weight:600;}.vkr-app .vk-spinner{border-color:rgba(255,202,40,.22);border-top-color:#ffca28;filter:drop-shadow(0 0 8px rgba(255,202,40,.6));}' +
      '.vkr-app [id$="-city-input"]{min-width:0;min-height:48px;box-sizing:border-box;border-radius:13px!important;border:1px solid rgba(125,190,255,.45)!important;background:rgba(6,16,32,.65)!important;font-size:16px!important;}.vkr-app [id$="-city-input"]:focus{border-color:#ffca28!important;box-shadow:0 0 0 3px rgba(255,202,40,.25);}' +
      '.vkr-app [id$="-no-gps"] button{min-height:48px;border-radius:13px!important;font-weight:800!important;color:#2b1a00!important;background:linear-gradient(180deg,#ffe27a,#ffa726)!important;border:0!important;box-shadow:0 3px 0 #a86400;}.vkr-app [id$="-no-gps"] button[onclick*="_start"]{width:100%;color:#e3f2fd!important;background:rgba(255,255,255,.08)!important;border:1px solid rgba(125,190,255,.45)!important;box-shadow:none;}.vkr-app [id$="-city-input"]::placeholder{color:#a9c4e0;}.vkr-app [id$="-city-error"]{color:#ffb4ab!important;}' +
      '.vkr-app [id$="-error"]:not([id$="-city-error"]){border-radius:16px!important;border:1px solid rgba(239,83,80,.55)!important;}' +
      '@media(prefers-reduced-motion:reduce){.vkr-chips svg{animation:none!important;}.vkr-rad.vk-outfit::after{display:none;}.vkr-app *,.vkr-app *::after{animation:none!important;transition:none!important;}.vkr *,.vkr *::before,.vkr *::after,.vkr-efter *,.vkr-efter *::before,.vkr-efter *::after,.vkr-chips span{animation:none!important;transition:none!important;}}';
    document.head.appendChild(s);
  }

  function boot() {
    var rutor = document.querySelectorAll('[id^="vk_"][id$="-result"]');
    if (!rutor.length || !window.MutationObserver) return;
    stil();
    document.querySelectorAll('[id^="vk_"][id$="-step-start"]').forEach(startvy);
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
