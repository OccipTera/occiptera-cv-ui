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

/**
 * Read the frame number back from any {data,width,height} whose top-left holds the barcode row, or
 * null when the picture is not a real frame: nothing drawn (a sampled pixel's alpha below 250), a
 * square that is neither clearly black (average brightness < 64) nor clearly white (> 192), or — when
 * the picture is taller than the 16 px barcode row — an area below the row that is flat (its sampled
 * brightness spans less than 32), which catches a blank, all-black or all-one-colour picture that
 * would otherwise decode as frame 0. A 384x16 image has no area below the row and is only subject to
 * the first two rules.
 *
 * Pure and self-contained: it is injected into a page with toString(), so it must not reference any
 * name from this module.
 */
export function decode(imageData) {
  const { data, width, height } = imageData;
  if (width < 384) throw new RangeError(`image too narrow for the barcode: ${width}`);
  const brightness = (offset) => (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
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
        if (data[offset + 3] < 250) return null; // nothing drawn there
        sum += brightness(offset);
        count += 1;
      }
    }
    const average = sum / count;
    if (!(average < 64 || average > 192)) return null; // neither clearly black nor clearly white
    if (average > 127.5) n |= 1 << bit;
  }
  // A blank or unloaded picture must never decode as frame 0: a real picture varies below the row.
  if (height > 16) {
    let min = Infinity;
    let max = -Infinity;
    for (let y = 16; y < height; y += 8) {
      for (let x = 0; x < width; x += 8) {
        const b = brightness((y * width + x) * 4);
        if (b < min) min = b;
        if (b > max) max = b;
      }
    }
    if (max - min < 32) return null; // flat: not a picture
  }
  return n;
}

// -- self-test (CLI only) ------------------------------------------------------------------
// Runs in Chrome: encode each number, put it on a canvas, read it back with getImageData + decode.
// Then the blank-picture cases: decode() must return null for a picture that is not a real frame.
async function selfTest() {
  const { launch } = await import('../browser.mjs');
  const browser = await launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  // Inject the pure functions into the page (they have no imports, so their source stands alone).
  await page.evaluate(`window.encode = ${encode.toString()}; window.decode = ${decode.toString()};`);
  const blanks = await page.evaluate(() => {
    const draw = (width, height, fill) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      fill(ctx, width, height);
      return window.decode(ctx.getImageData(0, 0, width, height));
    };
    const grey = (ctx, width, height) => {
      ctx.fillStyle = 'rgb(128,128,128)';
      ctx.fillRect(0, 0, width, height);
    };
    const flat = (value) => (ctx, width, height) => {
      ctx.fillStyle = `rgb(${value},${value},${value})`;
      ctx.fillRect(0, 0, width, height);
    };
    // A real 640x360 picture: the barcode row at the top left, a gradient below it.
    const withBarcode = (n) => (ctx, width, height) => {
      ctx.putImageData(new ImageData(window.encode(n).data, 384, 16), 0, 0);
      const gradient = ctx.createLinearGradient(0, 16, 0, height);
      gradient.addColorStop(0, 'rgb(0,0,0)');
      gradient.addColorStop(1, 'rgb(255,255,255)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 16, width, height - 16);
    };
    return [
      { name: 'transparent canvas', got: draw(384, 16, (ctx) => undefined), want: null },
      { name: 'flat grey barcode', got: draw(384, 16, grey), want: null },
      { name: 'all-black 640x360', got: draw(640, 360, flat(0)), want: null },
      { name: 'all-white 640x360', got: draw(640, 360, flat(255)), want: null },
      { name: 'barcode over a gradient', got: draw(640, 360, withBarcode(0)), want: 0 },
    ];
  });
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
  const badBlanks = blanks.filter((c) => c.got !== c.want);
  if (result.mismatches === 0 && result.total === 1000 && badBlanks.length === 0) {
    console.log('ok 1000/1000');
    process.exit(0);
  }
  if (badBlanks.length) console.error(`FAIL blank pictures: ${JSON.stringify(badBlanks)}`);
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