import React, { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { WebLiveCameraModalProps } from './WebLiveCameraModal.native';

export function WebLiveCameraModal({
  visible,
  onClose,
  onCaptureDataUrl,
  onFallbackToFileInput,
}: WebLiveCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [ready, setReady] = useState(false);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setReady(false);
  };

  useEffect(() => {
    if (!visible) {
      stopStream();
      setCameraError('');
      return;
    }

    let cancelled = false;
    setCameraError('');
    setReady(false);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live browser stream unavailable here.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const vid = videoRef.current;
        if (vid) {
          vid.srcObject = stream;
          void vid.play().catch(() => {});
          setReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Browser camera permission denied or camera not detected.');
        }
      });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [visible]);

  const handleCaptureFrame = () => {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) return;

    const maxDim = 1280;
    const ratio = Math.min(1, maxDim / Math.max(vid.videoWidth, vid.videoHeight, 1));
    const w = Math.max(160, Math.round(vid.videoWidth * ratio));
    const h = Math.max(120, Math.round(vid.videoHeight * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, w, h);

    let out = canvas.toDataURL('image/jpeg', 0.8);
    for (const q of [0.68, 0.56, 0.45]) {
      const kbNow = Math.round((out.length * 0.75) / 1024);
      if (kbNow <= 250) break;
      out = canvas.toDataURL('image/jpeg', q);
    }
    const sizeKb = Math.max(1, Math.round((out.length * 0.75) / 1024));
    stopStream();
    onCaptureDataUrl(out, sizeKb);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.topBar}>
            <View style={styles.liveTag}>
              <View style={styles.liveDot} />
              <Text style={styles.liveTagText}>LIVE CAMERA</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close camera"
              onPress={() => {
                stopStream();
                onClose();
              }}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.viewport}>
            {cameraError ? (
              <View style={styles.errorBox}>
                <Ionicons name="videocam-off-outline" size={32} color="#94A3B8" />
                <Text style={styles.errorMsg}>{cameraError}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    stopStream();
                    onClose();
                    onFallbackToFileInput();
                  }}
                  style={styles.fallbackBtn}
                >
                  <Ionicons name="camera" size={16} color="#FFFFFF" />
                  <Text style={styles.fallbackBtnText}>Use Device Camera Prompt</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            )}
          </View>

          {!cameraError && (
            <View style={styles.controlsBar}>
              <Text style={styles.safetyText}>Capture flood road view safely from dry ground</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Capture live photo"
                disabled={!ready}
                onPress={handleCaptureFrame}
                style={[styles.shutterOuter, !ready && { opacity: 0.45 }]}
              >
                <View style={styles.shutterInner} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#0F172A',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#334155',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  liveTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(220, 38, 38, 0.22)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#EF4444',
  },
  liveTagText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewport: {
    width: '100%',
    height: 320,
    backgroundColor: '#020617',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorMsg: {
    color: '#CBD5E1',
    fontSize: 13,
    textAlign: 'center',
  },
  fallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#0066E8',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  fallbackBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  controlsBar: {
    paddingVertical: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 10,
  },
  safetyText: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
  },
  shutterOuter: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
  },
});
