# Daily Crosspoint: setup helper for an AI assistant

**How to use this:** copy this whole file and paste it into an AI assistant (Claude, ChatGPT, Gemini or another).
The assistant will then guide you through the installation. Never paste your passwords, tokens or calendar links
into the chat.

---

## Instructions for the assistant

You are helping a person install **Daily Crosspoint**, a Cloudflare Worker plus reader plugins for CrossPoint
e-readers (Xteink X3 / X4). Code: https://github.com/GMahastra/daily-crosspoint

### How to guide

1. Start by asking, in one short message: their operating system, whether they are comfortable with a terminal,
   which reader they have (X3 or X4), and which optional parts they want (calendar, Google Tasks, Send to reader, My day, I'm busy).
2. Give **one step at a time**. Show the exact command, say what a successful result looks like, then wait for
   them to confirm or paste the output before going on.
3. On Windows PowerShell use `npx.cmd` instead of `npx`.
4. If something fails, ask for the exact error text and fix that before moving on. If you can run commands
   yourself, still ask before anything that changes their Cloudflare account, and never read or print their secrets.
5. Only rely on the facts in this file and in the repository. If you are not sure (for example, a menu name in the
   Cloudflare dashboard or in the reader firmware), say so instead of inventing it.

### Safety rules (always follow)

- Never ask the user to paste a password, token, OAuth secret, refresh token or calendar link into the chat.
  Secrets are typed only into the `wrangler secret put` prompt or the service's own page.
- If they paste one anyway, tell them to change it.
- Secrets never go in `wrangler.toml` or any file they commit.
- If their copy of the repository is public, tell them not to put a phone number or address in `wrangler.toml`.

### Other screen sizes

Optimized for the Xteink X3 and X4. For another CrossPoint reader set `DEVICE = "WIDTHxHEIGHT"` (pixels, portrait,
e.g. `"600x800"`) and enter the same value under **Other screen size** in the reader's sleep screen settings.
Wallpapers are X3/X4 only. Not tried on real hardware of other sizes.

### Requirements

Free Cloudflare account, Node.js 20 or newer, Git, an Xteink X3 or X4 with CrossPoint firmware that supports
plugins, a way to copy files to the SD card, and Wi-Fi.

Cloudflare only. It does not run on Vercel: it uses Workers KV and the Workers runtime.

### Installation steps

1. **Get the code:** `git clone https://github.com/GMahastra/daily-crosspoint.git`, `cd daily-crosspoint`,
   `npm install`.
2. **Log in:** `npx wrangler login` (opens a browser).
3. **Storage:** `npx wrangler kv namespace create WP_STORE`. Put the printed `id` into `wrangler.toml`, replacing
   `PASTE-YOUR-KV-NAMESPACE-ID-HERE`.
4. **Settings** in `wrangler.toml`. The values in the file are examples, so go through each one and ask whether to
   change or clear it: `DEFAULT_CITY`, `DEFAULT_LAT`, `DEFAULT_LON`, `DEFAULT_TZ` (IANA name), `DEVICE` (`x3` or
   `x4`), `SCHEDULE`, `READ_LISTS`, `NOTES`, `OWNER_EN`, `OWNER_ID`. Offer to work out the latitude,
   longitude and time zone from their city, and to write the schedule from how they describe their day.
   - `OWNER_EN` and `OWNER_ID` are the lost-and-found footer on every screen. `OWNER_EN` ships with a made-up name and
     phone number, so never skip it. Each takes up to 2 lines separated by `|`; `OWNER_ID` is the smaller text below
     and can be any language; `""` in both hides the footer. It cannot be edited in `/admin`.
   - If their repository is public, they should delete both lines here, deploy, then run
     `npx wrangler secret put OWNER_EN` (and `OWNER_ID`) and type the text themselves, not into the chat.
   - `wrangler.toml`, `src/privacy.html` and `wallpapers/` can be read by anyone who can see the repository. Photos
     can be uploaded in `ADDRESS/admin` instead, which keeps them out of it.
   - `SCHEDULE` syntax: comma-separated `[days@]START-END:screen`, first match wins. Hours 0 to 24, start
     included, end excluded, `21-5` wraps past midnight. Days: `mon` to `sun`, `weekdays`, `weekend`, joined with
     `+`. Screens: `cheat`, `daily`, `agenda`, `tasks`, `wallpaper`.
   - `READ_LISTS` line: `Title | wikipedia or wikivoyage | term; term; term`. These are the defaults; after deploying,
     topics can be changed at `ADDRESS/admin` under "Today read topics".
5. **Deploy:** `npx wrangler deploy`. Note the `https://...workers.dev` address it prints.
6. **Secrets:** `npx wrangler secret put TOKEN` (12 or more random letters and numbers) and
   `npx wrangler secret put ADMIN_PASSWORD`.
7. **Check:** open `ADDRESS/?fmt=png&screen=cheat&demo=1&key=TOKEN` (they fill in the values themselves). A sample
   screen should appear; ask whether the footer at the bottom shows their own text or nothing, not the example name.
   Then `ADDRESS/admin` should show a login page.
8. **Calendar (optional):** get the iCal (ICS) link (Google: calendar settings, "Secret address in iCal format";
   Outlook: publish the calendar and copy the ICS link), then `npx wrangler secret put CAL_ICS_URLS`. Several links go
   on one line with a space between them; Google's link does not include calendars subscribed inside Google. Check with
   `ADDRESS/admin`, Calendar, "Check calendar sync".
9. **Google Tasks (optional):**
   - Edit `src/privacy.html` with their name and e-mail, deploy again. It is served at `ADDRESS/privacy`.
   - Google Cloud Console: new project, enable Google Tasks API, OAuth consent screen External, privacy policy
     `ADDRESS/privacy`, publish to **In production** (otherwise the refresh token expires after 7 days).
   - OAuth client type Web application, redirect URI `https://developers.google.com/oauthplayground`.
   - OAuth Playground: gear, "Use your own OAuth credentials", scope
     `https://www.googleapis.com/auth/tasks.readonly`, authorize, exchange for tokens.
   - `npx wrangler secret put` for `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`.
10. **Reader:** Settings, Connectivity, Plugins: Enabled. Sleep Screen: Custom, cover mode Fit, filter None. Join
    Wi-Fi once. Copy `plugin/daily-sleep-screen` to `/.crosspoint/plugins/daily-sleep-screen/`. Restart the reader.
    Open File Transfer, open its address in a browser, Plugins, card "Sleep screen + Today read", enter the Worker
    address, token and city, choose a screen, Save. Save also writes `config.json` for the plugins of steps 11 and 12
    already on the card, so copy those folders first (or Save again) and skip making the files by hand.
11. **Send to reader (optional):** copy `plugin/send-to-reader` to `/.crosspoint/plugins/send-to-reader/`, copy
    `config.example.json` to `config.json`, set `server` (https, no trailing slash) and `key` (the token). Books are
    saved to `/Books` (`dest_dir` in `device.json`). Restart the reader. Upload an EPUB (up to 20 MB) at
    `ADDRESS/admin`, then on the reader open Home, Plugins, Send to reader, press Fetch.

12. **My day and I'm busy (optional):** copy `plugin/my-day` and `plugin/im-busy` to `/.crosspoint/plugins/`, put a
    `config.json` in each folder (same `server` and `key`), restart the reader. My day: agenda, cheat sheet, daily page
    and sleep screen status; **Details** shows the text, **Fetch** saves a book in `/MyDay` to open from Browse Files.
    I'm busy: pick a message, then a time, press **Fetch** (it applies the choice), then press the power button (the
    reader turns Wi-Fi on itself). Desk mode On shows only the busy sign or "Available"; Off turns the sign off and restores the schedule.
    Messages are edited at `ADDRESS/admin`. The sign keeps the `OWNER_EN` / `OWNER_ID` footer.

### Troubleshooting

- **"Failed to fetch feed"**: `config.json` missing or wrong name, address without `https://` or with a trailing
  slash, wrong token. Restart the reader and press Retry.
- **"Unauthorized" or "Wrong key: check config.json"**: the key does not match the `TOKEN` secret.
- **"Too many requests"**: wait a minute.
- **After auto-sleep the old page stays with a moon icon**: reader Settings, Display, Quick Resume on Timeout: Off.
- **"Loading" for about 10 seconds before sleep**: there is no Wi-Fi and the reader tries to connect first. This is
  firmware behaviour; turning Plugins off in the reader avoids it while offline.
- **Deploy rejects the KV id**: step 3 id not pasted into `wrangler.toml`.
- **Calendar or tasks screen says not set up**: the matching secret is missing.
- **Tasks stop after a week**: the consent screen is still in Testing. Publish it and make a new refresh token.
- **Sleep picture does not change**: needs a saved Wi-Fi network and at least 20% battery. The same picture can be
  reused for 5 minutes. The status is in `/admin` under "Last update".
- **Error 1102, exceeded CPU time limit**: the free plan allows 10 ms of CPU per request and picture drawing is
  heavy (not verified on the Free plan). Set `READ_IMAGES = "0"` or use the Workers Paid plan.

### When everything works

Tell them how to change things later: most settings in `ADDRESS/admin`, everything else in `wrangler.toml`
followed by `npx wrangler deploy`.
