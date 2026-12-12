import { distanceMeters, type GeoPoint } from './mapFocus';

export interface RouteSearchSuggestion {
  id: string;
  label: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'osm' | 'bengaluru_landmark' | 'ward';
}

export interface RouteStep {
  instruction: string;
  streetName: string;
  distanceMeters: number;
  durationSeconds: number;
  type?: number;
}

export interface FloodCorridorHazard {
  id: string;
  title: string;
  lat: number;
  lng: number;
  distanceToLineMeters: number;
}

export interface BypassPlan {
  hazardsAlongDirectPath: FloodCorridorHazard[];
  bypassWaypoints: GeoPoint[];
  originOrDestInsideFlood: boolean;
}

export const BENGALURU_PLACES: RouteSearchSuggestion[] = [
  { id: 'blr-marathahalli', label: 'Marathahalli Bridge', subtitle: 'Outer Ring Road, Bengaluru', lat: 12.9592, lng: 77.6974, source: 'bengaluru_landmark' },
  { id: 'blr-ecospace', label: 'Ecospace Business Park', subtitle: 'Bellandur, Outer Ring Road', lat: 12.9279, lng: 77.6808, source: 'bengaluru_landmark' },
  { id: 'blr-bellandur', label: 'Bellandur Gate', subtitle: 'Sarjapur-ORR Junction, Bengaluru', lat: 12.9255, lng: 77.6761, source: 'bengaluru_landmark' },
  { id: 'blr-munnekolala', label: 'Munnekolala Main Road', subtitle: 'Marathahalli South, Bengaluru', lat: 12.9516, lng: 77.7042, source: 'bengaluru_landmark' },
  { id: 'blr-kundalahalli', label: 'Kundalahalli Gate', subtitle: 'ITPL Main Rd, Brookefield', lat: 12.9616, lng: 77.7165, source: 'bengaluru_landmark' },
  { id: 'blr-whitefield', label: 'Whitefield Hope Farm', subtitle: 'Whitefield Main Rd, Bengaluru', lat: 12.9781, lng: 77.7524, source: 'bengaluru_landmark' },
  { id: 'blr-itpl', label: 'ITPL / ITPB Tech Park', subtitle: 'Whitefield, Bengaluru', lat: 12.9856, lng: 77.7372, source: 'bengaluru_landmark' },
  { id: 'blr-koramangala', label: 'Koramangala 4th Block', subtitle: '80 Feet Road, Bengaluru', lat: 12.9352, lng: 77.6245, source: 'bengaluru_landmark' },
  { id: 'blr-sonyworld', label: 'Sony World Junction', subtitle: 'Koramangala 100 Ft Rd, Bengaluru', lat: 12.9369, lng: 77.6272, source: 'bengaluru_landmark' },
  { id: 'blr-silkboard', label: 'Silk Board Junction', subtitle: 'Hosur Rd & ORR, Bengaluru', lat: 12.9177, lng: 77.6238, source: 'bengaluru_landmark' },
  { id: 'blr-hsr', label: 'HSR Layout Sector 2', subtitle: '27th Main Rd, Bengaluru', lat: 12.9082, lng: 77.6410, source: 'bengaluru_landmark' },
  { id: 'blr-indiranagar', label: 'Indiranagar 100 Ft Road', subtitle: 'HAL 2nd Stage, Bengaluru', lat: 12.9784, lng: 77.6408, source: 'bengaluru_landmark' },
  { id: 'blr-domlur', label: 'Domlur Flyover', subtitle: 'Old Airport Rd & IRR, Bengaluru', lat: 12.9610, lng: 77.6387, source: 'bengaluru_landmark' },
  { id: 'blr-hal', label: 'HAL Airport Heritage Centre', subtitle: 'HAL Old Airport Rd, Bengaluru', lat: 12.9548, lng: 77.6815, source: 'bengaluru_landmark' },
  { id: 'blr-mgroad', label: 'M.G. Road Metro Station', subtitle: 'Central Bengaluru', lat: 12.9756, lng: 77.6066, source: 'bengaluru_landmark' },
  { id: 'blr-trinity', label: 'Trinity Circle', subtitle: 'M.G. Road, Ulsoor', lat: 12.9733, lng: 77.6197, source: 'bengaluru_landmark' },
  { id: 'blr-majestic', label: 'Majestic / Kempegowda Bus Station', subtitle: 'Gandhi Nagar, Bengaluru', lat: 12.9778, lng: 77.5713, source: 'bengaluru_landmark' },
  { id: 'blr-jayanagar', label: 'Jayanagar 4th Block', subtitle: 'South Bengaluru', lat: 12.9299, lng: 77.5838, source: 'bengaluru_landmark' },
  { id: 'blr-btm', label: 'BTM Layout Water Tank', subtitle: 'Outer Ring Rd, Bengaluru', lat: 12.9166, lng: 77.6101, source: 'bengaluru_landmark' },
  { id: 'blr-krpuram', label: 'KR Puram Hanging Bridge', subtitle: 'Old Madras Rd & ORR, Bengaluru', lat: 13.0012, lng: 77.6745, source: 'bengaluru_landmark' },
  { id: 'blr-hebbal', label: 'Hebbal Flyover', subtitle: 'Bellary Rd & ORR, North Bengaluru', lat: 13.0358, lng: 77.5970, source: 'bengaluru_landmark' },
  { id: 'blr-manyata', label: 'Manyata Tech Park', subtitle: 'Nagawara, Outer Ring Road', lat: 13.0458, lng: 77.6203, source: 'bengaluru_landmark' },
  { id: 'blr-ecity', label: 'Electronic City Phase 1', subtitle: 'Hosur Rd Elevated Expressway', lat: 12.8452, lng: 77.6602, source: 'bengaluru_landmark' },
  { id: 'blr-sarjapur', label: 'Sarjapur Road Wipro Gate', subtitle: 'Kaikondrahalli, Bengaluru', lat: 12.9114, lng: 77.6844, source: 'bengaluru_landmark' },
  { id: 'blr-varthur', label: 'Varthur Kodi Junction', subtitle: 'Varthur Main Rd, East Bengaluru', lat: 12.9438, lng: 77.7429, source: 'bengaluru_landmark' },
  { id: 'blr-banashankari', label: 'Banashankari Bus Stand', subtitle: 'Kanakapura Rd, Bengaluru', lat: 12.9154, lng: 77.5736, source: 'bengaluru_landmark' },
  { id: 'blr-malleswaram', label: 'Malleswaram 8th Cross', subtitle: 'Sampige Rd, West Bengaluru', lat: 13.0031, lng: 77.5706, source: 'bengaluru_landmark' },
  { id: 'blr-ulsoor', label: 'Ulsoor Lake', subtitle: 'Halasuru, Bengaluru', lat: 12.9822, lng: 77.6203, source: 'bengaluru_landmark' },
];

export function filterLocalSuggestions(
  query: string,
  extraPlaces: RouteSearchSuggestion[] = [],
): RouteSearchSuggestion[] {
  const q = query.trim().toLowerCase();
  if (q.length < 3) return [];
  const terms = q.split(/\s+/).filter(Boolean);
  const all = [...extraPlaces, ...BENGALURU_PLACES];
  const seen = new Set<string>();
  const matched: RouteSearchSuggestion[] = [];

  for (const item of all) {
    const key = `${item.label.toLowerCase()}-${item.lat.toFixed(3)}-${item.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    const hay = `${item.label} ${item.subtitle}`.toLowerCase();
    if (terms.every((t) => hay.includes(t))) {
      seen.add(key);
      matched.push(item);
    }
  }
  return matched.slice(0, 8);
}

/**
 * Search place autocomplete suggestions (requires at least 3 characters).
 * Combines live OpenStreetMap Photon results biased to Bengaluru with local places fallback.
 */
export async function searchPlaceSuggestions(
  query: string,
  nearCenter: GeoPoint = { lat: 12.9716, lng: 77.5946 },
  extraPlaces: RouteSearchSuggestion[] = [],
  signal?: AbortSignal,
): Promise<RouteSearchSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const localMatches = filterLocalSuggestions(trimmed, extraPlaces);

  try {
    const url =
      `https://photon.komoot.io/api/?q=${encodeURIComponent(trimmed)}` +
      `&lat=${nearCenter.lat.toFixed(4)}&lon=${nearCenter.lng.toFixed(4)}&limit=6&lang=en`;
    const resp = await fetch(url, { signal });
    if (!resp.ok) return localMatches;
    const data = await resp.json();
    const features = Array.isArray(data?.features) ? data.features : [];

    const remoteMatches: RouteSearchSuggestion[] = [];
    for (const [idx, feat] of features.entries()) {
      const coords = feat?.geometry?.coordinates;
      const props = feat?.properties ?? {};
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const name = String(props.name || props.street || props.district || props.city || '').trim();
      if (!name) continue;
      const subParts = [props.street, props.district, props.locality, props.city || 'Bengaluru', props.state]
        .map((v) => (v ? String(v).trim() : ''))
        .filter((v, pos, arr) => Boolean(v) && v !== name && arr.indexOf(v) === pos);

      remoteMatches.push({
        id: `osm-${props.osm_id ?? idx}-${lat.toFixed(4)}`,
        label: name,
        subtitle: subParts.slice(0, 3).join(', ') || 'Bengaluru, Karnataka',
        lat,
        lng,
        source: 'osm',
      });
    }

    const merged: RouteSearchSuggestion[] = [];
    const seenCoords = new Set<string>();
    for (const item of [...localMatches, ...remoteMatches]) {
      const key = `${item.label.toLowerCase()}-${item.lat.toFixed(3)}-${item.lng.toFixed(3)}`;
      if (seenCoords.has(key)) continue;
      seenCoords.add(key);
      merged.push(item);
      if (merged.length >= 7) break;
    }
    return merged;
  } catch {
    return localMatches;
  }
}

export function extractTurnByTurnSteps(routeGeoJson: any): RouteStep[] {
  const segments = routeGeoJson?.features?.[0]?.properties?.segments;
  if (!Array.isArray(segments)) return [];
  const out: RouteStep[] = [];
  for (const seg of segments) {
    if (!Array.isArray(seg?.steps)) continue;
    for (const step of seg.steps) {
      if (!step?.instruction) continue;
      out.push({
        instruction: String(step.instruction),
        streetName: String(step.name || ''),
        distanceMeters: Number(step.distance || 0),
        durationSeconds: Number(step.duration || 0),
        type: typeof step.type === 'number' ? step.type : undefined,
      });
    }
  }
  return out;
}

function pointToSegmentDistance(
  p: GeoPoint,
  a: GeoPoint,
  b: GeoPoint,
): { distMeters: number; proj: GeoPoint; t: number } {
  const cosLat = Math.max(0.2, Math.cos((a.lat * Math.PI) / 180));
  const ax = a.lng * cosLat;
  const ay = a.lat;
  const bx = b.lng * cosLat;
  const by = b.lat;
  const px = p.lng * cosLat;
  const py = p.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq > 1e-14 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
  const proj: GeoPoint = {
    lat: a.lat + t * (b.lat - a.lat),
    lng: a.lng + t * (b.lng - a.lng),
  };
  return {
    distMeters: distanceMeters(p, proj),
    proj,
    t,
  };
}

/**
 * Inspect active flood/incident polygons along the direct Start -> Destination corridor
 * and compute bypass waypoints clear of all active flood zones for Google Maps handoff.
 */
export function computeFloodBypassWaypoints(
  start: GeoPoint,
  destination: GeoPoint,
  floodPoints: Array<{ id: string; title: string; lat: number; lng: number }>,
  routeGeoJson?: any | null,
  avoidRadiusMeters = 150,
): BypassPlan {
  const corridorRadiusMeters = avoidRadiusMeters + 160;
  const hazardsAlongDirectPath: FloodCorridorHazard[] = [];

  let originOrDestInsideFlood = false;
  for (const inc of floodPoints) {
    if (!Number.isFinite(inc.lat) || !Number.isFinite(inc.lng)) continue;
    if (
      distanceMeters(start, inc) <= avoidRadiusMeters ||
      distanceMeters(destination, inc) <= avoidRadiusMeters
    ) {
      originOrDestInsideFlood = true;
    }
    const { distMeters } = pointToSegmentDistance(inc, start, destination);
    if (distMeters <= corridorRadiusMeters) {
      hazardsAlongDirectPath.push({
        id: inc.id,
        title: inc.title,
        lat: inc.lat,
        lng: inc.lng,
        distanceToLineMeters: distMeters,
      });
    }
  }

  // If OpenRouteService computed a verified flood-avoiding polyline, sample up to 4 points along it
  const routeCoords: number[][] = routeGeoJson?.features?.[0]?.geometry?.coordinates ?? [];
  if (routeCoords.length >= 4) {
    const waypoints: GeoPoint[] = [];
    const maxWps = Math.min(4, Math.max(1, Math.floor(routeCoords.length / 4)));
    for (let i = 1; i <= maxWps; i++) {
      const idx = Math.round((i / (maxWps + 1)) * (routeCoords.length - 1));
      const pt = routeCoords[idx];
      if (Array.isArray(pt) && pt.length >= 2) {
        waypoints.push({ lat: Number(pt[1]), lng: Number(pt[0]) });
      }
    }
    return { hazardsAlongDirectPath, bypassWaypoints: waypoints, originOrDestInsideFlood };
  }

  if (hazardsAlongDirectPath.length === 0) {
    return { hazardsAlongDirectPath, bypassWaypoints: [], originOrDestInsideFlood };
  }

  // Geometric perpendicular bypass outside flood radius when routing engine is unavailable
  const cosLat = Math.max(0.2, Math.cos((start.lat * Math.PI) / 180));
  const vx = (destination.lng - start.lng) * cosLat;
  const vy = destination.lat - start.lat;
  const norm = Math.hypot(vx, vy) || 1;
  // Two perpendicular unit vectors in projected degrees space
  const perpA = { dLat: vx / norm, dLng: -vy / norm / cosLat };
  const perpB = { dLat: -vx / norm, dLng: vy / norm / cosLat };

  const offsetMeters = avoidRadiusMeters + 450; // ~600m detour clearance outside flood ring
  const degPerMeter = 1 / 111_111;

  // Pick up to 2 most-central hazards along path to generate clean detour waypoints
  const sortedByT = [...hazardsAlongDirectPath].sort((h1, h2) => {
    const t1 = pointToSegmentDistance(h1, start, destination).t;
    const t2 = pointToSegmentDistance(h2, start, destination).t;
    return t1 - t2;
  });

  const selectedHazards =
    sortedByT.length <= 2 ? sortedByT : [sortedByT[0], sortedByT[sortedByT.length - 1]];

  const bypassWaypoints: GeoPoint[] = [];
  for (const h of selectedHazards) {
    const candA: GeoPoint = {
      lat: +(h.lat + perpA.dLat * offsetMeters * degPerMeter).toFixed(5),
      lng: +(h.lng + perpA.dLng * offsetMeters * degPerMeter).toFixed(5),
    };
    const candB: GeoPoint = {
      lat: +(h.lat + perpB.dLat * offsetMeters * degPerMeter).toFixed(5),
      lng: +(h.lng + perpB.dLng * offsetMeters * degPerMeter).toFixed(5),
    };

    const minClearance = (pt: GeoPoint) =>
      floodPoints.reduce(
        (minD, inc) => Math.min(minD, distanceMeters(pt, inc)),
        Number.POSITIVE_INFINITY,
      );

    const best = minClearance(candA) >= minClearance(candB) ? candA : candB;
    if (minClearance(best) > avoidRadiusMeters) {
      bypassWaypoints.push(best);
    }
  }

  return { hazardsAlongDirectPath, bypassWaypoints, originOrDestInsideFlood };
}

export function buildGoogleMapsAlternateUrl(params: {
  start: GeoPoint;
  destination: GeoPoint;
  waypoints?: GeoPoint[];
  navigate?: boolean;
}): string {
  const { start, destination, waypoints = [], navigate = false } = params;
  const searchParams = new URLSearchParams({
    api: '1',
    origin: `${start.lat.toFixed(6)},${start.lng.toFixed(6)}`,
    destination: `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`,
    travelmode: 'driving',
  });
  if (waypoints.length > 0) {
    searchParams.set(
      'waypoints',
      waypoints
        .slice(0, 6)
        .map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`)
        .join('|'),
    );
  }
  if (navigate) {
    searchParams.set('dir_action', 'navigate');
  }
  return `https://www.google.com/maps/dir/?${searchParams.toString()}`;
}

/**
 * Resolve a readable street/area name for a tapped map coordinate via free OSM Photon reverse geocoder.
 */
export async function reverseGeocodePoint(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const url = `https://photon.komoot.io/reverse?lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&lang=en`;
    const resp = await fetch(url, { signal });
    if (!resp.ok) return null;
    const data = await resp.json();
    const feat = Array.isArray(data?.features) ? data.features[0] : null;
    const p = feat?.properties;
    if (!p) return null;
    const parts = [p.name, p.street, p.district || p.locality, p.city]
      .map((v) => (v ? String(v).trim() : ''))
      .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);
    return parts.length > 0 ? parts.slice(0, 2).join(', ') : null;
  } catch {
    return null;
  }
}
