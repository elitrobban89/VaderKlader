package com.vaderklader.service;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.vaderklader.model.WeatherData;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.time.DayOfWeek;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** @author Robert Andersson Kopler */
@Service
public class OpenMeteoService {

    private static final String OPEN_METEO_URL =
        "https://api.open-meteo.com/v1/forecast?latitude=%s&longitude=%s" +
        "&current=temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,relative_humidity_2m,precipitation,weather_code,uv_index" +
        "&hourly=weather_code,temperature_2m,precipitation_probability,wind_speed_10m" +
        "&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,weather_code" +
        "&forecast_days=7&forecast_hours=12&timezone=auto";

    private static final long CACHE_TTL_MS = 90 * 60 * 1000L; // 90 min — covers transient rate-limit periods

    private record CacheEntry(WeatherData data, long timestamp) {}
    private final Map<String, CacheEntry> weatherCache = new ConcurrentHashMap<>();

    private static final Logger log = LoggerFactory.getLogger(OpenMeteoService.class);

    private final RestClient restClient;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private final MetNorwayService metNorwayService;

    public OpenMeteoService(MetNorwayService metNorwayService) {
        this.metNorwayService = metNorwayService;
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(5000);
        factory.setReadTimeout(10000);
        this.restClient = RestClient.builder().requestFactory(factory).build();
    }

    public WeatherData getWeather(double lat, double lon) {
        // ~10 km grid: besökare i samma område delar cache-post OCH API-anrop —
        // vädret hämtas för grid-punkten, inte exakta positionen, annars matchar
        // cache-innehållet inte nyckeln och varje unik besökare kostar ett anrop
        double gridLat = Math.round(lat * 10.0) / 10.0;
        double gridLon = Math.round(lon * 10.0) / 10.0;
        String key = gridLat + "," + gridLon;
        String url = String.format(OPEN_METEO_URL,
            String.valueOf(gridLat).replace(",", "."),
            String.valueOf(gridLon).replace(",", "."));

        CacheEntry existing = weatherCache.get(key);
        if (existing != null && System.currentTimeMillis() - existing.timestamp() < CACHE_TTL_MS)
            return existing.data();

        try {
            String json = restClient.get().uri(url).retrieve().body(String.class);
            return cache(key, parseResponse(json));
        } catch (Exception e) {
            // Open-Meteos dygnskvot räknas per IP, och Render delar utgående IP med andra
            // kunder — en färsk prognos från MET Norway slår en gammal ur cachen
            try {
                WeatherData data = parseResponse(metNorwayService.fetchAsOpenMeteoJson(gridLat, gridLon));
                log.warn("Open-Meteo svarade inte ({}) — vädret kom från MET Norway", e.getMessage());
                return cache(key, data);
            } catch (Exception metError) {
                CacheEntry cached = weatherCache.get(key);
                if (cached != null) return cached.data(); // use any cached data, even stale, on error
                throw new RuntimeException("Kunde inte hämta väderdata: " + e.getMessage()
                    + " (reserven MET Norway: " + metError.getMessage() + ")");
            }
        }
    }

    private WeatherData cache(String key, WeatherData data) {
        if (weatherCache.size() > 500) weatherCache.clear();
        weatherCache.put(key, new CacheEntry(data, System.currentTimeMillis()));
        return data;
    }

    WeatherData parseResponse(String json) throws Exception {
        JsonNode root    = objectMapper.readTree(json);
        JsonNode current = root.get("current");

        double temperature    = current.get("temperature_2m").asDouble(0);
        double feelsLike      = current.get("apparent_temperature").asDouble(0);
        double windSpeedKmh   = current.get("wind_speed_10m").asDouble(0);
        int windDirDeg        = current.get("wind_direction_10m").asInt(0);
        double humidity       = current.get("relative_humidity_2m").asDouble(0);
        double precipitation  = current.get("precipitation").asDouble(0);
        int weatherCode       = current.get("weather_code").asInt(0);
        double uvIndex        = current.get("uv_index").asDouble(0);

        double windSpeedMs = Math.round((windSpeedKmh / 3.6) * 10.0) / 10.0;
        String windDirection = toCardinal(windDirDeg);
        int precipCategory = weatherCodeToPrecipCategory(weatherCode);
        String forecastWarning = detectForecastWarning(root);
        boolean isDark = detectIsDark(root);

        String sunriseRaw = root.get("daily").get("sunrise").get(0).asString("");
        String sunsetRaw  = root.get("daily").get("sunset").get(0).asString("");
        String sunrise = sunriseRaw.length() >= 16 ? sunriseRaw.substring(11, 16) : "";
        String sunset  = sunsetRaw.length()  >= 16 ? sunsetRaw.substring(11, 16)  : "";
        if (!sunrise.isEmpty() && !sunset.isEmpty()) {
            // Klockslagen ensamma skiljer inte polarnatt från midnattssol: Open-Meteo ger 00:00
            // för båda, och bara datumet på solnedgången (samma dag eller nästa) säger vilket
            // det är. Polarnatt skickas som 00:00–00:00 och midnattssol som 00:00–24:00.
            boolean polarnatt = sunsetRaw.compareTo(sunriseRaw) <= 0;
            boolean midnattssol = sunrise.equals("00:00") && !polarnatt
                    && (sunset.equals("00:00") || sunset.equals("23:59"));
            if (polarnatt)        { sunrise = "00:00"; sunset = "00:00"; }
            else if (midnattssol) { sunset = "24:00"; }
        }

        List<WeatherData.HourlyForecast> hourlyForecast = extractHourlyForecast(root);
        List<WeatherData.DailyForecast> dailyForecast = extractDailyForecast(root);

        return new WeatherData(temperature, feelsLike, windSpeedMs, windDirection,
                humidity, precipitation, precipCategory, uvIndex, isDark, forecastWarning,
                sunrise, sunset, hourlyForecast, dailyForecast);
    }

    private List<WeatherData.HourlyForecast> extractHourlyForecast(JsonNode root) {
        List<WeatherData.HourlyForecast> result = new ArrayList<>();
        try {
            String currentTime = root.get("current").get("time").asString("");
            String currentHour = currentTime.substring(0, 13);
            JsonNode times  = root.get("hourly").get("time");
            JsonNode codes  = root.get("hourly").get("weather_code");
            JsonNode temps  = root.get("hourly").get("temperature_2m");
            JsonNode probs  = root.get("hourly").get("precipitation_probability");
            JsonNode winds  = root.get("hourly").get("wind_speed_10m");

            int currentIndex = -1;
            for (int i = 0; i < times.size(); i++) {
                if (times.get(i).asString("").startsWith(currentHour)) {
                    currentIndex = i;
                    break;
                }
            }
            if (currentIndex < 0) return result;

            for (int h = 1; h <= 6; h++) {
                int idx = currentIndex + h;
                if (idx >= times.size()) break;
                int code  = codes.get(idx).asInt(0);
                double temp = Math.round(temps.get(idx).asDouble(0) * 10.0) / 10.0;
                int prob  = probs != null && !probs.get(idx).isNull() ? probs.get(idx).asInt(0) : 0;
                double windKmh = winds != null && !winds.get(idx).isNull() ? winds.get(idx).asDouble(0) : 0;
                double windMs = Math.round((windKmh / 3.6) * 10.0) / 10.0;
                result.add(new WeatherData.HourlyForecast(h, weatherCodeToIcon(code), temp, prob, windMs));
            }
        } catch (Exception ignored) {}
        return result;
    }

    private List<WeatherData.DailyForecast> extractDailyForecast(JsonNode root) {
        List<WeatherData.DailyForecast> result = new ArrayList<>();
        try {
            JsonNode dates   = root.get("daily").get("time");
            JsonNode maxTemps = root.get("daily").get("temperature_2m_max");
            JsonNode minTemps = root.get("daily").get("temperature_2m_min");
            JsonNode codes   = root.get("daily").get("weather_code");

            int days = Math.min(dates.size(), 7);
            for (int i = 0; i < days; i++) {
                String dateStr = dates.get(i).asString("");
                String dayName = i == 0 ? "Idag" : i == 1 ? "Imorgon" : toDayNameSv(dateStr);
                int code = codes.get(i).asInt(0);
                String icon = weatherCodeToIcon(code);
                double max = Math.round(maxTemps.get(i).asDouble(0) * 10.0) / 10.0;
                double min = Math.round(minTemps.get(i).asDouble(0) * 10.0) / 10.0;
                String outfit = dailyOutfit(max, code);
                result.add(new WeatherData.DailyForecast(dayName, icon, max, min, outfit));
            }
        } catch (Exception ignored) {}
        return result;
    }

    String dailyOutfit(double tempMax, int weatherCode) {
        boolean rain = (weatherCode >= 51 && weatherCode <= 67) || (weatherCode >= 80 && weatherCode <= 82)
                       || weatherCode == 95 || weatherCode == 96 || weatherCode == 99;
        boolean snow = (weatherCode >= 71 && weatherCode <= 77) || weatherCode == 85 || weatherCode == 86;
        if (snow) return tempMax >= 5 ? "Jacka + stövlar" : "Vinterjacka + stövlar";
        if (rain) {
            if (tempMax >= 20) return "T-shirt + regnjacka";
            if (tempMax >= 10) return "Jacka + regnjacka";
            return "Vinterjacka + regn";
        }
        if (tempMax >= 25) return "T-shirt + shorts";
        if (tempMax >= 20) return "T-shirt";
        if (tempMax >= 15) return "Tunn tröja";
        if (tempMax >= 10) return "Tröja + jacka";
        if (tempMax >= 5)  return "Tjock jacka";
        if (tempMax >= 0)  return "Vinterjacka";
        return "Vinterjacka + lager";
    }

    String toDayNameSv(String dateStr) {
        try {
            DayOfWeek dow = LocalDate.parse(dateStr).getDayOfWeek();
            return switch (dow) {
                case MONDAY    -> "Mån";
                case TUESDAY   -> "Tis";
                case WEDNESDAY -> "Ons";
                case THURSDAY  -> "Tor";
                case FRIDAY    -> "Fre";
                case SATURDAY  -> "Lör";
                case SUNDAY    -> "Sön";
            };
        } catch (Exception e) {
            return dateStr;
        }
    }

    String weatherCodeToIcon(int code) {
        if (code == 0)                               return "☀️";
        if (code <= 2)                               return "🌤️";
        if (code <= 3)                               return "☁️";
        if (code == 45 || code == 48)                return "🌫️";
        if (code >= 51 && code <= 57)                return "🌦️";
        if (code >= 61 && code <= 67)                return "🌧️";
        if (code >= 71 && code <= 77)                return "❄️";
        if (code >= 80 && code <= 82)                return "🌧️";
        if (code == 85 || code == 86)                return "❄️";
        if (code == 95)                              return "⛈️";
        if (code == 96 || code == 99)                return "⛈️";
        return "🌡️";
    }

    private boolean detectIsDark(JsonNode root) {
        try {
            String currentTime = root.get("current").get("time").asString("");
            String sunrise = root.get("daily").get("sunrise").get(0).asString("");
            String sunset  = root.get("daily").get("sunset").get(0).asString("");
            return currentTime.compareTo(sunrise) < 0 || currentTime.compareTo(sunset) > 0;
        } catch (Exception e) {
            return false;
        }
    }

    private String detectForecastWarning(JsonNode root) {
        try {
            String currentTime = root.get("current").get("time").asString("");
            JsonNode times = root.get("hourly").get("time");
            JsonNode codes = root.get("hourly").get("weather_code");

            String currentHour = currentTime.substring(0, 13);
            int currentIndex = -1;
            for (int i = 0; i < times.size(); i++) {
                if (times.get(i).asString("").startsWith(currentHour)) {
                    currentIndex = i;
                    break;
                }
            }
            if (currentIndex < 0) return null;

            for (int h = 1; h <= 6; h++) {
                int idx = currentIndex + h;
                if (idx >= codes.size()) break;
                int code = codes.get(idx).asInt(0);
                if (code >= 51) {
                    String timeStr = times.get(idx).asString("");
                    int forecastHour = Integer.parseInt(timeStr.substring(11, 13));
                    String type;
                    if (code == 96 || code == 99) type = "Åska med hagel";
                    else if (code == 95)          type = "Åska";
                    else if ((code >= 71 && code <= 77) || code == 85 || code == 86) type = "Snöfall";
                    else                          type = "Regn";
                    return String.format("%s väntas om ca %d timm%s (ca kl %02d:00)",
                        type, h, h == 1 ? "e" : "ar", forecastHour);
                }
            }
            return null;
        } catch (Exception e) {
            return null;
        }
    }

    String toCardinal(int deg) {
        String[] dirs = {"Norr", "Nordost", "Öst", "Sydost", "Syd", "Sydväst", "Väst", "Nordväst"};
        return dirs[(int) Math.round(deg / 45.0) % 8];
    }

    int weatherCodeToPrecipCategory(int code) {
        if (code == 0 || code <= 3)              return 0;
        if (code == 45 || code == 48)            return 9;
        if (code == 51 || code == 53 || code == 55) return 4;
        if (code == 56 || code == 57)            return 6;
        if (code == 61 || code == 80)            return 3;
        if (code == 63 || code == 81)            return 10;
        if (code == 65 || code == 82)            return 11;
        if (code == 66 || code == 67)            return 5;
        if (code == 71 || code == 85)            return 12;
        if (code == 73 || code == 77)            return 1;
        if (code == 75 || code == 86)            return 13;
        if (code == 95)                          return 7;
        if (code == 96 || code == 99)            return 8;
        return 0;
    }
}
