import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';

export type IncidentCategory =
  | 'road_waterlogging'
  | 'drain_overflow'
  | 'underpass_submersion'
  | 'basement_flooding'
  | 'lake_swd_breach'
  | 'tree_fall_flooding';

export type LanguageCode = 'en' | 'kn' | 'hi' | 'te';

export interface Citizen {
  id: string;
  name: string;
  phone: string;
  email: string;
  wardId: string;
  preferredLanguage: LanguageCode;
  isGuest: boolean;
  verifiedReporter: boolean;
  joinedAt: string;
}

export interface Evidence {
  id: string;
  type: 'photo' | 'voice_transcript' | 'sensor_note';
  url?: string;
  thumbnailUrl?: string;
  caption: string;
  transcript?: string;
  capturedAt: string;
  isSimulatedAsset: boolean;
}

export interface AIAssessment {
  id: string;
  incidentId: string;
  visionModelVersion: string;
  detectedDepthCmEstimate: number | null;
  depthUncertaintyCm: number | null;
  depthEstimationStatus?: string;
  depthEstimationReason?: string;
  waterCoveragePct: number;
  detectedCategory: IncidentCategory;
  severityRecommendation: SeverityLevel;
  confidenceScore: number; // 0 to 1
  exposureEstimateResidents: number;
  exposureUncertainty: number;
  criticalAssetsNearby: string[];
  duplicateClusterId?: string;
  duplicateSimilarityScore?: number;
  explanationSummary: string;
  isAdvisoryOnly: true;
  evaluatedAt: string;
  processingStatus?: string;
  inferenceLatencyMs?: number;
  quality?: Record<string, any>;
  objectsDetected?: Array<{ label: string; confidence: number; bbox_norm?: number[] }>;
  segmentation?: Record<string, any>;
  limitations?: string[];
  evidenceProvenance?: Record<string, any>;
}

export interface PriorityFactor {
  label: string;
  weight: number;
  score: number; // 0 to 100
  rationale: string;
}

export interface PriorityScore {
  incidentId: string;
  fpi: number; // Flood Priority Index 0-100
  rankBand: 'P1-Immediate' | 'P2-Urgent' | 'P3-Scheduled' | 'P4-Monitor';
  factors: PriorityFactor[];
  computedAt: string;
  emergencyOverrideApplied?: boolean;
  weightsDisclaimer?: string;
}

export interface Ward {
  id: string;
  name: string;
  zone: string;
  wardNumber: number;
  populationEstimate: number;
  vulnerabilityIndex: number; // 0-100
  drainageBottleneckScore: number; // 0-100
  centerLat: number;
  centerLng: number;
  mapX: number; // 0-1000 normalized SVG/3D coordinate
  mapY: number; // 0-1000 normalized SVG/3D coordinate
  elevationMeters: number;
  slaTargetMinutes: number;
}

export interface Department {
  id: string;
  code: 'BBMP_SWD' | 'BBMP_ROADS' | 'BWSSB' | 'BTP_TRAFFIC' | 'BESCOM' | 'SDRF_FIRE';
  name: string;
  shortName: string;
  responsibilities: string;
  slaMinutes: number;
}

export interface ResponseTeam {
  id: string;
  name: string;
  departmentId: string;
  departmentCode: Department['code'];
  vehicleId: string;
  crewSize: number;
  equipment: string[];
  baseWardId: string;
  status: 'available' | 'dispatched' | 'on_site' | 'offline';
  activeIncidentId?: string;
  mapX: number;
  mapY: number;
}

export interface Assignment {
  id: string;
  incidentId: string;
  teamId: string;
  departmentCode: Department['code'];
  assignedBy: string;
  assignedAt: string;
  etaMinutes: number;
  status: 'active' | 'completed' | 'reassigned';
  notes?: string;
}

export interface Complaint {
  id: string;
  incidentId: string;
  gatewayName: 'BBMP Sahaya 2.0 (Demo)' | 'Integrated Flood Desk Packet';
  departmentCode: Department['code'];
  referenceCode: string;
  externalReferenceId?: string | null;
  integrationStatus?: string;
  submissionMode?: string;
  submittedAt?: string | null;
  failureReason?: string | null;
  payloadSnapshot?: Record<string, any>;
  title: string;
  summary: string;
  evidenceCount: number;
  status: 'draft' | 'submitted_demo' | 'acknowledged_demo' | 'closed_demo' | string;
  createdBy: string;
  createdAt: string;
}

export interface ResponseEvent {
  id: string;
  incidentId: string;
  incidentReferenceCode?: string;
  reportId?: string;
  timestamp: string;
  actorName: string;
  actorRole: 'Citizen' | 'AI Intelligence (Advisory)' | 'Command Officer' | 'Field Team' | 'System';
  eventType:
    | 'report_submitted'
    | 'ai_assessed'
    | 'verified'
    | 'rejected'
    | 'merged'
    | 'split'
    | 'acknowledged'
    | 'team_assigned'
    | 'status_changed'
    | 'note_added'
    | 'complaint_prepared'
    | 'closed'
    | 'reopened';
  title: string;
  description: string;
  isPublicToCitizen: boolean;
}

export interface Report {
  id: string;
  referenceCode?: string;
  citizenId: string;
  citizenName: string;
  incidentId: string;
  incidentReferenceCode?: string;
  category: IncidentCategory;
  title: string;
  description: string;
  wardId: string;
  wardName: string;
  addressLabel: string;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  evidence: Evidence[];
  voiceTranscript?: string;
  consentGiven: boolean;
  submittedAt: string;
  clientCapturedAt?: string;
  originalObservationAt?: string;
  observationFreshnessStatus?: string;
  isDelayedOfflineSubmission?: boolean;
  status: IncidentStatus;
}

export interface Incident {
  id: string;
  referenceCode?: string;
  title: string;
  summary: string;
  category: IncidentCategory;
  severity: SeverityLevel;
  status: IncidentStatus;
  wardId: string;
  wardName: string;
  zone: string;
  addressLabel: string;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  elevationMeters: number;
  linkedReportIds: string[];
  evidence: Evidence[];
  aiAssessment: AIAssessment;
  priorityScore: PriorityScore;
  recommendedDepartment: Department['code'];
  jurisdictionConfidence: number;
  assignedTeamIds: string[];
  assignedTeamNames?: string[];
  mergedFromIds?: string[];
  rejectionReason?: string;
  closeReason?: string;
  createdAt: string;
  updatedAt: string;
  isDemoData: true;
}

export interface Notification {
  id: string;
  recipientScope: 'citizen' | 'authority' | 'all';
  category: 'advisory_forecast' | 'confirmed_incident' | 'report_update' | 'dispatch_alert';
  severity: SeverityLevel;
  title: string;
  message: string;
  wardId?: string;
  wardName?: string;
  incidentId?: string;
  createdAt: string;
  read: boolean;
  isForecastAdvisory: boolean;
}

export interface HistoricalHotspot {
  id: string;
  name: string;
  wardId: string;
  wardName: string;
  mapX: number;
  mapY: number;
  eventsLast5Years: number;
  avgPeakDepthCm: number;
  primaryCause: string;
  recommendedMitigation: string;
  riskTier: SeverityLevel;
}

export interface DataSourceStatus {
  id: string;
  code?: string;
  name: string;
  provider: string;
  category: string;
  sourceUrl?: string;
  apiEndpoint?: string | null;
  licence?: string;
  accessMethod?: string;
  connectionState:
    | 'CONNECTED'
    | 'DEGRADED'
    | 'NOT_CONNECTED'
    | 'STALE'
    | 'ERROR'
    | 'DEMO_ONLY'
    | 'SIMULATED_DEMO'
    | 'DISCONNECTED_NOT_INTEGRATED';
  lastSyncLabel: string;
  lastSuccessfulSyncAt?: string | null;
  lastAttemptedSyncAt?: string | null;
  dataFreshness?: string;
  coverageNote: string;
  honestyDisclosure: string;
  errorDetails?: string | null;
  isEnabled?: boolean;
}

export interface AuthorityUser {
  id: string;
  name: string;
  email: string;
  role: 'Command Officer' | 'Ward Engineer' | 'Dispatch Lead' | 'Read-Only Analyst';
  roleCode?: 'ADMIN' | 'OPERATOR' | 'RESPONDER' | 'CITIZEN';
  department: string;
  assignedZones: string[];
  active: boolean;
  lastActive: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetId: string;
  details: string;
}

export interface SystemSettingsState {
  demoScenarioMode: 'normal_monsoon' | 'heavy_rain_burst' | 'cloudburst_stress';
  simulatedRainfallMmHr: number;
  autoClusterDuplicates: boolean;
  fpiWeights: {
    severity: number;
    exposure: number;
    drainageVulnerability: number;
    confidence: number;
  };
  requireTwoStepClosure: boolean;
}

export interface FloodGuardStoreSnapshot {
  citizens: Citizen[];
  currentCitizenId: string;
  reports: Report[];
  incidents: Incident[];
  wards: Ward[];
  departments: Department[];
  teams: ResponseTeam[];
  assignments: Assignment[];
  complaints: Complaint[];
  events: ResponseEvent[];
  notifications: Notification[];
  hotspots: HistoricalHotspot[];
  dataSources: DataSourceStatus[];
  authorityUsers: AuthorityUser[];
  auditLogs: AuditLogEntry[];
  settings: SystemSettingsState;
  lastUpdatedAt: string;
}

export interface SubmitCitizenReportInput {
  citizenId?: string;
  citizenName?: string;
  category: IncidentCategory;
  title: string;
  description: string;
  wardId: string;
  addressLabel: string;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  photoDataUrl?: string;
  photoCaption?: string;
  voiceTranscript?: string;
  estimatedSeverityHint?: SeverityLevel;
  consentGiven: boolean;
  idempotencyKey?: string;
  locationAccuracyMeters?: number;
  captureSource?: 'live_camera' | 'gallery_import' | 'messaging_attachment' | 'no_media' | 'simulated';
  clientCapturedAt?: string;
  isDelayedOfflineSubmission?: boolean;
  localQueueId?: string;
  userReconfirmed?: boolean;
  originalKb?: number;
  compressedKb?: number;
  clusterProximal?: boolean;
}
