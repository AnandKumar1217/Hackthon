import React, { Component, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { CloudRain, Layers, Map as MapIcon, Play, Pause, AlertTriangle } from 'lucide-react';
import type { Incident } from '@floodguard/shared';
import { getSeverityMeta } from '@floodguard/design-system';
import { SeverityBadge, StatusBadge } from './Badges';

interface Props {
  incidents: Incident[];
  selectedIncidentId?: string;
  onSelectIncident: (id: string) => void;
  onOpenIncidentDetail: (id: string) => void;
  onSwitchTo2D: () => void;
}

class WebGLErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            height: 460,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            background: '#081326',
            color: '#94A3B8',
            padding: 24,
            textAlign: 'center',
          }}
        >
          <AlertTriangle size={28} color="#F59E0B" />
          <div style={{ fontWeight: 700, color: '#F1F5F9' }}>
            3D WebGL Context Unavailable in This Browser Environment
          </div>
          <div style={{ fontSize: 12 }}>{this.state.message}</div>
        </div>
      );
    }
    return this.props.children;
  }
}

function mapToWorld(mapX: number, mapY: number): [number, number] {
  const x = ((mapX - 500) / 500) * 14;
  const z = ((mapY - 430) / 430) * 12;
  return [x, z];
}

function terrainHeightAt(x: number, z: number): number {
  // Higher northwest ridge (Malleshwaram/Hebbal), sloping down to Bellandur-Varthur valley (southeast)
  const ridge = Math.max(0, (-x * 0.08 - z * 0.09 + 0.9) * 0.65);
  const valleyDip = Math.exp(-((x - 5.5) ** 2 + (z - 3.5) ** 2) / 14) * 0.45;
  return Math.max(0.08, 0.35 + ridge - valleyDip);
}

function TerrainMesh() {
  const geometry = useMemo(() => {
    const geom = new THREE.PlaneGeometry(30, 26, 48, 42);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = terrainHeightAt(x, z);
      pos.setY(i, h);

      // Subtle elevation-inspired bathymetry coloring
      const t = Math.min(1, Math.max(0, h / 1.4));
      colors[i * 3] = 0.05 + t * 0.09;
      colors[i * 3 + 1] = 0.11 + t * 0.14;
      colors[i * 3 + 2] = 0.22 + t * 0.14;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    return geom;
  }, []);

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.85} metalness={0.12} />
    </mesh>
  );
}

function UrbanBlocksAndRoads() {
  const buildings = useMemo(() => {
    const items: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; accent: boolean }> = [];
    // Deterministic lightweight procedural Bengaluru clusters around Koramangala, Bellandur, Indiranagar, CBD
    const clusters = [
      { cx: 5.5, cz: 3.8, count: 16 }, // Bellandur ORR tech corridor
      { cx: 1.2, cz: 3.2, count: 14 }, // Koramangala
      { cx: -2.2, cz: -0.2, count: 14 }, // CBD / KR Circle
      { cx: 3.0, cz: 0.2, count: 12 }, // Indiranagar
      { cx: 0.5, cz: 6.4, count: 12 }, // Silk Board / HSR
      { cx: -1.0, cz: -5.2, count: 10 }, // Hebbal / Manyata
    ];

    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (const c of clusters) {
      for (let i = 0; i < c.count; i++) {
        const bx = c.cx + (rand() - 0.5) * 4.4;
        const bz = c.cz + (rand() - 0.5) * 3.6;
        const baseY = terrainHeightAt(bx, bz);
        const h = 0.35 + rand() * 1.15;
        items.push({
          x: bx,
          y: baseY + h / 2,
          z: bz,
          w: 0.32 + rand() * 0.35,
          h,
          d: 0.32 + rand() * 0.35,
          accent: rand() > 0.72,
        });
      }
    }
    return items;
  }, []);

  return (
    <group>
      {/* Bellandur Lake Basin */}
      <mesh position={[6.5, 0.24, 3.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.65, 32]} />
        <meshStandardMaterial color="#0E7490" transparent opacity={0.78} roughness={0.2} />
      </mesh>
      {/* Hebbal Lake Basin */}
      <mesh position={[-1.4, 0.78, -5.6]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.95, 24]} />
        <meshStandardMaterial color="#0E7490" transparent opacity={0.75} roughness={0.2} />
      </mesh>

      {/* Arterial Road Ribbons */}
      <mesh position={[0.4, 0.52, 0.3]} rotation={[-Math.PI / 2, 0, 0.1]}>
        <ringGeometry args={[5.8, 6.08, 48]} />
        <meshStandardMaterial color="#334155" />
      </mesh>

      {buildings.map((b, idx) => (
        <mesh key={idx} position={[b.x, b.y, b.z]}>
          <boxGeometry args={[b.w, b.h, b.d]} />
          <meshStandardMaterial
            color={b.accent ? '#1D3B66' : '#132642'}
            emissive={b.accent ? '#06B6D4' : '#000000'}
            emissiveIntensity={b.accent ? 0.14 : 0}
            roughness={0.5}
          />
        </mesh>
      ))}
    </group>
  );
}

function RainParticles({ active, intensity }: { active: boolean; intensity: number }) {
  const pointsRef = useRef<THREE.Points>(null);
  const count = 750;

  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 26;
      arr[i * 3 + 1] = Math.random() * 11;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 22;
    }
    return arr;
  }, []);

  useFrame((_, delta) => {
    if (!active || !pointsRef.current) return;
    const pos = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    const speed = 4 + intensity * 6;
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) - delta * speed;
      if (y < 0.2) y = 10.5;
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  });

  if (!active) return null;

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color="#7DD3FC" size={0.09} transparent opacity={0.62} />
    </points>
  );
}

function ScenarioWaterPlane({ level }: { level: number }) {
  const meshRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (meshRef.current) {
      meshRef.current.position.y = level + Math.sin(clock.getElapsedTime() * 1.6) * 0.015;
    }
  });

  return (
    <mesh ref={meshRef} position={[0, level, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[29, 25]} />
      <meshStandardMaterial
        color="#0284C7"
        transparent
        opacity={0.34}
        roughness={0.15}
        metalness={0.35}
      />
    </mesh>
  );
}

function IncidentBeacon({
  incident,
  isSelected,
  onSelect,
}: {
  incident: Incident;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [wx, wz] = mapToWorld(incident.mapX, incident.mapY);
  const wy = terrainHeightAt(wx, wz);
  const sev = getSeverityMeta(incident.severity);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock }) => {
    if (ringRef.current) {
      const s = 1 + Math.sin(clock.getElapsedTime() * 3) * 0.18;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[wx, wy + 0.15, wz]}>
      <mesh
        position={[0, 0.7, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <cylinderGeometry args={[0.07, 0.07, 1.4, 12]} />
        <meshStandardMaterial color={sev.hex} emissive={sev.hex} emissiveIntensity={0.5} />
      </mesh>
      <mesh
        position={[0, 1.5, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
      >
        <sphereGeometry args={[isSelected ? 0.34 : 0.24, 16, 16]} />
        <meshStandardMaterial
          color={isSelected ? '#FFFFFF' : sev.hex}
          emissive={sev.hex}
          emissiveIntensity={0.85}
        />
      </mesh>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <ringGeometry args={[0.35, 0.55, 24]} />
        <meshBasicMaterial color={sev.hex} transparent opacity={0.65} side={THREE.DoubleSide} />
      </mesh>
      {isSelected && (
        <mesh position={[0, 1.5, 0]}>
          <torusGeometry args={[0.46, 0.04, 12, 28]} />
          <meshBasicMaterial color="#22D3EE" />
        </mesh>
      )}
    </group>
  );
}

const SCENARIO_PRESETS = [
  { label: 'T+0h Baseline (Dry)', waterLevel: 0.16, rain: false, intensity: 0.1 },
  { label: 'T+1h Moderate Shower (28 mm/h)', waterLevel: 0.32, rain: true, intensity: 0.45 },
  { label: 'T+2h Heavy Burst (54 mm/h)', waterLevel: 0.48, rain: true, intensity: 0.8 },
  { label: 'T+3h Peak Runoff Scenario (78 mm/h)', waterLevel: 0.64, rain: true, intensity: 1.0 },
];

export function DigitalTwin3D({
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onOpenIncidentDetail,
  onSwitchTo2D,
}: Props) {
  const [scenarioIndex, setScenarioIndex] = useState(2);
  const [rainEnabled, setRainEnabled] = useState(true);
  const [playing, setPlaying] = useState(false);

  const preset = SCENARIO_PRESETS[scenarioIndex];
  const selectedIncident =
    incidents.find((i) => i.id === selectedIncidentId) ?? incidents[0];

  React.useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setScenarioIndex((idx) => (idx + 1) % SCENARIO_PRESETS.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [playing]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Mandatory Scientific Honesty Disclaimer */}
      <div
        role="note"
        style={{
          background: 'rgba(245, 158, 11, 0.12)',
          border: '1px solid rgba(245, 158, 11, 0.4)',
          borderRadius: 10,
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          fontSize: 12,
          color: '#FDE68A',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertTriangle size={16} color="#F59E0B" />
          <span>
            <strong>DEMONSTRATION SIMULATION:</strong> Illustrative 3D Bengaluru terrain &
            scenario water levels. Not a scientifically validated hydrodynamic flood forecast.
          </span>
        </div>
        <button type="button" className="fg-btn fg-btn-secondary" onClick={onSwitchTo2D}>
          <MapIcon size={14} /> Switch to 2D GIS Map
        </button>
      </div>

      {/* Controls Bar */}
      <div
        className="fg-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 14,
          padding: '12px 16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Layers size={16} color="#22D3EE" />
          <span style={{ fontSize: 13, fontWeight: 600 }}>Scenario Timeline:</span>
          {SCENARIO_PRESETS.map((s, idx) => (
            <button
              key={s.label}
              type="button"
              className={`fg-btn ${scenarioIndex === idx ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
              style={{ padding: '6px 10px', fontSize: 11 }}
              onClick={() => setScenarioIndex(idx)}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className={`fg-btn ${playing ? 'fg-btn-primary' : 'fg-btn-secondary'}`}
            style={{ padding: '6px 11px', fontSize: 12 }}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            <span>{playing ? 'Pause Cycle' : 'Play Timeline'}</span>
          </button>
          <button
            type="button"
            className={`fg-btn ${rainEnabled ? 'fg-btn-cyan' : 'fg-btn-secondary'}`}
            style={{ padding: '6px 11px', fontSize: 12 }}
            onClick={() => setRainEnabled((r) => !r)}
          >
            <CloudRain size={14} />
            <span>{rainEnabled ? 'Rain FX On' : 'Rain FX Off'}</span>
          </button>
        </div>
      </div>

      {/* 3D Viewport + Side Inspector */}
      <div className="fg-grid-overview">
        <div
          style={{
            height: 520,
            borderRadius: 14,
            overflow: 'hidden',
            border: '1px solid #1E3252',
            background: '#050B16',
            position: 'relative',
          }}
        >
          <WebGLErrorBoundary>
            <Canvas camera={{ position: [12, 11, 14], fov: 44 }}>
              <color attach="background" args={['#050B16']} />
              <fog attach="fog" args={['#050B16', 22, 48]} />
              <ambientLight intensity={0.65} />
              <directionalLight position={[12, 18, 10]} intensity={1.15} color="#BAE6FD" />
              <pointLight position={[-8, 8, -8]} intensity={0.5} color="#06B6D4" />

              <TerrainMesh />
              <UrbanBlocksAndRoads />
              <ScenarioWaterPlane level={preset.waterLevel} />
              <RainParticles active={rainEnabled && preset.rain} intensity={preset.intensity} />

              {incidents.map((inc) => (
                <IncidentBeacon
                  key={inc.id}
                  incident={inc}
                  isSelected={selectedIncident?.id === inc.id}
                  onSelect={() => onSelectIncident(inc.id)}
                />
              ))}

              <OrbitControls
                enableDamping
                dampingFactor={0.08}
                maxPolarAngle={Math.PI / 2.15}
                minDistance={7}
                maxDistance={28}
              />
            </Canvas>
          </WebGLErrorBoundary>

          <div
            style={{
              position: 'absolute',
              bottom: 12,
              left: 12,
              background: 'rgba(6, 13, 26, 0.85)',
              border: '1px solid #1E3252',
              borderRadius: 8,
              padding: '6px 10px',
              fontSize: 11,
              color: '#94A3B8',
            }}
          >
            Drag to orbit • Scroll to zoom • Right-drag to pan • Click beacons to inspect
          </div>
        </div>

        {/* Selected Incident Inspector Panel */}
        <div className="fg-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 11, color: '#22D3EE', fontWeight: 700, marginBottom: 4 }}>
              3D MARKER TELEMETRY (DEMO)
            </div>
            <h3 style={{ margin: 0, fontSize: 17 }}>
              {selectedIncident ? selectedIncident.title : 'Select a 3D Incident Beacon'}
            </h3>
          </div>

          {selectedIncident && (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <SeverityBadge severity={selectedIncident.severity} />
                <StatusBadge status={selectedIncident.status} />
                <span className="fg-badge" style={{ background: '#0F223D', color: '#38BDF8' }}>
                  FPI {selectedIncident.priorityScore.fpi}/100
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 10,
                  background: '#081224',
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid #1B2E4B',
                  fontSize: 12,
                }}
              >
                <div>
                  <div style={{ color: '#64748B', fontSize: 11 }}>Ward & Zone</div>
                  <div style={{ fontWeight: 600 }}>{selectedIncident.wardName}</div>
                </div>
                <div>
                  <div style={{ color: '#64748B', fontSize: 11 }}>Approx. Elevation</div>
                  <div className="fg-mono" style={{ fontWeight: 600 }}>
                    {selectedIncident.elevationMeters} m ASL
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748B', fontSize: 11 }}>AI Depth Advisory</div>
                  <div className="fg-mono" style={{ fontWeight: 600 }}>
                    ~{selectedIncident.aiAssessment.detectedDepthCmEstimate} ±{' '}
                    {selectedIncident.aiAssessment.depthUncertaintyCm} cm
                  </div>
                </div>
                <div>
                  <div style={{ color: '#64748B', fontSize: 11 }}>Exposure Estimate</div>
                  <div className="fg-mono" style={{ fontWeight: 600 }}>
                    {selectedIncident.aiAssessment.exposureEstimateResidents.toLocaleString()}
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 13, color: '#CBD5E1', lineHeight: 1.5 }}>
                {selectedIncident.summary}
              </p>

              <button
                type="button"
                className="fg-btn fg-btn-primary"
                onClick={() => onOpenIncidentDetail(selectedIncident.id)}
              >
                Open Full Incident Review
              </button>
            </>
          )}

          <div style={{ borderTop: '1px solid #1B2E4B', paddingTop: 12 }}>
            <div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 600, marginBottom: 8 }}>
              ACTIVE INCIDENTS IN SCENE ({incidents.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 165, overflowY: 'auto' }}>
              {incidents.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => onSelectIncident(inc.id)}
                  className="fg-nav-item"
                  style={{
                    padding: '7px 10px',
                    background:
                      selectedIncident?.id === inc.id ? 'rgba(6,182,212,0.14)' : '#091426',
                    borderColor:
                      selectedIncident?.id === inc.id ? 'rgba(6,182,212,0.4)' : '#1B2E4B',
                  }}
                >
                  <span className="fg-mono" style={{ fontSize: 11, color: '#22D3EE' }}>
                    {inc.priorityScore.fpi}
                  </span>
                  <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {inc.wardName} — {inc.title}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
