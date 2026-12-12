import React, { useEffect, useState } from 'react';
import {
  Compass,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

const SUPPORT_BADGE: Record<string, { bg: string; color: string }> = {
  IMPLEMENTED: { bg: '#ECFDF5', color: '#047857' },
  PARTIAL: { bg: '#FFFBEB', color: '#B45309' },
  METADATA_ONLY: { bg: '#E0F2FE', color: '#0369A1' },
  DEFERRED: { bg: '#F1F5F9', color: '#475569' },
};

const CONNECTION_BADGE: Record<string, { bg: string; color: string }> = {
  CONNECTED: { bg: '#ECFDF5', color: '#047857' },
  DEMO_ONLY: { bg: '#E0F2FE', color: '#0369A1' },
  DEGRADED: { bg: '#FFFBEB', color: '#B45309' },
  STALE: { bg: '#FFFBEB', color: '#B45309' },
  NOT_CONNECTED: { bg: '#F1F5F9', color: '#475569' },
  ERROR: { bg: '#FEF2F2', color: '#B91C1C' },
};

export function InteroperabilityView({
  store,
  onToast,
}: {
  store: FloodGuardStoreSnapshot;
  onToast: (msg: string, isError?: boolean) => void;
}) {
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [coordLon, setCoordLon] = useState('77.6791');
  const [coordLat, setCoordLat] = useState('12.9275');
  const [transformOut, setTransformOut] = useState<string | null>(null);
  const [previewJson, setPreviewJson] = useState<string>('');
  const [previewTitle, setPreviewTitle] = useState<string>('Standards Exchange Preview');
  const [geoJsonInput, setGeoJsonInput] = useState<string>(
    JSON.stringify(
      {
        type: 'FeatureCollection',
        crs: { type: 'name', properties: { name: 'EPSG:32643' } },
        features: [
          {
            type: 'Feature',
            id: 'demo-utm-bellandur-01',
            geometry: { type: 'Point', coordinates: [790500.0, 1430600.0] },
            properties: {
              name: 'Synthetic Bellandur Drain Benchmark (UTM 43N)',
              feature_type: 'drainage_node',
            },
          },
        ],
      },
      null,
      2
    )
  );

  const loadOverview = async () => {
    if (!authorityClient.getInteroperabilityOverview) return;
    setLoading(true);
    try {
      const res = await authorityClient.getInteroperabilityOverview();
      setOverview(res);
    } catch {
      setOverview(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, [store.lastUpdatedAt]);

  const handleTransform = async () => {
    if (!authorityClient.transformCoordinates) return;
    try {
      const res = await authorityClient.transformCoordinates(
        Number(coordLon),
        Number(coordLat),
        'EPSG:4326',
        'EPSG:32643'
      );
      setTransformOut(
        `WGS84 [${res.wgs84_lon_lat.join(', ')}] -> EPSG:32643 (UTM 43N) [${res.transformed_xy.join(' m, ')} m]`
      );
    } catch (err: any) {
      onToast(err?.message || 'CRS transformation rejected', true);
    }
  };

  const handleImportGeoJson = async () => {
    if (!authorityClient.importGeoJsonDataset) return;
    try {
      const parsed = JSON.parse(geoJsonInput);
      const res = await authorityClient.importGeoJsonDataset({
        dataset_key: 'demo_bengaluru_utm43n_import',
        dataset_name: 'Operator Console Vector Import',
        source_owner: 'Authority Console Sandbox',
        source_classification: 'simulated_demo',
        licence: 'CC BY 4.0 (Synthetic Sandbox Fixture)',
        declared_crs: parsed?.crs?.properties?.name || 'EPSG:32643',
        geojson: parsed,
      });
      onToast(
        `Imported ${res.records_accepted} feature(s) (${res.records_rejected} rejected) [${res.original_crs} -> EPSG:4326]`
      );
      void loadOverview();
    } catch (err: any) {
      onToast(err?.message || 'GeoJSON import validation failed', true);
    }
  };

  const handlePreview = async (kind: 'geojson' | 'cap' | 'stac' | 'sensorthings' | 'wms') => {
    try {
      let data: any;
      if (kind === 'geojson' && authorityClient.exportGeoJsonCollection) {
        setPreviewTitle('RFC 7946 GeoJSON — flood_incidents_public (Approximate Coords Only)');
        data = await authorityClient.exportGeoJsonCollection('flood_incidents_public', 'EPSG:4326');
      } else if (kind === 'cap' && authorityClient.previewCapAlert) {
        setPreviewTitle('OASIS CAP v1.2 Alert Envelope (Internal Test/Exercise Scope)');
        data = await authorityClient.previewCapAlert(store.incidents[0]?.id, 'json');
      } else if (kind === 'stac' && authorityClient.getStacCatalog) {
        setPreviewTitle('STAC 1.0.0 Bengaluru Earth Observation Metadata Catalog');
        data = await authorityClient.getStacCatalog();
      } else if (kind === 'sensorthings' && authorityClient.getSensorThingsObservations) {
        setPreviewTitle('OGC SensorThings API v1.1 Observations Feed');
        data = await authorityClient.getSensorThingsObservations();
      } else if (kind === 'wms' && authorityClient.getOwsCapabilities) {
        setPreviewTitle('OGC WMS 1.3.0 GetCapabilities Metadata Descriptor');
        data = await authorityClient.getOwsCapabilities('WMS');
      }
      if (data) setPreviewJson(JSON.stringify(data, null, 2));
    } catch (err: any) {
      onToast(err?.message || 'Failed to inspect standards payload', true);
    }
  };

  const standards = overview?.standards ?? [];
  const adapters = overview?.adapter_summary ?? store.dataSources.map((d) => ({
    code: d.code,
    name: d.name,
    provider: d.provider,
    connection_state: d.connectionState,
    last_successful_sync_at: d.lastSuccessfulSyncAt,
    data_freshness: d.dataFreshness,
    licence: d.licence,
    coverage_area: d.coverageNote,
  }));
  const exchanges = overview?.recent_exchanges ?? [];
  const crsPolicy = overview?.crs_policy;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header Banner */}
      <div className="fg-card" style={{ borderColor: '#BAE6FD' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Globe size={18} color="#0284C7" />
            <h2 style={{ margin: 0, fontSize: 18 }}>
              Global Geospatial Interoperability & Open Data Exchange (Phase 20)
            </h2>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {overview?.openapi_docs_path && (() => {
              const apiBase = authorityClient.getBaseUrl?.() || '';
              const docsHref = overview.openapi_docs_path.startsWith('http')
                ? overview.openapi_docs_path
                : `${apiBase}${overview.openapi_docs_path.startsWith('/') ? '' : '/'}${overview.openapi_docs_path}`;
              return (
                <a
                  href={docsHref}
                  target="_blank"
                  rel="noreferrer"
                  className="fg-btn fg-btn-secondary"
                  style={{ fontSize: 12, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <ExternalLink size={13} /> OpenAPI Docs
                </a>
              );
            })()}
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ fontSize: 12 }}
              onClick={() => void loadOverview()}
              disabled={loading}
            >
              <RefreshCw size={13} /> {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 13, color: '#475569' }}>
          Standards-based exchange gateway for government GIS, municipal sensors, STAC/COG satellite catalogs, GeoPackage (.gpkg),
          and OASIS CAP v1.2 alerts. Government systems remain <strong style={{ color: '#0F172A' }}>NOT_CONNECTED</strong> until
          institutional API credentials and datasets are lawfully authorized.
        </p>
      </div>

      {/* CRS Policy & Live Bengaluru UTM 43N Converter */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Compass size={16} color="#0284C7" />
          <h3 style={{ margin: 0, fontSize: 15 }}>Bengaluru Coordinate Reference System (CRS) Policy</h3>
        </div>
        <div style={{ fontSize: 12.5, color: '#334155', marginBottom: 10 }}>
          <strong>Interchange CRS:</strong> <span className="fg-mono" style={{ color: '#047857', fontWeight: 700 }}>EPSG:4326 / CRS84</span> [lon, lat] &nbsp;|&nbsp;{' '}
          <strong>Bengaluru Projected Metric CRS:</strong> <span className="fg-mono" style={{ color: '#0284C7', fontWeight: 700 }}>EPSG:32643</span> (WGS 84 / UTM Zone 43N, metres)
        </div>
        <div style={{ fontSize: 12, color: '#475569', marginBottom: 12 }}>
          {crsPolicy?.projected_crs_rationale ||
            'Bengaluru (77.35E–77.85E) lies cleanly inside UTM Zone 43N (72E–78E), keeping distance and flood-area scale distortion under 0.04% while preventing degree/metre mixing.'}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input
            className="fg-input"
            style={{ width: 130 }}
            aria-label="Longitude (EPSG:4326)"
            value={coordLon}
            onChange={(e) => setCoordLon(e.target.value)}
            placeholder="Lon (77.6791)"
          />
          <input
            className="fg-input"
            style={{ width: 130 }}
            aria-label="Latitude (EPSG:4326)"
            value={coordLat}
            onChange={(e) => setCoordLat(e.target.value)}
            placeholder="Lat (12.9275)"
          />
          <button type="button" className="fg-btn fg-btn-primary" style={{ fontSize: 12 }} onClick={() => void handleTransform()}>
            Convert EPSG:4326 -&gt; UTM 43N
          </button>
          {transformOut && (
            <span className="fg-mono" style={{ fontSize: 12, color: '#0369A1', fontWeight: 600 }}>
              {transformOut}
            </span>
          )}
        </div>
      </div>

      {/* Supported Standards Matrix */}
      <div className="fg-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <ShieldCheck size={16} color="#059669" />
          <h3 style={{ margin: 0, fontSize: 15 }}>Supported Standards &amp; Honest Conformance Status</h3>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Standard</th>
                <th>Version</th>
                <th>Domain</th>
                <th>Status</th>
                <th>Endpoint / Module &amp; Scope Disclosure</th>
              </tr>
            </thead>
            <tbody>
              {standards.map((s: any) => {
                const badge = SUPPORT_BADGE[s.support_level] ?? SUPPORT_BADGE.DEFERRED;
                return (
                  <tr key={s.code}>
                    <td style={{ fontWeight: 700 }}>{s.name}</td>
                    <td className="fg-mono">{s.version}</td>
                    <td>{s.domain}</td>
                    <td>
                      <span className="fg-badge" style={{ background: badge.bg, color: badge.color }}>
                        {s.support_level}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: '#475569' }}>
                      <div className="fg-mono" style={{ color: '#0F172A', marginBottom: 2, fontWeight: 600 }}>{s.endpoint_or_module}</div>
                      {s.conformance_claim_disclosure}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adapter Health Table */}
      <div className="fg-card">
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>External Adapter Connection Status &amp; Data Provenance</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="fg-table">
            <thead>
              <tr>
                <th>Adapter / Provider</th>
                <th>State</th>
                <th>Licence</th>
                <th>Freshness / Last Sync</th>
              </tr>
            </thead>
            <tbody>
              {adapters.map((a: any) => {
                const cbadge = CONNECTION_BADGE[a.connection_state] ?? CONNECTION_BADGE.NOT_CONNECTED;
                return (
                  <tr key={a.code || a.name}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{a.name}</div>
                      <div style={{ fontSize: 11.5, color: '#64748B' }}>{a.provider}</div>
                    </td>
                    <td>
                      <span className="fg-badge" style={{ background: cbadge.bg, color: cbadge.color }}>
                        {a.connection_state}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>{a.licence || 'Unspecified'}</td>
                    <td style={{ fontSize: 12, color: '#334155' }} className="fg-mono">
                      {a.last_successful_sync_at || a.data_freshness || 'Never synced'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Standards Exchange & Provenance History */}
      <div className="fg-grid-2">
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={16} color="#0284C7" />
            <h3 style={{ margin: 0, fontSize: 15 }}>GeoJSON / UTM 43N Validated Importer</h3>
          </div>
          <textarea
            className="fg-input fg-mono"
            rows={9}
            style={{ fontSize: 11.5 }}
            aria-label="GeoJSON FeatureCollection payload"
            value={geoJsonInput}
            onChange={(e) => setGeoJsonInput(e.target.value)}
          />
          <button type="button" className="fg-btn fg-btn-primary" style={{ alignSelf: 'flex-start', fontSize: 12 }} onClick={() => void handleImportGeoJson()}>
            Validate, Transform &amp; Import Features
          </button>
        </div>

        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileCode2 size={16} color="#059669" />
            <h3 style={{ margin: 0, fontSize: 15 }}>Standards Output Inspector</h3>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handlePreview('geojson')}>
              <Download size={12} /> GeoJSON
            </button>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handlePreview('cap')}>
              CAP v1.2 Alert
            </button>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handlePreview('stac')}>
              STAC Catalog
            </button>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handlePreview('sensorthings')}>
              SensorThings v1.1
            </button>
            <button type="button" className="fg-btn fg-btn-secondary" style={{ fontSize: 11.5 }} onClick={() => void handlePreview('wms')}>
              WMS Capabilities
            </button>
          </div>
          <div style={{ fontSize: 11.5, color: '#475569' }}>{previewTitle}</div>
          <pre
            className="fg-mono"
            style={{
              margin: 0,
              padding: 10,
              borderRadius: 10,
              background: '#F4F8FD',
              border: '1px solid #DCE6F2',
              color: '#0369A1',
              fontSize: 11,
              maxHeight: 200,
              overflow: 'auto',
            }}
          >
            {previewJson || 'Select a standard format above to inspect live sanitized output.'}
          </pre>
        </div>
      </div>

      {/* Exchange Ledger */}
      <div className="fg-card">
        <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Recent Data Exchange &amp; Validation Audit History</h3>
        {exchanges.length === 0 ? (
          <div style={{ fontSize: 12.5, color: '#94A3B8' }}>
            No Phase 20 interoperability imports or exports recorded yet in this database instance.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="fg-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Direction</th>
                  <th>Standard</th>
                  <th>Dataset Key</th>
                  <th>CRS (Src -&gt; Dest)</th>
                  <th>Validation</th>
                  <th>Accepted / Rejected</th>
                </tr>
              </thead>
              <tbody>
                {exchanges.map((x: any) => (
                  <tr key={x.id}>
                    <td className="fg-mono" style={{ fontSize: 11.5 }}>{x.imported_or_exported_at}</td>
                    <td style={{ textTransform: 'uppercase', fontWeight: 600 }}>{x.direction}</td>
                    <td className="fg-mono">{x.standard_name}</td>
                    <td>{x.dataset_key}</td>
                    <td className="fg-mono">{x.original_crs} -&gt; {x.target_crs}</td>
                    <td>{x.validation_status}</td>
                    <td className="fg-mono">{x.records_accepted} / {x.records_rejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
