import type { Incident, Ward } from '@floodguard/shared';

export type IncidentSymbolKind =
  | 'flood_flow'
  | 'lake_breach'
  | 'drain_overflow'
  | 'underpass'
  | 'basement'
  | 'tree_hazard'
  | 'accident';

export interface IncidentSymbolSpec {
  kind: IncidentSymbolKind;
  shortLabel: string;
  color: string;
  appleSystemImage: string;
  /** Inline SVG paths scaled for a 24x24 viewBox (rendered crisp white inside marker badge) */
  svgMarkup: string;
}

export const INCIDENT_SYMBOL_SPECS: Record<IncidentSymbolKind, IncidentSymbolSpec> = {
  flood_flow: {
    kind: 'flood_flow',
    shortLabel: 'Flood Water',
    color: '#0284C7',
    appleSystemImage: 'water.waves',
    svgMarkup:
      '<path d="M3 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0M3 13c2-2 4-2 6 0s4 2 6 0 4-2 6 0M4 18c2-1.5 3.5-1.5 5 0s3.5 1.5 5 0 3.5-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',
  },
  lake_breach: {
    kind: 'lake_breach',
    shortLabel: 'Lake Breach',
    color: '#0369A1',
    appleSystemImage: 'water.waves.and.arrow.trianglehead.up',
    svgMarkup:
      '<path d="M12 4l-2.4 3.4a2.8 2.8 0 1 0 4.8 0L12 4z" fill="#fff"/><path d="M3 14c2-2 4-2 6 0s4 2 6 0 4-2 6 0M4 18.5c2-1.6 3.8-1.6 5.5 0s3.5 1.6 5.2 0 3.3-1.6 5.3 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>',
  },
  drain_overflow: {
    kind: 'drain_overflow',
    shortLabel: 'Drain Overflow',
    color: '#0D9488',
    appleSystemImage: 'drop.triangle.fill',
    svgMarkup:
      '<rect x="5" y="14" width="14" height="5" rx="1.5" fill="none" stroke="#fff" stroke-width="1.9"/><path d="M9 14.5v4M12 14.5v4M15 14.5v4M12 13V5M7 9.5C7 6.5 9.5 5 11.5 5M17 9.5C17 6.5 14.5 5 12.5 5" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>',
  },
  underpass: {
    kind: 'underpass',
    shortLabel: 'Underpass',
    color: '#4F46E5',
    appleSystemImage: 'road.lanes',
    svgMarkup:
      '<path d="M4 7h16M5 7v8h2.5v-3.5a4.5 4.5 0 0 1 9 0V15H19V7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 18.5c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>',
  },
  basement: {
    kind: 'basement',
    shortLabel: 'Building Flood',
    color: '#D97706',
    appleSystemImage: 'house.fill',
    svgMarkup:
      '<path d="M4 11l8-6.5L20 11v5H4v-5z" fill="#fff"/><path d="M3 19c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/>',
  },
  tree_hazard: {
    kind: 'tree_hazard',
    shortLabel: 'Tree / Hazard',
    color: '#EA580C',
    appleSystemImage: 'exclamationmark.triangle.fill',
    svgMarkup:
      '<path d="M12 4.5L3.8 18.5h16.4L12 4.5z" fill="none" stroke="#fff" stroke-width="2.1" stroke-linejoin="round"/><path d="M12 10v4" stroke="#fff" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="16.2" r="1.1" fill="#fff"/>',
  },
  accident: {
    kind: 'accident',
    shortLabel: 'Accident',
    color: '#DC2626',
    appleSystemImage: 'car.2.fill',
    svgMarkup:
      '<path d="M6.5 11.5l1.6-3.2h6.8l1.6 3.2M4.5 11.5h15a1.5 1.5 0 0 1 1.5 1.5v3.2H3V13a1.5 1.5 0 0 1 1.5-1.5z" fill="#fff"/><circle cx="7" cy="17" r="1.7" fill="#DC2626" stroke="#fff" stroke-width="1.3"/><circle cx="17" cy="17" r="1.7" fill="#DC2626" stroke="#fff" stroke-width="1.3"/><path d="M17.5 6.5l2-1.5M18.5 8.5l2.5-.5" stroke="#FDE047" stroke-width="1.8" stroke-linecap="round"/>',
  },
};

export function resolveIncidentSymbolKind(
  inc: Pick<Incident, 'category' | 'title' | 'summary' | 'addressLabel'>,
): IncidentSymbolKind {
  const haystack = `${inc.title ?? ''} ${inc.summary ?? ''} ${inc.addressLabel ?? ''}`.toLowerCase();

  if (/\b(accident|collision|crash|pile[\s-]?up|wreck|injured|hit\b|vehicle collision)\b/.test(haystack)) {
    return 'accident';
  }

  switch (inc.category) {
    case 'underpass_submersion':
      return 'underpass';
    case 'drain_overflow':
      return 'drain_overflow';
    case 'basement_flooding':
      return 'basement';
    case 'lake_swd_breach':
      return 'lake_breach';
    case 'tree_fall_flooding':
      return 'tree_hazard';
    case 'road_waterlogging':
      break;
    default:
      break;
  }

  if (/\b(underpass|subway|tunnel|flyover loop)\b/.test(haystack)) return 'underpass';
  if (/\b(drain|culvert|sewer|manhole|gutter)\b/.test(haystack)) return 'drain_overflow';
  if (/\b(basement|apartment|building|house|home|hospital|parking)\b/.test(haystack)) return 'basement';
  if (/\b(lake|bund|breach|rajakaluve|canal)\b/.test(haystack)) return 'lake_breach';
  if (/\b(tree|branch|pole|live wire|power line|blockage)\b/.test(haystack)) return 'tree_hazard';

  return 'flood_flow';
}

export function getIncidentSymbolSpec(
  inc: Pick<Incident, 'category' | 'title' | 'summary' | 'addressLabel'>,
): IncidentSymbolSpec {
  return INCIDENT_SYMBOL_SPECS[resolveIncidentSymbolKind(inc)];
}

/**
 * Project a WGS84 lat/lng onto the 1000x860 schematic Bengaluru SVG canvas.
 */
export function projectLatLngToSchematic(
  lat: number,
  lng: number,
  wards: Ward[],
): { mapX: number; mapY: number } {
  if (wards.length > 0) {
    let best = wards[0];
    let bestDist = Infinity;
    for (const w of wards) {
      const d = (w.centerLat - lat) ** 2 + (w.centerLng - lng) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = w;
      }
    }
    const dLat = lat - best.centerLat;
    const dLng = lng - best.centerLng;
    // Approx ~4500 px per degree in schematic Bengaluru grid
    const x = Math.max(40, Math.min(960, best.mapX + dLng * 4600));
    const y = Math.max(40, Math.min(820, best.mapY - dLat * 4600));
    return { mapX: x, mapY: y };
  }
  const x = Math.max(40, Math.min(960, 500 + (lng - 77.6) * 4200));
  const y = Math.max(40, Math.min(820, 440 - (lat - 12.97) * 4200));
  return { mapX: x, mapY: y };
}
