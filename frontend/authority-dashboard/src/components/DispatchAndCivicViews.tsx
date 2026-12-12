import React, { useEffect, useState } from 'react';
import { Clock, FileText, PlusCircle, Truck } from 'lucide-react';
import type {
  Department,
  FloodGuardStoreSnapshot,
} from '@floodguard/shared';
import { authorityClient } from '../services/client';
import { formatRelativeTime } from './Badges';

interface ViewProps {
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export function TeamAssignmentView({ store, operatorName, onOpenIncidentDetail, onToast }: ViewProps) {
  const [selectedTeamId, setSelectedTeamId] = useState<string>(store.teams[0]?.id ?? '');
  const [dispatchTeamId, setDispatchTeamId] = useState<string | null>(null);
  const [targetIncidentId, setTargetIncidentId] = useState<string>(
    store.incidents.find((i) => i.status === 'verified' || i.status === 'unverified')?.id ??
      store.incidents[0]?.id ??
      ''
  );
  const [notes, setNotes] = useState('');
  const [searchTeam, setSearchTeam] = useState('');

  useEffect(() => {
    if (!dispatchTeamId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDispatchTeamId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatchTeamId]);

  const activeIncidents = store.incidents.filter(
    (i) => i.status !== 'closed' && i.status !== 'rejected' && i.status !== 'resolved'
  );

  const totalTeams = store.teams.length;
  const availableTeams = store.teams.filter((t) => t.status === 'available').length;
  const assignedTeams = store.teams.filter((t) => Boolean(t.activeIncidentId) || t.status === 'dispatched' || t.status === 'on_site').length;
  const activeResponsesCount = store.incidents.filter((i) => i.status === 'assigned' || i.status === 'in_progress').length;

  const filteredTeams = store.teams.filter((t) => {
    const q = searchTeam.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.vehicleId.toLowerCase().includes(q) ||
      t.departmentCode.toLowerCase().includes(q)
    );
  });

  const inspectedTeam = store.teams.find((t) => t.id === selectedTeamId) ?? store.teams[0];
  const inspectedIncident = inspectedTeam?.activeIncidentId
    ? store.incidents.find((i) => i.id === inspectedTeam.activeIncidentId)
    : undefined;
  const inspectedHistory = store.assignments.filter((a) => a.teamId === inspectedTeam?.id);
  const inspectedTimeline = inspectedIncident
    ? store.events.filter((e) => e.incidentId === inspectedIncident.id)
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Screen 05 Header */}
      <div className="fg-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Truck size={22} color="#0066E8" />
          <div>
            <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#0F172A' }}>Send a Field Team</h2>
            <div style={{ fontSize: 13.5, color: '#64748B', marginTop: 2 }}>
              Pick a ready crew and assign them to an active flood location
            </div>
          </div>
        </div>
        <button
          type="button"
          className="fg-btn fg-btn-primary"
          onClick={() => {
            const firstAvail = store.teams.find((t) => t.status === 'available') ?? store.teams[0];
            if (firstAvail) {
              setDispatchTeamId(firstAvail.id);
              setTargetIncidentId(activeIncidents[0]?.id ?? store.incidents[0]?.id ?? '');
              setNotes('');
            }
          }}
        >
          Send Team to Flood Site
        </button>
      </div>

      {/* 3 Big Clear Numbers */}
      <div className="fg-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 0 }}>
        <div className="fg-kpi-card" style={{ padding: '16px 20px' }}>
          <span className="fg-kpi-label">Crews Ready</span>
          <span className="fg-kpi-value" style={{ fontSize: 32, color: '#059669' }}>{availableTeams}</span>
          <span style={{ fontSize: 12.5, color: '#64748B' }}>Available of {totalTeams} teams</span>
        </div>
        <div className="fg-kpi-card" style={{ padding: '16px 20px' }}>
          <span className="fg-kpi-label">Teams Assigned</span>
          <span className="fg-kpi-value" style={{ fontSize: 32, color: '#0066E8' }}>{assignedTeams}</span>
          <span style={{ fontSize: 12.5, color: '#64748B' }}>Assigned to flood locations</span>
        </div>
        <div className="fg-kpi-card" style={{ padding: '16px 20px' }}>
          <span className="fg-kpi-label">Active Jobs</span>
          <span className="fg-kpi-value" style={{ fontSize: 32, color: '#D97706' }}>{activeResponsesCount}</span>
          <span style={{ fontSize: 12.5, color: '#64748B' }}>Ongoing field operations</span>
        </div>
      </div>

      {/* Team Roster Table + Right Team Detail Panel */}
      <div className="fg-grid-overview">
        <div className="fg-card" style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15.5, color: '#0F172A' }}>Field Teams Roster ({filteredTeams.length})</strong>
            <input
              aria-label="Filter response teams"
              className="fg-input"
              style={{ width: 230, padding: '8px 12px', fontSize: 13 }}
              value={searchTeam}
              onChange={(e) => setSearchTeam(e.target.value)}
              placeholder="Search team, vehicle ID, dept..."
            />
          </div>
          <div className="fg-table-wrap" style={{ border: 'none' }}>
            <table className="fg-table">
              <thead>
                <tr>
                  <th>Team Name / ID</th>
                  <th>Department</th>
                  <th>Service Ward</th>
                  <th>Availability</th>
                  <th>Assigned Incident</th>
                  <th>Status &amp; Telemetry</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredTeams.map((team) => {
                  const baseWard = store.wards.find((w) => w.id === team.baseWardId);
                  const activeInc = store.incidents.find((i) => i.id === team.activeIncidentId);
                  const isSelected = inspectedTeam?.id === team.id;
                  return (
                    <tr
                      key={team.id}
                      style={{ cursor: 'pointer', background: isSelected ? '#EBF4FF' : undefined }}
                      onClick={() => setSelectedTeamId(team.id)}
                    >
                      <td>
                        <div style={{ fontWeight: 700, fontSize: 14.5, color: '#0F172A' }}>{team.name}</div>
                        <div className="fg-mono" style={{ fontSize: 11.5, color: '#64748B' }}>{team.vehicleId}</div>
                      </td>
                      <td className="fg-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#0066E8' }}>
                        {team.departmentCode}
                      </td>
                      <td style={{ fontSize: 13, color: '#334155' }}>
                        {baseWard ? baseWard.name.split('/')[0].trim() : team.baseWardId}
                      </td>
                      <td>
                        <span
                          className="fg-badge"
                          style={{
                            background: team.status === 'available' ? '#ECFDF5' : '#EBF4FF',
                            color: team.status === 'available' ? '#047857' : '#0066E8',
                            borderColor: team.status === 'available' ? '#A7F3D0' : '#BFDBFE',
                          }}
                        >
                          {team.status === 'available' ? 'Available' : 'Assigned'}
                        </span>
                      </td>
                      <td style={{ fontSize: 13 }}>
                        {activeInc ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenIncidentDetail(activeInc.id);
                            }}
                            style={{ background: 'none', border: 'none', color: '#0066E8', fontWeight: 700, cursor: 'pointer', padding: 0, textAlign: 'left', fontFamily: 'inherit', fontSize: 13 }}
                          >
                            {activeInc.referenceCode || activeInc.id}
                          </button>
                        ) : (
                          <span style={{ color: '#64748B' }}>Unassigned</span>
                        )}
                      </td>
                      <td style={{ fontSize: 12, color: '#94A3B8' }}>
                        <div>{team.status.replace('_', ' ').toUpperCase()}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>GPS Unavailable (Base Ward)</div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="fg-btn fg-btn-primary"
                          style={{ padding: '7px 12px', fontSize: 12.5 }}
                          onClick={() => {
                            setDispatchTeamId(team.id);
                            setTargetIncidentId(activeIncidents[0]?.id ?? store.incidents[0]?.id ?? '');
                            setNotes('');
                          }}
                        >
                          Send Team
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Team Detail Panel */}
        {inspectedTeam && (
          <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div className="fg-mono" style={{ fontSize: 11.5, fontWeight: 700, color: '#0066E8' }}>
                TEAM DETAIL • {inspectedTeam.vehicleId}
              </div>
              <h3 style={{ margin: '3px 0 4px', fontSize: 18 }}>{inspectedTeam.name}</h3>
              <div style={{ fontSize: 13, color: '#64748B' }}>
                {inspectedTeam.departmentCode} • Crew: {inspectedTeam.crewSize} • {inspectedTeam.equipment.join(', ')}
              </div>
            </div>

            <div className="fg-well" style={{ fontSize: 12.5 }}>
              <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 4 }}>Location Telemetry Notice</div>
              <div style={{ color: '#64748B' }}>
                Live GPS fleet tracking is not connected. Displaying roster service base only (
                {store.wards.find((w) => w.id === inspectedTeam.baseWardId)?.name ?? inspectedTeam.baseWardId}).
              </div>
            </div>

            {inspectedIncident && (
              <div className="fg-well" style={{ background: '#EBF4FF', borderColor: '#BFDBFE', fontSize: 13 }}>
                <div style={{ fontWeight: 700, color: '#0066E8', marginBottom: 4 }}>Current Incident</div>
                <div style={{ fontWeight: 600, color: '#0F172A', marginBottom: 8 }}>{inspectedIncident.title}</div>
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  style={{ padding: '7px 12px', fontSize: 12.5 }}
                  onClick={() => onOpenIncidentDetail(inspectedIncident.id)}
                >
                  Open Incident Detail
                </button>
              </div>
            )}

            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
                Assignment History ({inspectedHistory.length})
              </div>
              {inspectedHistory.length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#64748B' }}>No prior assignments logged for this unit.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {inspectedHistory.slice(0, 4).map((a) => (
                    <div key={a.id} className="fg-well" style={{ padding: 10, fontSize: 12 }}>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{a.incidentId}</div>
                      <div style={{ color: '#64748B' }}>
                        {a.status.toUpperCase()} • Assigned {formatRelativeTime(a.assignedAt)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {inspectedTimeline.length > 0 && (
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
                  Incident Response Timeline
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {inspectedTimeline.slice(0, 3).map((ev) => (
                    <div key={ev.id} style={{ borderLeft: '2px solid #0066E8', paddingLeft: 10, fontSize: 12 }}>
                      <div style={{ fontWeight: 700, color: '#0F172A' }}>{ev.title}</div>
                      <div style={{ color: '#64748B' }}>{formatRelativeTime(ev.timestamp)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {dispatchTeamId && (
        <div
          className="fg-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispatch-team-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDispatchTeamId(null);
          }}
        >
          <div className="fg-modal">
            <h3 id="dispatch-team-modal-title" style={{ marginTop: 0 }}>Confirm Response Team Assignment</h3>
            <label
              htmlFor="dispatch-team-select"
              style={{ display: 'block', fontSize: 12.5, color: '#334155', fontWeight: 600, marginBottom: 6 }}
            >
              Eligible Response Team
            </label>
            <select
              id="dispatch-team-select"
              className="fg-select"
              style={{ marginBottom: 12 }}
              value={dispatchTeamId}
              onChange={(e) => setDispatchTeamId(e.target.value)}
            >
              {store.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.departmentCode}) — {t.status.toUpperCase()}
                </option>
              ))}
            </select>
            <label
              htmlFor="dispatch-target-incident"
              style={{ display: 'block', fontSize: 12.5, color: '#334155', fontWeight: 600, marginBottom: 6 }}
            >
              Target Flood Incident
            </label>
            <select
              id="dispatch-target-incident"
              className="fg-select"
              value={targetIncidentId}
              onChange={(e) => setTargetIncidentId(e.target.value)}
            >
              {store.incidents.map((inc) => (
                <option key={inc.id} value={inc.id}>
                  {inc.id} — {inc.wardName}: {inc.title} (FPI {inc.priorityScore.fpi})
                </option>
              ))}
            </select>
            <label
              htmlFor="dispatch-operational-note"
              style={{ display: 'block', fontSize: 12, color: '#94A3B8', margin: '12px 0 6px' }}
            >
              Operational Dispatch Note
            </label>
            <textarea
              id="dispatch-operational-note"
              className="fg-textarea"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Priority route, equipment deployment instructions..."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" className="fg-btn fg-btn-secondary" onClick={() => setDispatchTeamId(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={async () => {
                  if (targetIncidentId) {
                    try {
                      await authorityClient.assignTeam(targetIncidentId, dispatchTeamId, operatorName, notes);
                      setDispatchTeamId(null);
                      onToast(`Dispatched unit to ${targetIncidentId}`);
                    } catch (err: any) {
                      onToast(err?.message || 'Team dispatch failed', true);
                    }
                  }
                }}
              >
                Confirm Dispatch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ResponseTimelineView({
  store,
  onOpenIncidentDetail,
}: {
  store: FloodGuardStoreSnapshot;
  onOpenIncidentDetail: (id: string) => void;
}) {
  const [filterIncident, setFilterIncident] = useState('all');
  const [sitrep, setSitrep] = useState<any>(null);
  const [eocNotice, setEocNotice] = useState<string | null>(null);

  const events = store.events.filter((e) =>
    filterIncident === 'all' ? true : e.incidentId === filterIncident
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Clock size={18} color="#0284C7" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Live Operational Response Timeline</h2>
            <div style={{ fontSize: 12, color: '#475569' }}>
              Real-time unified accountability timeline shared with citizen report tracking
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            style={{ fontSize: 12 }}
            onClick={async () => {
              try {
                const res = await authorityClient.evaluateEocEscalations?.();
                setEocNotice(
                  `Escalation check: ${res?.escalation_count ?? 0} rule trigger(s), ${res?.notifications_emitted ?? 0} new notification(s).`
                );
              } catch (err: any) {
                setEocNotice(err?.message || 'Escalation evaluation requires live Operator session.');
              }
            }}
          >
            Evaluate Escalations
          </button>
          <button
            type="button"
            className="fg-btn fg-btn-primary"
            style={{ fontSize: 12 }}
            onClick={async () => {
              try {
                const rep = await authorityClient.getEocSituationReport?.('current');
                setSitrep(rep);
              } catch (err: any) {
                setEocNotice(err?.message || 'Situation Report requires live Operator session.');
              }
            }}
          >
            Generate Situation Report
          </button>
          <select
            aria-label="Filter timeline by incident"
            className="fg-select"
            style={{ width: 260 }}
            value={filterIncident}
            onChange={(e) => setFilterIncident(e.target.value)}
          >
            <option value="all">All Incidents ({store.events.length} events)</option>
            {store.incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} — {inc.wardName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {eocNotice && (
        <div className="fg-card" style={{ borderColor: '#FDE68A', background: '#FFFBEB', fontSize: 12, color: '#92400E' }}>
          {eocNotice}
        </div>
      )}

      {sitrep && (
        <div className="fg-card" style={{ borderColor: '#BAE6FD', background: '#F8FCFF', display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong className="fg-mono" style={{ color: '#0284C7' }}>{sitrep.report_id} ({sitrep.report_type})</strong>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setSitrep(null)}>
              Dismiss
            </button>
          </div>
          <div style={{ color: '#B45309', fontSize: 11, fontWeight: 600 }}>{sitrep.human_review_banner}</div>
          <div style={{ color: '#0F172A' }}>
            Total Incidents: {sitrep.incident_summary?.total_incidents} • Verified+: {sitrep.incident_summary?.verified_or_progressed_count} • Awaiting Review: {sitrep.incident_summary?.awaiting_review_count} • Open Tasks: {sitrep.response_progress?.open_or_in_progress_tasks} • Escalations: {sitrep.unresolved_escalations?.length ?? 0}
          </div>
          <div style={{ color: '#475569', fontSize: 11 }}>
            Weather Disclosure: {sitrep.weather_and_data_freshness?.weather?.disclosure}
          </div>
        </div>
      )}

      <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {events.map((ev) => (
          <div
            key={ev.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 14,
              padding: '12px 14px',
              background: '#F8FBFF',
              border: '1px solid #DCE6F2',
              borderLeft: '3px solid #0284C7',
              borderRadius: 10,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span className="fg-mono" style={{ fontSize: 11, color: '#0284C7', fontWeight: 700 }}>
                  {ev.incidentId}
                </span>
                <span style={{ fontWeight: 700, fontSize: 14, color: '#0F172A' }}>{ev.title}</span>
              </div>
              <div style={{ fontSize: 13, color: '#334155', marginBottom: 4 }}>{ev.description}</div>
              <div style={{ fontSize: 11, color: '#64748B' }}>
                {ev.actorName} ({ev.actorRole}) • {formatRelativeTime(ev.timestamp)} •{' '}
                {ev.isPublicToCitizen ? 'Published to Citizen App' : 'Internal Log'}
              </div>
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => onOpenIncidentDetail(ev.incidentId)}
            >
              Inspect Incident
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ComplaintGatewayView({
  store,
  operatorName,
  onOpenIncidentDetail,
  onToast,
}: ViewProps) {
  const [incidentId, setIncidentId] = useState(store.incidents[0]?.id ?? '');
  useEffect(() => {
    if (!incidentId && store.incidents.length > 0) {
      setIncidentId(store.incidents[0].id);
    }
  }, [incidentId, store.incidents]);
  const [dept, setDept] = useState<Department['code']>('BBMP_SWD');
  const [gateway, setGateway] = useState<'BBMP Sahaya 2.0 (Demo)' | 'Integrated Flood Desk Packet'>(
    'BBMP Sahaya 2.0 (Demo)'
  );
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [externalRefs, setExternalRefs] = useState<Record<string, string>>({});

  const handleConfirmAssisted = async (complaintId: string) => {
    const extRef = (externalRefs[complaintId] || '').trim();
    if (extRef.length < 4) {
      onToast('Enter the confirmed BBMP Sahaaya reference number first (min 4 chars).', true);
      return;
    }
    try {
      await authorityClient.confirmAssistedComplaint(
        complaintId,
        extRef,
        `Assisted Mode B submission confirmed by ${operatorName}`
      );
      onToast(`Recorded external reference ${extRef} (Assisted Submission Confirmed)`);
    } catch (err: any) {
      onToast(err?.message || 'Failed to record external complaint reference', true);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) {
      onToast('Please enter both complaint title and operational summary.', true);
      return;
    }
    try {
      await authorityClient.prepareComplaint({
        incidentId,
        departmentCode: dept,
        gatewayName: gateway,
        title,
        summary,
        actorName: operatorName,
      });
      setTitle('');
      setSummary('');
      onToast('Prepared complaint package (external gateway NOT CONNECTED)');
    } catch (err: any) {
      onToast(err?.message || 'Complaint preparation failed', true);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <FileText size={18} color="#0284C7" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            Civic Complaint Gateway (Integration Boundary)
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Mode A (Direct Authorized Municipal API) is <strong style={{ color: '#B91C1C' }}>NOT_CONNECTED</strong>.
          Operators use <strong style={{ color: '#0284C7' }}>Mode B (Assisted Submission)</strong> to prepare verified
          work-order packets, manually lodge them on Sahaaya 2.0, and record the official external confirmation reference.
          Note: A local FLOODGUARD reference is never an official municipal complaint reference.
        </p>
      </div>

      <div className="fg-grid-2">
        <form onSubmit={handleCreate} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>
            <PlusCircle size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Generate New Demo Complaint Packet
          </h3>
          <select
            className="fg-select"
            value={incidentId}
            onChange={(e) => setIncidentId(e.target.value)}
          >
            {store.incidents.map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.id} — {inc.wardName}
              </option>
            ))}
          </select>
          <select
            className="fg-select"
            value={gateway}
            onChange={(e) => setGateway(e.target.value as typeof gateway)}
          >
            <option value="BBMP Sahaya 2.0 (Demo)">BBMP Sahaya 2.0 (Demo)</option>
            <option value="Integrated Flood Desk Packet">Integrated Flood Desk Packet</option>
          </select>
          <select
            className="fg-select"
            value={dept}
            onChange={(e) => setDept(e.target.value as Department['code'])}
          >
            {store.departments.map((d) => (
              <option key={d.id} value={d.code}>
                {d.name}
              </option>
            ))}
          </select>
          <input
            className="fg-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Work-order packet title..."
          />
          <textarea
            className="fg-textarea"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe required culvert clearing, pumping, or traffic support..."
          />
          <button type="submit" className="fg-btn fg-btn-primary">
            Generate Demo Packet
          </button>
        </form>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>
            Prepared Packets ({store.complaints.length})
          </h3>
          {store.complaints.map((c) => (
            <div
              key={c.id}
              style={{
                background: '#F8FBFF',
                border: '1px solid #DCE6F2',
                borderRadius: 10,
                padding: 12,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>
                  {c.referenceCode}
                </span>
                <span style={{ color: '#047857', fontWeight: 700 }}>{c.status}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4, color: '#0F172A' }}>{c.title}</div>
              <div style={{ color: '#475569', marginBottom: 6 }}>{c.summary}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#64748B', fontSize: 11, marginBottom: 6 }}>
                  <span>
                    {c.gatewayName} • {c.departmentCode} • {c.evidenceCount} evidence • Mode: {c.submissionMode || 'ASSISTED_SUBMISSION'}
                  </span>
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    style={{ padding: '4px 9px', fontSize: 11 }}
                    onClick={() => onOpenIncidentDetail(c.incidentId)}
                  >
                    {c.incidentId}
                  </button>
                </div>
                {c.externalReferenceId ? (
                  <div style={{ color: '#047857', fontSize: 11.5, fontWeight: 700 }} className="fg-mono">
                    Confirmed External Ref: {c.externalReferenceId} ({c.submittedAt ? formatRelativeTime(c.submittedAt) : 'Recorded'})
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <input
                      className="fg-input"
                      style={{ flex: 1, padding: '5px 8px', fontSize: 11.5 }}
                      placeholder="Enter official BBMP Sahaaya Ref (Mode B)..."
                      value={externalRefs[c.id] || ''}
                      onChange={(e) => setExternalRefs((p) => ({ ...p, [c.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="fg-btn fg-btn-cyan"
                      style={{ padding: '5px 10px', fontSize: 11 }}
                      onClick={() => handleConfirmAssisted(c.id)}
                    >
                      Confirm External Ref
                    </button>
                  </div>
                )}
              </div>
          ))}
        </div>
      </div>
    </div>
  );
}
