# Send to reader

Books you upload on your Worker's `/admin` page (section "Send to reader") appear here.
Press Fetch and the book is saved to your Books folder, like any other book.

## Install

1. Copy this folder to the SD card: `/.crosspoint/plugins/send-to-reader/`
2. In that folder, copy `config.example.json` to `config.json` and fill in:
   - `server`: the same Worker address you use for the sleep screen
   - `key`: the same access key (TOKEN)
3. Books are saved to `/Books` (set by `dest_dir` in `device.json`). Change it there if your folder is renamed.
4. Restart the reader, then open Home > Plugins > Send to reader.

## Notes

- Only .epub files, up to 20 MB each.
- A book waits on the server for 7 days, then is deleted. Once the reader has fetched it, it is
  no longer listed.
