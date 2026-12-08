import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';
import type {
  Assignment,
  AuditLogEntry,
  AuthorityUser,
  Citizen,
  Complaint,
  DataSourceStatus,
  Department,
  FloodGuardStoreSnapshot,
  HistoricalHotspot,
  Incident,
  LanguageCode,
  Notification,
  Report,
  ResponseEvent,
  ResponseTeam,
  SubmitCitizenReportInput,
  SystemSettingsState,
  Ward,
} from '../types';
import { createInitialSeed } from '../data/initialSeed';
import { buildSyntheticEvidenceSvg, DEFAULT_FPI_WEIGHTS } from '../engine/priorityEngine';
import { ApiClient, type StoredAuthSession } from './apiClient';

type Listener = (snapshot: FloodGuardStoreSnapshot) => void;

const BACKEND_TO_UI_STATUS: Record<string, IncidentStatus> = {
  REPORTED: 'unverified',
  UNDER_REVIEW: 'acknowledged',
  VERIFIED: 'verified',
  ASSIGNED: 'assigned',
  RESPONSE_IN_PROGRESS: 'in_progress',
  RESOLVED: 'resolved',
  CLOSED: 'closed',
  REJECTED: 'rejected',
  REOPENED: 'verified',
};

const UI_TO_BACKEND_STATUS: Record<IncidentStatus, string> = {
  unverified: 'REPORTED',
  acknowledged: 'UNDER_REVIEW',
  verified: 'VERIFIED',
  assigned: 'ASSIGNED',
  in_progress: 'RESPONSE_IN_PROGRESS',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
  rejected: 'REJECTED',
};

export class ApiFloodGuardService {
  private client: ApiClient;
  private state: FloodGuardStoreSnapshot;
  private listeners = new Set<Listener>();
  private ws: WebSocket | null = null;
  private wsRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private wsRetryAttempts = 0;
  private seenWsEvents = new Set<string>();
  private shouldKeepWs = false;
  private lastError: string | null = null;

  constructor(baseUrl: string, storagePrefix: string) {
    this.client = new ApiClient({ baseUrl, storagePrefix });
    // Start with empty structural shell until backend hydrates
    const baseline = createInitialSeed();
    this.state = {
      ...baseline,
      reports: [],
      incidents: [],
      assignments: [],
      complaints: [],
      events: [],
      notifications: [],
      auditLogs: [],
    };
  }

  public getSnapshot(): FloodGuardStoreSnapshot {
    return this.state;
  }

  public getSession(): StoredAuthSession | null {
    return this.client.getSession();
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.state = { ...this.state, lastUpdatedAt: new Date().toISOString() };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public async login(email: string, password: string): Promise<StoredAuthSession> {
    const res = await this.client.request<{
      access_token: string;
      refresh_token: string;
      user: StoredAuthSession['user'];
    }>('/api/v1/auth/login', {
      method: 'POST',
      auth: false,
      body: { email, password },
    });
    const session: StoredAuthSession = {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      user: res.user,
    };
    this.client.setSession(session);
    await this.refreshAll();
    this.connectWebSocket();
    return session;
  }

  public async register(params: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    preferredLanguage?: LanguageCode;
  }): Promise<StoredAuthSession> {
    const res = await this.client.request<{
      access_token: string;
      refresh_token: string;
      user: StoredAuthSession['user'];
    }>('/api/v1/auth/register', {
      method: 'POST',
      auth: false,
      body: {
        email: params.email,
        password: params.password,
        full_name: params.fullName,
        phone: params.phone,
        preferred_language: params.preferredLanguage ?? 'en',
        consent_given: true,
      },
    });
    const session: StoredAuthSession = {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      user: res.user,
    };
    this.client.setSession(session);
    await this.refreshAll();
    this.connectWebSocket();
    return session;
  }

  public async continueAsGuest(
    fullName = 'Guest Citizen',
    preferredLanguage: LanguageCode = 'en'
  ): Promise<StoredAuthSession> {
    const res = await this.client.request<{
      access_token: string;
      refresh_token: string;
      user: StoredAuthSession['user'];
    }>('/api/v1/auth/guest', {
      method: 'POST',
      auth: false,
      body: { full_name: fullName, preferred_language: preferredLanguage },
    });
    const session: StoredAuthSession = {
      accessToken: res.access_token,
      refreshToken: res.refresh_token,
      user: res.user,
    };
    this.client.setSession(session);
    await this.refreshAll();
    this.connectWebSocket();
    return session;
  }

  public async logout(): Promise<void> {
    this.disconnectWebSocket();
    const session = this.client.getSession();
    if (session) {
      try {
        await this.client.request('/api/v1/auth/logout', {
          method: 'POST',
          body: { refresh_token: session.refreshToken },
        });
      } catch {
        // Clear locally regardless
      }
    }
    this.client.setSession(null);
  }

  public connectWebSocket(): void {
    const session = this.client.getSession();
    if (!session || typeof WebSocket === 'undefined') return;
    this.shouldKeepWs = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const ws = new WebSocket(this.client.getWebSocketUrl());
      this.ws = ws;

      ws.onopen = () => {
        const wasReconnect = this.wsRetryAttempts > 0;
        this.wsRetryAttempts = 0;
        if (wasReconnect) {
          // Recover any updates missed while disconnected
          void this.refreshAll();
        }
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data as string) as { event_id?: string; type?: string };
          if (msg.event_id) {
            if (this.seenWsEvents.has(msg.event_id)) return;
            this.seenWsEvents.add(msg.event_id);
          }
          if (msg.type && msg.type !== 'connection.established' && msg.type !== 'pong') {
            void this.refreshAll();
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        this.ws = null;
        if (this.shouldKeepWs && this.client.getSession()) {
          this.wsRetryAttempts += 1;
          const delay = Math.min(15000, 1000 * 2 ** Math.min(4, this.wsRetryAttempts));
          this.wsRetryTimer = setTimeout(() => this.connectWebSocket(), delay);
        }
      };
    } catch {
      // Fallback safely
    }
  }

  public disconnectWebSocket(): void {
    this.shouldKeepWs = false;
    if (this.wsRetryTimer) {
      clearTimeout(this.wsRetryTimer);
      this.wsRetryTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  public async refreshAll(): Promise<void> {
    const session = this.client.getSession();
    const isAuthority =
      session?.user.role === 'OPERATOR' ||
      session?.user.role === 'ADMIN' ||
      session?.user.role === 'RESPONDER';

    try {
      const [wardsRaw, deptsRaw, hotspotsRaw, dsRaw, incidentsRes, notifsRaw, eventsRaw] =
        await Promise.all([
          this.client.request<any[]>('/api/v1/wards', { auth: false }),
          this.client.request<any[]>('/api/v1/departments', { auth: false }),
          this.client.request<any[]>('/api/v1/analytics/hotspots', { auth: false }),
          this.client.request<any[]>('/api/v1/analytics/data-sources', { auth: false }),
          this.client.request<{ items: any[] }>('/api/v1/incidents?limit=200'),
          this.client.request<any[]>('/api/v1/notifications'),
          this.client.request<any[]>('/api/v1/analytics/events'),
        ]);

      let reportsRaw: any[] = [];
      let teamsRaw: any[] = [];
      let assignmentsRaw: any[] = [];
      let complaintsRaw: any[] = [];
      let usersRaw: any[] = [];
      let auditRaw: any[] = [];

      if (session) {
        const repRes = await this.client.request<{ items: any[] }>(
          isAuthority ? '/api/v1/reports?limit=200' : '/api/v1/reports/mine?limit=200'
        );
        reportsRaw = repRes.items;
      }

      if (isAuthority) {
        [teamsRaw, assignmentsRaw, complaintsRaw, usersRaw, auditRaw] = await Promise.all([
          this.client.request<any[]>('/api/v1/teams'),
          this.client.request<any[]>('/api/v1/assignments'),
          session.user.role === 'OPERATOR' || session.user.role === 'ADMIN'
            ? this.client.request<any[]>('/api/v1/complaints')
            : Promise.resolve([]),
          session.user.role === 'OPERATOR' || session.user.role === 'ADMIN'
            ? this.client.request<any[]>('/api/v1/users')
            : Promise.resolve([]),
          session.user.role === 'OPERATOR' || session.user.role === 'ADMIN'
            ? this.client.request<any[]>('/api/v1/audit')
            : Promise.resolve([]),
        ]);
      }

      const wards: Ward[] = wardsRaw.map((w) => ({
        id: w.id,
        name: w.name,
        zone: w.zone,
        wardNumber: w.ward_number,
        populationEstimate: w.population_estimate,
        vulnerabilityIndex: w.vulnerability_index,
        drainageBottleneckScore: w.drainage_bottleneck_score,
        centerLat: w.latitude,
        centerLng: w.longitude,
        mapX: w.map_x,
        mapY: w.map_y,
        elevationMeters: w.elevation_meters,
        slaTargetMinutes: w.sla_target_minutes,
      }));

      const departments: Department[] = deptsRaw.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        shortName: d.short_name,
        responsibilities: d.responsibilities,
        slaMinutes: d.sla_minutes,
      }));

      const hotspots: HistoricalHotspot[] = hotspotsRaw.map((h) => ({
        id: h.id,
        name: h.name,
        wardId: h.ward_id,
        wardName: h.ward_name,
        mapX: h.map_x,
        mapY: h.map_y,
        eventsLast5Years: h.events_last_5_years,
        avgPeakDepthCm: h.avg_peak_depth_cm,
        primaryCause: h.primary_cause,
        recommendedMitigation: h.recommended_mitigation,
        riskTier: h.risk_tier,
      }));

      const dataSources: DataSourceStatus[] = dsRaw.map((d) => ({
        id: d.id,
        name: d.name,
        provider: d.provider,
        category: d.category,
        connectionState: d.connection_state,
        lastSyncLabel: d.last_sync_label,
        coverageNote: d.coverage_note,
        honestyDisclosure: d.honesty_disclosure,
      }));

      const incidents: Incident[] = incidentsRes.items.map((i) => ({
        id: i.id,
        title: i.title,
        summary: i.summary,
        category: i.category,
        severity: i.severity,
        status: BACKEND_TO_UI_STATUS[i.status] ?? 'unverified',
        wardId: i.ward_id,
        wardName: i.ward_name,
        zone: i.zone,
        addressLabel: i.address_label,
        lat: i.latitude,
        lng: i.longitude,
        mapX: i.map_x,
        mapY: i.map_y,
        elevationMeters: i.elevation_meters,
        linkedReportIds: i.linked_report_ids ?? [],
        evidence: (i.evidence ?? []).map((ev: any) => ({
          id: ev.id,
          type: ev.type,
          url:
            ev.url && ev.url.startsWith('/api/')
              ? `${this.client.getBaseUrl()}${ev.url}`
              : ev.url ||
                buildSyntheticEvidenceSvg({
                  title: i.title,
                  category: i.category,
                  severity: i.severity,
                  locationLabel: i.ward_name,
                }),
          caption: ev.caption,
          transcript: ev.transcript,
          capturedAt: ev.captured_at,
          isSimulatedAsset: ev.is_simulated_asset,
        })),
        aiAssessment: {
          id: i.ai_assessment?.id ?? `ai-${i.id}`,
          incidentId: i.id,
          visionModelVersion: i.ai_assessment?.vision_model_version ?? 'FG-Advisory-v0.4',
          detectedDepthCmEstimate: i.ai_assessment?.detected_depth_cm_estimate ?? 30,
          depthUncertaintyCm: i.ai_assessment?.depth_uncertainty_cm ?? 10,
          waterCoveragePct: i.ai_assessment?.water_coverage_pct ?? 50,
          detectedCategory: i.ai_assessment?.detected_category ?? i.category,
          severityRecommendation: i.ai_assessment?.severity_recommendation ?? i.severity,
          confidenceScore: i.ai_assessment?.confidence_score ?? 0.78,
          exposureEstimateResidents: i.ai_assessment?.exposure_range_max ?? 1200,
          exposureUncertainty: Math.round(
            ((i.ai_assessment?.exposure_range_max ?? 1200) -
              (i.ai_assessment?.exposure_range_min ?? 600)) /
              2
          ),
          criticalAssetsNearby: i.ai_assessment?.critical_assets_nearby ?? [],
          duplicateClusterId: i.ai_assessment?.duplicate_cluster_id,
          duplicateSimilarityScore: i.ai_assessment?.duplicate_similarity_score,
          explanationSummary:
            i.ai_assessment?.explanation_summary ??
            'AI ADVISORY ONLY: Operator review required.',
          isAdvisoryOnly: true,
          evaluatedAt: i.ai_assessment?.evaluated_at ?? i.created_at,
        },
        priorityScore: {
          incidentId: i.id,
          fpi: i.priority_score?.fpi ?? 60,
          rankBand: i.priority_score?.rank_band ?? 'P3-Scheduled',
          factors: i.priority_score?.factors ?? [],
          computedAt: i.priority_score?.computed_at ?? i.updated_at,
        },
        recommendedDepartment: i.recommended_department_code,
        jurisdictionConfidence: i.jurisdiction_confidence ?? 0.8,
        assignedTeamIds: i.assigned_team_ids ?? [],
        rejectionReason: i.rejection_reason,
        closeReason: i.close_reason,
        createdAt: i.created_at,
        updatedAt: i.updated_at,
        isDemoData: true,
      }));

      const reports: Report[] = reportsRaw.map((r) => ({
        id: r.id,
        citizenId: r.reporter_user_id ?? session?.user.id ?? 'cit-api',
        citizenName: r.reporter_display_name,
        incidentId: r.incident_id ?? '',
        category: r.category,
        title: r.title,
        description: r.description,
        wardId: r.ward_id ?? wards[0]?.id ?? '',
        wardName: r.ward_name,
        addressLabel: r.address_label,
        lat: r.latitude,
        lng: r.longitude,
        mapX: r.map_x,
        mapY: r.map_y,
        evidence: (r.evidence ?? []).map((ev: any) => ({
          id: ev.id,
          type: ev.type,
          url:
            ev.url && ev.url.startsWith('/api/')
              ? `${this.client.getBaseUrl()}${ev.url}`
              : ev.url ||
                buildSyntheticEvidenceSvg({
                  title: r.title,
                  category: r.category,
                  severity: 'high',
                  locationLabel: r.ward_name,
                }),
          caption: ev.caption,
          capturedAt: ev.captured_at,
          isSimulatedAsset: ev.is_simulated_asset,
        })),
        voiceTranscript: r.voice_transcript,
        consentGiven: r.consent_given,
        submittedAt: r.reported_at,
        status: BACKEND_TO_UI_STATUS[r.status] ?? 'unverified',
      }));

      const teams: ResponseTeam[] = teamsRaw.map((t) => ({
        id: t.id,
        name: t.name,
        departmentId: t.department_id,
        departmentCode: t.department_code,
        vehicleId: t.vehicle_id,
        crewSize: t.crew_size,
        equipment: t.equipment ?? [],
        baseWardId: t.base_ward_id ?? '',
        status: t.status,
        activeIncidentId: t.active_incident_id,
        mapX: t.map_x,
        mapY: t.map_y,
      }));

      const assignments: Assignment[] = assignmentsRaw.map((a) => ({
        id: a.id,
        incidentId: a.incident_id,
        teamId: a.team_id,
        departmentCode: a.department_code,
        assignedBy: a.assigned_by_name,
        assignedAt: a.assigned_at,
        etaMinutes: a.eta_minutes,
        status: a.status,
        notes: a.notes,
      }));

      const complaints: Complaint[] = complaintsRaw.map((c) => ({
        id: c.id,
        incidentId: c.incident_id,
        gatewayName: 'BBMP Sahaya 2.0 (Demo)',
        departmentCode: c.department_code,
        referenceCode: c.package_reference,
        title: c.title,
        summary: c.summary,
        evidenceCount: c.evidence_count,
        status: 'draft',
        createdBy: c.created_by_name,
        createdAt: c.created_at,
      }));

      const events: ResponseEvent[] = eventsRaw.map((e) => ({
        id: e.id,
        incidentId: e.incident_id,
        reportId: e.report_id,
        timestamp: e.timestamp,
        actorName: e.actor_name,
        actorRole: e.actor_role,
        eventType: e.event_type,
        title: e.title,
        description: e.description,
        isPublicToCitizen: e.is_public_to_citizen,
      }));

      const notifications: Notification[] = notifsRaw.map((n) => ({
        id: n.id,
        recipientScope: n.recipient_scope,
        category: n.category,
        severity: n.severity,
        title: n.title,
        message: n.message,
        wardId: n.ward_id,
        incidentId: n.incident_id,
        createdAt: n.created_at,
        read: n.read,
        isForecastAdvisory: n.is_forecast_advisory,
      }));

      const authorityUsers: AuthorityUser[] = usersRaw
        .filter((u) => u.role !== 'CITIZEN')
        .map((u) => ({
          id: u.id,
          name: u.full_name,
          email: u.email,
          role:
            u.role === 'ADMIN'
              ? 'Command Officer'
              : u.role === 'OPERATOR'
                ? 'Ward Engineer'
                : 'Dispatch Lead',
          department: 'Bengaluru Flood Command',
          assignedZones: u.assigned_zones ?? ['All Zones'],
          active: u.is_active,
          lastActive: 'Backend Persisted',
        }));

      const auditLogs: AuditLogEntry[] = auditRaw.map((a) => ({
        id: a.id,
        timestamp: a.timestamp,
        actorName: a.actor_name,
        actorRole: a.actor_role,
        action: a.action,
        targetId: a.target_id,
        details: a.details,
      }));

      const currentCitizen: Citizen = session
        ? {
            id: session.user.id,
            name: session.user.full_name,
            phone: session.user.phone ?? '',
            email: session.user.email,
            wardId: session.user.ward_id ?? wards[1]?.id ?? wards[0]?.id ?? '',
            preferredLanguage: session.user.preferred_language ?? 'en',
            isGuest: session.user.is_guest,
            verifiedReporter: !session.user.is_guest,
            joinedAt: new Date().toISOString(),
          }
        : this.state.citizens[0];

      this.state = {
        citizens: [currentCitizen],
        currentCitizenId: currentCitizen.id,
        reports,
        incidents,
        wards,
        departments,
        teams,
        assignments,
        complaints,
        events,
        notifications,
        hotspots,
        dataSources,
        authorityUsers,
        auditLogs,
        settings: this.state.settings ?? {
          demoScenarioMode: 'heavy_rain_burst',
          simulatedRainfallMmHr: 54,
          autoClusterDuplicates: true,
          fpiWeights: DEFAULT_FPI_WEIGHTS,
          requireTwoStepClosure: false,
        },
        lastUpdatedAt: new Date().toISOString(),
      };
      this.lastError = null;
      this.emit();
    } catch (err: any) {
      this.lastError = err?.message ?? 'Failed to sync with backend API.';
    }
  }

  public async submitCitizenReport(input: SubmitCitizenReportInput): Promise<{ reportId: string; incidentId: string }> {
    const res = await this.client.request<{ id: string; incident_id: string }>('/api/v1/reports', {
      method: 'POST',
      body: {
        category: input.category,
        title: input.title,
        description: input.description,
        ward_id: input.wardId || undefined,
        address_label: input.addressLabel,
        latitude: input.lat,
        longitude: input.lng,
        map_x: input.mapX,
        map_y: input.mapY,
        voice_transcript: input.voiceTranscript,
        inline_photo_data_uri: input.photoDataUrl,
        photo_caption: input.photoCaption,
        estimated_severity_hint: input.estimatedSeverityHint,
        consent_given: input.consentGiven,
      },
    });
    await this.refreshAll();
    return { reportId: res.id, incidentId: res.incident_id };
  }

  public async verifyIncident(incidentId: string, note?: string): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}/review`, {
      method: 'POST',
      body: { decision: 'verify', reason: note },
    });
    await this.refreshAll();
  }

  public async rejectIncident(incidentId: string, reason: string): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}/review`, {
      method: 'POST',
      body: { decision: 'reject', reason },
    });
    await this.refreshAll();
  }

  public async mergeIncidents(primaryId: string, duplicateId: string): Promise<void> {
    await this.client.request(`/api/v1/incidents/${primaryId}/merge`, {
      method: 'POST',
      body: { duplicate_incident_id: duplicateId },
    });
    await this.refreshAll();
  }

  public async splitIncident(incidentId: string, reportIdToSplit: string): Promise<string | null> {
    const created = await this.client.request<{ id: string }>(
      `/api/v1/incidents/${incidentId}/split`,
      {
        method: 'POST',
        body: { report_id: reportIdToSplit },
      }
    );
    await this.refreshAll();
    return created.id;
  }

  public async assignTeam(incidentId: string, teamId: string, note?: string): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}/assign`, {
      method: 'POST',
      body: { team_id: teamId, notes: note },
    });
    await this.refreshAll();
  }

  public async updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    note?: string
  ): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}`, {
      method: 'PATCH',
      body: { status: UI_TO_BACKEND_STATUS[status] ?? 'UNDER_REVIEW', note },
    });
    await this.refreshAll();
  }

  public async addResponseNote(
    incidentId: string,
    note: string,
    isPublicToCitizen = true
  ): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}/events`, {
      method: 'POST',
      body: {
        event_type: 'note_added',
        title: 'Authority Operations Note',
        description: note,
        is_public_to_citizen: isPublicToCitizen,
      },
    });
    await this.refreshAll();
  }

  public async prepareComplaint(params: {
    incidentId: string;
    departmentCode: Department['code'];
    title: string;
    summary: string;
  }): Promise<void> {
    await this.client.request('/api/v1/complaints/prepare', {
      method: 'POST',
      body: {
        incident_id: params.incidentId,
        department_code: params.departmentCode,
        gateway_name: 'BBMP Sahaaya (Not Connected)',
        title: params.title,
        summary: params.summary,
      },
    });
    await this.refreshAll();
  }

  public async closeOrReopenIncident(
    incidentId: string,
    action: 'close' | 'reopen',
    reason: string
  ): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}/${action}`, {
      method: 'POST',
      body: { reason },
    });
    await this.refreshAll();
  }

  public async overrideJurisdiction(
    incidentId: string,
    departmentCode: Department['code']
  ): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}`, {
      method: 'PATCH',
      body: { recommended_department_code: departmentCode },
    });
    await this.refreshAll();
  }

  public async overrideSeverity(
    incidentId: string,
    severity: SeverityLevel,
    reason: string
  ): Promise<void> {
    await this.client.request(`/api/v1/incidents/${incidentId}`, {
      method: 'PATCH',
      body: { severity, note: reason },
    });
    await this.refreshAll();
  }

  public async markNotificationRead(notificationId: string): Promise<void> {
    await this.client.request(`/api/v1/notifications/${notificationId}/read`, { method: 'POST' });
    await this.refreshAll();
  }

  public async markAllNotificationsRead(): Promise<void> {
    await this.client.request('/api/v1/notifications/read-all', { method: 'POST' });
    await this.refreshAll();
  }

  public async updateCurrentCitizen(updates: Partial<Citizen>): Promise<void> {
    await this.client.request('/api/v1/users/me', {
      method: 'PATCH',
      body: {
        full_name: updates.name,
        phone: updates.phone,
        ward_id: updates.wardId || undefined,
        preferred_language: updates.preferredLanguage,
      },
    });
    await this.refreshAll();
  }

  public async updateAuthorityUser(
    userId: string,
    updates: { role?: string; active?: boolean }
  ): Promise<void> {
    await this.client.request(`/api/v1/users/${userId}`, {
      method: 'PATCH',
      body: {
        role: updates.role,
        is_active: updates.active,
      },
    });
    await this.refreshAll();
  }

  public updateSettings(updates: Partial<SystemSettingsState>): void {
    this.state = {
      ...this.state,
      settings: { ...this.state.settings, ...updates },
    };
    this.emit();
  }
}
