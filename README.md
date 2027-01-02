# Väder & Kläder

[![Build & Test](https://github.com/elitrobban89/VaderKlader/actions/workflows/maven.yml/badge.svg)](https://github.com/elitrobban89/VaderKlader/actions/workflows/maven.yml)

AI-genererade klädförslag baserat på väder och färdmedel. Inbyggd i WordPress via shortcode-plugin med Java-backend.

## Flöde

GPS → välj färdmedel (Buss / Tåg / Spårvagn / Tunnelbana / Cykel / Bil / Gång / Flyg) → väderdata hämtas → AI-klädförslag visas

## UI
Widgeten har en animerad rubrikrad med rullande väderikoner (☀️ 🌤️ 🌧️ ❄️ ⛅) mot mörk blå bakgrund — mobilanpassad med media query under 420px. Startknappen har pulserande glow, shimmer-effekt och float-animation. Väder- och klädförslagsrutorna har mörkt färgtema med Groq-badge.

## Funktioner

- **Uppstartssplash** (ny 2026-12-20, `src/main/resources/static/vader-splash.js`, serveras från Render och auto-injiceras av WP-pluginens footer-script) — samma ö i 3D, där vädret går från **regn till snö till sol** på fem sekunder och figuren byter kläder och färdmedel. Visar vädret i Stockholm eller på den sparade positionen, och versionerna av Java, Spring Boot, Groq-modellen och Render-deployen ur `/api/system`. Visas en gång per webbläsare; återspela med `?splash=1`
- **Upplevd temperatur** — Open-Meteo `apparent_temperature` visas i väderkortet och skickas till AI:n för mer relevanta klädråd
- **Prognos** — timprognos för de nästa 6 timmarna. Om regn, snö, åska eller hagel väntas visas en gul varning i väderkortet och AI:n nämner det med ungefärlig tid. Åska och hagel ger specifika råd (söka skydd, cyklister bör stanna)
- **IP-begränsning** — max 30 förfrågningar per timme och IP-adress (sliding window, 429 vid överskridning)
- **Caching** — identisk väder + färdmedel-kombination cachas i 30 minuter, sparar tokens och ger snabbare svar
- **Groq-kvalitet** — system-prompt sätter persona, `temperature: 0.4` för konsistenta svar, `max_tokens: 400` håller svaren koncisa (`reasoning_effort: low` så gpt-oss inte bränner budgeten på reasoning)
- **Väder-fallback-cache** — Open-Meteo-data cachas per position (~10 km-grid, 90 min TTL); vädret hämtas för grid-punkten så närliggande besökare delar både cache-post och API-anrop; `forecast_hours=12` begränsar timprognosen till det som faktiskt används (Open-Meteo viktar dagsgränsen efter datamängd); vid API-fel (429 eller nätverksfel) hämtas vädret i stället från MET Norway (se nästa punkt), och först om även det fallerar returneras senaste cachat värde oavsett ålder; cache-tak på 500 positioner
- **Reservkälla MET Norway** (2026-10-05) — Open-Meteos gratisnivå har en dygnskvot **per IP**, och Renders gratistjänster delar utgående IP med andra kunder. Kvoten kan därför ta slut utan att appen själv gjort många anrop (`429 Daily API request limit exceeded`), och då kunde ingen besökare få klädråd resten av dygnet. `MetNorwayService` hämtar då Locationforecast från `api.met.no` (samma data som yr.no; ingen nyckel, ingen dygnskvot, kräver en User-Agent som pekar ut appen) och gör om svaret till **Open-Meteos format**, så att samma `parseResponse` och samma prov gäller för båda källorna. MET svarar bara i UTC och saknar soltider: tidszonen är `Europe/Stockholm` inom Sverige och en longitudzon utomlands, och soluppgång/solnedgång räknas fram med soluppgångsekvationen (midnattssol och polarnatt hanteras). MET Norway har en egen rad i splashen
- **Regelbaserat + fallback-modell** — om `openai/gpt-oss-120b`-kvoten är slut provas `qwen/qwen3.8-27b` automatiskt; om det också misslyckas genereras ett regelbaserat klädförslag baserat på upplevd temperatur, nederbörd, vindstyrka och mörkertillstånd (8 temperaturintervall, stöd för cykel, regn, snö, åska, reflexer) — alltid ett svar till användaren
- **Felhantering** — Groq 429 ger svensk feltext med retry-tid ("Försök igen om X minuter"), stilad felruta i widgeten
- **Färdmedel** — alla åtta alternativ (Buss, Tåg, Spårvagn, Tunnelbana, Cykel, Bil, Gång, Flyg) har specifik kontext för AI:n — flyget t.ex. bil/taxi till flygplatsen, varm terminal men sval kabin
- **UV-index** — visas i väderkortet och skickas till AI:n vid UV ≥ 3, ger råd om solskydd och solhatt
- **Vindriktning** — Open-Meteo `wind_direction_10m` omvandlas till svensk kardinalriktning (Norr, Nordost osv.), visas i väderkortet och används av AI:n
- **Optimerad prompt** — ~80 tokens sparas per anrop genom kortare instruktioner, ger ~25% mer kapacitet per dag
- **Cache-hantering** — max 500 entries, äldsta hälften rensas automatiskt när taket nås
- **Groq-status i health** — `GET /api/health` returnerar `groq: quota_exceeded` och `retryIn` när dagsgränsen är nådd
- **Mörker-detection** — sunrise/sunset från Open-Meteo, AI:n rekommenderar reflexer efter mörkrets inbrott
- **Reset-fix** — prognos-varning och UV-rad döljs korrekt när användaren väljer nytt färdmedel
- **Koordinatvalidering** — ogiltiga lat/lon ger 400 Bad Request med tydligt felmeddelande
- **Timeouts** — 5s connect / 10s read på Open-Meteo och Groq, inga frysta requests
- **Årstidskontext** — aktuell månad skickas till AI:n för säsongsanpassade klädråd
- **Cache-nyckel** — inkluderar vindrikting och mörker, dag/natt och nord/sydvind ger separata svar
- **Quota-reset** — `quotaExceededUntil` nollställs vid lyckat Groq-anrop, health-endpointen stämmer efter omstart
- **Browser-cache (localStorage)** — senaste resultatet visas direkt vid sidladdning inom 30 min, ingen väntan eller GPS-prompt
- **Anrop-räknare** — visar återstående anrop (t.ex. "28/30 anrop kvar"), varning i orange/rött när ≤ 6/3 kvar
- **Rate limit-nedräkning** — vid IP-gränsen visas en live-countdown ("Försök igen om 4 min 32 sek") som automatiskt visar startknappen när det är fritt
- **Stadssökning** — om GPS nekas kan användaren söka på stad (via Nominatim/OpenStreetMap) för att ändå få klädförslag
- **Regnintensietet** — skillnad mellan Lätt regn, Måttligt regn och Kraftigt regn (Open-Meteo koder 61/63/65/80/81/82)
- **Snöintensietet** — Lätt snö vs Kraftig snö (koder 71/73/75)
- **Dimma** — weather code 45/48 ger "Dimma" i väderkortet och AI:n ger råd om synlighet
- **Rate limit-headers** — `X-RateLimit-Remaining` och `X-RateLimit-Limit` i varje svar, exponerade via CORS
- **Retry-After** — 429-svar inkluderar `retryAfterSeconds` och `Retry-After`-header med exakt väntetid
- **WordPress content-filter fix** — JavaScript-blocket ligger i `wp_footer`-action (priority 99) för att undvika att WordPress `the_content`-filter konverterar `&&` till `&#038;&#038;` och bryter koden
- **Refresh-knapp** — uppdaterar väder och klädförslag med ett klick utan att byta färdmedel, rensar localStorage-cachen
- **Färdmedelsvalet i 3D** (2026-12-20, `static/vader-fardval.js`) — åtta kort med varsin 3D-modell (Three.js) som kör på sin egen väg, räls eller himmel och lutar mot muspekaren. Samma modell kör i väntescenen medan förslaget hämtas. Filen laddas av `vader-splash.js`, så pluginet behöver inte laddas upp på nytt, och korten är pluginets egna knappar. Utan WebGL visas emojin. Sedan 2026-12-21 hämtas Three.js strax efter sidladdningen: på en telefon hann man annars trycka på ett kort medan det ännu visade emojin, och 3D syntes först i väntescenen. Sedan plugin 3.4 (2026-12-22) kommer filerna från jsDelivr i stället för Render: när tjänsten sov dröjde de tills den vaknat, och hela första sökningen gick i 2D. Render är reserv
- **Resultatet i 3D** (2026-12-20, `static/vader-resultat.js`) — vädret just nu som en liten ö i 3D med regn, snö, dimma, sol eller natt. Figuren bär plaggen som AI-rådet nämner, och färdmedlet står bredvid. Under finns brickor för vind, fukt, nederbörd och sol, timmarna som temperaturkurva och veckan som staplar. Siffrorna är pluginets egna, lästa ur dess sparade svar; saknas det visas den gamla vyn
- **Startvyn och figuren** (2026-12-22) — figuren har fått ansikte, frisyr, formad jacka, skor och ryggsäck, blinkar och vinkar ibland (`person` i `vader-fardval.js`). Startvyn visar den på ön ovanför knappen "Hämta klädförslag" (`startvy` i `vader-resultat.js`), och huvudet och stadssökningen har samma stil. Knapparna är pluginets egna, så ingen ny uppladdning behövs
- **Levande ikoner** (2026-12-22) — vattnet i droppen står lika högt som luftfuktigheten och skvalpar, vindstråken går fortare när det blåser mer, solen vandrar upp längs bågen, och uppehåll visar sol, måne eller moln efter vädret. Allt står stilla vid `prefers-reduced-motion`
- **Resultatsidan** (2026-12-22) — klädrådet ligger direkt under scenen, med varje plagg som en egen ruta ritad i figurens färger (`RITAT` i `vader-resultat.js`). Brickorna, timmarna och veckan följer under, och knapparna har en egen panel
- **Levande gråväder** (2026-12-26, `tacke` i `vader-resultat.js`) — vid moln, dimma, regn och snö driver en molnbank genom timmarna i vindens takt, och sol eller månsken vandrar bakom den. Regn och snö faller även i veckans rader
- **Levande dimma** (2027-01-01, `vaderscen` och `dimbank` i `vader-resultat.js`) — dimbankar i tre lager driver runt ön i vindens takt, träden bleknar på djupet och solen eller månen är en blek skiva bakom slöjorna. Lyktan lyser med en gloria. Samma dimma driver genom timmarna och veckan, och ikonen har fått sol eller måne bakom slöjorna. Visar prognosen dimma utan nederbörd står det "Dimma" och inte "Nederbörd"
- **jsDelivr töms automatiskt** (2026-12-26, `.github/workflows/tom-jsdelivr.yml`) — sidan hämtar skripten därifrån, och `@main` kan annars ligga kvar i upp till 12 timmar. Vid varje push som ändrar skripten töms kopian, och jobbet blir rött om den gamla filen ändå är kvar. Kör det för hand med **Run workflow** under Actions. Egen kontroll görs med `curl --compressed`: den komprimerade kopian är den webbläsaren får
- **Levande timmar och vecka** (2026-12-26) — varje timme har sin egen himmel (dag, skymning eller natt efter soltiderna) med ritat väder: regnet tätnar med nederbördsrisken och lutar med vinden, och en ljuspunkt följer temperaturkurvan. I veckan har staplarna färg efter graderna, dagens stapel visar temperaturen just nu och dagens plagg är ritade. Animationerna spelar när rutorna syns och vilar annars
- **Animerad transportscen** — när man valt färdmedel visas en liten tema-scen (i stället för en vanlig spinner) där fordonet guppar medan bakgrund/mark scrollar förbi: **räls med två skenor + slipers** för tåg/spårvagn/tunnelbana, **scrollande bergssiluett + väg** för cykel, **grönt gräs + övergångsställe (zebra)** för gång, **riktig bilväg (asfalt + gul streckad mittlinje) med förbiglidande gatulampor** för bil/buss, och drivande moln för flyg; temafärgad, respekterar `prefers-reduced-motion`, mobilanpassad
- **Feels like-varning** — blå varningsrad visas när upplevd temperatur avviker mer än 4°C från faktisk (t.ex. "Känns 6°C kallare pga vind")
- **Nederbördsmängd** — visar mm bredvid beskrivningen när det regnar/snöar, t.ex. "Lätt regn (0.4 mm)"
- **6-timmarsprognos** — horisontell remsa visar "Om Xh", ikon, temperatur, regnchans (%) och vindstyrka (m/s) för nästa 6 timmar
- **Veckoprognos med klädförslag** — 5-dagarsöversikt med dagsnamn (Idag/Imorgon/Mån/Tis…), väderikon, max- och min-temperatur, samt ett kort regelbaserat klädtips per dag baserat på maxtemperatur och vädertyp (t.ex. "Tröja + jacka", "T-shirt + regnjacka", "Vinterjacka + stövlar") — genereras på backend utan extra AI-anrop
- **Soluppgång/solnedgång** — visas i väderkortet med klockslag från Open-Meteo daily. Norr om polcirkeln står det **Polarnatt** eller **Midnattssol** när solen inte går upp eller ned
- **Transport-emojis** — färdmedelsetiketter inkluderar emoji: Buss 🚌, Tåg 🚆, Spårvagn 🚋, Tunnelbana 🚇, Cykel 🚲, Bil 🚗, Gång 🚶, Flyg ✈️
- **Laddningsspinners** — CSS-spinner visas under GPS-hämtning och klädförslagsgenerering
- **Naturlig prognos i AI-svar** — kommande regn/snö nämns i klädråden utan att duplicera varningsrutan
- **GPS-position sparas** — lat/lon cachas i localStorage i 6 timmar, återbesök inom 6h hoppar direkt till transport-valet utan ny GPS-prompt
- **Dela-knapp** — 🔗-knapp delar aktuellt klädförslag via Web Share API på mobil (systemets inbyggda delningsblad); på desktop kopieras texten till urklipp med bekräftelsefeedback

## Stack

| Del | Teknik |
|-----|--------|
| Frontend | WordPress (PHP), JavaScript |
| Backend | Java 27, Spring Boot 4.2.1, Docker — hostad på [Render](https://render.com) |
| Väder | [Open-Meteo](https://open-meteo.com/) — gratis; reserv [MET Norway](https://api.met.no/) (yr.no) |
| AI | [Groq](https://console.groq.com/) `openai/gpt-oss-120b` (fallback: `qwen/qwen3.8-27b`) — gratis |

> **Java 27 sedan 2026-09-22** (GA 15 september). Provat på riktigt innan det byttes: ren ombyggnad på JDK 27+35, klassfilsversion **71** och gröna tester — varken Mockito eller Byte Buddy behövde röras.
>
> Bygget kör på **Eclipse Temurin 27**: `eclipse-temurin:27-jdk` bygger, `eclipse-temurin:27-jre` kör och CI använder `distribution: 'temurin'`. Mellan 2026-09-22 och 2026-10-05 gick bygget på BellSoft Liberica, eftersom Temurin ännu inte hade publicerat några 27-avbildningar. Maven kommer fortfarande från **Maven-wrappern i repot** (3.9.16): `maven:3.9-eclipse-temurin-27` finns inte än, och wrappern hämtar Maven själv med wget, curl **eller bara java**.
## Tester & CI

42 tester i tre lager — ren logik, HTTP-felvägar och controller-lagret (MockMvc, tjänsterna mockas):

| Testklass | Täcker |
|-----------|--------|
| `OpenMeteoServiceTest` (8) | Parsning av riktigt Open-Meteo-fixtur-JSON: regn-varning, tim/dagsprognos, km/h→m/s, väderstreck, klädråd per dag |
| `MetNorwayServiceTest` (7) | Reserven: ett riktigt MET-svar (Stockholm) blir Open-Meteo-JSON som `parseResponse` läser — aktuell timme, sex timmar framåt, sju dagar; soltider mot facit sommar och vinter, midnattssol/polarnatt i Abisko, symbolkod → WMO-kod, tidszon |
| `ClaudeServiceTest` (15) | Regelbaserad fallback (inkl. flygets kabin-/säkerhetskontrollstips), cachenyckelns avrundning, 429-retry-parsning, promptbygget med färdmedelskontext (flyg, spårvagn, tunnelbana) |
| `ClaudeServiceHttpTest` (4) | HTTP-felvägar mot lokal stubbserver: 429 sätter kvotspärr + provar fallback-modellen, dubbel-429 ger regelbaserat svar, trasigt JSON kraschar inte |
| `WeatherOutfitControllerTest` (8) | Koordinatvalidering 400, rate limit-headers + 429 med Retry-After, health med kvotstatus, felformat vid tjänstefel. **`/api/version` svarar med commit OCH modellkedjan** (2026-09-17): Groq avvecklade `qwen/qwen3.6-27b`, som var den hårdkodade fallbacken här, och när bytet till 3.8 var pushat gick det **inte att se utifrån** om tjänsten kört igång den nya koden — `/api/health` svarar `groq: ok`, men det betyder bara att kvoten inte är slut och säger ingenting om vare sig commit eller modellnamn. Ett anrop svarar nu på båda frågorna. Provet låser dessutom att endpointen fungerar **när kvoten är slut**: det är precis då man vill kunna se vilken kod som kör |

```bash
mvn test
```

GitHub Actions ([maven.yml](.github/workflows/maven.yml)) kör testerna på varje push — badgen överst visar status.

## API

```
GET /api/weather-outfit?lat=59.33&lon=18.06&transport=cykel
GET /api/health     -> { status, groq }  - groq: "ok" betyder att KVOTEN inte ar slut
GET /api/version    -> { version, commit, branch, models, uptimeSeconds }
GET /api/system     -> { java, springBoot, deployCommit, deployBranch, model }  - till splashens Java-rad
```

**`/api/version` finns for att svara pa "hann deployen ut?" utan Render-dashboarden.** `commit` och
`branch` kommer ur Renders miljovariabler (lokalt blir de `unknown`/`local`), och `models` ar
modellkedjan koden faktiskt ar byggd med - primar forst, fallback sist. Lag `uptimeSeconds` betyder
att instansen nyss startat om, vilket ar normalt pa gratisnivan och inte ett fel.

Giltiga `transport`-värden: `buss`, `tåg`, `spårvagn`, `tunnelbana`, `cykel`, `bil`, `gång`, `flyg` — okänt värde ger ett generellt klädförslag utan färdmedelskontext.

## Installation

**Backend på Render:**
1. New → Web Service → välj detta repo → Language: Docker
2. Lägg till miljövariabel `GROQ_API_KEY`
3. Deploy

**Lokalt:**
```bash
GROQ_API_KEY=din-nyckel mvn package
java -jar target/vader-klader-1.0-SNAPSHOT.jar
```

**WordPress-plugin:**
1. Packa `wordpress/weather-outfit-shortcode.php` som `vader-klader.zip`. Zip-filen ligger bara lokalt, den är undantagen i `.gitignore`
2. Ladda upp via Insticksprogram → Lägg till nytt (ersätter befintlig version vid uppgradering)
3. Lägg till `[weather_outfit]` på valfri sida

Installerad version på elitrobban.se: **3.4** (uppladdad 2026-12-22, samma version som i repot). **2.9** (2026-09-08, fyra fel funna vid en skarp genomgång av hela flödet i webbläsaren: "Uppdatera väder" var död efter omladdning, nätverksfel visade engelska "Failed to fetch", delningstexten tappade färdmedelsikonen till WordPress emoji-bilder, och no-gps-rutan var nästan vitt på vitt). **3.3** (2026-12-20) hämtar `vader-splash.js` med dagens datum i adressen, så att en telefon inte visar en gammal sparad kopia. Allt annat nytt från 2026-12-20 serveras från Render och fungerar utan ny uppladdning. **3.4** (2026-12-22) hämtar `vader-splash.js` och 3D-filerna från jsDelivr med Render som reserv, och väcker tjänsten när sidan öppnas. jsDelivr läser `main` på GitHub och kan ligga upp till 12 timmar efter en push; töm med `https://purge.jsdelivr.net/gh/elitrobban89/VaderKlader@main/src/main/resources/static/vader-fardval.js` (samma för de andra filerna). Håll `Version:`-raden i PHP-headern i synk mellan repo och WordPress vid varje ändring.

## Footer

Projektkort i WordPress-footern finns i `wordpress/footer-projektkort.html`. Klistra in innehållet i ett Anpassad HTML-block i footern. CSS-fixet i filen tvingar WordPress Gutenberg-flexblocken att staplas vertikalt på mobil via `:has(.pj-wrap)`.

## Driftsättning

**Startcache sedan 2026-12-19:** när imagen byggs startas appen en gång, och Javas startcache (`app.aot`, JEP 514) sparas i den. Där ligger klasserna redan inlästa och länkade, ett arbete som Java annars gör om vid varje start. Tjänsten vaknar då på 14 sekunder i stället för 48, uppmätt lokalt med 0,1 processorkärna. JVM-flaggorna i Dockerfilen måste vara desamma när cachen spelas in och när appen körs. Statiska filer skickas med `Cache-Control: no-cache`, så att besökare får ny JavaScript direkt efter en deploy.

Tjänsten ligger på Renders gratisnivå och somnar efter en stunds tystnad, så första besöket efter en paus får vänta. UptimeRobot övervakar tjänsten men håller den inte vaken, eftersom det drog för mycket på gratisnivån. Hälsokontroll:
```
https://vaderklader-1.onrender.com/api/health
```
Viktigt: använd `/api/health` — inte `/api/weather-outfit` — annars förbrukas Groq-tokens i onödan (dagsgräns 100 000).

## Live

[elitrobban.se/vader](https://elitrobban.se/vader/)
## Upphovsrätt och användning

Copyright © 2026 Robert Andersson Kopler. Alla rättigheter förbehållna.

Koden är märkt med upphovsmannens namn i flera lager: som `@author` i varje Java-klass,
överst i varje serverad JS-, HTML- och PHP-fil, i `NOTICE`, i konstanten
`Authorship.AUTHOR` och i HTTP-huvudet `X-Author` på varje svar från tjänsten.
`Authorship` kontrollerar vid uppstart att konstanten inte ändrats och loggar ett fel om
den har det. Kontrollen stänger **aldrig** av tjänsten — en vakt som fäller en tjänst i
drift för att en textsträng ändrats gör mer skada än den förhindrar.

**Du får** läsa koden, köra den lokalt, lära av den och låta dig inspireras av den i egna
studie- och portföljprojekt.

**Du får inte** sprida den vidare som din egen, publicera kopior av den, eller använda den —
helt eller delvis — i kommersiellt syfte eller i en tjänst som konkurrerar med denna.

Vill du använda något härifrån utanför de ramarna går det ofta bra — fråga först.

Att ta bort märkningen ur källkoden är tekniskt möjligt för den som har koden. Det som
skyddar upphovet är upphovsrätten och git-historiken; lagren ovan finns för att göra ett
intrång arbetsamt och synligt, inte omöjligt.
