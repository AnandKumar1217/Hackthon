const fs = require('fs');
const path = require('path');
const appJson = require('./app.json');

function readLocalEnvValue(key) {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return '';
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      if (k === key) {
        return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // Ignore .env read errors
  }
  return '';
}

module.exports = () => {
  const base = appJson.expo || {};
  const googleMapsApiKey =
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    readLocalEnvValue('EXPO_PUBLIC_GOOGLE_MAPS_API_KEY') ||
    readLocalEnvValue('GOOGLE_MAPS_API_KEY') ||
    '';
  const isProdBuild =
    process.env.EAS_BUILD_PROFILE === 'production' ||
    process.env.NODE_ENV === 'production';

  return {
    ...base,
    android: {
      ...(base.android || {}),
      // Allow local LAN HTTP traffic (`http://10.x.x.x:8000` / Metro) in dev-client builds
      usesCleartextTraffic: isProdBuild
        ? Boolean(base.android && base.android.usesCleartextTraffic)
        : true,
      config: {
        ...((base.android && base.android.config) || {}),
        ...(googleMapsApiKey ? { googleMaps: { apiKey: googleMapsApiKey } } : {}),
      },
    },
  };
};
