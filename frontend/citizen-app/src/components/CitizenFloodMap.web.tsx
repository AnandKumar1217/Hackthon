import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GeoJSONSource, Map, Marker, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getIncidentSymbolSpec } from '../utils/incidentSymbols';
import {
  computeIncidentsFocusTarget,
  USER_STREET_ZOOM,
  type CameraTarget,
  type ViewportSize,
} from '../utils/mapFocus';
import type { CitizenFloodMapProps } from './CitizenFloodMap.types';

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

if (typeof window !== 'undefined' && typeof setWorkerUrl === 'function') {
  setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
}

export function CitizenFloodMap({
  incidents = [],
  wards = [],
  hotspots = [],
  userLocation,
  selectedIncidentId,
  showVerified = true,
  showUnverified = true,
  showHistorical = false,
  rainfallMmHr = 0,
  onZoomIn,
  onZoomOut,
  onSelectIncident,
  onSelectMapCoords,
  onMapTouchStateChange,
  pinOverride,
  focusWard,
  searchFocusWard,
  height = 205,
  fillParent = false,
  hideTopBadge = false,
  controlsBottomOffset = 10,
  fallback,
}: CitizenFloodMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [focusMode, setFocusMode] = useState<'auto' | 'user' | 'incidents'>('auto');

  const visibleIncidents = useMemo(
    () =>
      incidents.filter((inc) => {
        const isUnv = inc.status === 'unverified' || inc.status === 'acknowledged';
        if (isUnv && !showUnverified) return false;
        if (!isUnv && !showVerified) return false;
        return Number.isFinite(inc.lat) && Number.isFinite(inc.lng);
      }),
    [incidents, showVerified, showUnverified],
  );

  const selectedInc = useMemo(
    () => visibleIncidents.find((i) => i.id === selectedIncidentId),
    [visibleIncidents, selectedIncidentId],
  );

  const hasValidUser =
    Boolean(userLocation) &&
    Number.isFinite(userLocation?.lat) &&
    Number.isFinite(userLocation?.lng);

  const fallbackCenter = useMemo(
    () =>
      focusWard?.centerLat != null && focusWard?.centerLng != null
        ? { lat: focusWard.centerLat, lng: focusWard.centerLng }
        : { lat: 12.9352, lng: 77.6245 },
    [focusWard?.centerLat, focusWard?.centerLng],
  );

  const computeInitialCamera = (): CameraTarget => {
    if (pinOverride?.lat != null && pinOverride?.lng != null) {
      return { lat: pinOverride.lat, lng: pinOverride.lng, zoom: 15.2 };
    }
    if (selectedInc) {
      return { lat: selectedInc.lat, lng: selectedInc.lng, zoom: 15.2 };
    }
    if (searchFocusWard?.centerLat != null && searchFocusWard?.centerLng != null) {
      return { lat: searchFocusWard.centerLat, lng: searchFocusWard.centerLng, zoom: 13.8 };
    }
    if (hasValidUser && userLocation) {
      return { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM };
    }
    if (focusWard?.centerLat != null && focusWard?.centerLng != null) {
      return { lat: focusWard.centerLat, lng: focusWard.centerLng, zoom: 13.0 };
    }
    return { lat: 12.9352, lng: 77.6245, zoom: 12.2 };
  };

  const liveCameraRef = useRef<CameraTarget>(computeInitialCamera());
  const viewportSizeRef = useRef<ViewportSize>({ width: 390, height: fillParent ? 640 : height });
  const programmaticUntilRef = useRef<number>(0);
  const hasAutoFocusedUserRef = useRef<boolean>(
    Boolean(hasValidUser && !pinOverride && !selectedInc),
  );
  const prevSelectedIdRef = useRef<string | undefined>(selectedInc?.id);
  const prevSearchWardIdRef = useRef<string | undefined>(searchFocusWard?.id);
  const prevPinKeyRef = useRef<string | undefined>(
    pinOverride?.lat != null && pinOverride?.lng != null
      ? `${pinOverride.lat},${pinOverride.lng}`
      : undefined,
  );

  const applyProgrammaticCamera = useCallback(
    (next: CameraTarget, durationMs = 360) => {
      liveCameraRef.current = next;
      programmaticUntilRef.current = Date.now() + durationMs + 100;
      const map = mapRef.current;
      if (!map || !mapReady) return;
      map.easeTo({
        center: [next.lng, next.lat],
        zoom: next.zoom,
        duration: durationMs,
      });
    },
    [mapReady],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const init = liveCameraRef.current;
    let instance: Map | null = null;
    try {
      instance = new Map({
        container: el,
        style: LIBERTY_STYLE_URL,
        center: [init.lng, init.lat],
        zoom: init.zoom,
        attributionControl: false,
        dragPan: true,
        scrollZoom: true,
        touchZoomRotate: true,
        doubleClickZoom: true,
        touchPitch: false,
      });

      instance.on('load', () => {
        if (!instance) return;
        instance.addSource('historical-hotspots', {
          type: 'geojson',
          data: { type: 'FeatureCollection', features: [] },
        });
        instance.addLayer({
          id: 'historical-hotspots-circle',
          type: 'circle',
          source: 'historical-hotspots',
          paint: {
            'circle-radius': 16,
            'circle-color': 'rgba(234, 88, 12, 0.16)',
            'circle-stroke-color': '#EA580C',
            'circle-stroke-width': 1.5,
          },
        });
        setMapReady(true);
      });

      instance.on('click', (evt) => {
        if (onSelectMapCoords && evt?.lngLat) {
          onSelectMapCoords({ lat: evt.lngLat.lat, lng: evt.lngLat.lng });
        }
      });

      instance.on('moveend', () => {
        if (!instance || Date.now() < programmaticUntilRef.current) return;
        const c = instance.getCenter();
        liveCameraRef.current = {
          lat: c.lat,
          lng: c.lng,
          zoom: instance.getZoom(),
        };
      });

      instance.on('error', () => {
        if (!mapRef.current) setMapFailed(true);
      });

      mapRef.current = instance;
    } catch {
      setMapFailed(true);
    }

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setMapReady(false);
    };
  }, []);

  // Jump cleanly if GPS or target updated while MapLibre was booting
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const target = liveCameraRef.current;
    map.jumpTo({ center: [target.lng, target.lat], zoom: target.zoom });
  }, [mapReady]);

  // Center once on user's live GPS when location resolves after mount
  useEffect(() => {
    if (!hasValidUser || !userLocation) return;
    if (hasAutoFocusedUserRef.current || pinOverride || selectedInc || focusMode === 'incidents') {
      return;
    }
    hasAutoFocusedUserRef.current = true;
    applyProgrammaticCamera(
      { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM },
      360,
    );
  }, [hasValidUser, userLocation, pinOverride, selectedInc, focusMode, applyProgrammaticCamera]);

  // Focus incident only when selectedIncidentId changes to a new incident
  useEffect(() => {
    const nextId = selectedInc?.id;
    if (nextId === prevSelectedIdRef.current) return;
    prevSelectedIdRef.current = nextId;
    if (!selectedInc || pinOverride) return;
    setFocusMode('auto');
    applyProgrammaticCamera(
      { lat: selectedInc.lat, lng: selectedInc.lng, zoom: 15.2 },
      350,
    );
  }, [selectedInc, pinOverride, applyProgrammaticCamera]);

  // Focus ward only when active search match changes
  useEffect(() => {
    const nextWardId = searchFocusWard?.id;
    if (nextWardId === prevSearchWardIdRef.current) return;
    prevSearchWardIdRef.current = nextWardId;
    if (!searchFocusWard || pinOverride) return;
    setFocusMode('auto');
    applyProgrammaticCamera(
      { lat: searchFocusWard.centerLat, lng: searchFocusWard.centerLng, zoom: 13.8 },
      350,
    );
  }, [searchFocusWard, pinOverride, applyProgrammaticCamera]);

  // Keep report location picker pin in view while preserving user's zoom if already zoomed in
  useEffect(() => {
    const nextKey =
      pinOverride?.lat != null && pinOverride?.lng != null
        ? `${pinOverride.lat},${pinOverride.lng}`
        : undefined;
    if (nextKey === prevPinKeyRef.current) return;
    prevPinKeyRef.current = nextKey;
    if (!pinOverride || pinOverride.lat == null || pinOverride.lng == null) return;
    applyProgrammaticCamera(
      {
        lat: pinOverride.lat,
        lng: pinOverride.lng,
        zoom: Math.max(15.0, liveCameraRef.current.zoom),
      },
      260,
    );
  }, [pinOverride, applyProgrammaticCamera]);

  const handleFocusMe = () => {
    if (!hasValidUser || !userLocation) return;
    hasAutoFocusedUserRef.current = true;
    setFocusMode('user');
    applyProgrammaticCamera(
      { lat: userLocation.lat, lng: userLocation.lng, zoom: USER_STREET_ZOOM },
      360,
    );
  };

  const handleFocusIncidents = () => {
    if (visibleIncidents.length === 0) return;
    setFocusMode('incidents');
    const result = computeIncidentsFocusTarget({
      incidents: visibleIncidents,
      userLocation: hasValidUser ? userLocation : null,
      fallbackCenter,
      viewport: viewportSizeRef.current,
      tileSize: 512,
    });
    if (result) {
      applyProgrammaticCamera(result.target, 400);
    }
  };

  const handleStepZoom = (delta: number) => {
    const map = mapRef.current;
    const base =
      map && mapReady && Date.now() >= programmaticUntilRef.current
        ? {
            lat: map.getCenter().lat,
            lng: map.getCenter().lng,
            zoom: map.getZoom(),
          }
        : liveCameraRef.current;
    const nextZoom = Math.min(19.0, Math.max(4.0, +(base.zoom + delta).toFixed(2)));
    applyProgrammaticCamera({ lat: base.lat, lng: base.lng, zoom: nextZoom }, 220);
  };

  // Update historical hotspot rings (elevates visually during active rainfall while keeping Historical distinction)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('historical-hotspots') as GeoJSONSource | undefined;
    if (!src) return;
    const elevatedByRain = rainfallMmHr >= 2.5;
    if (map.getLayer('historical-hotspots-circle')) {
      map.setPaintProperty('historical-hotspots-circle', 'circle-radius', elevatedByRain ? 22 : 16);
      map.setPaintProperty(
        'historical-hotspots-circle',
        'circle-color',
        elevatedByRain ? 'rgba(234, 88, 12, 0.26)' : 'rgba(234, 88, 12, 0.12)',
      );
      map.setPaintProperty('historical-hotspots-circle', 'circle-stroke-width', elevatedByRain ? 2.2 : 1.4);
    }
    const features = showHistorical
      ? hotspots
          .map((h) => {
            const w = wards.find((item) => item.id === h.wardId);
            if (!w) return null;
            return {
              type: 'Feature' as const,
              properties: { name: h.name, elevated: elevatedByRain },
              geometry: {
                type: 'Point' as const,
                coordinates: [w.centerLng, w.centerLat],
              },
            };
          })
          .filter(Boolean)
      : [];
    src.setData({ type: 'FeatureCollection', features: features as any });
  }, [mapReady, showHistorical, rainfallMmHr, hotspots, wards]);

  // Sync interactive incident symbol markers, report pin, & My Location beacon
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    if (pinOverride) {
      const el = document.createElement('div');
      el.style.width = '28px';
      el.style.height = '28px';
      el.style.borderRadius = '50%';
      el.style.backgroundColor = '#0066E8';
      el.style.border = '3px solid #FFFFFF';
      el.style.boxShadow = '0 4px 12px rgba(0, 102, 232, 0.45)';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#fff"/></svg>';
      const marker = new Marker({ element: el })
        .setLngLat([pinOverride.lng ?? fallbackCenter.lng, pinOverride.lat ?? fallbackCenter.lat])
        .addTo(map);
      markersRef.current.push(marker);
    } else {
      for (const inc of visibleIncidents) {
        const spec = getIncidentSymbolSpec(inc);
        const isSelected = inc.id === selectedIncidentId;
        const isUrgent = inc.severity === 'critical' || inc.severity === 'high';
        const size = isSelected ? 34 : 28;
        const svgSize = isSelected ? 19 : 16;

        const el = document.createElement('button');
        el.type = 'button';
        el.ariaLabel = `${spec.shortLabel}: ${inc.title} at ${inc.wardName}`;
        el.title = `${spec.shortLabel} · ${inc.title} (${inc.severity})`;
        el.style.width = `${size}px`;
        el.style.height = `${size}px`;
        el.style.borderRadius = '50%';
        el.style.backgroundColor = spec.color;
        el.style.border = isSelected
          ? '3px solid #FFFFFF'
          : isUrgent
            ? '2.5px solid #FEE2E2'
            : '2px solid #FFFFFF';
        el.style.boxShadow = isUrgent
          ? '0 0 0 4px rgba(220, 38, 38, 0.24), 0 3px 8px rgba(15, 23, 42, 0.35)'
          : '0 2px 8px rgba(15, 23, 42, 0.30)';
        el.style.cursor = 'pointer';
        el.style.padding = '0';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.innerHTML = `<svg width="${svgSize}" height="${svgSize}" viewBox="0 0 24 24" aria-hidden="true">${spec.svgMarkup}</svg>`;
        el.onclick = (e) => {
          e.stopPropagation();
          setFocusMode('auto');
          prevSelectedIdRef.current = inc.id;
          applyProgrammaticCamera(
            {
              lat: inc.lat,
              lng: inc.lng,
              zoom: Math.max(liveCameraRef.current.zoom, 15.2),
            },
            350,
          );
          onSelectIncident?.(inc.id);
        };

        const marker = new Marker({ element: el })
          .setLngLat([inc.lng, inc.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    }

    if (hasValidUser) {
      const wrap = document.createElement('div');
      wrap.title = userLocation?.label ? `Your Location · ${userLocation.label}` : 'Your Live GPS Location';
      wrap.setAttribute('aria-label', 'Your Current Location');
      wrap.style.width = '36px';
      wrap.style.height = '36px';
      wrap.style.borderRadius = '50%';
      wrap.style.backgroundColor = 'rgba(0, 102, 232, 0.18)';
      wrap.style.display = 'flex';
      wrap.style.alignItems = 'center';
      wrap.style.justifyContent = 'center';
      wrap.style.pointerEvents = 'auto';

      const core = document.createElement('div');
      core.style.width = '18px';
      core.style.height = '18px';
      core.style.borderRadius = '50%';
      core.style.backgroundColor = '#0066E8';
      core.style.border = '3px solid #FFFFFF';
      core.style.boxShadow = '0 2px 8px rgba(0, 102, 232, 0.45)';
      wrap.appendChild(core);

      const userMarker = new Marker({ element: wrap })
        .setLngLat([userLocation!.lng, userLocation!.lat])
        .addTo(map);
      markersRef.current.push(userMarker);
    }
  }, [
    mapReady,
    visibleIncidents,
    selectedIncidentId,
    pinOverride,
    fallbackCenter,
    hasValidUser,
    userLocation,
    onSelectIncident,
  ]);

  if (mapFailed && fallback) {
    return <>{fallback}</>;
  }

  const meActive = focusMode === 'user' || (focusMode === 'auto' && !selectedInc && hasValidUser);
  const incidentsActive = focusMode === 'incidents';

  return (
    <View
      style={[styles.wrap, fillParent ? { flex: 1, height: '100%' } : { height }]}
      onLayout={(e) => {
        const { width, height: h } = e.nativeEvent.layout;
        if (width > 0 && h > 0) {
          viewportSizeRef.current = { width, height: h };
        }
      }}
      onTouchStart={() => {
        programmaticUntilRef.current = 0;
        onMapTouchStateChange?.(true);
      }}
      onTouchEnd={() => onMapTouchStateChange?.(false)}
      onTouchCancel={() => onMapTouchStateChange?.(false)}
    >
      <div
        ref={containerRef}
        aria-label="Bengaluru Interactive Flood Map"
        onWheel={(e) => e.stopPropagation()}
        style={{ width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' }}
      />

      {!hideTopBadge && (
        <View style={styles.tagPill}>
          <Text style={styles.tagText}>
            {hasValidUser ? 'Live GPS · OpenFreeMap' : 'OpenFreeMap · Bengaluru'}
          </Text>
        </View>
      )}

      {(hasValidUser || visibleIncidents.length > 0) && !pinOverride && (
        <View style={[styles.quickFocusRow, { bottom: controlsBottomOffset }]}>
          {hasValidUser && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Center map on my location"
              onPress={handleFocusMe}
              style={[styles.focusBtn, meActive && styles.focusBtnActive]}
            >
              <Ionicons
                name="navigate"
                size={13}
                color={meActive ? '#FFFFFF' : '#0066E8'}
              />
              <Text
                style={[styles.focusBtnText, meActive && styles.focusBtnTextActive]}
              >
                Me
              </Text>
            </TouchableOpacity>
          )}
          {visibleIncidents.length > 0 && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Center map on nearest incidents"
              onPress={handleFocusIncidents}
              style={[styles.focusBtn, incidentsActive && styles.focusBtnActive]}
            >
              <Ionicons
                name="water"
                size={13}
                color={incidentsActive ? '#FFFFFF' : '#0284C7'}
              />
              <Text
                style={[styles.focusBtnText, incidentsActive && styles.focusBtnTextActive]}
              >
                Incidents
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {(onZoomIn || onZoomOut) && (
        <View style={[styles.zoomStack, { bottom: controlsBottomOffset }]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom in map"
            onPress={() => handleStepZoom(0.9)}
            style={[styles.zoomBtn, styles.zoomDivider]}
          >
            <Ionicons name="add" size={18} color="#0B2C66" />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom out map"
            onPress={() => handleStepZoom(-0.9)}
            style={styles.zoomBtn}
          >
            <Ionicons name="remove" size={18} color="#0B2C66" />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    width: '100%',
    backgroundColor: '#ECEFF4',
    overflow: 'hidden',
  },
  tagPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    pointerEvents: 'none',
  },
  tagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  quickFocusRow: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    gap: 6,
  },
  focusBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  focusBtnActive: {
    backgroundColor: '#0066E8',
    borderColor: '#0066E8',
  },
  focusBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0F172A',
  },
  focusBtnTextActive: {
    color: '#FFFFFF',
  },
  zoomStack: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
  },
  zoomBtn: {
    width: 34,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
});
