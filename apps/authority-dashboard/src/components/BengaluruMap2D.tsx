import React, { useState } from 'react';
import {
  Box,
  CloudRain,
  Compass,
  Flame,
  Layers,
  Minus,
  Plus,
  RotateCcw,
  Truck,
  Waves,
} from 'lucide-react';
import type {
  HistoricalHotspot,
  Incident,
  ResponseTeam,
  Ward,
} from '@floodguard/shared';
import { getSeverityMeta, type SeverityLevel } from '@floodguard/design-system';
import { SeverityBadge, StatusBadge } from './Badges';

interface Props {
  incidents: Incident[];
  wards: Ward[];
  teams: ResponseTeam[];
  hotspots: HistoricalHotspot[];
  selectedIncidentId?: string;
  onSelectIncident: (incidentId: string) => void;
  onOpenIncidentDetail: (incidentId: string) => void;
  onSwitchTo3D?: () => void;
  height?: number;
  simulatedRainfallMmHr?: number;
}

export function BengaluruMap2D({
  incidents,
  wards,
  teams,
  hotspots,
  selectedIncidentId,
  onSelectIncident,
  onOpenIncidentDetail,
  onSwitchTo3D,
  height = 480,
  simulatedRainfallMmHr = 54,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [severityFilter, setSeverityFilter] = useState<SeverityLevel | 'all'>('all');
  const [layers, setLayers] = useState({
    swd: true,
    hotspots: true,
    teams: true,
    rainOverlay: true,
    wardLabels: true,
  });

  const visibleIncidents = incidents.filter((inc) =>
    severityFilter === 'all' ? true : inc.severity === severityFilter
  );

  const selectedIncident = incidents.find((i) => i.id === selectedIncidentId) ?? visibleIncidents[0];

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    setDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    setPan({
      x: Math.max(-220, Math.min(220, e.clientX - dragStart.x)),
      y: Math.max(-180, Math.min(180, e.clientY - dragStart.y)),
    });
  };

  const handlePointerUp = () => setDragging(false);

  return (
    <div
      style={{
        position: 'relative',
        background: '#061121',
        border: '1px solid #1E3252',
        borderRadius: 14,
        overflow: 'hidden',
        height,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top Map Control Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '10px 14px',
          background: 'rgba(9, 20, 38, 0.92)',
          borderBottom: '1px solid #1B2E4B',
          zIndex: 5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#22D3EE',
              background: 'rgba(6,182,212,0.12)',
              border: '1px solid rgba(6,182,212,0.35)',
              padding: '3px 8px',
              borderRadius: 6,
            }}
          >
            BENGALURU DEMO GIS • SYNTHETIC SCENARIO
          </span>
          <select
            aria-label="Filter map incidents by severity"
            className="fg-select"
            style={{ width: 'auto', padding: '5px 10px', fontSize: 12 }}
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as SeverityLevel | 'all')}
          >
            <option value="all">All Severities ({incidents.length})</option>
            <option value="critical">Critical Only</option>
            <option value="high">High Only</option>
            <option value="medium">Medium Only</option>
            <option value="low">Low Only</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`fg-btn ${layers.swd ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
            style={{ padding: '5px 9px', fontSize: 11 }}
            onClick={() => setLayers((l) => ({ ...l, swd: !l.swd }))}
          >
            <Waves size={13} /> Drains
          </button>
          <button
            type="button"
            className={`fg-btn ${layers.teams ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
            style={{ padding: '5px 9px', fontSize: 11 }}
            onClick={() => setLayers((l) => ({ ...l, teams: !l.teams }))}
          >
            <Truck size={13} /> Teams
          </button>
          <button
            type="button"
            className={`fg-btn ${layers.hotspots ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
            style={{ padding: '5px 9px', fontSize: 11 }}
            onClick={() => setLayers((l) => ({ ...l, hotspots: !l.hotspots }))}
          >
            <Flame size={13} /> Hotspots
          </button>
          <button
            type="button"
            className={`fg-btn ${layers.rainOverlay ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
            style={{ padding: '5px 9px', fontSize: 11 }}
            onClick={() => setLayers((l) => ({ ...l, rainOverlay: !l.rainOverlay }))}
          >
            <CloudRain size={13} /> Rain ({simulatedRainfallMmHr} mm/h)
          </button>
          {onSwitchTo3D && (
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              style={{ padding: '5px 10px', fontSize: 11 }}
              onClick={onSwitchTo3D}
            >
              <Box size={13} /> Switch to 3D Twin
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG Geospatial Canvas */}
      <div style={{ position: 'relative', flex: 1, overflow: 'hidden' }}>
        <svg
          viewBox="0 0 1000 860"
          style={{
            width: '100%',
            height: '100%',
            cursor: dragging ? 'grabbing' : 'grab',
            userSelect: 'none',
            background: '#061121',
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <pattern id="grid2d" width="50" height="50" patternUnits="userSpaceOnUse">
              <path d="M 50 0 L 0 0 0 50" fill="none" stroke="#0E203D" strokeWidth="1" />
            </pattern>
            <radialGradient id="rainZone1" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.32" />
              <stop offset="65%" stopColor="#0EA5E9" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="rainZone2" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g
            transform={`translate(${500 + pan.x}, ${430 + pan.y}) scale(${zoom}) translate(-500, -430)`}
          >
            <rect width="1000" height="860" fill="url(#grid2d)" />

            {/* Stylized Bengaluru Urban Boundary & Ring Road Geometry */}
            <ellipse
              cx="530"
              cy="465"
              rx="395"
              ry="345"
              fill="#09182F"
              stroke="#173054"
              strokeWidth="2"
              strokeDasharray="6 4"
            />

            {/* Outer Ring Road & Arterial Corridors */}
            <path
              d="M 465 195 C 620 190, 770 300, 815 470 C 845 590, 760 725, 585 750 C 420 770, 260 660, 250 480 C 242 330, 330 205, 465 195 Z"
              fill="none"
              stroke="#24426B"
              strokeWidth="4.5"
            />
            <path
              d="M 190 430 L 890 450 M 455 120 L 535 795 M 310 280 L 760 675"
              fill="none"
              stroke="#1B3559"
              strokeWidth="2.5"
            />

            {/* Major Bengaluru Lakes (Bellandur, Varthur, Hebbal, Ulsoor, Madiwala) */}
            <ellipse cx="735" cy="585" rx="46" ry="26" fill="#0B3B5E" stroke="#0EA5E9" strokeWidth="1.5" />
            <text x="735" y="589" textAnchor="middle" fill="#7DD3FC" fontSize="10" fontWeight="600">
              Bellandur Lake
            </text>

            <ellipse cx="875" cy="555" rx="32" ry="18" fill="#0B3B5E" stroke="#0EA5E9" strokeWidth="1.3" />
            <text x="875" y="559" textAnchor="middle" fill="#7DD3FC" fontSize="9">
              Varthur Lake
            </text>

            <ellipse cx="520" cy="680" rx="24" ry="15" fill="#0B3B5E" stroke="#0EA5E9" strokeWidth="1.2" />
            <text x="520" y="684" textAnchor="middle" fill="#7DD3FC" fontSize="8.5">
              Madiwala
            </text>

            <ellipse cx="445" cy="185" rx="26" ry="14" fill="#0B3B5E" stroke="#0EA5E9" strokeWidth="1.2" />
            <text x="445" y="189" textAnchor="middle" fill="#7DD3FC" fontSize="8.5">
              Hebbal Lake
            </text>

            {/* Stormwater Drain (Rajakaluve) Network */}
            {layers.swd && (
              <g stroke="#06B6D4" strokeWidth="2" strokeDasharray="5 4" opacity="0.72" fill="none">
                <path d="M 420 425 Q 485 520 550 615 T 735 585 L 875 555" />
                <path d="M 520 730 Q 565 710 610 745 T 740 640" />
                <path d="M 465 195 Q 545 310 625 440 T 735 585" />
              </g>
            )}

            {/* Simulated Rainfall Overlay */}
            {layers.rainOverlay && (
              <g style={{ pointerEvents: 'none' }}>
                <circle cx="655" cy="645" r="195" fill="url(#rainZone1)" />
                <circle cx="485" cy="220" r="115" fill="url(#rainZone2)" />
              </g>
            )}

            {/* Historical Flood Hotspots */}
            {layers.hotspots &&
              hotspots.map((hs) => (
                <g key={hs.id} transform={`translate(${hs.mapX}, ${hs.mapY})`}>
                  <circle
                    r="16"
                    fill="rgba(245, 158, 11, 0.1)"
                    stroke="#F59E0B"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                </g>
              ))}

            {/* Ward Labels */}
            {layers.wardLabels &&
              wards.map((w) => (
                <g key={w.id} transform={`translate(${w.mapX}, ${w.mapY})`}>
                  <circle r="3" fill="#475569" />
                  <text
                    y="-12"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {w.name.split('/')[0].trim()}
                  </text>
                </g>
              ))}

            {/* Response Teams */}
            {layers.teams &&
              teams.map((t) => (
                <g key={t.id} transform={`translate(${t.mapX}, ${t.mapY})`}>
                  <rect
                    x="-9"
                    y="-9"
                    width="18"
                    height="18"
                    rx="4"
                    fill={t.status === 'available' ? '#0D9488' : '#8B5CF6'}
                    stroke="#F8FAFC"
                    strokeWidth="1.2"
                  />
                  <text y="3.5" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="800">
                    T
                  </text>
                </g>
              ))}

            {/* Incident Markers */}
            {visibleIncidents.map((inc) => {
              const sev = getSeverityMeta(inc.severity);
              const isSelected = selectedIncident?.id === inc.id;
              return (
                <g
                  key={inc.id}
                  transform={`translate(${inc.mapX}, ${inc.mapY})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectIncident(inc.id);
                  }}
                  style={{ cursor: 'pointer' }}
                >
                  {(inc.severity === 'critical' || isSelected) && (
                    <circle
                      r={isSelected ? 24 : 18}
                      fill={sev.hex}
                      opacity={isSelected ? 0.28 : 0.16}
                    />
                  )}
                  <circle
                    r={isSelected ? 12 : 9.5}
                    fill={sev.hex}
                    stroke={isSelected ? '#FFFFFF' : '#061121'}
                    strokeWidth={isSelected ? 2.5 : 2}
                  />
                  <text
                    y="3.5"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="9"
                    fontWeight="800"
                  >
                    {inc.priorityScore.fpi}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Zoom Controls */}
        <div
          style={{
            position: 'absolute',
            top: 14,
            right: 14,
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
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(2)))}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            aria-label="Zoom out map"
            className="fg-btn fg-btn-secondary"
            style={{ padding: 7 }}
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.2).toFixed(2)))}
          >
            <Minus size={15} />
          </button>
          <button
            type="button"
            aria-label="Reset map view"
            className="fg-btn fg-btn-secondary"
            style={{ padding: 7 }}
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>

        {/* Map Legend */}
        <div
          style={{
            position: 'absolute',
            top: 14,
            left: 14,
            background: 'rgba(7, 16, 32, 0.9)',
            border: '1px solid #1E3252',
            borderRadius: 10,
            padding: '7px 11px',
            display: 'flex',
            gap: 10,
            flexWrap: 'wrap',
            fontSize: 11,
            color: '#CBD5E1',
            maxWidth: 'calc(100% - 70px)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9, background: '#EF4444' }} />
            Critical
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9, background: '#F97316' }} />
            High
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9, background: '#F59E0B' }} />
            Medium
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9, background: '#10B981' }} />
            Low
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Layers size={12} color="#06B6D4" /> Rajakaluve SWD
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Compass size={12} color="#8B5CF6" /> Team Unit (T)
          </span>
        </div>

        {/* Selected Incident Overlay Card */}
        {selectedIncident && (
          <div
            style={{
              position: 'absolute',
              bottom: 14,
              right: 14,
              width: 310,
              maxWidth: 'calc(100% - 28px)',
              background: 'rgba(11, 21, 40, 0.96)',
              border: '1px solid #29436B',
              borderRadius: 12,
              padding: 14,
              boxShadow: '0 14px 36px rgba(0,0,0,0.6)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700 }}>
                {selectedIncident.id}
              </span>
              <span className="fg-mono" style={{ fontSize: 11, color: '#CBD5E1' }}>
                FPI {selectedIncident.priorityScore.fpi}/100
              </span>
            </div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
              {selectedIncident.title}
            </div>
            <div style={{ fontSize: 12, color: '#94A3B8', marginBottom: 10 }}>
              {selectedIncident.wardName} • {selectedIncident.linkedReportIds.length} report(s)
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
              <SeverityBadge severity={selectedIncident.severity} />
              <StatusBadge status={selectedIncident.status} />
            </div>
            <button
              type="button"
              className="fg-btn fg-btn-primary"
              style={{ width: '100%', padding: '7px 12px', fontSize: 12 }}
              onClick={() => onOpenIncidentDetail(selectedIncident.id)}
            >
              Inspect & Manage Incident
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
