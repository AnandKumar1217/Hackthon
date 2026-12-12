import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Home,
  ListOrdered,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Truck,
  X,
} from 'lucide-react';
import type { AuthorityUser } from '@floodguard/shared';
import { authorityClient } from './services/client';
import { useFloodGuardStore } from './hooks/useFloodGuardStore';
import { AuthLoginScreen } from './components/AuthLoginScreen';
import { BrandLogo, SeverityBadge, StatusBadge, formatRelativeTime } from './components/Badges';
import { CommandOverviewView } from './components/CommandOverviewView';
import { BengaluruMap2D } from './components/BengaluruMap2D';
import { PriorityQueueView } from './components/PriorityQueueView';
import { IncidentDetailView } from './components/IncidentDetailView';
import {
  AuditLogsView,
  DataSourceMonitoringView,
  SystemSettingsView,
  UserRoleManagementView,
} from './components/GovernanceAndSettingsViews';
import { InteroperabilityView } from './components/InteroperabilityView';
import {
  AIMonitoringHubView,
  AnalyticsHubView,
  GovernanceSecurityHubView,
  NotificationsCenterView,
  TeamsAndDepartmentsView,
  type GovHubTab,
} from './components/CommandHubViews';
import { ComplaintGatewayView, ResponseTimelineView } from './components/DispatchAndCivicViews';

export type ActiveRouteId =
  | 'overview'
  | 'live_map'
  | 'incidents'
  | 'incident_detail'
  | 'response_teams'
  | 'analytics'
  | 'notifications'
  | 'settings';

type AdminTabId =
  | 'profile'
  | 'sources'
  | 'ai'
  | 'departments'
  | 'users'
  | 'audit'
  | 'integrations'
  | 'system'
  | 'governance';

interface NavItem {
  id: ActiveRouteId;
  title: string;
  icon: React.ComponentType<{ size?: number }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'overview', title: 'Overview', icon: Home },
  { id: 'incidents', title: 'Incidents', icon: ListOrdered },
  { id: 'live_map', title: 'Live Map', icon: MapPin },
  { id: 'response_teams', title: 'Response Teams', icon: Truck },
  { id: 'analytics', title: 'Analytics', icon: BarChart3 },
  { id: 'settings', title: 'Settings', icon: Settings },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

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

  const [activeRoute, setActiveRoute] = useState<ActiveRouteId>('overview');
  const [selectedIncidentId, setSelectedIncidentId] = useState<string>('INC-BLR-2026-0101');
  const [selectedScenarioId] = useState<string>('');

  const [teamsSubTab, setTeamsSubTab] = useState<'teams' | 'timeline' | 'complaints'>('teams');
  const [analyticsTab, setAnalyticsTab] = useState<'wards' | 'hotspots'>('wards');
  const [adminTab, setAdminTab] = useState<AdminTabId>('profile');
  const [govHubTab] = useState<GovHubTab>('governance');

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [notifDrawerFilter, setNotifDrawerFilter] = useState<'all' | 'unread' | 'critical' | 'assigned'>('all');
  const [notifDrawerSyncing, setNotifDrawerSyncing] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [toasts, setToasts] = useState<Array<{ id: string; message: string; isError?: boolean }>>([]);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNotifDrawer(false);
        setShowUserMenu(false);
        setSearchFocused(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const pushToast = (message: string, isError = false) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev, { id, message, isError }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  useEffect(() => {
    return authorityClient.onSessionExpired(() => {
      setOperator(null);
      pushToast('Session expired — please sign in again.', true);
    });
  }, []);

  useEffect(() => {
    if (!operator || authorityClient.mode !== 'api') return;
    const syncLatest = () => {
      void authorityClient.refresh().catch(() => { });
    };
    const onFocus = () => syncLatest();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncLatest();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = window.setInterval(syncLatest, 15000);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(intervalId);
    };
  }, [operator]);

  useEffect(() => {
    if (
      store.incidents.length > 0 &&
      !store.incidents.some(
        (i) => i.id === selectedIncidentId || i.referenceCode === selectedIncidentId
      )
    ) {
      setSelectedIncidentId(store.incidents[0].id);
    }
  }, [store.incidents, selectedIncidentId]);

  const searchMatches = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    return store.incidents
      .filter(
        (i) =>
          i.id.toLowerCase().includes(q) ||
          (i.referenceCode ?? '').toLowerCase().includes(q) ||
          i.title.toLowerCase().includes(q) ||
          i.wardName.toLowerCase().includes(q) ||
          i.addressLabel.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [store.incidents, globalSearch]);

  const backendError = authorityClient.getLastError();

  if (!operator) {
    return (
      <AuthLoginScreen
        users={store.authorityUsers}
        onLogin={(user) => {
          setOperator(user);
          pushToast(`Signed in as ${user.name}`);
        }}
      />
    );
  }

  const navigateToView = (target: string) => {
    setMobileMenuOpen(false);
    switch (target) {
      case 'overview':
        setActiveRoute('overview');
        return;
      case 'priority_queue':
      case 'incidents':
        setActiveRoute('incidents');
        return;
      case 'incident_detail':
        setActiveRoute('incident_detail');
        return;
      case 'live_map':
      case 'digital_twin':
        setActiveRoute('live_map');
        return;
      case 'response_teams':
      case 'team_assignment':
        setTeamsSubTab('teams');
        setActiveRoute('response_teams');
        return;
      case 'response_timeline':
        setTeamsSubTab('timeline');
        setActiveRoute('response_teams');
        return;
      case 'complaint_gateway':
        setTeamsSubTab('complaints');
        setActiveRoute('response_teams');
        return;
      case 'analytics':
      case 'ward_analytics':
        setAnalyticsTab('wards');
        setActiveRoute('analytics');
        return;
      case 'historical_hotspots':
        setAnalyticsTab('hotspots');
        setActiveRoute('analytics');
        return;
      case 'notifications':
        setActiveRoute('notifications');
        return;
      case 'data_sources':
        setAdminTab('sources');
        setActiveRoute('settings');
        return;
      case 'ai_monitoring':
        setAdminTab('ai');
        setActiveRoute('settings');
        return;
      case 'teams_departments':
        setAdminTab('departments');
        setActiveRoute('settings');
        return;
      case 'users_roles':
      case 'user_roles':
        setAdminTab('users');
        setActiveRoute('settings');
        return;
      case 'audit_logs':
        setAdminTab('audit');
        setActiveRoute('settings');
        return;
      case 'integrations':
        setAdminTab('integrations');
        setActiveRoute('settings');
        return;
      case 'governance':
        setAdminTab('governance');
        setActiveRoute('settings');
        return;
      case 'system_settings':
      case 'settings':
        setAdminTab('profile');
        setActiveRoute('settings');
        return;
      default:
        setActiveRoute('overview');
    }
  };

  const openIncidentDetail = (id: string) => {
    setSelectedIncidentId(id);
    setActiveRoute('incident_detail');
    setMobileMenuOpen(false);
    setSearchFocused(false);
  };

  const unverifiedCount = store.incidents.filter((i) => i.status === 'unverified').length;
  const authorityNotifications = store.notifications.filter((n) => n.recipientScope !== 'citizen');
  const unreadNotifCount = authorityNotifications.filter((n) => !n.read).length;
  const drawerNotifications = authorityNotifications.filter((n) => {
    if (notifDrawerFilter === 'unread') return !n.read;
    if (notifDrawerFilter === 'critical') return n.severity === 'critical' || n.severity === 'high';
    if (notifDrawerFilter === 'assigned') return n.category === 'dispatch_alert';
    return true;
  });

  const activeNavId: ActiveRouteId =
    activeRoute === 'incident_detail'
      ? 'incidents'
      : activeRoute === 'notifications'
        ? 'overview'
        : activeRoute;

  const pageTitles: Record<ActiveRouteId, string> = {
    overview: 'Overview',
    incidents: 'Incidents',
    incident_detail: 'Incident Review',
    live_map: 'Live Map',
    response_teams: 'Response Teams',
    analytics: 'Analytics',
    notifications: 'Notifications',
    settings: 'Settings',
  };

  const connStatus = authorityClient.getConnectionStatus?.();
  const initials = getInitials(operator.name);

  return (
    <div className={`fg-shell ${sidebarCollapsed ? 'collapsed' : ''}`}>
      {mobileMenuOpen && (
        <div
          className="fg-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* White Light-Theme Sidebar (Exactly 6 Primary Sections) */}
      <aside className={`fg-sidebar ${mobileMenuOpen ? 'mobile-open' : ''}`} aria-label="Authority navigation">
        <div
          style={{
            padding: '15px 14px',
            borderBottom: '1px solid #E2E8F0',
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
                <div style={{ fontFamily: 'var(--fg-font-display)', fontWeight: 800, fontSize: 16.5, letterSpacing: '-0.02em', color: '#172B4D' }}>
                  FLOODGUARD
                </div>
                <div style={{ fontSize: 10.5, color: '#0D9488', fontWeight: 700, letterSpacing: '0.04em' }}>
                  COMMAND CENTER
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Toggle sidebar width"
            onClick={() => {
              if (mobileMenuOpen) setMobileMenuOpen(false);
              else setSidebarCollapsed((c) => !c);
            }}
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: 8,
              color: '#64748B',
              padding: 5,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {mobileMenuOpen ? (
              <X size={14} />
            ) : sidebarCollapsed ? (
              <PanelLeftOpen size={14} />
            ) : (
              <PanelLeftClose size={14} />
            )}
          </button>
        </div>

        <nav style={{ padding: '14px 10px', flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {!sidebarCollapsed && <div className="fg-nav-section-label">Operations</div>}
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const isActive = activeNavId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                aria-current={isActive ? 'page' : undefined}
                className={`fg-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => {
                  setActiveRoute(item.id);
                  setMobileMenuOpen(false);
                }}
              >
                <Icon size={17} />
                {!sidebarCollapsed && (
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.title}
                  </span>
                )}
                {!sidebarCollapsed && item.id === 'incidents' && unverifiedCount > 0 && (
                  <span
                    className="fg-mono"
                    style={{
                      fontSize: 10.5,
                      background: isActive ? '#DBEAFE' : '#FFFBEB',
                      color: isActive ? '#2563EB' : '#D97706',
                      border: `1px solid ${isActive ? '#BFDBFE' : '#FDE68A'}`,
                      padding: '1px 7px',
                      borderRadius: 99,
                      fontWeight: 700,
                    }}
                  >
                    {unverifiedCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Officer Card & Sign Out */}
        <div style={{ padding: 14, borderTop: '1px solid #E2E8F0', background: '#F8FAFC' }}>
          {!sidebarCollapsed && (
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#172B4D' }}>{operator.name.split(',')[0]}</div>
              <div style={{ fontSize: 11, color: '#64748B' }}>{operator.role} • Bengaluru</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              void authorityClient.logout();
              setOperator(null);
            }}
            className="fg-btn fg-btn-secondary"
            style={{
              width: '100%',
              padding: '7px 10px',
              fontSize: 12.5,
            }}
          >
            <LogOut size={14} />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Light Workspace */}
      <div className="fg-main">
        <header className="fg-topbar">
          {/* Left: Mobile Drawer Button & Simple Page Name */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              aria-label="Open navigation menu"
              className="fg-btn fg-btn-secondary fg-mobile-menu-btn"
              style={{ padding: 7 }}
              onClick={() => setMobileMenuOpen((o) => !o)}
            >
              <Menu size={16} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <span style={{ color: '#64748B', fontWeight: 600 }}>Bengaluru Command</span>
              <span style={{ color: '#CBD5E1' }}>/</span>
              <span style={{ color: '#0F172A', fontWeight: 700 }}>{pageTitles[activeRoute]}</span>
            </div>
          </div>

          {/* Right: Quick Search, Demo/Live pill, Alerts Bell, Account Circle */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div ref={searchBoxRef} style={{ position: 'relative', width: 230 }}>
              <Search
                size={14}
                color="#64748B"
                style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
              />
              <input
                type="search"
                aria-label="Search area or incident ID"
                className="fg-input"
                style={{ paddingLeft: 32, paddingTop: 7, paddingBottom: 7, fontSize: 12.5, borderRadius: 10, background: '#F8FAFC' }}
                value={globalSearch}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setGlobalSearch(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search area or ID..."
              />
              {searchFocused && globalSearch.trim().length > 0 && (
                <div
                  role="listbox"
                  aria-label="Search results"
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    right: 0,
                    background: '#FFFFFF',
                    border: '1px solid #CBD5E1',
                    borderRadius: 12,
                    boxShadow: '0 16px 36px -8px rgba(15, 23, 42, 0.16)',
                    zIndex: 50,
                    padding: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  {searchMatches.length === 0 ? (
                    <div style={{ padding: 10, fontSize: 12.5, color: '#64748B' }}>
                      No matching flood reports found.
                    </div>
                  ) : (
                    searchMatches.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => openIncidentDetail(inc.id)}
                        style={{
                          textAlign: 'left',
                          background: '#F8FAFC',
                          border: '1px solid #E2E8F0',
                          borderRadius: 9,
                          padding: '9px 11px',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                          <span className="fg-mono" style={{ color: '#0066E8', fontWeight: 700 }}>
                            {inc.referenceCode || inc.id}
                          </span>
                          <SeverityBadge severity={inc.severity} />
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A' }}>
                          {inc.wardName.split('/')[0].trim()} — {inc.title}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              title="Click to sync latest citizen reports and updates"
              onClick={() => {
                void authorityClient.refresh().then(() => {
                  pushToast('Synced latest citizen reports and operations.');
                }).catch(() => { });
              }}
              className="fg-badge"
              style={{
                background: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#ECFDF5' : '#FFFBEB',
                color: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#047857' : '#B45309',
                borderColor: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#A7F3D0' : '#FDE68A',
                fontSize: 11.5,
                padding: '5px 11px',
                cursor: 'pointer',
              }}
            >
              {authorityClient.mode === 'mock'
                ? 'Demo Workspace'
                : connStatus?.wsConnected
                  ? 'Live Sync'
                  : 'REST Sync'}
            </button>

            <button
              type="button"
              aria-label={`Open notifications (${unreadNotifCount} unread)`}
              className="fg-btn fg-btn-secondary"
              style={{ padding: '7px 10px', fontSize: 12, position: 'relative' }}
              onClick={() => setShowNotifDrawer(true)}
            >
              <Bell size={15} />
              {unreadNotifCount > 0 && (
                <span
                  className="fg-mono"
                  style={{
                    background: '#EF4444',
                    color: '#FFFFFF',
                    fontSize: 10,
                    fontWeight: 700,
                    borderRadius: 99,
                    padding: '1px 5px',
                  }}
                >
                  {unreadNotifCount}
                </span>
              )}
            </button>

            <div ref={userMenuRef} style={{ position: 'relative' }}>
              <button
                type="button"
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
                aria-label={`Operator menu for ${operator.name}`}
                onClick={() => setShowUserMenu((v) => !v)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 999,
                  background: '#EBF4FF',
                  border: '1px solid #BFDBFE',
                  color: '#0066E8',
                  fontSize: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {initials}
              </button>
              {showUserMenu && (
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 6px)',
                    width: 220,
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: 12,
                    boxShadow: '0 16px 36px -8px rgba(15, 23, 42, 0.16)',
                    padding: 8,
                    zIndex: 55,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ padding: '6px 8px', borderBottom: '1px solid #E2E8F0' }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#0F172A' }}>{operator.name}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{operator.email}</div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="fg-btn fg-btn-secondary"
                    style={{ justifyContent: 'flex-start', border: 'none', padding: '8px 10px', fontSize: 12.5 }}
                    onClick={() => {
                      setShowUserMenu(false);
                      setAdminTab('profile');
                      setActiveRoute('settings');
                    }}
                  >
                    <Settings size={14} /> Account &amp; Settings
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="fg-btn fg-btn-danger"
                    style={{ justifyContent: 'flex-start', border: 'none', padding: '8px 10px', fontSize: 12.5 }}
                    onClick={() => {
                      setShowUserMenu(false);
                      void authorityClient.logout();
                      setOperator(null);
                    }}
                  >
                    <LogOut size={14} /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="fg-content">
          {backendError && authorityClient.mode === 'api' && (
            <div
              role="alert"
              style={{
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                color: '#991B1B',
                borderRadius: 10,
                padding: '10px 14px',
                marginBottom: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                fontSize: 12.5,
              }}
            >
              <span>Connection issue: {backendError}</span>
              <button
                type="button"
                className="fg-btn fg-btn-danger"
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => void authorityClient.refresh()}
              >
                Retry
              </button>
            </div>
          )}

          {activeRoute === 'overview' && (
            <CommandOverviewView
              store={store}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onOpenIncidentDetail={openIncidentDetail}
              onNavigate={navigateToView}
              selectedScenarioId={selectedScenarioId}
            />
          )}

          {activeRoute === 'incidents' && (
            <PriorityQueueView
              store={store}
              operatorName={operator.name}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeRoute === 'incident_detail' && (
            <IncidentDetailView
              store={store}
              incidentId={selectedIncidentId}
              operatorName={operator.name}
              onBack={() => setActiveRoute('incidents')}
              onSelectIncident={setSelectedIncidentId}
              onToast={pushToast}
            />
          )}

          {activeRoute === 'live_map' && (
            <BengaluruMap2D
              incidents={store.incidents}
              wards={store.wards}
              teams={store.teams}
              hotspots={store.hotspots}
              selectedIncidentId={selectedIncidentId}
              onSelectIncident={setSelectedIncidentId}
              onOpenIncidentDetail={openIncidentDetail}
              height={590}
              simulatedRainfallMmHr={store.settings.simulatedRainfallMmHr}
              selectedScenarioId={selectedScenarioId}
              showRightInspector
            />
          )}

          {activeRoute === 'response_teams' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="fg-tab-bar" role="tablist" aria-label="Team options">
                {(
                  [
                    ['teams', 'Field Teams'],
                    ['timeline', 'Recent Updates'],
                    ['complaints', 'Civic Complaints'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={teamsSubTab === id}
                    className={`fg-tab-btn ${teamsSubTab === id ? 'active' : ''}`}
                    onClick={() => setTeamsSubTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {teamsSubTab === 'teams' && (
                <TeamsAndDepartmentsView
                  store={store}
                  operatorName={operator.name}
                  onOpenIncidentDetail={openIncidentDetail}
                  onToast={pushToast}
                />
              )}
              {teamsSubTab === 'timeline' && (
                <ResponseTimelineView store={store} onOpenIncidentDetail={openIncidentDetail} />
              )}
              {teamsSubTab === 'complaints' && (
                <ComplaintGatewayView
                  store={store}
                  operatorName={operator.name}
                  onOpenIncidentDetail={openIncidentDetail}
                  onToast={pushToast}
                />
              )}
            </div>
          )}

          {activeRoute === 'analytics' && (
            <AnalyticsHubView store={store} initialTab={analyticsTab} />
          )}

          {activeRoute === 'notifications' && (
            <NotificationsCenterView
              store={store}
              onOpenIncidentDetail={openIncidentDetail}
              onToast={pushToast}
            />
          )}

          {activeRoute === 'settings' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <h2 style={{ margin: '0 0 4px', fontSize: 26, fontWeight: 800, color: '#0F172A' }}>
                  Admin &amp; Settings
                </h2>
                <div style={{ fontSize: 13.5, color: '#64748B' }}>
                  Manage account details, connected data sources, AI tools, users, and system logs.
                </div>
              </div>

              <div className="fg-tab-bar" role="tablist" aria-label="Administration sections">
                {(
                  [
                    ['profile', 'Account'],
                    ['sources', 'Data Sources'],
                    ['ai', 'AI Check'],
                    ['departments', 'Teams & Depts'],
                    ['users', 'Users & Roles'],
                    ['audit', 'Audit Log'],
                    ['integrations', 'Data Export'],
                    ['system', 'Preferences'],
                    ['governance', 'Privacy & Safety'],
                  ] as Array<[AdminTabId, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={adminTab === id}
                    className={`fg-tab-btn ${adminTab === id ? 'active' : ''}`}
                    onClick={() => setAdminTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {adminTab === 'profile' && (
                <div className="fg-card">
                  <h3 style={{ margin: '0 0 12px', fontSize: 17 }}>Signed-in Officer</h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
                    <div>
                      <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>Name</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>{operator.name}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>Role</div>
                      <div style={{ fontSize: 15, fontWeight: 700, color: '#0066E8' }}>{operator.role}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>Department</div>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>{operator.department}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>Email</div>
                      <div className="fg-mono" style={{ fontSize: 13, color: '#334155' }}>{operator.email}</div>
                    </div>
                  </div>
                </div>
              )}

              {adminTab === 'sources' && <DataSourceMonitoringView store={store} />}
              {adminTab === 'ai' && (
                <AIMonitoringHubView
                  store={store}
                  operatorName={operator.name}
                  onOpenIncidentDetail={openIncidentDetail}
                  onToast={pushToast}
                />
              )}
              {adminTab === 'departments' && (
                <TeamsAndDepartmentsView
                  store={store}
                  operatorName={operator.name}
                  onOpenIncidentDetail={openIncidentDetail}
                  onToast={pushToast}
                />
              )}
              {adminTab === 'users' && <UserRoleManagementView store={store} onToast={pushToast} />}
              {adminTab === 'audit' && <AuditLogsView store={store} />}
              {adminTab === 'integrations' && <InteroperabilityView store={store} onToast={pushToast} />}
              {adminTab === 'system' && <SystemSettingsView store={store} onToast={pushToast} />}
              {adminTab === 'governance' && (
                <GovernanceSecurityHubView store={store} initialTab={govHubTab} onToast={pushToast} />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Slide-Over Alerts Drawer */}
      {showNotifDrawer && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="authority-notif-title"
          style={{ justifyContent: 'flex-end', alignItems: 'stretch', padding: 0 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowNotifDrawer(false);
          }}
        >
          <div
            style={{
              width: 'min(400px, 100vw)',
              background: '#FFFFFF',
              borderLeft: '1px solid #E2E8F0',
              boxShadow: '-12px 0 40px rgba(15, 23, 42, 0.16)',
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Bell size={17} color="#0066E8" />
                <h3 id="authority-notif-title" style={{ margin: 0, fontSize: 16, color: '#0F172A' }}>
                  Updates ({unreadNotifCount} unread)
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close notifications drawer"
                className="fg-btn fg-btn-secondary"
                style={{ padding: 6 }}
                onClick={() => setShowNotifDrawer(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="fg-btn fg-btn-cyan"
                  style={{ padding: '4px 10px', fontSize: 11.5 }}
                  onClick={() => {
                    setShowNotifDrawer(false);
                    setActiveRoute('notifications');
                  }}
                >
                  Open All
                </button>
                <button
                  type="button"
                  disabled={notifDrawerSyncing}
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  onClick={async () => {
                    setNotifDrawerSyncing(true);
                    try {
                      await authorityClient.refresh();
                    } finally {
                      setNotifDrawerSyncing(false);
                    }
                  }}
                >
                  {notifDrawerSyncing ? 'Checking…' : 'Check Now'}
                </button>
              </div>
              {unreadNotifCount > 0 && (
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '4px 9px', fontSize: 11.5 }}
                  onClick={async () => {
                    try {
                      await authorityClient.markAllNotificationsRead();
                      pushToast('Marked all updates as read');
                    } catch (err: any) {
                      pushToast(err?.message || 'Failed to mark updates read', true);
                    }
                  }}
                >
                  Mark All Read
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['all', `All (${authorityNotifications.length})`],
                  ['unread', `Unread (${unreadNotifCount})`],
                  ['critical', 'Urgent'],
                  ['assigned', 'Teams'],
                ] as const
              ).map(([fid, flabel]) => (
                <button
                  key={fid}
                  type="button"
                  className={`fg-btn ${notifDrawerFilter === fid ? 'fg-btn-primary' : 'fg-btn-secondary'}`}
                  style={{ padding: '3px 9px', fontSize: 11 }}
                  onClick={() => setNotifDrawerFilter(fid)}
                >
                  {flabel}
                </button>
              ))}
            </div>

            {drawerNotifications.length === 0 ? (
              <div className="fg-card" style={{ textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                No updates here.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {drawerNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="fg-card"
                    style={{
                      padding: 12,
                      borderColor: n.read ? '#E2E8F0' : '#BFDBFE',
                      background: n.read ? '#FFFFFF' : '#F8FAFF',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 13.5, color: '#0F172A' }}>{n.title}</strong>
                      <span style={{ fontSize: 11, color: '#64748B', whiteSpace: 'nowrap' }}>
                        {formatRelativeTime(n.createdAt)}
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, color: '#475569' }}>{n.message}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 2 }}>
                      <StatusBadge status={n.read ? 'acknowledged' : 'unverified'} />
                      <div style={{ display: 'flex', gap: 6 }}>
                        {!n.read && (
                          <button
                            type="button"
                            className="fg-btn fg-btn-secondary"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={async () => {
                              try {
                                await authorityClient.markNotificationRead(n.id);
                              } catch (err: any) {
                                pushToast(err?.message || 'Unable to update', true);
                              }
                            }}
                          >
                            Mark Read
                          </button>
                        )}
                        {n.incidentId && (
                          <button
                            type="button"
                            className="fg-btn fg-btn-primary"
                            style={{ padding: '4px 9px', fontSize: 11 }}
                            onClick={() => {
                              if (!n.read) void authorityClient.markNotificationRead(n.id);
                              setShowNotifDrawer(false);
                              openIncidentDetail(n.incidentId!);
                            }}
                          >
                            Open
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast Stack */}
      <div className="fg-toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`fg-toast ${t.isError ? 'fg-toast-error' : ''}`}>
            {t.isError ? (
              <AlertTriangle size={16} color="#DC2626" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <CheckCircle2 size={16} color="#0066E8" style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <span style={{ flex: 1 }}>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
