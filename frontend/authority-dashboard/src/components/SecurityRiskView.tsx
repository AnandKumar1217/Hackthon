import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const SEC_STATE_STYLE: Record<string, { bg: string; color: string }> = {
  SECURE_CONTROL_VERIFIED: { bg: '#ECFDF5', color: '#047857' },
  FINDING_OPEN: { bg: '#FEF2F2', color: '#B91C1C' },
  REMEDIATION_IN_PROGRESS: { bg: '#E0F2FE', color: '#0369A1' },
  REVIEW_REQUIRED: { bg: '#FFFBEB', color: '#B45309' },
  NOT_TESTED: { bg: '#F1F5F9', color: '#475569' },
  NOT_CONFIGURED: { bg: '#F1F5F9', color: '#475569' },
};

const SEV_STYLE: Record<string, { bg: string; color: string }> = {
  CRITICAL: { bg: '#FEF2F2', color: '#B91C1C' },
  HIGH: { bg: '#FFF7ED', color: '#C2410C' },
  MEDIUM: { bg: '#FFFBEB', color: '#B45309' },
  LOW: { bg: '#E0F2FE', color: '#0369A1' },
};

export function SecurityRiskView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [ssrfUrl, setSsrfUrl] = useState('http://169.254.169.254/latest/meta-data/');
  const [ssrfResult, setSsrfResult] = useState<string | null>(null);

  const loadOverview = async () => {
    if (!authorityClient.getSecurityPostureOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getSecurityPostureOverview();
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [store.lastUpdatedAt]);

  const handleSsrfProbe = async () => {
    if (!authorityClient.checkOutboundUrlSsrf) return;
    try {
      const res = await authorityClient.checkOutboundUrlSsrf(ssrfUrl, false);
      setSsrfResult(
        res.allowed
          ? `ALLOWED: ${res.normalized_url}`
          : `BLOCKED BY SSRF GUARD: ${res.reason}`
      );
      onToast(res.allowed ? 'URL allowed by outbound policy.' : 'Blocked internal/SSRF target safely.');
      void loadOverview();
    } catch (err: any) {
      onToast(err?.message || 'SSRF policy check failed', true);
    }
  };

  if (authorityClient.mode !== 'api') {
    return (
      <div className="fg-card" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldAlert size={18} color="#0284C7" /> Security &amp; Risk Console (API Mode Required)
        </h3>
        <p style={{ color: '#475569', fontSize: 13 }}>
          Zero-Trust telemetry, brute-force lockout counters, privileged MFA posture, and STRIDE findings
          live telemetry are evaluated on the FastAPI backend. Switch off mock mode to inspect live security state.
        </p>
      </div>
    );
  }

  const summary = data?.summary ?? {};
  const counters = data?.telemetry?.counters ?? {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Truthfulness Notice */}
      <div
        className="fg-card"
        style={{
          padding: 16,
          borderColor: '#FDE68A',
          background: '#FFFBEB',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#B45309', display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={15} /> Zero-Trust Posture &amp; Honest Security Disclosure
          </div>
          <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
            {data?.honesty_disclosure ??
              'Truthful self-assessment and isolated automated test telemetry ONLY. Never claims certification or unhackability.'}
          </div>
        </div>
        <button
          type="button"
          className="fg-btn fg-btn-secondary"
          style={{ fontSize: 12 }}
          onClick={() => void loadOverview()}
          disabled={loading}
        >
          <RefreshCw size={14} /> Refresh Posture
        </button>
      </div>

      {/* KPI Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: 12,
        }}
      >
        <div className="fg-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>Controls Verified</div>
          <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#047857' }}>
            {summary.controls_verified ?? 0}/{summary.controls_total ?? 0}
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>SECURE_CONTROL_VERIFIED</div>
        </div>
        <div className="fg-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>Open Findings / Review</div>
          <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#B91C1C' }}>
            {summary.open_findings ?? 0} open • {summary.review_required ?? 0} review
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>Transparent Risk Register</div>
        </div>
        <div className="fg-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>Failed Logins / Lockouts</div>
          <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#B45309' }}>
            {counters.failed_logins ?? 0} / {counters.account_lockouts ?? 0}
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>AuthZ Denials: {counters.authorization_denials ?? 0}</div>
        </div>
        <div className="fg-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>Upload &amp; Prompt Blocks</div>
          <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#0284C7' }}>
            {(counters.malicious_or_invalid_upload_rejections ?? 0) + (counters.ai_prompt_injection_flags ?? 0)}
          </div>
          <div style={{ fontSize: 11, color: '#64748B' }}>
            Webhook/Sig Failures: {counters.webhook_signature_or_replay_failures ?? 0}
          </div>
        </div>
      </div>

      {/* Zero-Trust Controls Matrix */}
      <div className="fg-card" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShieldCheck size={16} color="#059669" /> Security Controls Posture (No Fabricated Perfect Score)
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(data?.controls ?? []).map((ctl: any) => {
            const st = SEC_STATE_STYLE[ctl.status] ?? SEC_STATE_STYLE.NOT_TESTED;
            return (
              <div
                key={ctl.control_id}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  border: '1px solid #DCE6F2',
                  background: '#F4F8FD',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#0F172A' }}>
                    <span className="fg-mono" style={{ color: '#0284C7', marginRight: 8 }}>
                      {ctl.control_id}
                    </span>
                    {ctl.title}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>{ctl.detail}</div>
                </div>
                <span
                  className="fg-badge fg-mono"
                  style={{ background: st.bg, color: st.color, fontSize: 10.5 }}
                >
                  {ctl.status}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Two-Column: SSRF Guard Verification + Privileged Access Audit */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Terminal size={16} color="#0284C7" /> Non-Destructive Outbound SSRF Policy Check
          </h3>
          <p style={{ margin: '0 0 10px', fontSize: 12, color: '#475569' }}>
            Tests URL policy offline without dispatching network traffic (blocks 169.254.169.254, RFC1918, localhost).
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="fg-input"
              value={ssrfUrl}
              onChange={(e) => setSsrfUrl(e.target.value)}
              aria-label="SSRF validation target URL"
              style={{ flex: 1, fontSize: 12 }}
            />
            <button type="button" className="fg-btn fg-btn-cyan" style={{ fontSize: 12 }} onClick={() => void handleSsrfProbe()}>
              Check Policy
            </button>
          </div>
          {ssrfResult && (
            <div
              className="fg-mono"
              style={{
                marginTop: 10,
                fontSize: 11.5,
                padding: 8,
                borderRadius: 8,
                background: ssrfResult.startsWith('BLOCKED') ? '#ECFDF5' : '#FFFBEB',
                border: ssrfResult.startsWith('BLOCKED') ? '1px solid #A7F3D0' : '1px solid #FDE68A',
                color: ssrfResult.startsWith('BLOCKED') ? '#047857' : '#B45309',
              }}
            >
              {ssrfResult}
            </div>
          )}
        </div>

        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={16} color="#D97706" /> Privileged Accounts &amp; MFA Readiness Audit
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
            {(data?.privileged_accounts ?? []).map((u: any) => (
              <div
                key={u.id_prefix}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 12,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: '#F4F8FD',
                  border: '1px solid #DCE6F2',
                }}
              >
                <span className="fg-mono" style={{ color: '#0F172A' }}>
                  usr:{u.id_prefix} • <strong>{u.role}</strong> ({u.is_active ? 'active' : 'suspended'})
                </span>
                <span className="fg-badge fg-mono" style={{ background: '#FFFBEB', color: '#B45309', borderColor: '#FDE68A', fontSize: 10 }}>
                  MFA: {u.mfa_posture}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* STRIDE Findings Register */}
      <div className="fg-card" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Lock size={16} color="#0284C7" /> Security Findings Register &amp; Remediation Status
        </h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Severity</th>
                <th>Component &amp; STRIDE</th>
                <th>Status</th>
                <th>Control / Residual Note</th>
              </tr>
            </thead>
            <tbody>
              {(data?.findings_register ?? []).map((f: any) => {
                const sev = SEV_STYLE[f.severity] ?? SEV_STYLE.LOW;
                const st = SEC_STATE_STYLE[f.status] ?? SEC_STATE_STYLE.NOT_TESTED;
                return (
                  <tr key={f.finding_id}>
                    <td className="fg-mono" style={{ fontWeight: 700, color: '#0284C7' }}>
                      {f.finding_id}
                    </td>
                    <td>
                      <span className="fg-badge fg-mono" style={{ background: sev.bg, color: sev.color, fontSize: 10 }}>
                        {f.severity}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{f.component}</div>
                      <div style={{ fontSize: 11, color: '#64748B' }}>{f.stride_category}</div>
                    </td>
                    <td>
                      <span className="fg-badge fg-mono" style={{ background: st.bg, color: st.color, fontSize: 10 }}>
                        {f.status}
                      </span>
                    </td>
                    <td style={{ color: '#334155', maxWidth: 420 }}>{f.fix_applied}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Security Events & IR Playbook */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Recent Security Events &amp; AuthZ Denials</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {(data?.telemetry?.recent_events ?? []).length === 0 ? (
              <div style={{ fontSize: 12, color: '#64748B' }}>
                No security events recorded in this session yet (failed logins, WS channel denials, SSRF blocks appear here).
              </div>
            ) : (
              (data?.telemetry?.recent_events ?? []).map((ev: any) => (
                <div
                  key={ev.event_id}
                  style={{
                    padding: 8,
                    borderRadius: 8,
                    background: '#F4F8FD',
                    border: '1px solid #DCE6F2',
                    fontSize: 11.5,
                  }}
                >
                  <div className="fg-mono" style={{ color: '#B45309', fontWeight: 700 }}>
                    {ev.action} • {ev.result} ({ev.risk_category})
                  </div>
                  <div style={{ color: '#0F172A', marginTop: 2 }}>{ev.summary}</div>
                  <div className="fg-mono" style={{ color: '#64748B', fontSize: 10.5, marginTop: 2 }}>
                    {ev.actor_identity} • {ev.resource} • {ev.correlation_id}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Manual Security Incident Response Playbook (10 Steps)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {(data?.incident_response_playbook ?? []).map((step: any) => (
              <div
                key={step.step}
                style={{
                  padding: 8,
                  borderRadius: 8,
                  background: '#F4F8FD',
                  border: '1px solid #DCE6F2',
                  fontSize: 11.5,
                }}
              >
                <span className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>
                  #{step.step} {step.stage}
                </span>{' '}
                <span style={{ color: '#64748B' }}>({step.owner}):</span>{' '}
                <span style={{ color: '#334155' }}>{step.action}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
