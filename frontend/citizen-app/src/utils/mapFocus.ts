export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface MapIncidentPoint extends GeoPoint {
  id: string;
}

export interface CameraTarget {
  lat: number;
  lng: number;
  zoom: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export const USER_STREET_ZOOM = 16.2;

/**
 * Great-circle Haversine distance in meters between two WGS-84 coordinates.
 */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function mercatorY(latDeg: number): number {
  const clamped = Math.max(-85, Math.min(85, latDeg));
  const rad = (clamped * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + rad / 2));
}

/**
 * Compute center and Web Mercator zoom that fits all points inside the active viewport.
 */
export function fitBoundsTarget(
  points: GeoPoint[],
  viewport: ViewportSize,
  tileSize = 256,
  minZoom = 10.5,
  maxZoom = 15.6,
): CameraTarget {
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let minLng = points[0].lng;
  let maxLng = points[0].lng;

  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;

  const usableW = Math.max(120, (viewport.width || 360) * 0.58);
  const usableH = Math.max(100, (viewport.height || 240) * 0.52);

  const dLng = Math.max(0.0022, maxLng - minLng);
  const dMercY = Math.max(0.00004, (mercatorY(maxLat) - mercatorY(minLat)) / (2 * Math.PI));

  const zoomLng = Math.log2((usableW * 360) / (dLng * tileSize));
  const zoomLat = Math.log2(usableH / (dMercY * tileSize));
  const rawZoom = Math.min(zoomLng, zoomLat);
  const zoom = Math.min(maxZoom, Math.max(minZoom, Number(rawZoom.toFixed(2))));

  return { lat: centerLat, lng: centerLng, zoom };
}

/**
 * Select the nearest incident(s) from the user's location (or fallback center).
 * If two or more incidents lie within the same radius band of the nearest incident,
 * compute a zoomed-out camera target framing all tied incidents together.
 */
export function computeIncidentsFocusTarget(params: {
  incidents: MapIncidentPoint[];
  userLocation?: GeoPoint | null;
  fallbackCenter: GeoPoint;
  viewport: ViewportSize;
  tileSize?: number;
}): {
  target: CameraTarget;
  matchedIncidentIds: string[];
  nearestDistanceMeters: number;
} | null {
  const { incidents, userLocation, fallbackCenter, viewport, tileSize = 256 } = params;
  const valid = incidents.filter(
    (inc) => Number.isFinite(inc.lat) && Number.isFinite(inc.lng),
  );
  if (valid.length === 0) return null;

  const origin =
    userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)
      ? userLocation
      : fallbackCenter;

  const ranked = valid
    .map((inc) => ({
      inc,
      distMeters: distanceMeters(origin, inc),
    }))
    .sort((a, b) => a.distMeters - b.distMeters);

  const nearest = ranked[0];
  const sameRadiusTolerance = Math.max(200, nearest.distMeters * 0.2);
  const sameRadiusGroup = ranked.filter(
    (item) => item.distMeters - nearest.distMeters <= sameRadiusTolerance,
  );

  if (sameRadiusGroup.length >= 2) {
    const target = fitBoundsTarget(
      sameRadiusGroup.map((item) => item.inc),
      viewport,
      tileSize,
      10.2,
      tileSize >= 512 ? 14.8 : 15.4,
    );
    return {
      target,
      matchedIncidentIds: sameRadiusGroup.map((item) => item.inc.id),
      nearestDistanceMeters: nearest.distMeters,
    };
  }

  return {
    target: {
      lat: nearest.inc.lat,
      lng: nearest.inc.lng,
      zoom: tileSize >= 512 ? 15.0 : 15.8,
    },
    matchedIncidentIds: [nearest.inc.id],
    nearestDistanceMeters: nearest.distMeters,
  };
}
