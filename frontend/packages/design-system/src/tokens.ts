export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low';
export type IncidentStatus =
  | 'unverified'
  | 'verified'
  | 'acknowledged'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'rejected'
  | 'closed';

export const colors = {
  brand: {
    cyan: '#06B6D4',
    cyanBright: '#22D3EE',
    blue: '#0EA5E9',
    blueDeep: '#0284C7',
    teal: '#0D9488',
    tealMuted: '#14B8A6',
  },
  authority: {
    bgPrimary: '#060D1A',
    bgSecondary: '#0B1528',
    bgElevated: '#111F38',
    bgHover: '#172947',
    borderSubtle: '#1B2E4B',
    borderStrong: '#29436B',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    textMuted: '#64748B',
  },
  citizen: {
    bgPrimary: '#F4F7FB',
    bgSurface: '#FFFFFF',
    bgSubtle: '#EFF4FA',
    borderSubtle: '#E2E8F0',
    borderStrong: '#CBD5E1',
    textPrimary: '#0A1628',
    textSecondary: '#475569',
    textMuted: '#64748B',
  },
  severity: {
    critical: {
      hex: '#EF4444',
      softBgDark: 'rgba(239, 68, 68, 0.14)',
      softBgLight: '#FEF2F2',
      border: 'rgba(239, 68, 68, 0.35)',
      textDark: '#FCA5A5',
      textLight: '#B91C1C',
      label: 'CRITICAL',
      code: 'SEV-1',
    },
    high: {
      hex: '#F97316',
      softBgDark: 'rgba(249, 115, 22, 0.14)',
      softBgLight: '#FFF7ED',
      border: 'rgba(249, 115, 22, 0.35)',
      textDark: '#FDBA74',
      textLight: '#C2410C',
      label: 'HIGH',
      code: 'SEV-2',
    },
    medium: {
      hex: '#F59E0B',
      softBgDark: 'rgba(245, 158, 11, 0.14)',
      softBgLight: '#FFFBEB',
      border: 'rgba(245, 158, 11, 0.35)',
      textDark: '#FCD34D',
      textLight: '#B45309',
      label: 'MEDIUM',
      code: 'SEV-3',
    },
    low: {
      hex: '#10B981',
      softBgDark: 'rgba(16, 185, 129, 0.14)',
      softBgLight: '#ECFDF5',
      border: 'rgba(16, 185, 129, 0.35)',
      textDark: '#6EE7B7',
      textLight: '#047857',
      label: 'LOW',
      code: 'SEV-4',
    },
  },
  status: {
    unverified: { hex: '#94A3B8', label: 'Unverified' },
    verified: { hex: '#0EA5E9', label: 'Verified' },
    acknowledged: { hex: '#38BDF8', label: 'Acknowledged' },
    assigned: { hex: '#8B5CF6', label: 'Team Assigned' },
    in_progress: { hex: '#F59E0B', label: 'In Progress' },
    resolved: { hex: '#10B981', label: 'Resolved' },
    rejected: { hex: '#EF4444', label: 'Rejected' },
    closed: { hex: '#64748B', label: 'Closed' },
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radii = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  pill: 9999,
} as const;

export const typography = {
  fontSans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontMono: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, monospace",
  sizes: {
    xs: 11,
    sm: 13,
    base: 15,
    lg: 17,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
} as const;

export function getSeverityMeta(severity: SeverityLevel) {
  return colors.severity[severity];
}

export function getStatusMeta(status: IncidentStatus) {
  return colors.status[status];
}
