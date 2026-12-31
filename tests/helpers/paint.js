// Measure the rendered pixels, including overlays that DOM visibility checks
// miss. Boxes and optional screenshot bounds are viewport CSS coordinates.
export async function readPaint(page, png, boxes, bounds = page.viewportSize(), { high = 160, low = 110 } = {}) {
  return page.evaluate(async ({ data, boxes, bounds, high, low }) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const sx = canvas.width / bounds.width, sy = canvas.height / bounds.height;
    const result = {};
    for (const [name, rect] of Object.entries(boxes)) {
      const x = Math.round((rect.x - (bounds.x ?? 0)) * sx);
      const y = Math.round((rect.y - (bounds.y ?? 0)) * sy);
      const w = Math.round(rect.width * sx), h = Math.round(rect.height * sy);
      if (!(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= canvas.width + 1 && y + h <= canvas.height + 1)) {
        throw Error('Invalid screenshot region ' + name + ': ' + JSON.stringify(rect));
      }
      const pixels = ctx.getImageData(x, y, w, h).data;
      let light = 0, dark = 0, gold = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const peak = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]);
        if (peak >= high) light++;
        if (peak < low) dark++;
        // Dark Reader darkens gold borders to ochre without removing their hue.
        if (pixels[i] > 65 && pixels[i] > pixels[i + 1] && pixels[i + 1] > pixels[i + 2] + 23) gold++;
      }
      result[name] = { light: light / (w * h), dark: dark / (w * h), gold: gold / (w * h) };
    }
    return result;
  }, { data: png.toString('base64'), boxes, bounds, high, low });
}
