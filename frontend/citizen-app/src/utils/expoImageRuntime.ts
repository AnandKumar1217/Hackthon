import { useEffect, useState } from 'react';
import { requireOptionalNativeModule } from 'expo-modules-core';
import type { IncidentSymbolKind } from './incidentSymbols';

export type PinImageMap = Partial<
  Record<IncidentSymbolKind | 'user_location' | 'report_pin', any>
>;

const PIN_MODULES: Record<IncidentSymbolKind | 'user_location' | 'report_pin', number> = {
  user_location: require('../../assets/map-pins/pin_user_location.png'),
  report_pin: require('../../assets/map-pins/pin_report_pin.png'),
  flood_flow: require('../../assets/map-pins/pin_flood_flow.png'),
  lake_breach: require('../../assets/map-pins/pin_lake_breach.png'),
  drain_overflow: require('../../assets/map-pins/pin_drain_overflow.png'),
  underpass: require('../../assets/map-pins/pin_underpass.png'),
  basement: require('../../assets/map-pins/pin_basement.png'),
  tree_hazard: require('../../assets/map-pins/pin_tree_hazard.png'),
  accident: require('../../assets/map-pins/pin_accident.png'),
};

let cachedPins: PinImageMap | null = null;
let loadPromise: Promise<PinImageMap> | null = null;

function getExpoImageClass(): { loadAsync?: (src: number, opts?: any) => Promise<any> } | null {
  try {
    const nativeMod = requireOptionalNativeModule('ExpoImage');
    if (!nativeMod) return null;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-image');
    return mod?.Image ?? null;
  } catch {
    return null;
  }
}

async function preloadAllPins(): Promise<PinImageMap> {
  if (cachedPins) return cachedPins;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const ImageCls = getExpoImageClass();
    const loadAsync = ImageCls?.loadAsync;
    if (!loadAsync) {
      return {};
    }
    const entries = Object.entries(PIN_MODULES) as Array<
      [keyof typeof PIN_MODULES, number]
    >;
    const results = await Promise.all(
      entries.map(async ([key, modId]) => {
        try {
          const ref = await loadAsync(modId, { maxWidth: 88, maxHeight: 88 });
          return [key, ref] as const;
        } catch {
          return [key, undefined] as const;
        }
      }),
    );
    const out: PinImageMap = {};
    for (const [k, v] of results) {
      if (v) out[k] = v;
    }
    cachedPins = out;
    return out;
  })();

  return loadPromise;
}

/**
 * Safely preloads native `SharedRefType<'image'>` map marker icons via `expo-image`
 * when `ExpoImage` is present in the native binary. Returns `{}` cleanly otherwise.
 */
export function useNativeMapPinIcons(): PinImageMap {
  const [pins, setPins] = useState<PinImageMap>(() => cachedPins ?? {});

  useEffect(() => {
    if (cachedPins) {
      setPins(cachedPins);
      return;
    }
    let mounted = true;
    void preloadAllPins().then((loaded) => {
      if (mounted && Object.keys(loaded).length > 0) {
        setPins(loaded);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  return pins;
}
