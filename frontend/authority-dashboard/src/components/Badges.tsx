import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Flame,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Truck,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { getSeverityMeta, type IncidentStatus, type SeverityLevel } from '@floodguard/design-system';

export function BrandLogo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#2563EB" />
      <path
        d="M20 7.5L30.5 12.2V20.4C30.5 26.8 26 32.3 20 34C14 32.3 9.5 26.8 9.5 20.4V12.2L20 7.5Z"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinejoin="round"
        fill="rgba(255, 255, 255, 0.14)"
      />
      <path
        d="M15.2 20.2L18.5 23.4L25 16.9"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const SEVERITY_BADGE_MAP: Record<
  SeverityLevel,
  { label: string; bg: string; text: string; border: string; Icon: React.ComponentType<{ size?: number }> }
> = {
  critical: { label: 'Critical', bg: '#FEF2F2', text: '#DC2626', border: '#FECACA', Icon: AlertOctagon },
  high: { label: 'High', bg: '#FFF7ED', text: '#EA580C', border: '#FED7AA', Icon: AlertTriangle },
  medium: { label: 'Medium', bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', Icon: AlertTriangle },
  low: { label: 'Low', bg: '#F0FDFA', text: '#0D9488', border: '#99F6E4', Icon: ShieldCheck },
};

export function SeverityBadge({ severity }: { severity: SeverityLevel }) {
  const meta = getSeverityMeta(severity);
  const s = SEVERITY_BADGE_MAP[severity] ?? SEVERITY_BADGE_MAP.medium;
  const { Icon } = s;
  return (
    <span
      className="fg-badge"
      title={`Severity: ${meta.label}`}
      style={{
        backgroundColor: s.bg,
        color: s.text,
        borderColor: s.border,
      }}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{s.label}</span>
    </span>
  );
}

const LIGHT_STATUS_MAP: Record<
  IncidentStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  unverified: { label: 'Reported', bg: '#FFFBEB', text: '#D97706', border: '#FDE68A' },
  acknowledged: { label: 'Under Review', bg: '#F0FDFA', text: '#0D9488', border: '#99F6E4' },
  verified: { label: 'Verified', bg: '#EFF6FF', text: '#2563EB', border: '#BFDBFE' },
  assigned: { label: 'Team Assigned', bg: '#EEF2FF', text: '#4338CA', border: '#C7D2FE' },
  in_progress: { label: 'In Progress', bg: '#FFF7ED', text: '#EA580C', border: '#FED7AA' },
  resolved: { label: 'Resolved', bg: '#F0FDF4', text: '#16A34A', border: '#BBF7D0' },
  rejected: { label: 'Rejected', bg: '#FEF2F2', text: '#DC2626', border: '#FECACA' },
  closed: { label: 'Closed', bg: '#F1F5F9', text: '#64748B', border: '#CBD5E1' },
};

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const s = LIGHT_STATUS_MAP[status] ?? LIGHT_STATUS_MAP.unverified;
  const Icon =
    status === 'resolved'
      ? CheckCircle2
      : status === 'verified'
        ? ShieldCheck
        : status === 'acknowledged'
          ? Eye
          : status === 'assigned' || status === 'in_progress'
            ? Truck
            : status === 'rejected'
              ? XCircle
              : status === 'closed'
                ? RotateCcw
                : Clock;

  return (
    <span
      className="fg-badge fg-mono"
      style={{
        backgroundColor: s.bg,
        color: s.text,
        borderColor: s.border,
      }}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{s.label}</span>
    </span>
  );
}

export type HonestyStateType =
  | 'UNVERIFIED_REPORT'
  | 'HISTORICAL_SUSCEPTIBILITY_ONLY'
  | 'DELAYED_OFFLINE_EVIDENCE'
  | 'DEPTH_NOT_ESTIMABLE'
  | 'NO_CURRENT_EVIDENCE_UNVERIFIED'
  | 'SIMULATED_DATA'
  | 'NOT_CONNECTED';

const HONESTY_STYLES: Record<HonestyStateType, { bg: string; text: string; border: string; icon: 'sim' | 'hist' | 'off' | 'warn' }> = {
  SIMULATED_DATA: { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', icon: 'sim' },
  HISTORICAL_SUSCEPTIBILITY_ONLY: { bg: '#FFF7ED', text: '#EA580C', border: '#FED7AA', icon: 'hist' },
  NOT_CONNECTED: { bg: '#F1F5F9', text: '#64748B', border: '#CBD5E1', icon: 'off' },
  DELAYED_OFFLINE_EVIDENCE: { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', icon: 'warn' },
  DEPTH_NOT_ESTIMABLE: { bg: '#F0FDFA', text: '#0D9488', border: '#99F6E4', icon: 'warn' },
  UNVERIFIED_REPORT: { bg: '#FFFBEB', text: '#D97706', border: '#FDE68A', icon: 'warn' },
  NO_CURRENT_EVIDENCE_UNVERIFIED: { bg: '#FEF2F2', text: '#DC2626', border: '#FECACA', icon: 'warn' },
};

export function HonestyTag({ type, label }: { type: HonestyStateType; label?: string }) {
  const st = HONESTY_STYLES[type];
  const Icon =
    st.icon === 'sim'
      ? Sparkles
      : st.icon === 'hist'
        ? Flame
        : st.icon === 'off'
          ? WifiOff
          : AlertTriangle;

  return (
    <span
      className="fg-badge fg-mono"
      style={{
        backgroundColor: st.bg,
        color: st.text,
        borderColor: st.border,
        fontSize: 10.5,
      }}
    >
      <Icon size={11} aria-hidden="true" />
      <span>{label || type}</span>
    </span>
  );
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}
