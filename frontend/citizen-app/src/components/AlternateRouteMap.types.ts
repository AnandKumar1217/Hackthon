import type { Incident } from '@floodguard/shared';

export interface RoutePoint {
  label: string;
  lat: number;
  lng: number;
}

export interface AlternateRouteMapProps {
  start: RoutePoint;
  destination?: RoutePoint | null;
  userLocation?: { lat: number; lng: number; label?: string } | null;
  incidents?: Incident[];
  routeGeoJson: any | null;
  avoidZonesGeoJson: any | null;
  height?: number;
  fillParent?: boolean;
  controlsBottomOffset?: number;
  activeNavigation?: boolean;
  onSelectDestinationCoords?: (coords: { lat: number; lng: number; label?: string }) => void;
  onMapTouchStateChange?: (interacting: boolean) => void;
}
