/* VaderKlader — (c) 2026 Robert Andersson Kopler. Alla rattigheter forbehallna. */
// Väder & Kläder — uppstartssplash
// Visas första besöket per webbläsare: en ö i 3D där vädret går från regn till snö till sol och
// figuren byter kläder därefter. Auto-injiceras av WP-pluginens footer-script.
// Återspela med ?splash=1 eller window.vkReplaySplash().
// Trasiga WP-emojibilder blir emoji-text igen (2026-10-06). WordPress byter varje emoji mot en
// <img class="emoji"> från s.w.org, men dess onerror läser twemoji.parentNode i stället för
// bildens — svarar inte s.w.org står ALLA ikoner som trasiga bilder. data-error sätts först så
// att WP:s MutationObserver låter texten vara. Samma lagning i alla skript som laddas på en
// WP-sida; flaggan kopplar den en gång per sida. Bakgrund: caLagaTrasigaEmoji i car-advice-main.js.
(function () {
  try {
    if (window.elitrobbanEmojiLagad) return;
    window.elitrobbanEmojiLagad = true;
    function laga(img) {
      if (!img.parentNode || !img.alt) return;
      img.setAttribute('data-error', 'load-failed');
      img.parentNode.replaceChild(document.createTextNode(img.alt), img);
    }
    document.addEventListener('error', function (e) {
      var t = e.target;
      if (t && t.tagName === 'IMG' && t.classList && t.classList.contains('emoji')) laga(t);
    }, true);
    document.querySelectorAll('img.emoji').forEach(function (img) {
      if (img.complete && img.naturalWidth === 0) laga(img);
    });
  } catch (_) { /* utan lagningen ser sidan ut som förut */ }
})();

(function () {
  'use strict';

  var API = window.VK_API_URL || 'https://vaderklader-1.onrender.com';
  var SEEN_KEY = 'vk_splash_seen_v2';       // höjs när splashen byter utseende, så att alla ser den nya en gång
  var GPS_KEY  = 'vk_gps_position';
  var FORCE = /[?&]splash=1/.test(location.search);
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Tre väder på samma ö. Figuren byter kläder och färdmedel med vädret: det är vad appen gör.
  var FASER = [
    { namn: 'regn', emoji: '🌧️🧥☂️', rad: 'Regn? Då blir det regnjacka och paraply.', fard: 'buss',
      d: { temperature: 9, windSpeed: 5 }, v: { vader: 'regn', mangd: .8 }, p: { jacka: '#ffd54f', stovlar: true, paraply: true } },
    { namn: 'sno', emoji: '❄️🧣🧤', rad: 'Snö? Då blir det mössa och vinterjacka.', fard: 'tåg',
      d: { temperature: -6, windSpeed: 3 }, v: { vader: 'sno', mangd: 1 }, p: { jacka: '#42a5f5', tjock: true, mossa: true, halsduk: true, vantar: true, stovlar: true } },
    { namn: 'sol', emoji: '☀️👕🕶️', rad: 'Sol? Då räcker t-shirt och solglasögon.', fard: 'cykel',
      d: { temperature: 24, windSpeed: 2 }, v: { vader: 'sol', mangd: 0 }, p: { jacka: '#f472b6', tshirt: true, shorts: true, solglasogon: true } }
  ];
  var FAS_MS = 1750, VANTA_3D_MS = 1300;

  // Sparad position om den finns, annars Stockholm. Orten skrivs ut, så siffran aldrig ser ut
  // att gälla besökaren när den inte gör det.
  var plats = readGps();
  function readGps() {
    try {
      var o = JSON.parse(localStorage.getItem(GPS_KEY)) || {};
      var la = parseFloat(o.lat != null ? o.lat : o.latitude);
      var lo = parseFloat(o.lon != null ? o.lon : (o.lng != null ? o.lng : o.longitude));
      if (!isNaN(la) && !isNaN(lo)) return { lat: la, lon: lo, namn: 'Hos dig just nu' };
    } catch (e) {}
    return { lat: 59.3293, lon: 18.0686, namn: 'Stockholm just nu' };
  }
  function nr(v, dec) {
    return Number(v).toLocaleString('sv-SE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  function injectStyles() {
    if (document.getElementById('vksp-style')) return;
    var css = document.createElement('style');
    css.id = 'vksp-style';
    css.textContent = [
      '.vksp{position:fixed;inset:0;z-index:99999;overflow:hidden;display:flex;flex-direction:column;align-items:center;color:#fff;text-align:center;',
        "background:#16263f;font-family:'Segoe UI',system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif;transition:opacity .5s ease,transform .5s ease;}",
      '.vksp.vksp-out{opacity:0;transform:scale(1.04);pointer-events:none;}',
      // Himlen: ett lager per väder som tonar över i nästa. Botten är alltid mörk, där står texten.
      '.vksp-himmel{position:absolute;inset:0;opacity:0;transition:opacity .8s ease;}.vksp-himmel.pa{opacity:1;}',
      '.vksp-himmel.regn{background:linear-gradient(180deg,#22364f 0%,#48688c 50%,#1a2c46 78%,#0e1a2d 100%);}',
      '.vksp-himmel.sno{background:linear-gradient(180deg,#46648c 0%,#9db9d6 48%,#2b4669 78%,#13243d 100%);}',
      '.vksp-himmel.sol{background:linear-gradient(180deg,#2e86d8 0%,#8fcdf3 48%,#2a669c 78%,#123457 100%);}',
      // Scenen tar den höjd som blir över, så allt ryms på varje telefon utan att något skalas
      '.vksp-scen{position:relative;flex:1 1 0;min-height:0;width:100%;}',
      '.vksp-yta{position:absolute;inset:0;}.vksp-scen .vkf-duk{position:absolute;inset:0;opacity:0;transition:opacity .5s ease;}.vksp-scen.tand .vkf-duk{opacity:1;}',
      // Reserv utan WebGL: vädret och plaggen som emoji
      '.vksp-scen.utan::after{content:attr(data-e);position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:clamp(54px,17vw,110px);}',
      '.vksp-text{position:relative;width:100%;max-width:760px;padding:0 22px calc(24px + env(safe-area-inset-bottom));box-sizing:border-box;}',
      '.vksp-titel{margin:0;font-size:clamp(38px,9.5vw,64px);line-height:1.04;font-weight:800;letter-spacing:-.03em;color:#fff;text-shadow:0 4px 22px rgba(6,16,34,.5);}',
      '.vksp-rad{margin:10px 0 0;min-height:1.5em;font-size:clamp(16px,4.3vw,20px);line-height:1.5;font-weight:600;color:#fff;animation:vksp-in .4s ease-out;}',
      '.vksp-nu{margin:4px 0 0;min-height:1.5em;font-size:15px;line-height:1.5;color:#d3e5f8;}.vksp-nu b{color:#fff;}',
      '.vksp-stapel{display:flex;gap:6px;max-width:300px;margin:16px auto 0;}',
      '.vksp-stapel i{flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.24);overflow:hidden;}',
      '.vksp-stapel i::before{content:"";display:block;height:100%;border-radius:3px;background:#ffca28;transform:scaleX(0);transform-origin:0 50%;}',
      '.vksp-stapel i.gar::before{transform:scaleX(1);transition:transform ' + FAS_MS + 'ms linear;}.vksp-stapel i.klar::before{transform:scaleX(1);transition:transform .2s;}',
      '.vksp-teknik{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:18px 0 0;}',
      '.vksp-teknik span{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:10px;font-size:12.5px;font-weight:600;color:#eaf4ff;background:rgba(10,24,46,.55);border:1px solid rgba(255,255,255,.2);',
        'animation:vksp-in .45s cubic-bezier(.2,.9,.3,1.2) backwards;animation-delay:calc(.25s + var(--i)*110ms);}',
      '.vksp-teknik em{font-style:normal;}',
      '.rd-logo{display:block;flex-shrink:0;border-radius:4px;}.rd-pil{animation:rd-lyft 1.6s cubic-bezier(.4,0,.2,1) infinite;}',
      '@keyframes rd-lyft{0%{transform:translateY(2px);opacity:.3;}45%{transform:translateY(-1px);opacity:1;}100%{transform:translateY(-3px);opacity:0;}}',
      '@keyframes vksp-in{from{opacity:0;transform:translateY(10px);}}',
      '.vksp-skip{position:absolute;top:calc(14px + env(safe-area-inset-top));right:14px;z-index:3;padding:10px 15px;border-radius:12px;border:1px solid rgba(255,255,255,.28);',
        'background:rgba(10,24,46,.5);color:#fff;font:600 14px/1 inherit;font-family:inherit;cursor:pointer;}',
      '.vksp-skip:hover{background:rgba(10,24,46,.75);}.vksp-skip:focus-visible{outline:3px solid #ffca28;outline-offset:2px;}',
      '@media(max-height:560px){.vksp-teknik{display:none;}.vksp-titel{font-size:34px;}.vksp-stapel{margin-top:10px;}}',
      '@media(prefers-reduced-motion:reduce){.vksp,.vksp *,.vksp *::before{animation:none!important;transition:none!important;}}'
    ].join('');
    document.head.appendChild(css);
  }

  // Render-loggan: moln med en pil som lyfter, samma märke i alla projektens splashar.
  function renderLogo() {
    return '<svg class="rd-logo" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
      '<defs><linearGradient id="vkspRd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#4f46e5"/></linearGradient></defs>' +
      '<rect width="24" height="24" rx="6" fill="url(#vkspRd)"/>' +
      '<path d="M7.6 17h8.8a3.1 3.1 0 0 0 .5-6.15A4.6 4.6 0 0 0 8.1 9.7 3.6 3.6 0 0 0 7.6 17Z" fill="rgba(255,255,255,.22)" stroke="#fff" stroke-width="1.2"/>' +
      '<path class="rd-pil" d="M12 15.4v-4.6m0 0-2 2m2-2 2 2" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  }

  function template() {
    var teknik = ['<em data-t="groq">Groq AI</em>', '<em data-t="java">Java</em>', '<em data-t="boot">Spring Boot</em>', 'Open-Meteo', 'MET Norway', 'Docker', renderLogo() + '<em data-t="deploy">Render</em>'];
    return FASER.map(function (f) { return '<div class="vksp-himmel ' + f.namn + '"></div>'; }).join('') +
      '<button class="vksp-skip" type="button">Hoppa över</button>' +
      '<div class="vksp-scen"><span class="vksp-yta"></span></div>' +
      '<div class="vksp-text"><p class="vksp-titel">Väder &amp; Kläder</p><p class="vksp-rad"></p><p class="vksp-nu">Hämtar vädret…</p>' +
      '<div class="vksp-stapel" aria-hidden="true">' + FASER.map(function () { return '<i></i>'; }).join('') + '</div>' +
      '<div class="vksp-teknik">' + teknik.map(function (t, i) { return '<span style="--i:' + i + '">' + t + '</span>'; }).join('') + '</div></div>';
  }

  // Versionerna läses ur den körande tjänsten, så de stämmer efter en uppgradering.
  function hamtaSystem(lager) {
    fetch(API + '/api/system', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      function satt(n, t) { var e = lager.querySelector('[data-t=' + n + ']'); if (e && t) e.textContent = t; }
      satt('groq', d.model && 'Groq ' + String(d.model).split('/').pop());
      satt('java', d.java && 'Java ' + String(d.java).split('.')[0]);
      satt('boot', d.springBoot && 'Spring Boot ' + d.springBoot);
      satt('deploy', d.deployCommit && 'Render ' + d.deployCommit);
    }).catch(function () {});
  }

  // Vädret hämtas direkt från Open-Meteo och inte via backenden, som kan behöva vakna först.
  function hamtaVader(lager) {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + plats.lat.toFixed(4) + '&longitude=' + plats.lon.toFixed(4) +
        '&current=temperature_2m,apparent_temperature,wind_speed_10m&wind_speed_unit=ms&timezone=auto')
      .then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || !d.current || d.current.temperature_2m == null) throw 0;
        lager.querySelector('.vksp-nu').innerHTML = esc(plats.namn) + ': <b>' + nr(d.current.temperature_2m, 1) + ' °C</b>' +
          (d.current.apparent_temperature != null ? ', känns som ' + nr(d.current.apparent_temperature, 0) + ' °C' : '');
      }).catch(function () { lager.querySelector('.vksp-nu').textContent = 'Klädråd från AI för vädret där du är'; });
  }

  /**
   * Ön i 3D. Byggdelarna ligger i vader-fardval.js och vader-resultat.js, som laddas strax efter den här
   * filen. Ger en funktion som byter väder, eller faller om WebGL saknas: då bär himlen och texten splashen.
   */
  function starta3d(lager) {
    return new Promise(function (ja, nej) {
      var forsok = 0;
      (function vanta() {
        if (window.vk3d && window.vkVaderscen) return ja(window.vk3d.ladda());
        if (++forsok > 80) return nej(); setTimeout(vanta, 50);
      })();
    }).then(function (T) {
      var ruta = lager.querySelector('.vksp-scen'), delar = window.vk3d.verkstad(T).delar, nu = 0, sedan = 9;
      if (!ruta) throw 0;
      var scener = FASER.map(function (f) { return window.vkVaderscen(T, delar, f.d, f.v, f.p, f.fard, true); });
      window.vk3d.ritare(T, ruta, [{ el: lager.querySelector('.vksp-yta'), scen: {
        get scen() { return scener[nu].scen; }, get kam() { return scener[nu].kam; },
        rita: function (dt, t, b, h) {
          sedan += dt;
          var k = Math.min(1, sedan / .7), ut = 1 - Math.pow(1 - k, 3);          // ön snurrar in när vädret byts
          scener[nu].snurr = (1 - ut) * -2.2; scener[nu].skala = .8 + .2 * ut;
          scener[nu].rita(dt, t, b, h);
        } } }]);
      requestAnimationFrame(function () { ruta.classList.add('tand'); });
      return function (i) { nu = i; sedan = reduce ? 9 : 0; };
    });
  }

  function markSeen() { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {} }

  function run() {
    if (document.querySelector('.vksp')) return;
    injectStyles();
    var lager = document.createElement('div'), timers = [], klar = false, bytScen = null, fas = 0;
    lager.className = 'vksp'; lager.setAttribute('role', 'dialog'); lager.setAttribute('aria-label', 'Väder & Kläder startar');
    lager.innerHTML = template();
    document.body.appendChild(lager);
    var prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    var himlar = lager.querySelectorAll('.vksp-himmel'), steg = lager.querySelectorAll('.vksp-stapel i');

    function visaFas(i, gar) {
      fas = i;
      himlar.forEach(function (h, n) { h.classList.toggle('pa', n === i); });
      steg.forEach(function (s, n) { s.className = n < i ? 'klar' : n === i && gar ? 'gar' : ''; });
      var gammal = lager.querySelector('.vksp-rad'), rad = gammal.cloneNode(false);      // ny nod = inglidningen spelas igen
      rad.textContent = FASER[i].rad; gammal.replaceWith(rad);
      lager.querySelector('.vksp-scen').setAttribute('data-e', FASER[i].emoji);
      if (bytScen) bytScen(i);
    }
    function utan3d() { lager.querySelector('.vksp-scen').classList.add('utan'); }
    function finish() {
      if (klar) return;
      klar = true; timers.forEach(clearTimeout); markSeen();
      document.removeEventListener('keydown', tangent);
      document.documentElement.style.overflow = prevOverflow;
      lager.classList.add('vksp-out');
      setTimeout(function () { lager.remove(); }, 540);
    }
    function tangent(e) { if (e.key === 'Escape') finish(); }
    document.addEventListener('keydown', tangent);
    lager.querySelector('.vksp-skip').addEventListener('click', finish);
    hamtaVader(lager); hamtaSystem(lager);

    if (reduce) {                                             // stilla: ett väder, inget byte
      visaFas(2, true);
      starta3d(lager).then(function (byt) { byt(2); }).catch(utan3d);
      timers.push(setTimeout(finish, 2600));
      return;
    }
    visaFas(0, false);
    var igang = false;
    function spela() {
      if (igang || klar) return;
      igang = true;
      FASER.forEach(function (f, i) { timers.push(setTimeout(function () { visaFas(i, true); }, i * FAS_MS + 30)); });
      timers.push(setTimeout(finish, FASER.length * FAS_MS + 250));
    }
    starta3d(lager).then(function (byt) { bytScen = byt; byt(fas); spela(); }).catch(function () { utan3d(); spela(); });
    timers.push(setTimeout(spela, VANTA_3D_MS));              // långsamt nät: börja utan ön, den tonar in när den är klar
  }

  window.vkReplaySplash = function () {
    var o = document.querySelector('.vksp');
    if (o) o.remove();
    run();
  };

  function shouldShow() {
    if (FORCE) return true;
    try { return !localStorage.getItem(SEEN_KEY); } catch (e) { return true; }
  }

  function boot() { if (shouldShow()) run(); }

  // Färdmedelsvalet och väderscenen i 3D laddas härifrån, så att WordPress-pluginet inte behöver laddas upp på nytt.
  (function () {
    var eget = document.currentScript && document.currentScript.src;
    if (!eget) return;
    ['vader-fardval.js', 'vader-resultat.js'].forEach(function (fil) {
      var s = document.createElement('script');
      s.src = new URL(fil + new URL(eget).search, eget).href;      // samma ?v= som den här filen
      s.async = false;                      // i ordning: resultatet använder fardval-filens byggdelar
      document.head.appendChild(s);
    });
  })();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
