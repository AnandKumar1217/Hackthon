import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const STATE_STYLE: Record<string, { bg: string; color: string }> = {
  HEALTHY: { bg: '#ECFDF5', color: '#047857' },
  DEGRADED: { bg: '#FFFBEB', color: '#B45309' },
  STALE: { bg: '#FFFBEB', color: '#B45309' },
  RECOVERING: { bg: '#E0F2FE', color: '#0369A1' },
  NOT_CONFIGURED: { bg: '#F1F5F9', color: '#475569' },
  CONFIGURED_NOT_PROBED: { bg: '#F1F5F9', color: '#475569' },
  UNAVAILABLE: { bg: '#FEF2F2', color: '#B91C1C' },
};

export function ReliabilityView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const loadReliability = async () => {
    if (!authorityClient.getReliabilityOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getReliabilityOverview();
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReliability();
  }, [store.lastUpdatedAt]);

  const handleRecoverAiQueue = async () => {
    if (!authorityClient.recoverAiQueue) return;
    try {
      const res = await authorityClient.recoverAiQueue();
      onToast(
        `AI Queue Watchdog: ${res.marked_stuck_count} stuck marked, ${res.recovered_succeeded}/${res.retried_reports_count} recovered.`
      );
      void loadReliability();
    } catch (err: any) {
      onToast(err?.message || 'Queue recovery failed', true);
    }
  };

  const subs = data?.subsystem_states ?? {};
  const queue = data?.queue_health;
  const orphan = data?.orphan_scan;
  const runtime = data?.measured_runtime_window;
  const slos = data?.proposed_pilot_slos ?? [];
  const deps = data?.dependencies ?? [];
  const drill = data?.last_recovery_drill;
  const connStatus = authorityClient.getConnectionStatus?.();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header Banner */}
      <div className="fg-card" style={{ borderColor: subs.overall_degraded_mode ? '#FDE68A' : '#A7F3D0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Server size={18} color="#0284C7" />
            <h2 style={{ margin: 0, fontSize: 18 }}>Reliability Engineering, Fault Tolerance &amp; Disaster Recovery</h2>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="fg-btn fg-btn-primary" style={{ fontSize: 12 }} onClick={() => void handleRecoverAiQueue()}>
              <Wrench size={13} /> Recover AI Queue
            </button>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 12 }} onClick={() => void loadReliability()} disabled={loading}>
              <RefreshCw size={13} /> {loading ? 'Checking...' : 'Refresh Probes'}
            </button>
          </div>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#475569' }}>
          {data?.deployment_config?.ha_warning || 'Single-node operational telemetry — never claims multi-region HA or backups unless verified.'}
        </p>
      </div>

      {/* Live Subsystem Health Badges */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        {Object.entries(subs)
          .filter(([k]) => k !== 'overall_degraded_mode')
          .map(([k, val]) => {
            const state = String(val || 'NOT_CONFIGURED');
            const st = STATE_STYLE[state] ?? STATE_STYLE.NOT_CONFIGURED;
            return (
              <div key={k} className="fg-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>{k.replace(/_/g, ' ')}</span>
                <span className="fg-badge" style={{ alignSelf: 'flex-start', background: st.bg, color: st.color }}>
                  {state}
                </span>
              </div>
            );
          })}
      </div>

      {/* Runtime SLI Telemetry, Queue Recovery & Backup Drill */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Activity size={16} color="#0284C7" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Runtime SLIs, WebSocket &amp; Queue Depth</h3>
          </div>
          {runtime && (
            <div className="fg-mono" style={{ fontSize: 12, color: '#334155' }}>
              Non-5xx Rate: <strong>{runtime.observed_non_5xx_pct}%</strong> • Avg: {runtime.avg_latency_ms}ms • P95: {runtime.p95_latency_ms}ms ({runtime.total_requests} req)
            </div>
          )}
          {queue && (
            <div className="fg-mono" style={{ fontSize: 12, color: '#0369A1', fontWeight: 600 }}>
              AI Queue — Recent: {queue.ai_recent_runs} • Running: {queue.ai_running} • Stuck(&gt;15m): {queue.ai_stuck_over_15m} • Failed: {queue.ai_failed_recoverable}
            </div>
          )}
          <div className="fg-mono" style={{ fontSize: 12, color: connStatus?.wsConnected ? '#047857' : '#B45309', fontWeight: 700 }}>
            WS Channel: {connStatus?.wsConnected ? 'CONNECTED' : `REST_FALLBACK (retries=${connStatus?.wsRetryAttempts ?? 0})`} • Stale Flag:{' '}
            {String(connStatus?.isStale ?? false)}
          </div>
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HardDrive size={16} color="#059669" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Storage Integrity &amp; Disaster Recovery Drill</h3>
          </div>
          {orphan && (
            <div className="fg-mono" style={{ fontSize: 12, color: '#334155' }}>
              Storage Scan [{orphan.status}]: {orphan.files_on_disk ?? 0} files on disk • {orphan.referenced_count ?? 0} DB refs •{' '}
              <strong>{orphan.orphan_count ?? 0} orphans</strong>
            </div>
          )}
          {drill && (
            <div style={{ fontSize: 12, background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 9, borderRadius: 8, color: drill.recorded ? '#047857' : '#B45309' }}>
              <strong>Last Isolated Restore Drill ({drill.status}):</strong> {drill.details}
            </div>
          )}
        </div>
      </div>

      {/* Dependency Tiers & Proposed SLOs */}
      <div className="fg-grid-2">
        <div className="fg-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <ShieldAlert size={16} color="#D97706" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Dependency Criticality &amp; Degraded Behavior</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            {deps.map((d: any) => (
              <div key={d.component} style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: 6 }}>
                <strong>{d.component}</strong> <span className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>[{d.criticality}]</span>
                <div style={{ color: '#475569' }}>{d.degraded_behavior}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="fg-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Database size={16} color="#0284C7" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Proposed Single-Node Pilot SLO Targets</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            {slos.map((s: any) => (
              <div key={s.sli_name} style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: 6 }}>
                <strong>{s.sli_name}:</strong> <span className="fg-mono" style={{ color: '#047857', fontWeight: 700 }}>{s.target_slo}</span>
                <div style={{ color: '#64748B', fontSize: 11 }}>{s.measurement_basis}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
