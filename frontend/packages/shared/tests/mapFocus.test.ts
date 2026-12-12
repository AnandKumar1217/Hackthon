import { describe, expect, it } from 'vitest';
import {
  computeIncidentsFocusTarget,
  distanceMeters,
} from '../../../apps/citizen-app/src/utils/mapFocus';

describe('mapFocus nearest & same-radius incident logic', () => {
  const user = { lat: 12.956, lng: 77.701 };

  it('focuses directly on the single nearest incident when the next is farther away', () => {
    const res = computeIncidentsFocusTarget({
      incidents: [
        { id: 'far-1', lat: 12.995, lng: 77.75 },
        { id: 'near-1', lat: 12.959, lng: 77.703 }, // ~398m away
        { id: 'far-2', lat: 12.91, lng: 77.64 },
      ],
      userLocation: user,
      fallbackCenter: user,
      viewport: { width: 360, height: 240 },
      tileSize: 256,
    });

    expect(res).not.toBeNull();
    expect(res!.matchedIncidentIds).toEqual(['near-1']);
    expect(res!.target.lat).toBeCloseTo(12.959, 5);
    expect(res!.target.lng).toBeCloseTo(77.703, 5);
    expect(res!.target.zoom).toBe(15.8);
  });

  it('zooms out and centers to show both incidents when two share the nearest radius', () => {
    const east = { id: 'inc-east', lat: 12.956, lng: 77.7102 }; // ~1.0 km East
    const west = { id: 'inc-west', lat: 12.956, lng: 77.6918 }; // ~1.0 km West
    const far = { id: 'inc-far', lat: 12.99, lng: 77.76 }; // >5 km away

    const dEast = distanceMeters(user, east);
    const dWest = distanceMeters(user, west);
    expect(Math.abs(dEast - dWest)).toBeLessThan(20);

    const res = computeIncidentsFocusTarget({
      incidents: [far, east, west],
      userLocation: user,
      fallbackCenter: user,
      viewport: { width: 360, height: 240 },
      tileSize: 256,
    });

    expect(res).not.toBeNull();
    expect(res!.matchedIncidentIds.sort()).toEqual(['inc-east', 'inc-west']);
    expect(res!.target.lat).toBeCloseTo(12.956, 3);
    expect(res!.target.lng).toBeCloseTo(77.701, 3);
    // Zoomed out below single-incident street zoom so both ~2 km apart fit in 360px viewport
    expect(res!.target.zoom).toBeLessThan(15.4);
    expect(res!.target.zoom).toBeGreaterThanOrEqual(10.2);
  });

  it('returns null when there are no valid incident coordinates', () => {
    const res = computeIncidentsFocusTarget({
      incidents: [],
      userLocation: user,
      fallbackCenter: user,
      viewport: { width: 360, height: 240 },
    });
    expect(res).toBeNull();
  });
});
