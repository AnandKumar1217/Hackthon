import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  FileText,
  GitMerge,
  GitPullRequest,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  CATEGORY_META,
  type Department,
  type FloodGuardStoreSnapshot,
} from '@floodguard/shared';
import { authorityClient } from '../services/client';
import type { IncidentStatus } from '@floodguard/design-system';
import { SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  incidentId: string;
  operatorName: string;
  onBack: () => void;
  onSelectIncident: (id: string) => void;
  onToast: (msg: string) => void;
}

type ModalMode =
  | null
  | 'reject'
  | 'merge'
  | 'split'
  | 'assign'
  | 'complaint'
  | 'note'
  | 'close_reopen';

export function IncidentDetailView({
  store,
  incidentId,
  operatorName,
  onBack,
  onSelectIncident,
  onToast,
}: Props) {
  const incident = store.incidents.find((i) => i.id === incidentId) ?? store.incidents[0];
  const [modal, setModal] = useState<ModalMode>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [notePublic, setNotePublic] = useState(true);
  const [selectedTeamId, setSelectedTeamId] = useState(
    store.teams.find((t) => t.status === 'available')?.id ?? store.teams[0]?.id ?? ''
  );
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [splitReportId, setSplitReportId] = useState('');
  const [complaintDept, setComplaintDept] = useState<Department['code']>(
    incident?.recommendedDepartment ?? 'BBMP_SWD'
  );
  const [complaintTitle, setComplaintTitle] = useState('');
  const [complaintSummary, setComplaintSummary] = useState('');
  const [formError, setFormError] = useState('');

  if (!incident) {
    return (
      <div className="fg-card">
        <p>Incident not found.</p>
        <button type="button" className="fg-btn fg-btn-secondary" onClick={onBack}>
          Back to Queue
        </button>
      </div>
    );
  }

  const linkedReports = store.reports.filter((r) => incident.linkedReportIds.includes(r.id));
  const incidentEvents = store.events.filter((e) => e.incidentId === incident.id);
  const assignedTeams = store.teams.filter((t) => incident.assignedTeamIds.includes(t.id));
  const mergeCandidates = store.incidents.filter(
    (i) => i.id !== incident.id && i.status !== 'closed' && i.status !== 'rejected'
  );
  const incidentComplaints = store.complaints.filter((c) => c.incidentId === incident.id);

  const openModal = (m: ModalMode) => {
    setFormError('');
    setReasonInput('');
    setNoteInput('');
    if (m === 'merge') {
      setMergeTargetId(mergeCandidates[0]?.id ?? '');
    }
    if (m === 'split') {
      setSplitReportId(linkedReports[1]?.id ?? linkedReports[0]?.id ?? '');
    }
    if (m === 'complaint') {
      setComplaintDept(incident.recommendedDepartment);
      setComplaintTitle(`Flood Response Work Order — ${incident.wardName} (${incident.id})`);
      setComplaintSummary(
        `${incident.summary} | AI Depth Est: ~${incident.aiAssessment.detectedDepthCmEstimate}cm | FPI: ${incident.priorityScore.fpi}/100.`
      );
    }
    setModal(m);
  };

  const handleStatusChange = async (next: IncidentStatus) => {
    try {
      await authorityClient.updateIncidentStatus(incident.id, next, operatorName);
      onToast(`Status updated to ${next.replace('_', ' ').toUpperCase()}`);
    } catch (err: any) {
      onToast(err?.message || 'Status update failed');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Action Header */}
      <div
        className="fg-card"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            style={{ padding: '5px 10px', fontSize: 12, marginBottom: 10 }}
            onClick={onBack}
          >
            <ArrowLeft size={14} /> Back to Queue
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="fg-mono" style={{ color: '#22D3EE', fontWeight: 700, fontSize: 13 }}>
              {incident.id}
            </span>
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <span className="fg-badge" style={{ background: '#0F223D', color: '#38BDF8' }}>
              FPI {incident.priorityScore.fpi}/100 ({incident.priorityScore.rankBand})
            </span>
          </div>
          <h2 style={{ margin: '8px 0 4px', fontSize: 21 }}>{incident.title}</h2>
          <div style={{ fontSize: 13, color: '#94A3B8' }}>
            {incident.addressLabel} • {incident.wardName} ({incident.zone} Zone) • Reported{' '}
            {new Date(incident.createdAt).toLocaleString('en-IN')}
          </div>
        </div>

        {/* All 9 Operational Actions */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxWidth: 620, justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="fg-btn fg-btn-success"
            disabled={incident.status === 'verified' || incident.status === 'closed'}
            onClick={async () => {
              try {
                await authorityClient.verifyIncident(
                  incident.id,
                  operatorName,
                  'Verified during incident evidence review.'
                );
                onToast(`Incident ${incident.id} verified`);
              } catch (err: any) {
                onToast(err?.message || 'Verification failed');
              }
            }}
          >
            <CheckCircle2 size={14} /> Verify
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-danger"
            disabled={incident.status === 'rejected'}
            onClick={() => openModal('reject')}
          >
            <XCircle size={14} /> Reject
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-primary"
            onClick={() => openModal('assign')}
          >
            <Truck size={14} /> Assign Team
          </button>

          <select
            aria-label="Change incident response status"
            className="fg-select"
            style={{ width: 'auto', padding: '7px 10px', fontSize: 12 }}
            value={incident.status}
            onChange={(e) => handleStatusChange(e.target.value as IncidentStatus)}
          >
            <option value="unverified">Status: Unverified</option>
            <option value="verified">Status: Verified</option>
            <option value="acknowledged">Status: Acknowledged</option>
            <option value="assigned">Status: Team Assigned</option>
            <option value="in_progress">Status: In Progress</option>
            <option value="resolved">Status: Resolved</option>
          </select>

          <button
            type="button"
            className="fg-btn fg-btn-cyan"
            onClick={() => openModal('note')}
          >
            <MessageSquarePlus size={14} /> Add Note
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            disabled={mergeCandidates.length === 0}
            onClick={() => openModal('merge')}
          >
            <GitMerge size={14} /> Merge Duplicate
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            disabled={linkedReports.length < 2}
            onClick={() => openModal('split')}
          >
            <GitPullRequest size={14} /> Split ({linkedReports.length})
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            onClick={() => openModal('complaint')}
          >
            <FileText size={14} /> Prepare Complaint
          </button>

          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            onClick={() => openModal('close_reopen')}
          >
            {incident.status === 'closed' || incident.status === 'rejected' ? (
              <>
                <RotateCcw size={14} /> Reopen
              </>
            ) : (
              <>
                <Lock size={14} /> Close
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main 2-Column Detail Body */}
      <div className="fg-grid-overview">
        {/* Left Column: Evidence, Summary, Priority Breakdown, Linked Reports */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="fg-card">
            <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>
              Incident Summary & Metadata
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: 13.5, color: '#CBD5E1', lineHeight: 1.55 }}>
              {incident.summary}
            </p>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 12,
                background: '#081224',
                padding: 12,
                borderRadius: 10,
                border: '1px solid #1B2E4B',
                fontSize: 12,
              }}
            >
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Category</div>
                <div style={{ fontWeight: 600 }}>{CATEGORY_META[incident.category].label}</div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Coordinates (Demo)</div>
                <div className="fg-mono">
                  {incident.lat.toFixed(4)}, {incident.lng.toFixed(4)}
                </div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Linked Reports</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#22D3EE' }}>
                  {incident.linkedReportIds.length} report(s)
                </div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Assigned Teams</div>
                <div style={{ fontWeight: 600 }}>
                  {assignedTeams.length > 0
                    ? assignedTeams.map((t) => t.name).join(', ')
                    : 'None dispatched yet'}
                </div>
              </div>
            </div>
            {incident.rejectionReason && (
              <div
                style={{
                  marginTop: 12,
                  padding: 10,
                  borderRadius: 8,
                  background: 'rgba(239,68,68,0.12)',
                  border: '1px solid rgba(239,68,68,0.35)',
                  fontSize: 12,
                  color: '#FCA5A5',
                }}
              >
                <strong>Rejection Reason:</strong> {incident.rejectionReason}
              </div>
            )}
            {incident.closeReason && (
              <div
                style={{
                  marginTop: 12,
                  padding: 10,
                  borderRadius: 8,
                  background: 'rgba(100,116,139,0.18)',
                  border: '1px solid #334155',
                  fontSize: 12,
                  color: '#CBD5E1',
                }}
              >
                <strong>Closure Reason:</strong> {incident.closeReason}
              </div>
            )}
          </div>

          {/* Citizen Evidence Gallery */}
          <div className="fg-card">
            <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>
              Citizen Submitted Evidence ({incident.evidence.length})
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              {incident.evidence.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    background: '#081224',
                    border: '1px solid #1B2E4B',
                    borderRadius: 10,
                    overflow: 'hidden',
                  }}
                >
                  {ev.url && (
                    <img
                      src={ev.url}
                      alt={ev.caption}
                      style={{ width: '100%', height: 155, objectFit: 'cover', display: 'block' }}
                    />
                  )}
                  <div style={{ padding: 10, fontSize: 12 }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>{ev.caption}</div>
                    <div style={{ fontSize: 11, color: '#64748B' }}>
                      {formatRelativeTime(ev.capturedAt)} •{' '}
                      {ev.isSimulatedAsset ? 'Simulated Demo Asset' : 'User Upload'}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Linked Citizen Reports & Voice Transcripts */}
            <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: '#94A3B8' }}>
                LINKED CITIZEN REPORTS
              </div>
              {linkedReports.map((rep) => (
                <div
                  key={rep.id}
                  style={{
                    background: '#081224',
                    border: '1px solid #1B2E4B',
                    borderRadius: 8,
                    padding: '10px 12px',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="fg-mono" style={{ color: '#22D3EE', fontWeight: 600 }}>
                      {rep.id}
                    </span>
                    <span style={{ color: '#94A3B8' }}>
                      By {rep.citizenName} • {formatRelativeTime(rep.submittedAt)}
                    </span>
                  </div>
                  <div style={{ color: '#E2E8F0' }}>{rep.description}</div>
                  {rep.voiceTranscript && (
                    <div style={{ marginTop: 6, color: '#7DD3FC', fontStyle: 'italic' }}>
                      Voice note transcript: “{rep.voiceTranscript}”
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Priority Score Explanation */}
          <div className="fg-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>
                Flood Priority Index (FPI) Explanation
              </h3>
              <span className="fg-mono" style={{ fontSize: 18, fontWeight: 800, color: '#22D3EE' }}>
                {incident.priorityScore.fpi} / 100
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {incident.priorityScore.factors.map((f) => (
                <div key={f.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ fontWeight: 600 }}>
                      {f.label} <span style={{ color: '#64748B' }}>({Math.round(f.weight * 100)}% wt)</span>
                    </span>
                    <span className="fg-mono" style={{ color: '#38BDF8' }}>{f.score}/100</span>
                  </div>
                  <div
                    style={{
                      height: 6,
                      background: '#081224',
                      borderRadius: 99,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${f.score}%`,
                        height: '100%',
                        background: f.score > 80 ? '#EF4444' : f.score > 60 ? '#06B6D4' : '#10B981',
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: '#94A3B8' }}>{f.rationale}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: AI Advisory, Jurisdiction, Complaints & Event History */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            className="fg-card"
            style={{ borderColor: 'rgba(6, 182, 212, 0.38)', background: '#0A192F' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={16} color="#22D3EE" />
                <h3 style={{ margin: 0, fontSize: 15 }}>AI Intelligence Assessment</h3>
              </div>
              <span className="fg-badge" style={{ background: 'rgba(245,158,11,0.16)', color: '#FCD34D' }}>
                ADVISORY ONLY
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 10,
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <div style={{ background: '#071122', padding: 10, borderRadius: 8 }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Est. Water Depth</div>
                <div className="fg-mono" style={{ fontSize: 15, fontWeight: 700 }}>
                  ~{incident.aiAssessment.detectedDepthCmEstimate} ±{' '}
                  {incident.aiAssessment.depthUncertaintyCm} cm
                </div>
              </div>
              <div style={{ background: '#071122', padding: 10, borderRadius: 8 }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Model Confidence</div>
                <div className="fg-mono" style={{ fontSize: 15, fontWeight: 700, color: '#22D3EE' }}>
                  {Math.round(incident.aiAssessment.confidenceScore * 100)}%
                </div>
              </div>
              <div style={{ background: '#071122', padding: 10, borderRadius: 8 }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Exposure ± Uncertainty</div>
                <div className="fg-mono" style={{ fontSize: 13, fontWeight: 700 }}>
                  {incident.aiAssessment.exposureEstimateResidents.toLocaleString()} ±{' '}
                  {incident.aiAssessment.exposureUncertainty}
                </div>
              </div>
              <div style={{ background: '#071122', padding: 10, borderRadius: 8 }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Recommended Jurisdiction</div>
                <div className="fg-mono" style={{ fontSize: 13, fontWeight: 700, color: '#6EE7B7' }}>
                  {incident.recommendedDepartment} ({Math.round(incident.jurisdictionConfidence * 100)}%)
                </div>
              </div>
            </div>

            <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#BAE6FD', lineHeight: 1.5 }}>
              {incident.aiAssessment.explanationSummary}
            </p>
            <div style={{ fontSize: 11, color: '#94A3B8' }}>
              Nearby assets: {incident.aiAssessment.criticalAssetsNearby.join(' • ')}
            </div>
          </div>

          {/* Prepared Complaints */}
          {incidentComplaints.length > 0 && (
            <div className="fg-card">
              <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>
                Prepared Civic Complaints ({incidentComplaints.length})
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {incidentComplaints.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      background: '#081224',
                      border: '1px solid #1B2E4B',
                      borderRadius: 8,
                      padding: 10,
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span className="fg-mono" style={{ color: '#22D3EE', fontWeight: 700 }}>
                        {c.referenceCode}
                      </span>
                      <span style={{ color: '#6EE7B7', fontWeight: 600 }}>{c.status}</span>
                    </div>
                    <div style={{ fontWeight: 600 }}>{c.title}</div>
                    <div style={{ color: '#94A3B8', fontSize: 11, marginTop: 3 }}>
                      {c.gatewayName} • {c.departmentCode}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Event History / Response Timeline */}
          <div className="fg-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <ShieldCheck size={16} color="#22D3EE" />
              <h3 style={{ margin: 0, fontSize: 15 }}>
                Incident Event History ({incidentEvents.length})
              </h3>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {incidentEvents.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    borderLeft: '2px solid #0EA5E9',
                    paddingLeft: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span style={{ fontWeight: 700, color: '#E2E8F0' }}>{ev.title}</span>
                    <span style={{ color: '#64748B' }}>{formatRelativeTime(ev.timestamp)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#CBD5E1' }}>{ev.description}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>
                    {ev.actorName} ({ev.actorRole}) •{' '}
                    {ev.isPublicToCitizen ? 'Visible to Citizen' : 'Internal Only'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Action Modals */}
      {modal && (
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal">
            {modal === 'reject' && (
              <>
                <h3 style={{ marginTop: 0 }}>Reject Incident {incident.id}</h3>
                <p style={{ fontSize: 13, color: '#94A3B8' }}>
                  Provide an operational reason (required for audit log & citizen transparency).
                </p>
                <textarea
                  className="fg-textarea"
                  rows={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="e.g. Photo depicts normal street cleaning / non-flooding puddle..."
                />
                {formError && (
                  <div style={{ color: '#FCA5A5', fontSize: 12, marginTop: 8 }}>
                    <AlertCircle size={13} /> {formError}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-danger"
                    onClick={async () => {
                      if (!reasonInput.trim()) {
                        setFormError('Rejection reason is required.');
                        return;
                      }
                      try {
                        await authorityClient.rejectIncident(incident.id, operatorName, reasonInput);
                        setModal(null);
                        onToast(`Rejected ${incident.id}`);
                      } catch (err: any) {
                        setFormError(err?.message || 'Rejection failed.');
                      }
                    }}
                  >
                    Confirm Rejection
                  </button>
                </div>
              </>
            )}

            {modal === 'assign' && (
              <>
                <h3 style={{ marginTop: 0 }}>Assign Response Team</h3>
                <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>
                  Select Bengaluru Field Unit
                </label>
                <select
                  className="fg-select"
                  value={selectedTeamId}
                  onChange={(e) => setSelectedTeamId(e.target.value)}
                >
                  {store.teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.departmentCode}) — {t.status.toUpperCase()}
                    </option>
                  ))}
                </select>
                <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', margin: '12px 0 6px' }}>
                  Dispatch Instructions (Optional)
                </label>
                <textarea
                  className="fg-textarea"
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Deploy portable pump & cordon off left turn..."
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      try {
                        await authorityClient.assignTeam(incident.id, selectedTeamId, operatorName, noteInput);
                        setModal(null);
                        onToast(`Dispatched team to ${incident.id}`);
                      } catch (err: any) {
                        onToast(err?.message || 'Team dispatch failed');
                      }
                    }}
                  >
                    Dispatch Unit
                  </button>
                </div>
              </>
            )}

            {modal === 'note' && (
              <>
                <h3 style={{ marginTop: 0 }}>Add Response Note</h3>
                <textarea
                  className="fg-textarea"
                  rows={4}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Enter field update, pump deployment progress, or traffic diversion details..."
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={notePublic}
                    onChange={(e) => setNotePublic(e.target.checked)}
                  />
                  <span>Publish note to Citizen Report Timeline</span>
                </label>
                {formError && <div style={{ color: '#FCA5A5', fontSize: 12, marginTop: 8 }}>{formError}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      if (!noteInput.trim()) {
                        setFormError('Response note cannot be empty.');
                        return;
                      }
                      try {
                        await authorityClient.addResponseNote(incident.id, operatorName, noteInput, notePublic);
                        setModal(null);
                        onToast(`Added response note to ${incident.id}`);
                      } catch (err: any) {
                        setFormError(err?.message || 'Failed to save response note.');
                      }
                    }}
                  >
                    Save Note
                  </button>
                </div>
              </>
            )}

            {modal === 'merge' && (
              <>
                <h3 style={{ marginTop: 0 }}>Merge Duplicate Incident into {incident.id}</h3>
                <p style={{ fontSize: 13, color: '#94A3B8' }}>
                  Linked reports and evidence from the selected duplicate will be combined here, and
                  the duplicate record will be closed.
                </p>
                <select
                  className="fg-select"
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                >
                  {mergeCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id} — {c.wardName}: {c.title}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      if (mergeTargetId) {
                        try {
                          await authorityClient.mergeIncidents(incident.id, mergeTargetId, operatorName);
                          setModal(null);
                          onToast(`Merged ${mergeTargetId} into ${incident.id}`);
                        } catch (err: any) {
                          onToast(err?.message || 'Merge failed');
                        }
                      }
                    }}
                  >
                    Merge Into Primary
                  </button>
                </div>
              </>
            )}

            {modal === 'split' && (
              <>
                <h3 style={{ marginTop: 0 }}>Split Linked Report from {incident.id}</h3>
                <p style={{ fontSize: 13, color: '#94A3B8' }}>
                  Select a citizen report to separate into an independent incident for distinct triage.
                </p>
                <select
                  className="fg-select"
                  value={splitReportId}
                  onChange={(e) => setSplitReportId(e.target.value)}
                >
                  {linkedReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} — {r.title}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      try {
                        const createdId = await authorityClient.splitIncident(
                          incident.id,
                          splitReportId,
                          operatorName
                        );
                        setModal(null);
                        if (createdId) {
                          onToast(`Split into new incident ${createdId}`);
                          onSelectIncident(createdId);
                        }
                      } catch (err: any) {
                        onToast(err?.message || 'Split failed');
                      }
                    }}
                  >
                    Confirm Split
                  </button>
                </div>
              </>
            )}

            {modal === 'complaint' && (
              <>
                <h3 style={{ marginTop: 0 }}>Prepare Civic Complaint Packet (Demo)</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <select
                    className="fg-select"
                    value={complaintDept}
                    onChange={(e) => setComplaintDept(e.target.value as Department['code'])}
                  >
                    {store.departments.map((d) => (
                      <option key={d.id} value={d.code}>
                        {d.name} ({d.code})
                      </option>
                    ))}
                  </select>
                  <input
                    className="fg-input"
                    value={complaintTitle}
                    onChange={(e) => setComplaintTitle(e.target.value)}
                    placeholder="Complaint packet title"
                  />
                  <textarea
                    className="fg-textarea"
                    rows={3}
                    value={complaintSummary}
                    onChange={(e) => setComplaintSummary(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      try {
                        await authorityClient.prepareComplaint({
                          incidentId: incident.id,
                          departmentCode: complaintDept,
                          gatewayName: 'BBMP Sahaya 2.0 (Demo)',
                          title: complaintTitle,
                          summary: complaintSummary,
                          actorName: operatorName,
                        });
                        setModal(null);
                        onToast('Prepared complaint package (BBMP gateway NOT CONNECTED)');
                      } catch (err: any) {
                        onToast(err?.message || 'Complaint preparation failed');
                      }
                    }}
                  >
                    Generate Demo Packet
                  </button>
                </div>
              </>
            )}

            {modal === 'close_reopen' && (
              <>
                <h3 style={{ marginTop: 0 }}>
                  {incident.status === 'closed' || incident.status === 'rejected'
                    ? `Reopen Incident ${incident.id}`
                    : `Close Incident ${incident.id}`}
                </h3>
                <textarea
                  className="fg-textarea"
                  rows={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Enter mandatory closure or reopening justification..."
                />
                {formError && <div style={{ color: '#FCA5A5', fontSize: 12, marginTop: 8 }}>{formError}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      if (!reasonInput.trim()) {
                        setFormError('Reason is required.');
                        return;
                      }
                      const action =
                        incident.status === 'closed' || incident.status === 'rejected'
                          ? 'reopen'
                          : 'close';
                      try {
                        await authorityClient.closeOrReopenIncident(
                          incident.id,
                          action,
                          operatorName,
                          reasonInput
                        );
                        setModal(null);
                        onToast(
                          action === 'close'
                            ? `Closed ${incident.id}`
                            : `Reopened ${incident.id}`
                        );
                      } catch (err: any) {
                        setFormError(err?.message || 'Transition failed.');
                      }
                    }}
                  >
                    Confirm
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
