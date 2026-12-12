import { describe, expect, it } from 'vitest';
import {
  buildGoogleMapsAlternateUrl,
  computeFloodBypassWaypoints,
  filterLocalSuggestions,
} from '../../../apps/citizen-app/src/utils/routeNavigation';
import { distanceMeters } from '../../../apps/citizen-app/src/utils/mapFocus';

describe('routeNavigation 3+ letter search, flood bypass, and Google Maps handoff', () => {
  it('returns suggestions only once the query reaches 3+ characters', () => {
    expect(filterLocalSuggestions('')).toEqual([]);
    expect(filterLocalSuggestions('ma')).toEqual([]);
    const matches = filterLocalSuggestions('mar');
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.some((m) => m.label.toLowerCase().includes('marathahalli'))).toBe(true);
  });

  it('computes flood bypass waypoints outside the flood ring when an incident blocks the corridor', () => {
    const start = { lat: 12.956, lng: 77.69 };
    const dest = { lat: 12.956, lng: 77.72 };
    const floodOnRoad = {
      id: 'inc-road',
      title: 'Marathahalli Underpass Flooding',
      lat: 12.956,
      lng: 77.705,
    };

    const plan = computeFloodBypassWaypoints(start, dest, [floodOnRoad], null, 150);
    expect(plan.originOrDestInsideFlood).toBe(false);
    expect(plan.hazardsAlongDirectPath.length).toBe(1);
    expect(plan.bypassWaypoints.length).toBe(1);
    expect(distanceMeters(plan.bypassWaypoints[0], floodOnRoad)).toBeGreaterThan(150);
  });

  it('builds a Google Maps directions URL containing bypass waypoints', () => {
    const url = buildGoogleMapsAlternateUrl({
      start: { lat: 12.956, lng: 77.69 },
      destination: { lat: 12.956, lng: 77.72 },
      waypoints: [{ lat: 12.9614, lng: 77.705 }],
      navigate: true,
    });
    expect(url).toContain('https://www.google.com/maps/dir/');
    expect(url).toContain('travelmode=driving');
    expect(url).toContain('waypoints=');
    expect(url).toContain('dir_action=navigate');
  });
});
