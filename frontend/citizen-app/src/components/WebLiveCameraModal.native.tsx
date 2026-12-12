import React from 'react';

export interface WebLiveCameraModalProps {
  visible: boolean;
  onClose: () => void;
  onCaptureDataUrl: (dataUrl: string, sizeKb: number) => void;
  onFallbackToFileInput: () => void;
}

export function WebLiveCameraModal(_props: WebLiveCameraModalProps) {
  return null;
}
