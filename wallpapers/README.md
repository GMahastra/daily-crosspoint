# Wallpapers

Put your own pictures here (.jpg, .jpeg or .png), then push to GitHub. Cloudflare converts them to
the 4 gray levels of the e-ink panel during the build, so the Worker stays fast.

- Any size works. Phone photos are fine (rotation is read from the photo). Pictures over 40 MB are skipped.
- The picture is cropped to fill the whole page (X3: 528 x 792 px, X4: 480 x 800 px). The owner message sits in a small white box with a black border over the bottom of the picture.
  If the subject is not in the middle, set a focus point in settings.json (see below).
- Files rotate in file name order, one per day. Name them 01-beach.jpg, 02-city.jpg to control the order.
- Show one picture only: set WALLPAPER = "01-beach" in wrangler.toml, or add &wallpaper=01-beach to the URL.
- Keep it to about 40 pictures. The Worker bundle is limited to 10 MB.
- Photos with strong contrast, large shapes and little fine detail look best on e-ink.
- This folder is public if your repo is public. Use a private repo for personal photos.

## Optional settings.json

```json
{
  "dither": "fs",
  "gamma": 1.0,
  "contrast": 1.0,
  "autoLevels": true,
  "files": {
    "01-beach.jpg": { "focus": [0.5, 0.3] },
    "02-city.jpg": { "dither": "atkinson", "gamma": 1.2 }
  }
}
```

- dither: fs (Floyd-Steinberg, smooth gradients), atkinson (punchier, good for line art), none
- gamma above 1 brightens the mid tones, contrast above 1 steepens them
- focus: where the crop is centered, [0, 0] top-left, [0.5, 0.5] middle, [1, 1] bottom-right
