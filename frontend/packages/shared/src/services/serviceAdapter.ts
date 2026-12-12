import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';
import type {
  AuthorityUser,
  Citizen,
  Complaint,
  Department,
  FloodGuardStoreSnapshot,
  LanguageCode,
  SubmitCitizenReportInput,
  SystemSettingsState,
} from '../types';
import type { SyncStorageAdapter } from './apiClient';
import { ApiFloodGuardService } from './apiService';
import { floodGuardService as mockSingleton } from './mockService';

export interface AlternateRouteRequest {
  start_lat: number;
  start_lng: number;
  dest_lat: number;
  dest_lng: number;
}

export interface AlternateRouteResponse {
  route_found: boolean;
  status: 'ROUTE_FOUND' | 'NO_ROUTE_FOUND' | 'SERVICE_UNAVAILABLE' | 'SERVICE_ERROR';
  error_code?: string | null;
  profile: string;
  avoided_incident_count: number;
  avoid_radius_meters: number;
  distance_meters: number | null;
  duration_seconds: number | null;
  disclaimer: string;
  start: [number, number];
  destination: [number, number];
  corridor_avoided_incidents?: Array<{
    id: string;
    reference_code?: string;
    title: string;
    severity: string;
    min_clearance_meters?: number | null;
  }>;
  blocking_incidents?: Array<{
    id: string;
    reference_code?: string;
    title: string;
    severity: string;
  }>;
  route_geojson: any | null;
  avoid_zones_geojson: any;
}

export interface UnifiedFloodGuardAdapter {
  readonly mode: 'api' | 'mock';
  getSnapshot(): FloodGuardStoreSnapshot;
  subscribe(listener: (snapshot: FloodGuardStoreSnapshot) => void): () => void;
  getLastError(): string | null;
  isAuthenticated(): boolean;
  getAuthenticatedUser(): { id: string; fullName: string; email: string; role: string } | null;
  onSessionExpired(listener: () => void): () => void;

  login(email: string, password: string): Promise<void>;
  register(params: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    preferredLanguage?: LanguageCode;
  }): Promise<void>;
  continueAsGuest(fullName?: string, preferredLanguage?: LanguageCode): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  connectRealtime(): void;
  disconnectRealtime(): void;

  submitCitizenReport(input: SubmitCitizenReportInput): Promise<{ reportId: string; incidentId: string }>;
  verifyIncident(incidentId: string, actorName: string, note?: string): Promise<void>;
  rejectIncident(incidentId: string, actorName: string, reason: string): Promise<void>;
  mergeIncidents(primaryId: string, duplicateId: string, actorName: string): Promise<void>;
  splitIncident(incidentId: string, reportIdToSplit: string, actorName: string): Promise<string | null>;
  assignTeam(incidentId: string, teamId: string, actorName: string, note?: string): Promise<void>;
  updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    actorName: string,
    note?: string
  ): Promise<void>;
  addResponseNote(
    incidentId: string,
    actorName: string,
    note: string,
    isPublicToCitizen?: boolean
  ): Promise<void>;
  prepareComplaint(params: {
    incidentId: string;
    departmentCode: Department['code'];
    gatewayName: Complaint['gatewayName'];
    title: string;
    summary: string;
    actorName: string;
  }): Promise<void>;
  closeOrReopenIncident(
    incidentId: string,
    action: 'close' | 'reopen',
    actorName: string,
    reason: string
  ): Promise<void>;
  overrideJurisdiction(
    incidentId: string,
    departmentCode: Department['code'],
    actorName: string
  ): Promise<void>;
  overrideSeverity(
    incidentId: string,
    severity: SeverityLevel,
    actorName: string,
    reason: string
  ): Promise<void>;
  markNotificationRead(notificationId: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  updateCurrentCitizen(updates: Partial<Citizen>): Promise<void>;
  updateAuthorityUser(
    userId: string,
    updates: Partial<AuthorityUser> & { roleCode?: string }
  ): Promise<void>;
  addAuthorityUser(user: Omit<AuthorityUser, 'id' | 'lastActive'>): Promise<void>;
  updateSettings(updates: Partial<SystemSettingsState>): void;
  resetDemoData(): Promise<void>;
  analyzeReport(reportId: string): Promise<any>;
  getReportIntelligenceStatus(reportId: string): Promise<any>;
  getIncidentIntelligence(incidentId: string): Promise<{
    assessment: any;
    duplicates: any;
    exposure: any;
    priority: any;
  } | null>;
  getPendingDuplicates(): Promise<any>;
  getSignedMediaUrl(mediaId: string): Promise<string | null>;
  deleteMyData(): Promise<void>;
  dismissDuplicateSuggestion(incidentId: string, suggestionId: string): Promise<void>;
  getModelRegistry(): Promise<any>;
  syncDataSource(sourceCode: string): Promise<any>;
  toggleDataSource(sourceCode: string, isEnabled: boolean): Promise<any>;
  getCurrentWeather(): Promise<any>;
  getLocalWeather?(lat: number, lng: number): Promise<any>;
  getWeatherForecast(): Promise<any>;
  getMapLayers(): Promise<any>;
  getGeospatialWards(): Promise<any>;
  getGeospatialRoads(): Promise<any>;
  confirmAssistedComplaint(
    complaintId: string,
    externalReferenceId: string,
    assistedNotes?: string
  ): Promise<any>;
  getSimulationScenarios(): Promise<any[]>;
  getSimulationEngines(): Promise<any[]>;
  createSimulationScenario(payload: any): Promise<any>;
  runSimulationScenario(scenarioId: string, engineCode?: string): Promise<any>;
  getSimulationJob(jobId: string): Promise<any>;
  getSimulationJobResults(jobId: string): Promise<any>;
  compareSimulationScenarios(scenarioIds: string[]): Promise<any>;
  getGeospatialTerrain(): Promise<any>;
  getGeospatialInfrastructure(): Promise<any>;
  getGeospatialRoadsImpact(scenarioId?: string): Promise<any>;
  getBaseUrl?(): string;
  getSystemHealth(): Promise<any>;
  getModelGovernance?(): Promise<any>;
  getIncidentHistoryLedger?(incidentId: string): Promise<any>;
  getHistoricalMemory?(): Promise<any>;
  getLiveRoadAccessibility?(): Promise<any>;
  getIncidentTerrain?(incidentId: string): Promise<any>;
  analyzeMultilingual?(text: string, declaredLanguage?: string): Promise<any>;
  getIncidentTemporalIntelligence?(incidentId: string): Promise<any>;
  getIncidentRecommendations?(incidentId: string): Promise<any>;
  queryOperationalAssistant?(question: string, incidentId?: string): Promise<any>;
  getEocSituationReport?(reportType?: string): Promise<any>;
  evaluateEocEscalations?(): Promise<any>;
  logEocShiftHandover?(outgoingShiftLabel: string, incomingSupervisor: string, notes: string): Promise<any>;
  getCitySituationAnalytics?(compareDays?: number): Promise<any>;
  getWardIntelligenceAnalytics?(zone?: string): Promise<any>;
  getResponsePerformanceAnalytics?(): Promise<any>;
  getRainfallTrendsAnalytics?(hours?: number): Promise<any>;
  getPreventiveInsightsAnalytics?(): Promise<any>;
  getInteroperabilityOverview?(): Promise<any>;
  transformCoordinates?(x: number, y: number, sourceCrs: string, targetCrs: string): Promise<any>;
  importGeoJsonDataset?(payload: {
    dataset_key: string;
    dataset_name: string;
    source_owner: string;
    source_classification: string;
    licence: string;
    declared_crs?: string;
    geojson: any;
  }): Promise<any>;
  exportGeoJsonCollection?(collectionId: string, crs?: string): Promise<any>;
  previewCapAlert?(incidentId?: string, format?: 'json' | 'xml'): Promise<any>;
  getStacCatalog?(): Promise<any>;
  getSensorThingsObservations?(): Promise<any>;
  getOwsCapabilities?(service?: 'WMS' | 'WMTS' | 'WFS'): Promise<any>;
  getMockInteroperabilityFixtures?(): Promise<any>;
  getGovernanceTrustOverview?(): Promise<any>;
  evaluateRetentionPolicies?(dryRun?: boolean): Promise<any>;
  recordAiHumanOverride?(payload: {
    incident_id: string;
    model_name: string;
    model_version: string;
    ai_recommendation: string;
    human_decision: string;
    override_reason_code: string;
    justification: string;
  }): Promise<any>;
  getMyGranularConsents?(): Promise<any>;
  updateMyGranularConsent?(consentType: string, granted: boolean): Promise<any>;
  logSecurityIncident?(payload: {
    title: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    affected_classification: string;
    summary: string;
    containment_actions?: string;
  }): Promise<any>;
  getGovernmentGatewayOverview?(): Promise<any>;
  recommendMultiAgencyRouting?(incidentId: string): Promise<any>;
  retryGatewayOutboxEvent?(eventId: string): Promise<any>;
  runGovernmentSimulator?(scenario: string, incidentId?: string): Promise<any>;
  getConnectionStatus?(): {
    wsConnected: boolean;
    wsRetryAttempts: number;
    lastSuccessfulSyncAt: string;
    isStale: boolean;
  };
  getReliabilityOverview?(): Promise<any>;
  recoverAiQueue?(): Promise<any>;
  getSecurityPostureOverview?(): Promise<any>;
  checkOutboundUrlSsrf?(url: string, allowLocalSandbox?: boolean): Promise<any>;
  testWebhookReplayProtection?(): Promise<any>;
  getFieldPilotOverview?(): Promise<any>;
  runFieldPilotDemoScenario?(scenarioCode: string): Promise<any>;
  submitFieldPilotFeedback?(payload: {
    category: string;
    severity: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    reproduction_steps: string;
  }): Promise<any>;
  updateFieldPilotFeedbackStatus?(
    feedbackId: string,
    status: 'OPEN' | 'IN_TRIAGE' | 'FIXED' | 'WONT_FIX'
  ): Promise<any>;
  exportFieldPilotSummary?(): Promise<any>;
  getRoadSafetyAdvisory?(lat?: number, lng?: number): Promise<any>;
  getRainfallContext?(): Promise<any>;
  getIncidentEvidenceIntelligence?(incidentId: string): Promise<any>;
  reviewReportEvidence?(
    reportId: string,
    decision: 'accepted' | 'more_evidence_requested' | 'marked_suspicious',
    note?: string
  ): Promise<any>;
  resolveLocationCandidates?(payload: {
    latitude: number;
    longitude: number;
    gps_accuracy_meters?: number;
    report_id?: string;
    confirmed_road_name?: string;
  }): Promise<any>;
  getAiValidationFramework?(): Promise<any>;
  getFloodAvoidZones?(): Promise<{ avoid_radius_meters: number; incident_count: number; avoid_zones_geojson: any }>;
  getAlternateRoute?(payload: AlternateRouteRequest): Promise<AlternateRouteResponse>;
}

export function createFloodGuardClient(options: {
  mode: 'api' | 'mock';
  baseUrl?: string;
  storagePrefix: string;
  storage?: SyncStorageAdapter;
}): UnifiedFloodGuardAdapter {
  if (options.mode === 'mock') {
    return {
      mode: 'mock',
      getSnapshot: () => mockSingleton.getSnapshot(),
      subscribe: (l) => mockSingleton.subscribe(l),
      getLastError: () => null,
      isAuthenticated: () => true,
      getAuthenticatedUser: () => null,
      onSessionExpired: () => () => {},
      async login() {},
      async register() {},
      async continueAsGuest() {},
      async logout() {},
      async refresh() {
        await mockSingleton.syncFromRemoteBridge();
      },
      connectRealtime() {},
      disconnectRealtime() {},
      async submitCitizenReport(input) {
        const res = mockSingleton.submitCitizenReport(input);
        return { reportId: res.report.id, incidentId: res.incident.id };
      },
      async verifyIncident(id, actor, note) {
        mockSingleton.verifyIncident(id, actor, note);
      },
      async rejectIncident(id, actor, reason) {
        mockSingleton.rejectIncident(id, actor, reason);
      },
      async mergeIncidents(p, d, actor) {
        mockSingleton.mergeIncidents(p, d, actor);
      },
      async splitIncident(id, repId, actor) {
        return mockSingleton.splitIncident(id, repId, actor)?.id ?? null;
      },
      async assignTeam(id, teamId, actor, note) {
        mockSingleton.assignTeam(id, teamId, actor, note);
      },
      async updateIncidentStatus(id, status, actor, note) {
        mockSingleton.updateIncidentStatus(id, status, actor, note);
      },
      async addResponseNote(id, actor, note, pub) {
        mockSingleton.addResponseNote(id, actor, note, pub);
      },
      async prepareComplaint(params) {
        mockSingleton.prepareComplaint(params);
      },
      async closeOrReopenIncident(id, action, actor, reason) {
        mockSingleton.closeOrReopenIncident(id, action, actor, reason);
      },
      async overrideJurisdiction(id, dept, actor) {
        mockSingleton.overrideJurisdiction(id, dept, actor);
      },
      async overrideSeverity(id, sev, actor, reason) {
        mockSingleton.overrideSeverity(id, sev, actor, reason);
      },
      async markNotificationRead(id) {
        mockSingleton.markNotificationRead(id);
      },
      async markAllNotificationsRead() {
        mockSingleton.markAllNotificationsRead();
      },
      async updateCurrentCitizen(updates) {
        mockSingleton.updateCurrentCitizen(updates);
      },
      async updateAuthorityUser(id, updates) {
        mockSingleton.updateAuthorityUser(id, updates);
      },
      async addAuthorityUser(user) {
        mockSingleton.addAuthorityUser(user);
      },
      updateSettings(updates) {
        mockSingleton.updateSettings(updates);
      },
      async resetDemoData() {
        mockSingleton.resetDemoData();
      },
      async analyzeReport() {
        return { overall_status: 'completed', current_stage: 'mock_mode' };
      },
      async getReportIntelligenceStatus() {
        return null;
      },
      async getIncidentIntelligence() {
        return null;
      },
      async getPendingDuplicates() {
        return { suggestions: [] };
      },
      async getSignedMediaUrl() {
        return null;
      },
      async deleteMyData() {
        mockSingleton.resetDemoData();
      },
      async dismissDuplicateSuggestion() {},
      async getModelRegistry() {
        return null;
      },
      async syncDataSource() {
        return null;
      },
      async toggleDataSource() {
        return null;
      },
      async getCurrentWeather() {
        return null;
      },
      async getLocalWeather(lat: number, lng: number) {
        return {
          status: 'UNAVAILABLE',
          latitude: lat,
          longitude: lng,
          condition_label: 'Weather offline in mock mode',
          condition_kind: 'cloudy',
          source_label: 'Mock Mode',
          disclosure: 'Enable API backend mode to fetch Open-Meteo weather for your coordinates.',
        };
      },
      async getWeatherForecast() {
        return null;
      },
      async getMapLayers() {
        return null;
      },
      async getGeospatialWards() {
        return null;
      },
      async getGeospatialRoads() {
        return null;
      },
      async confirmAssistedComplaint() {
        return null;
      },
      async getSimulationScenarios() {
        return [];
      },
      async getSimulationEngines() {
        return [];
      },
      async createSimulationScenario() {
        return null;
      },
      async runSimulationScenario() {
        return null;
      },
      async getSimulationJob() {
        return null;
      },
      async getSimulationJobResults() {
        return null;
      },
      async compareSimulationScenarios() {
        return null;
      },
      async getGeospatialTerrain() {
        return null;
      },
      async getGeospatialInfrastructure() {
        return null;
      },
      async getGeospatialRoadsImpact() {
        return null;
      },
      async getSystemHealth() {
        return null;
      },
      async getRoadSafetyAdvisory() {
        const snap = mockSingleton.getSnapshot();
        const verified = snap.incidents.filter((i) => i.status === 'verified' || i.status === 'assigned');
        return {
          generated_at: new Date().toISOString(),
          primary_banner_question: 'Which roads around me have verified flooding or closures, and what alternatives exist?',
          missing_data_disclaimer: 'Road conditions are not fully verified. Check local conditions before travelling.',
          rainfall_context: {
            provider_code: 'demo_fallback',
            location_name: 'Bengaluru Demo Corridor',
            rainfall_mm_hr: snap.settings.simulatedRainfallMmHr,
            unit: 'mm/h',
            observation_kind: 'demo_only',
            freshness_status: 'UNAVAILABLE',
          },
          corridors: [
            {
              corridor_name: 'Outer Ring Road (Ecospace – Bellandur)',
              ward_name: 'Bellandur',
              distance_from_user_meters: 2400,
              condition_status: verified[0] ? 'CONFIRMED_FLOODING_AVOID' : 'NO_CURRENT_EVIDENCE_UNVERIFIED',
              epistemic_label: verified[0] ? 'VERIFIED_INCIDENT' : 'NO_CURRENT_EVIDENCE',
              advisory_message: verified[0]
                ? `${verified[0].id} verified near corridor. Seek alternate arterial route.`
                : 'Road conditions are not fully verified. Check local conditions before travelling.',
            },
            {
              corridor_name: '100 Feet Road (Indiranagar – Domlur)',
              ward_name: 'Indiranagar / Domlur',
              distance_from_user_meters: 3100,
              condition_status: 'NO_CURRENT_EVIDENCE_UNVERIFIED',
              epistemic_label: 'NO_CURRENT_EVIDENCE',
              advisory_message: 'Road conditions are not fully verified. Check local conditions before travelling.',
            },
          ],
        };
      },
      async getRainfallContext() {
        return { freshness_status: 'UNAVAILABLE', observation_kind: 'demo_only', rainfall_mm_hr: 0 };
      },
      async getIncidentEvidenceIntelligence() {
        return null;
      },
      async reviewReportEvidence() {
        return null;
      },
      async resolveLocationCandidates(payload) {
        return {
          raw_latitude: payload.latitude,
          raw_longitude: payload.longitude,
          gps_accuracy_meters: payload.gps_accuracy_meters ?? 25,
          resolution_status: 'SNAPPED_CANDIDATE_HIGH_CONF',
          selected_road_name: '80 Feet Road (Koramangala 4th Block)',
          confidence: 0.88,
          ambiguity_flags: [],
          candidates: [
            { road_name: '80 Feet Road (Koramangala 4th Block)', ward: 'Koramangala 4th Block', distance_meters: 45 },
          ],
        };
      },
      async getAiValidationFramework() {
        return { validation_status: 'PENDING_REAL_DATA_VALIDATION' };
      },
      async getFloodAvoidZones() {
        const snap = mockSingleton.getSnapshot();
        const unresolved = snap.incidents.filter(
          (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected',
        );
        const features = unresolved.map((inc) => {
          const dLat = (150 / 6371000) * (180 / Math.PI);
          const dLng = dLat / Math.max(Math.cos((inc.lat * Math.PI) / 180), 1e-6);
          const ring: [number, number][] = [];
          for (let k = 0; k < 12; k += 1) {
            const theta = (2 * Math.PI * k) / 12;
            ring.push([
              +(inc.lng + dLng * Math.cos(theta)).toFixed(6),
              +(inc.lat + dLat * Math.sin(theta)).toFixed(6),
            ]);
          }
          ring.push(ring[0]);
          return {
            type: 'Feature',
            id: inc.id,
            properties: {
              incident_id: inc.id,
              reference_code: inc.referenceCode || inc.id,
              title: inc.title,
              severity: inc.severity,
              status: inc.status,
              label: 'Danger',
              radius_meters: 150,
            },
            geometry: { type: 'Polygon', coordinates: [ring] },
          };
        });
        return {
          avoid_radius_meters: 150,
          incident_count: features.length,
          avoid_zones_geojson: { type: 'FeatureCollection', features },
        };
      },
      async getAlternateRoute(payload) {
        const zones = await this.getFloodAvoidZones!();
        return {
          route_found: false,
          status: 'SERVICE_UNAVAILABLE',
          error_code: 'MOCK_MODE_NO_ROUTING_FALLBACK',
          profile: 'driving-car',
          avoided_incident_count: zones.incident_count,
          avoid_radius_meters: 150,
          distance_meters: null,
          duration_seconds: null,
          disclaimer:
            'No alternate route available in offline/demo mode. Do not enter flooded roads.',
          start: [payload.start_lng, payload.start_lat],
          destination: [payload.dest_lng, payload.dest_lat],
          route_geojson: null,
          avoid_zones_geojson: zones.avoid_zones_geojson,
        };
      },
    };
  }

  const resolvedBaseUrl =
    options.baseUrl ||
    (typeof window !== 'undefined' && window.location?.hostname
      ? `${window.location.protocol}//${window.location.hostname}:8000`
      : '');
  if (!resolvedBaseUrl) {
    console.error('[FLOODGUARD] API base URL is not configured.');
  }
  const api = new ApiFloodGuardService(resolvedBaseUrl, options.storagePrefix, options.storage);

  return {
    mode: 'api',
    getSnapshot: () => api.getSnapshot(),
    subscribe: (l) => api.subscribe(l),
    getLastError: () => api.getLastError(),
    isAuthenticated: () => Boolean(api.getSession()),
    getAuthenticatedUser: () => {
      const s = api.getSession();
      if (!s) return null;
      return {
        id: s.user.id,
        fullName: s.user.full_name,
        email: s.user.email,
        role: s.user.role,
      };
    },
    onSessionExpired: (listener) => api.onSessionExpired(listener),
    async login(email, password) {
      await api.login(email, password);
    },
    async register(params) {
      await api.register(params);
    },
    async continueAsGuest(fullName, preferredLanguage) {
      await api.continueAsGuest(fullName, preferredLanguage);
    },
    async logout() {
      await api.logout();
    },
    async refresh() {
      await api.refreshAll();
    },
    connectRealtime() {
      api.connectWebSocket();
    },
    disconnectRealtime() {
      api.disconnectWebSocket();
    },
    submitCitizenReport: (input) => api.submitCitizenReport(input),
    verifyIncident: (id, _actor, note) => api.verifyIncident(id, note),
    rejectIncident: (id, _actor, reason) => api.rejectIncident(id, reason),
    mergeIncidents: (p, d) => api.mergeIncidents(p, d),
    splitIncident: (id, repId) => api.splitIncident(id, repId),
    assignTeam: (id, teamId, _actor, note) => api.assignTeam(id, teamId, note),
    updateIncidentStatus: (id, status, _actor, note) => api.updateIncidentStatus(id, status, note),
    addResponseNote: (id, _actor, note, pub) => api.addResponseNote(id, note, pub),
    prepareComplaint: (params) => api.prepareComplaint(params),
    closeOrReopenIncident: (id, action, _actor, reason) =>
      api.closeOrReopenIncident(id, action, reason),
    overrideJurisdiction: (id, dept) => api.overrideJurisdiction(id, dept),
    overrideSeverity: (id, sev, _actor, reason) => api.overrideSeverity(id, sev, reason),
    markNotificationRead: (id) => api.markNotificationRead(id),
    markAllNotificationsRead: () => api.markAllNotificationsRead(),
    updateCurrentCitizen: (updates) => api.updateCurrentCitizen(updates),
    updateAuthorityUser: (id, updates) => api.updateAuthorityUser(id, updates),
    async addAuthorityUser() {
      throw new Error('Use backend registration or admin CLI to provision new accounts.');
    },
    updateSettings: (updates) => api.updateSettings(updates),
    async resetDemoData() {
      await api.resetDemoData();
    },
    analyzeReport: (reportId) => api.analyzeReport(reportId),
    getReportIntelligenceStatus: (reportId) => api.getReportIntelligenceStatus(reportId),
    getIncidentIntelligence: (incidentId) => api.getIncidentIntelligence(incidentId),
    getPendingDuplicates: () => api.getPendingDuplicates(),
    getSignedMediaUrl: (mediaId) => api.getSignedMediaUrl(mediaId),
    deleteMyData: () => api.deleteMyData(),
    dismissDuplicateSuggestion: (incId, sugId) => api.dismissDuplicateSuggestion(incId, sugId),
    getModelRegistry: () => api.getModelRegistry(),
    syncDataSource: (code) => api.syncDataSource(code),
    toggleDataSource: (code, enabled) => api.toggleDataSource(code, enabled),
    getCurrentWeather: () => api.getCurrentWeather(),
    getLocalWeather: (lat, lng) => api.getLocalWeather(lat, lng),
    getWeatherForecast: () => api.getWeatherForecast(),
    getMapLayers: () => api.getMapLayers(),
    getGeospatialWards: () => api.getGeospatialWards(),
    getGeospatialRoads: () => api.getGeospatialRoads(),
    confirmAssistedComplaint: (id, ref, notes) => api.confirmAssistedComplaint(id, ref, notes),
    getSimulationScenarios: () => api.getSimulationScenarios(),
    getSimulationEngines: () => api.getSimulationEngines(),
    createSimulationScenario: (payload) => api.createSimulationScenario(payload),
    runSimulationScenario: (id, code) => api.runSimulationScenario(id, code),
    getSimulationJob: (id) => api.getSimulationJob(id),
    getSimulationJobResults: (id) => api.getSimulationJobResults(id),
    compareSimulationScenarios: (ids) => api.compareSimulationScenarios(ids),
    getGeospatialTerrain: () => api.getGeospatialTerrain(),
    getGeospatialInfrastructure: () => api.getGeospatialInfrastructure(),
    getGeospatialRoadsImpact: (id) => api.getGeospatialRoadsImpact(id),
    async getSystemHealth() {
      return api.getSystemHealth();
    },
    getBaseUrl: () => api.getBaseUrl(),
    getModelGovernance: () => api.getModelGovernance(),
    getIncidentHistoryLedger: (id) => api.getIncidentHistoryLedger(id),
    getHistoricalMemory: () => api.getHistoricalMemory(),
    getLiveRoadAccessibility: () => api.getLiveRoadAccessibility(),
    getIncidentTerrain: (id) => api.getIncidentTerrain(id),
    analyzeMultilingual: (text, lang) => api.analyzeMultilingual(text, lang),
    getIncidentTemporalIntelligence: (id) => api.getIncidentTemporalIntelligence(id),
    getIncidentRecommendations: (id) => api.getIncidentRecommendations(id),
    queryOperationalAssistant: (q, id) => api.queryOperationalAssistant(q, id),
    getEocSituationReport: (type) => api.getEocSituationReport(type),
    evaluateEocEscalations: () => api.evaluateEocEscalations(),
    logEocShiftHandover: (out, sup, notes) => api.logEocShiftHandover(out, sup, notes),
    getCitySituationAnalytics: (days) => api.getCitySituationAnalytics(days),
    getWardIntelligenceAnalytics: (z) => api.getWardIntelligenceAnalytics(z),
    getResponsePerformanceAnalytics: () => api.getResponsePerformanceAnalytics(),
    getRainfallTrendsAnalytics: (h) => api.getRainfallTrendsAnalytics(h),
    getPreventiveInsightsAnalytics: () => api.getPreventiveInsightsAnalytics(),
    getInteroperabilityOverview: () => api.getInteroperabilityOverview(),
    transformCoordinates: (x, y, s, t) => api.transformCoordinates(x, y, s, t),
    importGeoJsonDataset: (p) => api.importGeoJsonDataset(p),
    exportGeoJsonCollection: (c, crs) => api.exportGeoJsonCollection(c, crs),
    previewCapAlert: (id, fmt) => api.previewCapAlert(id, fmt),
    getStacCatalog: () => api.getStacCatalog(),
    getSensorThingsObservations: () => api.getSensorThingsObservations(),
    getOwsCapabilities: (svc) => api.getOwsCapabilities(svc),
    getMockInteroperabilityFixtures: () => api.getMockInteroperabilityFixtures(),
    getGovernanceTrustOverview: () => api.getGovernanceTrustOverview(),
    evaluateRetentionPolicies: (dryRun) => api.evaluateRetentionPolicies(dryRun),
    recordAiHumanOverride: (p) => api.recordAiHumanOverride(p),
    getMyGranularConsents: () => api.getMyGranularConsents(),
    updateMyGranularConsent: (t, g) => api.updateMyGranularConsent(t, g),
    logSecurityIncident: (p) => api.logSecurityIncident(p),
    getGovernmentGatewayOverview: () => api.getGovernmentGatewayOverview(),
    recommendMultiAgencyRouting: (id) => api.recommendMultiAgencyRouting(id),
    retryGatewayOutboxEvent: (id) => api.retryGatewayOutboxEvent(id),
    runGovernmentSimulator: (s, id) => api.runGovernmentSimulator(s, id),
    getConnectionStatus: () => api.getConnectionStatus(),
    getReliabilityOverview: () => api.getReliabilityOverview(),
    recoverAiQueue: () => api.recoverAiQueue(),
    getSecurityPostureOverview: () => api.getSecurityPostureOverview(),
    checkOutboundUrlSsrf: (url, allowLocal) => api.checkOutboundUrlSsrf(url, allowLocal),
    testWebhookReplayProtection: () => api.testWebhookReplayProtection(),
    getFieldPilotOverview: () => api.getFieldPilotOverview(),
    runFieldPilotDemoScenario: (code) => api.runFieldPilotDemoScenario(code),
    submitFieldPilotFeedback: (p) => api.submitFieldPilotFeedback(p),
    updateFieldPilotFeedbackStatus: (id, s) => api.updateFieldPilotFeedbackStatus(id, s),
    exportFieldPilotSummary: () => api.exportFieldPilotSummary(),
    getRoadSafetyAdvisory: (lat, lng) => api.getRoadSafetyAdvisory(lat, lng),
    getRainfallContext: () => api.getRainfallContext(),
    getIncidentEvidenceIntelligence: (id) => api.getIncidentEvidenceIntelligence(id),
    reviewReportEvidence: (id, decision, note) => api.reviewReportEvidence(id, decision, note),
    resolveLocationCandidates: (p) => api.resolveLocationCandidates(p),
    getAiValidationFramework: () => api.getAiValidationFramework(),
    getFloodAvoidZones: () => api.getFloodAvoidZones(),
    getAlternateRoute: (p) => api.getAlternateRoute(p),
  };
}
