# Daily Crosspoint

A sleep screen, a daily article and book delivery for CrossPoint e-readers (Xteink X3 / X4), running on your own
Cloudflare Worker.

**Guide with deploy steps: https://gmahastra.github.io/daily-crosspoint/**

- Sleep screens: cheat sheet, agenda, tasks, wallpaper, daily page, picked by a schedule.
- Today read: one Wikipedia or Wikivoyage article a day per topic list, about 5 to 10 minutes, with e-ink pictures.
- Send to reader: upload an EPUB in `/admin`, fetch it on the reader.
- Cloudflare only. It uses Workers KV and the Workers runtime, so it does not run on Vercel as it is.

## Quick start

```
npm install
npm test             # copies fonts, converts wallpapers, runs all tests
npx wrangler kv namespace create WP_STORE   # paste the id into wrangler.toml
npx wrangler deploy
npx wrangler secret put TOKEN
npx wrangler secret put ADMIN_PASSWORD
```

Never put secrets in `wrangler.toml`. Edit `src/privacy.html` (name and e-mail) before using Google Tasks.
Licensed under the MIT License (see `LICENSE`). The Inter font keeps its own license (OFL).
Unofficial project, not affiliated with Xteink or the CrossPoint firmware. Weather: Open-Meteo. Articles: Wikipedia
and Wikivoyage (CC BY-SA). Font: Inter (OFL, see `LICENSE-Inter-OFL.txt`).
