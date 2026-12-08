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
import { ApiFloodGuardService } from './apiService';
import { floodGuardService as mockSingleton } from './mockService';

export interface UnifiedFloodGuardAdapter {
  readonly mode: 'api' | 'mock';
  getSnapshot(): FloodGuardStoreSnapshot;
  subscribe(listener: (snapshot: FloodGuardStoreSnapshot) => void): () => void;
  getLastError(): string | null;
  isAuthenticated(): boolean;
  getAuthenticatedUser(): { id: string; fullName: string; email: string; role: string } | null;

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
  updateAuthorityUser(userId: string, updates: Partial<AuthorityUser>): Promise<void>;
  addAuthorityUser(user: Omit<AuthorityUser, 'id' | 'lastActive'>): Promise<void>;
  updateSettings(updates: Partial<SystemSettingsState>): void;
  resetDemoData(): Promise<void>;
}

export function createFloodGuardClient(options: {
  mode: 'api' | 'mock';
  baseUrl?: string;
  storagePrefix: string;
}): UnifiedFloodGuardAdapter {
  if (options.mode === 'mock') {
    return {
      mode: 'mock',
      getSnapshot: () => mockSingleton.getSnapshot(),
      subscribe: (l) => mockSingleton.subscribe(l),
      getLastError: () => null,
      isAuthenticated: () => true,
      getAuthenticatedUser: () => null,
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
    };
  }

  const api = new ApiFloodGuardService(
    options.baseUrl || 'http://localhost:8000',
    options.storagePrefix
  );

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
      await api.refreshAll();
    },
  };
}
