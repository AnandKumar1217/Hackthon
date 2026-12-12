import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';
import type {
  AIAssessment,
  Assignment,
  AuthorityUser,
  Citizen,
  Complaint,
  Department,
  FloodGuardStoreSnapshot,
  Incident,
  Notification,
  Report,
  ResponseEvent,
  SubmitCitizenReportInput,
  SystemSettingsState,
} from '../types';
import { CATEGORY_META } from '../data/bengaluruWards';
import { createInitialSeed } from '../data/initialSeed';
import { buildSyntheticEvidenceSvg, computePriorityScore } from '../engine/priorityEngine';

const STORAGE_KEY = 'floodguard_demo_store_v1';
const CHANNEL_NAME = 'floodguard_demo_channel_v1';
const DEV_SYNC_URL = 'http://localhost:5173/__demo_sync';

export interface IFloodGuardService {
  getSnapshot(): FloodGuardStoreSnapshot;
  subscribe(listener: (snapshot: FloodGuardStoreSnapshot) => void): () => void;
  submitCitizenReport(input: SubmitCitizenReportInput): { report: Report; incident: Incident };
  verifyIncident(incidentId: string, actorName: string, note?: string): void;
  rejectIncident(incidentId: string, actorName: string, reason: string): void;
  mergeIncidents(primaryId: string, duplicateId: string, actorName: string): void;
  splitIncident(incidentId: string, reportIdToSplit: string, actorName: string): Incident | null;
  assignTeam(incidentId: string, teamId: string, actorName: string, note?: string): void;
  updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    actorName: string,
    note?: string
  ): void;
  addResponseNote(
    incidentId: string,
    actorName: string,
    note: string,
    isPublicToCitizen?: boolean
  ): void;
  prepareComplaint(params: {
    incidentId: string;
    departmentCode: Department['code'];
    gatewayName: Complaint['gatewayName'];
    title: string;
    summary: string;
    actorName: string;
  }): Complaint;
  closeOrReopenIncident(
    incidentId: string,
    action: 'close' | 'reopen',
    actorName: string,
    reason: string
  ): void;
  overrideJurisdiction(
    incidentId: string,
    departmentCode: Department['code'],
    actorName: string
  ): void;
  overrideSeverity(
    incidentId: string,
    severity: SeverityLevel,
    actorName: string,
    reason: string
  ): void;
  markNotificationRead(notificationId: string): void;
  markAllNotificationsRead(): void;
  updateCurrentCitizen(updates: Partial<Citizen>): void;
  updateAuthorityUser(userId: string, updates: Partial<AuthorityUser>): void;
  addAuthorityUser(user: Omit<AuthorityUser, 'id' | 'lastActive'>): void;
  updateSettings(updates: Partial<SystemSettingsState>): void;
  resetDemoData(): void;
  syncFromRemoteBridge(): Promise<void>;
}

type Listener = (snapshot: FloodGuardStoreSnapshot) => void;

class MockFloodGuardService implements IFloodGuardService {
  private state: FloodGuardStoreSnapshot;
  private listeners = new Set<Listener>();
  private channel: BroadcastChannel | null = null;
  private syncInFlight = false;

  constructor() {
    this.state = this.loadInitialState();
    this.initCrossTabSync();
  }

  private loadInitialState(): FloodGuardStoreSnapshot {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as FloodGuardStoreSnapshot;
          if (parsed && Array.isArray(parsed.incidents) && Array.isArray(parsed.reports)) {
            return parsed;
          }
        }
      }
    } catch {
      // Ignore storage read errors and fall back to fresh synthetic seed
    }
    return createInitialSeed();
  }

  private initCrossTabSync(): void {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event) => {
          if (event.data && event.data.type === 'STATE_SYNC' && event.data.payload) {
            const incoming = event.data.payload as FloodGuardStoreSnapshot;
            if (incoming.lastUpdatedAt > this.state.lastUpdatedAt) {
              this.state = incoming;
              this.persistLocalOnly();
              this.emit();
            }
          }
        };
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('storage', (e) => {
          if (e.key === STORAGE_KEY && e.newValue) {
            try {
              const incoming = JSON.parse(e.newValue) as FloodGuardStoreSnapshot;
              if (incoming.lastUpdatedAt > this.state.lastUpdatedAt) {
                this.state = incoming;
                this.emit();
              }
            } catch {
              // Ignore invalid JSON
            }
          }
        });
      }
    } catch {
      // Non-browser environment
    }
  }

  private persistLocalOnly(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota errors
    }
  }

  private commit(pushRemote = true): void {
    this.state = {
      ...this.state,
      lastUpdatedAt: new Date().toISOString(),
    };
    this.persistLocalOnly();
    try {
      this.channel?.postMessage({ type: 'STATE_SYNC', payload: this.state });
    } catch {
      // Ignore channel error
    }
    if (pushRemote) {
      void this.pushToRemoteBridge();
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private async pushToRemoteBridge(): Promise<void> {
    if (typeof fetch === 'undefined') return;
    try {
      await fetch(DEV_SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.state),
      });
    } catch {
      // Silent fallback when dev bridge is unavailable (standalone mode)
    }
  }

  public async syncFromRemoteBridge(): Promise<void> {
    if (typeof fetch === 'undefined' || this.syncInFlight) return;
    this.syncInFlight = true;
    try {
      const res = await fetch(DEV_SYNC_URL, { method: 'GET' });
      if (res.ok) {
        const remote = (await res.json()) as FloodGuardStoreSnapshot | null;
        if (remote && remote.lastUpdatedAt && remote.lastUpdatedAt > this.state.lastUpdatedAt) {
          this.state = remote;
          this.persistLocalOnly();
          this.emit();
        }
      }
    } catch {
      // Silent fallback
    } finally {
      this.syncInFlight = false;
    }
  }

  public getSnapshot(): FloodGuardStoreSnapshot {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private uid(prefix: string): string {
    return `${prefix}-${Math.random().toString(36).slice(2, 7)}-${Date.now().toString(36).slice(-4)}`;
  }

  private syncLinkedReportsStatus(incidentId: string, status: IncidentStatus): void {
    this.state.reports = this.state.reports.map((rep) =>
      rep.incidentId === incidentId ? { ...rep, status } : rep
    );
  }

  private recomputeIncidentFPI(incident: Incident): Incident {
    const ward =
      this.state.wards.find((w) => w.id === incident.wardId) ?? this.state.wards[0];
    return {
      ...incident,
      priorityScore: computePriorityScore({
        incidentId: incident.id,
        severity: incident.severity,
        exposureEstimateResidents: incident.aiAssessment.exposureEstimateResidents,
        confidenceScore: incident.aiAssessment.confidenceScore,
        ward,
        linkedReportCount: incident.linkedReportIds.length,
        weights: this.state.settings.fpiWeights,
      }),
    };
  }

  public submitCitizenReport(input: SubmitCitizenReportInput): {
    report: Report;
    incident: Incident;
  } {
    const nowIso = new Date().toISOString();
    const currentCitizen =
      this.state.citizens.find((c) => c.id === (input.citizenId ?? this.state.currentCitizenId)) ??
      this.state.citizens[0];
    const ward = this.state.wards.find((w) => w.id === input.wardId) ?? this.state.wards[0];

    const reportNum = 1049 + this.state.reports.length;
    const incidentNum = 108 + this.state.incidents.length;
    const reportId = `FG-REP-2026-${reportNum}`;
    const incidentId = `INC-BLR-2026-0${incidentNum}`;

    const severity: SeverityLevel =
      input.estimatedSeverityHint ??
      (input.category === 'underpass_submersion' || input.category === 'lake_swd_breach'
        ? 'critical'
        : input.category === 'basement_flooding' || input.category === 'drain_overflow'
          ? 'high'
          : 'medium');

    const evidenceUrl =
      input.photoDataUrl ??
      buildSyntheticEvidenceSvg({
        title: input.title,
        category: input.category,
        severity,
        locationLabel: ward.name,
      });

    const evidenceItem = {
      id: this.uid('ev'),
      type: 'photo' as const,
      url: evidenceUrl,
      caption: input.photoCaption ?? `Citizen submission photo — ${input.addressLabel}`,
      capturedAt: nowIso,
      isSimulatedAsset: !input.photoDataUrl,
    };

    const report: Report = {
      id: reportId,
      citizenId: currentCitizen.id,
      citizenName: input.citizenName ?? currentCitizen.name,
      incidentId,
      category: input.category,
      title: input.title.trim(),
      description: input.description.trim(),
      wardId: ward.id,
      wardName: ward.name,
      addressLabel: input.addressLabel.trim(),
      lat: input.lat,
      lng: input.lng,
      mapX: input.mapX,
      mapY: input.mapY,
      evidence: [evidenceItem],
      voiceTranscript: input.voiceTranscript?.trim() || undefined,
      consentGiven: input.consentGiven,
      submittedAt: nowIso,
      status: 'unverified',
    };

    const exposureEstimate =
      severity === 'critical' ? 1950 : severity === 'high' ? 1320 : 780;

    // Check proximity to existing incidents to flag potential duplicate candidate in AI advisory
    const nearbyExisting = this.state.incidents.find(
      (inc) =>
        inc.status !== 'closed' &&
        inc.status !== 'rejected' &&
        Math.hypot(inc.mapX - input.mapX, inc.mapY - input.mapY) < 42
    );

    const aiAssessment: AIAssessment = {
      id: this.uid('ai'),
      incidentId,
      visionModelVersion: 'FG-Vision-Demo-v0.4',
      detectedDepthCmEstimate: null,
      depthUncertaintyCm: null,
      depthEstimationStatus: 'DEPTH_NOT_ESTIMABLE',
      depthEstimationReason: 'Physical depth (cm) cannot be measured from uncalibrated citizen images.',
      waterCoveragePct: severity === 'critical' ? 76 : severity === 'high' ? 58 : 40,
      detectedCategory: input.category,
      severityRecommendation: severity,
      confidenceScore: 0.79,
      exposureEstimateResidents: exposureEstimate,
      exposureUncertainty: Math.round(exposureEstimate * 0.2),
      criticalAssetsNearby: [`${ward.name} Feeder Road`, `${ward.zone} Ward Drain`],
      duplicateClusterId: nearbyExisting ? `DUP-${ward.wardNumber}` : undefined,
      duplicateSimilarityScore: nearbyExisting ? 0.84 : undefined,
      explanationSummary: nearbyExisting
        ? `Advisory: Report within ~180m of ${nearbyExisting.id}. Operator review advised (depth unknown).`
        : 'Advisory: Visual surface water cues detected; physical depth unknown (DEPTH_NOT_ESTIMABLE).',
      isAdvisoryOnly: true,
      evaluatedAt: nowIso,
    };

    const deptCode = CATEGORY_META[input.category].defaultDept;

    const baseIncident: Incident = {
      id: incidentId,
      title: input.title.trim(),
      summary: input.description.trim(),
      category: input.category,
      severity,
      status: 'unverified',
      wardId: ward.id,
      wardName: ward.name,
      zone: ward.zone,
      addressLabel: input.addressLabel.trim(),
      lat: input.lat,
      lng: input.lng,
      mapX: input.mapX,
      mapY: input.mapY,
      elevationMeters: ward.elevationMeters,
      linkedReportIds: [reportId],
      evidence: [evidenceItem],
      aiAssessment,
      priorityScore: computePriorityScore({
        incidentId,
        severity,
        exposureEstimateResidents: exposureEstimate,
        confidenceScore: aiAssessment.confidenceScore,
        ward,
        linkedReportCount: 1,
        weights: this.state.settings.fpiWeights,
      }),
      recommendedDepartment: deptCode,
      jurisdictionConfidence: 0.84,
      assignedTeamIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
      isDemoData: true,
    };

    const submitEvent: ResponseEvent = {
      id: this.uid('evt'),
      incidentId,
      reportId,
      timestamp: nowIso,
      actorName: report.citizenName,
      actorRole: 'Citizen',
      eventType: 'report_submitted',
      title: 'Citizen Report Submitted',
      description: `${report.id} filed from ${ward.name} (${input.addressLabel}).`,
      isPublicToCitizen: true,
    };

    const aiEvent: ResponseEvent = {
      id: this.uid('evt'),
      incidentId,
      timestamp: nowIso,
      actorName: 'FLOODGUARD AI (Advisory)',
      actorRole: 'AI Intelligence (Advisory)',
      eventType: 'ai_assessed',
      title: 'AI Advisory Assessment Ready',
      description: `Recommended ${severity.toUpperCase()} priority (FPI ${baseIncident.priorityScore.fpi}) for ${deptCode}.`,
      isPublicToCitizen: true,
    };

    const authorityNotif: Notification = {
      id: this.uid('not'),
      recipientScope: 'authority',
      category: 'dispatch_alert',
      severity,
      title: `New Citizen Report: ${ward.name}`,
      message: `${reportId} created incident ${incidentId} awaiting triage.`,
      wardId: ward.id,
      wardName: ward.name,
      incidentId,
      createdAt: nowIso,
      read: false,
      isForecastAdvisory: false,
    };

    this.state.reports = [report, ...this.state.reports];
    this.state.incidents = [baseIncident, ...this.state.incidents];
    this.state.events = [aiEvent, submitEvent, ...this.state.events];
    this.state.notifications = [authorityNotif, ...this.state.notifications];
    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName: report.citizenName,
        actorRole: 'Citizen',
        action: 'CITIZEN_REPORT_CREATED',
        targetId: incidentId,
        details: `Created ${reportId} -> ${incidentId} in ${ward.name}.`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
    return { report, incident: baseIncident };
  }

  public verifyIncident(incidentId: string, actorName: string, note?: string): void {
    const nowIso = new Date().toISOString();
    const target = this.state.incidents.find((i) => i.id === incidentId);
    if (!target) return;

    const nextStatus: IncidentStatus =
      target.status === 'unverified' ? 'verified' : target.status;

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? { ...inc, status: nextStatus, updatedAt: nowIso }
        : inc
    );
    this.syncLinkedReportsStatus(incidentId, nextStatus);

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'verified',
        title: 'Verified by Authority Operations',
        description: note?.trim() || 'Incident evidence verified and confirmed for dispatch.',
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.notifications = [
      {
        id: this.uid('not'),
        recipientScope: 'citizen',
        category: 'report_update',
        severity: target.severity,
        title: `Incident Verified (${target.wardName})`,
        message: `Your report linked to ${incidentId} has been verified by ${actorName}.`,
        wardId: target.wardId,
        wardName: target.wardName,
        incidentId,
        createdAt: nowIso,
        read: false,
        isForecastAdvisory: false,
      },
      ...this.state.notifications,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'INCIDENT_VERIFIED',
        targetId: incidentId,
        details: note?.trim() || 'Verified incident after evidence review.',
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public rejectIncident(incidentId: string, actorName: string, reason: string): void {
    if (!reason.trim()) throw new Error('Rejection reason is required.');
    const nowIso = new Date().toISOString();
    const target = this.state.incidents.find((i) => i.id === incidentId);
    if (!target) return;

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? { ...inc, status: 'rejected', rejectionReason: reason.trim(), updatedAt: nowIso }
        : inc
    );
    this.syncLinkedReportsStatus(incidentId, 'rejected');

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'rejected',
        title: 'Incident Rejected',
        description: `Reason: ${reason.trim()}`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'INCIDENT_REJECTED',
        targetId: incidentId,
        details: `Rejected with reason: ${reason.trim()}`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public mergeIncidents(primaryId: string, duplicateId: string, actorName: string): void {
    if (primaryId === duplicateId) return;
    const primary = this.state.incidents.find((i) => i.id === primaryId);
    const duplicate = this.state.incidents.find((i) => i.id === duplicateId);
    if (!primary || !duplicate) return;

    const nowIso = new Date().toISOString();
    const mergedReportIds = Array.from(
      new Set([...primary.linkedReportIds, ...duplicate.linkedReportIds])
    );
    const mergedEvidence = [...primary.evidence, ...duplicate.evidence];

    // Re-point reports from duplicate -> primary
    this.state.reports = this.state.reports.map((rep) =>
      rep.incidentId === duplicateId
        ? { ...rep, incidentId: primaryId, status: primary.status }
        : rep
    );

    const updatedPrimary = this.recomputeIncidentFPI({
      ...primary,
      linkedReportIds: mergedReportIds,
      evidence: mergedEvidence,
      mergedFromIds: [...(primary.mergedFromIds ?? []), duplicateId],
      updatedAt: nowIso,
    });

    this.state.incidents = this.state.incidents
      .map((inc) => {
        if (inc.id === primaryId) return updatedPrimary;
        if (inc.id === duplicateId) {
          return {
            ...inc,
            status: 'closed',
            closeReason: `Merged into primary incident ${primaryId}`,
            updatedAt: nowIso,
          };
        }
        return inc;
      });

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId: primaryId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'merged',
        title: `Merged Duplicate ${duplicateId}`,
        description: `Combined ${duplicate.linkedReportIds.length} report(s) and evidence into ${primaryId}.`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'INCIDENTS_MERGED',
        targetId: `${primaryId} <- ${duplicateId}`,
        details: `Merged ${duplicateId} into ${primaryId}.`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public splitIncident(
    incidentId: string,
    reportIdToSplit: string,
    actorName: string
  ): Incident | null {
    const parent = this.state.incidents.find((i) => i.id === incidentId);
    const report = this.state.reports.find((r) => r.id === reportIdToSplit);
    if (!parent || !report || parent.linkedReportIds.length < 2) return null;

    const nowIso = new Date().toISOString();
    const newIncidentId = `INC-BLR-2026-0${108 + this.state.incidents.length}`;
    const remainingIds = parent.linkedReportIds.filter((id) => id !== reportIdToSplit);

    const updatedParent = this.recomputeIncidentFPI({
      ...parent,
      linkedReportIds: remainingIds,
      updatedAt: nowIso,
    });

    const ward = this.state.wards.find((w) => w.id === report.wardId) ?? this.state.wards[0];

    const splitIncidentObj = this.recomputeIncidentFPI({
      ...parent,
      id: newIncidentId,
      title: report.title,
      summary: report.description,
      category: report.category,
      status: 'unverified',
      addressLabel: report.addressLabel,
      lat: report.lat,
      lng: report.lng,
      mapX: report.mapX,
      mapY: report.mapY,
      linkedReportIds: [report.id],
      evidence: report.evidence,
      assignedTeamIds: [],
      mergedFromIds: undefined,
      aiAssessment: {
        ...parent.aiAssessment,
        id: this.uid('ai'),
        incidentId: newIncidentId,
        duplicateClusterId: undefined,
        duplicateSimilarityScore: undefined,
        explanationSummary: `Advisory: Split from ${incidentId} for independent field triage.`,
        evaluatedAt: nowIso,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
      priorityScore: parent.priorityScore,
    });

    this.state.reports = this.state.reports.map((r) =>
      r.id === reportIdToSplit ? { ...r, incidentId: newIncidentId, status: 'unverified' } : r
    );

    this.state.incidents = [
      splitIncidentObj,
      ...this.state.incidents.map((i) => (i.id === incidentId ? updatedParent : i)),
    ];

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        reportId: reportIdToSplit,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'split',
        title: `Split Report ${reportIdToSplit}`,
        description: `Separated into independent incident ${newIncidentId}.`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'INCIDENT_SPLIT',
        targetId: `${incidentId} -> ${newIncidentId}`,
        details: `Split report ${reportIdToSplit} into ${newIncidentId} (${ward.name}).`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
    return splitIncidentObj;
  }

  public assignTeam(
    incidentId: string,
    teamId: string,
    actorName: string,
    note?: string
  ): void {
    const nowIso = new Date().toISOString();
    const incident = this.state.incidents.find((i) => i.id === incidentId);
    const team = this.state.teams.find((t) => t.id === teamId);
    if (!incident || !team) return;

    const nextStatus: IncidentStatus =
      incident.status === 'in_progress' ? 'in_progress' : 'assigned';

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? {
            ...inc,
            status: nextStatus,
            assignedTeamIds: Array.from(new Set([...inc.assignedTeamIds, teamId])),
            updatedAt: nowIso,
          }
        : inc
    );
    this.syncLinkedReportsStatus(incidentId, nextStatus);

    this.state.teams = this.state.teams.map((t) =>
      t.id === teamId
        ? {
            ...t,
            status: 'dispatched',
            activeIncidentId: incidentId,
            mapX: incident.mapX - 8,
            mapY: incident.mapY - 8,
          }
        : t
    );

    const assignment: Assignment = {
      id: this.uid('asn'),
      incidentId,
      teamId,
      departmentCode: team.departmentCode,
      assignedBy: actorName,
      assignedAt: nowIso,
      etaMinutes: 12,
      status: 'active',
      notes: note?.trim(),
    };
    this.state.assignments = [assignment, ...this.state.assignments];

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'team_assigned',
        title: `${team.name} Assigned`,
        description:
          note?.trim() ||
          `Dispatched ${team.name} (${team.vehicleId}) — Est. arrival 12 mins.`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.notifications = [
      {
        id: this.uid('not'),
        recipientScope: 'citizen',
        category: 'report_update',
        severity: incident.severity,
        title: `Response Team Dispatched (${incident.wardName})`,
        message: `${team.name} has been assigned to ${incidentId}.`,
        wardId: incident.wardId,
        wardName: incident.wardName,
        incidentId,
        createdAt: nowIso,
        read: false,
        isForecastAdvisory: false,
      },
      ...this.state.notifications,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'TEAM_ASSIGNED',
        targetId: incidentId,
        details: `Assigned ${team.name} (${team.departmentCode}).`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    actorName: string,
    note?: string
  ): void {
    const nowIso = new Date().toISOString();
    const target = this.state.incidents.find((i) => i.id === incidentId);
    if (!target) return;

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId ? { ...inc, status, updatedAt: nowIso } : inc
    );
    this.syncLinkedReportsStatus(incidentId, status);

    if (status === 'in_progress') {
      this.state.teams = this.state.teams.map((t) =>
        target.assignedTeamIds.includes(t.id) ? { ...t, status: 'on_site' } : t
      );
    } else if (status === 'resolved' || status === 'closed') {
      this.state.teams = this.state.teams.map((t) =>
        target.assignedTeamIds.includes(t.id)
          ? { ...t, status: 'available', activeIncidentId: undefined }
          : t
      );
    }

    const eventType = status === 'acknowledged' ? 'acknowledged' : 'status_changed';

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType,
        title: `Status Changed to ${status.replace('_', ' ').toUpperCase()}`,
        description: note?.trim() || `Operational status transitioned from ${target.status} to ${status}.`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.notifications = [
      {
        id: this.uid('not'),
        recipientScope: 'citizen',
        category: 'report_update',
        severity: target.severity,
        title: `Update: ${target.title}`,
        message: `Status updated to ${status.replace('_', ' ')}${note ? `: ${note}` : '.'}`,
        wardId: target.wardId,
        wardName: target.wardName,
        incidentId,
        createdAt: nowIso,
        read: false,
        isForecastAdvisory: false,
      },
      ...this.state.notifications,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'STATUS_UPDATED',
        targetId: incidentId,
        details: `${target.status} -> ${status}${note ? ` (${note})` : ''}`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public addResponseNote(
    incidentId: string,
    actorName: string,
    note: string,
    isPublicToCitizen = true
  ): void {
    if (!note.trim()) throw new Error('Response note cannot be empty.');
    const nowIso = new Date().toISOString();
    const target = this.state.incidents.find((i) => i.id === incidentId);
    if (!target) return;

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId ? { ...inc, updatedAt: nowIso } : inc
    );

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'note_added',
        title: 'Authority Operations Note',
        description: note.trim(),
        isPublicToCitizen,
      },
      ...this.state.events,
    ];

    if (isPublicToCitizen) {
      this.state.notifications = [
        {
          id: this.uid('not'),
          recipientScope: 'citizen',
          category: 'report_update',
          severity: target.severity,
          title: `Authority Note on ${target.wardName} Report`,
          message: note.trim(),
          wardId: target.wardId,
          wardName: target.wardName,
          incidentId,
          createdAt: nowIso,
          read: false,
          isForecastAdvisory: false,
        },
        ...this.state.notifications,
      ];
    }

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'RESPONSE_NOTE_ADDED',
        targetId: incidentId,
        details: note.trim(),
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public prepareComplaint(params: {
    incidentId: string;
    departmentCode: Department['code'];
    gatewayName: Complaint['gatewayName'];
    title: string;
    summary: string;
    actorName: string;
  }): Complaint {
    const nowIso = new Date().toISOString();
    const incident = this.state.incidents.find((i) => i.id === params.incidentId);
    const complaint: Complaint = {
      id: this.uid('cmp'),
      incidentId: params.incidentId,
      gatewayName: params.gatewayName,
      departmentCode: params.departmentCode,
      referenceCode: `SAH-BLR-2026-${8840 + this.state.complaints.length}`,
      title: params.title.trim(),
      summary: params.summary.trim(),
      evidenceCount: incident?.evidence.length ?? 1,
      status: 'submitted_demo',
      createdBy: params.actorName,
      createdAt: nowIso,
    };

    this.state.complaints = [complaint, ...this.state.complaints];

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId: params.incidentId,
        timestamp: nowIso,
        actorName: params.actorName,
        actorRole: 'Command Officer',
        eventType: 'complaint_prepared',
        title: `Civic Complaint Packet ${complaint.referenceCode}`,
        description: `Prepared for ${params.gatewayName} (${params.departmentCode}).`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName: params.actorName,
        actorRole: 'Command Officer',
        action: 'COMPLAINT_PREPARED',
        targetId: complaint.referenceCode,
        details: `Prepared complaint packet for ${params.incidentId} -> ${params.departmentCode}.`,
      },
      ...this.state.auditLogs,
    ];

    this.commit();
    return complaint;
  }

  public closeOrReopenIncident(
    incidentId: string,
    action: 'close' | 'reopen',
    actorName: string,
    reason: string
  ): void {
    if (!reason.trim()) throw new Error('Reason is required to close or reopen an incident.');
    const nowIso = new Date().toISOString();
    const nextStatus: IncidentStatus = action === 'close' ? 'closed' : 'verified';

    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? {
            ...inc,
            status: nextStatus,
            closeReason: action === 'close' ? reason.trim() : undefined,
            updatedAt: nowIso,
          }
        : inc
    );
    this.syncLinkedReportsStatus(incidentId, nextStatus);

    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: action === 'close' ? 'closed' : 'reopened',
        title: action === 'close' ? 'Incident Closed' : 'Incident Reopened',
        description: `Reason: ${reason.trim()}`,
        isPublicToCitizen: true,
      },
      ...this.state.events,
    ];

    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: action === 'close' ? 'INCIDENT_CLOSED' : 'INCIDENT_REOPENED',
        targetId: incidentId,
        details: reason.trim(),
      },
      ...this.state.auditLogs,
    ];

    this.commit();
  }

  public overrideJurisdiction(
    incidentId: string,
    departmentCode: Department['code'],
    actorName: string
  ): void {
    const nowIso = new Date().toISOString();
    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? { ...inc, recommendedDepartment: departmentCode, updatedAt: nowIso }
        : inc
    );
    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'JURISDICTION_OVERRIDDEN',
        targetId: incidentId,
        details: `Routed jurisdiction to ${departmentCode}.`,
      },
      ...this.state.auditLogs,
    ];
    this.commit();
  }

  public overrideSeverity(
    incidentId: string,
    severity: SeverityLevel,
    actorName: string,
    reason: string
  ): void {
    const nowIso = new Date().toISOString();
    this.state.incidents = this.state.incidents.map((inc) =>
      inc.id === incidentId
        ? this.recomputeIncidentFPI({ ...inc, severity, updatedAt: nowIso })
        : inc
    );
    this.state.events = [
      {
        id: this.uid('evt'),
        incidentId,
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        eventType: 'note_added',
        title: `Operator Severity Override -> ${severity.toUpperCase()}`,
        description: reason.trim() || 'Human-in-the-loop override of AI advisory severity.',
        isPublicToCitizen: false,
      },
      ...this.state.events,
    ];
    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName,
        actorRole: 'Command Officer',
        action: 'SEVERITY_OVERRIDDEN',
        targetId: incidentId,
        details: `Changed severity to ${severity.toUpperCase()} (${reason}).`,
      },
      ...this.state.auditLogs,
    ];
    this.commit();
  }

  public markNotificationRead(notificationId: string): void {
    this.state.notifications = this.state.notifications.map((n) =>
      n.id === notificationId ? { ...n, read: true } : n
    );
    this.commit();
  }

  public markAllNotificationsRead(): void {
    this.state.notifications = this.state.notifications.map((n) => ({ ...n, read: true }));
    this.commit();
  }

  public updateCurrentCitizen(updates: Partial<Citizen>): void {
    this.state.citizens = this.state.citizens.map((c) =>
      c.id === this.state.currentCitizenId ? { ...c, ...updates } : c
    );
    this.commit();
  }

  public updateAuthorityUser(userId: string, updates: Partial<AuthorityUser>): void {
    const nowIso = new Date().toISOString();
    this.state.authorityUsers = this.state.authorityUsers.map((u) =>
      u.id === userId ? { ...u, ...updates } : u
    );
    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName: 'Command Admin',
        actorRole: 'Command Officer',
        action: 'USER_UPDATED',
        targetId: userId,
        details: `Updated user attributes: ${JSON.stringify(updates)}`,
      },
      ...this.state.auditLogs,
    ];
    this.commit();
  }

  public addAuthorityUser(user: Omit<AuthorityUser, 'id' | 'lastActive'>): void {
    const nowIso = new Date().toISOString();
    const newUser: AuthorityUser = {
      ...user,
      id: this.uid('usr'),
      lastActive: 'Just invited (Demo)',
    };
    this.state.authorityUsers = [newUser, ...this.state.authorityUsers];
    this.state.auditLogs = [
      {
        id: this.uid('aud'),
        timestamp: nowIso,
        actorName: 'Command Admin',
        actorRole: 'Command Officer',
        action: 'USER_ADDED',
        targetId: newUser.id,
        details: `Added ${newUser.name} (${newUser.role})`,
      },
      ...this.state.auditLogs,
    ];
    this.commit();
  }

  public updateSettings(updates: Partial<SystemSettingsState>): void {
    const nextSettings = { ...this.state.settings, ...updates };
    this.state.settings = nextSettings;
    if (updates.fpiWeights) {
      this.state.incidents = this.state.incidents.map((inc) => this.recomputeIncidentFPI(inc));
    }
    this.commit();
  }

  public resetDemoData(): void {
    this.state = createInitialSeed();
    this.commit();
  }
}

export const floodGuardService: IFloodGuardService = new MockFloodGuardService();
