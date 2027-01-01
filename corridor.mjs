"use strict";

// GeoJSON coordinates are [longitude, latitude]. Restrict local feed matching
// to the region of interest, even when a trip spans several states.
export function routeCorridor(coordinates, radius, [west, south, east, north]) {
  const latPad = radius / 111195;
  const lngPad = latPad / Math.cos(north * Math.PI / 180);
  const segments = [];
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1], b = coordinates[i];
    const left = Math.min(a[0], b[0]) - lngPad;
    const right = Math.max(a[0], b[0]) + lngPad;
    const bottom = Math.min(a[1], b[1]) - latPad;
    const top = Math.max(a[1], b[1]) + latPad;
    if (right >= west && left <= east && top >= south && bottom <= north) {
      segments.push({ a, b, left, right, bottom, top });
    }
  }
  if (!segments.length) return null;

  // Group adjacent road segments so each record can skip distant stretches.
  function build(start, end) {
    if (end - start === 1) return segments[start];
    const mid = Math.floor((start + end) / 2);
    const first = build(start, mid), second = build(mid, end);
    return {
      first, second,
      left: Math.min(first.left, second.left), right: Math.max(first.right, second.right),
      bottom: Math.min(first.bottom, second.bottom), top: Math.max(first.top, second.top),
    };
  }
  const root = build(0, segments.length);

  function matches(c, d = c, node = root) {
    if (Math.max(c[0], d[0]) < node.left || Math.min(c[0], d[0]) > node.right ||
        Math.max(c[1], d[1]) < node.bottom || Math.min(c[1], d[1]) > node.top) return false;
    if (node.first) return matches(c, d, node.first) || matches(c, d, node.second);
    const { a, b } = node;
    if (close(c, a, b)) return true;
    if (c === d) return false;
    // A work zone can cross a road even when all four endpoints are far away.
    return close(d, a, b) || close(a, c, d) || close(b, c, d) ||
      (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0);
  }

  function side(a, b, p) {
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  }

  function close(p, a, b) {
    const scale = Math.cos(p[1] * Math.PI / 180);
    const x = (p[0] - a[0]) * scale, y = p[1] - a[1];
    const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, (x * dx + y * dy) / length)) : 0;
    return Math.hypot(x - t * dx, y - t * dy) <= latPad;
  }

  const valid = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
  function nearLine(line) {
    return Array.isArray(line) && line.some((p, i) =>
      valid(p) && matches(p, valid(line[i - 1]) ? line[i - 1] : p));
  }
  return {
    nearPoint: p => valid(p) && matches(p),
    nearGeometry({ type, coordinates } = {}) {
      if (type === "Point") return valid(coordinates) && matches(coordinates);
      if (type === "LineString") return nearLine(coordinates);
      return type === "MultiLineString" && Array.isArray(coordinates) && coordinates.some(nearLine);
    },
  };
}
