// Use the same artwork on the Home Screen and in the native app.
// iOS applies its own mask. Export an opaque, square RGB PNG.
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';

const input = readFileSync(new URL('../icon.svg', import.meta.url), 'utf8');
const icon = new Resvg(input.replace(' rx="76"', ''), {
    fitTo: { mode: 'width', value: 1024 },
    background: '#050011'
}).render();
if (icon.width !== 1024 || icon.height !== 1024) throw new Error('Expected a square iPhone icon');
const png = PNG.sync.write({ width: 1024, height: 1024, data: icon.pixels }, { colorType: 2 });
if (png[25] !== 2) throw new Error('Unexpected icon colour type');
writeFileSync(new URL('./ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', import.meta.url), png);
