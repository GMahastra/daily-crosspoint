// Panel sizes. Shared by the Worker and by scripts/prepare-wallpapers.mjs, so both always agree.

export const DEVICES = { x3: [528, 792], x4: [480, 800] };

/** Size of the wallpaper picture for a device: the whole panel (the owner box is drawn over it). */
export function photoSize(device) {
  const [w, h] = DEVICES[device] || DEVICES.x3;
  return [w, h];
}
