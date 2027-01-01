export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function calibrationIsUsable(calibration) {
  return (
    calibration &&
    Number.isFinite(calibration.minX) &&
    Number.isFinite(calibration.maxX) &&
    Number.isFinite(calibration.minY) &&
    Number.isFinite(calibration.maxY) &&
    calibration.maxX > calibration.minX &&
    calibration.maxY > calibration.minY
  );
}

/**
 * Convert device acceleration into a Canvas position.
 *
 * - DeviceMotion: X increases to the right and Y increases upward.
 * - Canvas: X increases to the right and Y increases downward.
 *
 * Without calibration, the first reading centers the brush. With calibration,
 * the actual range recorded by the phone is spread across the central 90% of
 * the canvas, leaving a margin so the stroke is not clipped at the edges.
 */
export function screenPointForMotion(
  x,
  y,
  origin,
  width,
  height,
  calibration = null,
) {
  if (calibrationIsUsable(calibration)) {
    const rangeX = calibration.maxX - calibration.minX;
    const rangeY = calibration.maxY - calibration.minY;
    const measuredX = clamp((x - calibration.minX) / rangeX, 0, 1);
    const measuredY = clamp((y - calibration.minY) / rangeY, 0, 1);
    const horizontal = calibration.invertX ? 1 - measuredX : measuredX;
    const vertical = calibration.invertY ? measuredY : 1 - measuredY;

    return {
      x: width * 0.05 + horizontal * width * 0.9,
      y: height * 0.05 + vertical * height * 0.9,
    };
  }

  const originX = Number.isFinite(origin?.x) ? origin.x : 0;
  const originY = Number.isFinite(origin?.y) ? origin.y : 0;
  const normalizedX = clamp((x - originX) / 10, -1.25, 1.25);
  const normalizedY = clamp((y - originY) / 10, -1.25, 1.25);

  return {
    x: width / 2 + normalizedX * width * 0.45,
    y: height / 2 - normalizedY * height * 0.45,
  };
}