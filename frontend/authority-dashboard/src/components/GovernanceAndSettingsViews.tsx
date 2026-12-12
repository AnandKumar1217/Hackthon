import React, { useEffect, useState } from 'react';
import {
  Activity,
  Database,
  FileSearch,
  RefreshCw,
  Settings,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AuthorityUser,
  FloodGuardStoreSnapshot,
} from '@floodguard/shared';
import { authorityClient } from '../services/client';
import { formatRelativeTime } from './Badges';

const STATE_STYLES: Record<string, { bg: string; color: string; border: string }> = {
  CONNECTED: { bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
  DEMO_ONLY: { bg: '#E0F2FE', color: '#0369A1', border: '#BAE6FD' },
  SIMULATED_DEMO: { bg: '#ECFEFF', color: '#0E7490', border: '#A5F3FC' },
  DEGRADED: { bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
  STALE: { bg: '#FFFBEB', color: '#B45309', border: '#FDE68A' },
  NOT_CONNECTED: { bg: '#F1F5F9', color: '#475569', border: '#CBD5E1' },
  DISCONNECTED_NOT_INTEGRATED: { bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA' },
  ERROR: { bg: '#FEF2F2', color: '#B91C1C', border: '#FECACA' },
};

export function DataSourceMonitoringView({ store }: { store: FloodGuardStoreSnapshot }) {
  const [syncingCode, setSyncingCode] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [weatherNow, setWeatherNow] = useState<any>(null);
  const [weatherFc, setWeatherFc] = useState<any>(null);
  const [sysHealth, setSysHealth] = useState<any>(null);

  const loadWeather = () => {
    void authorityClient.getCurrentWeather().then(setWeatherNow).catch(() => { });
    void authorityClient.getWeatherForecast().then(setWeatherFc).catch(() => { });
    void authorityClient.getSystemHealth().then(setSysHealth).catch(() => { });
  };

  useEffect(() => {
    loadWeather();
  }, [store.lastUpdatedAt]);

  const handleSync = async (code?: string) => {
    if (!code) return;
    setSyncingCode(code);
    setStatusMessage(null);
    try {
      const res = await authorityClient.syncDataSource(code);
      if (!res) {
        setStatusMessage(
          `${code}: Offline demonstration mode — live external sync skipped (switch to live backend API mode to fetch).`
        );
        return;
      }
      setStatusMessage(
        `${code}: ${res.connection_state} — ${res.records_inserted ?? 0} inserted, ${res.duplicates_skipped ?? 0} deduped (${res.latency_ms ?? 0}ms)`
      );
      loadWeather();
    } catch (err: any) {
      setStatusMessage(err?.message || `Sync failed for ${code}`);
    } finally {
      setSyncingCode(null);
    }
  };

  const connectedCount = store.dataSources.filter((d) => d.connectionState === 'CONNECTED').length;
  const degradedCount = store.dataSources.filter((d) =>
    d.connectionState === 'DEGRADED' || d.connectionState === 'STALE' || d.connectionState === 'ERROR'
  ).length;
  const notConnectedCount = store.dataSources.filter(
    (d) => d.connectionState === 'NOT_CONNECTED' || d.connectionState === 'DISCONNECTED_NOT_INTEGRATED'
  ).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ borderColor: '#BAE6FD' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Database size={18} color="#0284C7" />
            <h2 style={{ margin: 0, fontSize: 18 }}>Data-Source Registry, Provenance &amp; Integration Honesty</h2>
          </div>
          <div style={{ display: 'flex', gap: 8, fontSize: 11, fontWeight: 700 }} className="fg-mono">
            <span style={{ color: '#047857' }}>{connectedCount} CONNECTED</span>
            <span style={{ color: '#B45309' }}>{degradedCount} DEGRADED/STALE</span>
            <span style={{ color: '#475569' }}>{notConnectedCount} NOT_CONNECTED</span>
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Permitted open sources (Open-Meteo CC BY 4.0, Copernicus GLO-90 Elevation, Sentinel OData Catalog) sync independently
          with circuit-breaker &amp; rate-limit guards. Institutional APIs requiring credentials (IMD, KSNDMC, BBMP Sahaaya Direct API)
          remain honestly marked <strong style={{ color: '#0F172A' }}>NOT_CONNECTED</strong> until authorized.
        </p>
        {statusMessage && (
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: '#EFF6FF', border: '1px solid #BAE6FD', color: '#0369A1', fontSize: 12 }} className="fg-mono">
            {statusMessage}
          </div>
        )}
      </div>

      {/* Live System Health & Observability Overview */}
      {sysHealth && (
        <div className="fg-kpi-grid">
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">API Latency (Avg / P95)</span>
            <span className="fg-kpi-value" style={{ fontSize: 20, color: '#0284C7' }}>
              {sysHealth.api?.avg_latency_ms ?? 0} / {sysHealth.api?.p95_latency_ms ?? 0} ms
            </span>
            <span style={{ fontSize: 11, color: '#475569' }}>
              {sysHealth.api?.total_requests ?? 0} req • {sysHealth.api?.server_error_rate_pct ?? 0}% 5xx
            </span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Database &amp; Storage</span>
            <span className="fg-kpi-value" style={{ fontSize: 20, color: sysHealth.database?.connected ? '#047857' : '#B91C1C' }}>
              {sysHealth.database?.connected ? 'DB READY' : 'DB DOWN'}
            </span>
            <span style={{ fontSize: 11, color: '#475569' }}>
              Storage: {sysHealth.storage?.ready ? sysHealth.storage.backend.toUpperCase() : 'ERROR'} • PostGIS: {sysHealth.database?.postgis_enabled ? 'ON' : 'Haversine Fallback'}
            </span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">WebSockets &amp; Background Jobs</span>
            <span className="fg-kpi-value" style={{ fontSize: 20 }}>
              {sysHealth.websocket?.active_connections ?? 0} WS
            </span>
            <span style={{ fontSize: 11, color: '#475569' }}>
              AI Failed: {sysHealth.background_jobs?.ai_runs_failed ?? 0} • Sim Failed: {sysHealth.background_jobs?.simulation_jobs_failed ?? 0}
            </span>
          </div>
        </div>
      )}

      {/* Observed Weather vs Forecast Separation Card */}
      <div className="fg-grid-2">
        <div className="fg-card">
          <div style={{ fontSize: 11, fontWeight: 700, color: '#047857', marginBottom: 4 }}>
            OBSERVED WEATHER ANALYSIS (ACTUAL_OBSERVATION)
          </div>
          <div style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>
            {weatherNow?.disclosure || 'Awaiting weather sync.'}
          </div>
          {(weatherNow?.observations ?? []).slice(0, 4).map((obs: any) => (
            <div key={obs.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '5px 0', borderBottom: '1px solid #E2E8F0' }}>
              <span style={{ color: '#0F172A' }}>{obs.location_name} • {obs.measurement_type}</span>
              <span className="fg-mono" style={{ color: obs.is_stale ? '#B45309' : '#0284C7', fontWeight: 700 }}>
                {obs.value} {obs.unit} ({obs.quality_status})
              </span>
            </div>
          ))}
        </div>

        <div className="fg-card">
          <div style={{ fontSize: 11, fontWeight: 700, color: '#B45309', marginBottom: 4 }}>
            HOURLY RAINFALL FORECAST (SEPARATED — NOT OBSERVED RAIN)
          </div>
          <div style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>
            {weatherFc?.disclosure || 'Forecast predictions separated from observed telemetry.'}
          </div>
          {(weatherFc?.forecasts ?? []).slice(0, 4).map((fc: any) => (
            <div key={fc.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '5px 0', borderBottom: '1px solid #E2E8F0' }}>
              <span style={{ color: '#0F172A' }}>{fc.location_name} • {new Date(fc.observation_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="fg-mono" style={{ color: '#B45309', fontWeight: 700 }}>
                {fc.value} {fc.unit}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        {store.dataSources.map((ds) => {
          const style = STATE_STYLES[ds.connectionState] ?? STATE_STYLES.NOT_CONNECTED;
          const canSync = Boolean(ds.code && ds.code !== 'ds-citizen' && ds.code !== 'ds-cctv');
          return (
            <div key={ds.id} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>
                  {ds.category.toUpperCase()}
                </span>
                <span
                  className="fg-badge"
                  style={{ background: style.bg, color: style.color, borderColor: style.border }}
                >
                  {ds.connectionState}
                </span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>{ds.name}</div>
              <div style={{ fontSize: 12, color: '#475569' }}>
                <strong>Provider:</strong> {ds.provider}
              </div>
              {ds.licence && (
                <div style={{ fontSize: 11.5, color: '#334155' }}>
                  <strong>Licence:</strong> {ds.licence}
                </div>
              )}
              <div style={{ fontSize: 11.5, color: '#475569' }} className="fg-mono">
                Last Sync: {ds.lastSyncLabel} {ds.dataFreshness ? `• ${ds.dataFreshness}` : ''}
              </div>
              <div style={{ fontSize: 12, color: '#334155' }}>{ds.coverageNote}</div>
              {ds.errorDetails && (
                <div style={{ fontSize: 11, color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA', padding: '6px 8px', borderRadius: 6 }}>
                  Status Note: {ds.errorDetails}
                </div>
              )}
              <div
                style={{
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  padding: 9,
                  borderRadius: 8,
                  fontSize: 11,
                  color: '#92400E',
                }}
              >
                {ds.honestyDisclosure}
              </div>
              {canSync && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                  <button
                    type="button"
                    disabled={syncingCode === ds.code}
                    className="fg-btn fg-btn-secondary"
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                    onClick={() => handleSync(ds.code)}
                  >
                    <RefreshCw size={12} /> {syncingCode === ds.code ? 'Syncing...' : 'Sync Now'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ModelPerformanceView() {
  const [registryData, setRegistryData] = useState<any>(null);
  const [govData, setGovData] = useState<any>(null);

  useEffect(() => {
    void authorityClient.getModelRegistry().then((res) => {
      if (res) setRegistryData(res);
    }).catch(() => { });
    void authorityClient.getModelGovernance?.().then((res) => {
      if (res) setGovData(res);
    }).catch(() => { });
  }, []);

  const models = registryData?.models ?? [];
  const mon = registryData?.monitoring;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Activity size={18} color="#0284C7" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            AI Model Registry, Monitoring &amp; Evaluation
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Tracks registered heuristic/model versions, licences, inference latency, failed jobs, human review outcomes, and confidence
          distributions. Real-world field accuracy is not claimed without held-out Bengaluru evaluation.
        </p>
      </div>

      {mon && (
        <div className="fg-kpi-grid">
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Pipeline Runs</span>
            <span className="fg-kpi-value">{mon.total_pipeline_runs}</span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Avg Inference Latency</span>
            <span className="fg-kpi-value" style={{ color: '#0284C7' }}>{mon.avg_inference_latency_ms} ms</span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Failed Jobs / Queue</span>
            <span className="fg-kpi-value" style={{ color: mon.failed_jobs > 0 ? '#B91C1C' : '#047857' }}>
              {mon.failed_jobs} / {mon.processing_queue_length}
            </span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Confidence Distribution</span>
            <span className="fg-mono" style={{ fontSize: 13, color: '#0369A1', fontWeight: 700, marginTop: 6 }}>
              High: {mon.confidence_distribution.high_ge_0_75 ?? mon.confidence_distribution['high_ge_0.75']} •
              Med: {mon.confidence_distribution['moderate_0.45_to_0.75']} •
              Low: {mon.confidence_distribution['low_lt_0.45']}
            </span>
          </div>
        </div>
      )}

      {models.length === 0 && (
        <div className="fg-card" style={{ color: '#475569', fontSize: 13 }}>
          Live model registry metrics require active FastAPI backend API mode (heuristic OpenCV baseline v1 active in backend).
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 14 }}>
        {models.map((m: any) => (
          <div key={m.id || m.model_name} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <span className="fg-badge" style={{ background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD' }}>
                {m.deployment_status}
              </span>
              <span className="fg-mono" style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>
                v{m.model_version}
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>{m.model_name}</div>
            <div style={{ fontSize: 12, color: '#475569' }}>
              Task: {m.task} • Licence: {m.licence}
            </div>
            <div style={{ fontSize: 12, color: '#334155' }}>{m.model_source}</div>
            {m.evaluation_metrics?.note && (
              <div style={{ fontSize: 11, color: '#92400E', background: '#FFFBEB', border: '1px solid #FDE68A', padding: 8, borderRadius: 8 }}>
                {m.evaluation_metrics.note}
              </div>
            )}
          </div>
        ))}
      </div>

      {govData && (
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Model Governance, Drift &amp; Human Override Policy</h3>
            <span className="fg-badge" style={{ background: '#ECFDF5', color: '#047857', borderColor: '#A7F3D0' }}>
              Auto-Retrain: {govData.governance_policy?.auto_retrain_enabled ? 'ON' : 'OFF (HUMAN GATED)'}
            </span>
          </div>
          <div className="fg-mono" style={{ fontSize: 12, color: '#334155' }}>
            Drift Status: {govData.drift_and_calibration_monitor?.drift_status} •
            Conf Shift Δ: {govData.drift_and_calibration_monitor?.confidence_shift_delta} •
            Blur Warning Rate: {govData.drift_and_calibration_monitor?.blur_rejection_or_warning_pct}% •
            Emergency Overrides: {govData.drift_and_calibration_monitor?.emergency_safety_overrides_recorded}
          </div>
          <div style={{ fontSize: 11.5, color: '#475569' }}>
            {govData.governance_policy?.rollback_protocol}
          </div>
          {(govData.human_override_logs ?? []).length > 0 && (
            <div style={{ fontSize: 11.5, color: '#0369A1', background: '#EFF6FF', border: '1px solid #BAE6FD', padding: 10, borderRadius: 8 }}>
              <strong>Recent Human Review / Override Audits ({govData.human_override_logs.length}):</strong>{' '}
              {govData.human_override_logs.slice(0, 3).map((l: any) => `${l.action} (${l.target_id})`).join(' • ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function UserRoleManagementView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AuthorityUser['role']>('Ward Engineer');
  const [dept, setDept] = useState('BBMP SWD — South');
  const isApiMode = authorityClient.mode === 'api';

  useEffect(() => {
    if (!showAdd) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowAdd(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAdd]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Users size={18} color="#0284C7" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              User &amp; Role Management {isApiMode ? '(RBAC Policy Roster)' : '(Demo RBAC)'}
            </h2>
            <div style={{ fontSize: 12, color: '#475569' }}>
              {isApiMode
                ? 'Operator creation in API mode requires backend auth provisioning (`POST /api/v1/auth/register` or `python -m app.cli seed-admin`).'
                : 'Manage authorized operators and zone access scopes'}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="fg-btn fg-btn-primary"
          disabled={isApiMode}
          title={
            isApiMode
              ? 'Disabled in API mode: use backend registration or seed-admin CLI to provision accounts'
              : 'Add temporary demo operator'
          }
          onClick={() => {
            if (isApiMode) {
              onToast(
                'Operator provisioning in API mode requires POST /api/v1/auth/register or `python -m app.cli seed-admin`.',
                true
              );
              return;
            }
            setShowAdd(true);
          }}
        >
          <UserPlus size={14} /> {isApiMode ? 'Provision via Backend CLI' : 'Add Demo Operator'}
        </button>
      </div>

      <div className="fg-card" style={{ padding: 0 }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Operator</th>
                <th>Role</th>
                <th>Department</th>
                <th>Zones</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {store.authorityUsers.map((u) => (
                <tr key={u.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{u.name}</div>
                    <div className="fg-mono" style={{ fontSize: 11, color: '#475569' }}>{u.email}</div>
                  </td>
                  <td>
                    <select
                      aria-label={`Change role for ${u.name}`}
                      className="fg-select"
                      style={{ width: 175, padding: '5px 8px', fontSize: 12 }}
                      value={u.role}
                      onChange={async (e) => {
                        const selectedRole = e.target.value as AuthorityUser['role'];
                        const codeMap: Record<AuthorityUser['role'], 'ADMIN' | 'OPERATOR' | 'RESPONDER'> = {
                          'Command Officer': 'ADMIN',
                          'Ward Engineer': 'OPERATOR',
                          'Dispatch Lead': 'RESPONDER',
                          'Read-Only Analyst': 'RESPONDER',
                        };
                        try {
                          await authorityClient.updateAuthorityUser(u.id, {
                            role: selectedRole,
                            roleCode: codeMap[selectedRole],
                          });
                          onToast(`Updated role for ${u.name} (${codeMap[selectedRole]})`);
                        } catch (err: any) {
                          onToast(err?.message || 'Requires ADMIN role to modify users', true);
                        }
                      }}
                    >
                      <option value="Command Officer">Command Officer</option>
                      <option value="Ward Engineer">Ward Engineer</option>
                      <option value="Dispatch Lead">Dispatch Lead</option>
                      <option value="Read-Only Analyst">Read-Only Analyst</option>
                    </select>
                  </td>
                  <td style={{ fontSize: 12 }}>{u.department}</td>
                  <td style={{ fontSize: 12 }}>{u.assignedZones.join(', ')}</td>
                  <td>
                    <span
                      className="fg-badge"
                      style={{
                        background: u.active ? '#ECFDF5' : '#FEF2F2',
                        color: u.active ? '#047857' : '#B91C1C',
                        borderColor: u.active ? '#A7F3D0' : '#FECACA',
                      }}
                    >
                      {u.active ? 'ACTIVE' : 'SUSPENDED'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="fg-btn fg-btn-secondary"
                      style={{ padding: '5px 10px', fontSize: 12 }}
                      onClick={async () => {
                        try {
                          await authorityClient.updateAuthorityUser(u.id, { active: !u.active });
                          onToast(`${u.active ? 'Suspended' : 'Activated'} ${u.name}`);
                        } catch (err: any) {
                          onToast(err?.message || 'Requires ADMIN role', true);
                        }
                      }}
                    >
                      {u.active ? 'Suspend' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-demo-operator-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAdd(false);
          }}
        >
          <div className="fg-modal">
            <h3 id="add-demo-operator-title" style={{ marginTop: 0 }}>Add Demonstration Operator</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label htmlFor="demo-op-name" style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 4 }}>
                  Full Name
                </label>
                <input
                  id="demo-op-name"
                  className="fg-input"
                  placeholder="Full Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="demo-op-email" style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 4 }}>
                  Email Address
                </label>
                <input
                  id="demo-op-email"
                  className="fg-input"
                  placeholder="Email (e.g. rajesh@floodguard.demo)"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="demo-op-role" style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 4 }}>
                  Role
                </label>
                <select
                  id="demo-op-role"
                  className="fg-select"
                  value={role}
                  onChange={(e) => setRole(e.target.value as AuthorityUser['role'])}
                >
                  <option value="Command Officer">Command Officer</option>
                  <option value="Ward Engineer">Ward Engineer</option>
                  <option value="Dispatch Lead">Dispatch Lead</option>
                  <option value="Read-Only Analyst">Read-Only Analyst</option>
                </select>
              </div>
              <div>
                <label htmlFor="demo-op-dept" style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 4 }}>
                  Department
                </label>
                <input
                  id="demo-op-dept"
                  className="fg-input"
                  placeholder="Department"
                  value={dept}
                  onChange={(e) => setDept(e.target.value)}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setShowAdd(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={async () => {
                  if (!name.trim() || !email.trim()) {
                    onToast('Enter both full name and valid email address before submitting.', true);
                    return;
                  }
                  if (isApiMode) {
                    onToast('Account provisioning in API mode requires POST /api/v1/auth/register or `python -m app.cli seed-admin`.', true);
                    setShowAdd(false);
                    return;
                  }
                  try {
                    await authorityClient.addAuthorityUser({
                      name: name.trim(),
                      email: email.trim(),
                      role,
                      department: dept,
                      assignedZones: ['South'],
                      active: true,
                    });
                    setShowAdd(false);
                    onToast(`Added ${name.trim()} to demo operator roster`);
                  } catch (err: any) {
                    onToast(err?.message || 'Unable to provision operator account', true);
                  }
                }}
              >
                Add Operator
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AuditLogsView({ store }: { store: FloodGuardStoreSnapshot }) {
  const [query, setQuery] = useState('');
  const logs = store.auditLogs.filter((l) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      l.action.toLowerCase().includes(q) ||
      l.actorName.toLowerCase().includes(q) ||
      l.targetId.toLowerCase().includes(q) ||
      l.details.toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileSearch size={18} color="#0284C7" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Operational Audit Logs</h2>
            <div style={{ fontSize: 12, color: '#475569' }}>
              Every triage action, verification, dispatch, and override is logged automatically
            </div>
          </div>
        </div>
        <input
          className="fg-input"
          style={{ width: 260 }}
          placeholder="Filter logs by ID, actor, action..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="fg-card" style={{ padding: 0 }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12, color: '#475569' }}>{formatRelativeTime(l.timestamp)}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{l.actorName}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{l.actorRole}</div>
                  </td>
                  <td>
                    <span className="fg-mono" style={{ fontSize: 11, color: '#0284C7', fontWeight: 700 }}>
                      {l.action}
                    </span>
                  </td>
                  <td className="fg-mono" style={{ fontSize: 12 }}>{l.targetId}</td>
                  <td style={{ fontSize: 12.5 }}>{l.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SystemSettingsView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [sysHealth, setSysHealth] = useState<any>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const connStatus = authorityClient.getConnectionStatus?.();
  const realtimeLabel = connStatus
    ? connStatus.wsConnected
      ? 'WS CONNECTED'
      : connStatus.isStale
        ? 'STALE SYNC'
        : 'REST SYNC'
    : 'LOCAL DEMO';

  const loadHealth = () => {
    setLoadingHealth(true);
    void authorityClient
      .getSystemHealth()
      .then((res) => setSysHealth(res))
      .catch(() => setSysHealth(null))
      .finally(() => setLoadingHealth(false));
  };

  useEffect(() => {
    loadHealth();
  }, [store.lastUpdatedAt]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <Settings size={18} color="#2563EB" />
            <h2 style={{ margin: 0, fontSize: 18 }}>System Health &amp; Operational Controls</h2>
          </div>
          <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
            Live API telemetry, database connectivity, WebSocket transport, runtime version, and demonstration dataset reset.
          </p>
        </div>
        <button type="button" className="fg-btn fg-btn-secondary" onClick={loadHealth}>
          <RefreshCw size={13} /> Refresh Health
        </button>
      </div>

      {/* Live System Health Cards */}
      <div className="fg-kpi-grid">
        <div className="fg-kpi-card">
          <span className="fg-kpi-label">API Health</span>
          <span
            className="fg-kpi-value"
            style={{ fontSize: 20, color: sysHealth ? '#059669' : loadingHealth ? '#64748B' : '#B45309' }}
          >
            {loadingHealth ? 'Checking…' : sysHealth ? 'API HEALTHY' : 'DEMO / OFFLINE'}
          </span>
          <span style={{ fontSize: 11.5, color: '#475569' }}>
            {sysHealth
              ? `Avg ${sysHealth.api?.avg_latency_ms ?? 0}ms / P95 ${sysHealth.api?.p95_latency_ms ?? 0}ms • ${sysHealth.api?.server_error_rate_pct ?? 0}% 5xx`
              : 'Live backend metrics unavailable in static offline mode.'}
          </span>
        </div>

        <div className="fg-kpi-card">
          <span className="fg-kpi-label">Database Health</span>
          <span
            className="fg-kpi-value"
            style={{ fontSize: 20, color: sysHealth?.database?.connected ? '#059669' : '#64748B' }}
          >
            {sysHealth ? (sysHealth.database?.connected ? 'CONNECTED' : 'DEGRADED') : 'NOT QUERIED'}
          </span>
          <span style={{ fontSize: 11.5, color: '#475569' }}>
            PostGIS: {sysHealth?.database?.postgis_enabled ? 'Enabled' : 'Haversine / Local Fallback'} • Storage: {sysHealth?.storage?.backend?.toUpperCase() || 'LOCAL'}
          </span>
        </div>

        <div className="fg-kpi-card">
          <span className="fg-kpi-label">Service &amp; Realtime Status</span>
          <span className="fg-kpi-value" style={{ fontSize: 20, color: '#2563EB' }}>
            {realtimeLabel}
          </span>
          <span style={{ fontSize: 11.5, color: '#475569' }}>
            WS Clients: {sysHealth?.websocket?.active_connections ?? 0} • AI Failed: {sysHealth?.background_jobs?.ai_runs_failed ?? 0}
          </span>
        </div>

        <div className="fg-kpi-card">
          <span className="fg-kpi-label">Version Information</span>
          <span className="fg-kpi-value fg-mono" style={{ fontSize: 18, color: '#0F172A' }}>
            {sysHealth?.version ? `v${sysHealth.version}` : 'v1.0.0-fg'}
          </span>
          <span style={{ fontSize: 11.5, color: '#475569' }}>
            Authority Console • Scenario: {store.settings.demoScenarioMode.replace(/_/g, ' ')}
          </span>
        </div>
      </div>

      <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Demonstration Dataset Reset</h3>
          <span className="fg-badge fg-mono" style={{ background: '#F1F5F9', color: '#475569', borderColor: '#CBD5E1' }}>
            Persisted Backend / Store Action
          </span>
        </div>
        <div
          style={{
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            borderRadius: 10,
            padding: 12,
            fontSize: 12.5,
            color: '#B91C1C',
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
          }}
        >
          <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            Resetting clears any newly submitted citizen reports, verifications, team assignments,
            and audit log entries created during this session and restores the baseline Bengaluru
            synthetic scenario. Scenario rainfall &amp; what-if controls live directly inside the 3D Digital Twin.
          </span>
        </div>
        <div>
          <button
            type="button"
            className="fg-btn fg-btn-danger"
            onClick={async () => {
              try {
                await authorityClient.resetDemoData();
                const err = authorityClient.getLastError();
                if (err) {
                  onToast(`Reset sync warning: ${err}`, true);
                } else {
                  onToast('Demonstration dataset reset to canonical Bengaluru baseline');
                }
              } catch (err: any) {
                onToast(err?.message || 'Demonstration dataset reset requires ADMIN privileges in API mode.', true);
              }
            }}
          >
            <RefreshCw size={14} /> Reset Demonstration Dataset
          </button>
        </div>
      </div>
    </div>
  );
}
