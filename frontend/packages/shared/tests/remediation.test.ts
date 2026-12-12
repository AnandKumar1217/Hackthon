import { describe, expect, it, vi, afterEach } from 'vitest';
import { computePriorityScore } from '../src/engine/priorityEngine';
import { ApiFloodGuardService } from '../src/services/apiService';

describe('FLOODGUARD Critical Remediation Regressions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies emergencyOverrideApplied and >= 86 FPI floor for critical severity', () => {
    const sampleWard = {
      id: 'ward-test',
      name: 'Test Ward',
      zone: 'East' as const,
      wardNumber: 80,
      populationEstimate: 45000,
      vulnerabilityIndex: 35,
      drainageBottleneckScore: 40,
      centerLat: 12.97,
      centerLng: 77.64,
      mapX: 500,
      mapY: 400,
      elevationMeters: 900,
      slaTargetMinutes: 45,
    };

    const crit = computePriorityScore({
      incidentId: 'INC-TEST-CRIT',
      severity: 'critical',
      exposureEstimateResidents: 120,
      confidenceScore: 0.35,
      ward: sampleWard,
      linkedReportCount: 1,
    });
    expect(crit.emergencyOverrideApplied).toBe(true);
    expect(crit.fpi).toBeGreaterThanOrEqual(86);

    const low = computePriorityScore({
      incidentId: 'INC-TEST-LOW',
      severity: 'low',
      exposureEstimateResidents: 120,
      confidenceScore: 0.35,
      ward: sampleWard,
      linkedReportCount: 1,
    });
    expect(low.emergencyOverrideApplied).toBe(false);
    expect(low.fpi).toBeLessThan(86);
  });

  it('syncs StoredAuthSession user fields after updateCurrentCitizen PATCH /api/v1/users/me', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/guest') && method === 'POST') {
        return new Response(
          JSON.stringify({
            access_token: 'tok-access-1',
            refresh_token: 'tok-refresh-1',
            user: {
              id: 'user-1',
              email: 'guest1@floodguard.demo',
              full_name: 'Guest Citizen',
              role: 'CITIZEN',
              preferred_language: 'en',
              is_guest: true,
              ward_id: null,
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/api/v1/users/me') && method === 'PATCH') {
        return new Response(
          JSON.stringify({
            id: 'user-1',
            email: 'guest1@floodguard.demo',
            full_name: 'Updated Telugu Citizen',
            role: 'CITIZEN',
            preferred_language: 'te',
            is_guest: true,
            ward_id: 'ward-080',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (
        url.includes('/api/v1/incidents') ||
        url.includes('/api/v1/reports')
      ) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (
        url.endsWith('/api/v1/wards') ||
        url.endsWith('/api/v1/departments') ||
        url.endsWith('/api/v1/analytics/hotspots') ||
        url.endsWith('/api/v1/analytics/data-sources') ||
        url.endsWith('/api/v1/notifications') ||
        url.endsWith('/api/v1/analytics/events')
      ) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetchMock);
    const service = new ApiFloodGuardService('http://localhost:8000', 'fg_test_remediation');

    await service.continueAsGuest('Guest Citizen', 'en');
    expect(service.getSession()?.user.preferred_language).toBe('en');

    await service.updateCurrentCitizen({
      name: 'Updated Telugu Citizen',
      preferredLanguage: 'te',
      wardId: 'ward-080',
    });

    const syncedSession = service.getSession();
    expect(syncedSession?.user.preferred_language).toBe('te');
    expect(syncedSession?.user.full_name).toBe('Updated Telugu Citizen');
    expect(syncedSession?.user.ward_id).toBe('ward-080');

    const citizenSnap = service.getSnapshot().citizens[0];
    expect(citizenSnap?.preferredLanguage).toBe('te');
    expect(citizenSnap?.name).toBe('Updated Telugu Citizen');
  });
});
