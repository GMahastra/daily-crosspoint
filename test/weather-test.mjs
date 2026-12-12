// Parser tests for src/weather.js using a mock Open-Meteo response (documented JSON shape).
// This does NOT call the live API. Run the live check yourself after deploying (see README).

import assert from 'node:assert/strict';
import { fetchWeather } from '../src/weather.js';

function hourlyDay(pop) {
  const time = [], precipitation_probability = [];
  for (let h = 0; h < 24; h++) {
    time.push(`2026-12-12T${String(h).padStart(2, '0')}:00`);
    precipitation_probability.push(pop(h));
  }
  return { time, precipitation_probability };
}

const sample = {
  latitude: -6.18, longitude: 106.63, timezone: 'Asia/Jakarta',
  current: { time: '2026-12-12T06:45', temperature_2m: 28.6, apparent_temperature: 32.5, weather_code: 61, wind_speed_10m: 11.6, is_day: 1 },
  daily: {
    time: ['2026-12-12'],
    temperature_2m_max: [32.4], temperature_2m_min: [-0.2], precipitation_probability_max: [70],
    sunrise: ['2026-12-12T05:47'], sunset: ['2026-12-12T18:08'],
  },
  hourly: hourlyDay((h) => (h === 12 ? null : h * 3)),
};

const ok = (json) => async () => ({ ok: true, status: 200, json: async () => json });

// 1) happy path: rounding, "-0" avoided, hourly slots, time formatting
const w = await fetchWeather({ lat: -6.18, lon: 106.63, tz: 'Asia/Jakarta', fetchImpl: ok(sample) });
assert.equal(w.temp, 29);
assert.equal(w.feels, 33);
assert.equal(w.code, 61);
assert.equal(w.isDay, 1);
assert.equal(w.wind, 12);
assert.equal(w.hi, 32);
assert.equal(Object.is(w.lo, -0), false, 'must not produce -0');
assert.equal(w.lo, 0);
assert.equal(w.popMax, 70);
assert.equal(w.sunrise, '05:47');
assert.equal(w.sunset, '18:08');
assert.deepEqual(w.hourly.map((h) => h.hour), [6, 9, 12, 15, 18, 21]);
assert.deepEqual(w.hourly.map((h) => h.pop), [18, 27, 0, 45, 54, 63], 'null probability becomes 0');

// 2) the request asks for what we parse
let requested;
await fetchWeather({ lat: -6.18, lon: 106.63, tz: 'Asia/Jakarta', fetchImpl: async (u, init) => { requested = u; return ok(sample)(); } });
const u = new URL(requested);
assert.equal(u.hostname, 'api.open-meteo.com');
assert.equal(u.searchParams.get('timezone'), 'Asia/Jakarta');
assert.equal(u.searchParams.get('forecast_days'), '1');
assert.match(u.searchParams.get('current'), /is_day/);
assert.match(u.searchParams.get('hourly'), /precipitation_probability/);

// 3) night flag
const night = await fetchWeather({ lat: 0, lon: 0, tz: 'UTC', fetchImpl: ok({ ...sample, current: { ...sample.current, is_day: 0 } }) });
assert.equal(night.isDay, 0);

// 4) failures must throw, so the Worker falls back to the "weather unavailable" page
await assert.rejects(fetchWeather({ lat: 0, lon: 0, tz: 'UTC', fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
await assert.rejects(fetchWeather({ lat: 0, lon: 0, tz: 'UTC', fetchImpl: ok({ error: true, reason: 'bad' }) }), /unexpected/);

console.log('weather parser: all assertions passed');
