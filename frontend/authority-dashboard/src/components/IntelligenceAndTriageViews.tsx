import React, { useEffect, useState } from 'react';
import { Building2, Cpu, GitMerge, ShieldCheck } from 'lucide-react';
import type {
  Department,
  FloodGuardStoreSnapshot,
} from '@floodguard/shared';
import { authorityClient } from '../services/client';
import type { SeverityLevel } from '@floodguard/design-system';
import { SeverityBadge, StatusBadge } from './Badges';

interface ViewProps {
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function AIIntelligenceView({
  store,
  operatorName,
  onOpenIncidentDetail,
  onToast,
}: ViewProps) {
  const [overrideTarget, setOverrideTarget] = useState<string | null>(null);
  const [newSeverity, setNewSeverity] = useState<SeverityLevel>('high');
  const [reason, setReason] = useState('');
  const [historyTarget, setHistoryTarget] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<any>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantReply, setAssistantReply] = useState<any>(null);
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<string | null>(null);
  const [decisionData, setDecisionData] = useState<any>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const askAssistant = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setAssistantBusy(true);
    setAssistantError(null);
    try {
      if (!authorityClient.queryOperationalAssistant) {
        throw new Error('Operational assistant is available only in live backend mode.');
      }
      const res = await authorityClient.queryOperationalAssistant(trimmed);
      setAssistantReply(res);
    } catch (err: any) {
      setAssistantError(err?.message || 'Unable to query grounded intelligence assistant.');
    } finally {
      setAssistantBusy(false);
    }
  };

  const openDecisionSupport = async (incId: string) => {
    setDecisionTarget(incId);
    setDecisionData(null);
    setDecisionError(null);
    try {
      if (!authorityClient.getIncidentRecommendations || !authorityClient.getIncidentTemporalIntelligence) {
        throw new Error('Decision support API unavailable in offline mock mode.');
      }
      const [recs, temporal] = await Promise.all([
        authorityClient.getIncidentRecommendations(incId),
        authorityClient.getIncidentTemporalIntelligence(incId),
      ]);
      setDecisionData({ recs, temporal });
    } catch (err: any) {
      setDecisionError(err?.message || 'Failed to load operator decision support.');
    }
  };

  useEffect(() => {
    if (!overrideTarget && !historyTarget && !decisionTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOverrideTarget(null);
        setHistoryTarget(null);
        setDecisionTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [overrideTarget, historyTarget, decisionTarget]);

  const openHistory = async (incId: string) => {
    setHistoryTarget(incId);
    setHistoryData(null);
    setHistoryError(null);
    try {
      const res = await authorityClient.getIncidentIntelligence(incId);
      if (!res) {
        setHistoryError('Versioned AI & FPI assessment ledger is unavailable in offline mock mode.');
        return;
      }
      setHistoryData(res);
    } catch (err: any) {
      setHistoryError(err?.message || 'Unable to load AI version history.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ borderColor: 'rgba(6,182,212,0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Cpu size={18} color="#0284C7" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            AI Intelligence Assessment (Decision Support Only)
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          All computer-vision heuristics, exposure counts, and priority bands are{' '}
          <strong style={{ color: '#B45309' }}>advisory recommendations</strong> generated over
          demonstration/heuristic models. Photographs alone cannot determine water depth or velocity; operators retain final authority.
        </p>
      </div>

      {/* Grounded Operational Intelligence Assistant (Phase 15) */}
      <div className="fg-card" style={{ borderColor: '#A7F3D0', background: '#F7FEFB' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <strong style={{ fontSize: 14, color: '#047857' }}>
            Grounded Operational Intelligence Assistant (PostgreSQL Citations Only)
          </strong>
          <span className="fg-mono" style={{ fontSize: 11, color: '#64748B' }}>
            No External LLM • No PII • Role-Gated
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {[
            'Which wards have highest verified concentration?',
            'Which incidents are awaiting review?',
            'Which data sources are stale?',
            'Which reports may refer to the same event?',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ fontSize: 11, padding: '4px 8px' }}
              onClick={() => {
                setAssistantQuery(preset);
                void askAssistant(preset);
              }}
            >
              {preset}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void askAssistant(assistantQuery);
          }}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
        >
          <input
            type="text"
            className="fg-input"
            style={{ flex: 1, minWidth: 220 }}
            value={assistantQuery}
            onChange={(e) => setAssistantQuery(e.target.value)}
            placeholder="Ask about ward concentration, awaiting review, duplicates, stale feeds, or INC-BLR-... priority..."
          />
          <button type="submit" className="fg-btn fg-btn-primary" disabled={assistantBusy}>
            {assistantBusy ? 'Querying...' : 'Query Records'}
          </button>
        </form>
        {assistantError && (
          <div style={{ marginTop: 8, color: '#B91C1C', fontSize: 12, fontWeight: 600 }}>{assistantError}</div>
        )}
        {assistantReply && (
          <div
            style={{
              marginTop: 10,
              background: '#FFFFFF',
              border: '1px solid #BAE6FD',
              borderRadius: 10,
              padding: 12,
              fontSize: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ color: '#0F172A', lineHeight: 1.5 }}>{assistantReply.answer}</div>
            <div className="fg-mono" style={{ fontSize: 11, color: '#0369A1', fontWeight: 600 }}>
              Intent: {assistantReply.intent} • {assistantReply.data_freshness_note}
            </div>
            {(assistantReply.citations ?? []).length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {assistantReply.citations.slice(0, 6).map((c: any, idx: number) => (
                  <span
                    key={`${c.id}-${idx}`}
                    className="fg-badge"
                    style={{ background: '#E0F2FE', color: '#0369A1', borderColor: '#BAE6FD', fontSize: 10 }}
                  >
                    {c.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 14 }}>
        {store.incidents.map((inc) => (
          <div key={inc.id} className="fg-card fg-card-3d-tilt" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="fg-mono" style={{ fontSize: 11, color: '#0284C7', fontWeight: 700 }}>
                {inc.referenceCode || inc.id}
              </span>
              <span className="fg-badge" style={{ background: '#FFFBEB', color: '#B45309', borderColor: '#FDE68A' }}>
                {Math.round(inc.aiAssessment.confidenceScore * 100)}% CONF
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>{inc.title}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <SeverityBadge severity={inc.severity} />
              <StatusBadge status={inc.status} />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                background: '#F4F8FD',
                border: '1px solid #DCE6F2',
                padding: 10,
                borderRadius: 10,
                fontSize: 12,
              }}
            >
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Water Region (Image)</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#0F172A' }}>
                  ~{inc.aiAssessment.waterCoveragePct}% frame
                </div>
                <div style={{ fontSize: 10, color: '#64748B' }}>
                  {inc.aiAssessment.processingStatus || 'completed'} •{' '}
                  {inc.aiAssessment.inferenceLatencyMs ? `${inc.aiAssessment.inferenceLatencyMs}ms` : 'advisory'}
                </div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>FPI &amp; Exposure Band</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#0F172A' }}>
                  FPI {inc.priorityScore.fpi} • {inc.priorityScore.rankBand}
                </div>
                <div style={{ fontSize: 10, color: '#64748B' }}>
                  {inc.aiAssessment.visionModelVersion}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#0369A1', lineHeight: 1.45 }}>
              {inc.aiAssessment.explanationSummary}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                style={{ flex: 1, fontSize: 12 }}
                onClick={() => onOpenIncidentDetail(inc.id)}
              >
                Review Evidence
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                style={{ fontSize: 12 }}
                onClick={() => void openDecisionSupport(inc.id)}
              >
                Guidance
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                style={{ fontSize: 12 }}
                onClick={() => void openHistory(inc.id)}
              >
                History
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                style={{ fontSize: 12 }}
                onClick={() => {
                  setOverrideTarget(inc.id);
                  setNewSeverity(inc.severity);
                  setReason('');
                }}
              >
                Override
              </button>
            </div>
          </div>
        ))}
      </div>

      {decisionTarget && (
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal" style={{ maxWidth: 680 }}>
            <h3 style={{ marginTop: 0 }}>Operator Decision Support & Temporal Context</h3>
            {decisionError ? (
              <div style={{ color: '#B91C1C', fontSize: 13 }}>{decisionError}</div>
            ) : !decisionData ? (
              <div style={{ color: '#64748B', fontSize: 13 }}>Loading temporal &amp; recommendation signals...</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 11, color: '#B45309', fontWeight: 600 }}>
                  {decisionData.recs?.policy_notice}
                </div>
                <div style={{ fontSize: 12, color: '#334155' }}>
                  Age: {decisionData.temporal?.observed_timeline?.age_minutes ?? 0}m •
                  Trend: {decisionData.temporal?.observed_timeline?.severity_trend} •
                  Conflicts: {decisionData.temporal?.conflicting_evidence?.has_conflicts ? 'YES' : 'None'}
                </div>
                {(decisionData.recs?.recommendations ?? []).map((rec: any, idx: number) => (
                  <div
                    key={idx}
                    style={{
                      background: '#F4F8FD',
                      border: '1px solid #DCE6F2',
                      borderRadius: 10,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <strong style={{ color: '#0284C7' }}>{rec.title}</strong>
                      <span className="fg-mono" style={{ color: '#B45309', fontSize: 11, fontWeight: 700 }}>
                        {rec.priority} • {Math.round((rec.confidence ?? 0) * 100)}% conf
                      </span>
                    </div>
                    <div style={{ color: '#0F172A', marginBottom: 4 }}>{rec.reason}</div>
                    <div style={{ color: '#475569', fontSize: 11 }}>
                      Suggested Human Action: {rec.suggested_human_action}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                onClick={() => setDecisionTarget(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {historyTarget && (
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal" style={{ maxWidth: 660 }}>
            <h3 style={{ marginTop: 0 }}>Versioned AI & Risk Assessment History — {historyTarget}</h3>
            {historyError ? (
              <div style={{ color: '#B91C1C', fontSize: 13 }}>{historyError}</div>
            ) : !historyData ? (
              <div style={{ color: '#64748B', fontSize: 13 }}>Loading assessment versions...</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {(historyData.assessment?.history ?? []).map((ver: any) => (
                  <div
                    key={ver.id}
                    style={{
                      background: '#F4F8FD',
                      border: '1px solid #DCE6F2',
                      borderRadius: 10,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>
                        v{ver.version_number} • {ver.vision_model_version}
                      </span>
                      <span style={{ color: '#64748B' }}>
                        {ver.processing_status} ({ver.inference_latency_ms}ms)
                      </span>
                    </div>
                    <div style={{ color: '#0F172A' }}>{ver.explanation_summary}</div>
                  </div>
                ))}
                {(historyData.priority?.history ?? []).map((r: any) => (
                  <div
                    key={r.id}
                    style={{
                      background: '#F0FDF9',
                      border: '1px solid #A7F3D0',
                      borderRadius: 10,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: '#047857', marginBottom: 4 }}>
                      FPI v{r.version_number}: {r.fpi_score}/100 ({r.rank_band})
                      {r.emergency_override_applied ? ' — EMERGENCY OVERRIDE' : ''}
                    </div>
                    <div style={{ color: '#475569' }}>
                      Components: Safety {r.components.life_safety_severity} | Exposure{' '}
                      {r.components.potential_exposure} | Intensity {r.components.flood_intensity} |
                      Infra {r.components.critical_infra_impact} | Conf{' '}
                      {r.components.evidence_confidence}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                onClick={() => setHistoryTarget(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {overrideTarget && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-override-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOverrideTarget(null);
          }}
        >
          <div className="fg-modal">
            <h3 id="ai-override-modal-title" style={{ marginTop: 0 }}>Human Override — {overrideTarget}</h3>
            <label
              htmlFor="override-severity-select"
              style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}
            >
              Verified Severity Tier
            </label>
            <select
              id="override-severity-select"
              className="fg-select"
              value={newSeverity}
              onChange={(e) => setNewSeverity(e.target.value as SeverityLevel)}
            >
              <option value="critical">CRITICAL</option>
              <option value="high">HIGH</option>
              <option value="medium">MEDIUM</option>
              <option value="low">LOW</option>
            </select>
            <label
              htmlFor="override-rationale-input"
              style={{ display: 'block', fontSize: 12, color: '#94A3B8', margin: '12px 0 6px' }}
            >
              Override Rationale
            </label>
            <textarea
              id="override-rationale-input"
              className="fg-textarea"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why operator severity differs from AI recommendation..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setOverrideTarget(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={async () => {
                  try {
                    await authorityClient.overrideSeverity(
                      overrideTarget,
                      newSeverity,
                      operatorName,
                      reason || 'Operator reassessment'
                    );
                    setOverrideTarget(null);
                    onToast(`Updated severity for ${overrideTarget} to ${newSeverity.toUpperCase()}`);
                  } catch (err: any) {
                    onToast(err?.message || 'Severity override failed', true);
                  }
                }}
              >
                Apply Override
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function DuplicateReviewView({
  store,
  operatorName,
  onOpenIncidentDetail,
  onToast,
}: ViewProps) {
  const activeIncidents = store.incidents.filter(
    (i) => i.status !== 'closed' && i.status !== 'rejected'
  );
  const [backendSuggestions, setBackendSuggestions] = useState<any[]>([]);
  const [loadingDuplicates, setLoadingDuplicates] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (authorityClient.mode !== 'api') return;
    setLoadingDuplicates(true);
    authorityClient
      .getPendingDuplicates()
      .then((res) => {
        if (!active) return;
        const rows = res?.suggestions ?? [];
        const collected: any[] = [];
        for (const s of rows) {
          const src = activeIncidents.find((i) => i.id === s.source_incident_id);
          const cand = activeIncidents.find((i) => i.id === s.candidate_incident_id);
          if (!src || !cand) continue;
          collected.push({
            suggestionId: s.id,
            primary: src.priorityScore.fpi >= cand.priorityScore.fpi ? src : cand,
            candidate: src.priorityScore.fpi >= cand.priorityScore.fpi ? cand : src,
            similarity: Math.round(s.similarity_score * 100),
            classification: s.match_classification,
            distanceMeters: s.distance_meters,
            timeDiffMinutes: s.time_diff_minutes,
            reasons: s.reasons ?? [],
          });
        }
        setBackendSuggestions(collected);
      })
      .catch(() => {
        if (active) setBackendSuggestions([]);
      })
      .finally(() => {
        if (active) setLoadingDuplicates(false);
      });
    return () => {
      active = false;
    };
  }, [store.lastUpdatedAt, activeIncidents.length]);

  const mockClusterPairs: Array<any> = [];
  if (authorityClient.mode === 'mock') {
    for (let i = 0; i < activeIncidents.length; i++) {
      for (let j = i + 1; j < activeIncidents.length; j++) {
        const a = activeIncidents[i];
        const b = activeIncidents[j];
        if (
          a.aiAssessment.duplicateClusterId &&
          a.aiAssessment.duplicateClusterId === b.aiAssessment.duplicateClusterId
        ) {
          mockClusterPairs.push({
            suggestionId: null,
            primary: a.priorityScore.fpi >= b.priorityScore.fpi ? a : b,
            candidate: a.priorityScore.fpi >= b.priorityScore.fpi ? b : a,
            similarity: Math.round((a.aiAssessment.duplicateSimilarityScore ?? 0.8) * 100),
            classification: 'LIKELY_DUPLICATE',
            distanceMeters: Math.round(Math.hypot(a.mapX - b.mapX, a.mapY - b.mapY) * 12),
            timeDiffMinutes: null,
            reasons: ['Shared cluster ID in offline demo dataset'],
          });
        }
      }
    }
  }
  const pairs = authorityClient.mode === 'api' ? backendSuggestions : mockClusterPairs;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <GitMerge size={18} color="#0284C7" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Duplicate Incident Review</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Spatiotemporal clustering identifies nearby citizen reports that likely describe the same
          flood event. Merging preserves all linked citizen reports under one primary incident.
        </p>
      </div>

      {pairs.length === 0 ? (
        <div className="fg-card" style={{ textAlign: 'center', padding: 40, color: '#475569' }}>
          <ShieldCheck size={32} color="#059669" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>
            No Unresolved Duplicate Clusters
          </div>
          <div style={{ fontSize: 13 }}>
            All nearby candidate incidents have been merged or resolved.
          </div>
        </div>
      ) : (
        pairs.map(({ suggestionId, primary, candidate, similarity, classification, distanceMeters, timeDiffMinutes, reasons }) => (
          <div
            key={`${primary.id}-${candidate.id}`}
            className="fg-card"
            style={{ borderColor: '#FDE68A' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <span className="fg-badge" style={{ background: '#FFFBEB', color: '#B45309', borderColor: '#FDE68A' }}>
                {classification} • {similarity}% MATCH • {distanceMeters}m •{' '}
                {timeDiffMinutes !== null && timeDiffMinutes !== undefined
                  ? `${timeDiffMinutes}m Δt`
                  : 'Timestamp Δ N/A'}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                {suggestionId && (
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    onClick={async () => {
                      try {
                        await authorityClient.dismissDuplicateSuggestion(primary.id, suggestionId);
                        onToast('Dismissed duplicate suggestion');
                      } catch (err: any) {
                        onToast(err?.message || 'Dismiss failed', true);
                      }
                    }}
                  >
                    Dismiss Match
                  </button>
                )}
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  onClick={async () => {
                    try {
                      await authorityClient.mergeIncidents(primary.id, candidate.id, operatorName);
                      onToast(`Merged ${candidate.id} into ${primary.id}`);
                    } catch (err: any) {
                      onToast(err?.message || 'Merge failed', true);
                    }
                  }}
                >
                  <GitMerge size={14} /> Merge {candidate.id} into {primary.id}
                </button>
              </div>
            </div>
            {reasons && reasons.length > 0 && (
              <div style={{ fontSize: 12, color: '#0369A1', marginBottom: 10 }}>
                <strong>Match Signals:</strong> {reasons.join(' • ')}
              </div>
            )}

            <div className="fg-grid-2">
              {[
                { label: 'PRIMARY CANDIDATE', inc: primary },
                { label: 'SECONDARY CANDIDATE', inc: candidate },
              ].map(({ label, inc }) => (
                <div
                  key={inc.id}
                  style={{
                    background: '#F4F8FD',
                    border: '1px solid #DCE6F2',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ color: '#0284C7', fontWeight: 700 }}>{label}</span>
                    <span className="fg-mono" style={{ color: '#475569' }}>{inc.id}</span>
                  </div>
                  <div style={{ fontWeight: 700, color: '#0F172A' }}>{inc.title}</div>
                  <div style={{ fontSize: 12, color: '#475569' }}>
                    {inc.addressLabel} • {inc.linkedReportIds.length} report(s)
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                  </div>
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    style={{ alignSelf: 'flex-start', padding: '5px 10px', fontSize: 11 }}
                    onClick={() => onOpenIncidentDetail(inc.id)}
                  >
                    Inspect Details
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export function JurisdictionView({
  store,
  operatorName,
  onOpenIncidentDetail,
  onToast,
}: ViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Building2 size={18} color="#0284C7" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Jurisdiction Recommendation &amp; Agency Routing</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Multi-agency routing across BBMP Stormwater Drains, BBMP Roads, BWSSB, Bengaluru Traffic
          Police, BESCOM, and SDRF. Operators can override any recommendation.
        </p>
      </div>

      <div className="fg-card" style={{ padding: 0 }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Incident</th>
                <th>Ward</th>
                <th>Severity</th>
                <th>AI Rec. Agency</th>
                <th>Confidence</th>
                <th>Override Routing</th>
                <th>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {store.incidents.map((inc) => (
                <tr key={inc.id}>
                  <td>
                    <div className="fg-mono" style={{ fontSize: 11, color: '#0284C7', fontWeight: 700 }}>{inc.id}</div>
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{inc.title}</div>
                  </td>
                  <td>{inc.wardName}</td>
                  <td><SeverityBadge severity={inc.severity} /></td>
                  <td className="fg-mono" style={{ fontWeight: 700, color: '#047857' }}>
                    {inc.recommendedDepartment}
                  </td>
                  <td className="fg-mono">{Math.round(inc.jurisdictionConfidence * 100)}%</td>
                  <td>
                    <select
                      aria-label={`Override jurisdiction for ${inc.id}`}
                      className="fg-select"
                      style={{ width: 175, padding: '6px 8px', fontSize: 12 }}
                      value={inc.recommendedDepartment}
                      onChange={async (e) => {
                        const dept = e.target.value as Department['code'];
                        try {
                          await authorityClient.overrideJurisdiction(inc.id, dept, operatorName);
                          onToast(`Routed ${inc.id} to ${dept}`);
                        } catch (err: any) {
                          onToast(err?.message || 'Jurisdiction update failed', true);
                        }
                      }}
                    >
                      {store.departments.map((d) => (
                        <option key={d.id} value={d.code}>
                          {d.shortName} ({d.slaMinutes}m SLA)
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="fg-btn fg-btn-secondary"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => onOpenIncidentDetail(inc.id)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
