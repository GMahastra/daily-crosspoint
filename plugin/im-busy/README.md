# I'm busy

A desk sign for your sleep screen.

## Install

If you use the "Sleep screen + Today read" plugin, copy this folder, then press Save on its card
(Plugins page): it writes `config.json` here for you, and step 2 is not needed.

1. Copy this folder to the SD card: `/.crosspoint/plugins/im-busy/`
2. In it, copy `config.example.json` to `config.json` and fill in `server` (your Worker address) and `key` (your token),
   or copy the `config.json` of another plugin of this project.
3. Restart the reader.

## Use

Home > Plugins > I'm busy. Pick a message, then a time, press **Fetch** (the reader's name for the button; it applies
your choice), then press the power button. The reader turns Wi-Fi on by itself for this; it needs a saved network and at
least 20% battery.

- **I'm free** turns the sign off.
- **Desk mode > On** shows only your sign or "Available". **Off** turns the sign off too and brings your schedule back.

Edit the messages on your Worker's `/admin` page. The sign cannot change while the reader is asleep, so it stays until
the reader wakes and sleeps again.
