import React from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  ShieldAlert,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { getSeverityMeta, getStatusMeta, type IncidentStatus, type SeverityLevel } from '@floodguard/design-system';

export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill="#0B1F3A" stroke="#06B6D4" strokeWidth="1.5" />
      <path
        d="M20 7L31 12V20.5C31 27.1 26.3 32.8 20 34.5C13.7 32.8 9 27.1 9 20.5V12L20 7Z"
        fill="#0F2C52"
        stroke="#22D3EE"
        strokeWidth="1.6"
      />
      <path
        d="M13.5 22.5C15.5 20.8 17.5 20.8 20 22.5C22.5 24.2 24.5 24.2 26.5 22.5"
        stroke="#38BDF8"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M14.5 17.5C16.2 16.2 18 16.2 20 17.5C22 18.8 23.8 18.8 25.5 17.5"
        stroke="#22D3EE"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="20" cy="12.5" r="2" fill="#22D3EE" />
    </svg>
  );
}

export function SeverityBadge({ severity }: { severity: SeverityLevel }) {
  const meta = getSeverityMeta(severity);
  const Icon =
    severity === 'critical'
      ? AlertOctagon
      : severity === 'high'
        ? AlertTriangle
        : severity === 'medium'
          ? ShieldAlert
          : Info;

  return (
    <span
      className="fg-badge"
      style={{
        backgroundColor: meta.softBgDark,
        color: meta.textDark,
        borderColor: meta.border,
      }}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function StatusBadge({ status }: { status: IncidentStatus }) {
  const meta = getStatusMeta(status);
  const Icon =
    status === 'resolved'
      ? CheckCircle2
      : status === 'verified' || status === 'acknowledged'
        ? ShieldCheck
        : status === 'assigned' || status === 'in_progress'
          ? Truck
          : status === 'rejected' || status === 'closed'
            ? XCircle
            : Clock;

  return (
    <span
      className="fg-badge"
      style={{
        backgroundColor: `${meta.hex}20`,
        color: meta.hex,
        borderColor: `${meta.hex}55`,
      }}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{meta.label}</span>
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
