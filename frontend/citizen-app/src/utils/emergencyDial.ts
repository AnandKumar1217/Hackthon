import { Alert, Linking, Platform } from 'react-native';

/**
 * Opens the device phone dialer prefilled with India's National Emergency helpline (112).
 * Safely falls back to an informational alert if no dialer is available (e.g., simulator/desktop).
 */
export async function callEmergencyNumber(number = '112'): Promise<void> {
  const sanitized = number.replace(/[^0-9+]/g, '') || '112';
  const telUrl = `tel:${sanitized}`;

  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.href = telUrl;
      return;
    }
    const supported = await Linking.canOpenURL(telUrl);
    if (supported) {
      await Linking.openURL(telUrl);
      return;
    }
    // Attempt openURL even if Android package visibility restricts canOpenURL for tel:
    await Linking.openURL(telUrl);
  } catch {
    Alert.alert(
      `Emergency Helpline ${sanitized}`,
      `Unable to open the phone dialer on this device. Dial ${sanitized} (National Emergency) or 1533 (BBMP Flood Control Room) directly.`,
    );
  }
}
