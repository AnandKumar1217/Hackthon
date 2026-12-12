import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  ArrowRight,
  CloudRain,
  Compass,
  Flame,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-react';
import type {
  HistoricalHotspot,
  Incident,
  ResponseTeam,
  Ward,
} from '@floodguard/shared';
import type { SeverityLevel } from '@floodguard/design-system';
import { authorityClient } from '../services/client';
import { HonestyTag, SeverityBadge, StatusBadge, formatRelativeTime } from './Badges';

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const BENGALURU_CENTER: [number, number] = [12.9352, 77.6245];
const DEFAULT_ZOOM = 12;

function getAuthorityPinSymbol(inc: Incident): { label: string; svg: string } {
  const txt = `${inc.title ?? ''} ${inc.summary ?? ''} ${inc.addressLabel ?? ''}`.toLowerCase();
  if (/\b(accident|collision|crash|pile[\s-]?up|wreck|injured|vehicle collision)\b/.test(txt)) {
    return {
      label: 'Accident',
      svg: '<svg width="14" height="14" viewBox="0 0 24 24"><path d="M6.5 11.5l1.6-3.2h6.8l1.6 3.2M4.5 11.5h15a1.5 1.5 0 0 1 1.5 1.5v3.2H3V13a1.5 1.5 0 0 1 1.5-1.5z" fill="#fff"/><path d="M17.5 6.5l2-1.5M18.5 8.5l2.5-.5" stroke="#FDE047" stroke-width="2" stroke-linecap="round"/></svg>',
    };
  }
  switch (inc.category) {
    case 'underpass_submersion':
      return {
        label: 'Underpass',
        svg: '<svg width="14" height="14" viewBox="0 0 24 24"><path d="M4 7h16M5 7v8h2.5v-3.5a4.5 4.5 0 0 1 9 0V15H19V7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M3 18.5c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>',
      };
    case 'drain_overflow':
      return {
        label: 'Drain Overflow',
        svg: '<svg width="14" height="14" viewBox="0 0 24 24"><rect x="5" y="14" width="14" height="5" rx="1.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 13V5M7 9.5C7 6.5 9.5 5 11.5 5M17 9.5C17 6.5 14.5 5 12.5 5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
      };
    case 'basement_flooding':
      return {
        label: 'Building Flood',
        svg: '<svg width="14" height="14" viewBox="0 0 24 24"><path d="M4 11l8-6.5L20 11v5H4v-5z" fill="#fff"/><path d="M3 19c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/></svg>',
      };
    case 'tree_fall_flooding':
      return {
        label: 'Tree / Hazard',
        svg: '<svg width="14" height="14" viewBox="0 0 24 24"><path d="M12 4.5L3.8 18.5h16.4L12 4.5z" fill="none" stroke="#fff" stroke-width="2.1" stroke-linejoin="round"/><path d="M12 10v4" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="16.2" r="1.2" fill="#fff"/></svg>',
      };
    default:
      return {
        label: inc.category === 'lake_swd_breach' ? 'Lake Breach' : 'Flood Water',
        svg: '<svg width="14" height="14" viewBox="0 0 24 24"><path d="M3 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M4 18c2-1.5 3.5-1.5 5 0s3.5 1.5 5 0 3.5-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/></svg>',
      };
  }
}

// Vite worker setup for MapLibre GL inside Leaflet
if (typeof window !== 'undefined' && typeof setWorkerUrl === 'function') {
  setWorkerUrl(workerUrl);
}

interface Props {
  incidents: Incident[];
  wards: Ward[];
  teams: ResponseTeam[];
  hotspots: HistoricalHotspot[];
  selectedIncidentId?: string;
  onSelectIncident: (incidentId: string) => void;
  onOpenIncidentDetail: (incidentId: string) => void;
  height?: number;
  simulatedRainfallMmHr?: number;
  selectedScenarioId?: string;
  showRightInspector?: boolean;
  compactToolbar?: boolean;
}

export function BengaluruMap2D({
  incidents,
  wards,
  teams,
  hotspots,
  selectedIncidentId,
  onSelectIncident,
  onOpenIncidentDetail,
  height = 480,
  simulatedRainfallMmHr = 54,
  selectedScenarioId,
  showRightInspector = false,
  compactToolbar = false,
}: Props) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectIncidentRef = useRef(onSelectIncident);
  onSelectIncidentRef.current = onSelectIncident;

  const [tileNotice, setTileNotice] = useState<string | null>(null);
  const [locationQuery, setLocationQuery] = useState('');
  const [wardFilter, setWardFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | 'all'>('all');
  const [showLayerMenu, setShowLayerMenu] = useState(false);

  const [localLayers, setLocalLayers] = useState({
    verified: true,
    unverified: true,
    criticalOnlyPulse: true,
    roadCautions: true,
    wardBoundaries: true,
    hotspots: true,
    forecast: false,
    teams: true,
  });

  const layers = {
    ...localLayers,
    scenarioWater: true,
  };

  const toggleLayer = (key: keyof typeof localLayers) => {
    setLocalLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const [layerCatalog, setLayerCatalog] = useState<any[]>([]);
  const [scenarioZones, setScenarioZones] = useState<any[]>([]);
  const [roadCautionsData, setRoadCautionsData] = useState<any>(null);
  const [forecastData, setForecastData] = useState<any>(null);

  useEffect(() => {
    void authorityClient.getMapLayers().then((res) => {
      if (res?.layers) setLayerCatalog(res.layers);
    }).catch(() => { });
    void authorityClient.getSimulationScenarios().then((scns) => {
      const target =
        scns.find((s) => s.id === selectedScenarioId) ??
        scns.find((s) => s.latest_result) ??
        scns[0];
      setScenarioZones(target?.latest_result?.accumulated_zones ?? []);
    }).catch(() => { });
    void authorityClient.getLiveRoadAccessibility?.().then(setRoadCautionsData).catch(() => { });
    void authorityClient.getWeatherForecast().then(setForecastData).catch(() => { });
  }, [incidents.length, selectedScenarioId]);

  const visibleIncidents = useMemo(() => {
    const q = locationQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (inc.status === 'resolved' || inc.status === 'closed' || inc.status === 'rejected') return false;
      if (wardFilter !== 'all' && inc.wardId !== wardFilter) return false;
      if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
      const isUnverified = inc.status === 'unverified' || inc.status === 'acknowledged';
      if (isUnverified && !layers.unverified) return false;
      if (!isUnverified && !layers.verified) return false;
      if (
        q &&
        !inc.wardName.toLowerCase().includes(q) &&
        !inc.addressLabel.toLowerCase().includes(q) &&
        !inc.title.toLowerCase().includes(q) &&
        !(inc.referenceCode ?? inc.id).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [incidents, wardFilter, severityFilter, locationQuery, layers.unverified, layers.verified]);

  const selectedIncident =
    visibleIncidents.find((i) => i.id === selectedIncidentId) ?? visibleIncidents[0];

  const hasForecast = (forecastData?.forecasts ?? []).length > 0;
  const activeRoadCount = roadCautionsData?.impacted_count ?? 0;

  // Initialize Leaflet + MapLibre GL base layer once
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapInstanceRef.current) return;

    const map = L.map(el, {
      center: BENGALURU_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: true,
    });

    try {
      const glLayer = maplibreGL({
        style: LIBERTY_STYLE_URL,
      }).addTo(map);
      const glMap = glLayer.getMaplibreMap?.();
      glMap?.on?.('error', () => {
        setTileNotice('Liberty vector basemap unavailable; showing operational overlays.');
      });
    } catch {
      setTileNotice('WebGL unavailable in this browser; showing operational overlays.');
    }

    const overlays = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    overlayGroupRef.current = overlays;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      overlayGroupRef.current = null;
    };
  }, []);

  // Re-sync height changes if container resizes
  useEffect(() => {
    const timer = setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 60);
    return () => clearTimeout(timer);
  }, [height, showRightInspector]);

  // Render dynamic operational Leaflet overlays whenever filters/layers/data update
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (layers.forecast && hasForecast) {
      L.circle([12.9279, 77.648], {
        radius: 2600,
        color: '#06B6D4',
        weight: 1,
        opacity: 0.35,
        fillColor: '#06B6D4',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(group);
    }

    const wardById = new globalThis.Map(wards.map((w) => [w.id, w]));
    const fallbackWard = wards[0];
    const toLatLng = (
      item: { mapX: number; mapY: number },
      wardId?: string,
    ): [number, number] | null => {
      const w = (wardId ? wardById.get(wardId) : undefined) ?? fallbackWard;
      if (!w) return null;
      return [
        w.centerLat + (w.mapY - item.mapY) * 0.00025,
        w.centerLng + (item.mapX - w.mapX) * 0.00025,
      ];
    };

    if (layers.scenarioWater) {
      scenarioZones.forEach((z) => {
        const w = wardById.get(z.ward_id);
        const lat = Number(z.lat ?? w?.centerLat);
        const lng = Number(z.lng ?? w?.centerLng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        L.circle([lat, lng], {
          radius: Math.max(180, Number(z.estimated_spread_radius_m ?? 320)),
          color: '#0066E8',
          weight: 1.5,
          dashArray: '5 4',
          fillColor: '#3B82F6',
          fillOpacity: 0.16,
          interactive: false,
        }).addTo(group);
      });
    }

    if (layers.wardBoundaries) {
      wards.forEach((w) => {
        L.circle([w.centerLat, w.centerLng], {
          radius: 900,
          color: '#0066E8',
          weight: 1.2,
          opacity: 0.35,
          dashArray: '4 4',
          fill: false,
          interactive: false,
        }).addTo(group);

        const shortName = w.name.split('/')[0].trim();
        L.marker([w.centerLat, w.centerLng], {
          interactive: false,
          icon: L.divIcon({
            className: 'fg-leaflet-pin-wrap',
            html: `<div class="fg-ward-chip-label">${shortName}</div>`,
            iconSize: [120, 22],
            iconAnchor: [60, 26],
          }),
        }).addTo(group);
      });
    }

    if (layers.hotspots) {
      hotspots.forEach((hs) => {
        const pos = toLatLng(hs, hs.wardId);
        if (!pos) return;
        L.circle(pos, {
          radius: 320,
          color: '#F59E0B',
          weight: 1.5,
          dashArray: '4 3',
          fillColor: '#F59E0B',
          fillOpacity: 0.14,
        })
          .bindTooltip(`Historical Hotspot: ${hs.name}`, { direction: 'top' })
          .addTo(group);
      });
    }

    if (layers.roadCautions) {
      (roadCautionsData?.corridors ?? []).forEach((c: any) => {
        if (
          c?.condition_status &&
          c.condition_status !== 'NO_CURRENT_EVIDENCE_UNVERIFIED' &&
          Number.isFinite(c.lat) &&
          Number.isFinite(c.lng)
        ) {
          L.circle([c.lat, c.lng], {
            radius: 260,
            color: '#F59E0B',
            weight: 2,
            dashArray: '6 4',
            fillColor: '#F59E0B',
            fillOpacity: 0.12,
          })
            .bindTooltip(`Road Caution: ${c.corridor_name}`, { direction: 'top' })
            .addTo(group);
        }
      });
    }

    if (layers.teams) {
      teams.forEach((t) => {
        const pos = toLatLng(t, t.baseWardId);
        if (!pos) return;
        const bg = t.status === 'available' ? '#10B981' : '#0066E8';
        L.marker(pos, {
          icon: L.divIcon({
            className: 'fg-leaflet-pin-wrap',
            html: `<div style="width:20px;height:20px;border-radius:6px;background:${bg};border:2px solid #FFFFFF;color:#FFFFFF;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(15,23,42,0.35);">T</div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10],
          }),
        })
          .bindTooltip(`${t.name} (${t.status})`, { direction: 'top' })
          .addTo(group);
      });
    }

    visibleIncidents.forEach((inc) => {
      const isDanger = inc.severity === 'critical' || inc.severity === 'high';
      const isWatch = inc.severity === 'medium';
      const pinColor = isDanger ? '#EF4444' : isWatch ? '#F59E0B' : '#10B981';
      const riskLabel = isDanger ? 'Danger' : isWatch ? 'Watch' : 'Low';
      const sym = getAuthorityPinSymbol(inc);
      const isSelected = selectedIncident?.id === inc.id;
      const isPulsing = isDanger && layers.criticalOnlyPulse;
      const isUnverified = inc.status === 'unverified' || inc.status === 'acknowledged';
      const size = isSelected ? 32 : 26;
      const borderStyle = isUnverified ? 'dashed #FCD34D' : 'solid #FFFFFF';

      const marker = L.marker([inc.lat, inc.lng], {
        zIndexOffset: isSelected ? 900 : isDanger ? 500 : 200,
        icon: L.divIcon({
          className: 'fg-leaflet-pin-wrap',
          html: `<div class="fg-leaflet-pin-core" style="width:${size}px;height:${size}px;background:${pinColor};border:${isSelected ? 3 : 2}px ${borderStyle};display:flex;align-items:center;justify-content:center;">
            ${isPulsing ? '<span class="fg-leaflet-pulse-ring"></span>' : ''}
            ${sym.svg}
          </div>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      });

      marker.bindTooltip(`${sym.label} (${riskLabel}) · FPI ${inc.priorityScore.fpi} · ${inc.title}`, {
        direction: 'top',
      });
      marker.on('click', () => {
        onSelectIncidentRef.current(inc.id);
      });
      marker.addTo(group);
    });
  }, [
    visibleIncidents,
    selectedIncident?.id,
    wards,
    hotspots,
    teams,
    scenarioZones,
    roadCautionsData,
    hasForecast,
    layers.criticalOnlyPulse,
    layers.forecast,
    layers.hotspots,
    layers.roadCautions,
    layers.scenarioWater,
    layers.teams,
    layers.wardBoundaries,
  ]);

  const resetMapView = () => {
    setLocationQuery('');
    setWardFilter('all');
    setSeverityFilter('all');
    mapInstanceRef.current?.setView(BENGALURU_CENTER, DEFAULT_ZOOM, { animate: true });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Clean Map Controls Bar (hidden when compactToolbar=true on Overview) */}
      {!compactToolbar && (
        <div
          className="fg-card"
          style={{
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
            <div style={{ position: 'relative', minWidth: 200 }}>
              <Search size={14} color="#64748B" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                aria-label="Search map location or incident"
                className="fg-input"
                style={{ paddingLeft: 32, paddingTop: 7, paddingBottom: 7, fontSize: 13 }}
                value={locationQuery}
                onChange={(e) => setLocationQuery(e.target.value)}
                placeholder="Search street or ward..."
              />
            </div>

            <div className="fg-tab-bar" role="group" aria-label="Filter map by risk level">
              {(
                [
                  ['all', 'All'],
                  ['critical', 'Danger'],
                  ['medium', 'Watch'],
                  ['low', 'Low'],
                ] as const
              ).map(([sevId, label]) => (
                <button
                  key={sevId}
                  type="button"
                  className={`fg-tab-btn ${severityFilter === sevId ? 'active' : ''}`}
                  style={{ padding: '5px 11px', fontSize: 12.5 }}
                  onClick={() => setSeverityFilter(sevId)}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter map by ward"
              className="fg-select"
              style={{ width: 'auto', padding: '7px 10px', fontSize: 12.5 }}
              value={wardFilter}
              onChange={(e) => {
                const id = e.target.value;
                setWardFilter(id);
                const w = wards.find((item) => item.id === id);
                if (w) {
                  mapInstanceRef.current?.flyTo([w.centerLat, w.centerLng], 13, { duration: 0.55 });
                } else {
                  mapInstanceRef.current?.setView(BENGALURU_CENTER, DEFAULT_ZOOM, { animate: true });
                }
              }}
            >
              <option value="all">All Wards</option>
              {wards.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name.split('/')[0].trim()}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', position: 'relative' }}>
            <button
              type="button"
              className={`fg-btn ${showLayerMenu ? 'fg-btn-primary' : 'fg-btn-secondary'}`}
              style={{ padding: '7px 11px', fontSize: 12.5 }}
              onClick={() => setShowLayerMenu((v) => !v)}
            >
              <Layers size={14} /> Layers
            </button>
            <button
              type="button"
              className="fg-btn fg-btn-secondary"
              style={{ padding: '7px 11px', fontSize: 12.5 }}
              onClick={resetMapView}
            >
              <RotateCcw size={13} /> Reset
            </button>

            {showLayerMenu && (
              <div
                role="region"
                aria-label="Map layer selector"
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 8px)',
                  right: 0,
                  width: 270,
                  background: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  borderRadius: 12,
                  boxShadow: '0 16px 36px -8px rgba(15, 23, 42, 0.16)',
                  padding: 14,
                  zIndex: 1000,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                  fontSize: 12.5,
                }}
              >
                <div style={{ fontWeight: 700, color: '#0F172A', marginBottom: 2 }}>
                  Map Layer Visibility
                </div>
                {(
                  [
                    ['verified', 'Verified Incidents'],
                    ['unverified', 'Unverified Reports'],
                    ['criticalOnlyPulse', 'Danger Pulse Rings'],
                    ['roadCautions', `Road Cautions (${activeRoadCount} active)`],
                    ['wardBoundaries', 'Ward Boundaries & Labels'],
                    ['hotspots', 'Historical Hotspots (Archival)'],
                    ['forecast', hasForecast ? 'Weather Forecast Overlay' : 'Forecast (Unavailable)'],
                    ['teams', 'Response Teams (Roster Loc)'],
                  ] as Array<[keyof typeof localLayers, string]>
                ).map(([key, label]) => (
                  <label
                    key={key}
                    style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#334155' }}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(layers[key as keyof typeof layers])}
                      onChange={() => toggleLayer(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Canvas + Optional Right Inspector Panel */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: showRightInspector ? 'minmax(0, 1fr) 330px' : '1fr',
          gap: 16,
          alignItems: 'stretch',
        }}
      >
        <div
          className="fg-card"
          style={{
            position: 'relative',
            background: '#EAF1F8',
            border: '1px solid #CBD5E1',
            borderRadius: 16,
            overflow: 'hidden',
            padding: 0,
            height,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
            <div
              ref={mapContainerRef}
              aria-label="Bengaluru 2D Leaflet and MapLibre map"
              style={{ width: '100%', height: '100%' }}
            />

            {tileNotice && (
              <div
                style={{
                  position: 'absolute',
                  top: 12,
                  left: 12,
                  zIndex: 500,
                  background: 'rgba(255, 255, 255, 0.94)',
                  border: '1px solid #CBD5E1',
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontSize: 11.5,
                  color: '#334155',
                }}
              >
                {tileNotice}
              </div>
            )}

            {/* Zoom In/Out Overlay */}
            <div
              style={{
                position: 'absolute',
                top: 12,
                right: 12,
                zIndex: 500,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <button
                type="button"
                aria-label="Zoom in map"
                className="fg-btn fg-btn-secondary"
                style={{ padding: 7 }}
                onClick={() => mapInstanceRef.current?.zoomIn()}
              >
                <Plus size={15} />
              </button>
              <button
                type="button"
                aria-label="Zoom out map"
                className="fg-btn fg-btn-secondary"
                style={{ padding: 7 }}
                onClick={() => mapInstanceRef.current?.zoomOut()}
              >
                <Minus size={15} />
              </button>
            </div>

            {/* Compact Floating Preview Card when Right Inspector is hidden (Overview Preview) */}
            {!showRightInspector && selectedIncident && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 12,
                  right: 12,
                  zIndex: 500,
                  width: 300,
                  maxWidth: 'calc(100% - 24px)',
                  background: 'rgba(255, 255, 255, 0.96)',
                  backdropFilter: 'blur(12px)',
                  border: '1px solid #BFDBFE',
                  borderRadius: 14,
                  padding: 14,
                  boxShadow: '0 12px 28px -8px rgba(15, 23, 42, 0.18)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 4 }}>
                  <span className="fg-mono" style={{ color: '#0066E8', fontWeight: 700 }}>
                    {selectedIncident.referenceCode || selectedIncident.id}
                  </span>
                  <span className="fg-mono" style={{ color: '#64748B', fontWeight: 700 }}>
                    FPI {selectedIncident.priorityScore.fpi}/100
                  </span>
                </div>
                <div style={{ fontWeight: 700, fontSize: 14, color: '#0F172A', marginBottom: 8 }}>
                  {selectedIncident.wardName.split('/')[0].trim()} — {selectedIncident.title}
                </div>
                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  style={{ width: '100%', padding: '8px 12px', fontSize: 12.5 }}
                  onClick={() => onOpenIncidentDetail(selectedIncident.id)}
                >
                  Open Incident Detail
                </button>
              </div>
            )}
          </div>

          {/* Bottom Map Legend & Data Freshness Strip */}
          <div
            style={{
              background: '#FFFFFF',
              borderTop: '1px solid #E2E8F0',
              padding: '10px 14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
              fontSize: 12,
              color: '#475569',
            }}
          >
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#B91C1C' }}>
                <span style={{ width: 9, height: 9, borderRadius: 9, background: '#EF4444' }} />
                Danger
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#B45309' }}>
                <span style={{ width: 9, height: 9, borderRadius: 9, background: '#F59E0B' }} />
                Watch
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#047857' }}>
                <span style={{ width: 9, height: 9, borderRadius: 9, background: '#10B981' }} />
                Low
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#64748B' }}>
                <Flame size={12} color="#F59E0B" /> Historical
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#64748B' }}>
                <Compass size={12} color="#0066E8" /> Team
              </span>
            </div>
            <div className="fg-mono" style={{ fontSize: 11, color: '#64748B' }}>
              Layers: {layerCatalog.filter((l) => l.status === 'CONNECTED' || l.status === 'AVAILABLE').length || 0}/
              {layerCatalog.length || '—'} open • Rain: {simulatedRainfallMmHr} mm/h (Demo)
            </div>
          </div>
        </div>

        {/* Screen 04 Right Inspector Panel */}
        {showRightInspector && (
          <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0066E8' }}>
                SELECTED FLOOD REPORT
              </div>
              <h3 style={{ margin: '3px 0 0', fontSize: 18 }}>Place Details</h3>
            </div>

            {selectedIncident ? (
              <>
                <div className="fg-well" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ fontWeight: 700, fontSize: 15.5, color: '#0F172A' }}>
                    {selectedIncident.title}
                  </div>
                  <div style={{ fontSize: 13, color: '#64748B' }}>
                    {selectedIncident.addressLabel} • {selectedIncident.wardName.split('/')[0].trim()}
                  </div>
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    <SeverityBadge severity={selectedIncident.severity} />
                    <StatusBadge status={selectedIncident.status} />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12.5 }}>
                  <div className="fg-well">
                    <div style={{ color: '#64748B', fontSize: 11.5 }}>People Reporting</div>
                    <div className="fg-mono" style={{ fontWeight: 800, fontSize: 16, color: '#0066E8', marginTop: 2 }}>
                      {selectedIncident.linkedReportIds.length} report(s)
                    </div>
                  </div>
                  <div className="fg-well">
                    <div style={{ color: '#64748B', fontSize: 11.5 }}>Updated</div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: '#0F172A', marginTop: 3 }}>
                      {formatRelativeTime(selectedIncident.updatedAt)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className="fg-btn fg-btn-primary"
                  onClick={() => onOpenIncidentDetail(selectedIncident.id)}
                >
                  Open Full Review <ArrowRight size={15} />
                </button>
              </>
            ) : (
              <div style={{ fontSize: 13.5, color: '#64748B', padding: '18px 0' }}>
                Select a pin on the map to inspect details.
              </div>
            )}

            <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '4px 0' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#334155' }}>
                Data Status
              </div>
              <HonestyTag type="SIMULATED_DATA" label="Demo + Live Citizen Sync" />
              <HonestyTag type="HISTORICAL_SUSCEPTIBILITY_ONLY" label="Yellow Zones: Past History Only" />
              <HonestyTag type="NOT_CONNECTED" label="CCTV / Drain Sensors: Offline" />
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748B', marginTop: 2 }}>
                <CloudRain size={13} />
                <span>{activeRoadCount} road caution corridor(s)</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#64748B' }}>
                <Truck size={13} />
                <span>Team pins show base station only</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
