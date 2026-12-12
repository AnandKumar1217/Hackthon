import { citizenClient } from '../services/client';
import { citizenStorage } from './persistentStorage';

export const OFFLINE_QUEUE_STORAGE_KEY = 'fg_citizen_offline_reports_v1';

export interface QueuedOfflineReport {
  citizenId?: string;
  citizenName?: string;
  category: any;
  title: string;
  description: string;
  wardId: string;
  addressLabel: string;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  photoDataUrl?: string;
  photoCaption?: string;
  voiceTranscript?: string;
  estimatedSeverityHint?: any;
  captureSource?: 'live_camera' | 'gallery_import' | 'simulated' | 'no_media';
  clientCapturedAt?: string;
  locationAccuracyMeters?: number;
  originalKb?: number;
  compressedKb?: number;
  consentGiven: boolean;
  idempotencyKey: string;
  localQueueId: string;
  syncState: 'SAVED_OFFLINE';
  isDelayedOfflineSubmission?: boolean;
  userReconfirmed?: boolean;
  needsReconfirmation?: boolean;
  queuedAt: string;
}

export function loadOfflineReportQueue(): QueuedOfflineReport[] {
  try {
    const raw = citizenStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineReportQueue(items: QueuedOfflineReport[]): void {
  try {
    citizenStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export async function flushOfflineReportQueue(options?: {
  userReconfirmed?: boolean;
}): Promise<{
  syncedCount: number;
  remaining: QueuedOfflineReport[];
}> {
  const queue = loadOfflineReportQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, remaining: [] };
  }

  const userReconfirmed = Boolean(options?.userReconfirmed);
  const remaining: QueuedOfflineReport[] = [];
  let syncedCount = 0;
  const nowMs = Date.now();

  for (const item of queue) {
    const queuedMs = item.queuedAt ? Date.parse(item.queuedAt) : nowMs;
    const isDelayed = Number.isFinite(queuedMs) && nowMs - queuedMs > 15 * 60 * 1000;
    if (isDelayed && !userReconfirmed && !item.userReconfirmed) {
      remaining.push({ ...item, needsReconfirmation: true });
      continue;
    }

    try {
      await citizenClient.submitCitizenReport({
        ...item,
        isDelayedOfflineSubmission: true,
        clientCapturedAt: item.clientCapturedAt ?? item.queuedAt ?? new Date().toISOString(),
        captureSource: item.captureSource ?? (item.photoDataUrl ? 'live_camera' : 'no_media'),
        userReconfirmed: Boolean(userReconfirmed || item.userReconfirmed),
      });
      syncedCount += 1;
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineReportQueue(remaining);
  return { syncedCount, remaining };
}
