import React from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Map as MapIcon,
  Truck,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { BengaluruMap2D } from './BengaluruMap2D';
import { SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  selectedIncidentId?: string;
  onSelectIncident: (id: string) => void;
  onOpenIncidentDetail: (id: string) => void;
  onNavigate: (view: string) => void;
  selectedScenarioId?: string;
}

export function CommandOverviewView({
  store,
  selectedIncidentId,
  onSelectIncident,
  onOpenIncidentDetail,
  onNavigate,
  selectedScenarioId,
}: Props) {
  const { incidents, teams, hotspots, wards, events, settings } = store;

  const criticalCount = incidents.filter(
    (i) =>
      (i.severity === 'critical' || i.severity === 'high') &&
      i.status !== 'resolved' &&
      i.status !== 'closed' &&
      i.status !== 'rejected'
  ).length;
  const awaitingReviewCount = incidents.filter(
    (i) => i.status === 'unverified' || i.status === 'acknowledged'
  ).length;
  const teamsAssignedCount = incidents.filter(
    (i) => i.status === 'assigned' || i.status === 'in_progress'
  ).length;
  const resolvedCount = incidents.filter(
    (i) => i.status === 'resolved' || i.status === 'closed'
  ).length;
  const availableUnitsCount = teams.filter((t) => t.status === 'available').length;
  const totalActiveCount = incidents.filter(
    (i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected'
  ).length;

  const topUrgent = [...incidents]
    .filter((i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected')
    .sort((a, b) => b.priorityScore.fpi - a.priorityScore.fpi)
    .slice(0, 5);

  const recentActivity = [...events]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  const nextReportToReview =
    topUrgent.find((i) => i.status === 'unverified' || i.status === 'acknowledged') ?? topUrgent[0];

  const activeWord = totalActiveCount === 1 ? 'incident' : 'incidents';
  const reviewWord = awaitingReviewCount === 1 ? 'report' : 'reports';
  const unitWord = availableUnitsCount === 1 ? 'unit' : 'units';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Official Municipal Operations Header */}
      <div
        className="fg-hero-banner"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 18,
          padding: '22px 24px',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="fg-pulse-dot" />
            <span
              className="fg-mono"
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#0D9488',
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
              }}
            >
              Bengaluru Flood Operations · Updated{' '}
              {new Date(store.lastUpdatedAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          </div>
          <h1
            style={{
              margin: 0,
              fontSize: 26,
              fontWeight: 800,
              color: '#0F172A',
              letterSpacing: '-0.025em',
            }}
          >
            Operations Overview
          </h1>
          <p style={{ margin: 0, fontSize: 14, color: '#475569', maxWidth: 640, lineHeight: 1.5 }}>
            {totalActiveCount} active {activeWord} across Bengaluru wards, with{' '}
            <strong style={{ color: '#0F172A' }}>{awaitingReviewCount}</strong> citizen {reviewWord}{' '}
            awaiting verification.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            onClick={() => onNavigate('live_map')}
          >
            <MapIcon size={15} color="#0066E8" /> Live Map
          </button>
          <button
            type="button"
            className="fg-btn fg-btn-primary"
            onClick={() => {
              if (nextReportToReview) onOpenIncidentDetail(nextReportToReview.id);
              else onNavigate('incidents');
            }}
          >
            {awaitingReviewCount > 0 ? 'Verify Next Report' : 'View Incidents'}{' '}
            <ArrowRight size={15} />
          </button>
        </div>
      </div>

      {/* 4 Clean Official KPI Cards */}
      <div className="fg-kpi-grid">
        <div className="fg-kpi-card" style={{ borderTop: '3px solid #DC2626' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Critical &amp; High</span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: '#FEF2F2',
                color: '#DC2626',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertOctagon size={16} />
            </span>
          </div>
          <div className="fg-kpi-value">{criticalCount}</div>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>
            {totalActiveCount} total active {activeWord}
          </div>
        </div>

        <div className="fg-kpi-card" style={{ borderTop: '3px solid #D97706' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Pending Verification</span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: '#FFFBEB',
                color: '#D97706',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Clock size={16} />
            </span>
          </div>
          <div className="fg-kpi-value">{awaitingReviewCount}</div>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>
            Awaiting officer review
          </div>
        </div>

        <div className="fg-kpi-card" style={{ borderTop: '3px solid #0066E8' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Active Deployments</span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: '#EFF6FF',
                color: '#0066E8',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Truck size={16} />
            </span>
          </div>
          <div className="fg-kpi-value">{teamsAssignedCount}</div>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>
            {availableUnitsCount} response {unitWord} available
          </div>
        </div>

        <div className="fg-kpi-card" style={{ borderTop: '3px solid #059669' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Resolved</span>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: '#ECFDF5',
                color: '#059669',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CheckCircle2 size={16} />
            </span>
          </div>
          <div className="fg-kpi-value">{resolvedCount}</div>
          <div style={{ fontSize: 12.5, color: '#64748B' }}>
            Cleared and closed cases
          </div>
        </div>
      </div>

      {/* Main Split: Map Preview + Priority Queue */}
      <div className="fg-grid-overview">
        <div className="fg-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0F172A' }}>
                Active Incident Map
              </h2>
              <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 2 }}>
                Verified and pending flood reports across Bengaluru
              </div>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '6px 12px', fontSize: 12.5 }}
              onClick={() => onNavigate('live_map')}
            >
              Full Map <ArrowRight size={13} />
            </button>
          </div>

          <BengaluruMap2D
            incidents={incidents}
            wards={wards}
            teams={teams}
            hotspots={hotspots}
            selectedIncidentId={selectedIncidentId}
            onSelectIncident={onSelectIncident}
            onOpenIncidentDetail={onOpenIncidentDetail}
            height={460}
            simulatedRainfallMmHr={settings.simulatedRainfallMmHr}
            selectedScenarioId={selectedScenarioId}
            compactToolbar
          />
        </div>

        {/* Priority Queue Card */}
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, paddingBottom: 10, borderBottom: '1px solid #E2E8F0' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#0F172A' }}>
                Priority Queue
              </h2>
              <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 2 }}>
                Select an incident to inspect evidence and assign response
              </div>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '6px 12px', fontSize: 12 }}
              onClick={() => onNavigate('incidents')}
            >
              View All
            </button>
          </div>

          <div className="fg-priority-list">
            {topUrgent.length === 0 ? (
              <div className="fg-well" style={{ color: '#64748B', textAlign: 'center', padding: 32 }}>
                No active flood incidents reported.
              </div>
            ) : (
              topUrgent.map((inc, idx) => {
                const isSelected = inc.id === selectedIncidentId;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    className={`fg-priority-row ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      onSelectIncident(inc.id);
                      onOpenIncidentDetail(inc.id);
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <span className="fg-mono" style={{ fontSize: 11, fontWeight: 700, color: '#64748B', minWidth: 20 }}>
                          0{idx + 1}
                        </span>
                        <SeverityBadge severity={inc.severity} />
                        <StatusBadge status={inc.status} />
                      </div>
                      <ChevronRight size={15} color="#64748B" />
                    </div>

                    <div style={{ fontSize: 14, fontWeight: 700, color: '#0F172A', lineHeight: 1.35, paddingLeft: 27 }}>
                      {inc.wardName.split('/')[0].trim()} — {inc.title}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#64748B', paddingLeft: 27 }}>
                      <span>{inc.addressLabel}</span>
                      <span>{formatRelativeTime(inc.updatedAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Split: Operations Log & Field Readiness */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={16} color="#0066E8" />
              <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700, color: '#0F172A' }}>
                Operations Log
              </h2>
            </div>
            <span className="fg-mono" style={{ fontSize: 11.5, color: '#64748B' }}>
              Latest {recentActivity.length} updates
            </span>
          </div>

          {recentActivity.length === 0 ? (
            <div className="fg-well" style={{ color: '#64748B', fontSize: 13 }}>
              No recent operations recorded.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {recentActivity.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  className="fg-priority-row"
                  style={{ padding: '10px 10px' }}
                  onClick={() => onOpenIncidentDetail(ev.incidentId)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                    <strong style={{ color: '#0F172A' }}>{ev.title}</strong>
                    <span style={{ color: '#64748B' }}>{formatRelativeTime(ev.timestamp)}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: '#64748B' }}>
                    {ev.actorName} · {ev.description}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Truck size={16} color="#0D9488" />
              <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700, color: '#0F172A' }}>
                Field Readiness
              </h2>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '5px 11px', fontSize: 12 }}
              onClick={() => onNavigate('response_teams')}
            >
              Response Teams
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="fg-well">
              <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>Available Units</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 800, color: '#059669', marginTop: 2 }}>
                {availableUnitsCount} / {teams.length}
              </div>
            </div>
            <div className="fg-well">
              <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>Assigned Cases</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 800, color: '#0066E8', marginTop: 2 }}>
                {teamsAssignedCount}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 12.5, color: '#64748B', lineHeight: 1.55 }}>
            Unit availability reflects internal department roster status. Live vehicle GPS telemetry is not connected.
          </div>
        </div>
      </div>
    </div>
  );
}
