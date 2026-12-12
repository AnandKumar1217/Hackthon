import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Flame } from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';
import { HonestyTag, SeverityBadge } from './Badges';

export function WardAnalyticsView({ store }: { store: FloodGuardStoreSnapshot }) {
  const [zoneFilter, setZoneFilter] = useState('all');
  const [geoSummary, setGeoSummary] = useState<any>(null);
  const [cityAnalytics, setCityAnalytics] = useState<any>(null);
  const [perfAnalytics, setPerfAnalytics] = useState<any>(null);
  const [prevInsights, setPrevInsights] = useState<any>(null);
  const [rainfallTrends, setRainfallTrends] = useState<any>(null);
  const [memory, setMemory] = useState<any>(null);

  useEffect(() => {
    void authorityClient.getGeospatialWards().then(setGeoSummary).catch(() => {});
    void authorityClient.getCitySituationAnalytics?.().then(setCityAnalytics).catch(() => {});
    void authorityClient.getResponsePerformanceAnalytics?.().then(setPerfAnalytics).catch(() => {});
    void authorityClient.getPreventiveInsightsAnalytics?.().then(setPrevInsights).catch(() => {});
    void authorityClient.getRainfallTrendsAnalytics?.().then(setRainfallTrends).catch(() => {});
    void authorityClient.getHistoricalMemory?.().then(setMemory).catch(() => {});
  }, [store.lastUpdatedAt]);
  const zones = Array.from(new Set(store.wards.map((w) => w.zone)));

  const rows = store.wards
    .filter((w) => (zoneFilter === 'all' ? true : w.zone === zoneFilter))
    .map((w) => {
      const wardIncs = store.incidents.filter((i) => i.wardId === w.id);
      const activeIncs = wardIncs.filter((i) => i.status !== 'resolved' && i.status !== 'closed' && i.status !== 'rejected');
      const verifiedCount = wardIncs.filter((i) => i.status !== 'unverified' && i.status !== 'acknowledged' && i.status !== 'rejected').length;
      const pop10k = Math.max(0.1, w.populationEstimate / 10000);
      const verifiedPer10k = Number((verifiedCount / pop10k).toFixed(2));
      const critical = wardIncs.filter((i) => i.severity === 'critical').length;
      const avgFpi =
        wardIncs.length > 0
          ? Math.round(wardIncs.reduce((acc, i) => acc + i.priorityScore.fpi, 0) / wardIncs.length)
          : 0;
      return { ward: w, totalCount: wardIncs.length, count: activeIncs.length, verifiedCount, verifiedPer10k, critical, avgFpi };
    })
    .sort((a, b) => b.verifiedPer10k - a.verifiedPer10k || b.ward.vulnerabilityIndex - a.ward.vulnerabilityIndex);

  // 1. Real Incident Trends by age window
  const trendBuckets = useMemo(() => {
    const now = Date.now();
    const hourMs = 3600000;
    const windows = [
      { label: '0–6h', min: 0, max: 6, count: 0 },
      { label: '6–24h', min: 6, max: 24, count: 0 },
      { label: '1–3d', min: 24, max: 72, count: 0 },
      { label: '3–7d', min: 72, max: 168, count: 0 },
      { label: '7d+', min: 168, max: Number.POSITIVE_INFINITY, count: 0 },
    ];
    for (const inc of store.incidents) {
      const ageHrs = Math.max(0, (now - new Date(inc.createdAt).getTime()) / hourMs);
      const bucket = windows.find((w) => ageHrs >= w.min && ageHrs < w.max);
      if (bucket) bucket.count += 1;
    }
    const maxVal = Math.max(1, ...windows.map((w) => w.count));
    return windows.map((w) => ({ ...w, pct: Math.round((w.count / maxVal) * 100) }));
  }, [store.incidents]);

  // 5. Real Incident Outcomes from store.incidents
  const outcomes = useMemo(() => {
    const total = store.incidents.length;
    const resolved = store.incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length;
    const rejected = store.incidents.filter((i) => i.status === 'rejected').length;
    const pending = store.incidents.filter((i) => i.status === 'unverified').length;
    const verifiedActive = Math.max(0, total - resolved - rejected - pending);
    return { total, verifiedActive, resolved, rejected, pending };
  }, [store.incidents]);

  // Top 5 affected wards by active/total incident count
  const topAffectedWards = useMemo(
    () =>
      [...rows]
        .sort((a, b) => b.totalCount - a.totalCount || b.avgFpi - a.avgFpi)
        .slice(0, 5),
    [rows],
  );
  const maxWardTotal = Math.max(1, ...topAffectedWards.map((w) => w.totalCount));

  // Corroborated repeat locations from backend or derived safely from verified incidents
  const corroboratedLocations = useMemo(() => {
    if (Array.isArray(prevInsights?.corroborated_repeat_locations) && prevInsights.corroborated_repeat_locations.length > 0) {
      return prevInsights.corroborated_repeat_locations.slice(0, 4);
    }
    const grouped = new Map<string, { label: string; ward: string; count: number; maxFpi: number }>();
    for (const inc of store.incidents) {
      if (inc.status === 'unverified' || inc.status === 'rejected') continue;
      const existing = grouped.get(inc.wardId);
      if (existing) {
        existing.count += 1;
        existing.maxFpi = Math.max(existing.maxFpi, inc.priorityScore.fpi);
      } else {
        grouped.set(inc.wardId, {
          label: inc.wardName,
          ward: inc.wardName,
          count: 1,
          maxFpi: inc.priorityScore.fpi,
        });
      }
    }
    return Array.from(grouped.values())
      .filter((g) => g.count >= 1)
      .sort((a, b) => b.count - a.count || b.maxFpi - a.maxFpi)
      .slice(0, 4);
  }, [prevInsights, store.incidents]);

  const unverifiedPendingCount = store.incidents.filter((i) => i.status === 'unverified').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChart3 size={18} color="#2563EB" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Flood Intelligence &amp; Analytics</h2>
            <div style={{ fontSize: 12, color: '#475569' }}>
              Operational trends, ward vulnerability, corroborated repeat hotspots, response SLAs, and incident outcomes
            </div>
          </div>
        </div>
        <select
          aria-label="Filter wards by BBMP zone"
          className="fg-select"
          style={{ width: 220 }}
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value)}
        >
          <option value="all">All BBMP Zones</option>
          {zones.map((z) => (
            <option key={z} value={z}>{z} Zone</option>
          ))}
        </select>
      </div>

      {/* Section 10: 5 Structured Analytics Areas */}
      <div className="fg-grid-2">
        {/* 1. Incident Trends */}
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 14.5 }}>1. Incident Trends (By Report Age)</h3>
            <span className="fg-mono" style={{ fontSize: 11, color: '#475569' }}>
              {store.incidents.length} total tracked
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8, alignItems: 'end', height: 112, paddingTop: 10 }}>
            {trendBuckets.map((b) => (
              <div key={b.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
                <span className="fg-mono" style={{ fontSize: 11, fontWeight: 700, color: '#0F172A' }}>{b.count}</span>
                <div
                  style={{
                    width: '100%',
                    maxWidth: 34,
                    height: `${Math.max(8, Math.round((b.pct / 100) * 62))}px`,
                    borderRadius: '6px 6px 2px 2px',
                    background: b.label === '0–6h' ? '#2563EB' : '#93C5FD',
                  }}
                />
                <span className="fg-mono" style={{ fontSize: 10.5, color: '#64748B' }}>{b.label}</span>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11.5, color: '#475569', borderTop: '1px solid #F1F5F9', paddingTop: 8 }}>
            {rainfallTrends?.summary
              ? `Observed station rain trend: ${rainfallTrends.summary}`
              : `${cityAnalytics?.indicators?.total_citizen_reports ?? store.incidents.length} report(s) ingested; ${cityAnalytics?.indicators?.duplicate_collapsed_reports ?? 0} collapsed as duplicate clusters.`}
          </div>
        </div>

        {/* 5. Incident Outcomes */}
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 14.5 }}>2. Incident Outcomes Breakdown</h3>
            <span className="fg-mono" style={{ fontSize: 11, color: '#475569' }}>
              Real store counts
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
            <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 10, padding: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8' }}>Verified &amp; Active</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{outcomes.verifiedActive}</div>
            </div>
            <div style={{ background: '#ECFDF5', border: '1px solid #A7F3D0', borderRadius: 10, padding: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#047857' }}>Resolved / Closed</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{outcomes.resolved}</div>
            </div>
            <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 10, padding: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#B45309' }}>Pending Verification</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{outcomes.pending}</div>
            </div>
            <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 10, padding: 10 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#B91C1C' }}>Rejected / Dismissed</div>
              <div className="fg-mono" style={{ fontSize: 22, fontWeight: 700, color: '#0F172A' }}>{outcomes.rejected}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Areas 3 & 4: Top Affected Wards, Corroborated Repeat Locations & Response Performance */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 14.5 }}>3. Ward Analysis — Most Affected Wards</h3>
          {topAffectedWards.map(({ ward, totalCount, verifiedCount, avgFpi }) => (
            <div key={ward.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span style={{ fontWeight: 600, color: '#0F172A' }}>
                  {ward.name} <span style={{ color: '#64748B', fontWeight: 400 }}>({ward.zone})</span>
                </span>
                <span className="fg-mono" style={{ fontSize: 11.5, color: '#334155' }}>
                  {totalCount} reports • {verifiedCount} verified • Avg FPI {avgFpi || '—'}
                </span>
              </div>
              <div style={{ width: '100%', height: 7, background: '#E2E8F0', borderRadius: 99 }}>
                <div
                  style={{
                    width: `${Math.max(4, Math.round((totalCount / maxWardTotal) * 100))}%`,
                    height: '100%',
                    borderRadius: 99,
                    background: '#2563EB',
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 14.5 }}>4. Flood Hotspots &amp; Response Performance</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 9 }}>
              <div style={{ fontSize: 10.5, color: '#64748B', fontWeight: 700 }}>Median Review</div>
              <div className="fg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#0284C7', marginTop: 2 }}>
                {perfAnalytics?.stage_metrics?.report_to_first_review?.median_minutes ?? '—'} min
              </div>
            </div>
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 9 }}>
              <div style={{ fontSize: 10.5, color: '#64748B', fontWeight: 700 }}>Median Resolve</div>
              <div className="fg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#047857', marginTop: 2 }}>
                {memory?.response_duration_metrics?.median_resolve_minutes ?? '—'} min
              </div>
            </div>
            <div style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, padding: 9 }}>
              <div style={{ fontSize: 10.5, color: '#64748B', fontWeight: 700 }}>Pending Queue</div>
              <div className="fg-mono" style={{ fontSize: 16, fontWeight: 700, color: '#B45309', marginTop: 2 }}>
                {unverifiedPendingCount}
              </div>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: 6 }}>
              Corroborated Repeat Locations ({corroboratedLocations.length})
            </div>
            {corroboratedLocations.length === 0 ? (
              <div style={{ fontSize: 12, color: '#64748B' }}>
                No verified repeat locations yet; unverified report clusters are excluded from hotspot ranking.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {corroboratedLocations.map((loc: any, idx: number) => (
                  <div
                    key={loc.ward || loc.label || idx}
                    style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '5px 8px', background: '#F8FAFC', borderRadius: 6 }}
                  >
                    <span style={{ fontWeight: 600, color: '#0F172A' }}>{loc.label || loc.location_name || loc.ward}</span>
                    <span className="fg-mono" style={{ fontSize: 11, color: '#0369A1' }}>
                      {loc.count ?? loc.verified_incident_count ?? 1} verified
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="fg-card" style={{ padding: '10px 16px', fontSize: 12, color: '#334155', background: '#F8FBFF' }}>
        <strong>Spatial Provenance:</strong>{' '}
        <span className="fg-mono" style={{ color: '#2563EB', fontWeight: 700 }}>
          Engine: {geoSummary?.spatial_engine || 'postgresql_haversine'}
        </span>{' '}
        •{' '}
        <span style={{ color: geoSummary?.ward_geometry_mode === 'polygons_loaded' ? '#047857' : '#B45309', fontWeight: 700 }}>
          Geometry: {geoSummary?.ward_geometry_mode === 'polygons_loaded' ? 'Official Ward Polygons Loaded' : 'Ward Centroids Only (Polygon GeoJSON Unavailable)'}
        </span>{' '}
        • Elevation: Copernicus GLO-90 DEM / Seed Fallback •{' '}
        {cityAnalytics?.data_quality?.stale_or_disconnected_sources ?? 0} external source(s) unavailable
      </div>

      <div className="fg-card" style={{ padding: 0 }}>
        <div className="fg-table-wrap" style={{ border: 'none' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Ward</th>
                <th>BBMP Zone</th>
                <th>Population Est.</th>
                <th>Vulnerability</th>
                <th>Drain Bottleneck</th>
                <th>Verified / 10k</th>
                <th>Active Unresolved</th>
                <th>Avg FPI</th>
                <th>Target SLA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ ward, count, verifiedCount, verifiedPer10k, critical, avgFpi }) => (
                <tr key={ward.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{ward.name}</div>
                    <div className="fg-mono" style={{ fontSize: 11, color: '#64748B' }}>
                      Ward #{ward.wardNumber} • {ward.elevationMeters}m ASL
                    </div>
                  </td>
                  <td>{ward.zone}</td>
                  <td className="fg-mono">{ward.populationEstimate.toLocaleString()}</td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={{ width: 70, height: 7, background: '#E2E8F0', borderRadius: 99 }}>
                        <div
                          style={{
                            width: `${ward.vulnerabilityIndex}%`,
                            height: '100%',
                            borderRadius: 99,
                            background: ward.vulnerabilityIndex > 85 ? '#EF4444' : '#0284C7',
                          }}
                        />
                      </div>
                      <span className="fg-mono">{ward.vulnerabilityIndex}</span>
                    </div>
                  </td>
                  <td className="fg-mono">{ward.drainageBottleneckScore}/100</td>
                  <td className="fg-mono" style={{ color: '#047857', fontWeight: 700 }}>
                    {verifiedPer10k} ({verifiedCount} ver)
                  </td>
                  <td className="fg-mono">
                    {count} {critical > 0 && <span style={{ color: '#B91C1C', fontWeight: 700 }}>({critical} CRIT)</span>}
                  </td>
                  <td className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>{avgFpi || '—'}</td>
                  <td className="fg-mono">{ward.slaTargetMinutes} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function HistoricalHotspotsView({ store }: { store: FloodGuardStoreSnapshot }) {
  const [memory, setMemory] = useState<any>(null);

  useEffect(() => {
    void authorityClient.getHistoricalMemory?.().then((res) => {
      if (res) setMemory(res);
    }).catch(() => {});
  }, [store.lastUpdatedAt]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card" style={{ borderColor: '#FDBA74', background: '#FFFBF5' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Flame size={18} color="#EA580C" />
            <h2 style={{ margin: 0, fontSize: 18 }}>Historical Bengaluru Flood Hotspots &amp; Flood Memory</h2>
          </div>
          <HonestyTag type="HISTORICAL_SUSCEPTIBILITY_ONLY" />
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
          Longitudinal incident memory strictly separated from active live incidents alongside chronic waterlogging corridor references.
        </p>
      </div>

      {memory && (
        <div className="fg-kpi-grid">
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Verified vs Unverified</span>
            <span className="fg-kpi-value" style={{ fontSize: 20, color: '#047857' }}>
              {memory.totals?.verified_incidents ?? 0} / {memory.totals?.unverified_incidents ?? 0}
            </span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Mean / Median Ack SLA</span>
            <span className="fg-kpi-value" style={{ fontSize: 18, color: '#0284C7' }}>
              {memory.response_duration_metrics?.mean_ack_minutes ?? '—'} / {memory.response_duration_metrics?.median_ack_minutes ?? '—'} min
            </span>
          </div>
          <div className="fg-kpi-card">
            <span className="fg-kpi-label">Mean / Median Resolve SLA</span>
            <span className="fg-kpi-value" style={{ fontSize: 18 }}>
              {memory.response_duration_metrics?.mean_resolve_minutes ?? '—'} / {memory.response_duration_metrics?.median_resolve_minutes ?? '—'} min
            </span>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 14 }}>
        {store.hotspots.map((hs) => (
          <div key={hs.id} className="fg-card fg-card-3d-tilt" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="fg-mono" style={{ fontSize: 11, color: '#B45309', fontWeight: 700 }}>
                {hs.wardName}
              </span>
              <SeverityBadge severity={hs.riskTier} />
            </div>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>{hs.name}</div>
            <div style={{ display: 'flex', gap: 16, fontSize: 12 }}>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>5-Yr Demo Events</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#0F172A' }}>{hs.eventsLast5Years}</div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Hist. Avg Depth</div>
                <div className="fg-mono" style={{ fontWeight: 700, color: '#0F172A' }}>{hs.avgPeakDepthCm} cm</div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: '#334155' }}>
              <strong>Root Cause:</strong> {hs.primaryCause}
            </div>
            <div style={{ fontSize: 12, color: '#0369A1', fontWeight: 500 }}>
              <strong>Mitigation:</strong> {hs.recommendedMitigation}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
