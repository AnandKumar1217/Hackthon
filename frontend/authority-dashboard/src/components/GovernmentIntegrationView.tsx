import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  GitBranch,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const READINESS_BADGE: Record<string, { bg: string; color: string }> = {
  AUTHORIZED_AND_CONNECTED: { bg: '#ECFDF5', color: '#047857' },
  AUTHORIZED_BUT_NOT_CONNECTED: { bg: '#FFFBEB', color: '#B45309' },
  PUBLIC_DATA_ONLY: { bg: '#E0F2FE', color: '#0369A1' },
  ASSISTED_HANDOFF: { bg: '#EFF6FF', color: '#1D4ED8' },
  MOCK_ADAPTER: { bg: '#F5F3FF', color: '#6D28D9' },
  ACCESS_PENDING: { bg: '#FFFBEB', color: '#B45309' },
  NOT_AVAILABLE: { bg: '#F1F5F9', color: '#475569' },
  ERROR: { bg: '#FEF2F2', color: '#B91C1C' },
};

export function GovernmentIntegrationView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [simScenario, setSimScenario] = useState('complaint_acknowledgement');
  const [simOutput, setSimOutput] = useState<string | null>(null);
  const [routingEval, setRoutingEval] = useState<any>(null);

  const loadGateway = async () => {
    if (!authorityClient.getGovernmentGatewayOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getGovernmentGatewayOverview();
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGateway();
  }, [store.lastUpdatedAt]);

  const handleRunSimulator = async () => {
    if (!authorityClient.runGovernmentSimulator) return;
    try {
      const res = await authorityClient.runGovernmentSimulator(simScenario, store.incidents[0]?.id);
      setSimOutput(`[${res.epistemic_label}] ${res.message}`);
      onToast(res.message);
      void loadGateway();
    } catch (err: any) {
      onToast(err?.message || 'Simulator execution failed', true);
    }
  };

  const handleRetryOutbox = async (eventId: string) => {
    if (!authorityClient.retryGatewayOutboxEvent) return;
    try {
      const res = await authorityClient.retryGatewayOutboxEvent(eventId);
      onToast(`Retry attempt #${res.attempt_count}: ${res.delivery_status}`);
      void loadGateway();
    } catch (err: any) {
      onToast(err?.message || 'Retry failed', true);
    }
  };

  const handleEvaluateRouting = async () => {
    const firstId = store.incidents[0]?.id;
    if (!firstId || !authorityClient.recommendMultiAgencyRouting) return;
    try {
      const res = await authorityClient.recommendMultiAgencyRouting(firstId);
      setRoutingEval(res);
      onToast(`Evaluated rule ${res.rule_code}@v${res.rule_version}`);
    } catch (err: any) {
      onToast(err?.message || 'Routing check failed', true);
    }
  };

  const stakeholders = data?.stakeholders ?? [];
  const rules = data?.routing_rules ?? [];
  const handoffs = data?.complaint_handoffs ?? [];
  const outbox = data?.outbox_events ?? [];
  const audits = data?.gateway_audits ?? [];
  const scenarios = data?.simulator_scenarios ?? [
    'complaint_acknowledgement',
    'department_acceptance',
    'responder_assignment',
    'road_closure_update',
    'api_timeout',
    'failed_webhook',
    'retry_recovery',
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Honest Command Banner */}
      <div className="fg-card" style={{ borderColor: '#BFDBFE' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={18} color="#0284C7" />
            <h2 style={{ margin: 0, fontSize: 18 }}>Smart City &amp; Government Integration Command Centre</h2>
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            style={{ fontSize: 12 }}
            onClick={() => void loadGateway()}
            disabled={loading}
          >
            <RefreshCw size={13} /> {loading ? 'Refreshing...' : 'Refresh Gateway'}
          </button>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#92400E', fontWeight: 500 }}>
          Integration readiness architecture ONLY — no government agency partnership, automated portal submission, or statutory alert dispatch
          is active without formal institutional credentials. Secrets &amp; API keys are never exposed in this UI.
        </p>
      </div>

      {/* Stakeholder & Provider Readiness Registry */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <ShieldAlert size={16} color="#0284C7" />
          <h3 style={{ margin: 0, fontSize: 15 }}>Bengaluru Stakeholder Systems &amp; Authorization Status</h3>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>System &amp; Owner</th>
                <th>Readiness Status</th>
                <th>Circuit Health</th>
                <th>Official Access Mechanism &amp; Blockers</th>
              </tr>
            </thead>
            <tbody>
              {stakeholders.map((s: any) => {
                const badge = READINESS_BADGE[s.readiness_status] ?? READINESS_BADGE.NOT_AVAILABLE;
                return (
                  <tr key={s.provider_code}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{s.system_name}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>{s.organization_owner}</div>
                    </td>
                    <td>
                      <span className="fg-badge" style={{ background: badge.bg, color: badge.color }}>
                        {s.readiness_status}
                      </span>
                    </td>
                    <td className="fg-mono" style={{ fontSize: 11.5 }}>
                      {s.circuit_health?.circuit_state ?? 'CLOSED'} ({s.circuit_health?.consecutive_failures ?? 0} err)
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div style={{ color: '#0F172A' }}>{s.official_access_mechanism}</div>
                      <div style={{ color: '#B45309', marginTop: 2 }}>Blocker: {s.blockers}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Integration Simulator (SIMULATED / DEMO ONLY) & Multi-Agency Routing */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#DDD6FE' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Play size={16} color="#6D28D9" />
              <h3 style={{ margin: 0, fontSize: 15 }}>Sandbox Integration Simulator</h3>
            </div>
            <span className="fg-badge" style={{ background: '#F5F3FF', color: '#6D28D9', borderColor: '#DDD6FE' }}>
              SIMULATED / DEMO ONLY
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#475569' }}>
            Tests complaint acknowledgements, webhook signatures, timeouts &amp; retry recovery locally — physically isolated from `.gov.in` endpoints.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="Simulator scenario"
              className="fg-select"
              style={{ flex: 1, minWidth: 200 }}
              value={simScenario}
              onChange={(e) => setSimScenario(e.target.value)}
            >
              {scenarios.map((sc: string) => (
                <option key={sc} value={sc}>
                  {sc}
                </option>
              ))}
            </select>
            <button type="button" className="fg-btn fg-btn-primary" style={{ fontSize: 12 }} onClick={() => void handleRunSimulator()}>
              Run Simulation
            </button>
          </div>
          {simOutput && (
            <div className="fg-mono" style={{ fontSize: 11.5, background: '#F5F3FF', border: '1px solid #DDD6FE', padding: 9, borderRadius: 8, color: '#5B21B6' }}>
              {simOutput}
            </div>
          )}
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitBranch size={16} color="#0284C7" />
              <h3 style={{ margin: 0, fontSize: 15 }}>Versioned Multi-Agency Routing ({rules.length} rules)</h3>
            </div>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handleEvaluateRouting()}>
              Test Top Incident Routing
            </button>
          </div>
          {routingEval && (
            <div className="fg-mono" style={{ fontSize: 11.5, background: '#EFF6FF', border: '1px solid #BAE6FD', padding: 8, borderRadius: 8, color: '#0369A1' }}>
              {routingEval.incident_reference}: Primary <strong>{routingEval.primary_department_code}</strong> • Secondary{' '}
              {(routingEval.secondary_department_codes ?? []).join(', ') || 'None'} • Auto-Dispatch:{' '}
              {String(routingEval.auto_dispatch_executed)}
            </div>
          )}
          <div style={{ maxHeight: 165, overflow: 'auto', fontSize: 12 }}>
            {rules.map((r: any) => (
              <div key={r.id} style={{ padding: '5px 0', borderBottom: '1px solid #E2E8F0' }}>
                <strong className="fg-mono">{r.rule_code}@v{r.version}</strong> ({r.category}, min {r.severity_min}) -&gt;{' '}
                <span style={{ color: '#0284C7', fontWeight: 700 }}>{r.target_department_code}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Outbox / DLQ & Municipal Complaint Handoffs */}
      <div className="fg-grid-2">
        <div className="fg-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Send size={16} color="#059669" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Event Outbox &amp; Failed/Retry Queue ({outbox.length})</h3>
          </div>
          <div style={{ maxHeight: 220, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
            {outbox.length === 0 ? (
              <div style={{ color: '#64748B' }}>No outbox integration events emitted yet. Run the simulator above to test retry/delivery.</div>
            ) : (
              outbox.map((ev: any) => (
                <div key={ev.id} style={{ background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 8, borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <div>
                    <div className="fg-mono" style={{ fontWeight: 700, color: '#0F172A' }}>
                      {ev.event_type} {ev.is_simulated ? '[SIMULATED]' : ''}
                    </div>
                    <div style={{ fontSize: 11, color: '#475569' }}>
                      {ev.delivery_status} • attempts {ev.attempt_count}/{ev.max_attempts}
                    </div>
                  </div>
                  {(ev.delivery_status === 'FAILED_RETRYABLE' || ev.delivery_status === 'DEAD_LETTER') && (
                    <button
                      type="button"
                      className="fg-btn fg-btn-secondary"
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => void handleRetryOutbox(ev.id)}
                    >
                      Retry
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="fg-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Activity size={16} color="#0284C7" />
            <h3 style={{ margin: 0, fontSize: 15 }}>External Complaint Handoffs &amp; Gateway Audits</h3>
          </div>
          <div style={{ fontSize: 12, color: '#334155', marginBottom: 8 }}>
            Tracked Handoff Packets: <strong>{handoffs.length}</strong> &nbsp;|&nbsp; Gateway Audit Events: <strong>{audits.length}</strong>
          </div>
          <div style={{ maxHeight: 190, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11.5 }}>
            {audits.slice(0, 8).map((a: any) => (
              <div key={a.id} style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: 4 }}>
                <span className="fg-mono" style={{ color: a.is_simulated ? '#6D28D9' : '#0284C7', fontWeight: 700 }}>
                  [{a.provider_code}]
                </span>{' '}
                {a.operation} -&gt; <strong>{a.status}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
