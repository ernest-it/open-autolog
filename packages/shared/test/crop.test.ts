import { describe, expect, it } from 'vitest';
import { CropMath, cropFields, cropOf, placePhoto, type Crop } from '../src/crop';

const screens: [number, number][] = [[1080, 1900], [1080, 2100], [1440, 2700], [1344, 2600], [720, 1280], [900, 520]];
const photos: [number, number][] = [[1600, 1200], [1200, 1600], [1600, 900], [900, 1600], [1600, 1067], [1067, 1600], [1600, 1600], [1600, 400]];
const shapes = [1, 0.95, 1.2, 0.8, 16 / 9, 2.13, 0.4, 2.5];

function check(crop: Crop) {
  const text = JSON.stringify(crop);
  expect(crop.left >= 0 && crop.top >= 0 && crop.width > 0 && crop.height > 0, text).toBe(true);
  expect(crop.left + crop.width <= 1.0001 && crop.top + crop.height <= 1.0001, text).toBe(true);
}

describe('crop', () => {
  it('opens and moves every photo shape without leaving the photo', () => {
    for (const [w, h] of screens) for (const [pw, ph] of photos) for (const shape of shapes) for (const margin of [0, 36, 63, 84]) {
      const math = new CropMath(pw, ph);
      math.layout(w, h, margin, shape, null);
      check(math.crop());
      for (const [dx, dy] of [[5000, 0], [-5000, 0], [0, 5000], [0, -5000], [3.3, -7.7]] as const) {
        math.pan(dx, dy);
        check(math.crop());
      }
      for (const factor of [1.37, 3, 100, 0.5, 0.001, 0, NaN, Infinity]) {
        math.zoom(factor, w / 3, h / 4);
        check(math.crop());
        math.pan(-9999, 9999);
        check(math.crop());
      }
      // Reopening a saved crop shows the same area again.
      math.reset();
      math.zoom(2, w / 2, h / 2);
      math.pan(40, -25);
      const saved = math.crop();
      const again = new CropMath(pw, ph);
      again.layout(w, h, margin, shape, saved);
      const reopened = again.crop();
      expect(reopened.left).toBeCloseTo(saved.left, 2);
      expect(reopened.top).toBeCloseTo(saved.top, 2);
      expect(reopened.width).toBeCloseTo(saved.width, 2);
      expect(reopened.height).toBeCloseTo(saved.height, 2);
    }
  });

  it('lets a wide photo slide sideways and a tall photo slide up and down', () => {
    const wide = new CropMath(1600, 1200);
    wide.layout(1080, 1900, 63, 1, null);
    const before = wide.crop();
    wide.pan(-200, -200);
    expect(wide.crop().left).toBeGreaterThan(before.left);
    expect(wide.crop().top).toBeCloseTo(before.top, 4);

    const tall = new CropMath(1200, 1600);
    tall.layout(1080, 1900, 63, 1, null);
    const start = tall.crop();
    tall.pan(-200, -200);
    expect(tall.crop().top).toBeGreaterThan(start.top);
    expect(tall.crop().left).toBeCloseTo(start.left, 4);
  });

  it('never leaves a gap inside the frame, however the photo is pushed', () => {
    const math = new CropMath(1600, 900);
    math.layout(800, 600, 24, 16 / 9, null);
    for (const [dx, dy] of [[9999, 9999], [-9999, -9999]] as const) {
      math.pan(dx, dy);
      expect(math.tx).toBeLessThanOrEqual(math.left + 1e-6);
      expect(math.ty).toBeLessThanOrEqual(math.top + 1e-6);
      expect(math.tx + 1600 * math.scale).toBeGreaterThanOrEqual(math.right - 1e-6);
      expect(math.ty + 900 * math.scale).toBeGreaterThanOrEqual(math.bottom - 1e-6);
    }
  });

  it('draws a card photo so the box shows exactly the saved crop', () => {
    // Left half of the height, a 16:9 slice of a 1600x1200 photo starting at x=400, y=300.
    const crop: Crop = { left: 0.25, top: 0.25, width: 0.5, height: 0.375 };
    const p = placePhoto(1600, 1200, 320, 180, crop);
    expect(p.width).toBeCloseTo(640);
    expect(p.height).toBeCloseTo(480);
    expect(p.left).toBeCloseTo(-160);
    expect(p.top).toBeCloseTo(-120);

    // No crop: the photo covers the box, centred.
    const whole = placePhoto(1600, 1200, 320, 180, null);
    expect(whole.width).toBeCloseTo(320);
    expect(whole.height).toBeCloseTo(240);
    expect(whole.left).toBeCloseTo(0);
    expect(whole.top).toBeCloseTo(-30);

    // Unknown photo size: fill the box rather than divide by zero.
    expect(placePhoto(0, 0, 320, 180, null)).toEqual({ width: 320, height: 180, left: 0, top: 0 });
  });

  it('stores a crop as four fields and reads it back; all empty means the whole photo', () => {
    const crop: Crop = { left: 0.1234567891, top: 0.2, width: 0.5, height: 0.25 };
    const fields = cropFields(crop);
    expect(fields.cropLeft).toBe(0.123457);
    expect(cropOf(fields)).toEqual({ left: 0.123457, top: 0.2, width: 0.5, height: 0.25 });
    expect(cropOf(cropFields(null))).toBeNull();
    expect(cropOf({ cropLeft: 0, cropTop: 0, cropWidth: 0, cropHeight: 0.5 })).toBeNull();
  });
});
