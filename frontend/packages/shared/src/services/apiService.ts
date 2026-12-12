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
import { ApiClient, type StoredAuthSession, type SyncStorageAdapter } from './apiClient';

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
  private wsPingTimer: ReturnType<typeof setInterval> | null = null;
  private wsRetryAttempts = 0;
  private seenWsEvents = new Set<string>();
  private shouldKeepWs = false;
  private lastError: string | null = null;
  private inflightRefresh: Promise<void> | null = null;

  constructor(baseUrl: string, storagePrefix: string, storage?: SyncStorageAdapter) {
    this.client = new ApiClient({ baseUrl, storagePrefix, storage });
    // Start with persisted session user seeded while backend hydrates
    this.state = this.buildEmptySnapshot();
  }

  private buildEmptySnapshot(): FloodGuardStoreSnapshot {
    const baseline = createInitialSeed();
    const sessionUser = this.client.getSession()?.user;
    const seededCitizen: Citizen[] = sessionUser
      ? [
          {
            id: sessionUser.id,
            name: sessionUser.full_name,
            phone: sessionUser.phone ?? '',
            email: sessionUser.email,
            wardId: sessionUser.ward_id ?? baseline.wards[1]?.id ?? baseline.wards[0]?.id ?? '',
            preferredLanguage: sessionUser.preferred_language ?? 'en',
            isGuest: sessionUser.is_guest,
            verifiedReporter: !sessionUser.is_guest,
            joinedAt: new Date().toISOString(),
          },
        ]
      : [];
    return {
      ...baseline,
      citizens: seededCitizen,
      currentCitizenId: seededCitizen[0]?.id ?? '',
      reports: [],
      incidents: [],
      assignments: [],
      complaints: [],
      events: [],
      notifications: [],
      authorityUsers: [],
      auditLogs: [],
    };
  }

  public onSessionExpired(listener: () => void): () => void {
    return this.client.onSessionExpired(listener);
  }

  public getSnapshot(): FloodGuardStoreSnapshot {
    return this.state;
  }

  public getBaseUrl(): string {
    return this.client.getBaseUrl();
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
    this.lastError = null;
    this.seenWsEvents.clear();
    this.state = this.buildEmptySnapshot();
    this.emit();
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
        if (this.wsPingTimer) clearInterval(this.wsPingTimer);
        this.wsPingTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            try {
              this.ws.send('ping');
            } catch {
              // Ignore
            }
          }
        }, 25000);
        if (wasReconnect) {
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

      ws.onerror = () => {
        // Closed handler handles exponential reconnect cleanly
      };

      ws.onclose = async (evt) => {
        this.ws = null;
        if (this.wsPingTimer) {
          clearInterval(this.wsPingTimer);
          this.wsPingTimer = null;
        }
        if (!this.shouldKeepWs || !this.client.getSession()) return;

        // If rejected due to expired/invalid policy token (1008), try refresh once before reconnecting
        if (evt.code === 1008) {
          const refreshed = await this.client.ensureFreshSession();
          if (!refreshed) {
            this.shouldKeepWs = false;
            return;
          }
        }
        this.wsRetryAttempts += 1;
        const jitter = Math.floor(Math.random() * 500);
        const delay = Math.min(15000, 1000 * 2 ** Math.min(4, this.wsRetryAttempts) + jitter);
        this.wsRetryTimer = setTimeout(() => this.connectWebSocket(), delay);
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
    if (this.wsPingTimer) {
      clearInterval(this.wsPingTimer);
      this.wsPingTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  public async refreshAll(): Promise<void> {
    if (this.inflightRefresh) {
      return this.inflightRefresh;
    }
    this.inflightRefresh = this._performRefreshAll().finally(() => {
      this.inflightRefresh = null;
    });
    return this.inflightRefresh;
  }

  private async _performRefreshAll(): Promise<void> {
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
        code: d.code,
        name: d.name,
        provider: d.provider,
        category: d.category,
        sourceUrl: d.source_url,
        apiEndpoint: d.api_endpoint,
        licence: d.licence,
        accessMethod: d.access_method,
        connectionState: d.connection_state,
        lastSyncLabel: d.last_sync_label,
        lastSuccessfulSyncAt: d.last_successful_sync_at,
        lastAttemptedSyncAt: d.last_attempted_sync_at,
        dataFreshness: d.data_freshness,
        coverageNote: d.coverage_note,
        honestyDisclosure: d.honesty_disclosure,
        errorDetails: d.error_details,
        isEnabled: d.is_enabled ?? true,
      }));

      const incidents: Incident[] = incidentsRes.items.map((i) => ({
        id: i.id,
        referenceCode: i.reference_code,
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
          detectedDepthCmEstimate: i.ai_assessment?.detected_depth_cm_estimate ?? null,
          depthUncertaintyCm: i.ai_assessment?.depth_uncertainty_cm ?? null,
          depthEstimationStatus: i.ai_assessment?.depth_estimation_status ?? 'DEPTH_NOT_ESTIMABLE',
          depthEstimationReason:
            i.ai_assessment?.depth_estimation_reason ??
            'Physical flood depth (cm) cannot be measured from uncalibrated 2D citizen photographs.',
          waterCoveragePct: i.ai_assessment?.water_coverage_pct ?? 50,
          detectedCategory: i.ai_assessment?.detected_category ?? i.category,
          severityRecommendation: i.ai_assessment?.severity_recommendation ?? i.severity,
          confidenceScore: i.ai_assessment?.confidence_score ?? 0.78,
          exposureEstimateResidents: Math.round(
            ((i.ai_assessment?.exposure_range_min ?? 0) + (i.ai_assessment?.exposure_range_max ?? 0)) / 2
          ),
          exposureUncertainty: Math.round(
            ((i.ai_assessment?.exposure_range_max ?? 0) -
              (i.ai_assessment?.exposure_range_min ?? 0)) /
            2
          ),
          criticalAssetsNearby: i.ai_assessment?.critical_assets_nearby ?? [],
          duplicateClusterId: i.ai_assessment?.duplicate_cluster_id,
          duplicateSimilarityScore: i.ai_assessment?.duplicate_similarity_score,
          explanationSummary:
            i.ai_assessment?.explanation_summary ??
            'AI ADVISORY ONLY: Operator review required.',
          isAdvisoryOnly: true,
          processingStatus: i.ai_assessment?.processing_status,
          inferenceLatencyMs: i.ai_assessment?.inference_latency_ms,
          quality: i.ai_assessment?.quality,
          objectsDetected: i.ai_assessment?.objects_detected,
          segmentation: i.ai_assessment?.segmentation,
          limitations: i.ai_assessment?.limitations,
          evidenceProvenance: i.ai_assessment?.evidence_provenance,
          evaluatedAt: i.ai_assessment?.evaluated_at ?? i.created_at,
        },
        priorityScore: {
          incidentId: i.id,
          fpi: i.priority_score?.fpi ?? 60,
          rankBand: i.priority_score?.rank_band ?? 'P3-Scheduled',
          factors: i.priority_score?.factors ?? [],
          emergencyOverrideApplied: i.priority_score?.emergency_override_applied ?? false,
          weightsDisclaimer: i.priority_score?.weights_disclaimer,
          computedAt: i.priority_score?.computed_at ?? i.updated_at,
        },
        recommendedDepartment: i.recommended_department_code,
        jurisdictionConfidence: i.jurisdiction_confidence ?? 0.8,
        assignedTeamIds: i.assigned_team_ids ?? [],
        assignedTeamNames: i.assigned_team_names ?? [],
        rejectionReason: i.rejection_reason,
        closeReason: i.close_reason,
        createdAt: i.created_at,
        updatedAt: i.updated_at,
        isDemoData: true,
      }));

      const reports: Report[] = reportsRaw.map((r) => ({
        id: r.id,
        referenceCode: r.reference_code,
        citizenId: r.reporter_user_id ?? session?.user.id ?? 'cit-api',
        citizenName: r.reporter_display_name,
        incidentId: r.incident_id ?? '',
        incidentReferenceCode: r.incident_reference_code,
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
        clientCapturedAt: r.client_captured_at ?? undefined,
        originalObservationAt: r.original_observation_at ?? r.client_captured_at ?? r.reported_at,
        observationFreshnessStatus: r.observation_freshness_status ?? (r.is_delayed_offline_submission ? 'DELAYED_OFFLINE_EVIDENCE' : 'LIVE_SUBMISSION'),
        isDelayedOfflineSubmission: Boolean(r.is_delayed_offline_submission),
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
        gatewayName: c.gateway_name || 'BBMP Sahaya 2.0 (Demo)',
        departmentCode: c.department_code,
        referenceCode: c.package_reference,
        externalReferenceId: c.external_reference_id,
        integrationStatus: c.integration_status,
        submissionMode: c.submission_mode,
        submittedAt: c.submitted_at,
        failureReason: c.failure_reason,
        payloadSnapshot: c.payload_snapshot,
        title: c.title,
        summary: c.summary,
        evidenceCount: c.evidence_count,
        status: c.status || 'PREPARED',
        createdBy: c.created_by_name,
        createdAt: c.created_at,
      }));

      const events: ResponseEvent[] = eventsRaw.map((e) => ({
        id: e.id,
        incidentId: e.incident_id,
        incidentReferenceCode: e.incident_reference_code,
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
        wardName: n.ward_name,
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
          roleCode: u.role,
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
      this.emit();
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
        idempotency_key: input.idempotencyKey,
        location_accuracy_meters: input.locationAccuracyMeters,
        capture_source: input.captureSource ?? (input.photoDataUrl ? 'gallery_import' : 'no_media'),
        client_captured_at: input.clientCapturedAt,
        is_delayed_offline_submission: input.isDelayedOfflineSubmission ?? false,
        local_queue_id: input.localQueueId,
        user_reconfirmed: input.userReconfirmed ?? false,
        original_kb: input.originalKb,
        compressed_kb: input.compressedKb,
        cluster_proximal: input.clusterProximal ?? false,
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
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let resolvedWardId = updates.wardId;
    if (resolvedWardId && !uuidPattern.test(resolvedWardId)) {
      const numSuffix = resolvedWardId.replace(/^ward-/i, '');
      const matched = this.state.wards.find(
        (w) => w.id === resolvedWardId || String(w.wardNumber) === numSuffix
      );
      resolvedWardId = matched && uuidPattern.test(matched.id) ? matched.id : undefined;
    }
    const updatedUser = await this.client.request<StoredAuthSession['user']>('/api/v1/users/me', {
      method: 'PATCH',
      body: {
        full_name: updates.name,
        phone: updates.phone,
        ward_id: resolvedWardId || undefined,
        preferred_language: updates.preferredLanguage,
      },
    });
    const currentSession = this.client.getSession();
    if (currentSession && updatedUser) {
      this.client.setSession({
        ...currentSession,
        user: {
          ...currentSession.user,
          ...updatedUser,
        },
      });
    }
    await this.refreshAll();
  }

  public async updateAuthorityUser(
    userId: string,
    updates: { role?: string; roleCode?: string; active?: boolean }
  ): Promise<void> {
    const labelToCode: Record<string, string> = {
      'Command Officer': 'ADMIN',
      'Ward Engineer': 'OPERATOR',
      'Dispatch Lead': 'RESPONDER',
      'Read-Only Analyst': 'RESPONDER',
    };
    const resolvedRole = updates.roleCode || (updates.role ? labelToCode[updates.role] ?? updates.role : undefined);
    await this.client.request(`/api/v1/users/${userId}`, {
      method: 'PATCH',
      body: {
        role: resolvedRole,
        is_active: updates.active,
      },
    });
    await this.refreshAll();
  }

  public async deleteMyData(): Promise<void> {
    await this.client.request('/api/v1/users/me/data', { method: 'DELETE' });
    await this.logout();
  }

  public async getPendingDuplicates(): Promise<any> {
    return this.client.request<any>('/api/v1/intelligence/duplicates');
  }

  public async getSignedMediaUrl(mediaId: string): Promise<string | null> {
    const res = await this.client.request<{ signed_path?: string; url?: string }>(
      `/api/v1/media/${mediaId}/signed-url`
    );
    const rel = res?.signed_path || res?.url;
    if (!rel) return null;
    return rel.startsWith('http') ? rel : `${this.client.getBaseUrl()}${rel}`;
  }

  public async resetDemoData(): Promise<void> {
    await this.client.request('/api/v1/analytics/reset-demo', { method: 'POST' });
    await this.refreshAll();
  }

  public updateSettings(updates: Partial<SystemSettingsState>): void {
    this.state = {
      ...this.state,
      settings: { ...this.state.settings, ...updates },
    };
    this.emit();
  }

  public async analyzeReport(reportId: string): Promise<any> {
    const res = await this.client.request<any>(
      `/api/v1/intelligence/reports/${reportId}/analyze`,
      { method: 'POST' }
    );
    await this.refreshAll();
    return res;
  }

  public async getReportIntelligenceStatus(reportId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/intelligence/reports/${reportId}`);
  }

  public async getIncidentIntelligence(incidentId: string): Promise<{
    assessment: any;
    duplicates: any;
    exposure: any;
    priority: any;
  }> {
    const [assessment, duplicates, exposure, priority] = await Promise.all([
      this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/assessment`),
      this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/duplicates`),
      this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/exposure`),
      this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/priority`),
    ]);
    return { assessment, duplicates, exposure, priority };
  }

  public async dismissDuplicateSuggestion(
    incidentId: string,
    suggestionId: string
  ): Promise<void> {
    await this.client.request(
      `/api/v1/intelligence/incidents/${incidentId}/duplicates/${suggestionId}/dismiss`,
      { method: 'POST' }
    );
    await this.refreshAll();
  }

  public async getModelRegistry(): Promise<any> {
    return this.client.request<any>('/api/v1/intelligence/models');
  }

  public async syncDataSource(sourceCode: string): Promise<any> {
    const res = await this.client.request<any>(`/api/v1/data-sources/${sourceCode}/sync`, {
      method: 'POST',
    });
    await this.refreshAll();
    return res;
  }

  public async toggleDataSource(sourceCode: string, isEnabled: boolean): Promise<any> {
    const res = await this.client.request<any>(`/api/v1/data-sources/${sourceCode}/toggle`, {
      method: 'PATCH',
      body: { is_enabled: isEnabled },
    });
    await this.refreshAll();
    return res;
  }

  public async getCurrentWeather(): Promise<any> {
    return this.client.request<any>('/api/v1/weather/current', { auth: false });
  }

  public async getLocalWeather(lat: number, lng: number): Promise<any> {
    return this.client.request<any>(
      `/api/v1/weather/local?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      { auth: false }
    );
  }

  public async getWeatherForecast(): Promise<any> {
    return this.client.request<any>('/api/v1/weather/forecast', { auth: false });
  }

  public async getMapLayers(): Promise<any> {
    return this.client.request<any>('/api/v1/map/layers', { auth: false });
  }

  public async getGeospatialWards(): Promise<any> {
    return this.client.request<any>('/api/v1/geospatial/wards', { auth: false });
  }

  public async getGeospatialRoads(): Promise<any> {
    return this.client.request<any>('/api/v1/geospatial/roads', { auth: false });
  }

  public async confirmAssistedComplaint(
    complaintId: string,
    externalReferenceId: string,
    assistedNotes?: string
  ): Promise<any> {
    const res = await this.client.request<any>(`/api/v1/complaints/${complaintId}/submit`, {
      method: 'POST',
      body: {
        external_reference_id: externalReferenceId,
        assisted_notes: assistedNotes || '',
      },
    });
    await this.refreshAll();
    return res;
  }

  // Phase 5 Simulation & Digital Twin APIs
  public async getSimulationScenarios(): Promise<any[]> {
    return this.client.request<any[]>('/api/v1/simulations/scenarios', { auth: false });
  }

  public async getSimulationEngines(): Promise<any[]> {
    return this.client.request<any[]>('/api/v1/simulations/engines', { auth: false });
  }

  public async createSimulationScenario(payload: {
    name: string;
    preset_type: string;
    rainfall_intensity_mm_hr: number;
    duration_minutes: number;
    simulation_duration_minutes?: number;
    target_ward_id?: string | null;
    initial_soil_moisture_pct?: number;
    drain_blockage_factor?: number;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/simulations/scenarios', {
      method: 'POST',
      body: payload,
    });
  }

  public async runSimulationScenario(scenarioId: string, engineCode = 'fg_demo_scenario_v5'): Promise<any> {
    return this.client.request<any>(`/api/v1/simulations/scenarios/${scenarioId}/run`, {
      method: 'POST',
      body: { engine_code: engineCode },
    });
  }

  public async getSimulationJob(jobId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/simulations/jobs/${jobId}`, { auth: false });
  }

  public async getSimulationJobResults(jobId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/simulations/jobs/${jobId}/results`);
  }

  public async compareSimulationScenarios(scenarioIds: string[]): Promise<any> {
    return this.client.request<any>(
      `/api/v1/simulations/compare?scenario_ids=${encodeURIComponent(scenarioIds.join(','))}`
    );
  }

  public async getGeospatialTerrain(): Promise<any> {
    return this.client.request<any>('/api/v1/geospatial/terrain', { auth: false });
  }

  public async getGeospatialInfrastructure(): Promise<any> {
    return this.client.request<any>('/api/v1/geospatial/infrastructure');
  }

  public async getGeospatialRoadsImpact(scenarioId?: string): Promise<any> {
    const qs = scenarioId ? `?scenario_id=${encodeURIComponent(scenarioId)}` : '';
    return this.client.request<any>(`/api/v1/geospatial/roads/impact${qs}`, { auth: false });
  }

  public async getSystemHealth(): Promise<any> {
    return this.client.request<any>('/api/v1/analytics/system-health');
  }

  public async getModelGovernance(): Promise<any> {
    return this.client.request<any>('/api/v1/intelligence/governance');
  }

  public async getIncidentHistoryLedger(incidentId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/history`);
  }

  public async getHistoricalMemory(): Promise<any> {
    return this.client.request<any>('/api/v1/analytics/historical-memory', { auth: false });
  }

  public async getLiveRoadAccessibility(): Promise<any> {
    return this.client.request<any>('/api/v1/geospatial/roads/accessibility', { auth: false });
  }

  public async getIncidentTerrain(incidentId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/geospatial/incidents/${incidentId}/terrain`, { auth: false });
  }

  public async analyzeMultilingual(text: string, declaredLanguage?: string): Promise<any> {
    return this.client.request<any>('/api/v1/intelligence/multilingual/analyze', {
      method: 'POST',
      body: { text, declared_language: declaredLanguage },
    });
  }

  public async getIncidentTemporalIntelligence(incidentId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/temporal`);
  }

  public async getIncidentRecommendations(incidentId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/intelligence/incidents/${incidentId}/recommendations`);
  }

  public async queryOperationalAssistant(question: string, incidentId?: string): Promise<any> {
    return this.client.request<any>('/api/v1/intelligence/assistant/query', {
      method: 'POST',
      body: { question, incident_id: incidentId ?? null },
    });
  }

  public async getEocSituationReport(reportType = 'current'): Promise<any> {
    return this.client.request<any>(`/api/v1/eoc/situation-report?report_type=${encodeURIComponent(reportType)}`);
  }

  public async evaluateEocEscalations(): Promise<any> {
    return this.client.request<any>('/api/v1/eoc/escalations/evaluate', { method: 'POST' });
  }

  public async logEocShiftHandover(
    outgoingShiftLabel: string,
    incomingSupervisor: string,
    notes: string
  ): Promise<any> {
    return this.client.request<any>('/api/v1/eoc/handovers', {
      method: 'POST',
      body: {
        outgoing_shift_label: outgoingShiftLabel,
        incoming_supervisor: incomingSupervisor,
        next_shift_priorities: ['Review unresolved escalations', 'Verify open QRT tasks'],
        notes,
      },
    });
  }

  public async getCitySituationAnalytics(compareDays = 7): Promise<any> {
    return this.client.request<any>(`/api/v1/analytics/city-situation?compare_previous_days=${compareDays}`);
  }

  public async getWardIntelligenceAnalytics(zone?: string): Promise<any> {
    const qs = zone && zone !== 'all' ? `?zone=${encodeURIComponent(zone)}` : '';
    return this.client.request<any>(`/api/v1/analytics/ward-intelligence${qs}`);
  }

  public async getResponsePerformanceAnalytics(): Promise<any> {
    return this.client.request<any>('/api/v1/analytics/response-performance');
  }

  public async getRainfallTrendsAnalytics(hours = 48): Promise<any> {
    return this.client.request<any>(`/api/v1/analytics/rainfall-trends?hours=${hours}`);
  }

  public async getPreventiveInsightsAnalytics(): Promise<any> {
    return this.client.request<any>('/api/v1/analytics/preventive-insights');
  }

  public async getInteroperabilityOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/overview');
  }

  public async transformCoordinates(
    x: number,
    y: number,
    sourceCrs: string,
    targetCrs: string
  ): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/transform', {
      method: 'POST',
      body: { x, y, source_crs: sourceCrs, target_crs: targetCrs },
    });
  }

  public async importGeoJsonDataset(payload: {
    dataset_key: string;
    dataset_name: string;
    source_owner: string;
    source_classification: string;
    licence: string;
    declared_crs?: string;
    geojson: any;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/vectors/import', {
      method: 'POST',
      body: payload,
    });
  }

  public async exportGeoJsonCollection(collectionId: string, crs = 'EPSG:4326'): Promise<any> {
    return this.client.request<any>(
      `/api/v1/interoperability/vectors/export?collection_id=${encodeURIComponent(collectionId)}&crs=${encodeURIComponent(crs)}`
    );
  }

  public async previewCapAlert(incidentId?: string, format: 'json' | 'xml' = 'json'): Promise<any> {
    const qs = new URLSearchParams({ format });
    if (incidentId) qs.set('incident_id', incidentId);
    return this.client.request<any>(`/api/v1/interoperability/alerts/cap?${qs.toString()}`);
  }

  public async getStacCatalog(): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/stac/catalog');
  }

  public async getSensorThingsObservations(): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/sensorthings/Observations');
  }

  public async getOwsCapabilities(service: 'WMS' | 'WMTS' | 'WFS' = 'WMS'): Promise<any> {
    return this.client.request<any>(`/api/v1/interoperability/ows/capabilities?service=${service}`);
  }

  public async getMockInteroperabilityFixtures(): Promise<any> {
    return this.client.request<any>('/api/v1/interoperability/mock-fixtures');
  }

  public async getGovernanceTrustOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/governance/overview');
  }

  public async evaluateRetentionPolicies(dryRun = true): Promise<any> {
    return this.client.request<any>(`/api/v1/governance/retention/evaluate?dry_run=${dryRun}`, {
      method: 'POST',
    });
  }

  public async recordAiHumanOverride(payload: {
    incident_id: string;
    model_name: string;
    model_version: string;
    ai_recommendation: string;
    human_decision: string;
    override_reason_code: string;
    justification: string;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/governance/ai/overrides', {
      method: 'POST',
      body: payload,
    });
  }

  public async getMyGranularConsents(): Promise<any> {
    return this.client.request<any>('/api/v1/governance/consents/me');
  }

  public async updateMyGranularConsent(consentType: string, granted: boolean): Promise<any> {
    return this.client.request<any>('/api/v1/governance/consents/me', {
      method: 'POST',
      body: { consent_type: consentType, granted },
    });
  }

  public async logSecurityIncident(payload: {
    title: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    affected_classification: string;
    summary: string;
    containment_actions?: string;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/governance/security-incidents', {
      method: 'POST',
      body: payload,
    });
  }

  public async getGovernmentGatewayOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/government-gateway/overview');
  }

  public async recommendMultiAgencyRouting(incidentId: string): Promise<any> {
    return this.client.request<any>('/api/v1/government-gateway/routing/recommend', {
      method: 'POST',
      body: { incident_id: incidentId },
    });
  }

  public async retryGatewayOutboxEvent(eventId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/government-gateway/events/${eventId}/retry`, {
      method: 'POST',
    });
  }

  public async runGovernmentSimulator(scenario: string, incidentId?: string): Promise<any> {
    return this.client.request<any>('/api/v1/government-gateway/simulator/run', {
      method: 'POST',
      body: { scenario, incident_id: incidentId ?? null },
    });
  }

  public getConnectionStatus(): {
    wsConnected: boolean;
    wsRetryAttempts: number;
    lastSuccessfulSyncAt: string;
    isStale: boolean;
  } {
    const wsOpen = typeof WebSocket !== 'undefined' && this.ws?.readyState === WebSocket.OPEN;
    const ageMs = Date.now() - new Date(this.state.lastUpdatedAt).getTime();
    return {
      wsConnected: wsOpen,
      wsRetryAttempts: this.wsRetryAttempts,
      lastSuccessfulSyncAt: this.state.lastUpdatedAt,
      isStale: Number.isFinite(ageMs) ? ageMs > 90000 : false,
    };
  }

  public async getReliabilityOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/reliability/overview');
  }

  public async recoverAiQueue(): Promise<any> {
    return this.client.request<any>('/api/v1/reliability/ai-queue/recover', { method: 'POST' });
  }

  public async getSecurityPostureOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/security/overview');
  }

  public async checkOutboundUrlSsrf(url: string, allowLocalSandbox = false): Promise<any> {
    return this.client.request<any>('/api/v1/security/url/ssrf-check', {
      method: 'POST',
      body: { url, allow_local_sandbox: allowLocalSandbox },
    });
  }

  public async testWebhookReplayProtection(): Promise<any> {
    return this.client.request<any>('/api/v1/security/webhook/verify-test', {
      method: 'POST',
      body: { enforce_replay_guard: true },
    });
  }

  public async getFieldPilotOverview(): Promise<any> {
    return this.client.request<any>('/api/v1/field-pilot/overview');
  }

  public async runFieldPilotDemoScenario(scenarioCode: string): Promise<any> {
    return this.client.request<any>('/api/v1/field-pilot/demo/run', {
      method: 'POST',
      body: { scenario_code: scenarioCode },
    });
  }

  public async submitFieldPilotFeedback(payload: {
    category: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    reproduction_steps: string;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/field-pilot/feedback', {
      method: 'POST',
      body: payload,
    });
  }

  public async updateFieldPilotFeedbackStatus(
    feedbackId: string,
    status: 'OPEN' | 'IN_TRIAGE' | 'FIXED' | 'WONT_FIX'
  ): Promise<any> {
    return this.client.request<any>(`/api/v1/field-pilot/feedback/${feedbackId}`, {
      method: 'PATCH',
      body: { status },
    });
  }

  public async exportFieldPilotSummary(): Promise<any> {
    return this.client.request<any>('/api/v1/field-pilot/export');
  }

  public async getRoadSafetyAdvisory(lat = 12.9352, lng = 77.6245): Promise<any> {
    return this.client.request<any>(
      `/api/v1/sprint/road-safety/advisory?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
  }

  public async getRainfallContext(): Promise<any> {
    return this.client.request<any>('/api/v1/sprint/rainfall-context');
  }

  public async getIncidentEvidenceIntelligence(incidentId: string): Promise<any> {
    return this.client.request<any>(`/api/v1/sprint/incidents/${incidentId}/evidence-intelligence`);
  }

  public async reviewReportEvidence(
    reportId: string,
    decision: 'accepted' | 'more_evidence_requested' | 'marked_suspicious',
    note?: string
  ): Promise<any> {
    return this.client.request<any>(`/api/v1/sprint/evidence/${reportId}/review`, {
      method: 'POST',
      body: { decision, note },
    });
  }

  public async resolveLocationCandidates(payload: {
    latitude: number;
    longitude: number;
    gps_accuracy_meters?: number;
    report_id?: string;
    confirmed_road_name?: string;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/sprint/location/resolve', {
      method: 'POST',
      body: payload,
    });
  }

  public async getAiValidationFramework(): Promise<any> {
    return this.client.request<any>('/api/v1/sprint/validation-framework');
  }

  public async getFloodAvoidZones(): Promise<any> {
    return this.client.request<any>('/api/v1/routes/flood-zones', { auth: false });
  }

  public async getAlternateRoute(payload: {
    start_lat: number;
    start_lng: number;
    dest_lat: number;
    dest_lng: number;
  }): Promise<any> {
    return this.client.request<any>('/api/v1/routes/alternate', {
      method: 'POST',
      auth: false,
      body: payload,
    });
  }
}
