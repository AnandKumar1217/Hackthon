import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Download,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const CAP_STYLE: Record<string, { bg: string; color: string }> = {
  IMPLEMENTED_AND_VERIFIED: { bg: '#ECFDF5', color: '#047857' },
  IMPLEMENTED_NOT_FULLY_VERIFIED: { bg: '#FFFBEB', color: '#B45309' },
  DEMONSTRATION_ONLY: { bg: '#E0F2FE', color: '#0369A1' },
  SIMULATED: { bg: '#F5F3FF', color: '#6D28D9' },
  PLANNED: { bg: '#F1F5F9', color: '#475569' },
  BLOCKED: { bg: '#FEF2F2', color: '#B91C1C' },
};

export function FieldPilotView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [selectedScenario, setSelectedScenario] = useState('bengaluru_corridor_surge');
  const [lastRun, setLastRun] = useState<any>(null);
  const [fbCategory, setFbCategory] = useState('CITIZEN_REPORTING');
  const [fbTitle, setFbTitle] = useState('');
  const [fbSteps, setFbSteps] = useState('');

  const loadPilot = async () => {
    if (!authorityClient.getFieldPilotOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getFieldPilotOverview();
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPilot();
  }, [store.lastUpdatedAt]);

  const handleRunScenario = async () => {
    if (!authorityClient.runFieldPilotDemoScenario) return;
    try {
      const res = await authorityClient.runFieldPilotDemoScenario(selectedScenario);
      setLastRun(res);
      onToast(`Executed synthetic validation '${res.incident_reference}' (SIMULATED_FIELD_VALIDATION).`);
      void authorityClient.refresh();
    } catch (err: any) {
      onToast(err?.message || 'Scenario run failed', true);
    }
  };

  const handleExport = async () => {
    if (!authorityClient.exportFieldPilotSummary) return;
    try {
      const bundle = await authorityClient.exportFieldPilotSummary();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `floodguard-pilot-validation-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast('Exported PII-free validation summary JSON.');
    } catch (err: any) {
      onToast(err?.message || 'Export failed', true);
    }
  };

  const handleSubmitFeedback = async () => {
    if (!authorityClient.submitFieldPilotFeedback || fbTitle.trim().length < 4 || fbSteps.trim().length < 6) {
      onToast('Provide feedback title (>=4 chars) and reproduction steps (>=6 chars).', true);
      return;
    }
    try {
      await authorityClient.submitFieldPilotFeedback({
        category: fbCategory,
        severity: 'medium',
        title: fbTitle.trim(),
        reproduction_steps: fbSteps.trim(),
      });
      setFbTitle('');
      setFbSteps('');
      onToast('Logged pilot validation feedback item.');
      void loadPilot();
    } catch (err: any) {
      onToast(err?.message || 'Failed to save feedback', true);
    }
  };

  if (authorityClient.mode !== 'api') {
    return (
      <div className="fg-card" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Compass size={18} color="#0284C7" /> Field Pilot &amp; Validation Mode (API Mode Required)
        </h3>
        <p style={{ color: '#475569', fontSize: 13 }}>
          Controlled Bengaluru dry-run scenario execution, pilot gate readiness matrix, and feedback triage require live FastAPI backend mode.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Gate Decision Banner */}
      <div
        className="fg-card"
        style={{
          padding: 16,
          borderColor: '#FDE68A',
          background: '#FFFBEB',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: '#B45309', display: 'flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={15} /> Gate Decision: {data?.recommended_gate_decision ?? 'CONDITIONAL_TABLETOP_AND_SANDBOX_DRY_RUN_ONLY'}
          </div>
          <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
            {data?.gate_rationale ?? 'No live public field trial conducted yet. Synthetic sandbox & tabletop scenarios only.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 12 }} onClick={() => void handleExport()}>
            <Download size={14} /> Export JSON
          </button>
          <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 12 }} onClick={() => void loadPilot()} disabled={loading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Controlled Demonstration Scenario Runner */}
      <div className="fg-card" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Play size={16} color="#0284C7" /> Controlled Demonstration &amp; Validation Scenario Runner
        </h3>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: '#475569' }}>
          Generates explicitly stamped <code>SIMULATED_FIELD_VALIDATION</code> records (never confused with real emergency reports).
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <select
            className="fg-input"
            aria-label="Select validation scenario"
            value={selectedScenario}
            onChange={(e) => setSelectedScenario(e.target.value)}
            style={{ flex: 1, minWidth: 260, fontSize: 12 }}
          >
            {(data?.demo_scenarios ?? []).map((sc: any) => (
              <option key={sc.scenario_code} value={sc.scenario_code}>
                {sc.title}
              </option>
            ))}
          </select>
          <button type="button" className="fg-btn fg-btn-cyan" style={{ fontSize: 12 }} onClick={() => void handleRunScenario()}>
            Run Controlled Scenario
          </button>
        </div>

        {lastRun && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: '#EFF6FF', border: '1px solid #BAE6FD', fontSize: 12 }}>
            <div className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>
              {lastRun.epistemic_label} • {lastRun.incident_reference} (FPI {lastRun.fpi_score}) • {lastRun.ward_name}
            </div>
            <div style={{ color: '#B45309', fontSize: 11.5, marginTop: 3 }}>{lastRun.warning}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {(lastRun.steps ?? []).map((st: any) => (
                <span key={st.step} className="fg-badge fg-mono" style={{ background: '#ECFDF5', color: '#047857', borderColor: '#A7F3D0', fontSize: 10 }}>
                  #{st.step} {st.stage}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Capability Readiness Matrix */}
      <div className="fg-card" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 10px', fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
          <CheckCircle2 size={16} color="#059669" /> Platform Capability Classification &amp; Blockers
        </h3>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(data?.capabilities ?? []).map((cap: any) => {
            const st = CAP_STYLE[cap.classification] ?? CAP_STYLE.PLANNED;
            return (
              <div
                key={cap.capability}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: '#F4F8FD',
                  border: '1px solid #DCE6F2',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 260 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, color: '#0F172A' }}>
                    {cap.capability} {cap.pilot_blocker && <span style={{ color: '#B91C1C', fontSize: 11 }}>(Blocker)</span>}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{cap.evidence}</div>
                </div>
                <span className="fg-badge fg-mono" style={{ background: st.bg, color: st.color, fontSize: 10 }}>
                  {cap.classification}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Candidate Bengaluru Areas & Feedback */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Candidate Bengaluru Pilot Areas (Unapproved)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(data?.candidate_areas ?? []).map((area: any) => (
              <div key={area.ward_code} style={{ padding: 10, borderRadius: 10, background: '#F4F8FD', border: '1px solid #DCE6F2', fontSize: 12 }}>
                <div style={{ fontWeight: 700, color: '#0284C7' }}>{area.name} ({area.ward_code})</div>
                <div className="fg-mono" style={{ fontSize: 10.5, color: '#B45309', marginTop: 2 }}>{area.evaluation_status}</div>
                <div style={{ color: '#334155', marginTop: 4 }}>{area.rationale}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="fg-card" style={{ padding: 16 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Pilot Feedback &amp; Usability Triage Log</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
            <select
              className="fg-input"
              aria-label="Feedback category"
              value={fbCategory}
              onChange={(e) => setFbCategory(e.target.value)}
              style={{ fontSize: 12 }}
            >
              {(data?.feedback_categories ?? ['CITIZEN_REPORTING']).map((c: string) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="text"
              className="fg-input"
              placeholder="Issue summary (e.g., Kannada label unclear)"
              value={fbTitle}
              onChange={(e) => setFbTitle(e.target.value)}
              style={{ fontSize: 12 }}
            />
            <input
              type="text"
              className="fg-input"
              placeholder="Reproduction steps"
              value={fbSteps}
              onChange={(e) => setFbSteps(e.target.value)}
              style={{ fontSize: 12 }}
            />
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 12 }} onClick={() => void handleSubmitFeedback()}>
              Log Dry-Run Feedback
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
            {(data?.feedback_items ?? []).map((fb: any) => (
              <div key={fb.id} style={{ padding: 8, borderRadius: 8, background: '#F4F8FD', border: '1px solid #DCE6F2', fontSize: 11.5 }}>
                <div className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>{fb.category} • {fb.status}</div>
                <div style={{ color: '#0F172A', fontWeight: 600 }}>{fb.title}</div>
                <div style={{ color: '#475569' }}>{fb.reproduction_steps}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
