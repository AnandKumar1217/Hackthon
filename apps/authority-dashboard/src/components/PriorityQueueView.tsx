import React, { useMemo, useState } from 'react';
import { ArrowUpDown, CheckCircle2, Eye, Search } from 'lucide-react';
import { CATEGORY_META, type FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';
import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';
import { SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: (msg: string) => void;
}

export function PriorityQueueView({
  store,
  operatorName,
  onOpenIncidentDetail,
  onToast,
}: Props) {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'all'>('all');
  const [wardFilter, setWardFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'fpi' | 'time' | 'reports'>('fpi');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 6;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.incidents
      .filter((inc) => {
        if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
        if (statusFilter !== 'all' && inc.status !== statusFilter) return false;
        if (wardFilter !== 'all' && inc.wardId !== wardFilter) return false;
        if (!q) return true;
        return (
          inc.id.toLowerCase().includes(q) ||
          inc.title.toLowerCase().includes(q) ||
          inc.wardName.toLowerCase().includes(q) ||
          inc.addressLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const mult = sortDir === 'desc' ? -1 : 1;
        if (sortBy === 'fpi') return (a.priorityScore.fpi - b.priorityScore.fpi) * mult;
        if (sortBy === 'reports')
          return (a.linkedReportIds.length - b.linkedReportIds.length) * mult;
        return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * mult;
      });
  }, [store.incidents, search, severityFilter, statusFilter, wardFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (col: 'fpi' | 'time' | 'reports') => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Incident Priority Queue</h2>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              Centralized triage ranked by Flood Priority Index (FPI) • {filtered.length} matching
              incident(s)
            </div>
          </div>
          <button
            type="button"
            className="fg-btn fg-btn-secondary"
            onClick={() => {
              setSearch('');
              setSeverityFilter('all');
              setStatusFilter('all');
              setWardFilter('all');
              setPage(1);
            }}
          >
            Reset Filters
          </button>
        </div>

        {/* Filter Bar */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 10,
          }}
        >
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              color="#64748B"
              style={{ position: 'absolute', left: 11, top: 11 }}
            />
            <input
              aria-label="Search incidents"
              className="fg-input"
              style={{ paddingLeft: 32 }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ID, ward, street..."
            />
          </div>

          <select
            aria-label="Filter by severity"
            className="fg-select"
            value={severityFilter}
            onChange={(e) => {
              setSeverityFilter(e.target.value as SeverityLevel | 'all');
              setPage(1);
            }}
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            aria-label="Filter by status"
            className="fg-select"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as IncidentStatus | 'all');
              setPage(1);
            }}
          >
            <option value="all">All Statuses</option>
            <option value="unverified">Unverified</option>
            <option value="verified">Verified</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="assigned">Team Assigned</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="rejected">Rejected</option>
            <option value="closed">Closed</option>
          </select>

          <select
            aria-label="Filter by ward"
            className="fg-select"
            value={wardFilter}
            onChange={(e) => {
              setWardFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Bengaluru Wards</option>
            {store.wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.zone})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="fg-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('fpi')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'inherit',
                      font: 'inherit',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    FPI <ArrowUpDown size={12} />
                  </button>
                </th>
                <th>Incident & Location</th>
                <th>Category</th>
                <th>Severity</th>
                <th>Status</th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('reports')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'inherit',
                      font: 'inherit',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    Reports <ArrowUpDown size={12} />
                  </button>
                </th>
                <th>Dept (AI Rec.)</th>
                <th>
                  <button
                    type="button"
                    onClick={() => toggleSort('time')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'inherit',
                      font: 'inherit',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    Updated <ArrowUpDown size={12} />
                  </button>
                </th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: '#94A3B8' }}>
                    No incidents match the active filters.
                  </td>
                </tr>
              ) : (
                pageItems.map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <div
                        className="fg-mono"
                        style={{
                          fontWeight: 800,
                          fontSize: 15,
                          color: inc.priorityScore.fpi >= 80 ? '#FCA5A5' : '#22D3EE',
                        }}
                      >
                        {inc.priorityScore.fpi}
                      </div>
                      <div style={{ fontSize: 10, color: '#64748B' }}>
                        {inc.priorityScore.rankBand}
                      </div>
                    </td>
                    <td style={{ maxWidth: 280 }}>
                      <div className="fg-mono" style={{ fontSize: 11, color: '#22D3EE' }}>
                        {inc.id}
                      </div>
                      <div style={{ fontWeight: 600, margin: '2px 0' }}>{inc.title}</div>
                      <div style={{ fontSize: 11, color: '#94A3B8' }}>
                        {inc.wardName} • {inc.addressLabel}
                      </div>
                    </td>
                    <td style={{ fontSize: 12, color: '#CBD5E1' }}>
                      {CATEGORY_META[inc.category].shortLabel}
                    </td>
                    <td>
                      <SeverityBadge severity={inc.severity} />
                    </td>
                    <td>
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="fg-mono" style={{ fontWeight: 600 }}>
                      {inc.linkedReportIds.length}
                    </td>
                    <td className="fg-mono" style={{ fontSize: 11, color: '#BAE6FD' }}>
                      {inc.recommendedDepartment}
                    </td>
                    <td style={{ fontSize: 12, color: '#94A3B8' }}>
                      {formatRelativeTime(inc.updatedAt)}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="fg-btn fg-btn-primary"
                          style={{ padding: '6px 10px', fontSize: 12 }}
                          onClick={() => onOpenIncidentDetail(inc.id)}
                        >
                          <Eye size={13} /> Review
                        </button>
                        {inc.status === 'unverified' && (
                          <button
                            type="button"
                            className="fg-btn fg-btn-success"
                            style={{ padding: '6px 9px', fontSize: 12 }}
                            title="Quick Verify Incident"
                            onClick={async () => {
                              try {
                                await authorityClient.verifyIncident(inc.id, operatorName);
                                onToast(`Verified ${inc.id}`);
                              } catch (err: any) {
                                onToast(err?.message || 'Verification failed');
                              }
                            }}
                          >
                            <CheckCircle2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 16px',
            borderTop: '1px solid #1B2E4B',
            fontSize: 12,
            color: '#94A3B8',
          }}
        >
          <span>
            Page {safePage} of {totalPages} • Showing {pageItems.length} of {filtered.length}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              disabled={safePage <= 1}
              style={{ padding: '5px 10px', fontSize: 12 }}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              disabled={safePage >= totalPages}
              style={{ padding: '5px 10px', fontSize: 12 }}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
