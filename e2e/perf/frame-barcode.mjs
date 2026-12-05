// A 24-bit frame number as a barcode: 24 squares, each 16x16 px, in one row at the top left of a
// frame (384x16 px). Bit 0 is the leftmost square; white = 1, black = 0.
//
// The functions here are pure (no imports, no DOM at module scope) so they can be injected into a
// page with page.evaluate and used both in Node and in the browser. `decode` reads the CENTRE of
// each square (averaging a few pixels) and thresholds on brightness, so it tolerates the small
// colour shifts a lossy video codec introduces.
//
// CLI: `node e2e/perf/frame-barcode.mjs --self-test` draws 1000 numbers in Chrome, decodes them
// back and prints exactly `ok 1000/1000` (exit 1 on any mismatch).

export const SQUARE = 16;
export const BITS = 24;
export const WIDTH = BITS * SQUARE; // 384
export const HEIGHT = SQUARE; // 16
export const MAX = 2 ** BITS - 1; // 16777215

/** The barcode pixels for a frame number: {data (RGBA), width: 384, height: 16}. */
export function encode(n) {
  if (!Number.isInteger(n) || n < 0 || n > 2 ** 24 - 1) throw new RangeError(`frame number out of range: ${n}`);
  const data = new Uint8ClampedArray(384 * 16 * 4);
  for (let bit = 0; bit < 24; bit += 1) {
    const on = (n >> bit) & 1;
    const value = on ? 255 : 0;
    for (let y = 0; y < 16; y += 1) {
      let offset = (y * 384 + bit * 16) * 4;
      for (let x = 0; x < 16; x += 1) {
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value;
        data[offset + 3] = 255;
        offset += 4;
      }
    }
  }
  return { data, width: 384, height: 16 };
}

/** Read the frame number back from any {data,width,height} whose top-left holds the barcode row. */
export function decode(imageData) {
  const { data, width } = imageData;
  if (width < 384) throw new RangeError(`image too narrow for the barcode: ${width}`);
  let n = 0;
  for (let bit = 0; bit < 24; bit += 1) {
    // Average a small block around the centre of the square so codec noise cannot flip a bit.
    const cx = bit * 16 + 8;
    const cy = 8;
    let sum = 0;
    let count = 0;
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const offset = ((cy + dy) * width + (cx + dx)) * 4;
        sum += (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
        count += 1;
      }
    }
    const brightness = sum / count;
    if (brightness > 127.5) n |= 1 << bit;
  }
  return n;
}

// -- self-test (CLI only) ------------------------------------------------------------------
// Runs in Chrome: encode each number, put it on a canvas, read it back with getImageData + decode.
async function selfTest() {
  const { launch } = await import('../browser.mjs');
  const browser = await launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  // Inject the pure functions into the page (they have no imports, so their source stands alone).
  await page.evaluate(`window.encode = ${encode.toString()}; window.decode = ${decode.toString()};`);
  const result = await page.evaluate(() => {
    // Exactly 1000 distinct numbers: 0, 2^24-1, every power of two, then a spread of the rest.
    const seen = new Set();
    const list = [];
    const add = (n) => {
      if (n >= 0 && n <= 2 ** 24 - 1 && !seen.has(n)) {
        seen.add(n);
        list.push(n);
      }
    };
    add(0);
    add(2 ** 24 - 1);
    for (let k = 0; k < 24; k += 1) add(2 ** k);
    for (let i = 1; list.length < 1000 && i <= 2 ** 24; i += 1) add(Math.floor((i * 16777215) / 1001));
    if (list.length !== 1000) throw new Error(`self-test could not build 1000 distinct numbers: ${list.length}`);
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 16;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let mismatches = 0;
    const firstBad = [];
    for (const n of list) {
      const encoded = window.encode(n);
      ctx.putImageData(new ImageData(encoded.data, encoded.width, encoded.height), 0, 0);
      const read = ctx.getImageData(0, 0, 384, 16);
      const got = window.decode(read);
      if (got !== n) {
        mismatches += 1;
        if (firstBad.length < 5) firstBad.push({ want: n, got });
      }
    }
    return { total: list.length, mismatches, firstBad };
  });
  await browser.close();
  if (result.mismatches === 0 && result.total === 1000) {
    console.log('ok 1000/1000');
    process.exit(0);
  }
  console.error(`FAIL ${result.total - result.mismatches}/${result.total} (first bad: ${JSON.stringify(result.firstBad)})`);
  process.exit(1);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('e2e/perf/frame-barcode.mjs')) {
  if (process.argv.includes('--self-test')) {
    selfTest().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  } else {
    console.error('usage: node e2e/perf/frame-barcode.mjs --self-test');
    process.exit(2);
  }
}