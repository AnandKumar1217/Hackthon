import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import { getExpoMapsRuntime } from '../utils/expoMapsRuntime';
import { useNativeMapPinIcons } from '../utils/expoImageRuntime';
import type { AlternateRouteMapProps } from './AlternateRouteMap.types';

function computeViewState(
  start: { lat: number; lng: number },
  dest: { lat: number; lng: number } | null | undefined,
  routeGeoJson: any | null,
  activeNavigation = false,
): {
  bounds: [number, number, number, number];
  centerLat: number;
  centerLng: number;
  zoom: number;
} {
  if (activeNavigation) {
    return {
      bounds: [start.lng - 0.008, start.lat - 0.008, start.lng + 0.008, start.lat + 0.008],
      centerLat: start.lat,
      centerLng: start.lng,
      zoom: 16.4,
    };
  }

  if (!dest) {
    return {
      bounds: [start.lng - 0.015, start.lat - 0.015, start.lng + 0.015, start.lat + 0.015],
      centerLat: start.lat,
      centerLng: start.lng,
      zoom: 15.2,
    };
  }

  let west = Math.min(start.lng, dest.lng);
  let south = Math.min(start.lat, dest.lat);
  let east = Math.max(start.lng, dest.lng);
  let north = Math.max(start.lat, dest.lat);

  const coords: number[][] =
    routeGeoJson?.features?.[0]?.geometry?.coordinates ?? [];
  for (const pt of coords) {
    if (Array.isArray(pt) && pt.length >= 2) {
      west = Math.min(west, pt[0]);
      east = Math.max(east, pt[0]);
      south = Math.min(south, pt[1]);
      north = Math.max(north, pt[1]);
    }
  }
  const padLng = Math.max(0.012, (east - west) * 0.22);
  const padLat = Math.max(0.012, (north - south) * 0.24);
  const span = Math.max(east - west, north - south);
  const zoom =
    span > 0.14 ? 11.4 : span > 0.07 ? 12.2 : span > 0.03 ? 13.0 : span > 0.012 ? 13.8 : 14.8;

  return {
    bounds: [west - padLng, south - padLat, east + padLng, north + padLat],
    centerLat: (south + north) / 2,
    centerLng: (west + east) / 2,
    zoom,
  };
}

export function AlternateRouteMap({
  start,
  destination,
  userLocation,
  routeGeoJson,
  avoidZonesGeoJson,
  height = 320,
  fillParent = false,
  controlsBottomOffset = 14,
  activeNavigation = false,
  onSelectDestinationCoords,
  onMapTouchStateChange,
}: AlternateRouteMapProps) {
  const expoMaps = useMemo(() => getExpoMapsRuntime(), []);
  const pinIcons = useNativeMapPinIcons();
  const mapRef = useRef<any>(null);
  const [mapLoaded, setMapLoaded] = useState(false);

  const viewState = useMemo(
    () => computeViewState(start, destination, routeGeoJson, activeNavigation),
    [
      start.lat,
      start.lng,
      destination?.lat,
      destination?.lng,
      routeGeoJson,
      activeNavigation,
    ],
  );

  const initialCameraRef = useRef<{
    coordinates: { latitude: number; longitude: number };
    zoom: number;
  } | null>(null);
  if (!initialCameraRef.current) {
    initialCameraRef.current = {
      coordinates: { latitude: viewState.centerLat, longitude: viewState.centerLng },
      zoom: viewState.zoom,
    };
  }

  const liveCameraRef = useRef({
    lat: viewState.centerLat,
    lng: viewState.centerLng,
    zoom: viewState.zoom,
  });
  const programmaticUntilRef = useRef<number>(0);

  const applyCamera = useCallback(
    (lat: number, lng: number, zoom: number, durationMs = 360) => {
      liveCameraRef.current = { lat, lng, zoom };
      programmaticUntilRef.current = Date.now() + durationMs + 120;
      if (!expoMaps || !mapLoaded) return;
      Promise.resolve(
        mapRef.current?.setCameraPosition?.({
          coordinates: { latitude: lat, longitude: lng },
          zoom,
          duration: durationMs,
        }),
      ).catch(() => {
        // Ignore transient camera update rejections before GoogleMap initialization
      });
    },
    [expoMaps, mapLoaded],
  );

  useEffect(() => {
    applyCamera(viewState.centerLat, viewState.centerLng, viewState.zoom, 360);
  }, [viewState.centerLat, viewState.centerLng, viewState.zoom, applyCamera]);

  useEffect(() => {
    if (!expoMaps || !mapLoaded) return;
    applyCamera(liveCameraRef.current.lat, liveCameraRef.current.lng, liveCameraRef.current.zoom, 0);
  }, [expoMaps, mapLoaded, applyCamera]);

  const floodPolygons = useMemo(() => {
    const out: Array<{
      id: string;
      coordinates: Array<{ latitude: number; longitude: number }>;
      centerLat: number;
      centerLng: number;
    }> = [];
    for (const [idx, feat] of (avoidZonesGeoJson?.features ?? []).entries()) {
      const ring = feat?.geometry?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const coords = ring.map((pt: number[]) => ({
        latitude: Number(pt[1]),
        longitude: Number(pt[0]),
      }));
      const centerLat =
        coords.reduce((acc: number, c: { latitude: number }) => acc + c.latitude, 0) / coords.length;
      const centerLng =
        coords.reduce((acc: number, c: { longitude: number }) => acc + c.longitude, 0) / coords.length;
      out.push({
        id: `flood-zone-${idx}`,
        coordinates: coords,
        centerLat,
        centerLng,
      });
    }
    return out;
  }, [avoidZonesGeoJson]);

  const routeCoordinates = useMemo(() => {
    const coords: number[][] = routeGeoJson?.features?.[0]?.geometry?.coordinates ?? [];
    return coords
      .filter((pt) => Array.isArray(pt) && pt.length >= 2)
      .map((pt) => ({
        latitude: Number(pt[1]),
        longitude: Number(pt[0]),
      }));
  }, [routeGeoJson]);

  if (!expoMaps) {
    const [west, south, east, north] = viewState.bounds;
    const svgW = 360;
    const svgH = 260;
    const project = (lng: number, lat: number): [number, number] => {
      const x = ((lng - west) / Math.max(east - west, 1e-5)) * (svgW - 36) + 18;
      const y = (1 - (lat - south) / Math.max(north - south, 1e-5)) * (svgH - 36) + 18;
      return [x, y];
    };

    const dangerPolygons: Array<{ points: string; cx: number; cy: number }> = [];
    for (const feat of avoidZonesGeoJson?.features ?? []) {
      const ring = feat?.geometry?.coordinates?.[0];
      if (!Array.isArray(ring) || ring.length < 3) continue;
      const pts = ring.map((pt: number[]) => project(pt[0], pt[1]));
      const cx = pts.reduce((acc: number, p: number[]) => acc + p[0], 0) / pts.length;
      const cy = pts.reduce((acc: number, p: number[]) => acc + p[1], 0) / pts.length;
      dangerPolygons.push({
        points: pts.map((p: number[]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '),
        cx,
        cy,
      });
    }

    const routeCoords: number[][] = routeGeoJson?.features?.[0]?.geometry?.coordinates ?? [];
    const routePoints = routeCoords
      .map((pt) => {
        const [x, y] = project(pt[0], pt[1]);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const [sx, sy] = project(start.lng, start.lat);
    const destProj = destination ? project(destination.lng, destination.lat) : null;

    return (
      <View style={[styles.container, fillParent ? { flex: 1, height: '100%', borderRadius: 0, borderWidth: 0 } : { height }]}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${svgW} ${svgH}`}>
          {dangerPolygons.map((poly, idx) => (
            <React.Fragment key={`dz-${idx}`}>
              <Polygon
                points={poly.points}
                fill="rgba(239, 68, 68, 0.28)"
                stroke="#EF4444"
                strokeWidth={2}
              />
              <SvgText
                x={poly.cx}
                y={poly.cy + 3}
                fill="#B91C1C"
                fontSize={9}
                fontWeight="700"
                textAnchor="middle"
              >
                Danger
              </SvgText>
            </React.Fragment>
          ))}
          {routePoints ? (
            <>
              <Polyline
                points={routePoints}
                fill="none"
                stroke="rgba(0, 102, 232, 0.30)"
                strokeWidth={9}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Polyline
                points={routePoints}
                fill="none"
                stroke="#0284C7"
                strokeWidth={4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : null}
          <Circle cx={sx} cy={sy} r={7} fill="#0066E8" stroke="#FFFFFF" strokeWidth={2.5} />
          <SvgText x={sx} y={sy + 17} fill="#0F172A" fontSize={10} fontWeight="700" textAnchor="middle">
            Start
          </SvgText>
          {destProj ? (
            <>
              <Circle cx={destProj[0]} cy={destProj[1]} r={7} fill="#DC2626" stroke="#FFFFFF" strokeWidth={2.5} />
              <SvgText x={destProj[0]} y={destProj[1] + 17} fill="#0F172A" fontSize={10} fontWeight="700" textAnchor="middle">
                Dest
              </SvgText>
            </>
          ) : null}
        </Svg>
        <View style={styles.expoGoNotice}>
          <Text style={styles.expoGoNoticeText}>
            Vector preview ({dangerPolygons.length} flood zones) · Full native Expo Maps requires a Development Build
          </Text>
        </View>
      </View>
    );
  }

  const NativeMapView =
    Platform.OS === 'ios' ? expoMaps.AppleMaps.View : expoMaps.GoogleMaps.View;

  const polygons = floodPolygons.map((p) => ({
    id: p.id,
    coordinates: p.coordinates,
    color: 'rgba(239, 68, 68, 0.26)',
    lineColor: '#EF4444',
    lineWidth: 2.5,
  }));

  const polylines =
    routeCoordinates.length > 1
      ? [
          {
            id: 'alternate-route-border',
            coordinates: routeCoordinates,
            color: '#1D4ED8',
            width: 10,
          },
          {
            id: 'alternate-route-line',
            coordinates: routeCoordinates,
            color: '#38BDF8',
            width: 6,
          },
        ]
      : [];

  const hasValidUser =
    Boolean(userLocation) &&
    Number.isFinite(userLocation?.lat) &&
    Number.isFinite(userLocation?.lng);

  const markers = [
    ...(hasValidUser
      ? [
          {
            id: 'user-location-pin',
            coordinates: { latitude: userLocation!.lat, longitude: userLocation!.lng },
            title: 'Your Location',
            ...(Platform.OS === 'ios'
              ? { systemImage: 'location.circle.fill', tintColor: '#0066E8' }
              : {
                  snippet: userLocation?.label || 'Live GPS Position',
                  showCallout: false,
                  anchor: { x: 0.5, y: 0.5 },
                  zIndex: 12,
                  ...(pinIcons.user_location ? { icon: pinIcons.user_location } : {}),
                }),
          },
        ]
      : []),
    {
      id: 'start-pin',
      coordinates: { latitude: start.lat, longitude: start.lng },
      title: `Start: ${start.label}`,
      ...(Platform.OS === 'ios'
        ? { systemImage: 'mappin.circle.fill', tintColor: '#06B6D4' }
        : {
            snippet: 'Route Origin',
            showCallout: false,
            anchor: { x: 0.5, y: 0.5 },
            zIndex: 8,
            ...(pinIcons.user_location ? { icon: pinIcons.user_location } : {}),
          }),
    },
    ...(destination
      ? [
          {
            id: 'dest-pin',
            coordinates: { latitude: destination.lat, longitude: destination.lng },
            title: `Destination: ${destination.label}`,
            ...(Platform.OS === 'ios'
              ? { systemImage: 'flag.circle.fill', tintColor: '#1E293B' }
              : {
                  snippet: 'Selected Destination',
                  showCallout: false,
                  anchor: { x: 0.5, y: 0.5 },
                  zIndex: 11,
                  ...(pinIcons.report_pin ? { icon: pinIcons.report_pin } : {}),
                }),
          },
        ]
      : []),
    ...floodPolygons.map((p, idx) => ({
      id: `danger-label-${idx}`,
      coordinates: { latitude: p.centerLat, longitude: p.centerLng },
      title: 'Danger · Flood Area',
      ...(Platform.OS === 'ios'
        ? { systemImage: 'water.waves', tintColor: '#DC2626' }
        : {
            snippet: 'Reported Flood Avoid Zone (~150 m)',
            showCallout: false,
            anchor: { x: 0.5, y: 0.5 },
            zIndex: 6,
            ...(pinIcons.flood_flow ? { icon: pinIcons.flood_flow } : {}),
          }),
    })),
  ];

  return (
    <View
      style={[
        styles.container,
        fillParent ? { flex: 1, height: '100%', borderRadius: 0, borderWidth: 0 } : { height },
      ]}
      onTouchStart={() => {
        programmaticUntilRef.current = 0;
        onMapTouchStateChange?.(true);
      }}
      onTouchEnd={() => onMapTouchStateChange?.(false)}
      onTouchCancel={() => onMapTouchStateChange?.(false)}
    >
      <NativeMapView
        ref={mapRef}
        style={styles.map}
        colorScheme={
          Platform.OS === 'android'
            ? expoMaps.GoogleMaps.MapColorScheme.LIGHT
            : expoMaps.AppleMaps.MapColorScheme.LIGHT
        }
        cameraPosition={initialCameraRef.current}
        polygons={polygons}
        polylines={polylines}
        markers={markers}
        onMapLoaded={() => setMapLoaded(true)}
        onCameraMove={(evt: { coordinates?: { latitude?: number; longitude?: number }; zoom?: number }) => {
          if (Date.now() < programmaticUntilRef.current) return;
          const lat = evt?.coordinates?.latitude;
          const lng = evt?.coordinates?.longitude;
          const z = evt?.zoom;
          if (
            typeof lat === 'number' &&
            typeof lng === 'number' &&
            Number.isFinite(lat) &&
            Number.isFinite(lng)
          ) {
            liveCameraRef.current = {
              lat,
              lng,
              zoom: typeof z === 'number' && Number.isFinite(z) ? z : liveCameraRef.current.zoom,
            };
          }
        }}
        onMapClick={(event: { coordinates?: { latitude?: number; longitude?: number } }) => {
          const lat = event?.coordinates?.latitude;
          const lng = event?.coordinates?.longitude;
          if (typeof lat === 'number' && typeof lng === 'number' && onSelectDestinationCoords) {
            onSelectDestinationCoords({ lat, lng });
          }
        }}
        onCircleClick={(event: { clickCoordinates?: { latitude?: number; longitude?: number } }) => {
          const lat = event?.clickCoordinates?.latitude;
          const lng = event?.clickCoordinates?.longitude;
          if (typeof lat === 'number' && typeof lng === 'number' && onSelectDestinationCoords) {
            onSelectDestinationCoords({ lat, lng });
          }
        }}
        {...(Platform.OS === 'android'
          ? {
              onMapLongClick: (event: { coordinates?: { latitude?: number; longitude?: number } }) => {
                const lat = event?.coordinates?.latitude;
                const lng = event?.coordinates?.longitude;
                if (typeof lat === 'number' && typeof lng === 'number' && onSelectDestinationCoords) {
                  onSelectDestinationCoords({ lat, lng });
                }
              },
              onPOIClick: (event: { name?: string; coordinates?: { latitude?: number; longitude?: number } }) => {
                const lat = event?.coordinates?.latitude;
                const lng = event?.coordinates?.longitude;
                if (typeof lat === 'number' && typeof lng === 'number' && onSelectDestinationCoords) {
                  onSelectDestinationCoords({
                    lat,
                    lng,
                    label: event?.name ? String(event.name).trim() : undefined,
                  });
                }
              },
            }
          : {})}
        uiSettings={{
          compassEnabled: false,
          myLocationButtonEnabled: false,
          ...(Platform.OS === 'android'
            ? {
                zoomControlsEnabled: false,
                mapToolbarEnabled: false,
                scrollGesturesEnabled: true,
                zoomGesturesEnabled: true,
                scrollGesturesEnabledDuringRotateOrZoom: true,
              }
            : {}),
        }}
        properties={{
          isMyLocationEnabled: false,
          ...(Platform.OS === 'android'
            ? { mapType: expoMaps.GoogleMaps.MapType.NORMAL }
            : { mapType: expoMaps.AppleMaps.MapType.STANDARD }),
        }}
      />

      {/* Google Maps-style floating Pin Center, Zoom & Re-center buttons */}
      <View style={[styles.rightControls, { bottom: controlsBottomOffset }]}>
        {onSelectDestinationCoords && !activeNavigation ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Drop destination pin at map center"
            onPress={() => {
              const cur = liveCameraRef.current;
              onSelectDestinationCoords({ lat: cur.lat, lng: cur.lng });
            }}
            style={styles.controlRoundBtn}
          >
            <Ionicons name="pin" size={18} color="#DC2626" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Recenter route view"
          onPress={() => applyCamera(viewState.centerLat, viewState.centerLng, viewState.zoom, 360)}
          style={styles.controlRoundBtn}
        >
          <Ionicons name="locate" size={18} color="#0066E8" />
        </TouchableOpacity>
        <View style={styles.zoomStack}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom in map"
            onPress={() => {
              const cur = liveCameraRef.current;
              applyCamera(cur.lat, cur.lng, Math.min(19.5, +(cur.zoom + 0.9).toFixed(2)), 220);
            }}
            style={[styles.zoomBtn, styles.zoomDivider]}
          >
            <Ionicons name="add" size={18} color="#0F172A" />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Zoom out map"
            onPress={() => {
              const cur = liveCameraRef.current;
              applyCamera(cur.lat, cur.lng, Math.max(4.0, +(cur.zoom - 0.9).toFixed(2)), 220);
            }}
            style={styles.zoomBtn}
          >
            <Ionicons name="remove" size={18} color="#0F172A" />
          </TouchableOpacity>
        </View>
      </View>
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
    backgroundColor: '#EFF6FF',
    position: 'relative',
  },
  map: {
    flex: 1,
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
  expoGoNotice: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  expoGoNoticeText: {
    color: '#0F172A',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
});
