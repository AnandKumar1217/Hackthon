import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, SafeAreaView, StatusBar as RNStatusBar, StyleSheet, Text, ToastAndroid, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import type { IncidentCategory, LanguageCode, Report } from '@floodguard/shared';
import type { SeverityLevel } from '@floodguard/design-system';
import { citizenClient } from './src/services/client';
import { useCitizenStore } from './src/hooks/useCitizenStore';
import { TRANSLATIONS } from './src/i18n/translations';
import { BottomTabBar, type CitizenTab } from './src/components/CitizenUI';
import { useAndroidBackHandler } from './src/utils/androidBack';
import {
  type ActiveCitizenLocation,
  hasSilentLocationPermission,
  requestRealDeviceLocation,
} from './src/utils/deviceLocation';
import { AuthScreen, OnboardingScreen, SplashScreen } from './src/screens/PreAuthScreens';
import { HomeScreen } from './src/screens/HomeScreen';
import { FloodMapScreen } from './src/screens/FloodMapScreen';
import { AlternateRouteScreen } from './src/screens/AlternateRouteScreen';
import { ReportFloodingScreen } from './src/screens/ReportFloodingScreen';
import {
  MyReportsScreen,
  ReportConfirmationScreen,
  ReportDetailsScreen,
} from './src/screens/ReportTrackingScreens';
import { AlertsScreen, ProfileSettingsScreen } from './src/screens/AlertsAndProfileScreens';

type AppStage = 'splash' | 'onboarding' | 'auth' | 'main';
type SecondaryView =
  | null
  | { type: 'confirmation'; report: Report }
  | { type: 'report_detail'; reportId: string }
  | { type: 'alerts' }
  | { type: 'alternate_route' };

export interface CitizenReportDraft {
  category: IncidentCategory;
  severityHint: SeverityLevel;
  wardId: string;
  addressLabel: string;
  title: string;
  description: string;
  pin: { mapX: number; mapY: number; lat: number; lng: number };
  photoDataUrl?: string;
  photoCaption: string;
  voiceTranscript: string;
  consentGiven: boolean;
  captureSource?: 'live_camera' | 'gallery_import' | 'no_media' | 'simulated';
  clientCapturedAt?: string;
  gpsAccuracyMeters?: number;
  originalKb?: number;
  compressedKb?: number;
}

export default function App() {
  const store = useCitizenStore();
  const [stage, setStage] = useState<AppStage>(() =>
    citizenClient.mode === 'api' && citizenClient.isAuthenticated() ? 'main' : 'splash'
  );
  const [activeTab, setActiveTab] = useState<CitizenTab>('home');
  const [secondary, setSecondary] = useState<SecondaryView>(null);
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [locationAllowed, setLocationAllowed] = useState<boolean>(true);
  const [activeLocation, setActiveLocation] = useState<ActiveCitizenLocation | null>(null);
  const [selectedMapIncidentId, setSelectedMapIncidentId] = useState<string | undefined>(undefined);
  const [reportDraft, setReportDraft] = useState<CitizenReportDraft>({
    category: 'road_waterlogging',
    severityHint: 'high',
    wardId: 'ward-151',
    addressLabel: '80 Feet Road, near Koramangala 4th Block',
    title: '',
    description: '',
    pin: { mapX: 550, mapY: 615, lat: 12.9352, lng: 77.6245 },
    photoDataUrl: undefined,
    photoCaption: 'Simulated street-level waterlogging photo',
    voiceTranscript: '',
    consentGiven: true,
    captureSource: 'no_media',
    gpsAccuracyMeters: 24,
  });

  const t = TRANSLATIONS[language];
  const syncError = citizenClient.getLastError();

  // Sync user's saved language preference & return to Auth cleanly if token expiry triggers
  useEffect(() => {
    const authCitizen =
      store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];
    if (authCitizen?.preferredLanguage && ['en', 'kn', 'hi', 'te'].includes(authCitizen.preferredLanguage)) {
      setLanguage(authCitizen.preferredLanguage);
    }
  }, [store.currentCitizenId]);

  useEffect(() => {
    if (selectedMapIncidentId && store.incidents.length > 0 && !store.incidents.some((i) => i.id === selectedMapIncidentId)) {
      setSelectedMapIncidentId(undefined);
    }
  }, [store.incidents, selectedMapIncidentId]);

  const handleUpdateLocation = (loc: ActiveCitizenLocation) => {
    setActiveLocation(loc);
    setLocationAllowed(true);
    setReportDraft((prev) => ({
      ...prev,
      wardId: loc.wardId ?? prev.wardId,
      addressLabel: loc.label || prev.addressLabel,
      pin: {
        ...prev.pin,
        lat: loc.lat,
        lng: loc.lng,
      },
      gpsAccuracyMeters: loc.accuracyMeters ?? prev.gpsAccuracyMeters,
    }));
  };

  useEffect(() => {
    if (stage !== 'main') return;
    let active = true;

    const syncRealLocationOnOpenOrResume = async () => {
      const granted = await hasSilentLocationPermission();
      if (!granted || !active) return;
      const res = await requestRealDeviceLocation(citizenClient.getSnapshot().wards);
      if (!active || res.ok !== true) return;
      handleUpdateLocation({
        label: res.areaLabel,
        wardId: res.matchedWard?.id,
        lat: res.lat,
        lng: res.lng,
        accuracyMeters: res.accuracyMeters,
        source: 'gps',
        updatedAt: new Date().toISOString(),
      });
    };

    void syncRealLocationOnOpenOrResume();

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncRealLocationOnOpenOrResume();
        if (citizenClient.mode === 'api' && citizenClient.isAuthenticated()) {
          void citizenClient.refresh?.();
        }
      }
    });

    const timer = setInterval(() => {
      if (citizenClient.mode === 'api' && citizenClient.isAuthenticated()) {
        void citizenClient.refresh?.();
      }
    }, 15000);

    return () => {
      active = false;
      sub.remove();
      clearInterval(timer);
    };
  }, [stage]);

  useEffect(() => {
    return citizenClient.onSessionExpired(() => {
      setSecondary(null);
      setStage('auth');
    });
  }, []);

  const exitArmedUntilRef = useRef<number>(0);
  useAndroidBackHandler(() => {
    if (stage === 'auth') {
      setStage('onboarding');
      return true;
    }
    if (stage === 'onboarding' || stage === 'splash') {
      return true;
    }
    if (secondary) {
      if (secondary.type === 'alternate_route') {
        setSecondary(null);
        setActiveTab('map');
        return true;
      }
      setSecondary(null);
      return true;
    }
    if (activeTab !== 'home') {
      setActiveTab('home');
      return true;
    }
    const now = Date.now();
    if (now < exitArmedUntilRef.current) {
      return false;
    }
    exitArmedUntilRef.current = now + 2000;
    if (Platform.OS === 'android') {
      ToastAndroid.show('Press back again to exit FLOODGUARD', ToastAndroid.SHORT);
    }
    return true;
  });

  const handleLanguageChange = (lang: LanguageCode) => {
    setLanguage(lang);
    if (citizenClient.isAuthenticated()) {
      void citizenClient.updateCurrentCitizen({ preferredLanguage: lang }).catch(() => { });
    }
  };

  const activeCitizen =
    store.citizens.find((c) => c.id === store.currentCitizenId) ?? store.citizens[0];
  const myReportsCount = activeCitizen
    ? store.reports.filter((r) => r.citizenId === activeCitizen.id).length
    : store.reports.length;

  const renderMainContent = () => {
    if (secondary?.type === 'confirmation') {
      return (
        <ReportConfirmationScreen
          report={secondary.report}
          onTrackReport={(reportId) => setSecondary({ type: 'report_detail', reportId })}
          onBackHome={() => {
            setSecondary(null);
            setActiveTab('home');
          }}
        />
      );
    }

    if (secondary?.type === 'report_detail') {
      return (
        <ReportDetailsScreen
          store={store}
          reportId={secondary.reportId}
          onBack={() => {
            setSecondary(null);
            setActiveTab('my_reports');
          }}
        />
      );
    }

    if (secondary?.type === 'alerts') {
      return (
        <AlertsScreen
          store={store}
          language={language}
          onBack={() => setSecondary(null)}
          onOpenOnMap={(incId) => {
            if (incId) setSelectedMapIncidentId(incId);
            setSecondary(null);
            setActiveTab('map');
          }}
          onOpenReportDetail={(reportId) => setSecondary({ type: 'report_detail', reportId })}
        />
      );
    }

    if (secondary?.type === 'alternate_route') {
      return (
        <AlternateRouteScreen
          store={store}
          activeLocation={activeLocation}
          onBack={() => {
            setSecondary(null);
            setActiveTab('map');
          }}
        />
      );
    }

    if (activeTab === 'home') {
      return (
        <HomeScreen
          store={store}
          language={language}
          activeLocation={activeLocation}
          onUpdateLocation={handleUpdateLocation}
          onOpenReportFlow={() => setActiveTab('report')}
          onOpenMap={() => setActiveTab('map')}
          onOpenAlternateRoute={() => setSecondary({ type: 'alternate_route' })}
          onOpenAlerts={() => setSecondary({ type: 'alerts' })}
          onOpenIncidentOnMap={(incId) => {
            setSelectedMapIncidentId(incId);
            setActiveTab('map');
          }}
          onOpenReportDetail={(reportId) => setSecondary({ type: 'report_detail', reportId })}
        />
      );
    }

    if (activeTab === 'map') {
      return (
        <FloodMapScreen
          store={store}
          language={language}
          activeLocation={activeLocation}
          onUpdateLocation={handleUpdateLocation}
          selectedIncidentId={selectedMapIncidentId}
          onSelectIncident={setSelectedMapIncidentId}
          onOpenAlternateRoute={() => setSecondary({ type: 'alternate_route' })}
          onReportHere={(ctx) => {
            if (ctx) {
              setReportDraft((prev) => ({
                ...prev,
                wardId: ctx.wardId,
                addressLabel: ctx.addressLabel || prev.addressLabel,
                pin: {
                  mapX: ctx.mapX,
                  mapY: ctx.mapY,
                  lat: ctx.lat,
                  lng: ctx.lng,
                },
              }));
            }
            setActiveTab('report');
          }}
        />
      );
    }

    if (activeTab === 'report') {
      return (
        <ReportFloodingScreen
          store={store}
          language={language}
          draft={reportDraft}
          onChangeDraft={setReportDraft}
          onSubmitted={(report) => setSecondary({ type: 'confirmation', report })}
        />
      );
    }

    if (activeTab === 'my_reports') {
      return (
        <MyReportsScreen
          store={store}
          language={language}
          onSelectReport={(reportId) => setSecondary({ type: 'report_detail', reportId })}
        />
      );
    }

    return (
      <ProfileSettingsScreen
        store={store}
        language={language}
        locationDefault={locationAllowed}
        onChangeLanguage={handleLanguageChange}
        onOpenMyReports={() => {
          setSecondary(null);
          setActiveTab('my_reports');
        }}
        onOpenReportDetail={(reportId) => setSecondary({ type: 'report_detail', reportId })}
        onSignOut={() => {
          void citizenClient.logout();
          setSecondary(null);
          setActiveTab('home');
          setStage('auth');
        }}
      />
    );
  };

  return (
    <View style={styles.outerViewport}>
      <View style={styles.mobileFrame}>
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="dark" />
          {stage === 'splash' && (
            <SplashScreen
              onFinish={() =>
                setStage(
                  citizenClient.mode === 'api' && citizenClient.isAuthenticated()
                    ? 'main'
                    : 'onboarding'
                )
              }
            />
          )}
          {stage === 'onboarding' && (
            <OnboardingScreen
              language={language}
              onChangeLanguage={handleLanguageChange}
              onDone={(granted) => {
                setLocationAllowed(granted);
                setStage('auth');
              }}
            />
          )}
          {stage === 'auth' && (
            <AuthScreen
              language={language}
              onAuthenticated={(loc) => {
                if (loc) handleUpdateLocation(loc);
                setStage('main');
              }}
            />
          )}
          {stage === 'main' && (
            <View style={{ flex: 1 }}>
              {syncError && citizenClient.mode === 'api' ? (
                <View style={styles.errorBanner} accessibilityRole="alert">
                  <Text style={styles.errorBannerText} numberOfLines={2}>
                    {t.syncErrorTitle} ({syncError})
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={t.retrySync}
                    style={styles.retryBtn}
                    onPress={() => void citizenClient.refresh()}
                  >
                    <Text style={styles.retryBtnText}>{t.retrySync}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              <View style={{ flex: 1 }}>{renderMainContent()}</View>
              {secondary?.type !== 'confirmation' && (
                <BottomTabBar
                  activeTab={activeTab}
                  onSelectTab={(tab) => {
                    setSecondary(null);
                    setActiveTab(tab);
                  }}
                  labels={{
                    home: t.navHome,
                    map: t.navMap,
                    report: t.navReport,
                    myReports: t.navMyReports,
                    profile: t.navProfile,
                  }}
                  reportsCount={myReportsCount}
                />
              )}
            </View>
          )}
        </SafeAreaView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerViewport: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#0B1528' : '#F4F7FB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileFrame: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 430 : undefined,
    maxHeight: Platform.OS === 'web' ? 900 : undefined,
    backgroundColor: '#F4F7FB',
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? {
        borderRadius: 28,
        borderWidth: 1,
        borderColor: 'rgba(148, 163, 184, 0.25)',
      }
      : {}),
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F7FB',
    paddingTop: Platform.OS === 'android' ? Math.max(RNStatusBar.currentHeight ?? 28, 24) : 0,
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderBottomWidth: 1,
    borderBottomColor: '#FECACA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#991B1B',
  },
  retryBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    justifyContent: 'center',
    backgroundColor: '#DC2626',
    borderRadius: 8,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
});
