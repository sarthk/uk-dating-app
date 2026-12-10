// Spec section 6: location is stored rounded to about 1 km. 0.01 degrees is roughly 1.1 km.
export function roundCoordinate(degrees: number): number {
  return Math.round(degrees * 100) / 100;
}
