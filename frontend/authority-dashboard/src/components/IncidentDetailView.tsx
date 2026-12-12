import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileText,
  GitMerge,
  GitPullRequest,
  Lock,
  MapPin,
  Maximize2,
  MessageSquarePlus,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Truck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  CATEGORY_META,
  type Department,
  type FloodGuardStoreSnapshot,
} from '@floodguard/shared';
import { authorityClient } from '../services/client';
import type { IncidentStatus } from '@floodguard/design-system';
import { HonestyTag, SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  incidentId: string;
  operatorName: string;
  onBack: () => void;
  onSelectIncident: (id: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type ModalMode =
  | null
  | 'verify'
  | 'reject'
  | 'merge'
  | 'split'
  | 'assign'
  | 'complaint'
  | 'note'
  | 'close_reopen';

const LIFECYCLE_STEPS: Array<{ label: string; statuses: IncidentStatus[] }> = [
  {
    label: 'Reported',
    statuses: ['unverified', 'acknowledged', 'verified', 'assigned', 'in_progress', 'resolved', 'closed'],
  },
  {
    label: 'Verified',
    statuses: ['verified', 'assigned', 'in_progress', 'resolved', 'closed'],
  },
  {
    label: 'Team Assigned',
    statuses: ['assigned', 'in_progress', 'resolved', 'closed'],
  },
  {
    label: 'Resolved',
    statuses: ['resolved', 'closed'],
  },
];

/**
 * Resolves either inline data URLs or authenticated `/api/v1/media/{id}` URLs
 * uploaded from the Citizen App via short-lived HMAC signed links.
 */
function SignedEvidenceImage({
  url,
  alt,
  style,
}: {
  url: string;
  alt: string;
  style?: React.CSSProperties;
}) {
  const [resolvedUrl, setResolvedUrl] = useState<string>(url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    const match = url.match(/\/api\/v1\/media\/([0-9a-fA-F-]+)(?:\?.*)?$/);
    if (match && !url.includes('sig=') && authorityClient.getSignedMediaUrl) {
      void authorityClient
        .getSignedMediaUrl(match[1])
        .then((signed) => {
          if (active && signed) setResolvedUrl(signed);
        })
        .catch(() => {
          if (active) setResolvedUrl(url);
        });
    } else {
      setResolvedUrl(url);
    }
    return () => {
      active = false;
    };
  }, [url]);

  if (failed) {
    return (
      <div
        style={{
          ...style,
          background: '#F1F5F9',
          color: '#64748B',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          padding: 20,
          textAlign: 'center',
          fontSize: 12.5,
        }}
      >
        <Camera size={22} color="#94A3B8" />
        <span>Citizen photo unavailable or authorization expired</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      style={style}
      onError={() => setFailed(true)}
    />
  );
}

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
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [selectedEvidenceIdx, setSelectedEvidenceIdx] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; caption: string } | null>(null);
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
  const [intelData, setIntelData] = useState<{
    assessment: any;
    duplicates: any;
    exposure: any;
    priority: any;
  } | null>(null);
  const [sprintIntel, setSprintIntel] = useState<any>(null);
  const [reviewingReportId, setReviewingReportId] = useState<string | null>(null);
  const [runningAi, setRunningAi] = useState(false);

  const reloadSprintIntel = async (id: string) => {
    if (!authorityClient.getIncidentEvidenceIntelligence) return;
    try {
      const res = await authorityClient.getIncidentEvidenceIntelligence(id);
      setSprintIntel(res);
    } catch {
      setSprintIntel(null);
    }
  };

  useEffect(() => {
    let active = true;
    if (!incident) return;
    setSelectedEvidenceIdx(0);
    setIntelData(null);
    setSprintIntel(null);
    setSelectedTeamId(store.teams.find((t) => t.status === 'available')?.id ?? store.teams[0]?.id ?? '');
    setComplaintDept(incident.recommendedDepartment);
    void authorityClient
      .getIncidentIntelligence(incident.id)
      .then((res) => {
        if (active) setIntelData(res);
      })
      .catch(() => {
        if (active) setIntelData(null);
      });
    if (authorityClient.getIncidentEvidenceIntelligence) {
      void authorityClient
        .getIncidentEvidenceIntelligence(incident.id)
        .then((res) => {
          if (active) setSprintIntel(res);
        })
        .catch(() => {
          if (active) setSprintIntel(null);
        });
    }
    return () => {
      active = false;
    };
  }, [incident?.id, incident?.updatedAt]);

  useEffect(() => {
    if (!modal && !lightboxUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModal(null);
        setLightboxUrl(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal, lightboxUrl]);

  if (!incident) {
    return (
      <div className="fg-card">
        <p style={{ color: '#172B4D' }}>Incident not found.</p>
        <button type="button" className="fg-btn fg-btn-secondary" onClick={onBack}>
          Back to Incidents
        </button>
      </div>
    );
  }

  const linkedReports = store.reports.filter((r) => incident.linkedReportIds.includes(r.id));
  const incidentEvents = store.events.filter((e) => e.incidentId === incident.id);
  const assignedTeams = store.teams.filter((t) => incident.assignedTeamIds.includes(t.id));
  const wardInfo = store.wards.find((w) => w.id === incident.wardId);
  const nearbyIncidents = store.incidents.filter(
    (i) => i.id !== incident.id && i.wardId === incident.wardId
  );
  const mergeCandidates = store.incidents.filter(
    (i) => i.id !== incident.id && i.status !== 'closed' && i.status !== 'rejected'
  );
  const incidentComplaints = store.complaints.filter((c) => c.incidentId === incident.id);

  const primaryReporter = linkedReports[0];
  const publicEvents = incidentEvents.filter((e) => e.isPublicToCitizen);
  const latestPublicUpdate = publicEvents[0] ?? null;
  const connStatus = authorityClient.getConnectionStatus?.();
  const activeEvidence = incident.evidence[selectedEvidenceIdx] ?? incident.evidence[0];

  const openModal = (m: ModalMode, presetNotePublic = true) => {
    setShowMoreActions(false);
    setFormError('');
    setReasonInput('');
    setNoteInput('');
    setNotePublic(presetNotePublic);
    if (m === 'merge') {
      setMergeTargetId(mergeCandidates[0]?.id ?? '');
    }
    if (m === 'split') {
      setSplitReportId(linkedReports[1]?.id ?? linkedReports[0]?.id ?? '');
    }
    if (m === 'complaint') {
      setComplaintDept(incident.recommendedDepartment);
      setComplaintTitle(`Flood Response Order — ${incident.wardName} (${incident.referenceCode || incident.id})`);
      setComplaintSummary(
        `${incident.summary} | Priority Index: ${incident.priorityScore.fpi}/100. Field drainage assessment requested.`
      );
    }
    setModal(m);
  };

  const handleStatusChange = async (next: IncidentStatus) => {
    try {
      await authorityClient.updateIncidentStatus(incident.id, next, operatorName);
      onToast(`Status updated & synced to Citizen App (${next.replace('_', ' ').toUpperCase()})`);
    } catch (err: any) {
      onToast(err?.message || 'Status update failed', true);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Incident Review Hero Card with 4-Stage Progress & Officer Actions */}
      <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '22px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                style={{ padding: '5px 11px', fontSize: 12.5 }}
                onClick={onBack}
              >
                <ArrowLeft size={14} /> Incidents
              </button>
              <span className="fg-mono" style={{ fontSize: 12, fontWeight: 700, color: '#2563EB', background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: '4px 10px' }}>
                {incident.referenceCode || incident.id}
              </span>
              <span className="fg-badge" style={{ background: '#F0FDFA', color: '#0D9488', borderColor: '#99F6E4' }}>
                <Smartphone size={12} /> Synced with Citizen App
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <SeverityBadge severity={incident.severity} />
              <StatusBadge status={incident.status} />
              <span className="fg-badge fg-mono" style={{ background: '#F8FAFC', color: '#172B4D', borderColor: '#E2E8F0' }}>
                FPI {incident.priorityScore.fpi}/100 ({incident.priorityScore.rankBand})
              </span>
            </div>

            <h1 style={{ margin: '0 0 6px', fontSize: 24, fontWeight: 800, color: '#172B4D' }}>
              {incident.title}
            </h1>
            <div style={{ fontSize: 13.5, color: '#64748B', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <MapPin size={14} color="#2563EB" />
              <span>{incident.addressLabel}</span>
              <span>•</span>
              <strong style={{ color: '#172B4D' }}>{incident.wardName.split('/')[0].trim()}</strong>
              <span>({incident.zone} Zone)</span>
              <span>•</span>
              <span>Reported {formatRelativeTime(incident.createdAt)}</span>
            </div>
          </div>

          {/* Primary Officer Decision Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8, position: 'relative' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="fg-btn fg-btn-success"
                disabled={incident.status === 'verified' || incident.status === 'closed'}
                onClick={() => openModal('verify')}
              >
                <CheckCircle2 size={15} /> Verify Incident
              </button>

              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={() => openModal('assign')}
              >
                <Truck size={15} /> Assign Team
              </button>

              <button
                type="button"
                className="fg-btn fg-btn-teal"
                onClick={() => openModal('note', true)}
              >
                <MessageSquarePlus size={15} /> Message Citizen
              </button>

              <button
                type="button"
                className="fg-btn fg-btn-danger"
                disabled={incident.status === 'rejected'}
                onClick={() => openModal('reject')}
              >
                <XCircle size={15} /> Reject
              </button>

              <select
                aria-label="Update incident status"
                className="fg-select"
                style={{ width: 'auto', padding: '8px 11px', fontSize: 13 }}
                value={incident.status}
                onChange={(e) => handleStatusChange(e.target.value as IncidentStatus)}
              >
                <option value="unverified">Status: Reported</option>
                <option value="acknowledged">Status: Under Review</option>
                <option value="verified">Status: Verified</option>
                <option value="assigned">Status: Team Assigned</option>
                <option value="in_progress">Status: In Progress</option>
                <option value="resolved">Status: Resolved</option>
                <option value="closed">Status: Closed</option>
                <option value="rejected">Status: Rejected</option>
              </select>

              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                onClick={() => setShowMoreActions((v) => !v)}
              >
                More {showMoreActions ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            </div>

            {showMoreActions && (
              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: 12,
                  padding: 8,
                  boxShadow: '0 14px 32px -8px rgba(23, 43, 77, 0.16)',
                  display: 'flex',
                  gap: 6,
                  flexWrap: 'wrap',
                  zIndex: 15,
                }}
              >
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12.5 }}
                  disabled={mergeCandidates.length === 0}
                  onClick={() => openModal('merge')}
                >
                  <GitMerge size={14} /> Merge Duplicate
                </button>
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12.5 }}
                  disabled={linkedReports.length < 2}
                  onClick={() => openModal('split')}
                >
                  <GitPullRequest size={14} /> Split ({linkedReports.length})
                </button>
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12.5 }}
                  onClick={() => openModal('complaint')}
                >
                  <FileText size={14} /> Prepare Complaint
                </button>
                <button
                  type="button"
                  className="fg-btn fg-btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12.5 }}
                  onClick={() => openModal('close_reopen')}
                >
                  {incident.status === 'closed' || incident.status === 'rejected' ? (
                    <><RotateCcw size={14} /> Reopen</>
                  ) : (
                    <><Lock size={14} /> Close</>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 4-Stage Visual Lifecycle Stepper (Mirrors Citizen App Tracker) */}
        <div
          style={{
            background: '#F8FAFC',
            border: '1px solid #E2E8F0',
            borderRadius: 12,
            padding: '14px 18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#172B4D' }}>
              Response Progress (Mirrored to Citizen App Status Tracker)
            </span>
            {incident.status === 'rejected' && (
              <span style={{ fontSize: 12, fontWeight: 700, color: '#DC2626' }}>
                Rejected: {incident.rejectionReason || 'Marked invalid'}
              </span>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
            {LIFECYCLE_STEPS.map((step, idx) => {
              const done = step.statuses.includes(incident.status);
              const isResolvedStep = idx === 3 && done;
              const barColor = isResolvedStep ? '#16A34A' : done ? '#2563EB' : '#E2E8F0';
              const textColor = isResolvedStep ? '#16A34A' : done ? '#172B4D' : '#64748B';
              return (
                <div key={step.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 999,
                        background: barColor,
                        color: done ? '#FFFFFF' : '#64748B',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 11,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {done ? <Check size={12} /> : idx + 1}
                    </span>
                    <div
                      style={{
                        flex: 1,
                        height: 4,
                        borderRadius: 99,
                        background: barColor,
                      }}
                    />
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: done ? 700 : 600, color: textColor }}>
                    {step.label}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main 2-Column Editorial Workspace */}
      <div className="fg-grid-overview">
        {/* LEFT COLUMN: Evidence Gallery, Citizen Reports, AI Recommendation */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Citizen Photo Evidence Showcase */}
          <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#172B4D' }}>
                  Citizen Evidence &amp; Field Description
                </h2>
                <div style={{ fontSize: 12.5, color: '#64748B' }}>
                  Review visual flood evidence and corroborating citizen submissions
                </div>
              </div>
              <span className="fg-badge" style={{ background: '#EFF6FF', color: '#2563EB', borderColor: '#BFDBFE' }}>
                <Users size={12} /> {linkedReports.length} Linked Report(s)
              </span>
            </div>

            {activeEvidence ? (
              <div
                style={{
                  border: '1px solid #E2E8F0',
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: '#F8FAFC',
                }}
              >
                {activeEvidence.url ? (
                  <div style={{ position: 'relative' }}>
                    <SignedEvidenceImage
                      url={activeEvidence.url}
                      alt={activeEvidence.caption}
                      style={{ width: '100%', height: 290, objectFit: 'cover', display: 'block', background: '#E2E8F0' }}
                    />
                    <button
                      type="button"
                      aria-label="Zoom citizen evidence photo"
                      onClick={() => setLightboxUrl({ url: activeEvidence.url!, caption: activeEvidence.caption })}
                      style={{
                        position: 'absolute',
                        right: 12,
                        bottom: 12,
                        background: 'rgba(255, 255, 255, 0.94)',
                        border: '1px solid #E2E8F0',
                        borderRadius: 8,
                        padding: '6px 10px',
                        fontSize: 12,
                        fontWeight: 600,
                        color: '#172B4D',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        cursor: 'pointer',
                        boxShadow: '0 4px 12px rgba(23, 43, 77, 0.12)',
                      }}
                    >
                      <Maximize2 size={13} color="#2563EB" /> Inspect Full Size
                    </button>
                    <span
                      className="fg-badge"
                      style={{
                        position: 'absolute',
                        left: 12,
                        top: 12,
                        background: activeEvidence.isSimulatedAsset ? '#FFFBEB' : '#F0FDF4',
                        color: activeEvidence.isSimulatedAsset ? '#D97706' : '#16A34A',
                        borderColor: activeEvidence.isSimulatedAsset ? '#FDE68A' : '#BBF7D0',
                      }}
                    >
                      {activeEvidence.isSimulatedAsset ? 'Demo Sample Asset' : 'Live Citizen Upload'}
                    </span>
                  </div>
                ) : (
                  <div style={{ padding: 28, textAlign: 'center', color: '#64748B', fontSize: 13 }}>
                    Text &amp; GPS submission — no image frame attached
                  </div>
                )}

                <div style={{ padding: '12px 14px', borderTop: '1px solid #E2E8F0', background: '#FFFFFF' }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: '#172B4D' }}>{activeEvidence.caption}</div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                    Captured {new Date(activeEvidence.capturedAt).toLocaleString('en-IN')} ({formatRelativeTime(activeEvidence.capturedAt)})
                  </div>
                </div>

                {incident.evidence.length > 1 && (
                  <div style={{ display: 'flex', gap: 8, padding: '10px 14px', borderTop: '1px solid #E2E8F0', overflowX: 'auto' }}>
                    {incident.evidence.map((ev, idx) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvidenceIdx(idx)}
                        style={{
                          padding: 2,
                          borderRadius: 8,
                          border: idx === selectedEvidenceIdx ? '2px solid #2563EB' : '1px solid #CBD5E1',
                          background: '#FFFFFF',
                          cursor: 'pointer',
                          width: 68,
                          height: 48,
                          overflow: 'hidden',
                          flexShrink: 0,
                        }}
                      >
                        {ev.url ? (
                          <SignedEvidenceImage
                            url={ev.url}
                            alt={ev.caption}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', borderRadius: 5 }}
                          />
                        ) : (
                          <span style={{ fontSize: 10, color: '#64748B' }}>Note</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="fg-well" style={{ textAlign: 'center', padding: 26, color: '#64748B' }}>
                <Camera size={22} color="#94A3B8" style={{ marginBottom: 6 }} />
                <div style={{ fontWeight: 600, color: '#172B4D', fontSize: 13.5 }}>
                  No photo submitted by citizen
                </div>
                <div style={{ fontSize: 12.5, marginTop: 2 }}>
                  Citizen life-safety reports remain reviewable via GPS location and text description.
                </div>
              </div>
            )}

            {/* Citizen Narrative */}
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 12, padding: 14 }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B', marginBottom: 4 }}>
                INCIDENT SUMMARY
              </div>
              <p style={{ margin: 0, fontSize: 14, color: '#172B4D', lineHeight: 1.55 }}>
                {incident.summary}
              </p>
            </div>

            {/* Linked Corroborating Reports */}
            {linkedReports.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B', letterSpacing: '0.03em' }}>
                  CITIZEN SUBMISSIONS ({linkedReports.length})
                </div>
                {linkedReports.map((rep) => (
                  <div
                    key={rep.id}
                    style={{
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: 12,
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 999,
                            background: '#EFF6FF',
                            color: '#2563EB',
                            fontSize: 11,
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {rep.citizenName.slice(0, 2).toUpperCase()}
                        </span>
                        <strong style={{ fontSize: 13.5, color: '#172B4D' }}>{rep.citizenName}</strong>
                        <span className="fg-mono" style={{ fontSize: 11, color: '#64748B' }}>
                          {rep.id}
                        </span>
                      </div>
                      <span style={{ fontSize: 12, color: '#64748B' }}>
                        {formatRelativeTime(rep.submittedAt)}
                      </span>
                    </div>
                    <div style={{ fontSize: 13.5, color: '#172B4D', paddingLeft: 34 }}>{rep.description}</div>
                    {rep.voiceTranscript && (
                      <div
                        style={{
                          marginLeft: 34,
                          marginTop: 4,
                          padding: '6px 10px',
                          background: '#F0FDFA',
                          borderLeft: '3px solid #0D9488',
                          borderRadius: '0 8px 8px 0',
                          fontSize: 12.5,
                          color: '#0D9488',
                          fontStyle: 'italic',
                        }}
                      >
                        Voice transcript: “{rep.voiceTranscript}”
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* AI Assessment & Priority Factors */}
          <div className="fg-card" style={{ borderTop: '3px solid #0D9488', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={17} color="#0D9488" />
                <div>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#172B4D' }}>
                    AI Assessment &amp; Priority Analysis
                  </h2>
                  <div style={{ fontSize: 12, color: '#64748B' }}>
                    Model {incident.aiAssessment.visionModelVersion} • Advisory decision support only
                  </div>
                </div>
              </div>
              <HonestyTag type="UNVERIFIED_REPORT" label="Human Verification Required" />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <div className="fg-well">
                <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>Evidence Confidence</div>
                <div className="fg-mono" style={{ fontSize: 20, fontWeight: 800, color: '#2563EB', marginTop: 2 }}>
                  {Math.round(incident.aiAssessment.confidenceScore * 100)}%
                </div>
              </div>
              <div className="fg-well">
                <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>Surface Water Cues</div>
                <div className="fg-mono" style={{ fontSize: 20, fontWeight: 800, color: '#0D9488', marginTop: 2 }}>
                  ~{incident.aiAssessment.waterCoveragePct}%
                </div>
              </div>
              <div className="fg-well">
                <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>Exposure Band</div>
                <div className="fg-mono" style={{ fontSize: 15, fontWeight: 800, color: '#172B4D', marginTop: 5 }}>
                  {intelData?.exposure?.exposure_band_label
                    ? `${intelData.exposure.exposure_range_min}–${intelData.exposure.exposure_range_max}`
                    : `${incident.aiAssessment.exposureEstimateResidents.toLocaleString()} ± ${incident.aiAssessment.exposureUncertainty}`}
                </div>
              </div>
              <div className="fg-well" style={{ background: '#FFFBEB', borderColor: '#FDE68A' }}>
                <div style={{ fontSize: 11.5, color: '#D97706', fontWeight: 700 }}>Depth Measurement</div>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#172B4D', marginTop: 4 }}>
                  {incident.aiAssessment.detectedDepthCmEstimate != null
                    ? `~${incident.aiAssessment.detectedDepthCmEstimate} ± ${incident.aiAssessment.depthUncertaintyCm ?? 0} cm`
                    : 'Not measurable from 2D photo'}
                </div>
              </div>
            </div>

            <div style={{ fontSize: 13.5, color: '#172B4D', lineHeight: 1.55 }}>
              {incident.aiAssessment.explanationSummary}
            </div>

            {incident.aiAssessment.criticalAssetsNearby.length > 0 && (
              <div style={{ fontSize: 12.5, color: '#64748B' }}>
                <strong style={{ color: '#172B4D' }}>Nearby Critical Assets:</strong>{' '}
                {incident.aiAssessment.criticalAssetsNearby.join(' • ')}
              </div>
            )}

            {/* FPI Breakdown Bars */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700, color: '#172B4D' }}>
                <span>Flood Priority Index (FPI) Breakdown</span>
                <span className="fg-mono" style={{ color: '#2563EB' }}>{incident.priorityScore.fpi} / 100</span>
              </div>
              {incident.priorityScore.factors.map((f) => (
                <div key={f.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: '#172B4D', fontWeight: 600 }}>
                      {f.label} <span style={{ color: '#64748B', fontWeight: 500 }}>({Math.round(f.weight * 100)}%)</span>
                    </span>
                    <span className="fg-mono" style={{ color: '#2563EB', fontWeight: 700 }}>{f.score}/100</span>
                  </div>
                  <div style={{ height: 6, background: '#E2E8F0', borderRadius: 99, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${f.score}%`,
                        height: '100%',
                        background: f.score >= 80 ? '#DC2626' : f.score >= 60 ? '#2563EB' : '#0D9488',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
              <button
                type="button"
                className="fg-btn fg-btn-secondary"
                style={{ padding: '6px 11px', fontSize: 12.5 }}
                onClick={() => setShowTechDetails((v) => !v)}
              >
                {showTechDetails ? 'Hide Authenticity & Duplicates' : 'Authenticity & Duplicate Checks'}{' '}
                {showTechDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>

              {linkedReports[0] && (
                <button
                  type="button"
                  disabled={runningAi}
                  className="fg-btn fg-btn-teal"
                  style={{ padding: '6px 12px', fontSize: 12.5 }}
                  onClick={async () => {
                    setRunningAi(true);
                    try {
                      await authorityClient.analyzeReport(linkedReports[0].id);
                      const fresh = await authorityClient.getIncidentIntelligence(incident.id);
                      setIntelData(fresh);
                      await reloadSprintIntel(incident.id);
                      onToast('Re-evaluated AI assessment pipeline');
                    } catch (err: any) {
                      onToast(err?.message || 'AI check failed', true);
                    } finally {
                      setRunningAi(false);
                    }
                  }}
                >
                  {runningAi ? 'Analyzing...' : 'Re-Run AI Check'}
                </button>
              )}
            </div>

            {showTechDetails && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #E2E8F0' }}>
                {intelData && (intelData.duplicates?.suggestions?.length ?? 0) > 0 && (
                  <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', padding: 10, borderRadius: 10, fontSize: 12.5, color: '#D97706' }}>
                    <strong>Duplicate Candidates:</strong>{' '}
                    {intelData.duplicates.suggestions
                      .slice(0, 3)
                      .map((s: any) => `${s.candidate_reference_code} (${Math.round(s.similarity_score * 100)}%, ${s.distance_meters}m)`)
                      .join(' • ')}
                  </div>
                )}

                {sprintIntel?.reports?.length > 0 ? (
                  sprintIntel.reports.map((repEv: any) => (
                    <div key={repEv.report_id} className="fg-well" style={{ fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                        <strong className="fg-mono" style={{ color: '#2563EB' }}>{repEv.reference_code}</strong>
                        <span className="fg-badge" style={{ background: '#FFFFFF', color: '#172B4D', borderColor: '#CBD5E1' }}>
                          {repEv.authenticity?.status ?? 'REVIEW_REQUIRED'}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#64748B', marginBottom: 8 }}>
                        Capture: {repEv.authenticity?.capture_source ?? 'unknown'} • Road: {repEv.snapped_road_name ?? 'Raw GPS retained'} •{' '}
                        {repEv.is_delayed_offline_submission ? 'Delayed offline upload' : 'Real-time submission'}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {(
                          [
                            ['accepted', 'Accept Evidence', 'fg-btn-success'],
                            ['more_evidence_requested', 'Request More Info', 'fg-btn-secondary'],
                            ['marked_suspicious', 'Mark Suspicious', 'fg-btn-danger'],
                          ] as const
                        ).map(([decision, label, cls]) => (
                          <button
                            key={decision}
                            type="button"
                            disabled={reviewingReportId === repEv.report_id}
                            className={`fg-btn ${cls}`}
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={async () => {
                              if (!authorityClient.reviewReportEvidence) return;
                              setReviewingReportId(repEv.report_id);
                              try {
                                await authorityClient.reviewReportEvidence(repEv.report_id, decision, label);
                                await reloadSprintIntel(incident.id);
                                onToast(`${repEv.reference_code}: ${label}`);
                              } catch (err: any) {
                                onToast(err?.message || 'Update failed', true);
                              } finally {
                                setReviewingReportId(null);
                              }
                            }}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: 12.5, color: '#64748B' }}>
                    Advisory authenticity checks ready when linked citizen media metadata is ingested.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Citizen App Sync Preview, Location & Jurisdiction, History */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Direct Citizen App Live Link Card */}
          <div
            className="fg-card"
            style={{
              borderTop: '3px solid #0D9488',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    background: '#F0FDFA',
                    color: '#0D9488',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Smartphone size={16} />
                </span>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#172B4D' }}>
                    Citizen App Sync View
                  </h2>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    Live status &amp; updates shown in Citizen My Reports
                  </div>
                </div>
              </div>
              <span
                className="fg-badge fg-mono"
                style={{
                  background: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#F0FDF4' : '#FFFBEB',
                  color: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#16A34A' : '#D97706',
                  borderColor: authorityClient.mode === 'api' && connStatus?.wsConnected ? '#BBF7D0' : '#FDE68A',
                  fontSize: 10.5,
                }}
              >
                {authorityClient.mode === 'mock' ? 'LOCAL DEMO' : connStatus?.wsConnected ? 'WS + DB LIVE' : 'REST SYNC'}
              </span>
            </div>

            {/* Mobile Card Mockup Showing Exact State Synced to Citizen Phone */}
            <div
              style={{
                background: '#F5F8FC',
                border: '1px solid #E2E8F0',
                borderRadius: 14,
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: '#172B4D' }}>
                  Reporter: {primaryReporter?.citizenName ?? 'Bengaluru Citizen'}
                </span>
                <StatusBadge status={incident.status} />
              </div>

              <div style={{ fontSize: 12.5, color: '#64748B' }}>
                {assignedTeams.length > 0
                  ? `Assigned Response Team: ${assignedTeams.map((t) => t.name).join(', ')}`
                  : 'No response team assigned to citizen view yet.'}
              </div>

              <div
                style={{
                  background: '#FFFFFF',
                  border: '1px solid #E2E8F0',
                  borderRadius: 10,
                  padding: '10px 12px',
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#0D9488', marginBottom: 3 }}>
                  LATEST CITIZEN-VISIBLE MESSAGE
                </div>
                {latestPublicUpdate ? (
                  <>
                    <div style={{ fontWeight: 600, color: '#172B4D' }}>{latestPublicUpdate.description}</div>
                    <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>
                      Sent by {latestPublicUpdate.actorName} • {formatRelativeTime(latestPublicUpdate.timestamp)}
                    </div>
                  </>
                ) : (
                  <div style={{ color: '#64748B' }}>
                    Citizen sees standard report receipt confirmation. Send a public note below to update them directly.
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              className="fg-btn fg-btn-teal"
              style={{ width: '100%' }}
              onClick={() => openModal('note', true)}
            >
              <MessageSquarePlus size={15} /> Send Update or Request Info in Citizen App
            </button>
          </div>

          {/* Location & Jurisdiction */}
          <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700, color: '#172B4D' }}>
              Location &amp; Jurisdiction Routing
            </h2>

            <div style={{ border: '1px solid #E2E8F0', borderRadius: 12, overflow: 'hidden', background: '#F5F8FC' }}>
              <svg
                width="100%"
                height="155"
                viewBox={`${Math.max(0, incident.mapX - 180)} ${Math.max(0, incident.mapY - 120)} 360 240`}
                aria-label="Corridor location preview"
              >
                <rect x="0" y="0" width="1000" height="860" fill="#F5F8FC" />
                <line x1={incident.mapX - 200} y1={incident.mapY} x2={incident.mapX + 200} y2={incident.mapY} stroke="#E2E8F0" strokeWidth="6" />
                <line x1={incident.mapX} y1={incident.mapY - 160} x2={incident.mapX} y2={incident.mapY + 160} stroke="#E2E8F0" strokeWidth="6" />
                <circle cx={incident.mapX} cy={incident.mapY} r="42" fill="rgba(37, 99, 235, 0.1)" stroke="rgba(37, 99, 235, 0.25)" strokeWidth="1.5" />
                {nearbyIncidents.map((ni) => (
                  <circle key={ni.id} cx={ni.mapX} cy={ni.mapY} r="7" fill="#D97706" stroke="#FFFFFF" strokeWidth="2" />
                ))}
                <circle cx={incident.mapX} cy={incident.mapY} r="12" fill="#DC2626" stroke="#FFFFFF" strokeWidth="3" />
              </svg>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 12.5 }}>
              <div className="fg-well" style={{ padding: '9px 11px' }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Coordinates</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#172B4D', marginTop: 2 }}>
                  {incident.lat.toFixed(4)}, {incident.lng.toFixed(4)}
                </div>
              </div>
              <div className="fg-well" style={{ padding: '9px 11px' }}>
                <div style={{ color: '#64748B', fontSize: 11 }}>Ward Elev / Vuln</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#172B4D', marginTop: 2 }}>
                  {wardInfo?.elevationMeters ?? incident.elevationMeters}m • {wardInfo?.vulnerabilityIndex ?? '—'}/100
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 11.5, color: '#64748B' }}>Recommended Agency</div>
                <div style={{ fontWeight: 700, color: '#0D9488', fontSize: 13.5 }}>
                  {incident.recommendedDepartment} ({Math.round(incident.jurisdictionConfidence * 100)}% match)
                </div>
              </div>
              <select
                aria-label="Override jurisdiction department"
                className="fg-select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: 12.5 }}
                value={incident.recommendedDepartment}
                onChange={async (e) => {
                  try {
                    await authorityClient.overrideJurisdiction(
                      incident.id,
                      e.target.value as Department['code'],
                      operatorName
                    );
                    onToast(`Jurisdiction updated to ${e.target.value}`);
                  } catch (err: any) {
                    onToast(err?.message || 'Jurisdiction update failed', true);
                  }
                }}
              >
                {store.departments.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.shortName} ({d.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Prepared Civic Complaints */}
          {incidentComplaints.length > 0 && (
            <div className="fg-card">
              <h2 style={{ margin: '0 0 10px', fontSize: 15.5, color: '#172B4D' }}>
                Prepared Civic Complaints ({incidentComplaints.length})
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {incidentComplaints.map((c) => (
                  <div key={c.id} className="fg-well" style={{ padding: 10, fontSize: 12.5 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                      <strong className="fg-mono" style={{ color: '#2563EB' }}>{c.referenceCode}</strong>
                      <span style={{ color: '#16A34A', fontWeight: 700 }}>{c.status}</span>
                    </div>
                    <div style={{ fontWeight: 600, color: '#172B4D' }}>{c.title}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Response History & Audit Timeline */}
          <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldCheck size={17} color="#2563EB" />
                <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 700, color: '#172B4D' }}>
                  Response &amp; Audit History
                </h2>
              </div>
              <span className="fg-mono" style={{ fontSize: 11.5, color: '#64748B' }}>
                {incidentEvents.length} event(s)
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {incidentEvents.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    borderLeft: `2px solid ${ev.isPublicToCitizen ? '#0D9488' : '#CBD5E1'}`,
                    paddingLeft: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong style={{ fontSize: 13, color: '#172B4D' }}>{ev.title}</strong>
                    <span style={{ fontSize: 11.5, color: '#64748B', whiteSpace: 'nowrap' }}>
                      {formatRelativeTime(ev.timestamp)}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: '#172B4D' }}>{ev.description}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: '#64748B' }}>
                    <span>{ev.actorName} ({ev.actorRole})</span>
                    <span
                      style={{
                        color: ev.isPublicToCitizen ? '#0D9488' : '#64748B',
                        fontWeight: 700,
                      }}
                    >
                      {ev.isPublicToCitizen ? '• Visible in Citizen App' : '• Internal Only'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox Image Modal */}
      {lightboxUrl && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect full size citizen photo"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="fg-modal"
            style={{ maxWidth: 860, padding: 14 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ color: '#172B4D', fontSize: 14 }}>{lightboxUrl.caption}</strong>
              <button
                type="button"
                aria-label="Close photo preview"
                className="fg-btn fg-btn-secondary"
                style={{ padding: 6 }}
                onClick={() => setLightboxUrl(null)}
              >
                <X size={16} />
              </button>
            </div>
            <SignedEvidenceImage
              url={lightboxUrl.url}
              alt={lightboxUrl.caption}
              style={{ width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 10, background: '#F8FAFC' }}
            />
          </div>
        </div>
      )}

      {/* Action Modals */}
      {modal && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Incident action dialog"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div className="fg-modal">
            {modal === 'verify' && (
              <>
                <h3 style={{ marginTop: 0 }}>Confirm Incident Verification</h3>
                <p style={{ fontSize: 13.5, color: '#64748B', lineHeight: 1.5 }}>
                  Verifying <strong>{incident.referenceCode || incident.id}</strong> confirms active flooding at{' '}
                  <strong>{incident.wardName.split('/')[0].trim()}</strong> and updates the Citizen App tracker to{' '}
                  <strong style={{ color: '#2563EB' }}>Verified</strong>.
                </p>
                <label htmlFor="inc-verify-note" style={{ display: 'block', fontSize: 12.5, color: '#172B4D', fontWeight: 600, marginBottom: 6 }}>
                  Verification Note (Shown in Audit &amp; Citizen Timeline)
                </label>
                <textarea
                  id="inc-verify-note"
                  className="fg-textarea"
                  rows={2}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Verified from citizen evidence and ward telemetry..."
                />
                {formError && <div style={{ color: '#DC2626', fontSize: 12, marginTop: 8 }}>{formError}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-success"
                    onClick={async () => {
                      try {
                        await authorityClient.verifyIncident(
                          incident.id,
                          operatorName,
                          noteInput.trim() || 'Verified during incident evidence review.'
                        );
                        setModal(null);
                        onToast('Incident verified & synced to Citizen App');
                      } catch (err: any) {
                        setFormError(err?.message || 'Verification failed');
                      }
                    }}
                  >
                    Confirm Verification
                  </button>
                </div>
              </>
            )}

            {modal === 'reject' && (
              <>
                <h3 style={{ marginTop: 0 }}>Reject Incident</h3>
                <label htmlFor="inc-reject-reason" style={{ display: 'block', fontSize: 13, color: '#64748B', marginBottom: 8 }}>
                  Provide a clear reason (recorded in audit log and shown to the citizen):
                </label>
                <textarea
                  id="inc-reject-reason"
                  className="fg-textarea"
                  rows={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="e.g. Photo depicts normal street cleaning / non-flooding puddle..."
                />
                {formError && (
                  <div style={{ color: '#DC2626', fontSize: 12, marginTop: 8 }}>
                    <AlertCircle size={13} /> {formError}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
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
                        onToast('Incident rejected & citizen notified');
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
                <label htmlFor="inc-assign-team-select" style={{ display: 'block', fontSize: 12.5, color: '#172B4D', fontWeight: 600, marginBottom: 6 }}>
                  Select Available Crew
                </label>
                <select
                  id="inc-assign-team-select"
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
                <label htmlFor="inc-assign-notes" style={{ display: 'block', fontSize: 12.5, color: '#172B4D', fontWeight: 600, margin: '12px 0 6px' }}>
                  Dispatch Instructions (Optional)
                </label>
                <textarea
                  id="inc-assign-notes"
                  className="fg-textarea"
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Deploy portable sump pump and barricade left lane..."
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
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
                        onToast('Team assigned & Citizen App updated to Team Assigned');
                      } catch (err: any) {
                        onToast(err?.message || 'Team assignment failed', true);
                      }
                    }}
                  >
                    Confirm Assignment
                  </button>
                </div>
              </>
            )}

            {modal === 'note' && (
              <>
                <h3 style={{ marginTop: 0 }}>Send Update or Response Note</h3>
                <label htmlFor="inc-note-textarea" style={{ display: 'block', fontSize: 12.5, color: '#64748B', marginBottom: 8 }}>
                  Publish an officer update, road caution, or request clearer photos from the reporting citizen.
                </label>
                <textarea
                  id="inc-note-textarea"
                  className="fg-textarea"
                  rows={4}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. Ward drain crew en route. Please share street-corner landmark photo if safe..."
                />
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13, color: '#172B4D', fontWeight: 600 }}>
                  <input type="checkbox" checked={notePublic} onChange={(e) => setNotePublic(e.target.checked)} />
                  <span>Show live in Citizen App (My Reports &amp; Notifications)</span>
                </label>
                {formError && <div style={{ color: '#DC2626', fontSize: 12, marginTop: 8 }}>{formError}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      if (!noteInput.trim()) {
                        setFormError('Message cannot be empty.');
                        return;
                      }
                      try {
                        await authorityClient.addResponseNote(incident.id, operatorName, noteInput, notePublic);
                        setModal(null);
                        onToast(notePublic ? 'Update sent to Citizen App' : 'Internal note saved');
                      } catch (err: any) {
                        setFormError(err?.message || 'Failed to save note.');
                      }
                    }}
                  >
                    {notePublic ? 'Send to Citizen App' : 'Save Internal Note'}
                  </button>
                </div>
              </>
            )}

            {modal === 'merge' && (
              <>
                <h3 style={{ marginTop: 0 }}>Merge Duplicate Incident</h3>
                <p style={{ fontSize: 13, color: '#64748B' }}>
                  Linked citizen reports from the selected duplicate will be combined into {incident.referenceCode || incident.id}.
                </p>
                <select
                  id="inc-merge-select"
                  className="fg-select"
                  value={mergeTargetId}
                  onChange={(e) => setMergeTargetId(e.target.value)}
                >
                  {mergeCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.referenceCode || c.id} — {c.wardName}: {c.title}
                    </option>
                  ))}
                </select>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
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
                          onToast(`Merged ${mergeTargetId} into primary incident`);
                        } catch (err: any) {
                          onToast(err?.message || 'Merge failed', true);
                        }
                      }
                    }}
                  >
                    Confirm Merge
                  </button>
                </div>
              </>
            )}

            {modal === 'split' && (
              <>
                <h3 style={{ marginTop: 0 }}>Split Citizen Report</h3>
                <select
                  id="inc-split-select"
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
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
                  <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setModal(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="fg-btn fg-btn-primary"
                    onClick={async () => {
                      try {
                        const createdId = await authorityClient.splitIncident(incident.id, splitReportId, operatorName);
                        setModal(null);
                        if (createdId) {
                          onToast(`Created separate incident ${createdId}`);
                          onSelectIncident(createdId);
                        }
                      } catch (err: any) {
                        onToast(err?.message || 'Split failed', true);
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
                <h3 style={{ marginTop: 0 }}>Prepare Municipal Complaint Packet (Demo)</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <select
                    aria-label="Target department"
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
                    aria-label="Packet title"
                    className="fg-input"
                    value={complaintTitle}
                    onChange={(e) => setComplaintTitle(e.target.value)}
                  />
                  <textarea
                    aria-label="Summary"
                    className="fg-textarea"
                    rows={3}
                    value={complaintSummary}
                    onChange={(e) => setComplaintSummary(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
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
                        onToast('Demo complaint packet prepared (external API NOT_CONNECTED)');
                      } catch (err: any) {
                        onToast(err?.message || 'Failed', true);
                      }
                    }}
                  >
                    Save Demo Packet
                  </button>
                </div>
              </>
            )}

            {modal === 'close_reopen' && (
              <>
                <h3 style={{ marginTop: 0 }}>
                  {incident.status === 'closed' || incident.status === 'rejected'
                    ? 'Reopen Incident'
                    : 'Close Incident'}
                </h3>
                <textarea
                  id="inc-close-reopen-reason"
                  className="fg-textarea"
                  rows={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Enter mandatory closure or reopening reason..."
                />
                {formError && <div style={{ color: '#DC2626', fontSize: 12, marginTop: 8 }}>{formError}</div>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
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
                        await authorityClient.closeOrReopenIncident(incident.id, action, operatorName, reasonInput);
                        setModal(null);
                        onToast(action === 'close' ? 'Incident closed' : 'Incident reopened');
                      } catch (err: any) {
                        setFormError(err?.message || 'Update failed.');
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
