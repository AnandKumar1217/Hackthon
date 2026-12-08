import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Box,
  Building2,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  FileSearch,
  FileText,
  Flame,
  GitMerge,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Map as MapIcon,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type { AuthorityUser } from '@floodguard/shared';
import { authorityClient } from './services/client';
import { useFloodGuardStore } from './hooks/useFloodGuardStore';
import { AuthLoginScreen } from './components/AuthLoginScreen';
import { BrandLogo } from './components/Badges';
import { CommandOverviewView } from './components/CommandOverviewView';
import { BengaluruMap2D } from './components/BengaluruMap2D';
import { DigitalTwin3D } from './components/DigitalTwin3D';
import { PriorityQueueView } from './components/PriorityQueueView';
import { IncidentDetailView } from './components/IncidentDetailView';
import {
  AIIntelligenceView,
  DuplicateReviewView,
  JurisdictionView,
} from './components/IntelligenceAndTriageViews';
import {
  ComplaintGatewayView,
  ResponseTimelineView,
  TeamAssignmentView,
} from './components/DispatchAndCivicViews';
import {
  HistoricalHotspotsView,
  WardAnalyticsView,
} from './components/AnalyticsAndHotspotsViews';
import {
  AuditLogsView,
  DataSourceMonitoringView,
  ModelPerformanceView,
  SystemSettingsView,
  UserRoleManagementView,
} from './components/GovernanceAndSettingsViews';

type ViewId =
  | 'overview'
  | 'live_map'
  | 'digital_twin'
  | 'priority_queue'
  | 'incident_detail'
  | 'ai_intelligence'
  | 'duplicate_review'
  | 'jurisdiction'
  | 'team_assignment'
  | 'response_timeline'
  | 'complaint_gateway'
  | 'ward_analytics'
  | 'historical_hotspots'
  | 'data_sources'
  | 'model_performance'
  | 'user_roles'
  | 'audit_logs'
  | 'system_settings';

interface NavGroup {
  label: string;
  items: Array<{ id: ViewId; title: string; icon: React.ComponentType<{ size?: number }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Operations',
    items: [
      { id: 'overview', title: 'Command Overview', icon: LayoutDashboard },
      { id: 'live_map', title: 'Live Incident Map', icon: MapIcon },
      { id: 'digital_twin', title: '3D Digital Twin', icon: Box },
      { id: 'priority_queue', title: 'Incident Priority Queue', icon: ListOrdered },
      { id: 'incident_detail', title: 'Incident Detail & Review', icon: FileSearch },
    ],
  },
  {
    label: 'Intelligence & Triage',
    items: [
      { id: 'ai_intelligence', title: 'AI Intelligence Assessment', icon: Cpu },
      { id: 'duplicate_review', title: 'Duplicate Incident Review', icon: GitMerge },
      { id: 'jurisdiction', title: 'Jurisdiction Recommendation', icon: Building2 },
    ],
  },
  {
    label: 'Dispatch & Civic Action',
    items: [
      { id: 'team_assignment', title: 'Team Assignment', icon: Truck },
      { id: 'response_timeline', title: 'Response Timeline', icon: Clock },
      { id: 'complaint_gateway', title: 'Complaint Gateway', icon: FileText },
    ],
  },
  {
    label: 'Analytics & Planning',
    items: [
      { id: 'ward_analytics', title: 'Ward Analytics', icon: BarChart3 },
      { id: 'historical_hotspots', title: 'Historical Hotspots', icon: Flame },
    ],
  },
  {
    label: 'Platform & Governance',
    items: [
      { id: 'data_sources', title: 'Data-Source Monitoring', icon: Database },
      { id: 'model_performance', title: 'Model Performance', icon: Activity },
      { id: 'user_roles', title: 'User & Role Management', icon: Users },
      { id: 'audit_logs', title: 'Audit Logs', icon: FileSearch },
      { id: 'system_settings', title: 'System Settings', icon: Settings },
    ],
  },
];

export function App() {
  const store = useFloodGuardStore();
  const [operator, setOperator] = useState<AuthorityUser | null>(() => {
    const auth = authorityClient.getAuthenticatedUser();
    if (!auth || auth.role === 'CITIZEN') return null;
    return {
      id: auth.id,
      name: auth.fullName,
      email: auth.email,
      role: auth.role === 'ADMIN' ? 'Command Officer' : 'Ward Engineer',
      department: 'Bengaluru Flood Command Cell',
      assignedZones: ['All Zones'],
      active: true,
      lastActive: 'Active now',
    };
  });
  const [activeView, setActiveView] = useState<ViewId>('overview');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('INC-BLR-2026-0101');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toasts, setToasts] = useState<Array<{ id: string; message: string }>>([]);

  const pushToast = (message: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  if (!operator) {
    return (
      <AuthLoginScreen
        users={store.authorityUsers}
        onLogin={(user) => {
          setOperator(user);
          pushToast(`Signed in as ${user.name} (${user.role})`);
        }}
      />
    );
  }

  const openIncidentDetail = (id: string) => {
    setSelectedIncidentId(id);
    setActiveView('incident_detail');
    setMobileMenuOpen(false);
  };

  const unverifiedCount = store.incidents.filter((i) => i.status === 'unverified').length;

  const activeTitle =
    NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeView)?.title ??
    'Command Overview';

  return (
    <div className={`fg-shell ${sidebarCollapsed ? 'collapsed' : ''}`}>
      {/* Sidebar */}
      <aside className={`fg-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`}>
        <div
          style={{
            padding: '16px 14px',
            borderBottom: '1px solid #1B2E4B',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden' }}>
            <BrandLogo size={32} />
            {!sidebarCollapsed && (
              <div>
                <div style={{ fontWeight: 800, fontSize: 14, letterSpacing: '0.06em' }}>
                  FLOODGUARD
                </div>
                <div style={{ fontSize: 10, color: '#22D3EE', fontWeight: 700 }}>
                  BENGALURU OPS
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Toggle sidebar"
            className="fg-btn fg-btn-secondary"
            style={{ padding: 6 }}
            onClick={() => {
              if (mobileMenuOpen) setMobileMenuOpen(false);
              else setSidebarCollapsed((c) => !c);
            }}
          >
            {mobileMenuOpen ? (
              <X size={15} />
            ) : sidebarCollapsed ? (
              <PanelLeftOpen size={15} />
            ) : (
              <PanelLeftClose size={15} />
            )}
          </button>
        </div>

        <nav style={{ padding: '12px 10px', flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed && (
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: '#64748B',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    padding: '0 10px 6px',
                  }}
                >
                  {group.label}
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.title}
                      className={`fg-nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        setActiveView(item.id);
                        setMobileMenuOpen(false);
                      }}
                    >
                      <Icon size={16} />
                      {!sidebarCollapsed && (
                        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.title}
                        </span>
                      )}
                      {!sidebarCollapsed && item.id === 'priority_queue' && unverifiedCount > 0 && (
                        <span
                          className="fg-mono"
                          style={{
                            fontSize: 10,
                            background: 'rgba(245,158,11,0.2)',
                            color: '#FCD34D',
                            padding: '1px 6px',
                            borderRadius: 99,
                          }}
                        >
                          {unverifiedCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div style={{ padding: 12, borderTop: '1px solid #1B2E4B' }}>
          {!sidebarCollapsed && (
            <div style={{ marginBottom: 10, fontSize: 12 }}>
              <div style={{ fontWeight: 700 }}>{operator.name}</div>
              <div style={{ fontSize: 11, color: '#22D3EE' }}>{operator.role}</div>
            </div>
          )}
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            style={{ width: '100%', padding: '7px 10px', fontSize: 12 }}
            onClick={() => {
              void authorityClient.logout();
              setOperator(null);
            }}
          >
            <LogOut size={14} />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="fg-main">
        <header className="fg-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              aria-label="Open navigation menu"
              className="fg-btn fg-btn-secondary"
              style={{ padding: 7, display: 'inline-flex' }}
              onClick={() => setMobileMenuOpen((o) => !o)}
            >
              <Menu size={16} />
            </button>
            <div>
              <h1 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{activeTitle}</h1>
              <div style={{ fontSize: 11, color: '#94A3B8' }}>
                Bengaluru Urban Flood Intelligence • Predict. Understand. Prioritize. Respond. Prevent.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span
              className="fg-badge"
              style={{
                background: 'rgba(245, 158, 11, 0.14)',
                color: '#FCD34D',
                borderColor: 'rgba(245, 158, 11, 0.35)',
              }}
            >
              <AlertTriangle size={12} /> SYNTHETIC DEMO DATA
            </span>
            <button
              type="button"
              className="fg-btn fg-btn-cyan"
              style={{ padding: '6px 11px', fontSize: 12 }}
              onClick={() => setActiveView(activeView === 'digital_twin' ? 'live_map' : 'digital_twin')}
            >
              {activeView === 'digital_twin' ? <MapIcon size={14} /> : <Box size={14} />}
              <span>{activeView === 'digital_twin' ? '2D Map' : '3D Twin'}</span>
            </button>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '6px 11px', fontSize: 12 }}
              onClick={() => {
                void authorityClient.refresh();
                pushToast('Synced with FLOODGUARD backend database');
              }}
            >
              Sync Live
            </button>
          </div>
        </header>

        <main className="fg-content">
          <div className="fg-demo-banner">
            <span>
              <strong>DEMONSTRATION MODE:</strong> Showing synthetic Bengaluru flood scenario (
              {store.incidents.length} incidents, {store.reports.length} reports). External municipal
              APIs, CCTV & live weather radars are not connected.
            </span>
            <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE' }}>
              Last update: {new Date(store.lastUpdatedAt).toLocaleTimeString('en-IN')}
            </span>
          </div>

          {activeView === 'overview' && (
            <CommandOverviewView
              store={store}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onOpenIncidentDetail={openIncidentDetail}
              onNavigate={(v) => setActiveView(v as ViewId)}
            />
          )}

          {activeView === 'live_map' && (
            <BengaluruMap2D
              incidents={store.incidents}
              wards={store.wards}
              teams={store.teams}
              hotspots={store.hotspots}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onOpenIncidentDetail={openIncidentDetail}
              onSwitchTo3D={() => setActiveView('digital_twin')}
              height={640}
              simulatedRainfallMmHr={store.settings.simulatedRainfallMmHr}
            />
          )}

          {activeView === 'digital_twin' && (
            <DigitalTwin3D
              incidents={store.incidents}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onOpenIncidentDetail={openIncidentDetail}
              onSwitchTo2D={() => setActiveView('live_map')}
            />
          )}

          {activeView === 'priority_queue' && (
            <PriorityQueueView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'incident_detail' && (
            <IncidentDetailView
              store={store}
              incidentId={selectedIncidentId}
              operatorName={operator.name}
              onBack={() => setActiveView('priority_queue')}
              onSelectIncident={setSelectedIncidentId}
              onToast={pushToast}
            />
          )}

          {activeView === 'ai_intelligence' && (
            <AIIntelligenceView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'duplicate_review' && (
            <DuplicateReviewView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'jurisdiction' && (
            <JurisdictionView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'team_assignment' && (
            <TeamAssignmentView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'response_timeline' && (
            <ResponseTimelineView store={store} onOpenIncidentDetail={openIncidentDetail} />
          )}

          {activeView === 'complaint_gateway' && (
            <ComplaintGatewayView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeView === 'ward_analytics' && <WardAnalyticsView store={store} />}

          {activeView === 'historical_hotspots' && <HistoricalHotspotsView store={store} />}

          {activeView === 'data_sources' && <DataSourceMonitoringView store={store} />}

          {activeView === 'model_performance' && <ModelPerformanceView />}

          {activeView === 'user_roles' && (
            <UserRoleManagementView store={store} onToast={pushToast} />
          )}

          {activeView === 'audit_logs' && <AuditLogsView store={store} />}

          {activeView === 'system_settings' && (
            <SystemSettingsView store={store} onToast={pushToast} />
          )}
        </main>
      </div>

      {/* Toast Stack */}
      <div className="fg-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="fg-toast">
            <CheckCircle2 size={16} color="#22D3EE" style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ flex: 1 }}>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
