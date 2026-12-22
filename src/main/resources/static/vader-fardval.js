/* Färdmedelsvalet i 3D (Väder & Kläder)
 * (c) 2026 Robert Andersson Kopler. Alla rättigheter förbehållna.
 *
 * WordPress-pluginet ritar åtta vanliga knappar. Den här filen laddas av vader-splash.js,
 * alltså från Spring-appen, och gör om dem till kort med varsin liten 3D-modell. Samma modell
 * kör sedan i väntescenen medan klädförslaget hämtas. Knapparna är fortfarande pluginets egna:
 * samma onclick, samma tangentbordsordning. Utan WebGL står emojin kvar på kortet.
 *
 * Modellerna byggs av enkla former i kod, så det finns inga modellfiler att ladda ned.
 */
(function () {
  'use strict';
  if (window.vkFardval) return;
  window.vkFardval = true;

  var THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
  var VAL = {
    'buss':       { namn: 'Buss',       emoji: '🚌', f: '#42a5f5', mark: 'vag' },
    'tåg':        { namn: 'Tåg',        emoji: '🚆', f: '#ffa726', mark: 'rals' },
    'spårvagn':   { namn: 'Spårvagn',   emoji: '🚋', f: '#38bdf8', mark: 'gaturals' },
    'tunnelbana': { namn: 'Tunnelbana', emoji: '🚇', f: '#ef5350', mark: 'tunnel' },
    'cykel':      { namn: 'Cykel',      emoji: '🚲', f: '#5eead4', mark: 'cykelvag' },
    'bil':        { namn: 'Bil',        emoji: '🚗', f: '#f472b6', mark: 'vag' },
    'gång':       { namn: 'Gång',       emoji: '🚶', f: '#86efac', mark: 'gras' },
    'flyg':       { namn: 'Flyg',       emoji: '✈️', f: '#818cf8', mark: 'himmel' }
  };
  var lugnt = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var laddad = null;

  function laddaThree() {
    return laddad || (laddad = import(THREE_URL).catch(function (e) { laddad = null; throw e; }));
  }

  // ─── Modellerna ────────────────────────────────────────────────────────────────
  // Alla kör åt +x och står på y = 0. Längden är runt 2,4 så att korten väger lika.
  function verkstad(T) {
    function mat(farg, o) {
      o = o || {};
      return new T.MeshStandardMaterial({ color: farg, roughness: o.r == null ? .42 : o.r, metalness: o.m || .08,
        emissive: o.e || 0x000000, emissiveIntensity: o.ei || 1, transparent: !!o.a, opacity: o.a || 1, side: o.s || T.FrontSide });
    }
    var GLAS = mat('#16273f', { r: .12, m: .55 }), GUMMI = mat('#15181f', { r: .9 }), STAL = mat('#c9d3e0', { r: .3, m: .7 }),
        VIT = mat('#f4f7fc'), LJUS = mat('#fff6d8', { e: '#ffe9a8', ei: 1.5 }), BAK = mat('#ff4d4d', { e: '#ff2a2a', ei: .9 }), MORK = mat('#2a3344', { r: .7 });

    function lagg(g, geo, m, x, y, z, rx, ry, rz) {
      var n = new T.Mesh(geo, m);
      n.position.set(x || 0, y || 0, z || 0);
      n.rotation.set(rx || 0, ry || 0, rz || 0);
      g.add(n);
      return n;
    }
    // En sidoprofil [[x, y], …] som får bredd och rundade kanter
    function profil(p, bredd, rund) {
      var s = new T.Shape();
      p.forEach(function (q, i) {
        if (!i) return s.moveTo(q[0], q[1]);
        if (q.length === 4) s.quadraticCurveTo(q[0], q[1], q[2], q[3]); else s.lineTo(q[0], q[1]);
      });
      var b = rund || .05, g = new T.ExtrudeGeometry(s, { depth: bredd - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 8 });
      g.translate(0, 0, -(bredd - 2 * b) / 2);
      return g;
    }
    function lada(l, h, b, r) {
      r = r || .05;
      var x = l / 2 - r, y = h / 2 - r;
      return profil([[-x, -y], [x, -y], [x, y], [-x, y]], b, r);
    }
    function hjul(g, lista, x, r, z, bredd) {
      [-z, z].forEach(function (zz) {
        var h = new T.Group();
        lagg(h, new T.CylinderGeometry(r, r, bredd, 22), GUMMI, 0, 0, 0, Math.PI / 2);
        lagg(h, new T.CylinderGeometry(r * .58, r * .58, bredd + .02, 5), STAL, 0, 0, 0, Math.PI / 2);
        h.position.set(x, r, zz);
        g.add(h);
        lista.push(h);
      });
    }
    function snurra(lista) { return function (t) { lista.forEach(function (h) { h.rotation.z = -t * 7; }); }; }
    function fonsterrad(g, fran, till, antal, y, h, z, m) {
      var steg = (till - fran) / antal;
      for (var i = 0; i < antal; i++) [-z, z].forEach(function (zz) {
        lagg(g, new T.BoxGeometry(steg * .82, h, .02), m || GLAS, fran + steg * (i + .5), y, zz);
      });
    }

    /**
     * En figur med valda kläder: { jacka: färg, tjock, tshirt, shorts, mossa, halsduk, vantar, stovlar,
     * solglasogon, paraply, vaska }. Används både på kortet "Gång" och i resultatets väderscen.
     */
    function person(o) {
      function ton(farg, k) { return new T.Color(farg).multiplyScalar(k); }
      var g = new T.Group(), kropp = new T.Group(), bal = new T.Group(), huvud = new T.Group(), tj = o.tjock ? 1.14 : 1,
          tyg = mat(o.jacka, { r: .72 }), tygM = mat(ton(o.jacka, .55), { r: .8 }), hud = mat('#f3c6a2', { r: .62 }), kind = mat('#ee8f7d', { r: .8, a: .55 }),
          byx = mat('#34497a', { r: .85 }), har = mat('#5a3823', { r: .75 }), ull = mat('#ffb74d', { r: .95 }), ullM = mat('#f08c2e', { r: .95 }),
          sko = o.stovlar ? mat('#7a4c30', { r: .75 }) : VIT, sula = o.stovlar ? mat('#2b1d15', { r: .9 }) : mat(ton(o.jacka, .8), { r: .7 }), svart = mat('#1d1a26', { r: .25 });
      function klot(till, r, m, x, y, z, sx, sy, sz) { var n = lagg(till, new T.SphereGeometry(r, 20, 14), m, x, y, z); n.scale.set(sx || 1, sy || 1, sz || 1); return n; }
      function slang(till, p, r, m) {
        return lagg(till, new T.TubeGeometry(new T.CatmullRomCurve3(p.map(function (q) { return new T.Vector3(q[0], q[1], q[2]); })), 18, r, 7), m);
      }

      // ── Jackan: en svarvad form, så att den har midja, axlar och fåll. phi = π/2 är rakt fram ──
      var form = new T.SplineCurve([[.225, .74], [.232, .84], [.212, 1], [.215, 1.14], [.2, 1.25], [.14, 1.335], [.075, 1.37]].map(function (p) { return new T.Vector2(p[0], p[1]); }));
      function skal(fran, till, ut, m, phi, vid) {
        var p = [];
        for (var i = 0; i <= 26; i++) {
          var q = form.getPoint(fran + (till - fran) * i / 26), puff = o.tjock ? Math.abs(Math.sin((q.y - .74) * 21)) * .024 : 0;
          p.push(new T.Vector2(q.x * tj + puff + ut, q.y));
        }
        var n = lagg(bal, new T.LatheGeometry(p, phi == null ? 36 : 8, phi || 0, vid || Math.PI * 2), m); n.scale.set(.88, 1, 1.1); return n;
      }
      tyg.side = tygM.side = T.DoubleSide;
      skal(0, 1, 0, tyg);
      skal(0, .07, .008, tygM);
      if (o.tshirt) skal(.9, 1, .006, tygM);
      else {
        skal(.02, .95, .009, tygM, Math.PI / 2 - .045, .09);                                    // dragkedja
        [-1, 1].forEach(function (z) { skal(.2, .3, .01, tygM, Math.PI / 2 + z * .62 - .2, .4); }); // fickor
        if (!o.halsduk) lagg(bal, new T.TorusGeometry(.105, .035, 10, 24), tygM, .005, 1.365, 0, Math.PI / 2, .12);
        if (!o.vaska) { var luva = klot(bal, .15, tyg, -.14 * tj, 1.3, 0, .62, .75, 1.05); luva.rotation.z = .5; }
      }
      klot(kropp, .2, byx, 0, .77, 0, .92, .62, 1.05);

      // ── Armar och ben: två leder, med ärm, mudd, hand och sko ──
      function arm(z) {
        var led = new T.Group(), ned = new T.Group(), r = .066 * tj, bar = o.tshirt;
        klot(led, r * 1.22, tyg, 0, -.01, 0);
        lagg(led, new T.CapsuleGeometry(bar ? .05 : r, .2, 6, 14), bar ? hud : tyg, 0, -.14, 0);
        if (bar) lagg(led, new T.CylinderGeometry(r * 1.05, r * 1.3, .17, 16), tyg, 0, -.09, 0);
        lagg(ned, new T.CapsuleGeometry(bar ? .046 : r * .92, .17, 6, 14), bar ? hud : tyg, 0, -.12, 0);
        if (!bar) lagg(ned, new T.CylinderGeometry(r * .98, r * .9, .05, 14), tygM, 0, -.225, 0);
        var m = o.vantar ? ull : hud, k = o.vantar ? 1.25 : 1;
        klot(ned, .057 * k, m, 0, -.29, 0, .85, 1.15, .75); klot(ned, .024 * k, m, .046 * k, -.27, -z * .12, .85, 1.3, .85);
        ned.position.y = -.27; led.add(ned); led.position.set(0, 1.25, z * tj); led.rotation.x = z > 0 ? -.1 : .1; bal.add(led);
        return [led, ned];
      }
      function ben(z) {
        var led = new T.Group(), ned = new T.Group(), kort = o.shorts;
        lagg(led, new T.CapsuleGeometry(kort ? .068 : .092, .24, 6, 16), kort ? hud : byx, 0, -.17, 0);
        if (kort) lagg(led, new T.CylinderGeometry(.1, .118, .3, 18), byx, 0, -.13, 0);
        lagg(ned, new T.CapsuleGeometry(kort ? .058 : .08, .22, 6, 16), kort ? hud : byx, 0, -.15, 0);
        if (kort) lagg(ned, new T.CylinderGeometry(.062, .06, .09, 14), VIT, 0, -.28, 0);
        else if (!o.stovlar) lagg(ned, new T.CylinderGeometry(.084, .088, .045, 16), mat('#4d66a0', { r: .85 }), 0, -.27, 0);
        klot(ned, .1, sko, .055, -.345, 0, 1.5, .72, .86);
        lagg(ned, new T.CylinderGeometry(.1, .1, .036, 22), sula, .055, -.391, 0).scale.set(1.46, 1, .86);
        if (o.stovlar) {
          lagg(ned, new T.CylinderGeometry(.1, .088, .19, 18), sko, 0, -.25, 0);
          lagg(ned, new T.TorusGeometry(.094, .024, 8, 20), mat('#e8d3b4', { r: 1 }), 0, -.155, 0, Math.PI / 2);
        } else [.05, .09].forEach(function (x) { lagg(ned, new T.CapsuleGeometry(.008, .06, 3, 6), sula, x + .02, -.279 - x * .16, 0, Math.PI / 2); });
        ned.position.y = -.36; led.add(ned); led.position.set(0, .795, z); kropp.add(led);
        return [led, ned];
      }
      var bv = ben(-.1), bh = ben(.1), av = arm(-.245), ah = arm(.245);

      // ── Huvudet ──
      lagg(huvud, new T.CylinderGeometry(.062, .07, .14, 16), hud, 0, 0, 0);
      klot(huvud, .215, hud, .01, .215, 0, .97, 1.03, .97);
      [-1, 1].forEach(function (z) {
        klot(huvud, .046, hud, -.005, .2, z * .207, .75, 1.1, .6);
        klot(huvud, .036, kind, .163, .15, z * .122, .35, .75, 1).rotation.y = -z * .6;
        lagg(huvud, new T.CapsuleGeometry(.0095, .046, 4, 8), har, .19, .292, z * .08, Math.PI / 2 + z * .16);
      });
      klot(huvud, .029, mat('#eab38d', { r: .6 }), .222, .188, 0, .9, .85, 1);
      lagg(huvud, new T.TorusGeometry(.05, .0095, 8, 18, Math.PI * .8), mat('#a8473f', { r: .6 }), .196, .148, 0, 0, Math.PI / 2, Math.PI * 1.1).scale.y = .75;
      var ogon = [];
      if (o.solglasogon) {
        [-1, 1].forEach(function (z) {
          lagg(huvud, new T.CylinderGeometry(.062, .062, .022, 22), svart, .207, .225, z * .08, 0, -z * .22, Math.PI / 2).scale.x = .86;
          klot(huvud, .012, VIT, .224, .243, z * .08 + .016, .3, 1.4, 1);
          slang(huvud, [[.2, .235, z * .135], [.12, .235, z * .2], [0, .225, z * .222]], .009, svart);
        });
        lagg(huvud, new T.CapsuleGeometry(.009, .04, 4, 8), svart, .222, .235, 0, Math.PI / 2);
      } else [-1, 1].forEach(function (z) {
        var oga = new T.Group(); oga.position.set(.199, .225, z * .08); oga.rotation.y = -z * .3;
        klot(oga, .03, svart, 0, 0, 0, .5, 1.25, .9); klot(oga, .0105, VIT, .014, .014, .008, .6, 1, 1); huvud.add(oga); ogon.push(oga);
      });

      // Håret syns under mössan också
      lagg(huvud, new T.SphereGeometry(.226, 28, 18, 0, Math.PI * 2, 0, Math.PI * .5), har, -.008, .222, 0, 0, 0, o.mossa ? .62 : .42);
      if (o.mossa) {
        var m = new T.Group(); m.position.set(0, .262, 0); m.rotation.z = .16; huvud.add(m);
        lagg(m, new T.SphereGeometry(.232, 28, 16, 0, Math.PI * 2, 0, Math.PI * .5), ull, 0, 0, 0).scale.y = .98;
        var kant = new T.TorusGeometry(.218, .042, 10, 96), pos = kant.attributes.position;       // ribbstickad kant
        for (var i = 0; i < pos.count; i++) { var kr = 1 + .022 * Math.cos(Math.atan2(pos.getY(i), pos.getX(i)) * 30); pos.setXY(i, pos.getX(i) * kr, pos.getY(i) * kr); }
        kant.computeVertexNormals(); lagg(m, kant, ullM, 0, .02, 0, Math.PI / 2);
        lagg(m, new T.IcosahedronGeometry(.075, 1), VIT, 0, .265, 0);
      } else [[.15, .372, -.1, .5], [.178, .366, -.03, .3], [.176, .366, .045, .05], [.145, .37, .112, -.3], [-.02, .455, .02, .2]].forEach(function (p, n) {      // lugg och en virvel
        var l = klot(huvud, n === 4 ? .06 : .066, har, p[0], p[1], p[2], .75, .62, 1.15); l.rotation.set(p[3], 0, -.55);
      });
      huvud.position.set(0, 1.4, 0); bal.add(huvud);

      var ande = null;
      if (o.halsduk) {
        lagg(bal, new T.TorusGeometry(.125, .056, 12, 26), ull, .005, 1.385, 0, Math.PI / 2, .1).scale.set(1, 1.08, 1);
        klot(bal, .06, ullM, .15, 1.345, .075, .8, 1, 1);
        lagg(bal, lada(.045, .25, .1, .02), ull, .205 * tj, 1.21, .085, 0, 0, .1); lagg(bal, lada(.05, .035, .104, .015), ullM, .215 * tj, 1.115, .085, 0, 0, .1);
        ande = new T.Group(); lagg(ande, lada(.34, .1, .045, .02), ull, -.17, 0, 0); lagg(ande, lada(.04, .104, .05, .015), ullM, -.3, 0, 0); ande.position.set(-.13, 1.375, .06); bal.add(ande);
      }
      if (o.vaska) {
        var vm = mat('#ff7a5c', { r: .65 }), vk = mat('#c94f3a', { r: .7 }), bak = -.29 * tj;
        lagg(bal, lada(.2, .42, .33, .075), vm, bak, 1.09, 0); lagg(bal, lada(.09, .19, .25, .04), vk, bak - .1, 1, 0);
        lagg(bal, lada(.21, .1, .335, .045), vk, bak, 1.265, 0); lagg(bal, new T.TorusGeometry(.04, .012, 8, 16), vk, bak + .02, 1.325, 0, 0, Math.PI / 2);
        [-1, 1].forEach(function (z) { slang(bal, [[-.16, 1.29], [-.04, 1.352], [.09, 1.315], [.172, 1.2], [.19, 1.05], [.1, .95], [-.12, .9]].map(function (p, n) { return [p[0] * tj, p[1], z * (n > 4 ? .15 + (n - 4) * .045 : .13) * tj]; }), .02, vk); });
      }
      if (o.paraply) {                                            // i höger hand, med uppfälld skärm
        var pa = new T.Group(), duk = new T.SphereGeometry(.74, 32, 8, 0, Math.PI * 2, 0, Math.PI * .36), dp = duk.attributes.position;
        for (var j = 0; j < dp.count; j++) {                      // åtta våder: tyget bågnar mellan spröten
          var vin = Math.atan2(dp.getZ(j), dp.getX(j)), ut = Math.hypot(dp.getX(j), dp.getZ(j)) / .67;
          dp.setY(j, (dp.getY(j) + Math.abs(Math.sin(vin * 4)) * .06 * ut * ut) * .8);
        }
        duk.computeVertexNormals();
        lagg(pa, new T.CylinderGeometry(.014, .014, 1.12, 8), STAL, 0, .4, 0); lagg(pa, duk, mat('#ef5350', { r: .55, s: T.DoubleSide }), 0, .42, 0);
        lagg(pa, new T.ConeGeometry(.02, .09, 10), STAL, 0, 1.05, 0); lagg(pa, new T.TorusGeometry(.045, .016, 8, 16, Math.PI), MORK, .045, -.16, 0, 0, 0, Math.PI);
        pa.position.set(.3, 1.3, .34); bal.add(pa);
      }
      kropp.add(bal); g.add(kropp); g.scale.setScalar(.98);
      return { g: g, ande: ande, kor: function (t, star, vind) {
        var s = Math.sin(t * 4.2), c = Math.cos(t * 4.2), v = 0;
        if (star) { s = Math.sin(t * 1.4) * .06; c = 0; var p = t % 8; v = p > 4 && p < 6.4 ? Math.sin((p - 4) / 2.4 * Math.PI) : 0; v = Math.min(1, v * 1.8); }
        bv[0].rotation.z = s * .55; bh[0].rotation.z = -s * .55;
        bv[1].rotation.z = -Math.max(0, c) * .8; bh[1].rotation.z = -Math.max(0, -c) * .8;
        av[0].rotation.z = -s * .55; ah[0].rotation.z = s * .55; av[1].rotation.z = ah[1].rotation.z = star ? .22 : .6;
        av[0].rotation.x = .1 + v * 2.15; av[1].rotation.x = v * (.45 + Math.sin(t * 9) * .35);      // vinkar ibland när den står
        if (o.paraply) { ah[0].rotation.z = .6; ah[0].rotation.x = -.28; ah[1].rotation.z = 1.45; }
        if (ande) { ande.rotation.y = Math.sin(t * 5) * .25; ande.rotation.z = .9 - Math.min(1, (vind || 2) / 9) * .9 + Math.sin(t * 7) * .12; }
        bal.rotation.y = star ? 0 : s * .1; bal.rotation.z = star ? 0 : -.05; huvud.rotation.y = star ? Math.sin(t * .7) * .2 : -s * .08; huvud.rotation.x = star ? Math.sin(t * .9) * .05 : 0;
        var blink = t % 3.7 < .12 ? .12 : 1; ogon.forEach(function (e) { e.scale.y = blink; });
        kropp.position.y = star ? Math.sin(t * 1.8) * .008 : Math.abs(c) * .035;
      }, gupp: 0 };
    }

    var bygg = {
      'buss': function (f) {
        var g = new T.Group(), hj = [], kar = mat(f);
        lagg(g, lada(2.5, .98, .84, .08), kar, 0, .72);
        lagg(g, lada(2.42, .16, .8, .05), VIT, 0, 1.25);
        fonsterrad(g, -1.12, .82, 5, .9, .4, .425);
        lagg(g, new T.BoxGeometry(.03, .56, .7), GLAS, 1.245, .86, 0);
        lagg(g, new T.BoxGeometry(.3, .72, .02), GLAS, 1.0, .68, .43);      // dörren
        lagg(g, new T.BoxGeometry(.04, .13, .5), LJUS, 1.245, 1.2, 0);      // linjeskylten
        [-.29, .29].forEach(function (z) {
          lagg(g, new T.BoxGeometry(.04, .09, .16), LJUS, 1.25, .42, z);
          lagg(g, new T.BoxGeometry(.04, .14, .1), BAK, -1.25, .46, z);
        });
        hjul(g, hj, -.72, .2, .38, .13); hjul(g, hj, .68, .2, .38, .13);
        return { g: g, kor: snurra(hj), gupp: .016 };
      },
      'tåg': function (f) {
        var g = new T.Group(), kar = mat('#eef2f8'), rand = mat(f);
        // Nosen är låg och lång, som på ett snabbtåg
        lagg(g, profil([[-1.5, .2], [1.35, .2], [1.62, .24, 1.5, .4], [1.2, .92, .66, 1.02], [-1.5, 1.02]], .78, .07), kar, -.05);
        // Vindrutan följer nosens kurva, en aning utanpå karossen
        function nos(p, ut) {
          var q = 1 - p, x = q * q * 1.5 + 2 * q * p * 1.2 + p * p * .66, y = q * q * .4 + 2 * q * p * .92 + p * p * 1.02,
              dx = 2 * q * -.3 + 2 * p * -.54, dy = 2 * q * .52 + 2 * p * .1, d = Math.hypot(dx, dy);
          return [x - .05 + dy / d * ut, y - dx / d * ut];
        }
        var ruta = [], inre = [];
        for (var i = 0; i <= 8; i++) { ruta.push(nos(.34 + i * .05, .06)); inre.unshift(nos(.34 + i * .05, -.02)); }
        lagg(g, profil(ruta.concat(inre), .6, .03), GLAS);
        lagg(g, new T.BoxGeometry(2.2, .1, .8), rand, -.42, .42);
        fonsterrad(g, -1.48, .5, 7, .76, .24, .4);
        lagg(g, new T.BoxGeometry(2.7, .16, .56), MORK, -.12, .14);
        lagg(g, new T.BoxGeometry(.5, .05, .4), STAL, -.8, 1.12);
        lagg(g, new T.BoxGeometry(.03, .34, .03), STAL, -.72, 1.25, 0, 0, 0, .6);
        lagg(g, new T.BoxGeometry(.04, .03, .6), STAL, -.82, 1.39);
        [-.24, .24].forEach(function (z) { lagg(g, new T.SphereGeometry(.055, 10, 8), LJUS, 1.47, .5, z); });
        return { g: g, kor: function () {}, gupp: .006 };
      },
      'spårvagn': function (f) {
        var g = new T.Group(), kar = mat(f);
        [-.68, .68].forEach(function (x) {
          lagg(g, lada(1.24, .6, .74, .06), kar, x, .5);
          lagg(g, lada(1.24, .46, .72, .07), VIT, x, .98);
        });
        lagg(g, new T.BoxGeometry(.14, .86, .6), MORK, 0, .7);              // dragspelet
        fonsterrad(g, -1.24, -.14, 3, .92, .3, .375); fonsterrad(g, .14, 1.1, 3, .92, .3, .375);
        lagg(g, new T.BoxGeometry(.03, .44, .58), GLAS, 1.305, .92);
        lagg(g, new T.BoxGeometry(.03, .1, .36), LJUS, 1.31, 1.17);
        lagg(g, new T.BoxGeometry(2.2, .14, .5), MORK, 0, .14);
        // Strömavtagaren: två armar i vinkel upp till ledningen
        lagg(g, new T.BoxGeometry(.5, .025, .025), STAL, -.5, 1.34, 0, 0, 0, .6);
        lagg(g, new T.BoxGeometry(.5, .025, .025), STAL, -.5, 1.6, 0, 0, 0, -.6);
        lagg(g, new T.BoxGeometry(.04, .025, .56), STAL, -.7, 1.74);
        lagg(g, new T.BoxGeometry(5, .015, .015), STAL, 0, 1.76);
        [-.24, .24].forEach(function (z) { lagg(g, new T.BoxGeometry(.03, .08, .12), LJUS, 1.31, .42, z); });
        return { g: g, kor: function () {}, gupp: .008 };
      },
      'tunnelbana': function (f) {
        var g = new T.Group(), kar = mat('#dfe6ef', { r: .28, m: .45 }), rand = mat(f);
        lagg(g, lada(2.5, .92, .84, .1), kar, 0, .68);
        lagg(g, new T.BoxGeometry(2.42, .13, .86), rand, 0, .4);
        fonsterrad(g, -1.14, 1.1, 6, .86, .3, .425);
        [-.62, .45].forEach(function (x) { [-.43, .43].forEach(function (z) { lagg(g, new T.BoxGeometry(.3, .66, .02), rand, x, .62, z); }); });
        lagg(g, new T.BoxGeometry(.03, .42, .7), GLAS, 1.25, .86);
        lagg(g, new T.BoxGeometry(.04, .12, .34), LJUS, 1.25, 1.06);
        lagg(g, new T.BoxGeometry(2.1, .14, .5), MORK, 0, .15);
        [-.28, .28].forEach(function (z) { lagg(g, new T.CylinderGeometry(.06, .06, .04, 14), LJUS, 1.255, .44, z, 0, 0, Math.PI / 2); });
        return { g: g, kor: function () {}, gupp: .008 };
      },
      'bil': function (f) {
        var g = new T.Group(), hj = [], lack = mat(f, { r: .22, m: .25 });
        lagg(g, profil([[-1.16, .3], [1.14, .3], [1.22, .34, 1.2, .5], [1.1, .66, .72, .7], [-1.1, .74], [-1.22, .6, -1.16, .3]], .92, .07), lack);
        lagg(g, profil([[-.98, .72], [.66, .7], [.36, 1.02, .06, 1.1], [-.5, 1.12], [-.84, 1.06, -.98, .72]], .74, .06), GLAS);
        lagg(g, lada(.86, .05, .72, .02), lack, -.24, 1.17);
        [-.32, .32].forEach(function (z) {
          lagg(g, new T.BoxGeometry(.06, .08, .2), LJUS, 1.25, .5, z);
          lagg(g, new T.BoxGeometry(.05, .07, .22), BAK, -1.2, .6, z);
          lagg(g, new T.BoxGeometry(.1, .07, .1), lack, .46, .8, z * 1.6);
        });
        lagg(g, new T.BoxGeometry(2.1, .12, .84), MORK, 0, .26);
        hjul(g, hj, -.72, .23, .42, .15); hjul(g, hj, .74, .23, .42, .15);
        return { g: g, kor: snurra(hj), gupp: .012 };
      },
      'cykel': function (f) {
        var g = new T.Group(), ram = mat(f, { r: .25, m: .3 }), hj = [], R = .46;
        function ror(a, b, r, m) {
          var d = new T.Vector3(b[0] - a[0], b[1] - a[1], (b[2] || 0) - (a[2] || 0)), n = lagg(g, new T.CylinderGeometry(r, r, d.length(), 10), m);
          n.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((a[2] || 0) + (b[2] || 0)) / 2);
          n.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
        }
        [-.72, .72].forEach(function (x) {
          var h = new T.Group();
          lagg(h, new T.TorusGeometry(R, .045, 10, 34), GUMMI);
          lagg(h, new T.TorusGeometry(R - .055, .018, 8, 34), STAL);
          for (var i = 0; i < 6; i++) lagg(h, new T.CylinderGeometry(.007, .007, R * 1.85, 5), STAL, 0, 0, 0, 0, 0, i * Math.PI / 6);
          lagg(h, new T.CylinderGeometry(.05, .05, .13, 12), STAL, 0, 0, 0, Math.PI / 2);
          h.position.set(x, R + .045, 0); g.add(h); hj.push(h);
        });
        var bak = [-.72, .5], vev = [-.12, .42], sadel = [-.3, 1.06], styr = [.48, 1.08], fram = [.72, .5];
        ror(bak, vev, .03, ram); ror(bak, sadel, .026, ram); ror(vev, sadel, .038, ram); ror(sadel, styr, .038, ram);
        ror(vev, styr, .042, ram); ror(styr, fram, .032, ram); ror(sadel, [-.34, 1.2], .022, STAL); ror(styr, [.45, 1.26], .024, STAL);
        lagg(g, lada(.36, .08, .18, .035), MORK, -.35, 1.23);
        ror([.45, 1.26, -.28], [.45, 1.26, .28], .024, STAL);
        [-.28, .28].forEach(function (z) { ror([.45, 1.26, z], [.3, 1.24, z], .032, GUMMI); });
        lagg(g, new T.SphereGeometry(.055, 12, 8), LJUS, .62, 1.06);
        var pedal = new T.Group();
        lagg(pedal, new T.TorusGeometry(.12, .02, 8, 20), STAL, 0, 0, .05);
        lagg(pedal, new T.BoxGeometry(.035, .2, .03), STAL, 0, -.1, .1); lagg(pedal, new T.BoxGeometry(.035, .2, .03), STAL, 0, .1, -.1);
        lagg(pedal, new T.BoxGeometry(.16, .035, .12), GUMMI, 0, -.2, .17); lagg(pedal, new T.BoxGeometry(.16, .035, .12), GUMMI, 0, .2, -.17);
        pedal.position.set(vev[0], vev[1], 0); g.add(pedal);
        return { g: g, kor: function (t) { hj.forEach(function (h) { h.rotation.z = -t * 4.5; }); pedal.rotation.z = -t * 2.4; }, gupp: .01 };
      },
      'gång': function (f) { return person({ jacka: f, halsduk: true, vaska: true }); },
      'flyg': function (f) {
        var g = new T.Group(), plan = new T.Group(), rand = mat(f), d = 2;
        function vinge(p, tjock, m, x, y, z, spegel, sta) {
          var s = new T.Shape(); p.forEach(function (q, i) { i ? s.lineTo(q[0], q[1]) : s.moveTo(q[0], q[1]); });
          var geo = new T.ExtrudeGeometry(s, { depth: tjock, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, bevelSegments: 2 });
          var n = lagg(plan, geo, m, x, y, z, sta ? 0 : Math.PI / 2);
          if (spegel) n.scale.y = -1;
          n.material.side = d;
        }
        lagg(plan, new T.CapsuleGeometry(.235, 1.75, 10, 24), VIT, 0, 0, 0, 0, 0, Math.PI / 2);
        lagg(plan, new T.ConeGeometry(.225, .6, 24), VIT, -1.12, .035, 0, 0, 0, Math.PI / 2);
        lagg(plan, profil([[.92, .06], [1.06, .07], [.98, .16, .9, .17]], .24, .03), GLAS);
        for (var i = 0; i < 9; i++) [-1, 1].forEach(function (z) { lagg(plan, new T.BoxGeometry(.075, .08, .02), GLAS, -.72 + i * .18, .06, z * .229); });
        [false, true].forEach(function (sp) {
          vinge([[.34, .12], [-.3, 1.28], [-.52, 1.28], [-.22, .12]], .035, VIT, 0, -.04, 0, sp);
          vinge([[-1.05, .05], [-1.34, .5], [-1.48, .5], [-1.36, .05]], .028, rand, 0, .1, 0, sp);
          var z = sp ? -.5 : .5;
          lagg(plan, new T.CylinderGeometry(.095, .075, .34, 18), rand, .16, -.17, z, 0, 0, -Math.PI / 2);
          lagg(plan, new T.CylinderGeometry(.075, .075, .02, 18), MORK, .335, -.17, z, 0, 0, -Math.PI / 2);
        });
        vinge([[-.92, .12], [-1.26, .74], [-1.5, .74], [-1.4, .1]], .04, rand, 0, 0, -.02, false, true);
        plan.position.y = .98; plan.rotation.z = .14; plan.scale.setScalar(.98); g.add(plan);
        return { g: g, kor: function (t) { plan.rotation.x = Math.sin(t * .9) * .16; plan.position.y = .98 + Math.sin(t * 1.3) * .06; }, gupp: 0 };
      }
    };

    // ─── Marken: en bit av vägen, rälsen eller himlen som rullar bakåt ────────────
    function mark(typ, farg) {
      var g = new T.Group(), rullar = [], L = 3.6, B = 1.9;
      function platta(m, b, y, h) { return lagg(g, lada(L, h || .14, b || B, .05), m, 0, y == null ? -.08 : y, 0); }
      // Något som upprepas längs vägen, växer fram vid kanten och krymper bort vid den andra
      function rad(antal, gor) {
        for (var i = 0; i < antal; i++) { var d = gor(i); d.userData.p = i / antal; g.add(d); rullar.push(d); }
      }
      function sak(geo, m, y, z) { var n = new T.Mesh(geo, m), h = new T.Group(); n.position.set(0, y, z || 0); h.add(n); return h; }
      var asfalt = mat('#3a4353', { r: .95 }), gras = mat('#3f8f5b', { r: 1 }), streck = mat('#ffe08a', { r: .8 });
      function trad(z) {
        var h = new T.Group();
        lagg(h, new T.CylinderGeometry(.035, .05, .28, 8), mat('#7a5536', { r: 1 }), 0, .14, z);
        lagg(h, new T.ConeGeometry(.22, .42, 9), gras, 0, .46, z); lagg(h, new T.ConeGeometry(.16, .34, 9), mat('#55ab70', { r: 1 }), 0, .7, z);
        return h;
      }
      function lampa(z) {
        var h = new T.Group();
        lagg(h, new T.CylinderGeometry(.018, .026, 1.15, 8), STAL, 0, .57, z); lagg(h, new T.BoxGeometry(.04, .03, .34), STAL, 0, 1.15, z + .15);
        lagg(h, new T.SphereGeometry(.06, 10, 8), LJUS, 0, 1.12, z + .3);
        return h;
      }
      function rals(y) { [-.3, .3].forEach(function (z) { lagg(g, new T.BoxGeometry(L - .1, .05, .05), STAL, 0, y, z); }); }
      if (typ === 'vag') {
        platta(asfalt); rad(5, function () { return sak(new T.BoxGeometry(.36, .012, .06), streck, 0, .7); }); rad(2, function () { return lampa(-.84); });
      } else if (typ === 'rals' || typ === 'tunnel') {
        platta(mat(typ === 'rals' ? '#6b6258' : '#343b4a', { r: 1 })); rad(11, function () { return sak(new T.BoxGeometry(.12, .05, .9), mat(typ === 'rals' ? '#7a5a40' : '#566074', { r: 1 }), .01); }); rals(.055);
        if (typ === 'rals') rad(3, function (i) { return trad(i % 2 ? -.84 : -.8); });
        else {                                                   // tunnelns valv, öppet mot betraktaren
          rad(4, function () { return sak(new T.TorusGeometry(1, .035, 8, 26, Math.PI * .5), mat('#8d99b3', { r: .6 }), .42).rotateY(Math.PI / 2); });
          [[.06, .5], [.28, .8], [.5, 1]].forEach(function (a, i) {       // ledningar och ljuslist längs valvet
            var v = a[0] * Math.PI;
            lagg(g, new T.BoxGeometry(L - .2, .03, .03), i === 1 ? LJUS : mat(farg), 0, .42 + Math.sin(v), -Math.cos(v));
          });
        }
      } else if (typ === 'gaturals') {
        platta(mat('#4b5568', { r: 1 })); rad(6, function () { return sak(new T.BoxGeometry(.03, .01, 1.8), mat('#5d6880', { r: 1 }), 0); }); rals(0); rad(2, function () { return lampa(-.84); });
      } else if (typ === 'cykelvag') {
        platta(gras); lagg(g, new T.BoxGeometry(L - .12, .02, 1.05), mat('#a4553f', { r: 1 }), 0, 0, 0); rad(4, function () { return sak(new T.BoxGeometry(.3, .012, .05), VIT, .015, .4); }); rad(3, function (i) { return trad(i % 2 ? -.8 : -.72); });
      } else if (typ === 'gras') {
        platta(gras); rad(7, function (i) { return sak(new T.CylinderGeometry(.15, .17, .04, 10), mat('#a9b3bf', { r: 1 }), .005, i % 2 ? .13 : -.13); }); rad(3, function (i) { return trad(i % 2 ? -.8 : -.7); });
        rad(5, function (i) { return sak(new T.SphereGeometry(.045, 8, 6), mat(['#ffd54f', '#f48fb1', '#ffffff'][i % 3]), .05, .62 + (i % 2) * .16); });
      } else {
        var moln = mat('#ffffff', { r: 1, e: '#9fb8ff', ei: .18 });
        [[0, -.1, -.7, 1.15], [.33, .05, .75, .9], [.62, -.05, -.2, 1.3], [.85, .25, .95, .7]].forEach(function (c) {
          var h = new T.Group();
          [[0, 0, .24], [.25, -.04, .18], [-.26, -.05, .17], [.08, .1, .17]].forEach(function (b) { lagg(h, new T.SphereGeometry(b[2] * c[3], 14, 10), moln, b[0] * c[3], c[1] + b[1], c[2]); });
          h.userData.p = c[0]; g.add(h); rullar.push(h);
        });
      }
      return { g: g, rulla: function (t) {
        rullar.forEach(function (d) {
          var p = (d.userData.p + 1e3 - t * .24) % 1, kant = Math.min(p, 1 - p) * 9;
          d.position.x = (p - .5) * (L - .3); d.scale.setScalar(Math.max(.001, Math.min(1, kant)));
        });
      } };
    }

    function skugga() {
      var c = document.createElement('canvas'); c.width = c.height = 64;
      var x = c.getContext('2d'), r = x.createRadialGradient(32, 32, 4, 32, 32, 32);
      r.addColorStop(0, 'rgba(0,0,0,.6)'); r.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = r; x.fillRect(0, 0, 64, 64);
      return new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false });
    }
    var skuggmat = null;

    /** En färdig liten scen för ett färdmedel: modell, mark, ljus och kamera. */
    function kortscen(namn) {
      var v = VAL[namn], s = new T.Scene(), vrid = new T.Group(), m = bygg[namn](v.f), k = mark(v.mark, v.f);
      s.add(new T.HemisphereLight('#dcebff', '#3a3550', 1.9));
      var sol = new T.DirectionalLight('#fff3dc', 2.6); sol.position.set(2.2, 5, 5.5); s.add(sol);
      var fram = new T.DirectionalLight('#ffffff', 1.1); fram.position.set(-1.5, 1, 6); s.add(fram);
      var kant = new T.DirectionalLight(v.f, 1.8); kant.position.set(-4, 2.5, -3); s.add(kant);
      vrid.add(m.g); vrid.add(k.g);
      if (v.mark !== 'himmel') {
        skuggmat = skuggmat || skugga();
        var sk = new T.Mesh(new T.PlaneGeometry(namn === 'gång' ? 1 : 3, namn === 'cykel' || namn === 'gång' ? .7 : 1.5), skuggmat);
        sk.rotation.x = -Math.PI / 2; sk.position.y = .035; vrid.add(sk);
      }
      vrid.position.y = -.62; s.add(vrid);
      var kam = new T.PerspectiveCamera(27, 1, .1, 40);
      return { scen: s, kam: kam, vag: 0, fart: 1, lx: 0, ly: 0, tx: 0, ty: 0,
        rita: function (dt, t, bredd, hojd, fokus) {
          this.fart += ((fokus ? 2.6 : 1) - this.fart) * Math.min(1, dt * 5);
          this.vag += dt * this.fart;
          this.lx += (this.tx - this.lx) * Math.min(1, dt * 7); this.ly += (this.ty - this.ly) * Math.min(1, dt * 7);
          m.kor(this.vag); k.rulla(this.vag);
          m.g.position.y = m.gupp * Math.sin(this.vag * 11);
          vrid.rotation.y = -.62 + Math.sin(t * .55 + v.namn.length) * .13 + this.lx * .55;
          vrid.rotation.x = this.ly * .18;
          kam.aspect = bredd / hojd;
          // Hela modellen ska få plats på bredden även när kortet är smalt
          var av = Math.max(bredd > 240 ? 7.5 : 5.9, 8.1 / kam.aspect);
          kam.position.set(0, av * .36, av); kam.lookAt(0, .02, 0); kam.updateProjectionMatrix();
        } };
    }
    // Byggdelarna delas med resultatets väderscen (vader-resultat.js)
    kortscen.delar = { bygg: bygg, person: person, mat: mat, lagg: lagg, lada: lada };
    return kortscen;
  }

  // ─── Ritaren: en enda duk över alla korten, så att telefonen bara har en WebGL-yta ──
  function ritare(T, vard, rutor) {
    var r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' }), duk = r.domElement, forra = 0, hast = 0, synlig = true;
    duk.className = 'vkf-duk'; duk.setAttribute('aria-hidden', 'true');
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    vard.appendChild(duk);
    function storlek() {
      var b = vard.clientWidth, h = vard.clientHeight;
      if (b && h && (duk.clientWidth !== b || duk.clientHeight !== h)) r.setSize(b, h);
      return b && h;
    }
    function bild(nu) {
      hast = 0;
      if (!duk.isConnected) return r.dispose();
      if (!synlig || document.hidden || !storlek()) return;         // startas igen av lyssnarna nedan
      var dt = Math.min(.05, (nu - (forra || nu)) / 1000), vr = vard.getBoundingClientRect(); forra = nu;
      r.setScissorTest(false); r.clear(); r.setScissorTest(true);
      rutor.forEach(function (q) {
        var k = q.el.getBoundingClientRect(), x = k.left - vr.left, y = vr.bottom - k.bottom;
        if (!k.width) return;
        r.setViewport(x, y, k.width, k.height); r.setScissor(x, y, k.width, k.height);
        q.scen.rita(lugnt ? 0 : dt, lugnt ? 1 : nu / 1000, k.width, k.height, q.fokus && q.fokus());
        r.render(q.scen.scen, q.scen.kam);
      });
      if (!lugnt) starta();
    }
    function starta() { if (!hast) hast = requestAnimationFrame(bild); }
    function ater() { forra = 0; starta(); }
    new IntersectionObserver(function (e) { synlig = e[e.length - 1].isIntersecting; if (synlig) ater(); }, { rootMargin: '60px' }).observe(vard);
    if (window.ResizeObserver) new ResizeObserver(ater).observe(vard);
    document.addEventListener('visibilitychange', ater);
    starta();
    return { starta: ater };
  }

  // ─── Korten ────────────────────────────────────────────────────────────────────
  function gorKort(steg) {
    var knappar = [].slice.call(steg.querySelectorAll('button[onclick*="_select"]')), rutor = [];
    if (!knappar.length || steg.classList.contains('vkf')) return;
    var galler = knappar[0].parentNode;
    steg.classList.add('vkf'); galler.removeAttribute('style'); galler.className = 'vkf-galler';
    var rubrik = steg.querySelector('p'); if (rubrik) { rubrik.removeAttribute('style'); rubrik.className = 'vkf-rubrik'; }
    knappar.forEach(function (b, i) {
      var namn = (b.getAttribute('onclick').match(/\('([^']+)'\)\s*;?\s*$/) || [])[1], v = VAL[namn];
      if (!v) return;
      b.type = 'button'; b.removeAttribute('style'); b.className = 'vkf-kort';
      b.style.setProperty('--f', v.f); b.style.setProperty('--i', i);
      b.innerHTML = '<span class="vkf-scen"><span class="vkf-emoji" aria-hidden="true"></span></span><span class="vkf-namn"></span>';
      b.querySelector('.vkf-emoji').textContent = v.emoji; b.querySelector('.vkf-namn').textContent = v.namn;
      rutor.push({ namn: namn, kort: b, el: b.querySelector('.vkf-scen'), fokus: function () { return b.matches(':hover, :focus-visible, :active'); } });
      if (!lugnt && window.matchMedia && matchMedia('(hover: hover)').matches) {
        var ruta = rutor[rutor.length - 1];
        b.addEventListener('pointermove', function (e) {
          var k = b.getBoundingClientRect(), x = (e.clientX - k.left) / k.width - .5, y = (e.clientY - k.top) / k.height - .5;
          b.style.setProperty('--ry', (x * 14).toFixed(1) + 'deg'); b.style.setProperty('--rx', (-y * 12).toFixed(1) + 'deg');
          if (ruta.scen) { ruta.scen.tx = x; ruta.scen.ty = y; }
        });
        b.addEventListener('pointerleave', function () {
          b.style.removeProperty('--ry'); b.style.removeProperty('--rx');
          if (ruta.scen) ruta.scen.tx = ruta.scen.ty = 0;
        });
      }
    });

    // 3D-biblioteket hämtas först när besökaren är på väg till valet
    var startat = false, verk = null;
    function hamtaVerk() {
      return laddaThree().then(function (T) { return verk || (verk = { T: T, bygg: verkstad(T) }); });
    }
    function tand() {
      if (startat) return; startat = true;
      hamtaVerk().then(function (v) {
        var T = v.T, bygg = v.bygg;
        rutor.forEach(function (q) { q.scen = bygg(q.namn); });
        ritare(T, galler, rutor);
        galler.classList.add('vkf-tand');
      }).catch(function () { startat = false; });                   // emojin står kvar
    }
    vantescen(steg, hamtaVerk);
    var start = document.getElementById(steg.id.replace('step-transport', 'step-start'));
    if (start) start.addEventListener('click', tand);
    new IntersectionObserver(function (e, o) { if (e[e.length - 1].isIntersecting) { o.disconnect(); tand(); } }).observe(steg);
  }

  // Väntescenen: pluginet byter innehåll i rutan vid varje val, så vi tittar efter det. Den kopplas
  // innan biblioteket är nere: trycker någon före det byts scenen till 3D så fort det är klart.
  function vantescen(steg, hamtaVerk) {
    var ruta = document.getElementById(steg.id.replace('step-transport', 'loading-outfit'));
    if (!ruta || !window.MutationObserver) return;
    function byt() {
      if (ruta.querySelector('.vk-scene')) hamtaVerk().then(satt).catch(function () {});   // annars står pluginets scen kvar
    }
    function satt(v) {
      var gammal = ruta.querySelector('.vk-scene'), namn = ruta.dataset.vkf;
      if (!gammal || !VAL[namn]) return;
      var ny = document.createElement('div'); ny.className = 'vkf-vanta'; ny.style.setProperty('--f', VAL[namn].f);
      var yta = document.createElement('span'); yta.className = 'vkf-vanta-yta'; ny.appendChild(yta);
      gammal.replaceWith(ny);
      ritare(v.T, ny, [{ el: yta, scen: v.bygg(namn), fokus: function () { return true; } }]);
    }
    steg.addEventListener('click', function (e) {                    // före onclick-hanteraren
      var b = e.target.closest('.vkf-kort'); if (!b) return;
      ruta.dataset.vkf = (b.getAttribute('onclick').match(/\('([^']+)'\)\s*;?\s*$/) || [])[1];
    }, true);
    new MutationObserver(byt).observe(ruta, { childList: true });
  }

  function stil() {
    var s = document.createElement('style');
    s.textContent =
      '.vkf{padding:18px 16px 16px;border-radius:18px;border:1px solid rgba(125,190,255,.24);' +
        'background:radial-gradient(120% 90% at 50% -10%,#24508a 0%,#12294a 48%,#0a1729 100%);box-shadow:0 14px 38px rgba(4,12,28,.45),inset 0 1px 0 rgba(255,255,255,.1);}' +
      '.vkf .vkf-rubrik{margin:0 0 14px;text-align:center;font-size:17px;color:#eef6ff;letter-spacing:.2px;}' +
      '.vkf-galler{position:relative;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;perspective:900px;}' +
      '.vkf-duk{position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;transition:opacity .5s;}' +
      '.vkf-tand .vkf-duk,.vkf-vanta .vkf-duk{opacity:1;}' +
      '.vkf .vkf-kort{position:relative;display:block;width:100%;min-width:0;margin:0;padding:0 0 9px;cursor:pointer;border-radius:14px;overflow:hidden;' +
        'font:700 13px/1.2 inherit;font-family:inherit;color:#eaf4ff;border:1px solid color-mix(in srgb,var(--f) 38%,transparent);' +
        'background:linear-gradient(180deg,color-mix(in srgb,var(--f) 30%,#0f2038) 0%,#0f1f36 62%,#0b1728 100%);' +
        'box-shadow:0 3px 0 color-mix(in srgb,var(--f) 45%,#07101d),0 10px 20px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.16);' +
        'transform:rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .18s ease-out,box-shadow .25s,border-color .25s;' +
        'animation:vkf-in .55s cubic-bezier(.2,.9,.3,1.15) backwards;animation-delay:calc(var(--i)*55ms);}' +
      '.vkf .vkf-kort:hover,.vkf .vkf-kort:focus-visible{border-color:var(--f);outline:none;' +
        'box-shadow:0 5px 0 color-mix(in srgb,var(--f) 55%,#07101d),0 16px 28px rgba(0,0,0,.42),0 0 26px color-mix(in srgb,var(--f) 45%,transparent),inset 0 1px 0 rgba(255,255,255,.25);}' +
      '.vkf .vkf-kort:active{transform:translateY(3px);box-shadow:0 1px 0 #07101d,0 4px 10px rgba(0,0,0,.4);}' +
      '.vkf-scen{display:flex;align-items:center;justify-content:center;height:98px;}' +
      '.vkf-emoji{font-size:38px;line-height:1;transition:opacity .3s;}.vkf-emoji img{width:38px!important;height:38px!important;}' +
      '.vkf-tand .vkf-emoji{opacity:0;}' +
      '.vkf-namn{display:block;text-align:center;text-shadow:0 1px 3px rgba(0,0,0,.6);white-space:nowrap;}' +
      '.vkf-vanta{position:relative;height:220px;margin:0 0 12px;border-radius:18px;overflow:hidden;border:1px solid color-mix(in srgb,var(--f) 45%,transparent);' +
        'background:radial-gradient(90% 80% at 50% 20%,color-mix(in srgb,var(--f) 34%,#102340) 0%,#0c1a2f 75%);box-shadow:0 14px 34px rgba(4,12,28,.45);}' +
      '.vkf-vanta-yta{position:absolute;inset:0;}' +
      '@keyframes vkf-in{from{opacity:0;transform:translateY(26px) rotateX(-38deg) scale(.9);}}' +
      '@media(max-width:430px){.vkf{padding:14px 10px 12px;}.vkf-galler{grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;}.vkf-scen{height:92px;}}' +
      '@media(prefers-reduced-motion:reduce){.vkf .vkf-kort{animation:none;transition:none;}}';
    document.head.appendChild(s);
  }

  window.vk3d = { VAL: VAL, lugnt: lugnt, ladda: laddaThree, verkstad: verkstad, ritare: ritare };

  function boot() {
    var steg = document.querySelectorAll('[id^="vk_"][id$="-step-transport"]');
    if (!steg.length) return;
    stil();
    steg.forEach(gorKort);
    // Biblioteket hämtas i förväg. Annars hann man på en telefon trycka på ett kort medan det
    // ännu visade emoji, och 3D syntes först i väntescenen. Inget ritas här, bara nedladdningen.
    laddaThree().catch(function () {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
