// Minimal GeoJSON helpers: simplification (Douglas–Peucker) and point-in-polygon.
export type Ring = [number, number][];
export type Polygon = Ring[];
export type Geometry = { type: 'Polygon'; coordinates: Polygon } | { type: 'MultiPolygon'; coordinates: Polygon[] };

function perpDist(p: [number, number], a: [number, number], b: [number, number]) {
  const [x, y] = p, [x1, y1] = a, [x2, y2] = b;
  const dx = x2 - x1, dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(x - x1, y - y1);
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function dp(points: Ring, tol: number): Ring {
  if (points.length < 3) return points;
  let max = 0, idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = perpDist(points[i]!, points[0]!, points.at(-1)!);
    if (d > max) (max = d), (idx = i);
  }
  if (max <= tol) return [points[0]!, points.at(-1)!];
  return [...dp(points.slice(0, idx + 1), tol).slice(0, -1), ...dp(points.slice(idx), tol)];
}

const round = (r: Ring): Ring => r.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);

/** Simplify a (Multi)Polygon; tolerance in degrees (0.0002 ≈ 20 m). Drops rings that collapse. */
export function simplify(g: Geometry, tol = 0.0002): Geometry {
  const ring = (r: Ring) => {
    const s = round(dp(r, tol));
    return s.length >= 4 ? s : null;
  };
  const poly = (p: Polygon) => p.map(ring).filter((r): r is Ring => !!r);
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: poly(g.coordinates) };
  return { type: 'MultiPolygon', coordinates: g.coordinates.map(poly).filter((p) => p.length) };
}

function inRing([x, y]: [number, number], r: Ring) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function contains(g: Geometry, lngLat: [number, number]): boolean {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some(([outer, ...holes]) => !!outer && inRing(lngLat, outer) && !holes.some((h) => inRing(lngLat, h)));
}
