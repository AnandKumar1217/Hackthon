import React, { useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Search } from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import type { SeverityLevel } from '@floodguard/design-system';
import { authorityClient } from '../services/client';
import { SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

interface Props {
  store: FloodGuardStoreSnapshot;
  operatorName: string;
  onOpenIncidentDetail: (id: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type QueueTab = 'all' | 'needs_review' | 'verified' | 'team_sent' | 'resolved';

export function PriorityQueueView({
  store,
  onOpenIncidentDetail,
}: Props) {
  const [search, setSearch] = useState('');
  const [wardFilter, setWardFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | 'all'>('all');
  const [dateRange, setDateRange] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [activeTab, setActiveTab] = useState<QueueTab>('all');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const pageSize = 10;

  const backendError = authorityClient.getLastError();

  const counts = useMemo(() => {
    const all = store.incidents.length;
    const needs_review = store.incidents.filter(
      (i) => i.status === 'unverified' || i.status === 'acknowledged'
    ).length;
    const verified = store.incidents.filter((i) => i.status === 'verified').length;
    const team_sent = store.incidents.filter(
      (i) => i.status === 'assigned' || i.status === 'in_progress'
    ).length;
    const resolved = store.incidents.filter(
      (i) => i.status === 'resolved' || i.status === 'closed'
    ).length;
    return { all, needs_review, verified, team_sent, resolved };
  }, [store.incidents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return [...store.incidents]
      .filter((inc) => {
        if (wardFilter !== 'all' && inc.wardId !== wardFilter) return false;
        if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;

        if (activeTab === 'needs_review' && inc.status !== 'unverified' && inc.status !== 'acknowledged')
          return false;
        if (activeTab === 'verified' && inc.status !== 'verified') return false;
        if (activeTab === 'team_sent' && inc.status !== 'assigned' && inc.status !== 'in_progress')
          return false;
        if (activeTab === 'resolved' && inc.status !== 'resolved' && inc.status !== 'closed')
          return false;

        if (dateRange !== 'all') {
          const ageHours = (nowMs - new Date(inc.createdAt).getTime()) / 3600000;
          if (dateRange === '24h' && ageHours > 24) return false;
          if (dateRange === '7d' && ageHours > 24 * 7) return false;
          if (dateRange === '30d' && ageHours > 24 * 30) return false;
        }

        if (!q) return true;
        return (
          inc.id.toLowerCase().includes(q) ||
          (inc.referenceCode ?? '').toLowerCase().includes(q) ||
          inc.title.toLowerCase().includes(q) ||
          inc.wardName.toLowerCase().includes(q) ||
          inc.addressLabel.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.priorityScore.fpi - a.priorityScore.fpi);
  }, [store.incidents, search, wardFilter, severityFilter, dateRange, activeTab]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const resetFilters = () => {
    setSearch('');
    setWardFilter('all');
    setSeverityFilter('all');
    setDateRange('all');
    setActiveTab('all');
    setPage(1);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div className="fg-mono" style={{ fontSize: 11, fontWeight: 700, color: '#2563EB', letterSpacing: '0.06em', marginBottom: 4 }}>
            INCIDENT MANAGEMENT
          </div>
          <h1 style={{ margin: '0 0 4px', fontSize: 28, fontWeight: 800, color: '#172B4D' }}>
            Incidents
          </h1>
          <div style={{ fontSize: 14, color: '#64748B' }}>
            {filtered.length} matching incident(s) • Click any row to review citizen evidence and coordinate response
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="fg-btn fg-btn-secondary" onClick={resetFilters}>
            Reset Filters
          </button>
          <button
            type="button"
            className="fg-btn fg-btn-primary"
            disabled={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await authorityClient.refresh();
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw size={14} /> {refreshing ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Status Tabs + Search + Ward / Severity / Date Filters */}
      <div
        className="fg-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          padding: 16,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div className="fg-tab-bar" role="tablist" aria-label="Filter incidents by status">
            {(
              [
                ['all', `All (${counts.all})`],
                ['needs_review', `Pending Review (${counts.needs_review})`],
                ['verified', `Verified (${counts.verified})`],
                ['team_sent', `Team Assigned (${counts.team_sent})`],
                ['resolved', `Resolved (${counts.resolved})`],
              ] as Array<[QueueTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`fg-tab-btn ${activeTab === id ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab(id);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              color="#64748B"
              style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              aria-label="Search area, ward, or report ID"
              className="fg-input"
              style={{ paddingLeft: 32 }}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search ID, road, ward..."
            />
          </div>

          <select
            aria-label="Filter by ward"
            className="fg-select"
            value={wardFilter}
            onChange={(e) => {
              setWardFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Wards ({store.wards.length})</option>
            {store.wards.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name.split('/')[0].trim()}
              </option>
            ))}
          </select>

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
            aria-label="Filter by date range"
            className="fg-select"
            value={dateRange}
            onChange={(e) => {
              setDateRange(e.target.value as typeof dateRange);
              setPage(1);
            }}
          >
            <option value="all">Date: All Time</option>
            <option value="24h">Last 24 Hours</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>
        </div>
      </div>

      {backendError && authorityClient.mode === 'api' && (
        <div
          role="alert"
          className="fg-card"
          style={{
            background: '#FEF2F2',
            borderColor: '#FECACA',
            color: '#DC2626',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
          }}
        >
          <AlertTriangle size={16} />
          <span style={{ fontSize: 13.5 }}>Could not sync latest incidents: {backendError}</span>
        </div>
      )}

      {/* Paginated Incident Table */}
      <div className="fg-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Incident &amp; Corridor</th>
                <th>Ward</th>
                <th>Severity</th>
                <th>Confidence</th>
                <th>Status</th>
                <th>Updated</th>
                <th style={{ textAlign: 'right' }}>Review</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 40 }}>
                    <div style={{ fontWeight: 700, color: '#172B4D', fontSize: 16, marginBottom: 6 }}>
                      No incidents match these filters
                    </div>
                    <div style={{ fontSize: 13.5, color: '#64748B', marginBottom: 14 }}>
                      Adjust your search, severity, ward, or date filter to view all recorded incidents.
                    </div>
                    <button type="button" className="fg-btn fg-btn-secondary" onClick={resetFilters}>
                      Clear Filters
                    </button>
                  </td>
                </tr>
              ) : (
                pageItems.map((inc) => (
                  <tr key={inc.id} style={{ cursor: 'pointer' }} onClick={() => onOpenIncidentDetail(inc.id)}>
                    <td style={{ maxWidth: 320 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                        <span className="fg-mono" style={{ fontSize: 11.5, fontWeight: 700, color: '#2563EB' }}>
                          {inc.referenceCode || inc.id}
                        </span>
                        <span style={{ fontSize: 11.5, color: '#64748B' }}>
                          • FPI {inc.priorityScore.fpi}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: '#172B4D' }}>{inc.title}</div>
                      <div style={{ fontSize: 12.5, color: '#64748B' }}>
                        {inc.addressLabel} • {inc.linkedReportIds.length} citizen report(s)
                      </div>
                    </td>
                    <td style={{ fontSize: 13.5, color: '#172B4D', fontWeight: 600 }}>
                      {inc.wardName.split('/')[0].trim()}
                    </td>
                    <td>
                      <SeverityBadge severity={inc.severity} />
                    </td>
                    <td className="fg-mono" style={{ fontSize: 13, fontWeight: 700, color: '#0D9488' }}>
                      {Math.round(inc.aiAssessment.confidenceScore * 100)}%
                    </td>
                    <td>
                      <StatusBadge status={inc.status} />
                    </td>
                    <td style={{ fontSize: 12.5, color: '#64748B' }}>
                      {formatRelativeTime(inc.updatedAt)}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="fg-btn fg-btn-cyan"
                        style={{ padding: '6px 13px', fontSize: 12.5 }}
                        onClick={() => onOpenIncidentDetail(inc.id)}
                      >
                        Review →
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '13px 18px',
            borderTop: '1px solid #E2E8F0',
            background: '#F8FAFC',
            fontSize: 13,
            color: '#64748B',
          }}
        >
          <span>
            Page {safePage} of {totalPages} • Showing {pageItems.length} of {filtered.length} incident(s)
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              disabled={safePage <= 1}
              style={{ padding: '5px 12px', fontSize: 12.5 }}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              disabled={safePage >= totalPages}
              style={{ padding: '5px 12px', fontSize: 12.5 }}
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
