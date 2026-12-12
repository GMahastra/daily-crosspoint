# Daily Crosspoint

A sleep screen, a daily article and book delivery for CrossPoint e-readers (Xteink X3 / X4), running on your own
Cloudflare Worker.

- **Guide site:** https://gmahastra.github.io/daily-crosspoint/
- **Want an AI to walk you through it?** Paste [SETUP_WITH_AI.md](SETUP_WITH_AI.md) into your AI assistant.

## What you get

- Sleep screens: cheat sheet, agenda, tasks, wallpaper, daily page, picked by a schedule.
- Today read: one Wikipedia or Wikivoyage article a day per topic list, about 5 to 10 minutes, with e-ink pictures.
- Send to reader: upload an EPUB in `/admin`, fetch it on the reader.
- Web admin (`/admin`): wallpapers, schedule, notes, books, and when the reader last fetched.

Cloudflare only. It uses Workers KV and the Workers runtime, so it does not run on Vercel as it is.

## Installation, step by step

**You need:** a free [Cloudflare account](https://dash.cloudflare.com/sign-up), [Node.js](https://nodejs.org/) 20 or
newer, [Git](https://git-scm.com/), an Xteink X3 or X4 with CrossPoint firmware that supports plugins, and a way to
copy files to its SD card. It takes about 15 to 30 minutes.

> On Windows PowerShell, type `npx.cmd` instead of `npx`.

### 1. Get the code

```
git clone https://github.com/GMahastra/daily-crosspoint.git
cd daily-crosspoint
npm install
```

### 2. Log in to Cloudflare

```
npx wrangler login
```

A browser window opens. Allow Wrangler, then return to the terminal.

### 3. Create the storage

```
npx wrangler kv namespace create WP_STORE
```

Wrangler prints an `id`. Open `wrangler.toml` and replace `PASTE-YOUR-KV-NAMESPACE-ID-HERE` with it.

### 4. Make it yours

In `wrangler.toml`, change these (each has a comment above it):

| Setting | What it is |
|---|---|
| `DEFAULT_CITY`, `DEFAULT_LAT`, `DEFAULT_LON`, `DEFAULT_TZ` | Your place for weather and time |
| `DEVICE` | `x3` or `x4` |
| `SCHEDULE` | Which screen at which hour, for example `weekend@0-24:wallpaper,5-11:cheat` |
| `READ_LISTS` | Your Today read topics, one list per line: `Title \| wikipedia or wikivoyage \| term; term` |
| `OWNER_EN`, `OWNER_ID` | Lost-and-found text at the bottom of every screen. Leave empty to hide it |

If your copy of the repo is public, do not put a phone number here.

### 5. Deploy

```
npx wrangler deploy
```

Wrangler prints your address, like `https://crosspoint-daily.your-name.workers.dev`. Keep it.

### 6. Set your secrets

Each command asks you to type the value. Nothing is saved in your files.

```
npx wrangler secret put TOKEN
npx wrangler secret put ADMIN_PASSWORD
```

- `TOKEN` is the access key the reader sends. Use at least 12 random letters and numbers.
- `ADMIN_PASSWORD` protects `/admin`.

### 7. Check it

Open this with your own address and token. You should see a sample screen with demo data:

```
https://YOUR-ADDRESS.workers.dev/?fmt=png&screen=cheat&demo=1&key=YOUR-TOKEN
```

Then open `https://YOUR-ADDRESS.workers.dev/admin` and log in.

### 8. Add your calendar (optional)

1. Copy a calendar link in iCal (ICS) format:
   - Google Calendar: Settings, your calendar, "Integrate calendar", "Secret address in iCal format".
   - Outlook: Settings, Calendar, Shared calendars, publish a calendar, copy the ICS link.
2. Run `npx wrangler secret put CAL_ICS_URLS` and paste the link. Separate several links with spaces.

Treat these links like passwords: anyone who has one can read your calendar.

### 9. Add Google Tasks (optional)

1. Edit `src/privacy.html` (your name and e-mail) and run `npx wrangler deploy` again. It is served at `/privacy`.
2. In [Google Cloud Console](https://console.cloud.google.com/): create a project and enable the **Google Tasks API**.
3. Set up the OAuth consent screen (External), with your `/privacy` address as the privacy policy, and publish it to
   **In production**. In "Testing" the token stops working after 7 days.
4. Create an OAuth client of type **Web application** with redirect URI
   `https://developers.google.com/oauthplayground`.
5. Open the [OAuth Playground](https://developers.google.com/oauthplayground), click the gear, tick "Use your own
   OAuth credentials" and enter your client ID and secret.
6. Authorize the scope `https://www.googleapis.com/auth/tasks.readonly`, then exchange the code for tokens.
7. Set the three secrets:

```
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
```

### 10. Prepare the reader

1. On the reader: Settings, Connectivity, Plugins: **Enabled**.
2. Settings, Sleep Screen: **Custom**. Cover mode: **Fit**. Cover filter: **None**.
3. Join a Wi-Fi network once, so the reader remembers it.
4. Copy `plugin/daily-sleep-screen` to the SD card as `/.crosspoint/plugins/daily-sleep-screen/`.
5. Restart the reader (new plugins are only noticed at start).
6. Open File Transfer on the reader, open the address it shows in a browser, then Settings, Sleep screen. Enter your
   Worker address, your token and city, pick a screen (Auto follows your schedule) and press **Save**.

### 11. Send to reader (optional)

1. Copy `plugin/send-to-reader` to `/.crosspoint/plugins/send-to-reader/`.
2. In that folder, copy `config.example.json` to `config.json` and fill in:

```json
{
  "server": "https://YOUR-ADDRESS.workers.dev",
  "key": "YOUR-TOKEN"
}
```

   The address starts with `https://` and has no slash at the end.
3. Books are saved in `/Books`. To use another folder, change `dest_dir` in `device.json`.
4. Restart the reader. Upload a book at `/admin`, then open Home, Plugins, Send to reader and press **Fetch**.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Failed to fetch feed" on the reader | Check `config.json`: exact file name, `https://`, no trailing slash, correct token. Restart and press Retry |
| "Unauthorized" | The `key` does not match the `TOKEN` secret |
| Deploy says the KV id is invalid | You did not paste the id from step 3 into `wrangler.toml` |
| `npx` will not run in PowerShell | Use `npx.cmd` |
| "Exceeded CPU time limit" (error 1102) | See "Free plan" below |

## Free plan

Cloudflare's published free limits are 100,000 requests a day, 100,000 KV reads and 1,000 KV writes a day, 1 GB of
storage and 10 ms of CPU per request. The first four are plenty for one reader. The CPU limit is the one to watch:
drawing pictures is heavy, and this has not been verified on the Free plan. If you see error 1102, set
`READ_IMAGES = "0"` in `wrangler.toml` or move to the Workers Paid plan. Check Cloudflare's pricing page for current
limits.

## Development

```
npm test        # copies fonts, converts wallpapers, runs all tests
npm run dev     # local Worker
```

Put `.jpg` or `.png` files in `wallpapers/` to build them in (see `wallpapers/README.md`), or upload them in `/admin`.

## License and credits

MIT License (see `LICENSE`). The Inter font keeps its own license (OFL, see `INTER-FONT-OFL.txt`). Weather:
Open-Meteo (free for non-commercial use). Article text: Wikipedia and Wikivoyage (CC BY-SA). This is an unofficial
project, not affiliated with Xteink or the CrossPoint firmware. Built and used on an Xteink X3; the X4 size is
supported but has not been tried on a real X4.
