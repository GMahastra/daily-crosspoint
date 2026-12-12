// Panel sizes. Shared by the Worker and by scripts/prepare-wallpapers.mjs, so both always agree.

export const DEVICES = { x3: [528, 792], x4: [480, 800] };

/**
 * The screen to draw for: "x3", "x4", or any other reader as "WIDTHxHEIGHT" in pixels (portrait), e.g. "600x800".
 * @returns {{name:string,width:number,height:number}|null} null when the value is not understood
 */
export function panel(name) {
  const text = String(name || '').toLowerCase();
  if (Object.hasOwn(DEVICES, text)) return { name: text, width: DEVICES[text][0], height: DEVICES[text][1] };
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(text);
  if (!m) return null;
  const width = Number(m[1]), height = Number(m[2]);
  return width >= 200 && width <= 1600 && height >= 300 && height <= 2000 ? { name: text, width, height } : null;
}

/** Size of the wallpaper picture for a device: the whole panel (the owner box is drawn over it). */
export function photoSize(device) {
  const [w, h] = DEVICES[device] || DEVICES.x3;
  return [w, h];
}
