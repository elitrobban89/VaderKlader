/* VaderKlader — (c) 2026 Robert Andersson Kopler. Alla rattigheter forbehallna. */
// Väder & Kläder — uppstartssplash (väder-tema, glasmorfism + Groq-boot)
// Fullskärms-takeover som visas första besöket per webbläsare. En väderscen tonar från
// REGN → ÅSKA (blixt + gul flash) → SOL (gul glow), medan statusrader tickar igenom
// datakällorna och tänds gröna. Auto-injiceras av WP-pluginens footer-script.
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
  var SEEN_KEY = 'vk_splash_seen_v1';
  var GPS_KEY  = 'vk_gps_position';
  var FORCE = /[?&]splash=1/.test(location.search);
  var GROQ_ROW    = 0; // modellnamnet (live ur /api/system)
  var PLATTFORM_ROW = 1; // Java- och Spring Boot-version ur den körande tjänsten
  var GPS_ROW     = 2;
  var VADER_ROW   = 5; // väder just nu (hämtas live från Open-Meteo)
  var FARDMEDEL_ROW = 7; // färdmedlen rabblas upp

  var ROWS = [
    { ic: '🤖', t: 'Groq AI',       kind: 'groq', tag: 'ONLINE', an: 'robot' },
    // Rubriken blir "Java 27" när /api/system svarat — läst ur JVM:en, så en uppgradering
    // till Java 28 syns utan att någon rör raden. VäderKläder har ingen databas.
    { ic: '☕', t: 'Java', kind: 'plattform', tag: 'STARTAD', an: 'pussel' },
    { ic: '📍', t: 'GPS-position',  kind: 'gps', an: 'nal' },
    { ic: '🛰️', t: 'Open-Meteo',    s: 'V\xe4der-API \xb7 200 OK', tag: 'LIVE', an: 'satellit' },
    // Backendens reserv när Open-Meteos dygnskvot är slut (Render delar utgående IP med
    // andra kunder). Splashen själv hämtar fortfarande från Open-Meteo, från besökarens IP.
    { ic: '🌍', t: 'MET Norway',    s: 'Reserv-API (yr.no) \xb7 redo', tag: 'RESERV', an: 'jordglob' },
    { ic: '🌡️', t: 'V\xe4der just nu', kind: 'vader', tag: 'LIVE', an: 'termo' },
    { ic: '🌧️', t: 'Nederb\xf6rd',   s: 'Regn, sn\xf6 &amp; nederb\xf6rdsrisk', an: 'regn' },
    { ic: '🚌', t: 'F\xe4rdmedel',   kind: 'fardmedel', an: 'buss' },
    { ic: '🧩', t: 'Prompt',        s: 'V\xe4derkontext byggd f\xf6r AI', tag: 'OK', an: 'pussel' },
    { ic: '⏱️', t: 'Rate-limit',    s: 'API-kvot \xb7 klar', tag: 'OK', an: 'klocka' },
    { ic: '👕', t: 'Kl\xe4dr\xe5d',     s: 'AI-f\xf6rslag initieras…', an: 'trojan' }
  ];

  // Appens åtta färdmedel, i knapparnas ordning (weather-outfit-shortcode.php). Raden
  // rabblar upp dem medan den laddar, så besökaren ser vad appen faktiskt kan råda om.
  var FARDMEDEL = [
    '🚌 Buss', '🚆 T\xe5g', '🚋 Sp\xe5rvagn', '🚇 Tunnelbana',
    '🚲 Cykel', '🚗 Bil', '🚶 G\xe5ng', '✈️ Flyg'
  ];

  // Väder just nu — hämtas DIREKT från Open-Meteo, inte via vår egen backend. Backenden
  // ligger på Renders gratisnivå och kan behöva 30–120 s på sig att vakna; splashen är
  // just det som ska visas MEDAN den vaknar, så den får aldrig vänta på den. Open-Meteo
  // är gratis, kräver ingen nyckel och tillåter anrop från webbläsaren.
  var vader = null;

  // Bootraden nämner inga källor vid namn: Groq och Open-Meteo har egna rader nedanför, och
  // samma namn två gånger på en skärm läser som ett fel.
  var BOOT_PHRASES = ['startar klädrådgivaren', 'h\xe4mtar v\xe4dret f\xf6r din position', 'bygger v\xe4der-prompt', 'genererar ditt kl\xe4dr\xe5d'];

  // Målkoordinater: cachad GPS om den finns, annars Stockholm som default.
  var gpsTarget = readGps();

  function readGps() {
    try {
      var raw = localStorage.getItem(GPS_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        var la = parseFloat(o.lat != null ? o.lat : o.latitude);
        var lo = parseFloat(o.lon != null ? o.lon : (o.lng != null ? o.lng : o.longitude));
        if (!isNaN(la) && !isNaN(lo)) return { lat: la, lon: lo };
      }
    } catch (e) {}
    return { lat: 59.3293, lon: 18.0686 };
  }

  function gpsText(e) {
    e = Math.max(0, Math.min(1, e)); // skydd mot tajmings-glitchar (negativ ease → felaktiga koordinater)
    var la = (gpsTarget.lat * e), lo = (gpsTarget.lon * e);
    var ns = gpsTarget.lat >= 0 ? 'N' : 'S', ew = gpsTarget.lon >= 0 ? 'O' : 'V';
    return '<b>' + Math.abs(la).toFixed(4) + '\xb0 ' + ns + '</b> \xb7 <b>' + Math.abs(lo).toFixed(4) + '\xb0 ' + ew + '</b>';
  }

  var animated = {};

  function injectStyles() {
    if (document.getElementById('vksp-style')) return;
    var css = document.createElement('style');
    css.id = 'vksp-style';
    css.textContent = [
      '.vksp{position:fixed;inset:0;z-index:99999;overflow:hidden;',
        'display:flex;flex-direction:column;align-items:center;justify-content:center;',
        'padding:30px 22px;text-align:center;',
        "font-family:'Segoe UI',system-ui,-apple-system,BlinkMacSystemFont,Roboto,sans-serif;",
        // Soluppgång bakom glaset: het kärna högst upp, guld → amber → djupblå mot botten
        'background:radial-gradient(78% 52% at 50% -6%,#fff6cf 0%,#ffd873 14%,#ffb43c 27%,#e5822c 40%,',
          '#8a4a33 57%,#2a2b46 76%,#0b1120 100%);',
        'opacity:1;transition:opacity .5s ease;}',
      '.vksp.vksp-out{opacity:0;}',
      // Solstrålar från kärnan — maskade så de tonar bort nedåt, bakom glaskortet (z-index 1)
      '.vksp::before{content:"";position:absolute;inset:-30% -25% 0;pointer-events:none;',
        'background:repeating-conic-gradient(from 158deg at 50% 6%,',
          'rgba(255,244,205,.20) 0deg 3.2deg,rgba(255,244,205,0) 3.2deg 13deg);',
        '-webkit-mask:radial-gradient(70% 62% at 50% 4%,#000 12%,rgba(0,0,0,.55) 45%,transparent 78%);',
        'mask:radial-gradient(70% 62% at 50% 4%,#000 12%,rgba(0,0,0,.55) 45%,transparent 78%);',
        'opacity:.75;transition:opacity .9s ease;',
        'animation:vksp-rays 9s ease-in-out infinite alternate;}',
      // Solbloom + vinjett som håller uppe textkontrasten mot den ljusa himlen
      // z-index:0 håller haze/vinjett UNDER glaskortet (.vksp-inner z-index 1) — en pseudo
      // utan z-index målas efter alla barn och tvättar ur texten
      '.vksp::after{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;',
        'background:radial-gradient(46% 30% at 50% -4%,rgba(255,236,170,.55),transparent 68%),',
          'radial-gradient(64% 24% at 50% 106%,rgba(255,170,70,.22),transparent 72%),',
          'linear-gradient(180deg,transparent 42%,rgba(6,10,22,.5) 100%);}',
      // När scenen slår om till sol tänds hela bakgrunden
      '.vksp.vksp-sunny::before{opacity:1;}',
      '.vksp-inner{position:relative;z-index:1;width:100%;max-width:400px;',
        'display:flex;flex-direction:column;align-items:center;}',
      // Glaskort — glöden ligger i background-lagret (inte ::before) så texten inte tvättas ur
      // Glaskortet: solen lyser igenom uppifrån + en spegling som sveper över ytan.
      // Allt ligger i background-lagret — absolut ::before tvättar ur den statiska texten.
      '.vksp-card{position:relative;width:100%;padding:0 22px 24px;border-radius:26px;overflow:hidden;',
        'display:flex;flex-direction:column;align-items:center;',
        'background:radial-gradient(130% 50% at 50% -10%,rgba(255,214,124,.26),transparent 60%),',
          'radial-gradient(120% 50% at 50% 118%,rgba(255,170,60,.14),transparent 72%),',
          // Basen måste bära texten: backdrop-filter släpper igenom solkärnan bakom kortet
          // (särskilt på mobil där kortet täcker den) — för tunn bas = urtvättad text
          'linear-gradient(160deg,rgba(21,29,48,.80),rgba(6,10,20,.90));',
        '-webkit-backdrop-filter:blur(24px) saturate(165%);backdrop-filter:blur(24px) saturate(165%);',
        'border:1px solid rgba(255,228,168,.26);',
        'box-shadow:0 30px 90px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,238,200,.42),',
          'inset 0 -30px 60px rgba(255,170,60,.07),0 0 120px rgba(255,183,66,.22);',
        'animation:vksp-rise .55s ease both;}',
      // Speglingen som sveper över glaset. MÅSTE vara transform-animerad på ett eget lager —
      // animerad background-position på ett element med backdrop-filter tvingar om-filtrering
      // av hela bakgrunden varje bildruta och svälter renderaren (allt annat fastnar då
      // halvtransparent mitt i sina inanimationer).
      '.vksp-card::before{content:"";position:absolute;top:0;bottom:0;left:-45%;width:34%;z-index:0;',
        'pointer-events:none;transform:translateX(0) skewX(-12deg);',
        'background:linear-gradient(100deg,transparent,rgba(255,255,255,.16) 45%,',
          'rgba(255,238,200,.10) 62%,transparent);',
        'animation:vksp-sheen 6.5s ease-in-out 1.2s infinite;}',
      // Innehållet över speglingen — annars målas texten under pseudon (paint order)
      '.vksp-card > *{position:relative;z-index:1;}',
      // ── Väderscen ──
      '.vksp-stage{position:relative;width:calc(100% + 44px);margin:0 -22px 6px;height:150px;overflow:hidden;',
        'border-radius:26px 26px 0 0;transition:background .8s ease;',
        'background:linear-gradient(180deg,#3b4f66,#243342);}',
      '.vksp-stage.storm{background:linear-gradient(180deg,#1c2634,#141b26);}',
      '.vksp-stage.sun{background:linear-gradient(180deg,#5ab0f0,#bfe3ff 60%,#ffe6a6);}',
      // moln
      '.vksp-cloud{position:absolute;top:26px;left:50%;transform:translateX(-50%);width:120px;height:38px;',
        'background:linear-gradient(180deg,#e8eef5,#b7c4d4);border-radius:22px;opacity:.92;',
        'box-shadow:0 8px 20px rgba(0,0,0,.35);transition:opacity .7s ease,transform .9s ease,filter .7s;filter:brightness(1);}',
      '.vksp-cloud::before,.vksp-cloud::after{content:"";position:absolute;background:inherit;border-radius:50%;}',
      '.vksp-cloud::before{width:52px;height:52px;top:-22px;left:16px;}',
      '.vksp-cloud::after{width:40px;height:40px;top:-16px;right:20px;}',
      '.vksp-stage.storm .vksp-cloud{filter:brightness(.55);}',
      '.vksp-stage.sun .vksp-cloud{opacity:0;transform:translateX(-140%);}',
      // regn
      '.vksp-rain{position:absolute;inset:0;opacity:0;transition:opacity .6s ease;}',
      '.vksp-stage.rain .vksp-rain,.vksp-stage.storm .vksp-rain{opacity:1;}',
      '.vksp-drop{position:absolute;top:-14px;width:2px;height:14px;border-radius:2px;',
        'background:linear-gradient(180deg,rgba(174,214,255,0),rgba(174,214,255,.9));',
        'animation:vksp-fall .7s linear infinite;}',
      // ── Solen ──────────────────────────────────────────────────────────────
      // Kärnan är en skiva med varm kant, och glöden ligger i box-shadow i tre lager och
      // ANDAS. Inget pseudoelement läggs ovanpå kärnan: en absolut ::after över en yta med
      // egen bakgrund lägger en slöja i stället för att lysa.
      '.vksp-sun{position:absolute;top:24px;left:50%;transform:translateX(-50%) scale(.3);opacity:0;',
        'width:58px;height:58px;border-radius:50%;transition:opacity .8s ease,transform .8s ease;',
        'background:radial-gradient(circle at 38% 32%,#fffdf0 0%,#fff3b0 26%,#ffd14a 58%,#ffa22b 82%,#f5861f 100%);',
        'box-shadow:0 0 22px rgba(255,206,80,.9),0 0 55px rgba(255,170,45,.6),0 0 110px rgba(255,140,30,.35);}',
      '.vksp-stage.sun .vksp-sun{opacity:1;transform:translateX(-50%) scale(1);',
        'animation:vksp-sun-glod 3.6s ease-in-out infinite;}',
      '@keyframes vksp-sun-glod{',
        '0%,100%{box-shadow:0 0 20px rgba(255,206,80,.8),0 0 50px rgba(255,170,45,.5),0 0 100px rgba(255,140,30,.28);}',
        '50%{box-shadow:0 0 34px rgba(255,226,130,1),0 0 80px rgba(255,185,60,.72),0 0 150px rgba(255,150,35,.45);}}',
      // Strålarna: TVÅ lager. Långa var 24:e grad (15 st) och korta mitt emellan — alltså
      // 30 strålar i stället för de 12 breda kilar som fick solen att se ut som ett
      // pajdiagram. Radialmasken tonar ut spetsarna så strålen slutar i ljus, inte i en kant.
      '.vksp-rays{position:absolute;top:24px;left:50%;width:58px;height:58px;margin-left:-29px;opacity:0;',
        'transition:opacity .8s ease .1s;}',
      // Bredden är mätt i skärmbild: 2,2° blev 1,7 px vid strålens mitt och syntes knappt
      // alls. 6° långa och 3,5° korta läser som strålar hela vägen ut.
      '.vksp-rays::before{content:"";position:absolute;inset:-38px;border-radius:50%;',
        // REPEATING-conic, inte conic: en vanlig conic-gradient spänner över hela varvet EN
        // gång, så mönstret "6° stråle, 18° tomt" gav exakt EN stråle per lager — två i bild,
        // vilket är precis vad närbilden visade innan.
        'background:repeating-conic-gradient(from 0deg,rgba(255,214,102,.95) 0 6deg,transparent 6deg 24deg);',
        '-webkit-mask:radial-gradient(circle,transparent 30px,#000 35px,#000 50px,transparent 66px);',
        'mask:radial-gradient(circle,transparent 30px,#000 35px,#000 50px,transparent 66px);',
        'animation:vksp-spin 34s linear infinite;}',
      '.vksp-rays::after{content:"";position:absolute;inset:-22px;border-radius:50%;',
        'background:repeating-conic-gradient(from 12deg,rgba(255,244,196,.8) 0 3.5deg,transparent 3.5deg 24deg);',
        '-webkit-mask:radial-gradient(circle,transparent 28px,#000 31px,#000 41px,transparent 51px);',
        'mask:radial-gradient(circle,transparent 28px,#000 31px,#000 41px,transparent 51px);',
        'animation:vksp-spin 22s linear infinite reverse;}',
      '.vksp-stage.sun .vksp-rays{opacity:1;animation:vksp-stralar-puls 3.6s ease-in-out infinite;}',
      '@keyframes vksp-stralar-puls{0%,100%{transform:scale(1);opacity:.85;}50%{transform:scale(1.06);opacity:1;}}',
      // blixt + flash
      '.vksp-bolt{position:absolute;top:44px;left:50%;transform:translateX(-50%) scale(.9);width:26px;height:44px;opacity:0;',
        'filter:drop-shadow(0 0 8px rgba(255,224,120,.9));}',
      '.vksp-bolt svg{width:100%;height:100%;fill:#ffe07a;}',
      '.vksp-stage.storm .vksp-bolt{animation:vksp-strike 1.6s ease-in-out infinite;}',
      '.vksp-flash{position:absolute;inset:0;background:radial-gradient(circle at 50% 30%,rgba(255,240,190,.9),rgba(255,240,190,0) 60%);opacity:0;pointer-events:none;}',
      '.vksp-stage.storm .vksp-flash{animation:vksp-flash 1.6s ease-in-out infinite;}',
      // liten fas-etikett
      '.vksp-phase{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);z-index:2;',
        'font-size:.56rem;font-weight:800;letter-spacing:.22em;text-transform:uppercase;',
        'padding:2px 10px;border-radius:20px;color:#fff;background:rgba(0,0,0,.28);',
        '-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);border:1px solid rgba(255,255,255,.16);}',
      // ── Titel / chip / boot ──
      '.vksp-title{font-size:1.3rem;font-weight:800;letter-spacing:-.4px;margin:16px 0 8px;',
        'background:linear-gradient(120deg,#fff 34%,#ffd98a 100%);',
        '-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;',
        'filter:drop-shadow(0 1px 8px rgba(255,196,64,.45));animation:vksp-rise .5s ease .05s both;}',
      '.vksp-chip{display:inline-flex;align-items:center;gap:5px;margin:0 0 14px;padding:3px 11px;',
        'border-radius:20px;background:rgba(255,196,64,.12);border:1px solid rgba(255,196,64,.42);',
        'font-size:.6rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#ffd98a;',
        'animation:vksp-rise .5s ease .08s both;}',
      '.vksp-chip svg{width:11px;height:11px;fill:#ffc440;}',
      '.vksp-boot{font-family:ui-monospace,SFMono-Regular,"Cascadia Code",Consolas,monospace;',
        'font-size:.74rem;color:rgba(206,226,255,.85);margin:0 0 18px;min-height:1.2em;',
        'letter-spacing:.2px;animation:vksp-rise .5s ease .1s both;}',
      '.vksp-boot .pr{color:#4ade80;font-weight:700;margin-right:5px;}',
      '.vksp-cur{display:inline-block;width:7px;height:.95em;background:#ffc440;margin-left:3px;',
        'vertical-align:-1px;animation:vksp-blink 1s steps(1) infinite;}',
      // ── Rader ──
      '.vksp-rows{width:100%;display:flex;flex-direction:column;gap:7px;}',
      '.vksp-row{display:flex;align-items:center;gap:11px;text-align:left;padding:9px 12px;border-radius:13px;',
        'background:rgba(255,231,178,.07);border:1px solid rgba(255,231,178,.17);',
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.09);',
        'opacity:0;transform:translateY(8px);transition:opacity .35s ease,transform .35s ease,border-color .3s,background .3s,box-shadow .3s;}',
      '.vksp-row.show{opacity:1;transform:translateY(0);}',
      '.vksp-row.done{border-color:rgba(52,211,153,.5);background:rgba(34,197,94,.13);',
        'box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 0 22px rgba(34,197,94,.2);}',
      '.vksp-ic{font-size:1.05rem;flex-shrink:0;width:22px;text-align:center;display:inline-block;',
        'filter:grayscale(.75) brightness(.85) drop-shadow(0 0 5px rgba(255,196,64,.3));opacity:.8;',
        'transition:filter .5s ease,opacity .5s ease;',
        'animation:vksp-i-vilar 3s ease-in-out var(--ikd,0s) infinite;}',
      // Alla ikoner rör sig: en lugn andning medan raden laddar, och en egen rörelse när den
      // tänds. Glöden ligger i drop-shadow på spannet och inte i text-shadow — wp-emoji byter
      // ut emojin mot en <img> på WP-sidan, och text-shadow biter inte på en bild. Bara
      // transform/opacity animeras. --ikd förskjuter raderna så de inte andas i takt.
      '@keyframes vksp-i-vilar{0%,100%{transform:translateY(0) scale(.96);}',
        '50%{transform:translateY(-1.5px) scale(1);}}',
      '.vksp-row.done .vksp-ic{opacity:1;filter:drop-shadow(0 0 7px rgba(52,211,153,.55));}',
      // Roboten nickar till och vaknar.
      '.vksp-row.done .vksp-i-robot{filter:drop-shadow(0 0 7px rgba(244,114,182,.6));animation:vksp-i-robot 2.8s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-robot{0%,100%{transform:translateY(0) rotate(0);}18%{transform:translateY(-2px) rotate(-7deg);}36%{transform:translateY(0) rotate(6deg);}54%{transform:translateY(-1px) rotate(0);}}',
      // Nalen slapps och studsar ner pa kartan.
      '.vksp-row.done .vksp-i-nal{filter:drop-shadow(0 0 7px rgba(248,113,113,.7));animation:vksp-i-nal 2.4s cubic-bezier(.34,1.56,.64,1) var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-nal{0%,100%{transform:translateY(0) scale(1);}30%{transform:translateY(-5px) scale(1.06);}46%{transform:translateY(0) scale(.94);}58%{transform:translateY(-2px) scale(1.02);}}',
      // Satelliten driver forbi i sin bana.
      '.vksp-row.done .vksp-i-satellit{filter:drop-shadow(0 0 7px rgba(148,163,184,.65));animation:vksp-i-satellit 4s linear var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-satellit{0%{transform:rotate(-8deg) translateX(-2px);}50%{transform:rotate(8deg) translateX(2px);}100%{transform:rotate(-8deg) translateX(-2px);}}',
      // Jordgloben vrider sig fram och tillbaka.
      '.vksp-row.done .vksp-i-jordglob{filter:drop-shadow(0 0 7px rgba(56,189,248,.65));animation:vksp-i-jordglob 3.4s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-jordglob{0%,100%{transform:rotate(-9deg) scale(.97);}50%{transform:rotate(9deg) scale(1.04);}}',
      // Kvicksilvret stiger och sjunker.
      '.vksp-row.done .vksp-i-termo{filter:drop-shadow(0 0 7px rgba(251,146,60,.7));animation:vksp-i-termo 2.6s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-termo{0%,100%{transform:scaleY(.94) translateY(1px);}50%{transform:scaleY(1.08) translateY(-2px);}}',
      // Molnet skakar av sig droppar.
      '.vksp-row.done .vksp-i-regn{filter:drop-shadow(0 0 7px rgba(96,165,250,.7));animation:vksp-i-regn 2.2s ease-in var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-regn{0%,100%{transform:translateY(-1px) rotate(-3deg);}35%{transform:translateY(2px) rotate(3deg);}55%{transform:translateY(-1px) rotate(0);}}',
      // Bussen gungar pa fjadringen.
      '.vksp-row.done .vksp-i-buss{filter:drop-shadow(0 0 7px rgba(251,191,36,.7));animation:vksp-i-buss 2.4s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-buss{0%,100%{transform:translateX(-2.5px) rotate(-2.5deg);}50%{transform:translateX(2.5px) rotate(2.5deg);}}',
      // Pusselbiten vrids pa plats.
      '.vksp-row.done .vksp-i-pussel{filter:drop-shadow(0 0 7px rgba(167,139,250,.65));animation:vksp-i-pussel 3s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-pussel{0%{transform:rotate(0) scale(1);}25%{transform:rotate(-14deg) scale(1.08);}45%{transform:rotate(4deg) scale(.98);}60%{transform:rotate(0) scale(1);}80%{transform:rotate(3deg) scale(1.03);}100%{transform:rotate(0) scale(1);}}',
      // Klockan tickar i steg, inte glidande.
      '.vksp-row.done .vksp-i-klocka{filter:drop-shadow(0 0 7px rgba(226,232,240,.6));animation:vksp-i-klocka 2s steps(1,end) var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-klocka{0%,24%{transform:rotate(-6deg);}25%,49%{transform:rotate(0);}50%,74%{transform:rotate(6deg);}75%,100%{transform:rotate(0);}}',
      // Trojan svajar pa galgen.
      '.vksp-row.done .vksp-i-trojan{filter:drop-shadow(0 0 7px rgba(94,234,212,.65));animation:vksp-i-trojan 3.2s ease-in-out var(--ikd,0s) infinite;}',
      '@keyframes vksp-i-trojan{0%,100%{transform:rotate(-6deg) translateY(0);}50%{transform:rotate(6deg) translateY(-1.5px);}}',
      '.vksp-tx{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25;}',
      '.vksp-tx b{font-size:.83rem;font-weight:700;color:#eef4ff;display:flex;align-items:center;gap:7px;}',
      '.vksp-tx i{font-size:.69rem;font-style:normal;color:rgba(206,226,255,.78);',
        'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.vksp-tx i b{color:#ffd98a;font-weight:800;font-style:normal;display:inline;}',
      '.vksp-onl{display:inline-flex;align-items:center;gap:4px;padding:1px 7px 1px 5px;border-radius:20px;',
        'font-size:.52rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;',
        'color:#6ee7b7;background:rgba(34,197,94,.14);border:1px solid rgba(34,197,94,.4);box-shadow:0 0 10px rgba(34,197,94,.25);}',
      '.vksp-onl.live{color:#ffd98a;background:rgba(255,196,64,.14);border-color:rgba(255,196,64,.42);box-shadow:0 0 10px rgba(255,196,64,.25);}',
      '.vksp-onl .dot{width:5px;height:5px;border-radius:50%;background:currentColor;box-shadow:0 0 6px currentColor;animation:vksp-onlpulse 1.4s ease-in-out infinite;}',
      '.vksp-st{flex-shrink:0;width:20px;height:20px;display:flex;align-items:center;justify-content:center;}',
      '.vksp-spin{width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,196,64,.2);border-top-color:#ffc440;animation:vksp-spin .6s linear infinite;}',
      '.vksp-check{width:19px;height:19px;border-radius:50%;background:rgba(34,197,94,.18);',
        'border:1px solid rgba(34,197,94,.55);color:#4ade80;font-size:11px;font-weight:900;',
        'display:flex;align-items:center;justify-content:center;animation:vksp-pop .3s ease;}',
      // progress
      '.vksp-bar{position:relative;width:100%;height:6px;border-radius:6px;margin-top:18px;overflow:hidden;background:rgba(255,255,255,.08);}',
      '.vksp-fill{height:100%;width:0;border-radius:6px;',
        'background:linear-gradient(90deg,#3884ff,#a855f7,#ffc440);transition:width .55s ease;box-shadow:0 0 12px rgba(255,196,64,.55);}',
      // Render-brickan delar rad med procenten (mobilen har ingen rad över), och loggans
      // pil lyfter om och om igen, som en deploy.
      '.vksp-fot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px;}',
      '.vksp-fot .vksp-pct{margin-top:0;flex-shrink:0;}',
      '.vksp-render{display:inline-flex;align-items:center;gap:6px;min-width:0;padding:2px 9px 2px 3px;border-radius:20px;',
        'background:rgba(139,92,246,.13);border:1px solid rgba(167,139,250,.35);font-size:.6rem;color:rgba(221,214,254,.9);white-space:nowrap;overflow:hidden;}',
      '.vksp-render b{color:#fff;font-weight:700;}',
      '.vksp-render i{font-style:normal;font-family:ui-monospace,Consolas,monospace;color:#c4b5fd;overflow:hidden;text-overflow:ellipsis;}',
      '.rd-logo{display:block;flex-shrink:0;border-radius:5px;box-shadow:0 0 10px rgba(139,92,246,.55);}',
      '.rd-pil{animation:rd-lyft 1.6s cubic-bezier(.4,0,.2,1) infinite;}',
      '@keyframes rd-lyft{0%{transform:translateY(2px);opacity:.3;}45%{transform:translateY(-1px);opacity:1;}100%{transform:translateY(-3px);opacity:0;}}',
      '.vksp-pct{margin-top:9px;font-size:.66rem;font-weight:700;letter-spacing:.08em;color:rgba(255,217,138,.75);font-family:ui-monospace,Consolas,monospace;}',
      '.vksp.vksp-ready .vksp-boot{color:#6ee7b7;}',
      '.vksp.vksp-ready .vksp-boot .pr{color:#22c55e;}',
      '.vksp.vksp-ready .vksp-fill{background:linear-gradient(90deg,#22c55e,#ffc440);box-shadow:0 0 16px rgba(255,196,64,.7);}',
      '.vksp.vksp-ready .vksp-pct{color:#6ee7b7;}',
      '.vksp-skip{position:absolute;top:14px;right:16px;z-index:2;background:rgba(255,255,255,.07);',
        'border:1px solid rgba(255,255,255,.14);color:rgba(255,255,255,.6);font-size:.68rem;font-weight:600;',
        'padding:4px 11px;border-radius:20px;cursor:pointer;transition:all .15s;font-family:inherit;letter-spacing:.02em;}',
      '.vksp-skip:hover{background:rgba(255,255,255,.15);color:#fff;}',
      // keyframes
      '@keyframes vksp-spin{to{transform:rotate(360deg);}}',
      '@keyframes vksp-rise{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:translateY(0);}}',
      '@keyframes vksp-rays{0%{opacity:.55;transform:scale(1);}100%{opacity:.95;transform:scale(1.06);}}',
      '@keyframes vksp-sheen{0%{transform:translateX(0) skewX(-12deg);}',
        '58%,100%{transform:translateX(440%) skewX(-12deg);}}',
      '@keyframes vksp-blink{0%,100%{opacity:1;}50%{opacity:0;}}',
      '@keyframes vksp-pop{0%{transform:scale(.4);opacity:0;}60%{transform:scale(1.15);}100%{transform:scale(1);opacity:1;}}',
      '@keyframes vksp-onlpulse{0%,100%{opacity:1;transform:scale(1);}50%{opacity:.45;transform:scale(1.35);}}',
      '@keyframes vksp-fall{0%{transform:translateY(0);}100%{transform:translateY(160px);}}',
      '@keyframes vksp-strike{0%,18%,100%{opacity:0;transform:translateX(-50%) scale(.9);}6%{opacity:1;transform:translateX(-50%) scale(1);}10%{opacity:.2;}13%{opacity:1;}}',
      '@keyframes vksp-flash{0%,16%,100%{opacity:0;}6%{opacity:.85;}10%{opacity:.15;}13%{opacity:.7;}}',
      '@media (max-width:520px){',
        // Solkärnan lyfts högre upp på mobil så den inte hamnar rakt bakom textytan
        // Lite mer sidluft på mobil så solstrålarna ramar in glaset i stället för att skymmas
        '.vksp{justify-content:flex-start;padding:22px 20px 20px;',
          'background:radial-gradient(96% 40% at 50% -14%,#fff6cf 0%,#ffd873 12%,#ffb43c 24%,',
            '#e5822c 36%,#8a4a33 54%,#2a2b46 74%,#0b1120 100%);}',
        '.vksp-card{padding:0 15px 20px;border-radius:22px;}',
        '.vksp-stage{width:calc(100% + 30px);margin:0 -15px 4px;height:104px;border-radius:22px 22px 0 0;}',
        '.vksp-title{font-size:1.16rem;margin-top:13px;}',
        '.vksp-boot{margin-bottom:10px;font-size:.72rem;}',
        // Tio rader sedan Java-raden kom (2026-09-29): scenen och raderna stramades åt så
        // procenten och Render-brickan ligger kvar ovanför vikkanten på en 844 px hög telefon.
        // Elva sedan MET Norway-raden (2026-10-05) — passaHojd skalar kortet om det inte räcker.
        '.vksp-rows{gap:4px;}.vksp-row{padding:6px 12px;gap:10px;}',
        '.vksp-tx b{font-size:.8rem;}.vksp-tx i{font-size:.67rem;}',
      '}',
      '@media (prefers-reduced-motion:reduce){.vksp *{animation:none!important;transition:none!important;}}'
    ].join('');
    document.head.appendChild(css);
  }

  var BOLT_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M13 2L4.5 13.5H11L10 22L19.5 10.5H13L13 2Z"/></svg>';

  function rainHtml() {
    var s = '';
    for (var i = 0; i < 22; i++) {
      var left = Math.round((i * 4.6 + (i % 3) * 2) % 100);
      var delay = ((i * 137) % 700) / 1000;
      var dur = 0.55 + ((i % 4) * 0.09);
      s += '<span class="vksp-drop" style="left:' + left + '%;animation-delay:' + delay + 's;animation-duration:' + dur + 's"></span>';
    }
    return s;
  }

  function stageHtml() {
    return '<div class="vksp-stage rain">' +
      '<div class="vksp-cloud"></div>' +
      '<div class="vksp-rain">' + rainHtml() + '</div>' +
      '<div class="vksp-bolt">' + BOLT_SVG + '</div>' +
      '<div class="vksp-rays"></div>' +
      '<div class="vksp-sun"></div>' +
      '<div class="vksp-flash"></div>' +
      '<div class="vksp-phase">Regn</div>' +
    '</div>';
  }

  function nr(v, dec) {
    return Number(v).toLocaleString('sv-SE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function vaderText() {
    if (!vader) return 'H\xe4mtar temperatur, vind &amp; fukt…';
    var s = '<b>' + nr(vader.temp, 1) + ' \xb0C</b>';
    if (vader.kanns != null) s += ' \xb7 k\xe4nns som <b>' + nr(vader.kanns, 0) + ' \xb0C</b>';
    if (vader.vind != null)  s += ' \xb7 <b>' + nr(vader.vind, 1) + ' m/s</b>';
    if (vader.fukt != null)  s += ' \xb7 <b>' + Math.round(vader.fukt) + ' %</b>';
    return s;
  }

  // Plattformen ur den körande tjänsten: Java-version, Spring Boot och Groq-modellen.
  var system = { java: '', springBoot: '', model: '' };
  function plattformTitel() { return system.java ? 'Java ' + system.java.split('.')[0] : 'Java'; }
  function plattformText() {
    // Open-Meteo och Groq har egna rader — här bara plattformen, så inget står två gånger.
    return system.springBoot ? '<b>Spring Boot ' + system.springBoot + '</b> \xb7 Docker p\xe5 Render' : 'JVM startad';
  }
  function hamtaSystem() {
    fetch(API + '/api/system', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.java) return;
        system.java = String(d.java);
        system.springBoot = d.springBoot ? String(d.springBoot) : '';
        system.model = d.model ? String(d.model) : '';
        var dep = document.querySelector('.vksp-deploy'); if (dep) dep.textContent = deployText(d);
        var t = document.querySelector('.vksp-row[data-i="' + PLATTFORM_ROW + '"] .vksp-t');
        if (t) t.innerHTML = plattformTitel();
        var p = suba(PLATTFORM_ROW); if (p) p.innerHTML = plattformText();
        var g = suba(GROQ_ROW); if (g) g.innerHTML = subFor(ROWS[GROQ_ROW]);
      })
      .catch(function () {});
  }

  function hamtaVader() {
    var u = 'https://api.open-meteo.com/v1/forecast?latitude=' + gpsTarget.lat.toFixed(4) +
            '&longitude=' + gpsTarget.lon.toFixed(4) +
            '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m' +
            '&wind_speed_unit=ms&timezone=auto';
    fetch(u)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !d.current || d.current.temperature_2m == null) return;
        vader = {
          temp:  d.current.temperature_2m,
          kanns: d.current.apparent_temperature,
          fukt:  d.current.relative_humidity_2m,
          vind:  d.current.wind_speed_10m
        };
        var el = suba(VADER_ROW);
        if (el) el.innerHTML = vaderText();
      })
      .catch(function () {});   // uteblir svaret står den beskrivande texten kvar
  }

  // Rabblar upp färdmedlen i raden medan den laddar och landar på hela antalet.
  function rabblaFardmedel() {
    if (animated.fardmedel) return;
    animated.fardmedel = true;
    var el = suba(FARDMEDEL_ROW);
    if (!el) return;
    // ETT färdmedel i taget, inte en växande lista: raden är enradig med ellips, och en
    // lista hade klippts mitt i ordet efter tre poster.
    var i = 0;
    (function nasta() {
      if (i >= FARDMEDEL.length) {
        el.innerHTML = '<b>' + FARDMEDEL.length + '</b> f\xe4rdmedel \xb7 v\xe4lj ditt efter splashen';
        return;
      }
      el.innerHTML = '<b>' + FARDMEDEL[i] + '</b> \xb7 ' + (i + 1) + '/' + FARDMEDEL.length;
      i++;
      setTimeout(nasta, 210);
    })();
  }

  function subFor(row) {
    if (row.kind === 'groq')      return (system.model ? '<b>' + system.model + '</b>' : 'gpt-oss-120b') + ' \xb7 modell laddad';
    if (row.kind === 'plattform') return plattformText();
    if (row.kind === 'gps')       return 'Avl\xe4ser koordinater…';
    if (row.kind === 'vader')     return vaderText();
    if (row.kind === 'fardmedel') return 'L\xe4ser in f\xe4rdmedel…';
    return row.s;
  }

  // Render-loggan: moln med en pil som lyfter — koden som åker från GitHub upp i drift.
  // Samma märke i alla projektens splashar.
  function renderLogo(id) {
    return '<svg class="rd-logo" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset="1" stop-color="#4f46e5"/></linearGradient></defs>' +
      '<rect width="24" height="24" rx="6" fill="url(#' + id + ')"/>' +
      '<path d="M7.6 17h8.8a3.1 3.1 0 0 0 .5-6.15A4.6 4.6 0 0 0 8.1 9.7 3.6 3.6 0 0 0 7.6 17Z" fill="rgba(255,255,255,.22)" stroke="#fff" stroke-width="1.2"/>' +
      '<path class="rd-pil" d="M12 15.4v-4.6m0 0-2 2m2-2 2 2" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>' +
    '</svg>';
  }
  // "main · 9a9e5d0" när /api/system svarat från Render; innan dess vägen koden tar.
  function deployText(d) {
    return d && d.deployCommit ? (d.deployBranch ? d.deployBranch + ' · ' : '') + d.deployCommit : 'GitHub → main';
  }

  function tagHtml(tag) {
    if (!tag) return '';
    var cls = tag === 'LIVE' ? 'vksp-onl live' : 'vksp-onl';
    return '<span class="' + cls + '"><span class="dot"></span>' + tag + '</span>';
  }

  function rowsHtml() {
    return ROWS.map(function (r, i) {
      return '<div class="vksp-row" data-i="' + i + '">' +
        '<span class="vksp-ic' + (r.an ? ' vksp-i-' + r.an : '') +
          '" style="--ikd:' + (i * 0.13).toFixed(2) + 's">' + r.ic + '</span>' +
        '<span class="vksp-tx"><b><span class="vksp-t">' + (r.kind === 'plattform' ? plattformTitel() : r.t) + '</span>' +
          tagHtml(r.tag) + '</b><i class="vksp-suba">' + subFor(r) + '</i></span>' +
        '<span class="vksp-st"><span class="vksp-spin"></span></span>' +
      '</div>';
    }).join('');
  }

  function template() {
    return '' +
      '<button class="vksp-skip" type="button" aria-label="Hoppa \xf6ver">Hoppa \xf6ver ✕</button>' +
      '<div class="vksp-inner">' +
        '<div class="vksp-card">' +
          stageHtml() +
          '<h3 class="vksp-title">V\xe4der &amp; Kl\xe4der</h3>' +
          '<span class="vksp-chip">' + BOLT_SVG + ' Powered by Groq AI</span>' +
          '<p class="vksp-boot"><span class="pr">▸</span><span class="vksp-boot-tx"></span><span class="vksp-cur"></span></p>' +
          '<div class="vksp-rows">' + rowsHtml() + '</div>' +
          '<div class="vksp-bar"><div class="vksp-fill"></div></div>' +
          '<div class="vksp-fot"><span class="vksp-render">' + renderLogo('vkspRd') + '<span>Autodeploy via <b>Render</b></span><i class="vksp-deploy">' + deployText(null) + '</i></span>' + '<div class="vksp-pct">0%</div></div>' +
        '</div>' +
      '</div>';
  }

  function suba(i) { return document.querySelector('.vksp-row[data-i="' + i + '"] .vksp-suba'); }

  function animate(el, dur, render) {
    var start = performance.now();
    (function step(now) {
      var p = Math.min(1, (now - start) / dur);
      el.innerHTML = render(1 - Math.pow(1 - p, 3));
      if (p < 1) requestAnimationFrame(step);
    })(performance.now());
  }

  function animateGps() {
    if (animated.gps) return;
    var el = suba(GPS_ROW);
    if (!el) return;
    animated.gps = true;
    animate(el, 1200, function (e) { return gpsText(e); });
    // Fäst slutvärdet efter animationen (skydd mot starvad/glitchig rAF på svaga enheter).
    setTimeout(function () { var g = suba(GPS_ROW); if (g) g.innerHTML = gpsText(1); }, 1320);
  }

  function startBoot(el) {
    var pi = 0, ci = 0, mode = 'type', stopped = false;
    function set(txt) { el.innerHTML = txt; }
    function tick() {
      if (stopped) return;
      var phrase = BOOT_PHRASES[pi];
      if (mode === 'type') {
        ci++; set(phrase.slice(0, ci));
        if (ci >= phrase.length) { mode = 'hold'; ci = 0; setTimeout(tick, 900); return; }
        setTimeout(tick, 40);
      } else if (mode === 'hold') {
        mode = 'erase'; ci = phrase.length; setTimeout(tick, 30);
      } else {
        ci -= 2; if (ci < 0) ci = 0; set(phrase.slice(0, ci));
        if (ci <= 0) { pi = (pi + 1) % BOOT_PHRASES.length; mode = 'type'; }
        setTimeout(tick, 22);
      }
    }
    tick();
    return { stop: function (finalTxt) { stopped = true; set(finalTxt); } };
  }

  function markSeen() { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) {} }
  function setPct(el, p) { if (el) el.textContent = Math.round(p) + '%'; }

  // Kortet ska rymmas i den SYNLIGA höjden. Raderna + stapel + bricka blir högre än en
  // telefon med adress- och verktygsfält visar 650–700 — uppmätt 2026-09-29: på 390×664 klipptes
  // splashen innan de sista raderna. En fast åtstramning räcker inte:
  // raderna blir fler med tiden, och telefonerna är olika höga. Därför skalas kortet ned till
  // exakt det som ryms, mätt på riktigt. Egenskapen scale och inte transform: korten har
  // inflygningsanimationer på transform, och en animation vinner över en inline-transform.
  // Skalning ändrar inte layoutmåttet, så observatören triggas inte av sin egen skalning.
  // Golvet .55 håller texten läsbar; under det hellre klipp.
  // Samma funktion finns i car-advice-splash.js, ev-splash.js och Bankomatens splash.js.
  function passaHojd(lager, kort) {
    if (!lager || !kort) return;
    function passa() {
      if (!lager.isConnected) { window.removeEventListener('resize', passa); return; }
      var cs = getComputedStyle(lager);
      var ledig = lager.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      var hojd = kort.offsetHeight;
      if (!ledig || !hojd || hojd <= ledig) { kort.style.scale = ''; lager.style.overflowY = ''; return; }
      // Var kortet LIGGER avgör varifrån det skalas, inte vad CSS:en säger: ett centrerat
      // kort som flödar över sticker ut lika mycket uppåt (offsetTop under paddingen) och
      // skalas runt mitten, medan ett toppförankrat — mobilens flex-start, eller Bankomatens
      // margin:auto som faller till 0 vid överflöd — skalas från överkanten.
      var iToppen = kort.offsetTop >= parseFloat(cs.paddingTop) - 1;
      var s = Math.max(0.55, ledig / hojd);
      kort.style.transformOrigin = iToppen ? '50% 0' : '50% 50%';
      kort.style.scale = s.toFixed(4);
      // Ryms kortet nu släcks rullningslisten, som annars följer det oskalade layoutmåttet.
      lager.style.overflowY = s > 0.55 ? 'hidden' : '';
    }
    passa();
    window.addEventListener('resize', passa);
    if (window.ResizeObserver) new ResizeObserver(passa).observe(kort);
  }

  function run() {
    if (document.querySelector('.vksp')) return;
    injectStyles();

    var overlay = document.createElement('div');
    overlay.className = 'vksp';
    overlay.innerHTML = template();
    document.body.appendChild(overlay);
    passaHojd(overlay, overlay.querySelector('.vksp-inner'));
    var prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';

    var stage   = overlay.querySelector('.vksp-stage');
    var phaseEl = overlay.querySelector('.vksp-phase');
    var fill    = overlay.querySelector('.vksp-fill');
    var pctEl   = overlay.querySelector('.vksp-pct');
    var bootTx  = overlay.querySelector('.vksp-boot-tx');
    var cursor  = overlay.querySelector('.vksp-cur');
    var rows    = overlay.querySelectorAll('.vksp-row');
    var timers  = [];
    var finished = false;
    var reduce  = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var boot    = reduce ? null : startBoot(bootTx);

    function setPhase(name, label) {
      if (!stage) return;
      stage.classList.remove('rain', 'storm', 'sun');
      stage.classList.add(name);
      overlay.classList.toggle('vksp-sunny', name === 'sun'); // tänder solstrålarna bakom glaset
      if (phaseEl) phaseEl.textContent = label;
    }

    function finish() {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      setPhase('sun', 'Sol');
      overlay.classList.add('vksp-ready');
      if (boot) boot.stop('kl\xe4dr\xe5d redo ✓');
      else if (bootTx) bootTx.textContent = 'kl\xe4dr\xe5d redo ✓';
      if (cursor) cursor.style.display = 'none';
      if (fill) fill.style.width = '100%';
      setPct(pctEl, 100);
      document.documentElement.style.overflow = prevOverflow;
      timers.push(setTimeout(function () {
        overlay.classList.add('vksp-out');
        setTimeout(function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 540);
      }, 850));
      markSeen();
    }

    overlay.querySelector('.vksp-skip').addEventListener('click', finish);
    hamtaVader();
    hamtaSystem();

    if (reduce) {
      setPhase('sun', 'Sol');
      if (bootTx) bootTx.textContent = 'kl\xe4dr\xe5d redo';
      if (cursor) cursor.style.display = 'none';
      rows.forEach(function (row) {
        row.classList.add('show', 'done');
        row.querySelector('.vksp-st').innerHTML = '<span class="vksp-check">✓</span>';
      });
      animated.gps = true;
      var gEl = suba(GPS_ROW); if (gEl) gEl.innerHTML = gpsText(1);
      animated.fardmedel = true;
      var fEl = suba(FARDMEDEL_ROW);
      if (fEl) fEl.innerHTML = '<b>' + FARDMEDEL.length + '</b> f\xe4rdmedel \xb7 buss, t\xe5g, cykel, bil …';
      if (fill) fill.style.width = '100%';
      setPct(pctEl, 100);
      timers.push(setTimeout(finish, 2200));
      return;
    }

    // Väderfas-sekvens: regn → åska → sol, synkad med raderna
    timers.push(setTimeout(function () { setPhase('storm', '\xc5ska'); }, 1900));
    timers.push(setTimeout(function () { setPhase('sun', 'Sol'); }, 3500));

    // STAGGER sänkt 470 → 420 när raderna blev nio: total tid före "klädråd redo" ska
    // ligga kvar där den var, annars betalar besökaren för de nya raderna i väntan.
    // 420 → 380 av samma skäl när MET Norway blev elfte raden (420 + 10·380 ≈ 420 + 9·420).
    var START = 420, STAGGER = 380, FLIP = 320;
    rows.forEach(function (row, i) {
      var appear = START + i * STAGGER;
      timers.push(setTimeout(function () {
        row.classList.add('show');
        if (i === GPS_ROW) animateGps();
        if (i === FARDMEDEL_ROW) rabblaFardmedel();
      }, appear));
      timers.push(setTimeout(function () {
        row.classList.add('done');
        row.querySelector('.vksp-st').innerHTML = '<span class="vksp-check">✓</span>';
        if (i === GPS_ROW) { animated.gps = true; var g = suba(GPS_ROW); if (g) g.innerHTML = gpsText(1); } // fäst slutkoordinaten
        var pct = (i + 1) / rows.length * 100;
        if (fill) fill.style.width = Math.round(pct) + '%';
        setPct(pctEl, pct);
        if (i === rows.length - 1) timers.push(setTimeout(finish, 500));
      }, appear + FLIP));
    });
  }

  window.vkReplaySplash = function () {
    var o = document.querySelector('.vksp');
    if (o && o.parentNode) o.parentNode.removeChild(o);
    animated = {};
    run();
  };

  function shouldShow() {
    if (FORCE) return true;
    try { return !localStorage.getItem(SEEN_KEY); } catch (e) { return true; }
  }

  function boot() { if (shouldShow()) run(); }

  // Färdmedelsvalet i 3D laddas härifrån, så att WordPress-pluginet inte behöver laddas upp på nytt.
  (function () {
    var eget = document.currentScript && document.currentScript.src;
    if (!eget) return;
    var s = document.createElement('script');
    s.src = new URL('vader-fardval.js', eget).href;
    document.head.appendChild(s);
  })();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
