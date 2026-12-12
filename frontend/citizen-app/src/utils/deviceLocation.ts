import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import type { Ward } from '@floodguard/shared';

export interface ActiveCitizenLocation {
  label: string;
  wardId?: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  source: 'gps';
  updatedAt?: string;
}

export type DeviceLocationResult =
  | {
      ok: true;
      lat: number;
      lng: number;
      accuracyMeters?: number;
      matchedWard?: Ward;
      distanceKm?: number;
      withinBengaluru: boolean;
      areaLabel: string;
    }
  | {
      ok: false;
      reason: 'denied' | 'services_disabled' | 'unavailable' | 'timeout';
      canAskAgain?: boolean;
      message: string;
    };

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestWard(
  lat: number,
  lng: number,
  wards: Ward[],
): { ward?: Ward; distanceKm?: number } {
  if (!wards.length) return {};
  let bestWard: Ward | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const w of wards) {
    const d = haversineKm(lat, lng, w.centerLat, w.centerLng);
    if (d < bestDist) {
      bestDist = d;
      bestWard = w;
    }
  }
  return { ward: bestWard, distanceKm: bestDist };
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

async function getBrowserGeolocationFallback(): Promise<Location.LocationObject | null> {
  const geo = (globalThis as any)?.navigator?.geolocation;
  if (!geo || typeof geo.getCurrentPosition !== 'function') return null;
  return new Promise((resolve) => {
    geo.getCurrentPosition(
      (pos: any) => {
        resolve({
          coords: {
            latitude: Number(pos.coords.latitude),
            longitude: Number(pos.coords.longitude),
            altitude: pos.coords.altitude ?? null,
            accuracy: pos.coords.accuracy ?? null,
            altitudeAccuracy: pos.coords.altitudeAccuracy ?? null,
            heading: pos.coords.heading ?? null,
            speed: pos.coords.speed ?? null,
          },
          timestamp: Number(pos.timestamp || Date.now()),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 },
    );
  });
}

async function resolveReadableAreaLabel(
  lat: number,
  lng: number,
  matchedWard: Ward | undefined,
  withinBengaluru: boolean,
): Promise<string> {
  if (Platform.OS !== 'web') {
    try {
      const places = await withTimeout(
        Location.reverseGeocodeAsync({ latitude: lat, longitude: lng }),
        4000,
        'Geocode timeout',
      );
      const first = places?.[0];
      if (first) {
        const locality =
          first.district ||
          first.subregion ||
          first.street ||
          first.name ||
          '';
        const city = first.city || first.region || '';
        const parts = [locality, city]
          .map((s) => (s || '').trim())
          .filter((s, idx, arr) => Boolean(s) && arr.indexOf(s) === idx);
        if (parts.length > 0) {
          return parts.slice(0, 2).join(', ');
        }
      }
    } catch {
      // Fall back cleanly below
    }
  }
  if (withinBengaluru && matchedWard) {
    return `${matchedWard.name.split('/')[0].trim()}, Bengaluru`;
  }
  return `GPS ${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
}

export async function openDeviceLocationSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Ignore if unsupported
  }
}

export async function hasSilentLocationPermission(): Promise<boolean> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    return perm.status === 'granted';
  } catch {
    return false;
  }
}

/**
 * Prompts and acquires the real accurate device GPS position via `expo-location`
 * across Android, iOS, and Web. Never fabricates fallback coordinates.
 */
export async function requestRealDeviceLocation(wards: Ward[] = []): Promise<DeviceLocationResult> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return {
        ok: false,
        reason: 'denied',
        canAskAgain: perm.canAskAgain,
        message: perm.canAskAgain
          ? 'Location access is required. Tap Allow Device Location and grant permission.'
          : 'Location permission is blocked. Open Settings to allow location access.',
      };
    }

    if (Platform.OS !== 'web') {
      const servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!servicesEnabled) {
        if (Platform.OS === 'android') {
          try {
            await Location.enableNetworkProviderAsync();
          } catch {
            return {
              ok: false,
              reason: 'services_disabled',
              message: 'Device GPS is turned off. Enable Location on your phone and try again.',
            };
          }
        } else {
          return {
            ok: false,
            reason: 'services_disabled',
            message: 'Location Services are turned off. Enable Location and try again.',
          };
        }
      }
    }

    let pos: Location.LocationObject | null = null;
    try {
      pos = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy:
            Platform.OS === 'web'
              ? Location.Accuracy.High
              : Location.Accuracy.Highest,
        }),
        9000,
        'High-accuracy GPS timeout',
      );
    } catch {
      // Fallback to Balanced network/Wi-Fi accuracy or recent real fix on same device
      try {
        pos = await withTimeout(
          Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          }),
          6000,
          'Balanced GPS timeout',
        );
      } catch {
        pos =
          (await Location.getLastKnownPositionAsync({ maxAge: 180000 }).catch(() => null)) ??
          (Platform.OS === 'web' ? await getBrowserGeolocationFallback() : null);
      }
    }

    const lat = Number(pos?.coords?.latitude);
    const lng = Number(pos?.coords?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return {
        ok: false,
        reason: 'timeout',
        message: 'Could not lock onto your GPS signal. Turn on High Accuracy GPS and retry.',
      };
    }

    const accuracyRaw = Number(pos?.coords?.accuracy);
    const accuracyMeters = Number.isFinite(accuracyRaw) ? Math.round(accuracyRaw) : undefined;
    const { ward, distanceKm } = findNearestWard(lat, lng, wards);
    const withinBengaluru = distanceKm !== undefined && distanceKm <= 35;
    const areaLabel = await resolveReadableAreaLabel(lat, lng, ward, withinBengaluru);

    return {
      ok: true,
      lat: +lat.toFixed(5),
      lng: +lng.toFixed(5),
      accuracyMeters,
      matchedWard: ward,
      distanceKm,
      withinBengaluru,
      areaLabel,
    };
  } catch (err: any) {
    return {
      ok: false,
      reason: 'unavailable',
      message: err?.message || 'Unable to acquire real device location right now.',
    };
  }
}
