import type { LatLngPoint } from '../data/greaterManchesterBoundary';
import type {
  TransitMode,
  TransitServiceRecord,
  TransitStopRecord,
} from './transitTypes';

export interface BusStopClusterNode {
  id: string;
  isCluster: boolean;
  position: LatLngPoint;
  bounds: { north: number; south: number; east: number; west: number };
  stops: TransitStopRecord[];
}

export interface RenderedStopPosition {
  stop: TransitStopRecord;
  displayPosition: LatLngPoint;
}

/**
 * Clusters bus stops at borough zoom (zoom < 14.3) and reveals every individual stop,
 * opposite-direction stop, and interchange stand as the user zooms in.
 */
export function clusterBusStops(
  stops: readonly TransitStopRecord[],
  zoom: number,
  selectedStopId: string
): BusStopClusterNode[] {
  if (stops.length === 0) return [];

  // At street / town-centre zoom (>= 14.3), never cluster — keep every stand & opposite stop distinct
  if (zoom >= 14.3) {
    return stops.map((stop) => ({
      id: `stop-${stop.id}`,
      isCluster: false,
      position: { lat: stop.lat, lng: stop.lng },
      bounds: {
        north: stop.lat,
        south: stop.lat,
        east: stop.lng,
        west: stop.lng,
      },
      stops: [stop],
    }));
  }

  // Pixel-proportional grid cell size at zoom level
  const cellPx = zoom < 10.6 ? 64 : zoom < 11.8 ? 54 : zoom < 13 ? 44 : 36;
  const worldPx = 256 * Math.pow(2, zoom);
  const lngPerPx = 360 / worldPx;
  const latPerPx = (360 * Math.cos((53.545 * Math.PI) / 180)) / worldPx;
  const cellLng = Math.max(0.0004, lngPerPx * cellPx);
  const cellLat = Math.max(0.00025, latPerPx * cellPx);

  const buckets = new Map<string, TransitStopRecord[]>();
  const singletons: TransitStopRecord[] = [];

  for (const stop of stops) {
    // Always keep the currently selected stop individually visible
    if (selectedStopId && stop.id === selectedStopId) {
      singletons.push(stop);
      continue;
    }
    const cx = Math.floor(stop.lng / cellLng);
    const cy = Math.floor(stop.lat / cellLat);
    const key = `${cx}:${cy}`;
    let arr = buckets.get(key);
    if (!arr) {
      arr = [];
      buckets.set(key, arr);
    }
    arr.push(stop);
  }

  const nodes: BusStopClusterNode[] = [];

  for (const stop of singletons) {
    nodes.push({
      id: `stop-${stop.id}`,
      isCluster: false,
      position: { lat: stop.lat, lng: stop.lng },
      bounds: { north: stop.lat, south: stop.lat, east: stop.lng, west: stop.lng },
      stops: [stop],
    });
  }

  for (const [key, list] of buckets.entries()) {
    if (list.length === 1) {
      const s = list[0];
      nodes.push({
        id: `stop-${s.id}`,
        isCluster: false,
        position: { lat: s.lat, lng: s.lng },
        bounds: { north: s.lat, south: s.lat, east: s.lng, west: s.lng },
        stops: list,
      });
    } else {
      let sumLat = 0;
      let sumLng = 0;
      let north = -90;
      let south = 90;
      let east = -180;
      let west = 180;
      for (const s of list) {
        sumLat += s.lat;
        sumLng += s.lng;
        if (s.lat > north) north = s.lat;
        if (s.lat < south) south = s.lat;
        if (s.lng > east) east = s.lng;
        if (s.lng < west) west = s.lng;
      }
      nodes.push({
        id: `bus-cluster-${key}`,
        isCluster: true,
        position: { lat: sumLat / list.length, lng: sumLng / list.length },
        bounds: { north, south, east, west },
        stops: list,
      });
    }
  }

  return nodes;
}

/**
 * Applies a tiny visual micro-separation ONLY when two distinct stops (such as opposite-direction
 * Metrolink platforms or adjacent interchange stands) sit within ~6m of each other so both remain
 * individually legible and clickable at street zoom.
 */
export function separateCoincidentStops(
  stops: readonly TransitStopRecord[],
  zoom: number
): RenderedStopPosition[] {
  if (stops.length === 0) return [];
  if (zoom < 13.5) {
    return stops.map((stop) => ({
      stop,
      displayPosition: { lat: stop.lat, lng: stop.lng },
    }));
  }

  // Group stops that fall within ~6m (~0.000055 deg lat, ~0.00009 deg lng)
  const groups = new Map<string, TransitStopRecord[]>();
  for (const s of stops) {
    const gx = Math.round(s.lng / 0.00009);
    const gy = Math.round(s.lat / 0.000055);
    const k = `${gx}:${gy}`;
    let arr = groups.get(k);
    if (!arr) {
      arr = [];
      groups.set(k, arr);
    }
    arr.push(s);
  }

  const out: RenderedStopPosition[] = [];
  // Scale offset inversely with zoom so visual separation stays ~12px without drifting far geographically
  const worldPx = 256 * Math.pow(2, zoom);
  const offsetLat = (11 * 360 * Math.cos((53.545 * Math.PI) / 180)) / worldPx;
  const offsetLng = (11 * 360) / worldPx;

  for (const list of groups.values()) {
    if (list.length === 1) {
      const s = list[0];
      out.push({ stop: s, displayPosition: { lat: s.lat, lng: s.lng } });
      continue;
    }
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const s = list[i];
      const angle = (i / n) * Math.PI * 2 + Math.PI / 6;
      out.push({
        stop: s,
        displayPosition: {
          lat: s.lat + Math.sin(angle) * offsetLat,
          lng: s.lng + Math.cos(angle) * offsetLng,
        },
      });
    }
  }
  return out;
}

export function filterTransitStops(
  stops: readonly TransitStopRecord[],
  options: {
    mode?: TransitMode | 'all';
    wardCode: string | 'all';
    query: string;
  }
): TransitStopRecord[] {
  const { mode = 'all', wardCode, query } = options;
  const q = query.trim().toLowerCase();

  return stops.filter((s) => {
    if (mode !== 'all' && s.mode !== mode) return false;
    if (wardCode !== 'all' && s.wardCode !== wardCode) return false;
    if (!q) return true;

    if (s.name.toLowerCase().includes(q)) return true;
    if (s.indicator && s.indicator.toLowerCase().includes(q)) return true;
    if (s.street && s.street.toLowerCase().includes(q)) return true;
    if (s.locality && s.locality.toLowerCase().includes(q)) return true;
    if (s.atcoCode.toLowerCase().includes(q)) return true;
    if (s.ward.toLowerCase().includes(q)) return true;

    for (const svc of s.services) {
      if (svc.serviceCode.toLowerCase().includes(q)) return true;
      if (svc.destination.toLowerCase().includes(q)) return true;
    }
    return false;
  });
}

export function filterTransitServices(
  services: readonly TransitServiceRecord[],
  options: {
    mode?: TransitMode | 'all';
    wardCode: string | 'all';
    query: string;
  }
): TransitServiceRecord[] {
  const { mode = 'all', wardCode, query } = options;
  const q = query.trim().toLowerCase();

  return services.filter((svc) => {
    if (mode !== 'all' && svc.mode !== mode) return false;
    if (wardCode !== 'all' && !svc.wardCodes.includes(wardCode)) return false;
    if (!q) return true;

    if (svc.serviceCode.toLowerCase().includes(q)) return true;
    if (svc.routeLongName.toLowerCase().includes(q)) return true;
    for (const d of svc.destinations) {
      if (d.toLowerCase().includes(q)) return true;
    }
    for (const op of svc.operators) {
      if (op.toLowerCase().includes(q)) return true;
    }
    for (const v of svc.variants) {
      for (const st of v.stops) {
        if (st.name.toLowerCase().includes(q)) return true;
      }
    }
    return false;
  });
}
