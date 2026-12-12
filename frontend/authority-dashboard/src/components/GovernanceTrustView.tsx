import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Clock,
  Cpu,
  Database,
  FileCheck2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const READINESS_BADGE: Record<string, { bg: string; color: string }> = {
  COMPLIANT_CONTROL_VERIFIED: { bg: '#ECFDF5', color: '#047857' },
  REVIEW_REQUIRED: { bg: '#FFFBEB', color: '#B45309' },
  GAP_IDENTIFIED: { bg: '#FEF2F2', color: '#B91C1C' },
  NOT_IMPLEMENTED: { bg: '#F1F5F9', color: '#475569' },
  NOT_APPLICABLE: { bg: '#F8FAFC', color: '#64748B' },
};

const CLASS_BADGE: Record<string, string> = {
  PUBLIC: '#047857',
  INTERNAL: '#0369A1',
  CONFIDENTIAL: '#B45309',
  RESTRICTED: '#B91C1C',
  PERSONAL_DATA: '#BE185D',
  SENSITIVE_OPERATIONAL_DATA: '#C2410C',
};

export function GovernanceTrustView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [retentionResult, setRetentionResult] = useState<string | null>(null);
  const [secTitle, setSecTitle] = useState('');
  const [secSummary, setSecSummary] = useState('');

  const loadGovernance = async () => {
    if (!authorityClient.getGovernanceTrustOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getGovernanceTrustOverview();
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadGovernance();
  }, [store.lastUpdatedAt]);

  const handleRetentionDryRun = async () => {
    if (!authorityClient.evaluateRetentionPolicies) return;
    try {
      const res = await authorityClient.evaluateRetentionPolicies(true);
      setRetentionResult(
        `Dry-Run (${res.evaluated_at}): ${res.reports_eligible_for_anonymization} eligible reports, ` +
          `${res.reports_protected_by_legal_hold} protected by Legal Hold, ` +
          `${res.notifications_eligible_for_purge} expired notifications.`
      );
      onToast('Retention evaluation dry-run complete.');
    } catch (err: any) {
      onToast(err?.message || 'Requires ADMIN role to evaluate retention.', true);
    }
  };

  const handleReportSecurityIncident = async () => {
    if (!authorityClient.logSecurityIncident || secTitle.trim().length < 4 || secSummary.trim().length < 8) {
      onToast('Enter title (>=4 chars) and summary (>=8 chars) to log a security event.', true);
      return;
    }
    try {
      const res = await authorityClient.logSecurityIncident({
        title: secTitle.trim(),
        severity: 'medium',
        affected_classification: 'RESTRICTED',
        summary: secSummary.trim(),
      });
      onToast(`Logged ${res.incident_code} (${res.status}).`);
      setSecTitle('');
      setSecSummary('');
      void loadGovernance();
    } catch (err: any) {
      onToast(err?.message || 'Unable to log security incident.', true);
    }
  };

  const checklist = data?.readiness_checklist ?? [];
  const inventory = data?.inventory ?? [];
  const policies = data?.retention_policies ?? [];
  const aiCapabilities = data?.ai_capabilities_governance ?? [];
  const overrides = data?.structured_human_overrides ?? [];
  const deletionReqs = data?.deletion_requests ?? [];
  const legalHolds = data?.legal_holds ?? [];
  const secIncidents = data?.security_incidents ?? [];
  const thirdParty = data?.third_party_datasets ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header & Honest Legal Boundary */}
      <div className="fg-card" style={{ borderColor: '#A7F3D0', background: '#F7FEFB' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} color="#059669" />
            <h2 style={{ margin: 0, fontSize: 18 }}>Data Governance, Privacy &amp; Responsible AI Trust Center</h2>
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            style={{ fontSize: 12 }}
            onClick={() => void loadGovernance()}
            disabled={loading}
          >
            <RefreshCw size={13} /> {loading ? 'Refreshing...' : 'Refresh Evidence'}
          </button>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#92400E', fontWeight: 500 }}>
          {data?.legal_disclaimer ||
            'Technical governance & readiness evidence ONLY — NOT formal DPDP legal compliance certification, ISO 27001 accreditation, or independent Responsible-AI audit sign-off.'}
        </p>
      </div>

      {/* Honest Readiness Checklist */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <FileCheck2 size={16} color="#0284C7" />
          <h3 style={{ margin: 0, fontSize: 15 }}>India Regulatory &amp; Security Control Readiness</h3>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Control</th>
                <th>Framework</th>
                <th>Status (Evidence-Based)</th>
                <th>Verified Evidence &amp; Honest Gap</th>
              </tr>
            </thead>
            <tbody>
              {checklist.map((c: any) => {
                const st = READINESS_BADGE[c.status] ?? READINESS_BADGE.REVIEW_REQUIRED;
                return (
                  <tr key={c.control_id}>
                    <td className="fg-mono" style={{ fontSize: 11.5 }}>{c.control_id}</td>
                    <td style={{ fontWeight: 600 }}>{c.framework}</td>
                    <td>
                      <span className="fg-badge" style={{ background: st.bg, color: st.color }}>
                        {c.status}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div style={{ color: '#0F172A' }}>{c.evidence}</div>
                      <div style={{ color: '#B45309', marginTop: 2, fontWeight: 500 }}>Gap: {c.gap} (Owner: {c.owner})</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Data Inventory & Classification */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <Database size={16} color="#0284C7" />
          <h3 style={{ margin: 0, fontSize: 15 }}>Data Inventory &amp; 6-Tier Classification</h3>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Data Category</th>
                <th>Classification</th>
                <th>Retention</th>
                <th>Access &amp; Sharing Guardrails</th>
              </tr>
            </thead>
            <tbody>
              {inventory.map((item: any) => (
                <tr key={item.category_key}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.title}</div>
                    <div className="fg-mono" style={{ fontSize: 11, color: '#64748B' }}>
                      {(item.tables_or_stores ?? []).join(', ')}
                    </div>
                  </td>
                  <td>
                    <span className="fg-mono" style={{ fontSize: 11.5, color: CLASS_BADGE[item.classification] || '#334155', fontWeight: 700 }}>
                      {item.classification}
                    </span>
                  </td>
                  <td style={{ fontSize: 12 }}>{item.retention_period}</td>
                  <td style={{ fontSize: 12, color: '#334155' }}>
                    {item.access_permissions} <span style={{ color: '#64748B' }}>{item.sharing_restrictions}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Retention Evaluation, Legal Holds & Deletion Queue */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={16} color="#0284C7" />
              <h3 style={{ margin: 0, fontSize: 15 }}>Retention Policies ({policies.length})</h3>
            </div>
            <button type="button" className="fg-btn fg-btn-primary" style={{ fontSize: 12 }} onClick={() => void handleRetentionDryRun()}>
              Run Dry-Run Check
            </button>
          </div>
          {retentionResult && (
            <div className="fg-mono" style={{ fontSize: 11.5, padding: 8, borderRadius: 8, background: '#EFF6FF', border: '1px solid #BAE6FD', color: '#0369A1' }}>
              {retentionResult}
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflow: 'auto' }}>
            {policies.map((p: any) => (
              <div key={p.policy_key} style={{ padding: '6px 8px', borderBottom: '1px solid #E2E8F0', fontSize: 12 }}>
                <strong>{p.data_category}</strong> —{' '}
                <span className="fg-mono" style={{ color: '#047857', fontWeight: 700 }}>{p.retention_days}d</span>
                <div style={{ fontSize: 11, color: '#64748B' }}>{p.deletion_method}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={16} color="#D97706" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Deletion Requests &amp; Active Legal Holds</h3>
          </div>
          <div style={{ fontSize: 12, color: '#334155' }}>
            Active Legal Holds: <strong>{legalHolds.filter((h: any) => h.is_active).length}</strong> &nbsp;|&nbsp; Tracked Deletion Requests:{' '}
            <strong>{deletionReqs.length}</strong>
          </div>
          {deletionReqs.length === 0 && legalHolds.length === 0 ? (
            <div style={{ fontSize: 12, color: '#64748B' }}>No pending deletion requests or safety holds in this session.</div>
          ) : (
            <div style={{ fontSize: 11.5, maxHeight: 200, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {legalHolds.slice(0, 5).map((h: any) => (
                <div key={h.id} style={{ background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 8, borderRadius: 8 }}>
                  HOLD [{h.target_type}:{h.target_id.slice(0, 8)}] — {h.is_active ? 'ACTIVE' : 'RELEASED'}: {h.reason}
                </div>
              ))}
              {deletionReqs.slice(0, 5).map((d: any) => (
                <div key={d.id} style={{ background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 8, borderRadius: 8 }}>
                  DELETION [{d.user_id_prefix}] — <strong>{d.status}</strong> ({d.records_anonymized_count} scrubbed)
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Responsible AI & Human Overrides */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Cpu size={16} color="#0284C7" />
          <h3 style={{ margin: 0, fontSize: 15 }}>Responsible AI Matrix (11 Capabilities) &amp; Human Overrides</h3>
        </div>
        <div style={{ fontSize: 12, color: '#475569', marginBottom: 10 }}>
          Strict anti-autonomy guardrails: AI never dispatches emergency teams, closes complaints, issues statutory CAP alerts, or declares roads safe.
          Recent recorded human overrides: <strong style={{ color: '#0F172A' }}>{overrides.length}</strong>.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 10 }}>
          {aiCapabilities.slice(0, 6).map((cap: any) => (
            <div key={cap.capability} style={{ background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 10, borderRadius: 10, fontSize: 12 }}>
              <div style={{ fontWeight: 700, color: '#0F172A' }}>{cap.capability}</div>
              <div className="fg-mono" style={{ fontSize: 11, color: '#0284C7', fontWeight: 600, marginTop: 2 }}>
                {cap.model_ref} • {cap.epistemic_tag}
              </div>
              <div style={{ color: '#475569', marginTop: 4 }}>{cap.limitations}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Third-Party Dataset Governance & Security Incident Register */}
      <div className="fg-grid-2">
        <div className="fg-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <ShieldAlert size={16} color="#D97706" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Third-Party Dataset Licence Governance</h3>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflow: 'auto', fontSize: 12 }}>
            {thirdParty.map((tp: any) => (
              <div key={tp.code} style={{ padding: '6px 0', borderBottom: '1px solid #E2E8F0' }}>
                <strong>{tp.name}</strong> ({tp.licence})
                <div style={{ fontSize: 11, color: '#475569' }}>{tp.approval_status} — {tp.redistribution_restriction}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertOctagon size={16} color="#DC2626" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Security Incident Register ({secIncidents.length})</h3>
          </div>
          <input
            className="fg-input"
            placeholder="Incident title (e.g. Suspicious signed-URL scan)"
            value={secTitle}
            onChange={(e) => setSecTitle(e.target.value)}
          />
          <input
            className="fg-input"
            placeholder="Containment summary & affected data scope"
            value={secSummary}
            onChange={(e) => setSecSummary(e.target.value)}
          />
          <button type="button" className="fg-btn fg-btn-secondary" style={{ alignSelf: 'flex-start', fontSize: 12 }} onClick={() => void handleReportSecurityIncident()}>
            Log Security Event
          </button>
          {secIncidents.slice(0, 3).map((s: any) => (
            <div key={s.id} style={{ background: '#F4F8FD', border: '1px solid #DCE6F2', padding: 8, borderRadius: 8, fontSize: 11.5 }}>
              <strong className="fg-mono">{s.incident_code}</strong> [{s.severity.toUpperCase()} • {s.status}] — {s.title}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
