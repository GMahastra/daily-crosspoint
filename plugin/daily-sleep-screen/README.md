Sleep screen + Today read

Two things from your own Cloudflare Worker:

1. SLEEP SCREEN. Every time the reader goes to sleep it
   downloads a fresh picture: cheat sheet (date, weather,
   calendar, tasks), agenda, tasks, your own wallpaper
   or the daily page.
2. TODAY READ. Open Home > Plugins > Today read to
   browse articles from Wikipedia and Wikivoyage chosen
   from your own topic lists. Pick one to read its intro,
   then Fetch it. It is saved as a book in the TodayRead
   folder and opens like any other EPUB.

SETUP (once)
1. Settings > Connectivity > Plugins: Enabled.
2. Settings > Sleep Screen: Custom.
   Sleep Screen Cover Mode: Fit.
   Sleep Screen Cover Filter: None.
3. Join a WiFi network at least once so the reader
   remembers it. Sleep needs a saved network.
4. Restart the reader once. New plugins are only
   noticed at start.
5. Open File Transfer on the reader, then in a browser
   open the address it shows > Plugins. Find the card
   "Sleep screen + Today read". Enter your Worker
   address, access key and city, pick a screen (Auto
   follows the schedule set in the Worker), press Save.
   Today read uses the same address and key. The same
   Save also sets up I'm busy, My day and Send to
   reader, if their folders are on the card.

SLEEP SCREEN
- Needs WiFi and at least 20% battery at sleep time.
  Otherwise the previous picture stays.
- If the download fails, your old sleep screen is kept.
- Content is as of the moment you slept.
  The footer shows when it was updated.

TODAY READ
- The reader must be online (Home > Wi-Fi first).
- Each list suggests ONE article a day, worth about 5 to
  10 minutes of reading, and it is a different one
  tomorrow. "Today's picks" shows one from every list.
- Nothing is downloaded until you pick it and press Fetch.
- Fetched articles stay on the SD card in /TodayRead.
  Delete them from the Library when you are done.

IF A PLUGIN MENU FAILS
- "Failed to fetch feed": no config.json in that plugin's
  folder, or the Worker address in it is wrong, or there
  is no WiFi.
- "Wrong key: check config.json": "key" does not match
  the TOKEN on your Worker.

UPDATING from an older version: open the settings card
and press Save once so the new settings are stored.
