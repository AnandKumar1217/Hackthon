import React, { useState } from 'react';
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
  onToast: (msg: string) => void;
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ borderColor: 'rgba(6,182,212,0.35)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Cpu size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            AI Intelligence Assessment (Decision Support Only)
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          All computer-vision depth estimates, exposure counts, and priority bands are{' '}
          <strong style={{ color: '#FCD34D' }}>advisory recommendations</strong> generated in the
          demonstration environment. Operators retain final authority to override severity.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 14 }}>
        {store.incidents.map((inc) => (
          <div key={inc.id} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700 }}>
                {inc.id}
              </span>
              <span className="fg-badge" style={{ background: 'rgba(245,158,11,0.16)', color: '#FCD34D' }}>
                {Math.round(inc.aiAssessment.confidenceScore * 100)}% CONF
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{inc.title}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <SeverityBadge severity={inc.severity} />
              <StatusBadge status={inc.status} />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                background: '#081224',
                padding: 10,
                borderRadius: 8,
                fontSize: 12,
              }}
            >
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Depth Est. (Advisory)</div>
                <div className="fg-mono" style={{ fontWeight: 700 }}>
                  ~{inc.aiAssessment.detectedDepthCmEstimate} ± {inc.aiAssessment.depthUncertaintyCm} cm
                </div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Exposure ± Unc.</div>
                <div className="fg-mono" style={{ fontWeight: 700 }}>
                  {inc.aiAssessment.exposureEstimateResidents.toLocaleString()} ±{' '}
                  {inc.aiAssessment.exposureUncertainty}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 12, color: '#BAE6FD', lineHeight: 1.45 }}>
              {inc.aiAssessment.explanationSummary}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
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
                onClick={() => {
                  setOverrideTarget(inc.id);
                  setNewSeverity(inc.severity);
                  setReason('');
                }}
              >
                Override Severity
              </button>
            </div>
          </div>
        ))}
      </div>

      {overrideTarget && (
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal">
            <h3 style={{ marginTop: 0 }}>Human Override — {overrideTarget}</h3>
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>
              Verified Severity Tier
            </label>
            <select
              className="fg-select"
              value={newSeverity}
              onChange={(e) => setNewSeverity(e.target.value as SeverityLevel)}
            >
              <option value="critical">CRITICAL</option>
              <option value="high">HIGH</option>
              <option value="medium">MEDIUM</option>
              <option value="low">LOW</option>
            </select>
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', margin: '12px 0 6px' }}>
              Override Rationale
            </label>
            <textarea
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
                    onToast(err?.message || 'Severity override failed');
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

  // Build spatial/AI candidate duplicate pairs
  const pairs: Array<{ primary: (typeof activeIncidents)[0]; candidate: (typeof activeIncidents)[0]; similarity: number }> = [];
  for (let i = 0; i < activeIncidents.length; i++) {
    for (let j = i + 1; j < activeIncidents.length; j++) {
      const a = activeIncidents[i];
      const b = activeIncidents[j];
      const dist = Math.hypot(a.mapX - b.mapX, a.mapY - b.mapY);
      const sameCluster =
        a.aiAssessment.duplicateClusterId &&
        a.aiAssessment.duplicateClusterId === b.aiAssessment.duplicateClusterId;
      if (sameCluster || dist < 48) {
        pairs.push({
          primary: a.priorityScore.fpi >= b.priorityScore.fpi ? a : b,
          candidate: a.priorityScore.fpi >= b.priorityScore.fpi ? b : a,
          similarity: Math.round((a.aiAssessment.duplicateSimilarityScore ?? 0.82) * 100),
        });
      }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <GitMerge size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Duplicate Incident Review</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Spatiotemporal clustering identifies nearby citizen reports that likely describe the same
          flood event. Merging preserves all linked citizen reports under one primary incident.
        </p>
      </div>

      {pairs.length === 0 ? (
        <div className="fg-card" style={{ textAlign: 'center', padding: 40, color: '#94A3B8' }}>
          <ShieldCheck size={32} color="#10B981" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, color: '#F1F5F9', marginBottom: 4 }}>
            No Unresolved Duplicate Clusters
          </div>
          <div style={{ fontSize: 13 }}>
            All nearby candidate incidents have been merged or resolved.
          </div>
        </div>
      ) : (
        pairs.map(({ primary, candidate, similarity }) => (
          <div
            key={`${primary.id}-${candidate.id}`}
            className="fg-card"
            style={{ borderColor: 'rgba(245,158,11,0.4)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <span className="fg-badge" style={{ background: 'rgba(245,158,11,0.16)', color: '#FCD34D' }}>
                {similarity}% SPATIAL & VISUAL OVERLAP (AI ADVISORY)
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  onClick={async () => {
                    try {
                      await authorityClient.mergeIncidents(primary.id, candidate.id, operatorName);
                      onToast(`Merged ${candidate.id} into ${primary.id}`);
                    } catch (err: any) {
                      onToast(err?.message || 'Merge failed');
                    }
                  }}
                >
                  <GitMerge size={14} /> Merge {candidate.id} into {primary.id}
                </button>
              </div>
            </div>

            <div className="fg-grid-2">
              {[
                { label: 'PRIMARY CANDIDATE', inc: primary },
                { label: 'SECONDARY CANDIDATE', inc: candidate },
              ].map(({ label, inc }) => (
                <div
                  key={inc.id}
                  style={{
                    background: '#081224',
                    border: '1px solid #1B2E4B',
                    borderRadius: 10,
                    padding: 14,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ color: '#22D3EE', fontWeight: 700 }}>{label}</span>
                    <span className="fg-mono">{inc.id}</span>
                  </div>
                  <div style={{ fontWeight: 700 }}>{inc.title}</div>
                  <div style={{ fontSize: 12, color: '#94A3B8' }}>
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
          <Building2 size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Jurisdiction Recommendation & Agency Routing</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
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
                    <div className="fg-mono" style={{ fontSize: 11, color: '#22D3EE' }}>{inc.id}</div>
                    <div style={{ fontWeight: 600 }}>{inc.title}</div>
                  </td>
                  <td>{inc.wardName}</td>
                  <td><SeverityBadge severity={inc.severity} /></td>
                  <td className="fg-mono" style={{ fontWeight: 700, color: '#6EE7B7' }}>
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
                          onToast(err?.message || 'Jurisdiction update failed');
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
