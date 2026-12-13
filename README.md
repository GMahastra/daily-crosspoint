# Daily Crosspoint

A sleep screen, a daily article and book delivery for CrossPoint e-readers (Xteink X3 / X4), running on your own
Cloudflare Worker.

- **Guide site:** https://gmahastra.github.io/daily-crosspoint/
- **Want an AI to walk you through it?** Paste [SETUP_WITH_AI.md](SETUP_WITH_AI.md) into your AI assistant.

## Which readers

Optimized for the Xteink X3 (528 x 792) and X4 (480 x 800). Built and used on an X3.

For another CrossPoint reader, give its screen size in pixels, portrait, as `DEVICE = "600x800"` in `wrangler.toml`,
and in the reader's sleep screen settings under **Other screen size**. Layouts are scaled to fit. Wallpapers are made
for the X3 and X4 only, so other sizes show the daily page instead. Other sizes have been checked as pictures on a
computer, not on real hardware.

## What you get

- Sleep screens: cheat sheet, agenda, tasks, wallpaper, daily page, picked by a schedule.
- Today read: one Wikipedia or Wikivoyage article a day per topic list, about 5 to 10 minutes, with e-ink pictures. You choose the topics in `/admin`.
- Send to reader: upload an EPUB in `/admin`, fetch it on the reader.
- My day: read your agenda, cheat sheet and daily page on the reader without putting it to sleep.
- I'm busy: a desk sign. Pick a message and a time, and your sleep screen shows it to colleagues.
- Web admin (`/admin`): wallpapers, schedule, notes, books, busy messages, and when the reader last fetched.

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

Everything personal to you is in this table. The values that ship with the project are examples, so change them or
clear them.

**Anyone who can see your repository can read `wrangler.toml`, `src/privacy.html` and `wallpapers/`.** If it is public,
keep your name, phone number, address, notes and photos out of them, or make your copy private.

| What | Where | Notes |
|---|---|---|
| Storage id | `id` under `[[kv_namespaces]]` in `wrangler.toml` | From step 3 |
| City, position, time zone | `DEFAULT_CITY`, `DEFAULT_LAT`, `DEFAULT_LON`, `DEFAULT_TZ` | Ships as Jakarta. The city entered on the reader replaces the first three |
| Reader model | `DEVICE` | `x3`, `x4`, or a size such as `600x800` |
| Which screen when | `SCHEDULE` | For example `weekend@0-24:wallpaper,5-11:cheat`. Also editable in `/admin` |
| Reading topics | `READ_LISTS` | One list per line: `Title \| wikipedia or wikivoyage \| term; term`. Also editable in `/admin` |
| Your own text lines | `NOTES` | Shown on the daily and cheat sheet screens. Also editable in `/admin` |
| Lost-and-found footer | `OWNER_EN`, `OWNER_ID` | **Ships with a made-up name and phone number.** See below |
| Privacy page | `src/privacy.html` | Your name and e-mail. Only needed for Google Tasks. The page is public at `/privacy` |
| Wallpapers | upload in `/admin`, or `wallpapers/` | Uploads in `/admin` are not saved in the repository |
| Access key and admin password | secrets `TOKEN`, `ADMIN_PASSWORD` | Step 6. Never in a file |
| Calendar links | secret `CAL_ICS_URLS` | Optional. Never in a file |
| Google Tasks | secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | Optional. Never in a file |
| Busy sign messages | `/admin` | Optional |
| Your address and key on the reader | `config.json` in each plugin folder | Or press Save on the settings card. Never commit this file |
| Folders on the SD card | `dest_dir` in each plugin's `device.json` | `/Books`, `/TodayRead`, `/MyDay` |

**The footer.** `OWNER_EN` is bold and `OWNER_ID` smaller below it (any language). Each takes up to 2 lines, separated
by `|`. Keep lines short. Set both to `""` to hide it. It can be seen by anyone looking at your reader, and it is not
editable in `/admin`.

If your repository is public, keep your real details in secrets instead:

1. Delete the `OWNER_EN` and `OWNER_ID` lines from `wrangler.toml`. A secret cannot share a name with one of them.
2. Deploy (step 5).
3. Run `npx wrangler secret put OWNER_EN`, and the same for `OWNER_ID` if you want the second text.

**New topics every month (optional).** Set `READ_CYCLE = "month"` and give each list 31 terms, one for every day of
a calendar month. Each month, write `topics/YYYY-MM.json` (`{ "List title": [31 terms] }`, same titles as
`READ_LISTS`) and run `node scripts/set-topics.mjs topics/YYYY-MM.json --search`, then deploy. It refuses any term
used in the last year (recorded in `topics/history.json`) or that finds no article. You can ask an AI assistant to
do this on a schedule. Topics saved in `/admin` override `wrangler.toml`, so leave that box unchanged.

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

Open this with your own address and token. You should see a sample screen with demo data. Read the footer at the
bottom: it should show your own text or nothing, not the example name.

```
https://YOUR-ADDRESS.workers.dev/?fmt=png&screen=cheat&demo=1&key=YOUR-TOKEN
```

Then open `https://YOUR-ADDRESS.workers.dev/admin` and log in.

### 8. Add your calendar (optional)

1. Copy a calendar link in iCal (ICS) format:
   - Google Calendar: Settings, your calendar, "Integrate calendar", "Secret address in iCal format".
   - Outlook: Settings, Calendar, Shared calendars, publish a calendar, copy the ICS link.
2. Run `npx wrangler secret put CAL_ICS_URLS` and paste the link. For several links, paste them on one line with a
   space between them. Google's link does not include calendars you subscribed to inside Google, so give an Outlook
   calendar its own link.
3. Check it: `/admin`, **Calendar**, **Check calendar sync** shows whether each link answers and which events it holds.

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
6. Open File Transfer on the reader, open the address it shows in a browser, then **Plugins**, card "Sleep screen +
   Today read". Enter your Worker address, your token and city, pick a screen (Auto follows your schedule) and press
   **Save**. Save also writes `config.json` for the plugins of steps 11 and 12 that are already on the card, so if you
   copy their folders first (or press Save again afterwards) you can skip making those files by hand.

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

### 12. My day and I'm busy (optional)

1. Copy `plugin/my-day` and `plugin/im-busy` to `/.crosspoint/plugins/`.
2. Put a `config.json` in **each** folder (the same two values as in step 11).
3. Restart the reader.

**My day** (Home, Plugins, My day) lists your agenda, cheat sheet, daily page and sleep screen status. Press
**Details** to read. **Fetch** saves a book in `/MyDay` (for today's agenda, cheat sheet and daily page it starts with a
picture page); open it from Browse Files. It uses `DEFAULT_CITY`, `DEFAULT_LAT`, `DEFAULT_LON` and `DEFAULT_TZ` from
`wrangler.toml`.

**I'm busy** (Home, Plugins, I'm busy): pick a message, then a time, press **Fetch** (the reader's name for the button;
it applies your choice), then press the power button. The reader turns Wi-Fi on by itself (it needs a saved network
and at least 20% battery). **Desk mode: On** shows only your sign or
"Available", so nothing private is on your desk; **Off** turns the sign off too and brings your schedule back. Edit the
messages in `/admin`.

The sign cannot change while the reader is asleep, so it stays until the reader wakes and sleeps again. It keeps your
lost-and-found footer (`OWNER_EN`, `OWNER_ID`), which colleagues will see.

## Troubleshooting

| Problem | Fix |
|---|---|
| "Failed to fetch feed" on the reader | Check `config.json`: exact file name, `https://`, no trailing slash, correct token. Restart and press Retry |
| "Unauthorized" or "Wrong key: check config.json" | The `key` does not match the `TOKEN` secret |
| "Too many requests" | More than 60 requests, or 5 admin logins, in a minute. Wait a minute |
| After auto-sleep the old page stays, with a moon icon | Settings, Display, **Quick Resume on Timeout**: Off |
| "Loading" for about 10 seconds before sleep | No Wi-Fi: the reader tries to connect first. Turn Plugins off when you will be offline |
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
