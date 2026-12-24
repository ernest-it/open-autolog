import type { Attachment } from './schema';

/**
 * The part of a photo that is shown, as fractions of the photo's width and height.
 * It only changes what is displayed; the photo itself is never altered.
 */
export interface Crop {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Width divided by height of the photo area on a vehicle card. */
export const CARD_PHOTO_ASPECT = 16 / 9;

/** Like clamp, but never throws or returns NaN: rounding can put the lower limit a hair above the upper one. */
function between(value: number, low: number, high: number): number {
  if (Number.isNaN(value)) return low;
  return Math.max(Math.min(value, high), low);
}

/**
 * The sums behind the crop screen: where the frame sits, how big the photo is drawn, and
 * how far it may move. A fixed frame stays put while the photo is dragged and zoomed
 * behind it. Free of any UI code, so the web and phone screens share it and it can be tested.
 */
export class CropMath {
  left = 0;
  top = 0;
  right = 0;
  bottom = 0;
  scale = 1;
  tx = 0;
  ty = 0;
  private minScale = 1;

  constructor(
    private photoW: number,
    private photoH: number,
  ) {}

  private get centerX() {
    return (this.left + this.right) / 2;
  }
  private get centerY() {
    return (this.top + this.bottom) / 2;
  }

  /** Places the frame in a w by h view and shows `initial`, or the middle of the whole photo. */
  layout(w: number, h: number, margin: number, aspect: number, initial: Crop | null) {
    const shape = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
    const frameW = Math.max(Math.min(w - 2 * margin, (h - 2 * margin) * shape), 1);
    const frameH = frameW / shape;
    this.left = (w - frameW) / 2;
    this.top = (h - frameH) / 2;
    this.right = this.left + frameW;
    this.bottom = this.top + frameH;
    this.minScale = Math.max(frameW / this.photoW, frameH / this.photoH);
    if (!initial || !(initial.width > 0) || !(initial.height > 0)) {
      this.reset();
    } else {
      // Show the saved crop, centred, even if the frame's shape changed since.
      this.scale = this.limit(Math.max(frameW / (initial.width * this.photoW), frameH / (initial.height * this.photoH)));
      this.tx = this.centerX - (initial.left + initial.width / 2) * this.photoW * this.scale;
      this.ty = this.centerY - (initial.top + initial.height / 2) * this.photoH * this.scale;
      this.settle();
    }
  }

  /** Zooms back out so the frame holds as much of the photo as it can. */
  reset() {
    this.scale = this.minScale;
    this.tx = this.centerX - (this.photoW * this.scale) / 2;
    this.ty = this.centerY - (this.photoH * this.scale) / 2;
    this.settle();
  }

  pan(dx: number, dy: number) {
    this.tx += dx;
    this.ty += dy;
    this.settle();
  }

  /** Zooms by `factor`, keeping the point under the fingers (or the pointer) where it is. */
  zoom(factor: number, focusX: number, focusY: number) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const next = this.limit(this.scale * factor);
    this.tx = focusX - (focusX - this.tx) * (next / this.scale);
    this.ty = focusY - (focusY - this.ty) * (next / this.scale);
    this.scale = next;
    this.settle();
  }

  /** The area inside the frame right now. */
  crop(): Crop {
    const width = between((this.right - this.left) / (this.scale * this.photoW), 0.001, 1);
    const height = between((this.bottom - this.top) / (this.scale * this.photoH), 0.001, 1);
    return {
      left: between((this.left - this.tx) / (this.scale * this.photoW), 0, 1 - width),
      top: between((this.top - this.ty) / (this.scale * this.photoH), 0, 1 - height),
      width,
      height,
    };
  }

  private limit(value: number) {
    return between(value, this.minScale, this.minScale * 8);
  }

  /** Stops the photo from leaving a gap inside the frame. */
  private settle() {
    this.tx = between(this.tx, this.right - this.photoW * this.scale, this.left);
    this.ty = between(this.ty, this.bottom - this.photoH * this.scale, this.top);
  }
}

/** The crop saved on a photo, or null when the whole photo is shown. */
export function cropOf(a: Pick<Attachment, 'cropLeft' | 'cropTop' | 'cropWidth' | 'cropHeight'>): Crop | null {
  if (a.cropLeft == null || a.cropTop == null || a.cropWidth == null || a.cropHeight == null) return null;
  if (!(a.cropWidth > 0) || !(a.cropHeight > 0)) return null;
  return { left: a.cropLeft, top: a.cropTop, width: a.cropWidth, height: a.cropHeight };
}

/** The four fields to store for a crop; all null clears it. */
export function cropFields(crop: Crop | null) {
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  return crop
    ? { cropLeft: r(crop.left), cropTop: r(crop.top), cropWidth: r(crop.width), cropHeight: r(crop.height) }
    : { cropLeft: null, cropTop: null, cropWidth: null, cropHeight: null };
}

/**
 * Where to draw a photo so a box of boxW by boxH shows its crop: the size to draw the photo at
 * and its offset from the box's top-left corner. With no crop, the photo fills the box, centred.
 */
export function placePhoto(photoW: number, photoH: number, boxW: number, boxH: number, crop: Crop | null): { width: number; height: number; left: number; top: number } {
  if (!(photoW > 0) || !(photoH > 0) || !(boxW > 0) || !(boxH > 0)) return { width: boxW, height: boxH, left: 0, top: 0 };
  const m = new CropMath(photoW, photoH);
  m.layout(boxW, boxH, 0, boxW / boxH, crop);
  return { width: photoW * m.scale, height: photoH * m.scale, left: m.tx, top: m.ty };
}
