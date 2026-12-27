import { Vector3 } from "three";
import { EARTH_RADIUS_KM, type Box, type LatLon } from "./search.ts";
import type { Pen } from "./trace.ts";

const RAD = Math.PI / 180;
const LINE_R = 1.004;
const STEP = 2;
const RING = 192;
const NEAR_POLE = 89.9;

const SECTORS = 8;
const RINGS = 3;

export function toVector(lat: number, lon: number, r = 1, out = new Vector3()): Vector3 {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  return out.set(Math.cos(phi) * Math.sin(lambda) * r, Math.sin(phi) * r, Math.cos(phi) * Math.cos(lambda) * r);
}

export function toLatLon(v: Vector3): LatLon {
  const length = v.length();
  return { lat: Math.asin(v.y / length) / RAD, lon: Math.atan2(v.x, v.z) / RAD };
}

export const angular = (radiusKm: number): number => Math.min(radiusKm / EARTH_RADIUS_KM, Math.PI);

const at = new Vector3();

export function drawParallel(pen: Pen, lat: number, west: number, east: number): void {
  const steps = Math.max(8, Math.ceil(Math.abs(east - west) / STEP));
  pen.move(toVector(lat, west, LINE_R, at));
  for (let i = 1; i <= steps; i++) pen.line(toVector(lat, west + ((east - west) * i) / steps, LINE_R, at));
}

export function drawMeridian(pen: Pen, lon: number, south: number, north: number): void {
  const steps = Math.max(8, Math.ceil(Math.abs(north - south) / STEP));
  pen.move(toVector(south, lon, LINE_R, at));
  for (let i = 1; i <= steps; i++) pen.line(toVector(south + ((north - south) * i) / steps, lon, LINE_R, at));
}

const up = new Vector3();
const east = new Vector3();
const north = new Vector3();

function frameAt(origin: LatLon): void {
  toVector(origin.lat, origin.lon, 1, up);
  east.set(0, 1, 0).cross(up);
  if (east.lengthSq() < 1e-8) east.set(1, 0, 0);
  east.normalize();
  north.copy(up).cross(east).normalize();
}

function around(r: number, bearing: number): Vector3 {
  return at
    .copy(up)
    .multiplyScalar(Math.cos(r))
    .addScaledVector(east, Math.sin(bearing) * Math.sin(r))
    .addScaledVector(north, Math.cos(bearing) * Math.sin(r))
    .multiplyScalar(LINE_R);
}

export function drawRing(pen: Pen, origin: LatLon, r: number, steps = RING): void {
  frameAt(origin);
  pen.move(around(r, 0));
  for (let i = 1; i <= steps; i++) pen.line(around(r, (i / steps) * 2 * Math.PI));
}

export function drawCells(pen: Pen, origin: LatLon, r: number): void {
  frameAt(origin);
  for (let ring = 1; ring < RINGS; ring++) {
    const inner = r * Math.sqrt(ring / RINGS);
    pen.move(around(inner, 0));
    for (let i = 1; i <= RING / 2; i++) pen.line(around(inner, (i / (RING / 2)) * 2 * Math.PI));
  }
  for (let sector = 0; sector < SECTORS; sector++) {
    const bearing = (sector / SECTORS) * 2 * Math.PI;
    pen.move(around(0, bearing));
    for (let i = 1; i <= 16; i++) pen.line(around((r * i) / 16, bearing));
  }
}

export interface Span {
  readonly west: number;
  readonly east: number;
  readonly south: number;
  readonly north: number;
  readonly closed: boolean;
  readonly cut: "west" | "east" | null;
}

export function spanOf(box: Box, origin: LatLon, wraps: boolean): Span | null {
  if (!Number.isFinite(box.dLon)) return null;
  const full = box.dLon >= 180;
  const west = full ? origin.lon - 180 : origin.lon - box.dLon;
  const eastEnd = full ? origin.lon + 180 : origin.lon + box.dLon;
  return {
    west: wraps ? west : Math.max(west, -180),
    east: wraps ? eastEnd : Math.min(eastEnd, 180),
    south: Math.max(box.minLat, -90),
    north: Math.min(box.maxLat, 90),
    closed: full && wraps,
    cut: wraps ? null : west < -180 ? "west" : eastEnd > 180 ? "east" : null,
  };
}

export function drawLatEdges(pen: Pen, span: Span | null): void {
  if (!span) return;
  for (const lat of [span.south, span.north]) if (Math.abs(lat) < NEAR_POLE) drawParallel(pen, lat, span.west, span.east);
}

export function drawLonEdges(pen: Pen, span: Span | null): void {
  if (!span || span.closed) return;
  if (span.cut !== "west") drawMeridian(pen, span.west, span.south, span.north);
  if (span.cut !== "east") drawMeridian(pen, span.east, span.south, span.north);
}
