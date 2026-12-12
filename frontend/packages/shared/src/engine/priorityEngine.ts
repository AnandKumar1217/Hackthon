import type { SeverityLevel } from '@floodguard/design-system';
import type { IncidentCategory, PriorityFactor, PriorityScore, Ward } from '../types';

export interface FPIWeights {
  severity: number;
  exposure: number;
  drainageVulnerability: number;
  confidence: number;
}

export const DEFAULT_FPI_WEIGHTS: FPIWeights = {
  severity: 0.35,
  exposure: 0.30,
  drainageVulnerability: 0.20,
  confidence: 0.15,
};

const SEVERITY_BASE: Record<SeverityLevel, number> = {
  critical: 96,
  high: 78,
  medium: 52,
  low: 28,
};

export function computePriorityScore(params: {
  incidentId: string;
  severity: SeverityLevel;
  exposureEstimateResidents: number;
  confidenceScore: number;
  ward: Ward;
  linkedReportCount: number;
  weights?: FPIWeights;
}): PriorityScore {
  const weights = params.weights ?? DEFAULT_FPI_WEIGHTS;
  const sevScore = SEVERITY_BASE[params.severity];
  const expNormalized = Math.min(100, Math.round((params.exposureEstimateResidents / 2500) * 100));
  const drainageScore = Math.round(
    params.ward.vulnerabilityIndex * 0.55 + params.ward.drainageBottleneckScore * 0.45
  );
  const confScore = Math.min(
    100,
    Math.round(params.confidenceScore * 85 + Math.min(15, params.linkedReportCount * 4))
  );

  // Client offline/mock FPI approximation intentionally mirrors the backend 5-factor policy priors
  // (0.30/0.25/0.20/0.15/0.10 -> folded 4-factor client weights when infra score is unavailable offline),
  // with an explicit life-safety floor (86) for critical emergencies so mock-mode triage remains safe.
  const rawFpi =
    sevScore * weights.severity +
    expNormalized * weights.exposure +
    drainageScore * weights.drainageVulnerability +
    confScore * weights.confidence;

  const emergencyOverrideApplied = params.severity === 'critical';
  const baseFloor = emergencyOverrideApplied ? 86 : 10;
  const fpi = Math.max(baseFloor, Math.min(99, Math.round(rawFpi)));

  const rankBand: PriorityScore['rankBand'] =
    fpi >= 80
      ? 'P1-Immediate'
      : fpi >= 62
        ? 'P2-Urgent'
        : fpi >= 42
          ? 'P3-Scheduled'
          : 'P4-Monitor';

  const factors: PriorityFactor[] = [
    {
      label: 'Water Depth & Hazard Severity',
      weight: weights.severity,
      score: sevScore,
      rationale: `${params.severity.toUpperCase()} severity tier based on reported submersion & mobility risk`,
    },
    {
      label: 'Population & Corridor Exposure',
      weight: weights.exposure,
      score: expNormalized,
      rationale: `Est. ~${params.exposureEstimateResidents.toLocaleString()} affected commuters/residents nearby`,
    },
    {
      label: 'Ward Drainage Vulnerability',
      weight: weights.drainageVulnerability,
      score: drainageScore,
      rationale: `${params.ward.name} historical bottleneck index (${params.ward.drainageBottleneckScore}/100)`,
    },
    {
      label: 'Evidence Corroboration & Confidence',
      weight: weights.confidence,
      score: confScore,
      rationale: `${Math.round(params.confidenceScore * 100)}% AI advisory confidence across ${params.linkedReportCount} linked report(s)`,
    },
  ];

  return {
    incidentId: params.incidentId,
    fpi,
    rankBand,
    factors,
    emergencyOverrideApplied,
    computedAt: new Date().toISOString(),
  };
}

/**
 * Generates crisp inline SVG data URIs representing synthetic flood scene photos
 * so evidence previews work offline with zero external image link failures.
 */
export function buildSyntheticEvidenceSvg(params: {
  title: string;
  category: IncidentCategory;
  severity: SeverityLevel;
  locationLabel: string;
}): string {
  const sky = params.severity === 'critical' ? '#1E293B' : '#334155';
  const water =
    params.severity === 'critical'
      ? '#0EA5E9'
      : params.severity === 'high'
        ? '#0284C7'
        : '#38BDF8';
  const badgeColor =
    params.severity === 'critical'
      ? '#EF4444'
      : params.severity === 'high'
        ? '#F97316'
        : params.severity === 'medium'
          ? '#F59E0B'
          : '#10B981';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="380" viewBox="0 0 640 380">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${sky}"/>
      <stop offset="100%" stop-color="#475569"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${water}" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#0C4A6E" stop-opacity="0.95"/>
    </linearGradient>
  </defs>
  <rect width="640" height="230" fill="url(#sky)"/>
  <rect x="36" y="74" width="110" height="156" rx="4" fill="#1E293B"/>
  <rect x="165" y="45" width="135" height="185" rx="4" fill="#0F172A"/>
  <rect x="330" y="92" width="120" height="138" rx="4" fill="#1E293B"/>
  <rect x="475" y="60" width="130" height="170" rx="4" fill="#0F172A"/>
  <g fill="#FDE047" opacity="0.55">
    <rect x="52" y="92" width="16" height="14"/><rect x="82" y="92" width="16" height="14"/>
    <rect x="184" y="68" width="18" height="14"/><rect x="218" y="68" width="18" height="14"/>
    <rect x="348" y="114" width="16" height="14"/><rect x="494" y="84" width="18" height="14"/>
  </g>
  <rect y="220" width="640" height="160" fill="url(#water)"/>
  <path d="M0 245 Q80 235 160 245 T320 245 T480 245 T640 245" stroke="#BAE6FD" stroke-width="2.5" fill="none" opacity="0.7"/>
  <path d="M0 285 Q90 274 180 285 T360 285 T540 285 T640 285" stroke="#7DD3FC" stroke-width="2" fill="none" opacity="0.6"/>
  <rect x="235" y="205" width="140" height="44" rx="10" fill="#E2E8F0"/>
  <rect x="255" y="185" width="90" height="26" rx="6" fill="#CBD5E1"/>
  <circle cx="265" cy="248" r="14" fill="#0F172A"/>
  <circle cx="345" cy="248" r="14" fill="#0F172A"/>
  <rect x="18" y="18" width="248" height="30" rx="6" fill="rgba(6,13,26,0.82)"/>
  <text x="30" y="37" fill="#E2E8F0" font-family="sans-serif" font-size="12" font-weight="600">SIMULATED CITIZEN PHOTO EVIDENCE</text>
  <rect x="518" y="18" width="104" height="28" rx="14" fill="${badgeColor}"/>
  <text x="570" y="36" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-size="12" font-weight="700">${params.severity.toUpperCase()}</text>
  <rect x="18" y="328" width="604" height="36" rx="8" fill="rgba(6,13,26,0.84)"/>
  <text x="30" y="351" fill="#F8FAFC" font-family="sans-serif" font-size="13" font-weight="600">${escapeXml(params.locationLabel)} • ${escapeXml(params.title)}</text>
</svg>`;

  return `data:image/svg+xml;base64,${toBase64Utf8(svg)}`;
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
