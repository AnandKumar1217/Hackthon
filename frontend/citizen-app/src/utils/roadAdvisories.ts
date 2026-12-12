import type { IncidentStatus, SeverityLevel } from '@floodguard/design-system';
import type { Evidence, Incident, Report } from '@floodguard/shared';
import { getIncidentSymbolSpec, type IncidentSymbolKind } from './incidentSymbols';
import { haversineKm } from './deviceLocation';

export interface ConsolidatedRoadAdvisory {
  key: string;
  primaryIncidentId: string;
  placeTitle: string;
  wardName: string;
  lat: number;
  lng: number;
  symbolKind: IncidentSymbolKind;
  typeLabel: string;
  severity: SeverityLevel;
  status: IncidentStatus;
  isCleared: boolean;
  isUnverified: boolean;
  reportCount: number;
  photoCount: number;
  /** Consolidated single best photo for this affected place (real uploaded photo prioritized over SVG fallback) */
  primaryPhoto: Evidence | null;
  avoidPrompt: string;
  headline: string;
  detailText: string;
  dangerBadgeLabel: string;
  dangerColor: string;
  dangerBg: string;
  updatedAt: string;
}

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function normalizePlaceKey(addressLabel: string, wardName: string): string {
  const streetPart = (addressLabel || wardName || 'bengaluru')
    .toLowerCase()
    .replace(/\b(gate\s*\d+|near|opp|opposite|lane\s*\d+|phase\s*\d+)\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join('-');
  const wardPart = (wardName || '')
    .split('/')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .trim();
  return `${wardPart}::${streetPart || 'road'}`;
}

function pickBestConsolidatedPhoto(photos: Evidence[]): Evidence | null {
  if (photos.length === 0) return null;
  const deduped: Evidence[] = [];
  const seen = new Set<string>();
  for (const ev of photos) {
    const uri = (ev.url || ev.thumbnailUrl || '').trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    deduped.push(ev);
  }
  const sorted = [...deduped].sort((a, b) => {
    const aReal = !a.isSimulatedAsset && !(a.url || '').startsWith('data:image/svg+xml');
    const bReal = !b.isSimulatedAsset && !(b.url || '').startsWith('data:image/svg+xml');
    if (aReal !== bReal) return aReal ? -1 : 1;
    return Date.parse(b.capturedAt || '') - Date.parse(a.capturedAt || '');
  });
  return sorted[0] ?? null;
}

export function getDynamicRoadAdvisoryCopy(params: {
  isCleared: boolean;
  status: IncidentStatus;
  severity: SeverityLevel;
  symbolKind: IncidentSymbolKind;
}): {
  avoidPrompt: string;
  headline: string;
  detailText: string;
  dangerBadgeLabel: string;
  dangerColor: string;
  dangerBg: string;
} {
  const { isCleared, status, severity, symbolKind } = params;

  if (isCleared) {
    const clearedDetailByType: Record<IncidentSymbolKind, string> = {
      accident:
        'The traffic accident obstruction on this road has been cleared and lanes are reopening. Drive with caution.',
      flood_flow:
        'Floodwater on this road has receded and traffic is moving again. Watch for wet patches or silt.',
      lake_breach:
        'Lake/channel overflow onto this road has subsided. Road conditions have stabilized; stay alert near the embankment.',
      drain_overflow:
        'Stormwater drain overflow has been cleared by field crews. Watch for damp pavement near drain grates.',
      underpass:
        'Underpass water has been pumped out and normal movement has resumed. Verify clearance before entering.',
      basement:
        'Water intrusion near roadside buildings has been contained and the frontage road is clear.',
      tree_hazard:
        'Fallen tree debris has been cleared and this road segment is open again.',
    };
    return {
      avoidPrompt: 'Road cleared · Normal travel resuming',
      headline: 'Incident Cleared — Road Reopened',
      detailText: clearedDetailByType[symbolKind],
      dangerBadgeLabel: 'Cleared',
      dangerColor: '#047857',
      dangerBg: '#ECFDF5',
    };
  }

  const dangerMeta: Record<SeverityLevel, { label: string; color: string; bg: string }> = {
    critical: { label: 'Critical Danger', color: '#B91C1C', bg: '#FEF2F2' },
    high: { label: 'High Danger', color: '#C2410C', bg: '#FFF7ED' },
    medium: { label: 'Moderate Watch', color: '#B45309', bg: '#FFFBEB' },
    low: { label: 'Low Caution', color: '#0369A1', bg: '#E0F2FE' },
  };
  const dm = dangerMeta[severity];

  const isSevere = severity === 'critical' || severity === 'high';
  const avoidPrompt = isSevere
    ? 'Please try to avoid this road completely'
    : 'Please try to avoid this road if possible';

  const typeDetailMap: Record<IncidentSymbolKind, { severe: string; moderate: string }> = {
    accident: {
      severe:
        'Severe road accident / vehicle collision reported. Please try to avoid this road — emergency crews and diversions are active.',
      moderate:
        'Minor vehicle accident causing lane blockage and delays. Please try to avoid this road and take an alternate route.',
    },
    flood_flow: {
      severe:
        'Deep waterlogging across the carriageway with vehicle stall risk. Please try to avoid this road — do not drive or wade through deep water.',
      moderate:
        'Surface floodwater slowing traffic along this stretch. Please try to avoid this road or use a drier detour.',
    },
    lake_breach: {
      severe:
        'Lake or canal bund overflow rushing over the road. Please try to avoid this road completely due to fast-flowing water.',
      moderate:
        'Overflow from nearby lake channel reaching the roadway. Please try to avoid this road until water recedes.',
    },
    drain_overflow: {
      severe:
        'Heavy stormwater drain backflow flooding lanes and hiding open grates. Please try to avoid this road.',
      moderate:
        'Roadside drain surcharge spilling water across the lane edge. Please try to avoid this road if alternate streets are open.',
    },
    underpass: {
      severe:
        'Underpass deeply submerged with rising water. Please try to avoid this road — never enter a flooded underpass.',
      moderate:
        'Water accumulating at the underpass approach. Please try to avoid this underpass until pumping is complete.',
    },
    basement: {
      severe:
        'Heavy runoff flooding building access and roadside parking ramps. Please try to avoid this road to let pumps operate safely.',
      moderate:
        'Localized runoff pooling near roadside properties. Please try to avoid this frontage lane where possible.',
    },
    tree_hazard: {
      severe:
        'Fallen tree and storm hazard (possible live cables) blocking the road. Please try to avoid this road completely.',
      moderate:
        'Collapsed branch partially obstructing traffic movement. Please try to avoid this road until cleared.',
    },
  };

  const crewNote =
    status === 'in_progress'
      ? ' Clearance crew is currently working on site.'
      : status === 'assigned'
        ? ' Response team has been assigned.'
        : status === 'unverified' || status === 'acknowledged'
          ? ' Citizen report pending field verification.'
          : '';

  const baseCopy = isSevere ? typeDetailMap[symbolKind].severe : typeDetailMap[symbolKind].moderate;
  const headline = isSevere
    ? `${dm.label} · Avoid Road`
    : `${dm.label} · Caution`;

  return {
    avoidPrompt,
    headline,
    detailText: `${baseCopy}${crewNote}`,
    dangerBadgeLabel: dm.label,
    dangerColor: dm.color,
    dangerBg: dm.bg,
  };
}

/**
 * Consolidates multiple incidents/reports affecting the same road or location
 * into one advisory entry with a single consolidated user-uploaded photo.
 */
export function buildConsolidatedRoadAdvisories(
  incidents: Incident[],
  reports: Report[],
): ConsolidatedRoadAdvisory[] {
  const validIncidents = incidents.filter((inc) => inc.status !== 'rejected');

  type GroupBucket = {
    key: string;
    incidents: Incident[];
    photos: Evidence[];
    reportIds: Set<string>;
  };

  const buckets: GroupBucket[] = [];

  for (const inc of validIncidents) {
    const key = normalizePlaceKey(inc.addressLabel, inc.wardName);
    const matched = buckets.find((b) => {
      if (b.key === key) return true;
      const anchor = b.incidents[0];
      if (!anchor) return false;
      if (
        Number.isFinite(anchor.lat) &&
        Number.isFinite(anchor.lng) &&
        Number.isFinite(inc.lat) &&
        Number.isFinite(inc.lng)
      ) {
        return haversineKm(anchor.lat, anchor.lng, inc.lat, inc.lng) <= 0.25;
      }
      return false;
    });

    const linkedReports = reports.filter(
      (r) => r.incidentId === inc.id || inc.linkedReportIds.includes(r.id),
    );
    const photoCandidates: Evidence[] = [
      ...(inc.evidence ?? []).filter((e) => e.type === 'photo' && (e.url || e.thumbnailUrl)),
      ...linkedReports.flatMap((r) =>
        (r.evidence ?? []).filter((e) => e.type === 'photo' && (e.url || e.thumbnailUrl)),
      ),
    ];

    if (matched) {
      matched.incidents.push(inc);
      matched.photos.push(...photoCandidates);
      inc.linkedReportIds.forEach((id) => matched.reportIds.add(id));
      linkedReports.forEach((r) => matched.reportIds.add(r.id));
    } else {
      const reportIds = new Set<string>([
        ...(inc.linkedReportIds ?? []),
        ...linkedReports.map((r) => r.id),
      ]);
      buckets.push({
        key,
        incidents: [inc],
        photos: photoCandidates,
        reportIds,
      });
    }
  }

  const advisories: ConsolidatedRoadAdvisory[] = buckets.map((bucket) => {
    // Active incidents take priority over cleared ones within a bucket
    const activeInBucket = bucket.incidents.filter(
      (i) => i.status !== 'resolved' && i.status !== 'closed',
    );
    const pool = activeInBucket.length > 0 ? activeInBucket : bucket.incidents;
    const isCleared = activeInBucket.length === 0;

    // Pick highest-severity & most-recent incident as primary representative
    const primary = [...pool].sort((a, b) => {
      const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt);
    })[0];

    const spec = getIncidentSymbolSpec(primary);
    const isUnverified =
      !isCleared &&
      activeInBucket.every((i) => i.status === 'unverified' || i.status === 'acknowledged');
    const primaryPhoto = pickBestConsolidatedPhoto(bucket.photos);
    const uniquePhotoCount = new Set(
      bucket.photos.map((p) => (p.url || p.thumbnailUrl || '').trim()).filter(Boolean),
    ).size;

    const latestUpdatedAt = bucket.incidents
      .map((i) => i.updatedAt || i.createdAt)
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];

    const copy = getDynamicRoadAdvisoryCopy({
      isCleared,
      status: primary.status,
      severity: primary.severity,
      symbolKind: spec.kind,
    });

    return {
      key: bucket.key,
      primaryIncidentId: primary.id,
      placeTitle: primary.addressLabel || primary.wardName,
      wardName: primary.wardName.split('/')[0].trim(),
      lat: primary.lat,
      lng: primary.lng,
      symbolKind: spec.kind,
      typeLabel: spec.shortLabel,
      severity: primary.severity,
      status: primary.status,
      isCleared,
      isUnverified,
      reportCount: Math.max(1, bucket.reportIds.size, bucket.incidents.length),
      photoCount: uniquePhotoCount,
      primaryPhoto,
      avoidPrompt: copy.avoidPrompt,
      headline: copy.headline,
      detailText: copy.detailText,
      dangerBadgeLabel: copy.dangerBadgeLabel,
      dangerColor: copy.dangerColor,
      dangerBg: copy.dangerBg,
      updatedAt: latestUpdatedAt || primary.createdAt,
    };
  });

  // Sort: Active critical/high first, then medium/low, then cleared roads below
  return advisories.sort((a, b) => {
    if (a.isCleared !== b.isCleared) return a.isCleared ? 1 : -1;
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
}
