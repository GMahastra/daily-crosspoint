// Weather from Open-Meteo (no API key; free for personal, non-commercial use).
// https://open-meteo.com/en/docs

const HOURLY_SLOTS = [6, 9, 12, 15, 18, 21];

function round(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return null;
  const r = Math.round(Number(n));
  return r === 0 ? 0 : r; // avoid "-0"
}

function hhmm(iso) {
  // Open-Meteo returns local times like "2026-12-12T05:47" when a timezone is requested.
  const m = /T(\d{2}):(\d{2})/.exec(iso || '');
  return m ? `${m[1]}:${m[2]}` : '--:--';
}

export async function fetchWeather({ lat, lon, tz, fetchImpl = fetch, timeoutMs = 5000 }) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    hourly: 'precipitation_probability',
    timezone: tz,
    forecast_days: '1',
    wind_speed_unit: 'kmh',
  }).toString();

  const res = await fetchImpl(url.toString(), {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'crosspoint-daily-sleep-screen' },
  });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const j = await res.json();
  if (!j || !j.current || !j.daily) throw new Error('Open-Meteo: unexpected response');

  const hourlyTimes = (j.hourly && j.hourly.time) || [];
  const hourlyPop = (j.hourly && j.hourly.precipitation_probability) || [];
  const hourly = HOURLY_SLOTS.map((h) => {
    const needle = `T${String(h).padStart(2, '0')}:00`;
    const i = hourlyTimes.findIndex((t) => t.endsWith(needle));
    const p = i >= 0 ? round(hourlyPop[i]) : null;
    return { hour: h, pop: p === null ? 0 : Math.max(0, Math.min(100, p)) };
  });

  return {
    temp: round(j.current.temperature_2m),
    feels: round(j.current.apparent_temperature),
    code: Number(j.current.weather_code),
    isDay: j.current.is_day === 0 ? 0 : 1,
    wind: round(j.current.wind_speed_10m),
    hi: round(j.daily.temperature_2m_max && j.daily.temperature_2m_max[0]),
    lo: round(j.daily.temperature_2m_min && j.daily.temperature_2m_min[0]),
    popMax: round(j.daily.precipitation_probability_max && j.daily.precipitation_probability_max[0]),
    sunrise: hhmm(j.daily.sunrise && j.daily.sunrise[0]),
    sunset: hhmm(j.daily.sunset && j.daily.sunset[0]),
    hourly,
  };
}

// Fixed sample data for ?demo=1 and for tests (no network needed).
export function demoWeather(overrides = {}) {
  return {
    temp: 29, feels: 33, code: 61, isDay: 1, wind: 12, hi: 32, lo: 25, popMax: 70,
    sunrise: '05:47', sunset: '18:08',
    hourly: [
      { hour: 6, pop: 10 }, { hour: 9, pop: 20 }, { hour: 12, pop: 40 },
      { hour: 15, pop: 70 }, { hour: 18, pop: 60 }, { hour: 21, pop: 30 },
    ],
    ...overrides,
  };
}
