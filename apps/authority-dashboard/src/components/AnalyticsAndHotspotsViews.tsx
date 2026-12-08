import React, { useState } from 'react';
import { BarChart3, Flame } from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { SeverityBadge } from './Badges';

export function WardAnalyticsView({ store }: { store: FloodGuardStoreSnapshot }) {
  const [zoneFilter, setZoneFilter] = useState('all');
  const zones = Array.from(new Set(store.wards.map((w) => w.zone)));

  const rows = store.wards
    .filter((w) => (zoneFilter === 'all' ? true : w.zone === zoneFilter))
    .map((w) => {
      const wardIncs = store.incidents.filter((i) => i.wardId === w.id);
      const critical = wardIncs.filter((i) => i.severity === 'critical').length;
      const avgFpi =
        wardIncs.length > 0
          ? Math.round(wardIncs.reduce((acc, i) => acc + i.priorityScore.fpi, 0) / wardIncs.length)
          : 0;
      return { ward: w, count: wardIncs.length, critical, avgFpi };
    })
    .sort((a, b) => b.ward.vulnerabilityIndex - a.ward.vulnerabilityIndex);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div
        className="fg-card"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <BarChart3 size={18} color="#22D3EE" />
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Bengaluru Ward Flood Analytics</h2>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              Synthetic ward drainage vulnerability, active demo incident load, and SLA targets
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
                <th>Active Incidents</th>
                <th>Avg FPI</th>
                <th>Target SLA</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ ward, count, critical, avgFpi }) => (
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
                      <div style={{ width: 70, height: 6, background: '#081224', borderRadius: 99 }}>
                        <div
                          style={{
                            width: `${ward.vulnerabilityIndex}%`,
                            height: '100%',
                            borderRadius: 99,
                            background: ward.vulnerabilityIndex > 85 ? '#EF4444' : '#06B6D4',
                          }}
                        />
                      </div>
                      <span className="fg-mono">{ward.vulnerabilityIndex}</span>
                    </div>
                  </td>
                  <td className="fg-mono">{ward.drainageBottleneckScore}/100</td>
                  <td className="fg-mono">
                    {count} {critical > 0 && <span style={{ color: '#FCA5A5' }}>({critical} CRIT)</span>}
                  </td>
                  <td className="fg-mono" style={{ color: '#22D3EE' }}>{avgFpi || '—'}</td>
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
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Flame size={18} color="#F59E0B" />
          <h2 style={{ margin: 0, fontSize: 18 }}>Historical Bengaluru Flood Hotspots (Reference Demo)</h2>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: '#94A3B8' }}>
          Known chronic waterlogging corridors synthesized for monsoon preparedness planning and map
          overlay prioritization.
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 14 }}>
        {store.hotspots.map((hs) => (
          <div key={hs.id} className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="fg-mono" style={{ fontSize: 11, color: '#FCD34D' }}>
                {hs.wardName}
              </span>
              <SeverityBadge severity={hs.riskTier} />
            </div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{hs.name}</div>
            <div style={{ display: 'flex', gap: 16, fontSize: 12 }}>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>5-Yr Demo Events</div>
                <div className="fg-mono" style={{ fontWeight: 700 }}>{hs.eventsLast5Years}</div>
              </div>
              <div>
                <div style={{ color: '#64748B', fontSize: 11 }}>Hist. Avg Depth</div>
                <div className="fg-mono" style={{ fontWeight: 700 }}>{hs.avgPeakDepthCm} cm</div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: '#CBD5E1' }}>
              <strong>Root Cause:</strong> {hs.primaryCause}
            </div>
            <div style={{ fontSize: 12, color: '#7DD3FC' }}>
              <strong>Mitigation:</strong> {hs.recommendedMitigation}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
