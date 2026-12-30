// The default fresh-install screen has a white wordmark, a cyan operator
// and a cyan Learn to play control. A valid PNG can still be the native
// launch storyboard or an early WebKit paint before the portrait arrives.
// Only for the pinned simulator models and the default visual theme.
import { readFileSync } from 'node:fs';
import { PNG } from 'playwright-core/lib/utilsBundle';

const { width, height, data } = PNG.sync.read(readFileSync(process.argv[2]));
if (width < 320 || width >= height) throw Error('Expected a portrait phone capture');
function ink(top, bottom, test) {
    let pixels = 0;
    for (let y = Math.floor(height * top); y < height * bottom; y++) {
        for (let x = Math.floor(width / 4); x < width * .75; x++) {
            const i = 4 * (width * y + x);
            if (test(data[i], data[i+1], data[i+2])) pixels++;
        }
    }
    return pixels / (width * height);
}
const cyan = (r, g, b) => g >= 130 && b >= 140 && g > r + 55;
const title = ink(.23, .35, (r, g, b) => r >= 180 && g >= 190 && b >= 190);
const portrait = ink(.36, .58, cyan);
const button = ink(.68, .86, cyan);
console.log('Launch paint coverage', { title, portrait, button });
if (title < .001 || portrait < .002 || button < .004) process.exitCode = 2;
