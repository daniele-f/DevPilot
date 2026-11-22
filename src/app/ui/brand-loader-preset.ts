/** Selected Icon start preset, with box swing centered on horizontal. */
export const BRAND_LOADER_PRESET = Object.freeze({
  crossingMs: 500, outerEndMs: 700, endingMs: 500,
  arrowTiltDegrees: 0, arrowTiltMs: 3000,
  boxTiltDegrees: 25, boxTiltMs: 7000,
  depth: .65, directionDegrees: 0, boxAngleDegrees: 0,
  arrowX: 0, arrowY: 0, boxX: 0, boxY: 0,
  shrinkArrow: true, showPath: true,
});

export type BrandLoaderSettings = { [K in keyof typeof BRAND_LOADER_PRESET]: (typeof BRAND_LOADER_PRESET)[K] extends boolean ? boolean : number };
