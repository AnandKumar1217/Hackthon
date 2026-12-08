import React from 'react';
import { ArrowRight, CheckCircle2, Clock, Flame, ShieldAlert, Truck, Activity } from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { BengaluruMap2D } from './BengaluruMap2D';
import { SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  selectedIncidentId?: string;
  onSelectIncident: (id: string) => void;
  onOpenIncidentDetail: (id: string) => void;
  onNavigate: (view: string) => void;
}

export function CommandOverviewView({
  store,
  selectedIncidentId,
  onSelectIncident,
  onOpenIncidentDetail,
  onNavigate,
}: Props) {
  const { incidents, wards, teams, hotspots, settings } = store;

  const total = incidents.length;
  const criticalCount = incidents.filter((i) => i.severity === 'critical').length;
  const highCount = incidents.filter((i) => i.severity === 'high').length;
  const mediumCount = incidents.filter((i) => i.severity === 'medium').length;
  const lowCount = incidents.filter((i) => i.severity === 'low').length;

  const unverifiedCount = incidents.filter((i) => i.status === 'unverified').length;
  const verifiedCount = incidents.filter((i) => i.status !== 'unverified' && i.status !== 'rejected').length;
  const awaitingAckCount = incidents.filter(
    (i) => i.status === 'unverified' || i.status === 'verified'
  ).length;
  const underResponseCount = incidents.filter(
    (i) => i.status === 'acknowledged' || i.status === 'assigned' || i.status === 'in_progress'
  ).length;
  const resolvedCount = incidents.filter(
    (i) => i.status === 'resolved' || i.status === 'closed'
  ).length;

  const sortedPriority = [...incidents].sort((a, b) => b.priorityScore.fpi - a.priorityScore.fpi);

  // Ward-wise incident counts
  const wardCounts = wards
    .map((w) => ({
      ward: w,
      count: incidents.filter((i) => i.wardId === w.id).length,
      critical: incidents.filter((i) => i.wardId === w.id && i.severity === 'critical').length,
    }))
    .sort((a, b) => b.count - a.count || b.ward.vulnerabilityIndex - a.ward.vulnerabilityIndex)
    .slice(0, 6);

  // Synthetic hourly trend bars scaled dynamically with current total
  const trendBars = [
    { label: '16:00', val: 2 },
    { label: '17:00', val: 3 },
    { label: '18:00', val: 4 },
    { label: '19:00', val: Math.max(4, Math.round(total * 0.65)) },
    { label: '20:00', val: Math.max(5, Math.round(total * 0.85)) },
    { label: 'Now', val: total },
  ];
  const maxTrend = Math.max(1, ...trendBars.map((t) => t.val));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* KPI Grid */}
      <div className="fg-kpi-grid">
        <div className="fg-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Total Incidents (Demo)</span>
            <Activity size={16} color="#22D3EE" />
          </div>
          <div className="fg-kpi-value" style={{ color: '#F8FAFC' }}>{total}</div>
          <div style={{ fontSize: 11, color: '#94A3B8' }}>
            {verifiedCount} verified • {unverifiedCount} unverified
          </div>
        </div>

        <div className="fg-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Severity Breakdown</span>
            <Flame size={16} color="#EF4444" />
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
            <span className="fg-kpi-value" style={{ color: '#FCA5A5', fontSize: 22 }}>
              {criticalCount}C
            </span>
            <span className="fg-mono" style={{ color: '#FDBA74', fontWeight: 700, fontSize: 16 }}>
              {highCount}H
            </span>
            <span className="fg-mono" style={{ color: '#FCD34D', fontWeight: 700, fontSize: 15 }}>
              {mediumCount}M
            </span>
            <span className="fg-mono" style={{ color: '#6EE7B7', fontWeight: 700, fontSize: 14 }}>
              {lowCount}L
            </span>
          </div>
          <div style={{ fontSize: 11, color: '#94A3B8' }}>Critical / High / Med / Low</div>
        </div>

        <div className="fg-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Awaiting Ack / Triage</span>
            <Clock size={16} color="#F59E0B" />
          </div>
          <div className="fg-kpi-value" style={{ color: '#FCD34D' }}>{awaitingAckCount}</div>
          <div style={{ fontSize: 11, color: '#94A3B8' }}>Requires operator verification or dispatch</div>
        </div>

        <div className="fg-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Under Active Response</span>
            <Truck size={16} color="#38BDF8" />
          </div>
          <div className="fg-kpi-value" style={{ color: '#38BDF8' }}>{underResponseCount}</div>
          <div style={{ fontSize: 11, color: '#94A3B8' }}>
            {teams.filter((t) => t.status !== 'available').length}/{teams.length} teams active
          </div>
        </div>

        <div className="fg-kpi-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="fg-kpi-label">Resolved / Closed</span>
            <CheckCircle2 size={16} color="#10B981" />
          </div>
          <div className="fg-kpi-value" style={{ color: '#6EE7B7' }}>{resolvedCount}</div>
          <div style={{ fontSize: 11, color: '#94A3B8' }}>Cleared & documented in log</div>
        </div>
      </div>

      {/* Large Interactive Map + Priority Incident List */}
      <div className="fg-grid-overview">
        <BengaluruMap2D
          incidents={incidents}
          wards={wards}
          teams={teams}
          hotspots={hotspots}
          selectedIncidentId={selectedIncidentId}
          onSelectIncident={onSelectIncident}
          onOpenIncidentDetail={onOpenIncidentDetail}
          onSwitchTo3D={() => onNavigate('digital_twin')}
          height={500}
          simulatedRainfallMmHr={settings.simulatedRainfallMmHr}
        />

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>Priority Incident Queue</h2>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>
                Ranked by Flood Priority Index (FPI)
              </div>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-cyan"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => onNavigate('priority_queue')}
            >
              <span>Full Queue</span>
              <ArrowRight size={13} />
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 420, overflowY: 'auto' }}>
            {sortedPriority.map((inc) => (
              <div
                key={inc.id}
                onClick={() => onOpenIncidentDetail(inc.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onOpenIncidentDetail(inc.id)}
                style={{
                  background: '#091426',
                  border: '1px solid #1B2E4B',
                  borderRadius: 10,
                  padding: 12,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700 }}>
                    {inc.id}
                  </span>
                  <span
                    className="fg-mono"
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: inc.priorityScore.fpi >= 80 ? '#FCA5A5' : '#38BDF8',
                    }}
                  >
                    FPI {inc.priorityScore.fpi}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{inc.title}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                  </div>
                  <span style={{ fontSize: 11, color: '#64748B' }}>
                    {inc.wardName} • {formatRelativeTime(inc.updatedAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Trends + Ward-wise Overview */}
      <div className="fg-grid-2">
        <div className="fg-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15 }}>Incident Surge Trend (Demo Window)</h3>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>
                Simulated evening monsoon burst progression
              </div>
            </div>
            <span className="fg-badge" style={{ background: '#0F223D', color: '#22D3EE' }}>
              {settings.simulatedRainfallMmHr} mm/hr scenario
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, 1fr)',
              gap: 12,
              alignItems: 'end',
              height: 150,
              paddingTop: 12,
            }}
          >
            {trendBars.map((b) => (
              <div
                key={b.label}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 6,
                  height: '100%',
                  justifyContent: 'flex-end',
                }}
              >
                <span className="fg-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                  {b.val}
                </span>
                <div
                  style={{
                    width: '100%',
                    maxWidth: 42,
                    height: `${Math.max(18, Math.round((b.val / maxTrend) * 100))}%`,
                    background:
                      b.label === 'Now'
                        ? 'linear-gradient(180deg, #22D3EE, #0284C7)'
                        : 'linear-gradient(180deg, #1E3A5F, #0F223D)',
                    borderRadius: '6px 6px 2px 2px',
                    border: '1px solid rgba(56, 189, 248, 0.3)',
                  }}
                />
                <span style={{ fontSize: 11, color: '#94A3B8' }}>{b.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="fg-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15 }}>Ward-Wise Operational Overview</h3>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>
                Active demo reports & drainage vulnerability index
              </div>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '5px 10px', fontSize: 11 }}
              onClick={() => onNavigate('ward_analytics')}
            >
              Ward Analytics
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {wardCounts.map(({ ward, count, critical }) => (
              <div key={ward.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span>
                    <strong>{ward.name}</strong>{' '}
                    <span style={{ color: '#64748B' }}>({ward.zone})</span>
                  </span>
                  <span className="fg-mono" style={{ color: '#CBD5E1' }}>
                    {count} incident(s) {critical > 0 ? `• ${critical} CRIT` : ''} • Vuln{' '}
                    {ward.vulnerabilityIndex}
                  </span>
                </div>
                <div
                  style={{
                    height: 7,
                    background: '#091426',
                    borderRadius: 99,
                    overflow: 'hidden',
                    border: '1px solid #1B2E4B',
                  }}
                >
                  <div
                    style={{
                      width: `${ward.vulnerabilityIndex}%`,
                      height: '100%',
                      background:
                        ward.vulnerabilityIndex > 85
                          ? '#EF4444'
                          : ward.vulnerabilityIndex > 75
                            ? '#F97316'
                            : '#06B6D4',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Link Banner for Citizen-to-Authority Demo */}
      <div
        className="fg-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          borderColor: 'rgba(6, 182, 212, 0.35)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldAlert size={18} color="#22D3EE" />
          <div style={{ fontSize: 13 }}>
            <strong>Live Cross-App Sync Active:</strong> Reports submitted in the{' '}
            <span className="fg-mono" style={{ color: '#22D3EE' }}>
              Citizen Mobile App
            </span>{' '}
            appear automatically in the Priority Queue & Live Map.
          </div>
        </div>
        <button
          type="button"
          className="fg-btn fg-btn-cyan"
          onClick={() => onNavigate('duplicate_review')}
        >
          Review Potential Duplicates
        </button>
      </div>
    </div>
  );
}
