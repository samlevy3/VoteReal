// Point-in-polygon for council districts (GeoJSON, [lng, lat]). Runs on the device; location never leaves it.
import type { District } from './types';

type Ring = [number, number][];

function inRing([x, y]: [number, number], r: Ring) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!;
    const [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function districtAt(districts: District[], lng: number, lat: number): District | undefined {
  return districts.find((d) => {
    const polys = (d.geometry.type === 'Polygon' ? [d.geometry.coordinates] : d.geometry.coordinates) as Ring[][];
    return polys.some(([outer, ...holes]) => !!outer && inRing([lng, lat], outer) && !holes.some((h) => inRing([lng, lat], h)));
  });
}
