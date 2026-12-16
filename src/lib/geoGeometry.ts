import type { LatLngPoint } from '../data/greaterManchesterBoundary';

export interface GeoBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface ViewportCameraPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ViewportCameraResult {
  center: LatLngPoint;
  zoom: number;
}

const WORLD_TILE_SIZE = 512;

function latToMercatorY(lat: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  const radX2 = Math.log((1 + sin) / (1 - sin)) / 2;
  return Math.max(Math.min(radX2, Math.PI), -Math.PI) / 2;
}

function mercatorYToLat(y: number): number {
  return (180 / Math.PI) * (2 * Math.atan(Math.exp(y * 2)) - Math.PI / 2);
}

/**
 * Dynamically computes an exact bounding box from one or more polygon coordinate rings.
 */
export function computeBoundsFromRings(
  rings: ReadonlyArray<ReadonlyArray<LatLngPoint>>
): GeoBounds {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  let hasAny = false;

  for (const ring of rings) {
    for (const pt of ring) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      hasAny = true;
      if (pt.lat > north) north = pt.lat;
      if (pt.lat < south) south = pt.lat;
      if (pt.lng > east) east = pt.lng;
      if (pt.lng < west) west = pt.lng;
    }
  }

  if (!hasAny) {
    return { north: 54.3, south: 52.9, east: -1.8, west: -3.2 };
  }

  return {
    north: Number(north.toFixed(5)),
    south: Number(south.toFixed(5)),
    east: Number(east.toFixed(5)),
    west: Number(west.toFixed(5)),
  };
}

/**
 * Merges multiple bounding boxes into their exact outer envelope.
 */
export function mergeGeoBounds(boundsList: ReadonlyArray<GeoBounds>): GeoBounds {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;

  for (const b of boundsList) {
    if (b.north > north) north = b.north;
    if (b.south < south) south = b.south;
    if (b.east > east) east = b.east;
    if (b.west < west) west = b.west;
  }

  return {
    north: Number(north.toFixed(5)),
    south: Number(south.toFixed(5)),
    east: Number(east.toFixed(5)),
    west: Number(west.toFixed(5)),
  };
}

/**
 * Computes the geometric midpoint of a bounding box.
 */
export function computeBoundsCenter(bounds: GeoBounds): LatLngPoint {
  return {
    lat: Number(((bounds.north + bounds.south) / 2).toFixed(5)),
    lng: Number(((bounds.east + bounds.west) / 2).toFixed(5)),
  };
}

/**
 * Pads a geographical bounding box proportionally (or by minimum degrees) for smooth panning.
 */
export function padGeoBounds(
  bounds: GeoBounds,
  latFraction = 0.45,
  lngFraction = 0.45,
  minLatPad = 0.25,
  minLngPad = 0.4
): GeoBounds {
  const latSpan = Math.max(0.05, bounds.north - bounds.south);
  const lngSpan = Math.max(0.05, bounds.east - bounds.west);
  const latPad = Math.max(minLatPad, latSpan * latFraction);
  const lngPad = Math.max(minLngPad, lngSpan * lngFraction);
  return {
    north: Number(Math.min(61, bounds.north + latPad).toFixed(4)),
    south: Number(Math.max(49, bounds.south - latPad).toFixed(4)),
    east: Number(Math.min(3, bounds.east + lngPad).toFixed(4)),
    west: Number(Math.max(-9, bounds.west - lngPad).toFixed(4)),
  };
}

/**
 * Computes consistent viewport padding accounting for open left sidebar (left-3 + 356px = 368px),
 * right-side map controls, top navigation bar, and bottom simulation playback bar.
 */
export function getStandardMapPadding(
  viewportWidth: number,
  sidebarOpen: boolean,
  playbackBarOpen = false
): ViewportCameraPadding {
  const isDesktop = viewportWidth >= 768;
  return {
    left: sidebarOpen && isDesktop ? 396 : 36,
    right: isDesktop ? 56 : 28,
    top: isDesktop ? 108 : 112,
    bottom: playbackBarOpen ? 132 : isDesktop ? 44 : 92,
  };
}

/**
 * Automatically calculates exact Web Mercator fractional zoom and offset camera centre
 * so ANY geographical bounding box sits centred inside the open map area after
 * excluding the left-hand sidebar, top navigation controls, and bottom playback bar.
 */
export function computeViewportCamera(
  bounds: GeoBounds,
  viewportWidth: number,
  viewportHeight: number,
  padding: ViewportCameraPadding,
  fillRatio = 0.86
): ViewportCameraResult {
  const safeW = Math.max(240, viewportWidth);
  const safeH = Math.max(240, viewportHeight);
  const openW = Math.max(180, safeW - padding.left - padding.right);
  const openH = Math.max(160, safeH - padding.top - padding.bottom);
  const usableW = openW * fillRatio;
  const usableH = openH * fillRatio;

  const mercNorth = latToMercatorY(bounds.north);
  const mercSouth = latToMercatorY(bounds.south);
  const latFraction = Math.max(1e-6, (mercNorth - mercSouth) / Math.PI);
  const lngFraction = Math.max(1e-6, (bounds.east - bounds.west) / 360);

  const zoomY = Math.log2(usableH / (WORLD_TILE_SIZE * latFraction));
  const zoomX = Math.log2(usableW / (WORLD_TILE_SIZE * lngFraction));
  const zoom = Math.min(18.5, Math.max(4.0, Math.min(zoomX, zoomY)));

  // Centre in Mercator space, then shift canvas centre by half the asymmetric padding
  // so the polygon geometric midpoint lands at the exact centre of [padding.left, safeW - padding.right]
  const worldPx = WORLD_TILE_SIZE * Math.pow(2, zoom);
  const degPerPxLng = 360 / worldPx;
  const mercPerPxY = Math.PI / worldPx;

  const dxPx = (padding.left - padding.right) / 2;
  const dyPx = (padding.top - padding.bottom) / 2;

  const centerLng = (bounds.east + bounds.west) / 2 - dxPx * degPerPxLng;
  const centerMercY = (mercNorth + mercSouth) / 2 + dyPx * mercPerPxY;
  const centerLat = mercatorYToLat(centerMercY);

  return {
    center: {
      lat: Number(centerLat.toFixed(5)),
      lng: Number(centerLng.toFixed(5)),
    },
    zoom: Number(zoom.toFixed(3)),
  };
}
