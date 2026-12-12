import type React from 'react';
import type { HistoricalHotspot, Incident, Ward } from '@floodguard/shared';

export interface MapUserLocation {
  lat: number;
  lng: number;
  label?: string;
  accuracyMeters?: number;
}

export interface CitizenFloodMapProps {
  incidents?: Incident[];
  wards?: Ward[];
  hotspots?: HistoricalHotspot[];
  userLocation?: MapUserLocation | null;
  selectedIncidentId?: string;
  showVerified?: boolean;
  showUnverified?: boolean;
  showHistorical?: boolean;
  rainfallMmHr?: number;
  zoom?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onSelectIncident?: (id: string) => void;
  onSelectMapCoords?: (coords: { lat: number; lng: number }) => void;
  onMapTouchStateChange?: (interacting: boolean) => void;
  pinOverride?: { mapX: number; mapY: number; lat?: number; lng?: number; label?: string };
  focusWard?: Ward;
  searchFocusWard?: Ward;
  height?: number;
  fillParent?: boolean;
  hideTopBadge?: boolean;
  controlsBottomOffset?: number;
  fallback?: React.ReactNode;
}
