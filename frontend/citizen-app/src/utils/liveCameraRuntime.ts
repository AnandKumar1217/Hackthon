import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface LiveCameraCaptureResult {
  ok: true;
  dataUrl: string;
  capturedAtIso: string;
  sizeKb: number;
  width?: number;
  height?: number;
}

export interface LiveCameraFailureResult {
  ok: false;
  canceled?: boolean;
  unavailable?: boolean;
  message: string;
}

export function hasNativeLiveCamera(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    return Boolean(requireOptionalNativeModule('ExponentImagePicker'));
  } catch {
    return false;
  }
}

/**
 * Launch the device rear camera ONLY (never gallery) using expo-image-picker
 * when compiled into the native binary.
 */
export async function launchNativeLiveCamera(): Promise<
  LiveCameraCaptureResult | LiveCameraFailureResult
> {
  if (!hasNativeLiveCamera()) {
    return {
      ok: false,
      unavailable: true,
      message:
        'Live camera native module (expo-image-picker) is not compiled into this Dev Client APK yet. Rebuild Dev Client with expo-image-picker or use the web camera.',
    };
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ImagePicker = require('expo-image-picker') as typeof import('expo-image-picker');
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      return {
        ok: false,
        message: 'Camera permission is required to capture live flood evidence.',
      };
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      cameraType: ImagePicker.CameraType.back,
      allowsEditing: false,
      quality: 0.65,
      base64: true,
      exif: true,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) {
      return { ok: false, canceled: true, message: 'Camera capture canceled.' };
    }

    const asset = result.assets[0];
    if (!asset.base64) {
      return {
        ok: false,
        message: 'Could not read image data from camera. Please try again.',
      };
    }

    const mime = asset.mimeType && asset.mimeType.startsWith('image/') ? asset.mimeType : 'image/jpeg';
    const dataUrl = `data:${mime};base64,${asset.base64}`;
    const sizeKb = Math.max(1, Math.round((asset.base64.length * 0.75) / 1024));

    return {
      ok: true,
      dataUrl,
      capturedAtIso: new Date().toISOString(),
      sizeKb,
      width: asset.width,
      height: asset.height,
    };
  } catch (err: any) {
    return {
      ok: false,
      message: err?.message || 'Unable to launch device camera.',
    };
  }
}
