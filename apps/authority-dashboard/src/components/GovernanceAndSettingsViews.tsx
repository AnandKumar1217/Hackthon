import React, { useState } from 'react';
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

export function DataSourceMonitoringView({ store }: { store: FloodGuardStoreSnapshot }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ borderColor: 'rgba(245, 158, 11, 0.4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Database size={18} color="#F59E0B" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Data-Source Monitoring & Integration Honesty</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#FDE68A' }}>
          In Phase 1, external municipal, weather, CCTV, and IoT sensor feeds are explicitly
          disconnected. Only the centralized FLOODGUARD demonstration store is active.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 14 }}>
        {store.dataSources.map((ds) => {
          const isDemoActive = ds.connectionState === 'SIMULATED_DEMO';
          return (
            <div key={ds.id} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, color: '#94A3B8', fontWeight: 600 }}>
                  {ds.category.toUpperCase()}
                </span>
                <span
                  className="fg-badge"
                  style={{
                    background: isDemoActive ? 'rgba(6,182,212,0.16)' : 'rgba(239,68,68,0.14)',
                    color: isDemoActive ? '#22D3EE' : '#FCA5A5',
                    borderColor: isDemoActive ? 'rgba(6,182,212,0.4)' : 'rgba(239,68,68,0.35)',
                  }}
                >
                  {isDemoActive ? 'SIMULATED DEMO ACTIVE' : 'NOT CONNECTED (PHASE 1)'}
                </span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{ds.name}</div>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>Provider: {ds.provider}</div>
              <div style={{ fontSize: 12, color: '#CBD5E1' }}>{ds.coverageNote}</div>
              <div
                style={{
                  background: '#081224',
                  padding: 9,
                  borderRadius: 8,
                  fontSize: 11,
                  color: '#FCD34D',
                }}
              >
                {ds.honestyDisclosure}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ModelPerformanceView() {
  const models = [
    {
      name: 'FG-Vision Depth & Water Coverage Estimator (Mock)',
      evalDataset: 'Synthetic Urban Flood Benchmark v0.4 (1,200 curated frames)',
      f1: '0.86',
      calibration: 'ECE 0.048',
      status: 'Offline Eval Placeholder',
    },
    {
      name: 'Spatiotemporal Duplicate Clustering Heuristic',
      evalDataset: 'Bengaluru Simulated Surge Scenario (320 paired reports)',
      f1: '0.91',
      calibration: 'Precision 0.93',
      status: 'Demo Heuristic Active',
    },
    {
      name: 'Flood Priority Index (FPI) Multi-Factor Scorer',
      evalDataset: 'Expert Table-Top Ranking Alignment (Bengaluru Wards)',
      f1: '0.89',
      calibration: 'Rank Corr ρ=0.92',
      status: 'Rule + Weight Engine Active',
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Activity size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            Model Performance & Evaluation (Offline / Synthetic Benchmarks)
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Phase 1 displays target evaluation structure and synthetic benchmark baselines. Live model
          training and production telemetry begin in Phase 2+.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 14 }}>
        {models.map((m) => (
          <div key={m.name} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="fg-badge" style={{ alignSelf: 'flex-start', background: '#0F223D', color: '#22D3EE' }}>
              {m.status}
            </span>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{m.name}</div>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>{m.evalDataset}</div>
            <div style={{ display: 'flex', gap: 18, marginTop: 4 }}>
              <div>
                <div style={{ fontSize: 11, color: '#64748B' }}>Benchmark Score</div>
                <div className="fg-mono" style={{ fontSize: 20, fontWeight: 800, color: '#6EE7B7' }}>
                  {m.f1}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: '#64748B' }}>Calibration</div>
                <div className="fg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#38BDF8' }}>
                  {m.calibration}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function UserRoleManagementView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AuthorityUser['role']>('Ward Engineer');
  const [dept, setDept] = useState('BBMP SWD — South');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Users size={18} color="#22D3EE" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>User & Role Management (Demo RBAC)</h2>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              Manage authorized operators and zone access scopes
            </div>
          </div>
        </div>
        <button type="button" className="fg-btn fg-btn-primary" onClick={() => setShowAdd(true)}>
          <UserPlus size={14} /> Add Demo Operator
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
                    <div className="fg-mono" style={{ fontSize: 11, color: '#94A3B8' }}>{u.email}</div>
                  </td>
                  <td>
                    <select
                      aria-label={`Change role for ${u.name}`}
                      className="fg-select"
                      style={{ width: 175, padding: '5px 8px', fontSize: 12 }}
                      value={u.role}
                      onChange={async (e) => {
                        try {
                          await authorityClient.updateAuthorityUser(u.id, {
                            role: e.target.value as AuthorityUser['role'],
                          });
                          onToast(`Updated role for ${u.name}`);
                        } catch (err: any) {
                          onToast(err?.message || 'Requires ADMIN role to modify users');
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
                        background: u.active ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.15)',
                        color: u.active ? '#6EE7B7' : '#FCA5A5',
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
                          onToast(err?.message || 'Requires ADMIN role');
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
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal">
            <h3 style={{ marginTop: 0 }}>Add Demonstration Operator</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="fg-input"
                placeholder="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className="fg-input"
                placeholder="Email (e.g. rajesh@floodguard.demo)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <select
                className="fg-select"
                value={role}
                onChange={(e) => setRole(e.target.value as AuthorityUser['role'])}
              >
                <option value="Command Officer">Command Officer</option>
                <option value="Ward Engineer">Ward Engineer</option>
                <option value="Dispatch Lead">Dispatch Lead</option>
                <option value="Read-Only Analyst">Read-Only Analyst</option>
              </select>
              <input
                className="fg-input"
                placeholder="Department"
                value={dept}
                onChange={(e) => setDept(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setShowAdd(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={async () => {
                  if (!name.trim() || !email.trim()) return;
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
                    onToast(`Added ${name.trim()} to operator roster`);
                  } catch (err: any) {
                    setShowAdd(false);
                    onToast(err?.message || 'Use CLI seed-admin or register endpoint');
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
          <FileSearch size={18} color="#22D3EE" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Operational Audit Logs</h2>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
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
                  <td style={{ fontSize: 12, color: '#94A3B8' }}>{formatRelativeTime(l.timestamp)}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{l.actorName}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>{l.actorRole}</div>
                  </td>
                  <td>
                    <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700 }}>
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
  onToast: (msg: string) => void;
}) {
  const { settings } = store;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Settings size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>System & Demonstration Controls</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Configure simulated Bengaluru scenario parameters, Flood Priority Index weighting, or
          reset the demonstration dataset.
        </p>
      </div>

      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Simulated Weather & Scenario Mode</h3>
          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>
              Scenario Preset
            </label>
            <select
              className="fg-select"
              value={settings.demoScenarioMode}
              onChange={(e) => {
                const mode = e.target.value as typeof settings.demoScenarioMode;
                const rain = mode === 'cloudburst_stress' ? 82 : mode === 'heavy_rain_burst' ? 54 : 18;
                authorityClient.updateSettings({
                  demoScenarioMode: mode,
                  simulatedRainfallMmHr: rain,
                });
                onToast(`Switched demo scenario to ${mode.replace(/_/g, ' ')}`);
              }}
            >
              <option value="normal_monsoon">Normal Monsoon Drizzle (18 mm/hr)</option>
              <option value="heavy_rain_burst">Evening Heavy Rain Burst (54 mm/hr)</option>
              <option value="cloudburst_stress">Cloudburst Stress Scenario (82 mm/hr)</option>
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>
              Simulated Rainfall Intensity: <strong className="fg-mono">{settings.simulatedRainfallMmHr} mm/hr</strong>
            </label>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.simulatedRainfallMmHr}
              onChange={(e) =>
                authorityClient.updateSettings({ simulatedRainfallMmHr: Number(e.target.value) })
              }
              style={{ width: '100%' }}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={settings.autoClusterDuplicates}
              onChange={(e) =>
                authorityClient.updateSettings({ autoClusterDuplicates: e.target.checked })
              }
            />
            <span>Flag nearby duplicate candidates automatically in AI advisory</span>
          </label>
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Demonstration Data Controls</h3>
          <div
            style={{
              background: 'rgba(239,68,68,0.1)',
              border: '1px solid rgba(239,68,68,0.35)',
              borderRadius: 10,
              padding: 12,
              fontSize: 12,
              color: '#FCA5A5',
              display: 'flex',
              gap: 8,
            }}
          >
            <ShieldAlert size={16} style={{ flexShrink: 0 }} />
            <span>
              Resetting clears any newly submitted citizen reports, verifications, team assignments,
              and audit log entries created during your session and restores the baseline Bengaluru
              synthetic scenario.
            </span>
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-danger"
            onClick={async () => {
              await authorityClient.resetDemoData();
              onToast('Refreshed operational state from backend database');
            }}
          >
            <RefreshCw size={14} /> Reset Demonstration Dataset
          </button>
        </div>
      </div>
    </div>
  );
}
