<?php
/**
 * Plugin Name: Väder & Kläder
 * Description: Visar väder och AI-klädförslag baserat på användarens position och färdmedel.
 * Version: 3.4
 * Author: Robert Andersson Kopler (elitrobban.se)
 *
 * Copyright (c) 2026 Robert Andersson Kopler. Alla rättigheter förbehållna.
 * Fri att läsa och lära av, inte att sprida kommersiellt. Se README.
 */

define('VADER_KLADER_API_URL', 'https://vaderklader-1.onrender.com/api/weather-outfit');

function vader_klader_shortcode() {
    $uid = 'vk_' . substr(md5(uniqid('', true)), 0, 8);
    $api_url = VADER_KLADER_API_URL;

    // JavaScript goes via wp_footer to avoid the_content filters converting && to &#038;&#038;
    add_action('wp_footer', function() use ($uid, $api_url) { ?>
    <script>
    (function() {
        // Splashen och 3D-korten hämtas från jsDelivr, som speglar repot på GitHub. Förut kom de från
        // Render, och när tjänsten sov dröjde de tills den vaknat: hela första sökningen gick i 2D.
        // Svarar inte jsDelivr hämtas samma fil från Render. Datumet ger telefoner en ny kopia varje dag.
        (function(){
            if (document.getElementById('vk-splash-js')) return;
            function hamta(bas, reserv) {
                var s = document.createElement('script');
                s.id = 'vk-splash-js';
                s.src = bas + 'vader-splash.js?v=' + new Date().toISOString().slice(0, 10);
                if (reserv) s.onerror = function() { s.remove(); hamta(reserv); };
                (document.head || document.documentElement).appendChild(s);
            }
            hamta('https://cdn.jsdelivr.net/gh/elitrobban89/VaderKlader@main/src/main/resources/static/', 'https://vaderklader-1.onrender.com/');
            // Tjänsten börjar vakna redan när sidan öppnas, så att klädrådet kommer fortare
            try { fetch('https://vaderklader-1.onrender.com/api/health', { mode: 'no-cors' }).catch(function() {}); } catch(e) {}
        })();

        var lat = null, lon = null;
        var uid = '<?php echo $uid; ?>';
        var labelMap = { 'buss': 'Buss &#128652;', 'tåg': 'Tåg &#128646;', 'spårvagn': 'Spårvagn &#128651;', 'tunnelbana': 'Tunnelbana &#128647;', 'cykel': 'Cykel &#128690;', 'bil': 'Bil &#128663;', 'gång': 'Gång &#128694;', 'flyg': 'Flyg &#9992;&#65039;' };
        var CACHE_KEY = 'vk_last_result';
        var CACHE_TTL = 30 * 60 * 1000;
        var GPS_KEY = 'vk_gps_position';
        var GPS_TTL = 6 * 60 * 60 * 1000;
        var countdownInterval = null;
        var currentTransport = null;

        function el(suffix) { return document.getElementById(uid + '-' + suffix); }

        // Stegen som sidan ska följa med till. Resultatet ligger under formuläret (man fick
        // sitt klädråd utan att se det), och vägen TILLBAKA behöver samma hjälp: efter "Välj
        // nytt färdmedel" stod sidan kvar långt ned medan färdmedelsknapparna låg ovanför
        // vikkanten. Rullningen går åt båda hållen — den siktar på elementets plats, inte
        // på en riktning.
        //
        // step-start och felrutorna står MED FLIT inte här: show('step-start') körs även vid
        // sidladdning och när en nedräkning löper ut, och då ska sidan inte rycka till.
        var RULLSTEG = { 'step-transport': 1, 'loading-outfit': 1, 'result': 1 };

        function show(suffix) {
            ['step-start','loading-gps','step-transport','loading-outfit','result','no-gps','error']
                .forEach(function(p) { el(p).style.display = 'none'; });
            el(suffix).style.display = 'block';
            if (RULLSTEG[suffix]) rullaTill(el(suffix));
        }

        // Väntar en bildruta: rutan har precis bytt från display:none och har ingen höjd
        // förrän layouten räknats om, så en mätning direkt här hade siktat på fel plats.
        function rullaTill(box) {
            requestAnimationFrame(function() { setTimeout(function() {
                if (!box) return;
                var lugnt = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                var topp = box.getBoundingClientRect().top + window.pageYOffset - fastHuvudHojd() - 14;
                if (topp < 0) topp = 0;
                try { window.scrollTo({ top: topp, behavior: lugnt ? 'auto' : 'smooth' }); }
                catch (e) { window.scrollTo(0, topp); }
            }, 60); });
        }

        /** Sidhuvud som ligger kvar överst (sticky/fixed) och annars hade täckt kortets topp. */
        function fastHuvudHojd() {
            var hojd = 0;
            var kand = document.querySelectorAll('header, #wpadminbar, .site-header, [class*="sticky"]');
            for (var i = 0; i < kand.length; i++) {
                var pos = '';
                try { pos = getComputedStyle(kand[i]).position; } catch (e) { continue; }
                if (pos !== 'fixed' && pos !== 'sticky') continue;
                var r = kand[i].getBoundingClientRect();
                if (r.top <= 4 && r.bottom > hojd) hojd = r.bottom;
            }
            return Math.min(hojd, 160);
        }

        /**
         * Väderikonerna ska röra på sig — regn faller, solen snurrar långsamt, molnen
         * glider, snön singlar. Klassen väljs på ikonens tecken, för det är det enda vi
         * har: API:t skickar en emoji, ingen vädertyp.
         */
        function ikonKlass(ikon) {
            var i = String(ikon || '');
            if (i.indexOf('☀') >= 0 || i.indexOf('☁') < 0 && i.indexOf('🌞') >= 0) return 'vk-ikon sol';
            if (i.indexOf('⛈') >= 0 || i.indexOf('⚡') >= 0) return 'vk-ikon aska';
            if (i.indexOf('🌧') >= 0 || i.indexOf('🌦') >= 0 || i.indexOf('🌈') >= 0) return 'vk-ikon regn';
            if (i.indexOf('❄') >= 0 || i.indexOf('🌨') >= 0) return 'vk-ikon sno';
            if (i.indexOf('🌫') >= 0) return 'vk-ikon dimma';
            return 'vk-ikon moln';
        }

        function showError(msg) {
            clearInterval(countdownInterval);
            el('error').textContent = msg;
            show('error');
            el('step-start').style.display = 'block';
        }

        function showCountdown(seconds) {
            clearInterval(countdownInterval);
            var end = Date.now() + seconds * 1000;
            show('error');
            var tick = function() {
                var left = Math.ceil((end - Date.now()) / 1000);
                if (left <= 0) {
                    clearInterval(countdownInterval);
                    el('error').style.display = 'none';
                    show('step-start');
                    return;
                }
                var mins = Math.floor(left / 60);
                var secs = left % 60;
                el('error').textContent = 'Många förfrågningar. Försök igen om ' +
                    (mins > 0 ? mins + ' min ' : '') + secs + ' sek.';
            };
            tick();
            countdownInterval = setInterval(tick, 1000);
        }

        function updateRateIndicator(remaining, limit) {
            limit = isNaN(limit) ? 20 : limit;
            try { localStorage.setItem('vk_rate_remaining', remaining); localStorage.setItem('vk_rate_limit', limit); } catch(e) {}
            var elem = el('rate-info');
            if (!elem) return;
            elem.style.display = 'inline';
            var color = remaining <= 3 ? '#ff7043' : remaining <= 6 ? '#FFC107' : '#888';
            elem.style.color = color;
            elem.textContent = remaining + '/' + limit + ' anrop kvar' + (remaining <= 3 ? ' (!)' : '');
        }

        // Färdmedlets ikon i rubriken ska röra på sig som väderikonerna: bussen och bilen
        // guppar framåt, tåget glider på rälsen, cykeln trampar, fotgängaren stegar och
        // planet stiger. Klassen väljs på färdmedlet — här VET vi vilket det är, till
        // skillnad från väderikonerna där bara emojin finns.
        var fardIkonKlass = {
            'buss': 'rull', 'bil': 'rull',
            'tåg': 'rals', 'spårvagn': 'rals', 'tunnelbana': 'rals',
            'cykel': 'trampa', 'gång': 'stega', 'flyg': 'flyg'
        };

        function fardLabel(transport) {
            var txt = labelMap[transport] || transport;
            // labelMap är "Namn &#1234;" — ikonen är det sista ordet och får ett eget lager.
            var i = txt.lastIndexOf(' ');
            if (i < 0) return txt;
            return txt.slice(0, i) + ' <span class="vk-fardikon vk-f-' +
                   (fardIkonKlass[transport] || 'rull') + '">' + txt.slice(i + 1) + '</span>';
        }

        function displayResult(data, transport) {
            el('transport-label').innerHTML = fardLabel(transport);
            el('temp').textContent     = data.temperature.toFixed(1);
            el('feels').textContent    = data.feelsLike != null ? data.feelsLike.toFixed(1) : '-';
            el('wind').textContent     = data.windSpeed.toFixed(1);
            el('winddir').textContent  = data.windDirection || '';
            el('humidity').textContent = Math.round(data.humidity);

            var precipText = data.precipitationDescription || '';
            if (data.precipitation != null) {
                if (data.precipitation > 0) {
                    precipText += ' (' + data.precipitation.toFixed(1) + ' mm)';
                }
            }
            el('precip').textContent = precipText;

            el('feelslike-warn').style.display = 'none';
            if (data.feelsLike != null) {
                var delta = data.temperature - data.feelsLike;
                if (delta > 4) {
                    el('feelslike-warn').textContent = 'Känns ' + delta.toFixed(0) + '°C kallare pga vind — klä dig varmare än termometern!';
                    el('feelslike-warn').style.display = 'block';
                } else if (delta < -4) {
                    el('feelslike-warn').textContent = 'Känns ' + Math.abs(delta).toFixed(0) + '°C varmare än termometern.';
                    el('feelslike-warn').style.display = 'block';
                }
            }

            el('uv-row').style.display = 'none';
            if (data.uvIndex != null) {
                if (data.uvIndex >= 3) {
                    el('uv').textContent = data.uvIndex.toFixed(0);
                    el('uv-row').style.display = 'block';
                }
            }
            el('outfit').textContent = data.outfitSuggestion;
            el('forecast-box').style.display = 'none';
            if (data.forecastWarning) {
                el('forecast-text').textContent = data.forecastWarning;
                el('forecast-box').style.display = 'block';
            }
            var strip = el('hourly-strip');
            if (data.hourlyForecast && data.hourlyForecast.length > 0) {
                var html = '';
                var hi = 0;
                data.hourlyForecast.forEach(function(h) {
                    var probHtml = (h.precipitationProbability > 0)
                        ? '<span style="font-size:10px;color:#64b5f6;">' + h.precipitationProbability + '%</span>'
                        : '<span style="font-size:10px;color:transparent;">0%</span>';
                    var windHtml = (h.windSpeed >= 2)
                        ? '<span style="font-size:10px;color:#aaa;">&#128168; ' + h.windSpeed.toFixed(1) + '</span>'
                        : '<span style="font-size:10px;color:transparent;">-</span>';
                    html += '<div class="vk-timme" style="display:flex;flex-direction:column;align-items:center;gap:1px;flex:1;animation-delay:' + (hi * 0.07).toFixed(2) + 's;">' +
                            '<span style="font-size:12px;color:#a9d6ff;">Om ' + h.hoursFromNow + 'h</span>' +
                            '<span class="' + ikonKlass(h.icon) + '" style="font-size:23px;line-height:1;animation-delay:' + (hi * 0.18).toFixed(2) + 's;">' + h.icon + '</span>' +
                            '<span style="font-size:13px;color:#eaf4ff;font-weight:600;">' + Math.round(h.temperature) + '&deg;</span>' +
                            probHtml +
                            windHtml +
                            '</div>';
                    hi++;
                });
                strip.innerHTML = html;
                strip.style.display = 'flex';
                el('hourly-label').style.display = 'block';
            } else {
                strip.style.display = 'none';
                el('hourly-label').style.display = 'none';
            }

            el('sunrise-row').style.display = 'none';
            if (data.sunrise && data.sunset) {
                el('sunrise-val').textContent = data.sunrise;
                el('sunset-val').textContent  = data.sunset;
                el('sunrise-row').style.display = 'block';
            }

            el('daily-strip').style.display = 'none';
            if (data.dailyForecast && data.dailyForecast.length > 0) {
                var dhtml = '';
                var di = 0;
                data.dailyForecast.slice(0, 5).forEach(function(d) {
                    dhtml += '<div class="vk-timme" style="display:flex;flex-direction:column;align-items:center;gap:2px;flex:1;min-width:0;animation-delay:' + (di * 0.08).toFixed(2) + 's;">' +
                             '<span style="font-size:12px;color:#a9d6ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;">' + d.dayName + '</span>' +
                             '<span class="' + ikonKlass(d.icon) + '" style="font-size:21px;line-height:1;animation-delay:' + (di * 0.21).toFixed(2) + 's;">' + d.icon + '</span>' +
                             '<span style="font-size:13px;color:#eaf4ff;font-weight:600;">' + Math.round(d.tempMax) + '&deg;</span>' +
                             '<span style="font-size:12px;color:#a9d6ff;">' + Math.round(d.tempMin) + '&deg;</span>' +
                             (d.outfit ? '<span style="font-size:10px;color:#c8d9e8;text-align:center;line-height:1.35;margin-top:2px;word-break:break-word;">' + d.outfit + '</span>' : '') +
                             '</div>';
                    di++;
                });
                el('daily-strip').innerHTML = dhtml;
                el('daily-strip').style.display = 'flex';
                el('daily-label').style.display = 'block';
            }

            show('result');
        }

        function saveCache(transport, data) {
            try {
                localStorage.setItem(CACHE_KEY, JSON.stringify({ transport: transport, data: data, timestamp: Date.now() }));
            } catch(e) {}
        }

        function saveGpsPosition(la, lo) {
            try { localStorage.setItem(GPS_KEY, JSON.stringify({ lat: la, lon: lo, timestamp: Date.now() })); } catch(e) {}
        }

        function loadGpsPosition() {
            try {
                var saved = JSON.parse(localStorage.getItem(GPS_KEY));
                if (saved && Date.now() - saved.timestamp < GPS_TTL) return saved;
            } catch(e) {}
            return null;
        }

        function loadCache() {
            try {
                var cached = JSON.parse(localStorage.getItem(CACHE_KEY));
                if (cached) {
                    if (Date.now() - cached.timestamp < CACHE_TTL) return cached;
                }
            } catch(e) {}
            return null;
        }

        window[uid + '_start'] = function() {
            show('loading-gps');
            if (!navigator.geolocation) { showError('Din webbläsare stödjer inte GPS.'); return; }
            navigator.geolocation.getCurrentPosition(
                function(pos) {
                    lat = pos.coords.latitude;
                    lon = pos.coords.longitude;
                    saveGpsPosition(lat, lon);
                    show('step-transport');
                },
                function() { show('no-gps'); }
            );
        };

        window[uid + '_refresh'] = function() {
            if (!currentTransport) return;
            try { localStorage.removeItem(CACHE_KEY); } catch(e) {}
            window[uid + '_select'](currentTransport);
        };

        // Transportscen per färdmedel — tema (road/rail/mountain/grass/sky), entiteter som labelMap
        var vkScenes = {
            'buss':{i:'&#128652;',g:'road',c:'#42a5f5'},
            'tåg':{i:'&#128646;',g:'rail',c:'#ffa726'},
            'spårvagn':{i:'&#128651;',g:'rail',c:'#ffa726'},
            'tunnelbana':{i:'&#128647;',g:'rail',c:'#ef5350'},
            'cykel':{i:'&#128690;',g:'mountain',c:'#5eead4'},
            'bil':{i:'&#128663;',g:'road',c:'#42a5f5'},
            'gång':{i:'&#128694;',g:'grass',c:'#86efac'},
            'flyg':{i:'&#9992;&#65039;',g:'sky',c:'#29b6f6'}
        };
        function vkBuildScene(transport) {
            var s = vkScenes[transport] || { i:'&#129517;', g:'road', c:'#42a5f5' };
            var g = s.g, sky = g === 'sky';
            var inner = '';
            if (sky) inner += '<span class="vk-cloud" style="top:16px">&#9729;&#65039;</span><span class="vk-cloud" style="top:44px;animation-delay:1.2s">&#9729;&#65039;</span>';
            if (g === 'mountain') inner += '<div class="vk-backdrop mountain" style="color:' + s.c + '"></div>';
            if (g === 'road') inner += '<div class="vk-lamps"></div>'; // gatulampor för bil/buss
            inner += '<div class="vk-vehicle">' + s.i + '</div>';
            if (!sky) {
                var groundCls = (g === 'mountain') ? 'road' : g; // cykeln rullar på väg framför bergen
                inner += '<div class="vk-ground ' + groundCls + '" style="color:' + s.c + '"></div>';
            }
            return '<div class="vk-scene' + (sky ? ' sky' : '') + '">' + inner + '</div>'
                 + '<p class="vk-vantetext" style="margin:0;color:' + s.c + ';font-size:14px;font-weight:600;">H&auml;mtar kl&auml;df&ouml;rslag&hellip;</p>';
        }
        window[uid + '_select'] = function(transport) {
            currentTransport = transport;
            var vkLo = el('loading-outfit');
            if (vkLo) vkLo.innerHTML = vkBuildScene(transport);
            show('loading-outfit');

            var controller = new AbortController();
            // Tjänsten ligger på Renders free tier: den sover in efter 15 minuters stiltje och
            // vaknar på ~115-121 s (uppmätt). 30 s betydde alltså att de TVÅ första sökningarna
            // efter en paus ALLTID klipptes av — inte för att servern var trasig utan för att
            // klienten gav upp mitt i uppvakningen, och tredje trycket "råkade" ligga efter den.
            // Taket måste vara större än uppvakningen, annars byter man en väntan mot ett
            // felmeddelande som ljuger.
            var timeout = setTimeout(function() { controller.abort(); }, 130000);
            // En sovande tjänst svarar inte på åtta sekunder. Utan besked ser widgeten hängd ut
            // och man trycker igen — säg i stället vad som faktiskt pågår.
            var startbesked = setTimeout(function() {
                var p = vkLo && vkLo.querySelector('.vk-vantetext');
                if (p) p.innerHTML = 'Tj&auml;nsten startar&hellip; f&ouml;rsta s&ouml;kningen kan ta upp till tv&aring; minuter.';
            }, 8000);

            fetch('<?php echo $api_url; ?>?lat=' + lat + '&lon=' + lon + '&transport=' + encodeURIComponent(transport), { signal: controller.signal })
                .then(function(r) {
                    clearTimeout(timeout);
                    clearTimeout(startbesked);
                    var remaining = parseInt(r.headers.get('X-RateLimit-Remaining'));
                    var limit     = parseInt(r.headers.get('X-RateLimit-Limit'));
                    return r.json().then(function(data) {
                        if (r.status === 429) {
                            if (data.retryAfterSeconds) {
                                showCountdown(data.retryAfterSeconds);
                                return null;
                            }
                        }
                        if (!r.ok) {
                            throw new Error(data.error || ('HTTP ' + r.status));
                        }
                        if (data.error) {
                            throw new Error(data.error);
                        }
                        if (!isNaN(remaining)) updateRateIndicator(remaining, limit);
                        return data;
                    });
                })
                .then(function(data) {
                    if (!data) return;
                    saveCache(transport, data);
                    displayResult(data, transport);
                })
                .catch(function(err) {
                    clearTimeout(timeout);
                    clearTimeout(startbesked);
                    if (err.name === 'AbortError') {
                        showError('Servern svarade inte inom två minuter. Försök igen.');
                    } else if (err instanceof TypeError) {
                        // Ett nätverksfel kastar TypeError MED message ("Failed to fetch"), så
                        // reservtexten nedan nåddes aldrig — användaren fick engelsk feltext.
                        showError('Kunde inte nå servern. Kontrollera uppkopplingen och försök igen.');
                    } else {
                        showError(err.message || 'Kunde inte nå servern. Försök igen senare.');
                    }
                });
        };

        window[uid + '_share'] = function() {
            var temp     = el('temp').textContent;
            var feels    = el('feels').textContent;
            var wind     = el('wind').textContent;
            var winddir  = el('winddir').textContent;
            var outfit   = el('outfit').textContent;
            // WordPress byter alla emoji mot <img class="emoji">, så etikettens textContent blir
            // "Bil " — utan ikon och med hängande blanksteg före kolon. Ta färdmedlet från koden.
            var transport = (currentTransport || el('transport-label').textContent).trim();
            transport = transport.charAt(0).toUpperCase() + transport.slice(1);
            var text = 'Väder just nu: ' + temp + '°C (upplevd ' + feels + '°C), ' +
                       'Vind ' + wind + ' m/s från ' + winddir + '\n\n' +
                       'Klädförslag för ' + transport + ':\n' + outfit + '\n\n' +
                       'elitrobban.se';
            if (navigator.share) {
                navigator.share({ text: text }).catch(function() {});
            } else {
                navigator.clipboard.writeText(text).then(function() {
                    var btn = el('share-btn');
                    var orig = btn.innerHTML;
                    btn.textContent = 'Kopierat!';
                    setTimeout(function() { btn.innerHTML = orig; }, 2000);
                }).catch(function() {});
            }
        };

        window[uid + '_reset'] = function() {
            el('forecast-box').style.display = 'none';
            el('uv-row').style.display = 'none';
            el('feelslike-warn').style.display = 'none';
            el('sunrise-row').style.display = 'none';
            el('hourly-label').style.display = 'none';
            el('hourly-strip').style.display = 'none';
            el('hourly-strip').innerHTML = '';
            el('daily-label').style.display = 'none';
            el('daily-strip').style.display = 'none';
            el('daily-strip').innerHTML = '';
            show('step-transport');
        };

        window[uid + '_citySearch'] = function() {
            var input = el('city-input');
            var query = input ? input.value.trim() : '';
            if (!query) return;
            var cityErr = el('city-error');
            cityErr.style.display = 'none';
            input.disabled = true;

            fetch('https://nominatim.openstreetmap.org/search?q=' + encodeURIComponent(query) + '&format=json&limit=1', {
                headers: { 'Accept-Language': 'sv' }
            })
            .then(function(r) { return r.json(); })
            .then(function(results) {
                input.disabled = false;
                if (!results) { results = []; }
                if (results.length === 0) {
                    cityErr.textContent = 'Hittade ingen ort. Försök igen.';
                    cityErr.style.display = 'block';
                    return;
                }
                lat = parseFloat(results[0].lat);
                lon = parseFloat(results[0].lon);
                saveGpsPosition(lat, lon);
                show('step-transport');
            })
            .catch(function() {
                input.disabled = false;
                cityErr.textContent = 'Kunde inte söka efter ort. Kontrollera uppkopplingen.';
                cityErr.style.display = 'block';
            });
        };

        document.addEventListener('DOMContentLoaded', function() {
            var cached = loadCache();
            if (cached) {
                lat = cached.data.lat;
                lon = cached.data.lon;
                // Utan den här raden är "Uppdatera väder" död efter en omladdning: _refresh
                // bailar på !currentTransport och gör då ingenting alls, helt tyst.
                currentTransport = cached.transport;
                displayResult(cached.data, cached.transport);
                try {
                    var r = localStorage.getItem('vk_rate_remaining');
                    var l = localStorage.getItem('vk_rate_limit');
                    if (r !== null) updateRateIndicator(parseInt(r), parseInt(l) || 20);
                } catch(e) {}
            } else {
                var savedGps = loadGpsPosition();
                if (savedGps) {
                    lat = savedGps.lat;
                    lon = savedGps.lon;
                    show('step-transport');
                } else if (new URLSearchParams(window.location.search).get('autostart') === '1') {
                    window[uid + '_start']();
                }
            }
        });
    })();
    </script>
    <?php }, 99);

    ob_start(); ?>
    <style>
    .wp-block-navigation__responsive-container-open { display: none !important; }

    @keyframes vk-pulse {
        0%, 100% { box-shadow: 0 4px 18px rgba(255,193,7,0.5), 0 0 0 0 rgba(255,193,7,0.4); }
        50%       { box-shadow: 0 4px 28px rgba(255,193,7,0.8), 0 0 0 12px rgba(255,193,7,0); }
    }
    @keyframes vk-float {
        0%, 100% { transform: translateY(0px); }
        50%       { transform: translateY(-4px); }
    }
    @keyframes vk-shimmer {
        0%   { left: -100%; }
        100% { left: 160%; }
    }
    @keyframes vk-weather-scroll {
        0%   { transform: translateX(0); }
        100% { transform: translateX(-50%); }
    }
    @keyframes vk-spin {
        0%   { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }
    .vk-spinner {
        width: 30px;
        height: 30px;
        border: 3px solid rgba(100,181,246,0.2);
        border-top-color: #64b5f6;
        border-radius: 50%;
        animation: vk-spin 0.8s linear infinite;
        margin: 0 auto 10px;
    }
    @keyframes vk-groq-pulse {
        0%, 100% { opacity: 1; }
        50%       { opacity: 0.7; }
    }

    .vk-header {
        display: flex;
        align-items: center;
        gap: 14px;
        margin-bottom: 22px;
        padding: 14px 18px;
        background: linear-gradient(135deg, #0d2137 0%, #1a3a5c 60%, #0d2137 100%);
        border-radius: 14px;
        border: 1px solid rgba(100,181,246,0.25);
        box-shadow: 0 4px 18px rgba(0,0,0,0.35);
        overflow: hidden;
        position: relative;
    }
    .vk-header-icons {
        display: flex;
        gap: 0;
        overflow: hidden;
        width: 110px;
        flex-shrink: 0;
    }
    .vk-header-icons-inner {
        display: flex;
        gap: 6px;
        animation: vk-weather-scroll 8s linear infinite;
        white-space: nowrap;
    }
    .vk-header-icon {
        font-size: 28px;
        line-height: 1;
        filter: drop-shadow(0 0 6px rgba(255,220,80,0.6));
    }
    .vk-header-text { display: flex; flex-direction: column; }
    .vk-header-title {
        font-size: 20px;
        font-weight: 800;
        color: #ffffff;
        letter-spacing: 0.2px;
        line-height: 1.2;
        text-shadow: 0 1px 8px rgba(100,181,246,0.5);
    }
    .vk-header-sub {
        font-size: 12px;
        color: #90caf9;
        margin-top: 4px;
        letter-spacing: 0.5px;
    }
    .vk-groq-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 8px;
        background: rgba(245,80,54,0.15);
        border: 1px solid rgba(245,80,54,0.4);
        border-radius: 20px;
        font-size: 11px;
        font-weight: 700;
        color: #ff7a5c !important;
        letter-spacing: 0.4px;
        text-decoration: none !important;
        animation: vk-groq-pulse 3s ease-in-out infinite;
        cursor: default;
    }

    @media (max-width: 420px) {
        .vk-header { padding: 10px 12px; gap: 10px; border-radius: 10px; }
        .vk-header-icons { width: 70px; }
        .vk-header-icon { font-size: 20px; }
        .vk-header-title { font-size: 16px; }
        .vk-header-sub { font-size: 11px; }
    }

    .vk-start-btn {
        position: relative;
        overflow: hidden;
        background: linear-gradient(135deg, #FFD600, #FFA000);
        color: #1a1a1a;
        border: none;
        padding: 18px 36px;
        border-radius: 14px;
        cursor: pointer;
        font-size: 18px;
        font-weight: 700;
        letter-spacing: 0.3px;
        display: inline-flex;
        align-items: center;
        gap: 10px;
        animation: vk-pulse 2.4s ease-in-out infinite, vk-float 3.5s ease-in-out infinite;
        transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .vk-start-btn::after {
        content: '';
        position: absolute;
        top: -20%;
        left: -100%;
        width: 50%;
        height: 140%;
        background: linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.45) 50%, transparent 70%);
        animation: vk-shimmer 2.8s ease-in-out infinite;
        pointer-events: none;
    }
    .vk-start-btn:hover {
        transform: translateY(-3px) scale(1.04);
        box-shadow: 0 10px 32px rgba(255,193,7,0.8);
        animation: none;
    }
    .vk-start-btn:active {
        transform: translateY(0) scale(0.97);
        box-shadow: 0 2px 10px rgba(255,193,7,0.4);
    }
    /* ── Transportscen: fordonet guppar medan tema-bakgrund/mark scrollar per färdmedel ── */
    .vk-scene { position: relative; height: 104px; max-width: 340px; margin: 0 auto 14px; border-radius: 14px; overflow: hidden;
        background: linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02)); border: 1px solid rgba(255,255,255,0.12); }
    .vk-vehicle { position: absolute; left: 50%; top: 40%; transform: translate(-50%,-50%); font-size: 42px; z-index: 3;
        filter: drop-shadow(0 4px 9px rgba(0,0,0,0.35)); animation: vk-bob 0.6s ease-in-out infinite; }
    @keyframes vk-bob { 0%,100% { transform: translate(-50%,-50%); } 50% { transform: translate(-50%,-64%); } }
    /* Bergssiluett bakom cykeln */
    .vk-backdrop.mountain { position: absolute; left: 0; right: 0; bottom: 22px; height: 40px; z-index: 1; opacity: 0.8;
        background:
            linear-gradient(45deg, transparent 49%, currentColor 50%) 0 bottom/28px 40px repeat-x,
            linear-gradient(-45deg, transparent 49%, currentColor 50%) 14px bottom/28px 40px repeat-x;
        -webkit-mask-image: linear-gradient(180deg, transparent, #000 55%); mask-image: linear-gradient(180deg, transparent, #000 55%);
        animation: vk-scroll-slow 2.4s linear infinite; }
    @keyframes vk-scroll-slow { to { background-position: -28px bottom, -14px bottom; } }
    /* Mark */
    .vk-ground { position: absolute; left: 0; right: 0; bottom: 16px; height: 4px; z-index: 2; background-repeat: repeat-x; animation: vk-scroll 0.5s linear infinite; }
    @keyframes vk-scroll { to { background-position: -32px 0; } }
    /* Riktig bilväg: asfalt + gul streckad mittlinje (bil/buss, även cykel framför bergen) */
    .vk-ground.road { bottom: 0; height: 22px; animation: vk-scroll-road 0.5s linear infinite;
        background:
            repeating-linear-gradient(90deg, #ffd54f 0 14px, transparent 14px 34px) 0 center/34px 3px repeat-x,
            linear-gradient(180deg, rgba(110,120,138,0.55), rgba(60,70,86,0.32)); }
    @keyframes vk-scroll-road { to { background-position: -34px center, 0 0; } }
    /* Gatulampor längs vägen (bil/buss) — glödande toppar som glider förbi */
    .vk-lamps { position: absolute; left: 0; right: 0; bottom: 20px; height: 46px; z-index: 1; pointer-events: none;
        background:
            radial-gradient(circle at 5px 5px, rgba(255,236,179,0.95) 0 2.5px, rgba(255,214,120,0.4) 2.5px 8px, transparent 9px) 0 0/94px 46px repeat-x,
            linear-gradient(90deg, transparent 0 3px, rgba(255,214,120,0.5) 3px 5px, transparent 5px 94px) 0 0/94px 46px repeat-x;
        animation: vk-scroll-lamps 0.5s linear infinite; }
    @keyframes vk-scroll-lamps { to { background-position: -94px 0, -94px 0; } }
    /* Räls: två skenor + slipers (tåg/spårvagn/tunnelbana) */
    .vk-ground.rail { bottom: 12px; height: 12px;
        background-image:
            repeating-linear-gradient(90deg, currentColor 0 4px, transparent 4px 15px),
            linear-gradient(currentColor, currentColor),
            linear-gradient(currentColor, currentColor);
        background-size: 15px 12px, 100% 2px, 100% 2px;
        background-position: 0 center, 0 1px, 0 9px; background-repeat: repeat-x, repeat-x, repeat-x; }
    /* Gräs + övergångsställe (gång) */
    .vk-ground.grass { bottom: 0; height: 24px; animation: vk-scroll-grass 0.55s linear infinite;
        background:
            repeating-linear-gradient(90deg, rgba(255,255,255,0.9) 0 9px, transparent 9px 22px) 0 3px/22px 5px repeat-x,
            linear-gradient(180deg, rgba(52,211,153,0.42), rgba(34,197,94,0.2)); }
    @keyframes vk-scroll-grass { to { background-position: -22px 3px, 0 0; } }
    /* Himmel + moln (flyg) */
    .vk-scene.sky { background: linear-gradient(180deg, rgba(41,182,246,0.18), rgba(2,119,189,0.06)); }
    .vk-scene.sky .vk-vehicle { animation: vk-fly 1.4s ease-in-out infinite; }
    @keyframes vk-fly { 0%,100% { transform: translate(-50%,-46%) rotate(-4deg); } 50% { transform: translate(-50%,-58%) rotate(2deg); } }
    .vk-cloud { position: absolute; font-size: 22px; opacity: 0.55; left: -30px; z-index: 1; animation: vk-drift 2.6s linear infinite; }
    @keyframes vk-drift { from { transform: translateX(0); } to { transform: translateX(360px); } }
    /* ── Resultatskärmen ──────────────────────────────────────────────────────
       "Väder just nu" låg på en fast #1a3a5c och klädrådet på en brun #3a2a00. Båda
       vandrar nu genom appens egna toner, som CarAdvice-ribban. ALLA toner i banden är
       mörka med flit: texten är ljus, och en ton som drar upp mot ljust hade ätit
       läsbarheten. Ljusaste tonen i väderbandet (#1d4470) mot brödtexten (#eaf4ff) ger
       ~9:1 i kontrast, alltså långt över AA. */
    .vk-now, .vk-outfit {
        position: relative;
        overflow: hidden;
        border-radius: 10px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.35);
    }
    .vk-now {
        background: linear-gradient(115deg,
            #0d2137 0%, #123353 18%, #1d4470 36%, #17395e 54%, #113a52 72%, #0d2137 100%);
        background-size: 230% 100%;
        animation: vk-now-skift 20s ease-in-out infinite alternate;
        border-left: 4px solid #64b5f6;
        padding: 18px 18px 16px;
        margin-bottom: 14px;
    }
    /* Entrén OCH färgvandringen på samma element måste stå i EN animation-lista.
       Två klasser med var sin animation-egenskap är inte additivt: den senare regeln
       ersätter hela listan, och korten stod still på 0 % (uppmätt: background-position
       rörde sig inte alls). Därför räknas båda upp här i stället. */
    .vk-now.vk-reveal {
        animation: vk-reveal-in 0.5s cubic-bezier(.22,1,.36,1) both,
                   vk-now-skift 20s ease-in-out infinite alternate;
    }
    .vk-outfit.vk-reveal {
        animation: vk-reveal-in 0.5s cubic-bezier(.22,1,.36,1) 0.12s both,
                   vk-now-skift 24s ease-in-out infinite alternate-reverse;
    }
    /* Klädrådet: samma rörelse, men en blå-violett-teal-linje så korten inte blir samma bild.
       Accentkanten skiftar med (border-image kan inte animeras — kanten är därför ett eget
       lager längst till vänster). */
    .vk-outfit {
        background: linear-gradient(115deg,
            #0b2b45 0%, #143c66 20%, #1b3f74 38%, #14405f 58%, #0f3b4d 76%, #0b2b45 100%);
        background-size: 230% 100%;
        animation: vk-now-skift 24s ease-in-out infinite alternate-reverse;
        padding: 18px;
    }
    .vk-outfit::before {
        content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; z-index: 2;
        background: linear-gradient(180deg, #64b5f6, #4dd0e1 45%, #7986cb);
        background-size: 100% 220%;
        animation: vk-kant-skift 9s ease-in-out infinite alternate;
    }
    @keyframes vk-now-skift  { 0% { background-position: 0% 50%; } 100% { background-position: 100% 50%; } }
    @keyframes vk-kant-skift { 0% { background-position: 50% 0%; } 100% { background-position: 50% 100%; } }
    /* Ljusstråk som sveper över korten en gång när resultatet visas. Ligger i ett eget
       lager UNDER texten (z-index) — ett stråk ovanpå tvättar ur den. */
    .vk-now::after, .vk-outfit::after {
        content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 32%; z-index: 0;
        background: linear-gradient(100deg, transparent, rgba(255,255,255,0.13), transparent);
        transform: skewX(-14deg);
        animation: vk-strak 2.6s ease-out 0.35s 1;
        pointer-events: none;
    }
    .vk-outfit::after { animation-delay: 0.6s; }
    @keyframes vk-strak { to { left: 130%; } }
    .vk-now > *, .vk-outfit > * { position: relative; z-index: 1; }

    /* Läsbarhet: större brödtext, luftigare rader och ljusare sekundärfärg
       (#90caf9 → #a9d6ff) — den gamla tonen låg nära gränsen mot den mörka botten. */
    .vk-now-title {
        margin: 0 0 10px; color: #bfe0ff; font-size: 17px; font-weight: 800;
        letter-spacing: 0.2px;
    }
    .vk-now-row { margin: 7px 0; color: #eaf4ff; font-size: 15px; line-height: 1.55; }
    .vk-now-row strong { color: #ffffff; font-weight: 700; }
    .vk-now-sub { color: #a9d6ff; font-size: 13.5px; }
    .vk-outfit-title {
        margin: 0 0 10px; color: #cfe9ff; font-size: 17px; font-weight: 800;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .vk-outfit-text { margin: 0 0 14px; line-height: 1.65; color: #f2f8ff; font-size: 15px; }

    /* Kortens entré: resultatet glider upp i tur och ordning i stället för att bara finnas. */
    @keyframes vk-reveal-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
    .vk-reveal { animation: vk-reveal-in 0.5s cubic-bezier(.22,1,.36,1) both; }
    .vk-reveal-2 { animation-delay: 0.12s; }
    .vk-reveal-3 { animation-delay: 0.24s; }
    .vk-reveal-4 { animation-delay: 0.34s; }

    /* Timstrimman: varje timme poppar in efter den förra. */
    @keyframes vk-timme-in { from { opacity: 0; transform: translateY(8px) scale(.94); } to { opacity: 1; transform: none; } }
    .vk-timme { animation: vk-timme-in 0.38s cubic-bezier(.22,1,.36,1) both; border-radius: 8px; transition: background 0.2s; }
    .vk-timme:hover { background: rgba(255,255,255,0.08); }

    /* Färdmedlets ikon i klädrådets rubrik — ett eget lager så transform biter (ett rent
       inline-element går inte att transformera). Klassen sätts i JS (fardLabel). */
    .vk-fardikon { display: inline-block; will-change: transform; }
    .vk-f-rull   { animation: vk-f-rull 2.6s ease-in-out infinite; }
    .vk-f-rals   { animation: vk-f-rals 3.2s ease-in-out infinite; }
    .vk-f-trampa { animation: vk-f-trampa 1.5s ease-in-out infinite; }
    .vk-f-stega  { animation: vk-f-stega 1.1s ease-in-out infinite; }
    .vk-f-flyg   { animation: vk-f-flyg 3.4s ease-in-out infinite; }
    @keyframes vk-f-rull   { 0%,100% { transform: translateX(-3px) rotate(-1.5deg); } 50% { transform: translateX(3px) rotate(1.5deg); } }
    @keyframes vk-f-rals   { 0% { transform: translateX(-5px); } 50% { transform: translateX(5px); } 100% { transform: translateX(-5px); } }
    @keyframes vk-f-trampa { 0%,100% { transform: translateY(0) rotate(-3deg); } 50% { transform: translateY(-3px) rotate(3deg); } }
    @keyframes vk-f-stega  { 0%,100% { transform: translateY(0) rotate(-4deg); } 50% { transform: translateY(-2px) rotate(4deg); } }
    @keyframes vk-f-flyg   { 0%,100% { transform: translate(-3px,2px) rotate(-4deg); } 50% { transform: translate(3px,-4px) rotate(4deg); } }

    /* Groq-brickan: SAMMA officiella logotyp som bilrådgivningen använder, i stället för en
       egen textrad. Bilden serveras av CarAdvice — den tjänsten ligger på betald plan och är
       alltid vaken, medan console.groq.com är en tredjepartsvärd som kan byta sökväg. */
    .vk-groq {
        display: inline-flex; align-items: center; gap: 7px;
        margin-top: 4px; padding: 5px 12px 5px 9px;
        background: rgba(245,80,54,0.09);
        border: 1px solid rgba(245,80,54,0.28);
        border-radius: 20px; text-decoration: none;
        transition: background 0.2s, border-color 0.2s, transform 0.15s;
    }
    .vk-groq:hover { background: rgba(245,80,54,0.16); border-color: rgba(245,80,54,0.5); transform: translateY(-1px); }
    .vk-groq-logo { display: block; width: 53px; height: 32px; }

    /* Väderikonerna rör på sig — var väderslag på sitt sätt. Klassen sätts i JS utifrån
       ikonens tecken (ikonKlass), för API:t skickar en emoji och ingen vädertyp.
       display:inline-block KRÄVS: transform biter inte på ett rent inline-element. */
    .vk-ikon { display: inline-block; will-change: transform; }
    .vk-ikon.sol    { animation: vk-ikon-sol 9s linear infinite; }
    .vk-ikon.regn   { animation: vk-ikon-regn 1.9s ease-in-out infinite; }
    .vk-ikon.sno    { animation: vk-ikon-sno 4.5s ease-in-out infinite; }
    .vk-ikon.moln   { animation: vk-ikon-moln 4s ease-in-out infinite; }
    .vk-ikon.dimma  { animation: vk-ikon-dimma 5s ease-in-out infinite; }
    .vk-ikon.aska   { animation: vk-ikon-aska 3.4s ease-in-out infinite; }
    @keyframes vk-ikon-sol   { to { transform: rotate(360deg); } }
    @keyframes vk-ikon-regn  { 0%,100% { transform: translateY(-2px); } 55% { transform: translateY(2px); } }
    @keyframes vk-ikon-sno   { 0%,100% { transform: translate(-2px,-1px) rotate(-8deg); } 50% { transform: translate(2px,2px) rotate(8deg); } }
    @keyframes vk-ikon-moln  { 0%,100% { transform: translateX(-3px); } 50% { transform: translateX(3px); } }
    @keyframes vk-ikon-dimma { 0%,100% { opacity: .55; transform: translateX(-2px); } 50% { opacity: 1; transform: translateX(2px); } }
    @keyframes vk-ikon-aska  { 0%,88%,100% { transform: none; filter: none; }
                               90% { transform: scale(1.16); filter: drop-shadow(0 0 7px rgba(255,224,120,.95)); }
                               94% { transform: none; filter: none; }
                               96% { transform: scale(1.1); filter: drop-shadow(0 0 6px rgba(255,224,120,.8)); } }

    @media (prefers-reduced-motion: reduce) {
        .vk-vehicle, .vk-ground, .vk-cloud, .vk-backdrop, .vk-lamps { animation: none; }
        .vk-now, .vk-outfit, .vk-now::after, .vk-outfit::after, .vk-outfit::before,
        .vk-reveal, .vk-timme, .vk-ikon, .vk-fardikon { animation: none; }
        .vk-now, .vk-outfit { background-position: 50% 50%; }
    }
    </style>

    <div id="<?php echo $uid; ?>-widget" style="font-family: sans-serif; max-width: 500px; background: transparent !important;">

        <div class="vk-header">
            <div class="vk-header-icons">
                <div class="vk-header-icons-inner">
                    <span class="vk-header-icon">&#9728;&#65039;</span>
                    <span class="vk-header-icon">&#127780;&#65039;</span>
                    <span class="vk-header-icon">&#127783;&#65039;</span>
                    <span class="vk-header-icon">&#10052;&#65039;</span>
                    <span class="vk-header-icon">&#9925;</span>
                    <span class="vk-header-icon">&#9728;&#65039;</span>
                    <span class="vk-header-icon">&#127780;&#65039;</span>
                    <span class="vk-header-icon">&#127783;&#65039;</span>
                    <span class="vk-header-icon">&#10052;&#65039;</span>
                    <span class="vk-header-icon">&#9925;</span>
                </div>
            </div>
            <div class="vk-header-text">
                <span class="vk-header-title">V&auml;der &amp; Kl&auml;der</span>
                <span class="vk-header-sub">Realtidsv&auml;der &middot; Din plats &middot; <span class="vk-groq-badge">&#9889; Groq AI</span></span>
            </div>
        </div>

        <div id="<?php echo $uid; ?>-step-start">
            <button onclick="window['<?php echo $uid; ?>_start']()" class="vk-start-btn">
                H&auml;mta kl&auml;df&ouml;rslag
            </button>
        </div>

        <div id="<?php echo $uid; ?>-loading-gps" style="display:none; text-align:center; padding:24px 0;">
            <div class="vk-spinner"></div>
            <p style="margin:0; color:#90caf9; font-size:14px;">H&auml;mtar din position...</p>
        </div>

        <div id="<?php echo $uid; ?>-step-transport" style="display:none;">
            <p style="margin-bottom:12px; font-size:15px;"><strong>Hur tar du dig fram idag?</strong></p>
            <div style="display:flex; gap:12px; flex-wrap:wrap;">
                <button onclick="window['<?php echo $uid; ?>_select']('buss')"  style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128652; Buss</button>
                <button onclick="window['<?php echo $uid; ?>_select']('tåg')"   style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128646; T&aring;g</button>
                <button onclick="window['<?php echo $uid; ?>_select']('spårvagn')" style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128651; Sp&aring;rvagn</button>
                <button onclick="window['<?php echo $uid; ?>_select']('tunnelbana')" style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128647; Tunnelbana</button>
                <button onclick="window['<?php echo $uid; ?>_select']('cykel')" style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128690; Cykel</button>
                <button onclick="window['<?php echo $uid; ?>_select']('bil')"   style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128663; Bil</button>
                <button onclick="window['<?php echo $uid; ?>_select']('gång')"  style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#128694; G&aring;ng</button>
                <button onclick="window['<?php echo $uid; ?>_select']('flyg')"  style="background:#fff; border:2px solid #2196F3; color:#1565C0; padding:12px 20px; border-radius:8px; cursor:pointer; font-size:15px;">&#9992;&#65039; Flyg</button>
            </div>
        </div>

        <div id="<?php echo $uid; ?>-loading-outfit" style="display:none; text-align:center; padding:24px 0;">
            <div class="vk-spinner"></div>
            <p style="margin:0; color:#90caf9; font-size:14px;">H&auml;mtar kl&auml;df&ouml;rslag...</p>
        </div>

        <div id="<?php echo $uid; ?>-result" style="display:none;">
            <div class="vk-now vk-reveal">
                <h3 class="vk-now-title">&#127780; V&auml;der just nu</h3>
                <p class="vk-now-row"><strong>Temperatur:</strong> <span id="<?php echo $uid; ?>-temp"></span>&deg;C &nbsp;<span class="vk-now-sub">(upplevd: <span id="<?php echo $uid; ?>-feels"></span>&deg;C)</span></p>
                <p class="vk-now-row"><strong>Vind:</strong> <span id="<?php echo $uid; ?>-wind"></span> m/s &nbsp;<span class="vk-now-sub">fr&aring;n <span id="<?php echo $uid; ?>-winddir"></span></span></p>
                <p class="vk-now-row"><strong>Luftfuktighet:</strong> <span id="<?php echo $uid; ?>-humidity"></span>%</p>
                <p class="vk-now-row"><strong>Nederb&ouml;rd:</strong> <span id="<?php echo $uid; ?>-precip"></span></p>
                <div id="<?php echo $uid; ?>-feelslike-warn" style="display:none; margin-top:8px; padding:7px 11px; background:rgba(100,181,246,0.16); border-left:3px solid #64b5f6; border-radius:4px; color:#cfe9ff; font-size:14px; line-height:1.5;"></div>
                <p id="<?php echo $uid; ?>-uv-row" class="vk-now-row" style="display:none;"><strong>UV-index:</strong> <span id="<?php echo $uid; ?>-uv"></span></p>
                <div id="<?php echo $uid; ?>-forecast-box" style="display:none; margin-top:10px; padding:9px 12px; background:rgba(255,193,7,0.18); border-left:3px solid #FFC107; border-radius:4px; color:#ffe08a; font-size:14px; line-height:1.5;">
                    &#9888; <span id="<?php echo $uid; ?>-forecast-text"></span>
                </div>
                <p id="<?php echo $uid; ?>-sunrise-row" class="vk-now-row" style="display:none; font-size:14px;">&#127774; <span id="<?php echo $uid; ?>-sunrise-val"></span> &nbsp;&#127762; <span id="<?php echo $uid; ?>-sunset-val"></span></p>
                <p id="<?php echo $uid; ?>-hourly-label" style="display:none; margin:12px 0 5px 0; font-size:12px; color:#a9d6ff; text-transform:uppercase; letter-spacing:0.6px; font-weight:700;">N&auml;sta 6 timmar</p>
                <div id="<?php echo $uid; ?>-hourly-strip" style="display:none; flex-wrap:nowrap; gap:4px; justify-content:space-between; padding:10px 8px; background:rgba(255,255,255,0.07); border-radius:8px;"></div>
            </div>
            <div class="vk-outfit vk-reveal">
                <h3 class="vk-outfit-title">&#128085; AI-kl&auml;df&ouml;rslag &mdash; <span id="<?php echo $uid; ?>-transport-label"></span></h3>
                <p id="<?php echo $uid; ?>-outfit" class="vk-outfit-text"></p>
                <a class="vk-groq" href="https://groq.com" target="_blank" rel="noopener noreferrer">
                    <img class="vk-groq-logo" src="https://caradvice.onrender.com/powered-by-groq-dark.svg"
                         alt="Powered by Groq for fast inference." width="53" height="32">
                </a>
            </div>
            <p id="<?php echo $uid; ?>-daily-label" style="display:none; margin:14px 0 5px 0; font-size:12px; color:#a9d6ff; text-transform:uppercase; letter-spacing:0.6px; font-weight:700;">Veckoprognos</p>
            <div id="<?php echo $uid; ?>-daily-strip" class="vk-reveal vk-reveal-3" style="display:none; flex-wrap:nowrap; gap:4px; justify-content:space-between; padding:10px 8px; background:#15283c; border-radius:8px;"></div>
            <div style="display:flex; align-items:center; justify-content:space-between; margin-top:12px; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; gap:8px; flex-wrap:wrap;">
                    <button onclick="window['<?php echo $uid; ?>_reset']()" style="background:none; border:1px solid #aaa; padding:8px 16px; border-radius:6px; cursor:pointer; font-size:13px; color:#555;">
                        &#8635; V&auml;lj nytt f&auml;rdmedel
                    </button>
                    <button onclick="window['<?php echo $uid; ?>_refresh']()" style="background:none; border:1px solid #64b5f6; padding:8px 16px; border-radius:6px; cursor:pointer; font-size:13px; color:#64b5f6;">
                        &#8593; Uppdatera v&auml;der
                    </button>
                    <button id="<?php echo $uid; ?>-share-btn" onclick="window['<?php echo $uid; ?>_share']()" style="background:none; border:1px solid #81c784; padding:8px 16px; border-radius:6px; cursor:pointer; font-size:13px; color:#81c784;">
                        &#128279; Dela
                    </button>
                </div>
                <span id="<?php echo $uid; ?>-rate-info" style="display:none; font-size:11px; color:#aaa;"></span>
            </div>
        </div>

        <!-- Egen m&ouml;rk platta: texterna h&auml;r &auml;r ljusa och stod tidigare n&auml;stan vitt-p&aring;-vitt
             mot sidans ljusa bakgrund. Plattan g&ouml;r rutan l&auml;sbar oavsett sidans tema. -->
        <div id="<?php echo $uid; ?>-no-gps" style="display:none; background:#1a3a5c; border-left:4px solid #64b5f6; padding:16px; border-radius:6px;">
            <p style="font-size:14px; margin-bottom:14px; color:#e3f2fd;">Kunde inte h&auml;mta din position via GPS.</p>
            <div style="margin-bottom:16px;">
                <p style="font-size:14px; margin-bottom:8px; color:#e3f2fd;"><strong>S&ouml;k efter din stad:</strong></p>
                <div style="display:flex; gap:8px;">
                    <input id="<?php echo $uid; ?>-city-input" type="text" placeholder="t.ex. Stockholm"
                        style="flex:1; padding:10px 14px; border-radius:6px; border:1px solid #555; background:#1a2030; color:#fff; font-size:14px; outline:none;"
                        onkeydown="if(event.key==='Enter') window['<?php echo $uid; ?>_citySearch']()" />
                    <button onclick="window['<?php echo $uid; ?>_citySearch']()"
                        style="background:#2196F3; color:white; border:none; padding:10px 18px; border-radius:6px; cursor:pointer; font-size:14px; font-weight:600;">
                        S&ouml;k
                    </button>
                </div>
                <p id="<?php echo $uid; ?>-city-error" style="display:none; color:#ef5350; font-size:13px; margin-top:6px;"></p>
            </div>
            <button onclick="window['<?php echo $uid; ?>_start']()"
                style="background:none; border:1px solid #64b5f6; padding:8px 16px; border-radius:6px; cursor:pointer; font-size:13px; color:#90caf9;">
                F&ouml;rs&ouml;k med GPS igen
            </button>
        </div>

        <div id="<?php echo $uid; ?>-error" style="display:none; background:#3a1a1a; border-left:4px solid #ef5350; padding:14px 16px; border-radius:6px; color:#ffcdd2; font-size:14px; line-height:1.5;"></div>
    </div>
    <?php
    return ob_get_clean();
}

add_shortcode('weather_outfit', 'vader_klader_shortcode');
