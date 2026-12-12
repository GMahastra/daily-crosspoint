// SVG -> grayscale level indices, shared by the Cloudflare Worker and the Node test script.
// The caller supplies the Resvg class (already initialised) and the font buffers, so this file
// has no environment-specific imports.

import { rgbaToIndices } from './bmp.js';

export function rasterize({ Resvg, svg, fonts, width, height }) {
  const resvg = new Resvg(svg, {
    background: '#ffffff',
    fitTo: { mode: 'original' },
    font: {
      fontBuffers: fonts,
      defaultFontFamily: 'Inter',
      sansSerifFamily: 'Inter',
      loadSystemFonts: false,
    },
  });
  const image = resvg.render();
  try {
    if (image.width !== width || image.height !== height) {
      throw new Error(`Rendered ${image.width}x${image.height}, expected ${width}x${height}`);
    }
    const indices = rgbaToIndices(image.pixels, width, height);
    const png = () => image.asPng();
    return { indices, png };
  } finally {
    // PNG bytes are produced lazily by png(); callers who need it must call it before we free,
    // so we only free the Resvg tree here and leave the image for GC in wasm-bindgen.
    resvg.free();
  }
}
