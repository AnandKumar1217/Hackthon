import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Image,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { LanguageCode, Ward } from '@floodguard/shared';
import { citizenClient } from '../services/client';
import {
  BottomWaveDecoration,
  CITIZEN_PALETTE,
  FloodGuardHeader,
  FloodGuardLogo,
  FloodGuardWordmark,
  GlassCard,
  GradientButton,
  MenuListRow,
  SkyBackdrop,
  StepProgressBar,
} from '../components/CitizenUI';

const SHIELD_LOGO = require('../../assets/ui/shield_logo.png');
const HERO_LANGUAGE = require('../../assets/ui/hero_language.png');
const HERO_ONBOARD_MAP = require('../../assets/ui/hero_onboard_map.png');
const HERO_ONBOARD_REPORT = require('../../assets/ui/hero_onboard_report.png');
const HERO_ONBOARD_TRACK = require('../../assets/ui/hero_onboard_track.png');
const HERO_WELCOME = require('../../assets/ui/hero_welcome.png');

/* ============================================================================
 * C01 — Animated Splash Screen
 * ========================================================================== */
const RAIN_STREAKS = [
  { left: '14%', top: '12%', delay: 0, distance: 120 },
  { left: '29%', top: '6%', delay: 320, distance: 145 },
  { left: '72%', top: '10%', delay: 180, distance: 130 },
  { left: '84%', top: '18%', delay: 520, distance: 115 },
];

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const useNative = Platform.OS !== 'web';
  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const rootOpacity = useRef(new Animated.Value(0)).current;
  const shieldScale = useRef(new Animated.Value(0.62)).current;
  const shieldTranslateY = useRef(new Animated.Value(28)).current;
  const shieldFloat = useRef(new Animated.Value(0)).current;
  const shimmerX = useRef(new Animated.Value(-160)).current;

  const ripple1Scale = useRef(new Animated.Value(0.76)).current;
  const ripple1Opacity = useRef(new Animated.Value(0.6)).current;
  const ripple2Scale = useRef(new Animated.Value(0.76)).current;
  const ripple2Opacity = useRef(new Animated.Value(0.45)).current;

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleTranslateY = useRef(new Animated.Value(18)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const swoopScaleX = useRef(new Animated.Value(0.05)).current;

  const cloudDrift = useRef(new Animated.Value(0)).current;
  const waveBackX = useRef(new Animated.Value(0)).current;
  const waveFrontX = useRef(new Animated.Value(-40)).current;

  const dot1 = useRef(new Animated.Value(0.35)).current;
  const dot2 = useRef(new Animated.Value(0.35)).current;
  const dot3 = useRef(new Animated.Value(0.35)).current;
  const rainAnims = useRef(RAIN_STREAKS.map(() => new Animated.Value(0))).current;

  const triggerExit = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    Animated.timing(rootOpacity, {
      toValue: 0,
      duration: 260,
      useNativeDriver: useNative,
    }).start(() => onFinishRef.current());
  };

  useEffect(() => {
    let mounted = true;
    const activeLoops: Animated.CompositeAnimation[] = [];
    const rainTimers: ReturnType<typeof setTimeout>[] = [];

    const startAnimations = () => {
      // 1. Entrance sequence: screen fade -> bouncy shield + staggered title & underline swoop
      Animated.sequence([
        Animated.timing(rootOpacity, {
          toValue: 1,
          duration: 320,
          useNativeDriver: useNative,
        }),
        Animated.parallel([
          Animated.spring(shieldScale, {
            toValue: 1,
            tension: 52,
            friction: 7,
            useNativeDriver: useNative,
          }),
          Animated.timing(shieldTranslateY, {
            toValue: 0,
            duration: 520,
            useNativeDriver: useNative,
          }),
          Animated.sequence([
            Animated.delay(140),
            Animated.parallel([
              Animated.timing(titleOpacity, {
                toValue: 1,
                duration: 420,
                useNativeDriver: useNative,
              }),
              Animated.timing(titleTranslateY, {
                toValue: 0,
                duration: 420,
                useNativeDriver: useNative,
              }),
            ]),
          ]),
          Animated.sequence([
            Animated.delay(280),
            Animated.parallel([
              Animated.timing(taglineOpacity, {
                toValue: 1,
                duration: 380,
                useNativeDriver: useNative,
              }),
              Animated.timing(swoopScaleX, {
                toValue: 1,
                duration: 460,
                useNativeDriver: useNative,
              }),
            ]),
          ]),
        ]),
      ]).start();

      // 2. Gentle continuous floating motion on the shield emblem
      const floatLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(shieldFloat, { toValue: -6, duration: 1300, useNativeDriver: useNative }),
          Animated.timing(shieldFloat, { toValue: 4, duration: 1300, useNativeDriver: useNative }),
        ])
      );
      floatLoop.start();
      activeLoops.push(floatLoop);

      // 3. Glass shimmer pass across emblem
      const shimmerLoop = Animated.loop(
        Animated.sequence([
          Animated.delay(350),
          Animated.timing(shimmerX, { toValue: 180, duration: 950, useNativeDriver: useNative }),
          Animated.timing(shimmerX, { toValue: -160, duration: 0, useNativeDriver: useNative }),
          Animated.delay(900),
        ])
      );
      shimmerLoop.start();
      activeLoops.push(shimmerLoop);

      // 4. Dual expanding sonar water ripples behind shield
      const createRippleLoop = (
        scaleVal: Animated.Value,
        opacityVal: Animated.Value,
        initialDelay: number
      ) =>
        Animated.loop(
          Animated.sequence([
            Animated.delay(initialDelay),
            Animated.parallel([
              Animated.timing(scaleVal, { toValue: 1.56, duration: 1900, useNativeDriver: useNative }),
              Animated.timing(opacityVal, { toValue: 0, duration: 1900, useNativeDriver: useNative }),
            ]),
            Animated.parallel([
              Animated.timing(scaleVal, { toValue: 0.76, duration: 0, useNativeDriver: useNative }),
              Animated.timing(opacityVal, { toValue: 0.55, duration: 0, useNativeDriver: useNative }),
            ]),
          ])
        );

      const r1 = createRippleLoop(ripple1Scale, ripple1Opacity, 0);
      const r2 = createRippleLoop(ripple2Scale, ripple2Opacity, 950);
      r1.start();
      r2.start();
      activeLoops.push(r1, r2);

      // 5. Drifting clouds + dual parallax bottom water waves
      const cloudLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(cloudDrift, { toValue: 18, duration: 2600, useNativeDriver: useNative }),
          Animated.timing(cloudDrift, { toValue: -12, duration: 2600, useNativeDriver: useNative }),
        ])
      );
      const backWaveLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(waveBackX, { toValue: -42, duration: 2400, useNativeDriver: useNative }),
          Animated.timing(waveBackX, { toValue: 0, duration: 2400, useNativeDriver: useNative }),
        ])
      );
      const frontWaveLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(waveFrontX, { toValue: 0, duration: 2000, useNativeDriver: useNative }),
          Animated.timing(waveFrontX, { toValue: -40, duration: 2000, useNativeDriver: useNative }),
        ])
      );
      cloudLoop.start();
      backWaveLoop.start();
      frontWaveLoop.start();
      activeLoops.push(cloudLoop, backWaveLoop, frontWaveLoop);

      // 6. Staggered 3-dot pulse indicator
      const pulseDots = Animated.loop(
        Animated.stagger(180, [
          Animated.sequence([
            Animated.timing(dot1, { toValue: 1, duration: 320, useNativeDriver: useNative }),
            Animated.timing(dot1, { toValue: 0.35, duration: 320, useNativeDriver: useNative }),
          ]),
          Animated.sequence([
            Animated.timing(dot2, { toValue: 1, duration: 320, useNativeDriver: useNative }),
            Animated.timing(dot2, { toValue: 0.35, duration: 320, useNativeDriver: useNative }),
          ]),
          Animated.sequence([
            Animated.timing(dot3, { toValue: 1, duration: 320, useNativeDriver: useNative }),
            Animated.timing(dot3, { toValue: 0.35, duration: 320, useNativeDriver: useNative }),
          ]),
        ])
      );
      pulseDots.start();
      activeLoops.push(pulseDots);

      // 7. Ambient falling monsoon droplets in sky
      rainAnims.forEach((anim, idx) => {
        const t = setTimeout(() => {
          if (!mounted) return;
          const rainLoop = Animated.loop(
            Animated.sequence([
              Animated.timing(anim, { toValue: 1, duration: 1250, useNativeDriver: useNative }),
              Animated.timing(anim, { toValue: 0, duration: 0, useNativeDriver: useNative }),
              Animated.delay(350),
            ])
          );
          rainLoop.start();
          activeLoops.push(rainLoop);
        }, RAIN_STREAKS[idx].delay);
        rainTimers.push(t);
      });
    };

    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (!mounted) return;
        if (reduce) {
          rootOpacity.setValue(1);
          shieldScale.setValue(1);
          shieldTranslateY.setValue(0);
          titleOpacity.setValue(1);
          titleTranslateY.setValue(0);
          taglineOpacity.setValue(1);
          swoopScaleX.setValue(1);
          dot1.setValue(1);
          dot2.setValue(0.7);
          dot3.setValue(0.4);
          return;
        }
        startAnimations();
      })
      .catch(() => {
        startAnimations();
      });

    const autoTimer = setTimeout(triggerExit, 2900);
    return () => {
      mounted = false;
      clearTimeout(autoTimer);
      rainTimers.forEach(clearTimeout);
      activeLoops.forEach((loop) => loop.stop());
    };
  }, []);

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={triggerExit}
      style={styles.splashWrap}
      accessibilityRole="button"
      accessibilityLabel="FLOODGUARD Bengaluru Splash Screen. Tap anywhere to continue."
    >
      <Animated.View style={[styles.splashFrame, { opacity: rootOpacity }]}>
        {/* Sky-to-horizon gradient backdrop */}
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={StyleSheet.absoluteFill}
        >
          <Defs>
            <LinearGradient id="splashSkyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor="#35A4F4" />
              <Stop offset="48%" stopColor="#8FD2FE" />
              <Stop offset="100%" stopColor="#E1F2FF" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#splashSkyGrad)" />
        </Svg>

        {/* Subtle drifting sky clouds */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.splashCloudLeft,
            { transform: [{ translateX: cloudDrift }] },
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.splashCloudRight,
            { transform: [{ translateX: Animated.multiply(cloudDrift, -0.8) }] },
          ]}
        />

        {/* Ambient monsoon droplets */}
        {RAIN_STREAKS.map((drop, idx) => {
          const translateY = rainAnims[idx].interpolate({
            inputRange: [0, 1],
            outputRange: [0, drop.distance],
          });
          const opacity = rainAnims[idx].interpolate({
            inputRange: [0, 0.25, 0.8, 1],
            outputRange: [0, 0.55, 0.4, 0],
          });
          return (
            <Animated.View
              key={idx}
              pointerEvents="none"
              style={[
                styles.splashRainDrop,
                {
                  left: drop.left as any,
                  top: drop.top as any,
                  opacity,
                  transform: [{ translateY }],
                },
              ]}
            />
          );
        })}

        {/* Center Hero: Pulse Rings + Animated Shield Emblem + Wordmark */}
        <View style={styles.splashCenter}>
          <View style={styles.splashEmblemStage}>
            <Animated.View
              pointerEvents="none"
              style={[
                styles.splashRippleRing,
                {
                  opacity: ripple1Opacity,
                  transform: [{ scale: ripple1Scale }],
                },
              ]}
            />
            <Animated.View
              pointerEvents="none"
              style={[
                styles.splashRippleRing,
                {
                  borderColor: 'rgba(14, 165, 233, 0.55)',
                  opacity: ripple2Opacity,
                  transform: [{ scale: ripple2Scale }],
                },
              ]}
            />

            <Animated.View
              style={[
                styles.splashShieldFrame,
                {
                  transform: [
                    { translateY: shieldTranslateY },
                    { translateY: shieldFloat },
                    { scale: shieldScale },
                  ],
                },
              ]}
            >
              <Image
                source={SHIELD_LOGO}
                style={styles.splashShieldImage}
                resizeMode="cover"
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.splashShimmerBar,
                  { transform: [{ translateX: shimmerX }, { rotate: '22deg' }] },
                ]}
              />
            </Animated.View>
          </View>

          <Animated.View
            style={{
              alignItems: 'center',
              opacity: titleOpacity,
              transform: [{ translateY: titleTranslateY }],
              marginTop: 22,
            }}
          >
            <Text style={styles.splashWordmark}>
              <Text style={{ color: '#0B2C66' }}>FLOOD</Text>
              <Text style={{ color: '#0099B8' }}>GUARD</Text>
            </Text>
          </Animated.View>

          <Animated.View style={{ alignItems: 'center', opacity: taglineOpacity, marginTop: 6 }}>
            <Text style={styles.splashTagline}>Together for a Safer Bengaluru</Text>
            <Animated.View
              style={[
                styles.splashUnderlineSwoop,
                { transform: [{ scaleX: swoopScaleX }] },
              ]}
            />
            <View style={styles.splashDotsRow}>
              <Animated.View style={[styles.splashDot, { opacity: dot1 }]} />
              <Animated.View style={[styles.splashDot, { opacity: dot2 }]} />
              <Animated.View style={[styles.splashDot, { opacity: dot3 }]} />
            </View>
            <Text style={styles.splashSkipHint}>Tap anywhere to continue</Text>
          </Animated.View>
        </View>

        {/* Animated Parallax Ocean Waves at Bottom */}
        <View style={styles.splashWavesWrap} pointerEvents="none">
          <Animated.View style={[styles.splashWaveLayer, { transform: [{ translateX: waveBackX }] }]}>
            <Svg width="125%" height={116} viewBox="0 0 500 116" preserveAspectRatio="none">
              <Path
                d="M0 34 Q 85 4, 175 34 T 350 32 T 500 28 L 500 116 L 0 116 Z"
                fill="rgba(56, 189, 248, 0.55)"
              />
            </Svg>
          </Animated.View>
          <Animated.View style={[styles.splashWaveLayer, { transform: [{ translateX: waveFrontX }] }]}>
            <Svg width="125%" height={92} viewBox="0 0 500 92" preserveAspectRatio="none">
              <Defs>
                <LinearGradient id="splashFrontWave" x1="0%" y1="0%" x2="100%" y2="0%">
                  <Stop offset="0%" stopColor="#0284C7" />
                  <Stop offset="55%" stopColor="#006CE6" />
                  <Stop offset="100%" stopColor="#004BB5" />
                </LinearGradient>
              </Defs>
              <Path
                d="M0 24 Q 90 52, 185 22 T 370 26 T 500 20 L 500 92 L 0 92 Z"
                fill="url(#splashFrontWave)"
              />
            </Svg>
          </Animated.View>
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

/* ============================================================================
 * C02 (Language Selection) + C03.1 / C03.2 / C03.3 (Onboarding Slides)
 * ========================================================================== */
const ONBOARDING_SLIDES = [
  {
    key: 'map',
    hero: HERO_ONBOARD_MAP,
    titlePrefix: 'See flooding\n',
    titleAccent: 'near you',
    body: 'Check reported flooding and\nroad advisories.',
  },
  {
    key: 'report',
    hero: HERO_ONBOARD_REPORT,
    titlePrefix: 'Report\n',
    titleAccent: 'waterlogging',
    body: 'Share where it happened and what you saw.',
  },
  {
    key: 'track',
    hero: HERO_ONBOARD_TRACK,
    titlePrefix: 'Track your ',
    titleAccent: 'report',
    body: 'See when it is reviewed and\nfollow response updates.',
  },
];

const LANGUAGES: Array<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिन्दी' },
];

export function OnboardingScreen({
  language,
  onChangeLanguage,
  onDone,
}: {
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  onDone: (locationGranted: boolean) => void;
}) {
  const [phase, setPhase] = useState<'language' | 'slides'>('language');
  const [slideIdx, setSlideIdx] = useState(0);

  if (phase === 'language') {
    return (
      <SkyBackdrop showWave>
        <ScrollView contentContainerStyle={styles.entryScroll}>
          <View style={styles.entryHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <FloodGuardLogo size={36} />
              <FloodGuardWordmark fontSize={20} />
            </View>
          </View>

          <Image source={HERO_LANGUAGE} style={styles.heroIllustrationLang} resizeMode="cover" />

          <View style={styles.entryBody}>
            <Text style={styles.twoToneTitle}>
              Choose your <Text style={{ color: CITIZEN_PALETTE.teal }}>language</Text>
            </Text>

            <View style={{ gap: 10, marginTop: 14, marginBottom: 18 }}>
              {LANGUAGES.map((item) => {
                const selected = language === item.code;
                return (
                  <TouchableOpacity
                    key={item.code}
                    accessibilityRole="radio"
                    accessibilityLabel={`Select ${item.label} language`}
                    accessibilityState={{ selected }}
                    onPress={() => onChangeLanguage(item.code)}
                    activeOpacity={0.8}
                    style={[styles.langPill, selected && styles.langPillActive]}
                  >
                    <Text style={[styles.langPillText, selected && { color: CITIZEN_PALETTE.navy }]}>
                      {item.label}
                    </Text>
                    <View style={[styles.radioOuter, selected && styles.radioOuterActive]}>
                      {selected && <View style={styles.radioInner} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            <GradientButton
              title="Continue"
              showArrow={false}
              onPress={() => setPhase('slides')}
            />
          </View>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  const slide = ONBOARDING_SLIDES[slideIdx];
  const isLast = slideIdx === ONBOARDING_SLIDES.length - 1;

  return (
    <SkyBackdrop showWave>
      <ScrollView contentContainerStyle={styles.entryScroll}>
        <View style={styles.entryHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <FloodGuardLogo size={34} />
            <FloodGuardWordmark fontSize={18} />
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
            onPress={() => onDone(true)}
            style={styles.skipPill}
            activeOpacity={0.8}
          >
            <Text style={styles.skipPillText}>Skip</Text>
            <Ionicons name="chevron-forward" size={14} color={CITIZEN_PALETTE.navy} />
          </TouchableOpacity>
        </View>

        <Image source={slide.hero} style={styles.heroIllustrationSlide} resizeMode="cover" />

        <View style={styles.slideTextBlock}>
          <Text style={styles.slideHeading}>
            {slide.titlePrefix}
            <Text style={{ color: CITIZEN_PALETTE.teal }}>{slide.titleAccent}</Text>
          </Text>
          <Text style={styles.slideSubtitle}>{slide.body}</Text>

          <View style={styles.dotsRow}>
            {ONBOARDING_SLIDES.map((s, idx) => (
              <TouchableOpacity
                key={s.key}
                accessibilityRole="button"
                accessibilityLabel={`Go to slide ${idx + 1}`}
                onPress={() => setSlideIdx(idx)}
                style={[styles.dot, idx === slideIdx && styles.dotActive]}
              />
            ))}
          </View>

          <View style={{ width: '100%', marginTop: 18 }}>
            <GradientButton
              title={isLast ? 'Get Started' : 'Next'}
              accessibilityLabel={isLast ? 'Get Started' : 'Next slide'}
              onPress={() => {
                if (!isLast) setSlideIdx((i) => i + 1);
                else onDone(true);
              }}
            />
          </View>
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

/* ============================================================================
 * C11 — Reusable Choose a Location Picker Screen / Modal
 * ========================================================================== */
const QUICK_BENGALURU_AREAS = [
  { id: 'ward-151', title: 'Koramangala', subtitle: 'Bengaluru' },
  { id: 'ward-174', title: 'HSR Layout', subtitle: 'Bengaluru' },
  { id: 'ward-silk', title: 'Silk Board Junction', subtitle: 'Bengaluru' },
];

export function ChooseLocationModal({
  visible,
  wards = [],
  initialArea,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  wards?: Ward[];
  initialArea?: string;
  onClose: () => void;
  onConfirm: (selection: { areaLabel: string; wardId?: string; useGps: boolean }) => void;
}) {
  const [query, setQuery] = useState('');
  const [selectedLabel, setSelectedLabel] = useState(initialArea || 'Koramangala');
  const [selectedWardId, setSelectedWardId] = useState<string | undefined>('ward-151');
  const [useGps, setUseGps] = useState(false);

  const mergedAreas = React.useMemo(() => {
    const items: Array<{ id: string; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap }> = [
      { id: 'gps', title: 'Use my location', subtitle: 'Device location', icon: 'location-outline' },
      ...QUICK_BENGALURU_AREAS.map((a, idx) => ({
        id: a.id,
        title: a.title,
        subtitle: a.subtitle,
        icon: (idx === 0 ? 'shield-checkmark-outline' : idx === 1 ? 'time-outline' : 'menu-outline') as keyof typeof Ionicons.glyphMap,
      })),
    ];
    wards.forEach((w) => {
      const cleanName = w.name.split('/')[0].trim();
      if (!items.some((x) => x.title.toLowerCase().includes(cleanName.toLowerCase()))) {
        items.push({
          id: w.id,
          title: cleanName,
          subtitle: `${w.zone} • Bengaluru`,
          icon: 'location-outline',
        });
      }
    });
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 6);
    return items.filter(
      (i) => i.title.toLowerCase().includes(q) || i.subtitle.toLowerCase().includes(q),
    );
  }, [wards, query]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#FFFFFF',
          paddingTop: Platform.OS === 'android' ? Math.max(RNStatusBar.currentHeight ?? 32, 28) : 0,
        }}
      >
        <SkyBackdrop showWave>
          <FloodGuardHeader mode="bell" onPressBell={onClose} />
        <ScrollView contentContainerStyle={styles.formScroll}>
          <Text style={styles.screenTitle}>Choose a location</Text>
          <Text style={styles.screenSub}>Search for an area, road or ward.</Text>

          <View style={styles.searchPillCard}>
            <Ionicons name="search-outline" size={18} color={CITIZEN_PALETTE.textMuted} />
            <TextInput
              accessibilityLabel="Search an area, road or ward"
              style={styles.searchPillInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search an area, road or ward"
              placeholderTextColor="#7A90AC"
            />
          </View>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            {mergedAreas.map((item, idx) => {
              const isSelected =
                (item.id === 'gps' && useGps) ||
                (!useGps && selectedLabel === item.title);
              return (
                <MenuListRow
                  key={item.id}
                  icon={item.icon}
                  title={item.title}
                  subtitle={item.subtitle}
                  isLast={idx === mergedAreas.length - 1}
                  rightBadge={isSelected ? 'Selected' : undefined}
                  onPress={() => {
                    if (item.id === 'gps') {
                      setUseGps(true);
                      setSelectedLabel('Device location (Bengaluru)');
                    } else {
                      setUseGps(false);
                      setSelectedLabel(item.title);
                      if (item.id.startsWith('ward-') && item.id !== 'ward-silk') {
                        setSelectedWardId(item.id);
                      } else {
                        const match = wards.find((w) =>
                          w.name.toLowerCase().includes(item.title.split(' ')[0].toLowerCase()),
                        );
                        setSelectedWardId(match?.id ?? 'ward-151');
                      }
                    }
                  }}
                />
              );
            })}
          </GlassCard>

          <GradientButton
            title="Confirm Location"
            onPress={() => {
              onConfirm({ areaLabel: selectedLabel, wardId: selectedWardId, useGps });
              onClose();
            }}
          />

          <TouchableOpacity accessibilityRole="button" onPress={onClose} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>Cancel</Text>
          </TouchableOpacity>
        </ScrollView>
        </SkyBackdrop>
      </SafeAreaView>
    </Modal>
  );
}

/* ============================================================================
 * C04 Welcome + C05 Log In + C06 Sign Up + C07 Verify + C08 Reset + C09 Location
 * ========================================================================== */
type AuthSubView = 'welcome' | 'login' | 'register' | 'verify' | 'reset' | 'enable_location';

export function AuthScreen({
  language,
  onChangeLanguage,
  onAuthenticated,
}: {
  language: LanguageCode;
  onChangeLanguage?: (lang: LanguageCode) => void;
  onAuthenticated: () => void;
}) {
  const [view, setView] = useState<AuthSubView>('welcome');
  const [name, setName] = useState('Aarav Sharma');
  const [email, setEmail] = useState('aarav.sharma@citizen.demo');
  const [password, setPassword] = useState('DemoPass#2026');
  const [verifyCode, setVerifyCode] = useState('482910');
  const [resetSent, setResetSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showLocPicker, setShowLocPicker] = useState(false);

  const handleLogin = async () => {
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.trim().length < 4) {
      setError('Please enter your password.');
      return;
    }
    setLoading(true);
    try {
      await citizenClient.login(email.trim(), password);
      setView('enable_location');
    } catch (err: any) {
      const targetUrl = citizenClient.getBaseUrl?.();
      const baseMsg = err?.message || 'Unable to log in to FLOODGUARD backend.';
      const isConnErr =
        err?.status === 0 || err?.code === 'NETWORK_ERROR' || err?.code === 'TIMEOUT';
      setError(isConnErr && targetUrl ? `${baseMsg} (API: ${targetUrl})` : baseMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    setError('');
    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.trim().length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      await citizenClient.register({
        email: email.trim(),
        password,
        fullName: name.trim(),
        phone: '+91 98450 00000',
        preferredLanguage: language,
      });
      setView('verify');
    } catch (err: any) {
      const targetUrl = citizenClient.getBaseUrl?.();
      const baseMsg = err?.message || 'Unable to create citizen account.';
      const isConnErr =
        err?.status === 0 || err?.code === 'NETWORK_ERROR' || err?.code === 'TIMEOUT';
      setError(isConnErr && targetUrl ? `${baseMsg} (API: ${targetUrl})` : baseMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleGuest = async () => {
    setError('');
    setLoading(true);
    try {
      await citizenClient.continueAsGuest('Guest Citizen', language);
      setView('enable_location');
    } catch (err: any) {
      const targetUrl = citizenClient.getBaseUrl?.();
      const baseMsg = err?.message || 'Unable to start guest session.';
      const isConnErr =
        err?.status === 0 || err?.code === 'NETWORK_ERROR' || err?.code === 'TIMEOUT';
      setError(isConnErr && targetUrl ? `${baseMsg} (API: ${targetUrl})` : baseMsg);
    } finally {
      setLoading(false);
    }
  };

  /* -------------------- C04: Welcome to FLOODGUARD -------------------- */
  if (view === 'welcome') {
    return (
      <SkyBackdrop showWave>
        <ScrollView contentContainerStyle={styles.welcomeScroll}>
          <Image source={HERO_WELCOME} style={styles.heroWelcomeImg} resizeMode="cover" />

          <View style={styles.welcomeBody}>
            <Text style={styles.welcomeSmall}>Welcome to</Text>
            <Text style={styles.welcomeBrand}>
              <Text style={{ color: CITIZEN_PALETTE.navy }}>FLOOD</Text>
              <Text style={{ color: CITIZEN_PALETTE.teal }}>GUARD</Text>
            </Text>
            <Text style={styles.welcomeTagline}>Together for a Safer Bengaluru</Text>
            <View style={styles.taglineBar} />

            {error ? (
              <View style={[styles.errorBox, { marginTop: 10 }]} accessibilityRole="alert">
                <Ionicons name="alert-circle" size={16} color="#B91C1C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.welcomeBtnFrame}>
              <GradientButton
                title="Log In"
                showArrow={false}
                loading={loading}
                onPress={() => {
                  setError('');
                  setView('login');
                }}
              />

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Sign Up"
                disabled={loading}
                style={styles.whitePillBtn}
                onPress={() => {
                  setError('');
                  setName('');
                  setEmail('');
                  setPassword('');
                  setView('register');
                }}
                activeOpacity={0.82}
              >
                <Text style={styles.whitePillBtnText}>Sign Up</Text>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Continue as Guest"
                disabled={loading}
                style={styles.icyPillBtn}
                onPress={() => void handleGuest()}
                activeOpacity={0.82}
              >
                <Text style={styles.icyPillBtnText}>Continue as Guest</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.footerLangRow}>
              {[
                { code: 'en' as const, label: 'English' },
                { code: 'kn' as const, label: 'ಕನ್ನಡ' },
                { code: 'te' as const, label: 'తెలుగు' },
              ].map((l, idx) => (
                <React.Fragment key={l.code}>
                  {idx > 0 && <Text style={styles.footerDot}>•</Text>}
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => onChangeLanguage?.(l.code)}
                  >
                    <Text
                      style={[
                        styles.footerLangText,
                        language === l.code && { fontWeight: '800', color: CITIZEN_PALETTE.blue },
                      ]}
                    >
                      {l.label}
                    </Text>
                  </TouchableOpacity>
                </React.Fragment>
              ))}
            </View>
          </View>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C09: Enable Location -------------------- */
  if (view === 'enable_location') {
    return (
      <SkyBackdrop showWave>
        <FloodGuardHeader mode="bell" onPressBell={() => setShowLocPicker(true)} />
        <ScrollView contentContainerStyle={styles.formScroll}>
          <StepProgressBar step={1} total={1} />
          <Text style={styles.screenTitle}>Enable location</Text>
          <Text style={styles.screenSub}>
            Use your location to show nearby reports and place a pin when you report flooding.
          </Text>

          <View style={[styles.shieldFeatureSquare, { backgroundColor: '#1D4ED8' }]}>
            <Ionicons name="shield-checkmark-outline" size={24} color="#FFFFFF" />
          </View>

          <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
            <MenuListRow
              icon="location-outline"
              title="Use device location"
              subtitle="Allow access when prompted"
              onPress={onAuthenticated}
            />
            <MenuListRow
              icon="time-outline"
              title="Enter a location manually"
              subtitle="Search by area or road instead"
              isLast
              onPress={() => setShowLocPicker(true)}
            />
          </GlassCard>

          <GradientButton title="Enable Location" onPress={onAuthenticated} />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setShowLocPicker(true)}
            style={styles.linkBtn}
          >
            <Text style={styles.linkBtnText}>Choose Location Manually</Text>
          </TouchableOpacity>
        </ScrollView>

        <ChooseLocationModal
          visible={showLocPicker}
          onClose={() => setShowLocPicker(false)}
          onConfirm={({ wardId }) => {
            if (wardId && citizenClient.isAuthenticated()) {
              void citizenClient.updateCurrentCitizen({ wardId }).catch(() => {});
            }
            onAuthenticated();
          }}
        />
      </SkyBackdrop>
    );
  }

  /* -------------------- C07: Verify your account -------------------- */
  if (view === 'verify') {
    return (
      <SkyBackdrop showWave>
        <FloodGuardHeader mode="bell" />
        <ScrollView contentContainerStyle={styles.formScroll}>
          <StepProgressBar step={1} total={1} />
          <Text style={styles.screenTitle}>Verify your account</Text>
          <Text style={styles.screenSub}>
            Enter the verification code sent to your email.
          </Text>

          <GlassCard style={{ gap: 12 }}>
            <View>
              <Text style={styles.inputLabel}>Verification code</Text>
              <TextInput
                accessibilityLabel="Verification code"
                style={styles.pillInput}
                value={verifyCode}
                onChangeText={setVerifyCode}
                keyboardType="number-pad"
                placeholder="Enter verification code"
                placeholderTextColor="#7A90AC"
              />
            </View>
            <Text style={{ fontSize: 11.5, color: CITIZEN_PALETTE.textMuted }}>
              Demo environment: pre-filled verification code accepted immediately.
            </Text>
          </GlassCard>

          <GradientButton
            title="Verify Account"
            onPress={() => {
              setError('');
              setView('enable_location');
            }}
          />

          <View style={{ alignItems: 'center', gap: 8 }}>
            <TouchableOpacity accessibilityRole="button" onPress={() => setVerifyCode('482910')}>
              <Text style={styles.linkBtnText}>Resend code</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => setView('register')}>
              <Text style={styles.linkBtnText}>Change email address</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C08: Reset your password -------------------- */
  if (view === 'reset') {
    return (
      <SkyBackdrop showWave>
        <FloodGuardHeader mode="bell" />
        <ScrollView contentContainerStyle={styles.formScroll}>
          <StepProgressBar step={1} total={1} />
          <Text style={styles.screenTitle}>Reset your password</Text>
          <Text style={styles.screenSub}>
            Enter the email address linked to your account.
          </Text>

          <GlassCard style={{ gap: 12 }}>
            <View>
              <Text style={styles.inputLabel}>Email address</Text>
              <TextInput
                accessibilityLabel="Email address"
                style={styles.pillInput}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="Enter email address"
                placeholderTextColor="#7A90AC"
              />
            </View>
            {resetSent && (
              <Text style={{ fontSize: 12, color: '#0369A1', fontWeight: '600' }}>
                Demo edition: Password reset email is unavailable without SMTP. Use seeded demo credentials (`aarav.sharma@citizen.demo` / `DemoPass#2026`) or sign up a new account.
              </Text>
            )}
          </GlassCard>

          <GradientButton title="Send Reset Link" onPress={() => setResetSent(true)} />

          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              setResetSent(false);
              setView('login');
            }}
            style={styles.linkBtn}
          >
            <Text style={styles.linkBtnText}>Back to Log In</Text>
          </TouchableOpacity>
        </ScrollView>
      </SkyBackdrop>
    );
  }

  /* -------------------- C05 Log In & C06 Sign Up -------------------- */
  const isLogin = view === 'login';

  return (
    <SkyBackdrop showWave>
      <FloodGuardHeader
        mode="bell"
        onPressLogo={() => setView('welcome')}
      />
      <ScrollView contentContainerStyle={styles.formScroll}>
        <StepProgressBar step={1} total={1} />
        <Text style={styles.screenTitle}>{isLogin ? 'Log In' : 'Sign Up'}</Text>
        <Text style={styles.screenSub}>
          {isLogin ? 'Welcome back to FLOODGUARD.' : 'Create an account to track your reports.'}
        </Text>

        <GlassCard style={{ gap: 14 }}>
          {!isLogin && (
            <View>
              <Text style={styles.inputLabel}>Full name</Text>
              <TextInput
                accessibilityLabel="Full name"
                style={styles.pillInput}
                value={name}
                onChangeText={setName}
                placeholder="Enter full name"
                placeholderTextColor="#7A90AC"
              />
            </View>
          )}

          <View>
            <Text style={styles.inputLabel}>Email address</Text>
            <TextInput
              accessibilityLabel="Email address"
              style={styles.pillInput}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="Enter email address"
              placeholderTextColor="#7A90AC"
            />
          </View>

          <View>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput
              accessibilityLabel="Password"
              style={styles.pillInput}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Enter password"
              placeholderTextColor="#7A90AC"
            />
          </View>

          {isLogin && (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                setEmail('aarav.sharma@citizen.demo');
                setPassword('DemoPass#2026');
                setError('');
              }}
              style={{ alignSelf: 'flex-start' }}
            >
              <Text style={{ fontSize: 12, color: CITIZEN_PALETTE.blue, fontWeight: '700' }}>
                Fill Demo Citizen Account
              </Text>
            </TouchableOpacity>
          )}

          {error ? (
            <View style={styles.errorBox} accessibilityRole="alert">
              <Ionicons name="alert-circle" size={16} color="#B91C1C" />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </GlassCard>

        <GradientButton
          title={isLogin ? 'Log In' : 'Create Account'}
          loading={loading}
          onPress={() => void (isLogin ? handleLogin() : handleRegister())}
        />

        <View style={{ alignItems: 'center', gap: 9 }}>
          {isLogin ? (
            <>
              <TouchableOpacity accessibilityRole="button" onPress={() => setView('reset')}>
                <Text style={styles.linkBtnText}>Forgot password?</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError('');
                  setName('');
                  setEmail('');
                  setPassword('');
                  setView('register');
                }}
              >
                <Text style={styles.linkBtnText}>Create an account</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.privacyHint}>
                By continuing, you acknowledge the Privacy Policy.
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  setError('');
                  setEmail('aarav.sharma@citizen.demo');
                  setPassword('DemoPass#2026');
                  setView('login');
                }}
              >
                <Text style={styles.linkBtnText}>Already have an account? Log In</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScrollView>
    </SkyBackdrop>
  );
}

const styles = StyleSheet.create({
  splashWrap: {
    flex: 1,
    backgroundColor: '#35A4F4',
  },
  splashFrame: {
    flex: 1,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  splashCloudLeft: {
    position: 'absolute',
    top: '13%',
    left: -28,
    width: 150,
    height: 46,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.32)',
  },
  splashCloudRight: {
    position: 'absolute',
    top: '21%',
    right: -34,
    width: 170,
    height: 52,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  splashRainDrop: {
    position: 'absolute',
    width: 3,
    height: 18,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
  },
  splashCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 54,
    zIndex: 4,
  },
  splashEmblemStage: {
    width: 200,
    height: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashRippleRing: {
    position: 'absolute',
    width: 162,
    height: 162,
    borderRadius: 81,
    borderWidth: 2.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
  splashShieldFrame: {
    width: 146,
    height: 146,
    borderRadius: 36,
    overflow: 'hidden',
    backgroundColor: '#56B8F5',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    shadowColor: '#0B2C66',
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashShieldImage: {
    width: 162,
    height: 162,
  },
  splashShimmerBar: {
    position: 'absolute',
    top: -30,
    width: 36,
    height: 220,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
  },
  splashWordmark: {
    fontSize: 33,
    fontWeight: '900',
    letterSpacing: 0.8,
    textShadowColor: 'rgba(255, 255, 255, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  splashTagline: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#0B2C66',
    letterSpacing: 0.2,
  },
  splashUnderlineSwoop: {
    marginTop: 8,
    width: 150,
    height: 3.5,
    borderRadius: 99,
    backgroundColor: '#00A8E8',
  },
  splashDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
  },
  splashDot: {
    width: 7.5,
    height: 7.5,
    borderRadius: 99,
    backgroundColor: '#0B2C66',
  },
  splashSkipHint: {
    marginTop: 12,
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(11, 44, 102, 0.65)',
  },
  splashWavesWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 116,
    overflow: 'hidden',
  },
  splashWaveLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  entryScroll: {
    flexGrow: 1,
    paddingBottom: 14,
  },
  entryHeader: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skipPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.88)',
    borderWidth: 1,
    borderColor: '#BEDAF5',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  skipPillText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  heroIllustrationLang: {
    width: '100%',
    height: 245,
  },
  heroIllustrationSlide: {
    width: '100%',
    height: 310,
  },
  entryBody: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  twoToneTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  langPill: {
    height: 54,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    borderWidth: 1.2,
    borderColor: '#CFE2F5',
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  langPillActive: {
    backgroundColor: '#E8F4FF',
    borderColor: '#1E88E5',
    borderWidth: 1.8,
  },
  langPillText: {
    fontSize: 17,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.8,
    borderColor: '#7EA8D8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  radioOuterActive: {
    borderColor: '#0066E8',
  },
  radioInner: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#0066E8',
  },
  slideTextBlock: {
    paddingHorizontal: 24,
    paddingTop: 8,
    alignItems: 'center',
  },
  slideHeading: {
    fontSize: 31,
    lineHeight: 35,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    textAlign: 'center',
    letterSpacing: -0.4,
  },
  slideSubtitle: {
    fontSize: 15,
    lineHeight: 21,
    color: '#2B4263',
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 10,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: '#B8D4EE',
  },
  dotActive: {
    backgroundColor: '#006CE6',
    width: 10,
    height: 10,
  },
  welcomeScroll: {
    flexGrow: 1,
    paddingBottom: 14,
  },
  heroWelcomeImg: {
    width: '100%',
    height: 315,
  },
  welcomeBody: {
    paddingHorizontal: 20,
    alignItems: 'center',
    marginTop: -6,
  },
  welcomeSmall: {
    fontSize: 22,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  welcomeBrand: {
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 0.4,
    marginTop: -2,
  },
  welcomeTagline: {
    fontSize: 15.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
    marginTop: 4,
  },
  taglineBar: {
    width: 190,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#38BDF8',
    marginTop: 8,
    marginBottom: 14,
  },
  welcomeBtnFrame: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.9)',
    padding: 14,
    gap: 11,
  },
  whitePillBtn: {
    height: 50,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE9F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  whitePillBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  icyPillBtn: {
    height: 50,
    borderRadius: 999,
    backgroundColor: '#D6F3FF',
    borderWidth: 1,
    borderColor: '#B5E6FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  icyPillBtnText: {
    fontSize: 16,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
  },
  footerLangRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  footerLangText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  footerDot: {
    fontSize: 13,
    color: CITIZEN_PALETTE.navy,
  },
  formScroll: {
    flexGrow: 1,
    padding: 18,
    gap: 16,
  },
  screenTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: CITIZEN_PALETTE.navy,
    letterSpacing: -0.4,
  },
  screenSub: {
    fontSize: 14,
    color: CITIZEN_PALETTE.textMuted,
    marginTop: -10,
    lineHeight: 20,
  },
  inputLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
    marginBottom: 6,
  },
  pillInput: {
    height: 48,
    borderRadius: 13,
    backgroundColor: CITIZEN_PALETTE.inputBg,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.inputBorder,
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: CITIZEN_PALETTE.navy,
  },
  searchPillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.cardBorder,
    paddingHorizontal: 14,
    height: 48,
  },
  searchPillInput: {
    flex: 1,
    fontSize: 14.5,
    color: CITIZEN_PALETTE.navy,
  },
  shieldFeatureSquare: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkBtn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  linkBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
  },
  privacyHint: {
    fontSize: 12.5,
    fontWeight: '700',
    color: CITIZEN_PALETTE.blue,
    textAlign: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    padding: 9,
  },
  errorText: {
    fontSize: 12,
    color: '#B91C1C',
    fontWeight: '600',
    flex: 1,
  },
});
