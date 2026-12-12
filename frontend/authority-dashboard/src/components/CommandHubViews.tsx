import React, { useMemo, useState, useEffect } from 'react';
import { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';
import { HonestyTag, SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';
import { IncidentDetailView } from './IncidentDetailView';
import {
  ComplaintGatewayView,
  ResponseTimelineView,
  TeamAssignmentView,
} from './DispatchAndCivicViews';
import {
  AIIntelligenceView,
  DuplicateReviewView,
  JurisdictionView,
} from './IntelligenceAndTriageViews';
import { HistoricalHotspotsView, WardAnalyticsView } from './AnalyticsAndHotspotsViews';
import { ModelPerformanceView } from './GovernanceAndSettingsViews';
import { GovernanceTrustView } from './GovernanceTrustView';
import { GovernmentIntegrationView } from './GovernmentIntegrationView';
import { ReliabilityView } from './ReliabilityView';
import { SecurityRiskView } from './SecurityRiskView';
import { FieldPilotView } from './FieldPilotView';

export type ToastHandler = (msg: string, isError?: boolean) => void;

type NotifFilter = 'all' | 'unread' | 'critical' | 'reports' | 'assignments';

export const NotificationsCenterView: React.FC<{
  store: FloodGuardStoreSnapshot;
  onOpenIncidentDetail: (id: string) => void;
  onToast: ToastHandler;
}> = ({ store, onOpenIncidentDetail, onToast }) => {
  const [filter, setFilter] = useState<NotifFilter>('all');

  const authorityNotifications = useMemo(
    () =>
      store.notifications.filter(
        (n) => n.recipientScope === 'authority' || n.recipientScope === 'all',
      ),
    [store.notifications],
  );

  const unreadCount = useMemo(
    () => authorityNotifications.filter((n) => !n.read).length,
    [authorityNotifications],
  );

  const pendingVerificationCount = useMemo(
    () => store.incidents.filter((i) => i.status === 'unverified').length,
    [store.incidents],
  );

  const filtered = useMemo(() => {
    return authorityNotifications.filter((n) => {
      if (filter === 'unread') return !n.read;
      if (filter === 'critical') return n.severity === 'critical' || n.severity === 'high';
      if (filter === 'reports') return n.category === 'report_update' || n.category === 'confirmed_incident';
      if (filter === 'assignments') return n.category === 'dispatch_alert';
      return true;
    });
  }, [authorityNotifications, filter]);

  const handleMarkAll = async () => {
    try {
      await authorityClient.markAllNotificationsRead();
      onToast('All authority notifications marked as read');
    } catch {
      onToast('Unable to mark all notifications as read', true);
    }
  };

  const handleMarkRead = async (id: string) => {
    try {
      await authorityClient.markNotificationRead(id);
    } catch {
      onToast('Unable to update notification status', true);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="fg-hero-banner">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="fg-pulse-dot" />
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#0369A1' }}>
                Authority Operations Inbox
              </span>
              <HonestyTag type="SIMULATED_DATA" label="Demo Telemetry Feed" />
            </div>
            <h2 style={{ margin: 0, fontSize: 22, color: '#0F172A' }}>
              Notifications &amp; Operational Alerts
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#475569' }}>
              {unreadCount} unread alerts • {pendingVerificationCount} incidents awaiting human verification
            </p>
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-primary"
            onClick={handleMarkAll}
            disabled={unreadCount === 0}
          >
            Mark All Read ({unreadCount})
          </button>
        </div>
      </div>

      <div className="fg-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div className="fg-tab-bar" role="tablist" aria-label="Notification filters">
          {(
            [
              ['all', `All (${authorityNotifications.length})`],
              ['unread', `Unread (${unreadCount})`],
              ['critical', 'Critical & High'],
              ['reports', 'New Reports & Updates'],
              ['assignments', 'Assignments'],
            ] as [NotifFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`fg-tab-btn ${filter === id ? 'active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filtered.length === 0 ? (
          <div className="fg-card" style={{ textAlign: 'center', padding: 36, color: '#64748B' }}>
            No notifications match this filter.
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className="fg-card fg-card-3d-tilt"
              style={{
                background: n.read ? '#FFFFFF' : 'linear-gradient(135deg, #F0F9FF 0%, #FFFFFF 100%)',
                borderColor: n.read ? '#DCE6F2' : '#7DD3FC',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 16,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ flex: 1, minWidth: 260 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  {!n.read && (
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: '#0284C7',
                        display: 'inline-block',
                      }}
                    />
                  )}
                  <SeverityBadge severity={n.severity} />
                  <span className="fg-badge" style={{ background: '#F1F5F9', color: '#334155', border: '1px solid #CBD5E1' }}>
                    {n.category.replace(/_/g, ' ').toUpperCase()}
                  </span>
                  {n.isForecastAdvisory && (
                    <HonestyTag type="SIMULATED_DATA" label="Advisory / Forecast" />
                  )}
                  {n.wardName && (
                    <span style={{ fontSize: 12, color: '#475569', fontWeight: 600 }}>
                      {n.wardName}
                    </span>
                  )}
                  <span style={{ fontSize: 11, color: '#64748B' }}>
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>{n.title}</div>
                <div style={{ fontSize: 13, color: '#334155', marginTop: 4, lineHeight: 1.45 }}>{n.message}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {!n.read && (
                  <button
                    type="button"
                    className="fg-btn fg-btn-ghost"
                    style={{ fontSize: 12 }}
                    onClick={() => handleMarkRead(n.id)}
                  >
                    Mark Read
                  </button>
                )}
                {n.incidentId && (
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    style={{ fontSize: 12 }}
                    onClick={() => {
                      if (!n.read) handleMarkRead(n.id);
                      onOpenIncidentDetail(n.incidentId!);
                    }}
                  >
                    Review Incident
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export type ResponseOpsTab = 'review' | 'assignment' | 'timeline' | 'triage' | 'complaints';

export const ResponseOperationsHubView: React.FC<{
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  selectedIncidentId: string | null;
  initialTab?: ResponseOpsTab;
  onSelectIncident: (id: string) => void;
  onBackToQueue: () => void;
  onToast: ToastHandler;
}> = ({
  store,
  operatorName,
  selectedIncidentId,
  initialTab = 'review',
  onSelectIncident,
  onBackToQueue,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<ResponseOpsTab>(initialTab);
  const [triageSubTab, setTriageSubTab] = useState<'ai' | 'duplicates' | 'jurisdiction'>('ai');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, selectedIncidentId]);

  const activeIncident = useMemo(() => {
    if (selectedIncidentId) {
      return store.incidents.find((i) => i.id === selectedIncidentId) ?? store.incidents[0] ?? null;
    }
    return store.incidents[0] ?? null;
  }, [selectedIncidentId, store.incidents]);

  const sortedForPicker = useMemo(
    () =>
      [...store.incidents].sort(
        (a, b) => (b.priorityScore?.fpi ?? 0) - (a.priorityScore?.fpi ?? 0),
      ),
    [store.incidents],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          padding: '12px 16px',
        }}
      >
        <div className="fg-tab-bar" role="tablist" aria-label="Response Operations workspace tabs">
          {(
            [
              ['review', 'Incident Review'],
              ['assignment', 'Team Assignment'],
              ['timeline', 'Response Timeline'],
              ['triage', 'AI Triage & Duplicates'],
              ['complaints', 'Complaint Gateway'],
            ] as [ResponseOpsTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`fg-tab-btn ${activeTab === id ? 'active' : ''}`}
              onClick={() => setActiveTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {activeTab === 'review' && sortedForPicker.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label htmlFor="ops-incident-select" style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
              Active Incident:
            </label>
            <select
              id="ops-incident-select"
              className="fg-input"
              style={{ width: 'auto', minWidth: 230, padding: '6px 10px', fontSize: 12 }}
              value={activeIncident?.id ?? ''}
              onChange={(e) => onSelectIncident(e.target.value)}
            >
              {sortedForPicker.slice(0, 20).map((inc) => (
                <option key={inc.id} value={inc.id}>
                  {inc.id} • {inc.wardName} (FPI {inc.priorityScore?.fpi ?? 0})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {activeTab === 'review' &&
        (activeIncident ? (
          <IncidentDetailView
            store={store}
            incidentId={activeIncident.id}
            operatorName={operatorName}
            onBack={onBackToQueue}
            onSelectIncident={(id) => onSelectIncident(id)}
            onToast={onToast}
          />
        ) : (
          <div className="fg-card" style={{ textAlign: 'center', padding: 40, color: '#64748B' }}>
            <h3 style={{ margin: '0 0 8px', color: '#0F172A' }}>No Incident Selected</h3>
            <p style={{ margin: 0, fontSize: 13 }}>
              Select an incident from the Priority Queue or Live Incident Map to begin review.
            </p>
            <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
              {sortedForPicker.slice(0, 3).map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  className="fg-btn fg-btn-ghost"
                  onClick={() => onSelectIncident(inc.id)}
                >
                  <StatusBadge status={inc.status} /> {inc.wardName}
                </button>
              ))}
            </div>
          </div>
        ))}

      {activeTab === 'assignment' && (
        <TeamAssignmentView
          store={store}
          operatorName={operatorName}
          onOpenIncidentDetail={(id) => {
            onSelectIncident(id);
            setActiveTab('review');
          }}
          onToast={onToast}
        />
      )}

      {activeTab === 'timeline' && (
        <ResponseTimelineView
          store={store}
          onOpenIncidentDetail={(id) => {
            onSelectIncident(id);
            setActiveTab('review');
          }}
        />
      )}

      {activeTab === 'triage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="fg-card" style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="fg-tab-bar">
              {(
                [
                  ['ai', 'AI Assessment & Assistant'],
                  ['duplicates', 'Duplicate & Split Review'],
                  ['jurisdiction', 'Jurisdiction Routing'],
                ] as ['ai' | 'duplicates' | 'jurisdiction', string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`fg-tab-btn ${triageSubTab === id ? 'active' : ''}`}
                  onClick={() => setTriageSubTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <HonestyTag type="UNVERIFIED_REPORT" label="AI outputs advisory only — human verification required" />
          </div>

          {triageSubTab === 'ai' && (
            <AIIntelligenceView
              store={store}
              operatorName={operatorName}
              onOpenIncidentDetail={(id) => {
                onSelectIncident(id);
                setActiveTab('review');
              }}
              onToast={onToast}
            />
          )}
          {triageSubTab === 'duplicates' && (
            <DuplicateReviewView
              store={store}
              operatorName={operatorName}
              onOpenIncidentDetail={(id) => {
                onSelectIncident(id);
                setActiveTab('review');
              }}
              onToast={onToast}
            />
          )}
          {triageSubTab === 'jurisdiction' && (
            <JurisdictionView
              store={store}
              operatorName={operatorName}
              onOpenIncidentDetail={(id) => {
                onSelectIncident(id);
                setActiveTab('review');
              }}
              onToast={onToast}
            />
          )}
        </div>
      )}

      {activeTab === 'complaints' && (
        <ComplaintGatewayView
          store={store}
          operatorName={operatorName}
          onOpenIncidentDetail={(id) => {
            onSelectIncident(id);
            setActiveTab('review');
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
};

export const AnalyticsHubView: React.FC<{
  store: FloodGuardStoreSnapshot;
  initialTab?: 'wards' | 'hotspots';
}> = ({ store, initialTab = 'wards' }) => {
  const [tab, setTab] = useState<'wards' | 'hotspots'>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div className="fg-tab-bar" role="tablist" aria-label="Analytics tabs">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'wards'}
            className={`fg-tab-btn ${tab === 'wards' ? 'active' : ''}`}
            onClick={() => setTab('wards')}
          >
            Flood Intelligence &amp; Analytics
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'hotspots'}
            className={`fg-tab-btn ${tab === 'hotspots' ? 'active' : ''}`}
            onClick={() => setTab('hotspots')}
          >
            Historical Hotspots
          </button>
        </div>
        <HonestyTag
          type={tab === 'hotspots' ? 'HISTORICAL_SUSCEPTIBILITY_ONLY' : 'SIMULATED_DATA'}
          label={tab === 'hotspots' ? 'Archival susceptibility — never live flooding' : 'Operational ward metrics'}
        />
      </div>

      {tab === 'wards' ? <WardAnalyticsView store={store} /> : <HistoricalHotspotsView store={store} />}
    </div>
  );
};

export const TeamsAndDepartmentsView: React.FC<{
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: ToastHandler;
}> = ({ store, operatorName, onOpenIncidentDetail, onToast }) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <TeamAssignmentView
        store={store}
        operatorName={operatorName}
        onOpenIncidentDetail={onOpenIncidentDetail}
        onToast={onToast}
      />

      <div className="fg-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 17, color: '#0F172A' }}>
              Municipal Departments &amp; Target SLAs
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748B' }}>
              External agency dispatch remains internal/manual until official municipal integration is authorized.
            </p>
          </div>
          <HonestyTag type="NOT_CONNECTED" label="Internal Roster Only (No Auto External Dispatch)" />
        </div>

        <div className="fg-grid-3" style={{ marginTop: 14 }}>
          {store.departments.map((dept) => {
            const deptTeams = store.teams.filter((t) => t.departmentCode === dept.code);
            const availableCount = deptTeams.filter((t) => t.status === 'available').length;
            return (
              <div key={dept.id} className="fg-well">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontWeight: 800, fontSize: 13.5, color: '#0066E8' }}>{dept.shortName}</span>
                  <span className="fg-badge" style={{ background: '#EBF4FF', color: '#0066E8', border: '1px solid #BFDBFE' }}>
                    SLA {dept.slaMinutes}m
                  </span>
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>{dept.name}</div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>{dept.responsibilities}</div>
                <div style={{ fontSize: 11.5, color: '#059669', fontWeight: 700, marginTop: 8 }}>
                  {availableCount} / {deptTeams.length} teams ready
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const AIMonitoringHubView: React.FC<{
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: ToastHandler;
}> = ({ store, operatorName, onOpenIncidentDetail, onToast }) => {
  const [tab, setTab] = useState<'models' | 'intelligence'>('models');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div className="fg-tab-bar" role="tablist" aria-label="AI Monitoring tabs">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'models'}
            className={`fg-tab-btn ${tab === 'models' ? 'active' : ''}`}
            onClick={() => setTab('models')}
          >
            Model Performance &amp; Validation
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'intelligence'}
            className={`fg-tab-btn ${tab === 'intelligence' ? 'active' : ''}`}
            onClick={() => setTab('intelligence')}
          >
            AI Triage &amp; Advisory Queue
          </button>
        </div>
        <HonestyTag type="DEPTH_NOT_ESTIMABLE" label="Heuristic CV baseline — advisory only" />
      </div>

      {tab === 'models' ? (
        <ModelPerformanceView />
      ) : (
        <AIIntelligenceView
          store={store}
          operatorName={operatorName}
          onOpenIncidentDetail={onOpenIncidentDetail}
          onToast={onToast}
        />
      )}
    </div>
  );
};

export type GovHubTab = 'governance' | 'integrations' | 'reliability' | 'security' | 'pilot';

export const GovernanceSecurityHubView: React.FC<{
  store: FloodGuardStoreSnapshot;
  initialTab?: GovHubTab;
  onToast: ToastHandler;
}> = ({ store, initialTab = 'governance', onToast }) => {
  const [tab, setTab] = useState<GovHubTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ padding: '12px 16px' }}>
        <div className="fg-tab-bar" role="tablist" aria-label="Governance and Security modules">
          {(
            [
              ['governance', 'Privacy & Responsible AI'],
              ['integrations', 'Agency Readiness'],
              ['reliability', 'SRE & Resilience'],
              ['security', 'Security & Zero-Trust'],
              ['pilot', 'Field Pilot & QA'],
            ] as [GovHubTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`fg-tab-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'governance' && <GovernanceTrustView store={store} onToast={onToast} />}
      {tab === 'integrations' && <GovernmentIntegrationView store={store} onToast={onToast} />}
      {tab === 'reliability' && <ReliabilityView store={store} onToast={onToast} />}
      {tab === 'security' && <SecurityRiskView store={store} onToast={onToast} />}
      {tab === 'pilot' && <FieldPilotView store={store} onToast={onToast} />}
    </div>
  );
};
