import React, { useState } from 'react';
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
  onToast: (msg: string) => void;
}

export function TeamAssignmentView({ store, operatorName, onOpenIncidentDetail, onToast }: ViewProps) {
  const [dispatchTeamId, setDispatchTeamId] = useState<string | null>(null);
  const [targetIncidentId, setTargetIncidentId] = useState<string>(
    store.incidents.find((i) => i.status === 'verified' || i.status === 'unverified')?.id ??
      store.incidents[0]?.id ??
      ''
  );
  const [notes, setNotes] = useState('');

  const activeIncidents = store.incidents.filter(
    (i) => i.status !== 'closed' && i.status !== 'rejected' && i.status !== 'resolved'
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Truck size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Field Response Team Assignment</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Bengaluru QRT dewatering pumps, desilting crews, BTP traffic diversion squads, and SDRF
          rescue units (demonstration fleet roster).
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 14 }}>
        {store.teams.map((team) => {
          const activeInc = store.incidents.find((i) => i.id === team.activeIncidentId);
          return (
            <div key={team.id} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE' }}>
                  {team.vehicleId} • {team.departmentCode}
                </span>
                <span
                  className="fg-badge"
                  style={{
                    background:
                      team.status === 'available'
                        ? 'rgba(16,185,129,0.16)'
                        : 'rgba(139,92,246,0.18)',
                    color: team.status === 'available' ? '#6EE7B7' : '#C4B5FD',
                  }}
                >
                  {team.status.replace('_', ' ').toUpperCase()}
                </span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{team.name}</div>
              <div style={{ fontSize: 12, color: '#94A3B8' }}>
                Crew size: {team.crewSize} • Equipment: {team.equipment.join(', ')}
              </div>

              {activeInc ? (
                <div
                  style={{
                    background: '#081224',
                    border: '1px solid #1B2E4B',
                    borderRadius: 8,
                    padding: 10,
                    fontSize: 12,
                  }}
                >
                  <div style={{ color: '#64748B', fontSize: 11 }}>Currently Assigned To</div>
                  <div style={{ fontWeight: 600, margin: '2px 0' }}>{activeInc.title}</div>
                  <button
                    type="button"
                    className="fg-btn fg-btn-secondary"
                    style={{ marginTop: 6, padding: '4px 9px', fontSize: 11 }}
                    onClick={() => onOpenIncidentDetail(activeInc.id)}
                  >
                    Open {activeInc.id}
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: 12, color: '#6EE7B7' }}>Ready for immediate dispatch</div>
              )}

              <button
                type="button"
                className="fg-btn fg-btn-primary"
                style={{ marginTop: 'auto' }}
                onClick={() => {
                  setDispatchTeamId(team.id);
                  setTargetIncidentId(activeIncidents[0]?.id ?? store.incidents[0]?.id ?? '');
                  setNotes('');
                }}
              >
                Assign to Incident
              </button>
            </div>
          );
        })}
      </div>

      {dispatchTeamId && (
        <div className="fg-modal-backdrop" role="dialog" aria-modal="true">
          <div className="fg-modal">
            <h3 style={{ marginTop: 0 }}>Dispatch Team to Incident</h3>
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', marginBottom: 6 }}>
              Target Incident
            </label>
            <select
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
            <label style={{ display: 'block', fontSize: 12, color: '#94A3B8', margin: '12px 0 6px' }}>
              Operational Dispatch Note
            </label>
            <textarea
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
                      onToast(err?.message || 'Team dispatch failed');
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
          <Clock size={18} color="#22D3EE" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Live Operational Response Timeline</h2>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              Real-time unified timeline shared with citizen report tracking
            </div>
          </div>
        </div>
        <select
          aria-label="Filter timeline by incident"
          className="fg-select"
          style={{ width: 280 }}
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
              background: '#081224',
              border: '1px solid #1B2E4B',
              borderLeft: '3px solid #06B6D4',
              borderRadius: 10,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700 }}>
                  {ev.incidentId}
                </span>
                <span style={{ fontWeight: 700, fontSize: 14 }}>{ev.title}</span>
              </div>
              <div style={{ fontSize: 13, color: '#CBD5E1', marginBottom: 4 }}>{ev.description}</div>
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
  const [dept, setDept] = useState<Department['code']>('BBMP_SWD');
  const [gateway, setGateway] = useState<'BBMP Sahaya 2.0 (Demo)' | 'Integrated Flood Desk Packet'>(
    'BBMP Sahaya 2.0 (Demo)'
  );
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) {
      onToast('Please enter both complaint title and operational summary.');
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
      onToast(err?.message || 'Complaint preparation failed');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <FileText size={18} color="#22D3EE" />
          <h2 style={{ margin: 0, fontSize: 18 }}>
            Civic Complaint Gateway (Simulated Integration Boundary)
          </h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Prepares structured municipal work-order packets with geo-coordinates and evidence links.
          Live BBMP Sahaya API transmission is deferred to Phase 2.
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
                background: '#081224',
                border: '1px solid #1B2E4B',
                borderRadius: 10,
                padding: 12,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span className="fg-mono" style={{ color: '#22D3EE', fontWeight: 700 }}>
                  {c.referenceCode}
                </span>
                <span style={{ color: '#6EE7B7', fontWeight: 600 }}>{c.status}</span>
              </div>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{c.title}</div>
              <div style={{ color: '#CBD5E1', marginBottom: 6 }}>{c.summary}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#64748B', fontSize: 11 }}>
                <span>
                  {c.gatewayName} • {c.departmentCode} • {c.evidenceCount} evidence item(s)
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
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
