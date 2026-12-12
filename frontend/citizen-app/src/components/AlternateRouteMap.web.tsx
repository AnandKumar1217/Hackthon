import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  GeoJSONSource,
  LngLatBounds,
  Map,
  Marker,
  setWorkerUrl,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getIncidentSymbolSpec } from '../utils/incidentSymbols';
import type { AlternateRouteMapProps } from './AlternateRouteMap.types';

const LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

if (typeof window !== 'undefined' && typeof setWorkerUrl === 'function') {
  setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

export function AlternateRouteMap({
  start,
  destination,
  userLocation,
  incidents = [],
  routeGeoJson,
  avoidZonesGeoJson,
  height = 320,
  fillParent = false,
  controlsBottomOffset = 14,
  activeNavigation = false,
  onSelectDestinationCoords,
  onMapTouchStateChange,
}: AlternateRouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const symbolMarkersRef = useRef<Marker[]>([]);
  const onSelectDestRef = useRef(onSelectDestinationCoords);
  onSelectDestRef.current = onSelectDestinationCoords;

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const floodZonesData = useMemo(
    () => (avoidZonesGeoJson?.features ? avoidZonesGeoJson : EMPTY_FC),
    [avoidZonesGeoJson],
  );

  const routeData = useMemo(
    () => (routeGeoJson?.features ? routeGeoJson : EMPTY_FC),
    [routeGeoJson],
  );

  const hasValidUser =
    Boolean(userLocation) &&
    Number.isFinite(userLocation?.lat) &&
    Number.isFinite(userLocation?.lng);

  const endpointsData: GeoJSON.FeatureCollection = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: [
        ...(hasValidUser
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'user', label: 'You' },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [userLocation!.lng, userLocation!.lat],
                },
              },
            ]
          : []),
        {
          type: 'Feature',
          properties: { kind: 'start', label: 'Start' },
          geometry: { type: 'Point', coordinates: [start.lng, start.lat] },
        },
        ...(destination
          ? [
              {
                type: 'Feature' as const,
                properties: { kind: 'destination', label: 'Destination' },
                geometry: {
                  type: 'Point' as const,
                  coordinates: [destination.lng, destination.lat],
                },
              },
            ]
          : []),
      ],
    }),
    [
      hasValidUser,
      userLocation?.lat,
      userLocation?.lng,
      start.lat,
      start.lng,
      destination?.lat,
      destination?.lng,
    ],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let instance: Map | null = null;
    try {
      instance = new Map({
        container: el,
        style: LIBERTY_STYLE_URL,
        center: [start.lng, start.lat],
        zoom: 14.8,
        attributionControl: false,
        dragPan: true,
        scrollZoom: true,
        touchZoomRotate: true,
        doubleClickZoom: true,
        touchPitch: false,
      });

      instance.on('load', () => {
        if (!instance) return;
        instance.addSource('flood-avoid-zones', {
          type: 'geojson',
          data: floodZonesData,
        });
        instance.addLayer({
          id: 'flood-zones-fill',
          type: 'fill',
          source: 'flood-avoid-zones',
          paint: { 'fill-color': '#EF4444', 'fill-opacity': 0.28 },
        });
        instance.addLayer({
          id: 'flood-zones-outline',
          type: 'line',
          source: 'flood-avoid-zones',
          paint: { 'line-color': '#EF4444', 'line-width': 2.5 },
        });
        instance.addLayer({
          id: 'flood-zones-label',
          type: 'symbol',
          source: 'flood-avoid-zones',
          layout: {
            'text-field': ['coalesce', ['get', 'label'], 'Danger'],
            'text-size': 12,
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#B91C1C',
            'text-halo-color': '#FFFFFF',
            'text-halo-width': 1.8,
          },
        });

        instance.addSource('alternate-route-source', {
          type: 'geojson',
          data: routeData,
        });
        instance.addLayer({
          id: 'alternate-route-border',
          type: 'line',
          source: 'alternate-route-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#1D4ED8', 'line-width': 9, 'line-opacity': 0.9 },
        });
        instance.addLayer({
          id: 'alternate-route-line',
          type: 'line',
          source: 'alternate-route-source',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#38BDF8', 'line-width': 5 },
        });

        instance.addSource('route-endpoints', {
          type: 'geojson',
          data: endpointsData,
        });
        instance.addLayer({
          id: 'route-endpoints-circle',
          type: 'circle',
          source: 'route-endpoints',
          paint: {
            'circle-radius': 8.5,
            'circle-color': [
              'match',
              ['get', 'kind'],
              'user',
              '#0066E8',
              'start',
              '#0284C7',
              '#DC2626',
            ],
            'circle-stroke-color': '#FFFFFF',
            'circle-stroke-width': 2.5,
          },
        });
        instance.addLayer({
          id: 'route-endpoints-label',
          type: 'symbol',
          source: 'route-endpoints',
          layout: {
            'text-field': ['get', 'label'],
            'text-size': 11,
            'text-offset': [0, 1.5],
            'text-allow-overlap': true,
          },
          paint: {
            'text-color': '#0F172A',
            'text-halo-color': '#FFFFFF',
            'text-halo-width': 1.8,
          },
        });

        setMapReady(true);
      });

      instance.on('click', (evt) => {
        if (evt?.lngLat && onSelectDestRef.current) {
          onSelectDestRef.current({ lat: evt.lngLat.lat, lng: evt.lngLat.lng });
        }
      });

      instance.on('error', () => {
        setMapError('Map tiles or WebGL unavailable; check route status below.');
      });

      mapRef.current = instance;
    } catch {
      setMapError('WebGL is unavailable in this browser; check route status below.');
    }

    return () => {
      symbolMarkersRef.current.forEach((m) => m.remove());
      symbolMarkersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      setMapReady(false);
    };
  }, []);

  const recenterCamera = () => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    if (activeNavigation) {
      m.easeTo({ center: [start.lng, start.lat], zoom: 16.2, duration: 400 });
      return;
    }
    if (!destination) {
      m.easeTo({ center: [start.lng, start.lat], zoom: 15.0, duration: 400 });
      return;
    }
    const bounds = new LngLatBounds(
      [Math.min(start.lng, destination.lng), Math.min(start.lat, destination.lat)],
      [Math.max(start.lng, destination.lng), Math.max(start.lat, destination.lat)],
    );
    const coords: number[][] = routeGeoJson?.features?.[0]?.geometry?.coordinates ?? [];
    for (const pt of coords) {
      if (Array.isArray(pt) && pt.length >= 2) {
        bounds.extend([pt[0], pt[1]]);
      }
    }
    m.fitBounds(bounds, { padding: { top: 170, bottom: 210, left: 48, right: 56 }, maxZoom: 14.8, duration: 450 });
  };

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !mapReady) return;
    const floodSrc = m.getSource('flood-avoid-zones') as GeoJSONSource | undefined;
    floodSrc?.setData(floodZonesData);

    const routeSrc = m.getSource('alternate-route-source') as GeoJSONSource | undefined;
    routeSrc?.setData(routeData);

    const endpointsSrc = m.getSource('route-endpoints') as GeoJSONSource | undefined;
    endpointsSrc?.setData(endpointsData);

    symbolMarkersRef.current.forEach((mk) => mk.remove());
    symbolMarkersRef.current = [];
    for (const feat of floodZonesData.features ?? []) {
      const ring = (feat?.geometry as any)?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const cLat = ring.reduce((acc: number, pt: number[]) => acc + Number(pt[1]), 0) / ring.length;
      const cLng = ring.reduce((acc: number, pt: number[]) => acc + Number(pt[0]), 0) / ring.length;
      const props = (feat?.properties ?? {}) as Record<string, any>;
      const matchedInc = incidents.find(
        (i) =>
          i.id === props.incident_id ||
          (props.reference_code && (i as any).referenceCode === props.reference_code) ||
          (Math.abs(i.lat - cLat) < 0.0005 && Math.abs(i.lng - cLng) < 0.0005),
      );
      const spec = getIncidentSymbolSpec(
        matchedInc ?? {
          category: props.category || 'road_waterlogging',
          title: String(props.title || ''),
          summary: '',
          addressLabel: '',
        },
      );
      const sev = String(matchedInc?.severity || props.severity || 'high');
      const isUrgent = sev === 'critical' || sev === 'high';
      const el = document.createElement('div');
      el.title = `${spec.shortLabel} · ${matchedInc?.title || props.title || 'Flood Avoid Zone'}`;
      el.style.width = '28px';
      el.style.height = '28px';
      el.style.borderRadius = '50%';
      el.style.backgroundColor = spec.color;
      el.style.border = isUrgent ? '2.5px solid #FEE2E2' : '2px solid #FFFFFF';
      el.style.boxShadow = isUrgent
        ? '0 0 0 4px rgba(220, 38, 38, 0.24), 0 3px 8px rgba(15, 23, 42, 0.35)'
        : '0 2px 8px rgba(15, 23, 42, 0.30)';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.pointerEvents = 'none';
      el.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">${spec.svgMarkup}</svg>`;
      const mk = new Marker({ element: el }).setLngLat([cLng, cLat]).addTo(m);
      symbolMarkersRef.current.push(mk);
    }

    recenterCamera();
  }, [mapReady, floodZonesData, routeData, endpointsData, incidents, start.lat, start.lng, destination?.lat, destination?.lng, routeGeoJson, activeNavigation]);

  return (
    <View
      style={[
        styles.container,
        fillParent ? { flex: 1, height: '100%', borderRadius: 0, borderWidth: 0 } : { height },
      ]}
      onTouchStart={() => onMapTouchStateChange?.(true)}
      onTouchEnd={() => onMapTouchStateChange?.(false)}
      onTouchCancel={() => onMapTouchStateChange?.(false)}
    >
      <div
        ref={containerRef}
        onWheel={(e) => e.stopPropagation()}
        style={{ width: '100%', height: '100%', touchAction: 'none', cursor: 'crosshair' }}
        aria-label="Alternate route MapLibre map"
      />
      <View style={[styles.rightControls, { bottom: controlsBottomOffset }]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Recenter route view"
          onPress={recenterCamera}
          style={styles.controlRoundBtn}
        >
          <Ionicons name="locate" size={18} color="#0066E8" />
        </TouchableOpacity>
        <View style={styles.zoomStack}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom in map"
            onPress={() => {
              const m = mapRef.current;
              if (!m) return;
              const c = m.getCenter();
              m.easeTo({ center: [c.lng, c.lat], zoom: Math.min(19.0, m.getZoom() + 0.9), duration: 220 });
            }}
            style={[styles.zoomBtn, styles.zoomDivider]}
          >
            <Ionicons name="add" size={18} color="#0F172A" />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom out map"
            onPress={() => {
              const m = mapRef.current;
              if (!m) return;
              const c = m.getCenter();
              m.easeTo({ center: [c.lng, c.lat], zoom: Math.max(4.0, m.getZoom() - 0.9), duration: 220 });
            }}
            style={styles.zoomBtn}
          >
            <Ionicons name="remove" size={18} color="#0F172A" />
          </TouchableOpacity>
        </View>
      </View>
      {mapError ? (
        <View style={styles.errorOverlay}>
          <Text style={styles.errorText}>{mapError}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F1F5F9',
    position: 'relative',
  },
  rightControls: {
    position: 'absolute',
    right: 12,
    alignItems: 'center',
    gap: 8,
  },
  controlRoundBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE6F5',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 5,
    elevation: 4,
  },
  zoomStack: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DCE6F5',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  zoomBtn: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  errorOverlay: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  errorText: {
    fontSize: 11.5,
    color: '#334155',
    fontWeight: '600',
  },
});
