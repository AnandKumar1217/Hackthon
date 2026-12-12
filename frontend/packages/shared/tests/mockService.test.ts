import { describe, expect, it, beforeEach } from 'vitest';
import { floodGuardService } from '../src/services/mockService';

describe('FloodGuard Centralized Mock Service — End-to-End Demo Workflow', () => {
  beforeEach(() => {
    floodGuardService.resetDemoData();
  });

  it('seeds consistent Bengaluru wards, incidents, reports, and teams', () => {
    const snap = floodGuardService.getSnapshot();
    expect(snap.wards.length).toBeGreaterThanOrEqual(8);
    expect(snap.incidents.length).toBe(7);
    expect(snap.reports.length).toBe(8);
    expect(snap.teams.length).toBeGreaterThanOrEqual(5);

    // Every incident's linkedReportIds must exist in snap.reports
    for (const inc of snap.incidents) {
      expect(inc.isDemoData).toBe(true);
      expect(inc.aiAssessment.isAdvisoryOnly).toBe(true);
      for (const repId of inc.linkedReportIds) {
        const rep = snap.reports.find((r) => r.id === repId);
        expect(rep).toBeDefined();
        expect(rep?.incidentId).toBe(inc.id);
      }
    }
  });

  it('completes full citizen-to-authority workflow cleanly', () => {
    // 1. Citizen submits a flood report
    const { report, incident } = floodGuardService.submitCitizenReport({
      category: 'drain_overflow',
      title: 'Test Drain Overflow on 100ft Rd',
      description: 'Ankle-deep water near Indiranagar metro pillar 64.',
      wardId: 'ward-080',
      addressLabel: '100 Feet Road, Indiranagar',
      lat: 12.9784,
      lng: 77.6408,
      mapX: 628,
      mapY: 438,
      consentGiven: true,
    });

    // 2 & 3. Report appears in reports and Incident becomes visible in authority state
    let snap = floodGuardService.getSnapshot();
    expect(snap.reports.some((r) => r.id === report.id)).toBe(true);
    expect(snap.incidents.some((i) => i.id === incident.id)).toBe(true);
    expect(incident.status).toBe('unverified');

    // 4 & 5. Operator verifies incident
    floodGuardService.verifyIncident(incident.id, 'Ananya Deshmukh, IAS', 'Confirmed via photo');
    snap = floodGuardService.getSnapshot();
    expect(snap.incidents.find((i) => i.id === incident.id)?.status).toBe('verified');
    expect(snap.reports.find((r) => r.id === report.id)?.status).toBe('verified');

    // 6 & 7. Operator assigns team and updates status to in_progress
    floodGuardService.assignTeam(incident.id, 'team-qrt-2', 'Ananya Deshmukh, IAS', 'Dispatching pump');
    snap = floodGuardService.getSnapshot();
    expect(snap.incidents.find((i) => i.id === incident.id)?.status).toBe('assigned');
    expect(snap.incidents.find((i) => i.id === incident.id)?.assignedTeamIds).toContain('team-qrt-2');

    floodGuardService.updateIncidentStatus(
      incident.id,
      'in_progress',
      'Ananya Deshmukh, IAS',
      'Crew arrived and started dewatering'
    );
    // 8. Add response note
    floodGuardService.addResponseNote(
      incident.id,
      'Ananya Deshmukh, IAS',
      'Storm grate cleared; water level dropping.',
      true
    );

    // 9. Citizen report timeline and status reflect the updates
    snap = floodGuardService.getSnapshot();
    expect(snap.reports.find((r) => r.id === report.id)?.status).toBe('in_progress');
    const timeline = snap.events.filter((e) => e.incidentId === incident.id);
    expect(timeline.some((e) => e.eventType === 'verified')).toBe(true);
    expect(timeline.some((e) => e.eventType === 'team_assigned')).toBe(true);
    expect(timeline.some((e) => e.eventType === 'note_added')).toBe(true);
  });

  it('supports merging duplicate incidents and splitting linked reports', () => {
    // Merge INC-BLR-2026-0106 into INC-BLR-2026-0103
    floodGuardService.mergeIncidents(
      'INC-BLR-2026-0103',
      'INC-BLR-2026-0106',
      'Karthik Gowda'
    );
    let snap = floodGuardService.getSnapshot();
    const primary = snap.incidents.find((i) => i.id === 'INC-BLR-2026-0103')!;
    const merged = snap.incidents.find((i) => i.id === 'INC-BLR-2026-0106')!;
    expect(primary.linkedReportIds.length).toBe(2);
    expect(merged.status).toBe('closed');

    // Split one report back out
    const splitOut = floodGuardService.splitIncident(
      'INC-BLR-2026-0103',
      'FG-REP-2026-1047',
      'Karthik Gowda'
    );
    expect(splitOut).not.toBeNull();
    snap = floodGuardService.getSnapshot();
    expect(snap.incidents.find((i) => i.id === 'INC-BLR-2026-0103')?.linkedReportIds.length).toBe(1);
    expect(snap.reports.find((r) => r.id === 'FG-REP-2026-1047')?.incidentId).toBe(splitOut?.id);
  });

  it('requires reason when rejecting or closing an incident', () => {
    expect(() =>
      floodGuardService.rejectIncident('INC-BLR-2026-0104', 'Operator', '   ')
    ).toThrow();
    expect(() =>
      floodGuardService.closeOrReopenIncident('INC-BLR-2026-0104', 'close', 'Operator', '')
    ).toThrow();
  });
});
