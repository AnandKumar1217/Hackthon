import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import {
  getSeverityMeta,
  getStatusMeta,
  type IncidentStatus,
  type SeverityLevel,
} from '@floodguard/design-system';
import type { HistoricalHotspot, Incident, Ward } from '@floodguard/shared';
import { CitizenFloodMap } from './CitizenFloodMap';
import type { MapUserLocation } from './CitizenFloodMap.types';
import { getIncidentSymbolSpec, projectLatLngToSchematic } from '../utils/incidentSymbols';

export type CitizenTab = 'home' | 'map' | 'report' | 'my_reports' | 'profile';

export const CITIZEN_PALETTE = {
  navy: '#0F172A',
  teal: '#0284C7',
  blue: '#1D4ED8',
  cyan: '#0EA5E9',
  textMuted: '#64748B',
  skyTop: '#F4F7FB',
  skyMid: '#F4F7FB',
  skyBottom: '#F8FAFC',
  cardBg: '#FFFFFF',
  cardBorder: '#E2E8F0',
  divider: '#F1F5F9',
  inputBg: '#F8FAFC',
  inputBorder: '#CBD5E1',
  iconCircleBg: '#EFF6FF',
};

export function FloodGuardLogo({ size = 36 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: '#0066E8',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityLabel="FLOODGUARD Shield"
    >
      <Ionicons name="shield-checkmark-outline" size={Math.round(size * 0.56)} color="#FFFFFF" />
    </View>
  );
}

export function FloodGuardWordmark({ fontSize = 18 }: { fontSize?: number }) {
  return (
    <Text style={[styles.wordmark, { fontSize, color: CITIZEN_PALETTE.navy }]}>
      Floodguard
    </Text>
  );
}

export function FloodGuardHeader(_props: {
  mode?: 'demo' | 'bell' | 'both';
  unreadCount?: number;
  onPressBell?: () => void;
  onPressDemo?: () => void;
  onPressLogo?: () => void;
}) {
  return null;
}

export function BottomWaveDecoration({ height = 0 }: { height?: number }) {
  if (height <= 0) return null;
  return <View style={{ height: 4 }} pointerEvents="none" />;
}

export function SkyBackdrop({
  children,
  style,
}: {
  children: React.ReactNode;
  showWave?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.skyRoot, style]}>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

export function StepProgressBar({
  step = 1,
  total = 1,
}: {
  step?: number;
  total?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const count = Math.max(1, total);
  return (
    <View style={styles.progressRow} accessibilityRole="progressbar">
      {Array.from({ length: count }).map((_, idx) => {
        const filled = idx < step;
        return (
          <View
            key={idx}
            style={[
              styles.progressTrack,
              !filled && { backgroundColor: '#D6E6F6' },
            ]}
          >
            {filled && (
              <Svg width="100%" height="100%" preserveAspectRatio="none">
                <Defs>
                  <LinearGradient id={`pg-${uid}-${idx}`} x1="0%" y1="0%" x2="100%" y2="0%">
                    <Stop offset="0%" stopColor="#0066E8" />
                    <Stop offset="100%" stopColor="#00A6C8" />
                  </LinearGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" rx="3" fill={`url(#pg-${uid}-${idx})`} />
              </Svg>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function GradientButton({
  title,
  onPress,
  disabled,
  loading,
  style,
  accessibilityLabel,
  showArrow = true,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  showArrow?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      disabled={disabled || loading}
      onPress={onPress}
      activeOpacity={0.86}
      style={[
        styles.gradBtnWrap,
        (disabled || loading) && { opacity: 0.65 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color="#FFFFFF" />
      ) : (
        <View style={styles.gradBtnInner}>
          <Text style={styles.gradBtnText}>{title}</Text>
          {showArrow && <Ionicons name="arrow-forward" size={17} color="#FFFFFF" />}
        </View>
      )}
    </TouchableOpacity>
  );
}

export function GlassCard({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.glassCard, style]}>{children}</View>;
}

export function MenuListRow({
  icon,
  title,
  subtitle,
  onPress,
  isLast = false,
  rightBadge,
  iconColor = '#1D6FE8',
  showChevron = true,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  isLast?: boolean;
  rightBadge?: string;
  iconColor?: string;
  showChevron?: boolean;
}) {
  const content = (
    <View style={[styles.listRow, !isLast && styles.listRowBorder]}>
      <View style={styles.listIconCircle}>
        <Ionicons name={icon} size={19} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.listRowTitle} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.listRowSub} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightBadge ? (
        <View style={styles.rowRightPill}>
          <Text style={styles.rowRightPillText}>{rightBadge}</Text>
        </View>
      ) : null}
      {showChevron && onPress && (
        <Ionicons name="chevron-forward" size={18} color="#1D6FE8" />
      )}
    </View>
  );

  if (!onPress) return content;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}: ${subtitle}` : title}
      onPress={onPress}
      activeOpacity={0.72}
    >
      {content}
    </TouchableOpacity>
  );
}

export function DemoMapCard({
  incidents = [],
  wards = [],
  hotspots = [],
  userLocation,
  selectedIncidentId,
  showVerified = true,
  showUnverified = true,
  showHistorical = false,
  rainfallMmHr = 0,
  zoom = 1,
  onZoomIn,
  onZoomOut,
  onSelectIncident,
  onSelectMapCoords,
  onMapTouchStateChange,
  pinOverride,
  focusWard,
  searchFocusWard,
  height = 205,
  fillParent = false,
  hideFooter = false,
  hideTopBadge = false,
  controlsBottomOffset = 10,
}: {
  incidents?: Incident[];
  wards?: Ward[];
  hotspots?: HistoricalHotspot[];
  userLocation?: MapUserLocation | null;
  selectedIncidentId?: string;
  showVerified?: boolean;
  showUnverified?: boolean;
  showHistorical?: boolean;
  rainfallMmHr?: number;
  zoom?: number;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onSelectIncident?: (id: string) => void;
  onSelectMapCoords?: (coords: { lat: number; lng: number }) => void;
  onMapTouchStateChange?: (interacting: boolean) => void;
  pinOverride?: { mapX: number; mapY: number; lat?: number; lng?: number; label?: string };
  focusWard?: Ward;
  searchFocusWard?: Ward;
  height?: number;
  fillParent?: boolean;
  hideFooter?: boolean;
  hideTopBadge?: boolean;
  controlsBottomOffset?: number;
}) {
  const visibleIncidents = incidents.filter((inc) => {
    const isUnverified = inc.status === 'unverified' || inc.status === 'acknowledged';
    if (isUnverified && !showUnverified) return false;
    if (!isUnverified && !showVerified) return false;
    return true;
  });

  const userProj =
    userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lng)
      ? projectLatLngToSchematic(userLocation.lat, userLocation.lng, wards)
      : null;

  const viewBox = (() => {
    if (zoom <= 1) return '120 110 780 650';
    const vw = Math.round(780 / zoom);
    const vh = Math.round(650 / zoom);
    const targetInc = incidents.find((i) => i.id === selectedIncidentId);
    const cx = pinOverride?.mapX ?? targetInc?.mapX ?? userProj?.mapX ?? focusWard?.mapX ?? 540;
    const cy = pinOverride?.mapY ?? targetInc?.mapY ?? userProj?.mapY ?? focusWard?.mapY ?? 485;
    const vx = Math.max(40, Math.min(960 - vw, Math.round(cx - vw / 2)));
    const vy = Math.max(40, Math.min(820 - vh, Math.round(cy - vh / 2)));
    return `${vx} ${vy} ${vw} ${vh}`;
  })();

  const schematicFallback = (
    <View
      style={[
        { position: 'relative', backgroundColor: '#ECEFF4' },
        fillParent ? { flex: 1, height: '100%' } : { height },
      ]}
    >
      <Svg width="100%" height="100%" viewBox={viewBox}>
          {/* Crisp Light Civic Cartography Base matching Editable UI */}
          <Rect x="0" y="0" width="1000" height="860" fill="#ECEFF4" />

          {/* Parks, Lake Basins & Green Belts */}
          <Path d="M 140 130 L 340 155 L 315 305 L 125 270 Z" fill="#D6EAD7" />
          <Path d="M 650 175 L 895 190 L 860 355 L 675 335 Z" fill="#DCEEDC" />
          <Path d="M 210 525 L 420 515 L 395 715 L 185 680 Z" fill="#D6EAD7" />
          <Path d="M 595 615 L 795 625 L 765 765 L 570 735 Z" fill="#DCEEDC" />

          {/* Bellandur Lake & Vrishabhavathi / Agara Channels */}
          <Path
            d="M 620 110 C 660 280, 690 420, 740 580 C 765 650, 780 740, 810 830"
            fill="none"
            stroke="#BAE0FA"
            strokeWidth="18"
            strokeLinecap="round"
          />
          <Path
            d="M 676 575 Q 726 548 784 568 Q 798 606 742 618 Q 684 612 676 575 Z"
            fill="#B5DDF9"
            stroke="#8ECAEF"
            strokeWidth="2"
          />
          <Path
            d="M 390 618 Q 430 600 462 622 Q 452 652 406 648 Q 382 638 390 618 Z"
            fill="#B5DDF9"
            stroke="#8ECAEF"
            strokeWidth="1.5"
          />

          {/* Secondary Neighborhood Street Grid */}
          {[165, 225, 285, 345, 405, 465, 525, 585, 645, 705, 765].map((y) => (
            <Line key={`h-${y}`} x1="50" y1={y} x2="960" y2={y + 18} stroke="#FFFFFF" strokeWidth="3.5" />
          ))}
          {[180, 260, 340, 420, 500, 580, 660, 740, 820].map((x) => (
            <Line key={`v-${x}`} x1={x} y1="70" x2={x - 28} y2="800" stroke="#FFFFFF" strokeWidth="3.5" />
          ))}

          {/* Arterial Corridors */}
          <Path
            d="M 110 295 C 320 335, 510 425, 895 515"
            fill="none"
            stroke="#DFC16C"
            strokeWidth="14"
            strokeLinecap="round"
          />
          <Path
            d="M 110 295 C 320 335, 510 425, 895 515"
            fill="none"
            stroke="#FEF0C3"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <Path
            d="M 485 110 C 495 310, 520 500, 495 790"
            fill="none"
            stroke="#DFC16C"
            strokeWidth="13"
            strokeLinecap="round"
          />
          <Path
            d="M 485 110 C 495 310, 520 500, 495 790"
            fill="none"
            stroke="#FEF0C3"
            strokeWidth="9"
            strokeLinecap="round"
          />
          <Path
            d="M 485 195 C 635 190, 780 305, 820 475"
            fill="none"
            stroke="#E2C980"
            strokeWidth="10"
            strokeLinecap="round"
          />
          <Path
            d="M 485 195 C 635 190, 780 305, 820 475"
            fill="none"
            stroke="#FEF5D6"
            strokeWidth="6.5"
            strokeLinecap="round"
          />

          {/* Historical Hotspots when toggled ON */}
          {showHistorical &&
            hotspots.map((h) => (
              <G key={h.id}>
                <Circle
                  cx={h.mapX}
                  cy={h.mapY}
                  r="22"
                  fill="rgba(234, 88, 12, 0.14)"
                  stroke="#EA580C"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
              </G>
            ))}

          {/* Clean District Labels */}
          <SvgText x="390" y="252" fill="#475569" fontSize="18" fontWeight="700">
            Koramangala
          </SvgText>
          <SvgText x="545" y="392" fill="#1E293B" fontSize="18" fontWeight="700">
            Silk Board
          </SvgText>
          <SvgText x="770" y="292" fill="#475569" fontSize="17" fontWeight="700">
            Outer Ring Rd
          </SvgText>
          <SvgText x="568" y="612" fill="#475569" fontSize="17" fontWeight="700">
            HSR Layout
          </SvgText>
          {wards.slice(0, 3).map((w) => (
            <SvgText
              key={`lbl-${w.id}`}
              x={w.mapX}
              y={w.mapY + 34}
              textAnchor="middle"
              fill="#64748B"
              fontSize="13.5"
              fontWeight="600"
            >
              {w.name.split('/')[0].trim()}
            </SvgText>
          ))}

          {/* Pin Override (for Step 2 Confirm Location) */}
          {pinOverride ? (
            <G>
              <Circle cx={pinOverride.mapX} cy={pinOverride.mapY} r="28" fill="rgba(0, 102, 232, 0.16)" />
              <Path
                d={`M ${pinOverride.mapX} ${pinOverride.mapY} C ${pinOverride.mapX - 18} ${pinOverride.mapY - 18}, ${pinOverride.mapX - 18} ${pinOverride.mapY - 46}, ${pinOverride.mapX} ${pinOverride.mapY - 46} C ${pinOverride.mapX + 18} ${pinOverride.mapY - 46}, ${pinOverride.mapX + 18} ${pinOverride.mapY - 18}, ${pinOverride.mapX} ${pinOverride.mapY} Z`}
                fill="#0066E8"
                stroke="#FFFFFF"
                strokeWidth="3"
              />
              <Circle cx={pinOverride.mapX} cy={pinOverride.mapY - 30} r="6" fill="#FFFFFF" />
            </G>
          ) : (
            visibleIncidents.map((inc) => {
              const spec = getIncidentSymbolSpec(inc);
              const isSelected = inc.id === selectedIncidentId;
              const isUrgent = inc.severity === 'critical' || inc.severity === 'high';
              const pinFill = spec.color;
              const pressProp = onSelectIncident
                ? Platform.OS === 'web'
                  ? ({
                      onClick: () => onSelectIncident(inc.id),
                      role: 'button',
                      tabIndex: 0,
                      'aria-label': `${spec.shortLabel}: ${inc.title} at ${inc.wardName}`,
                    } as Record<string, unknown>)
                  : { onPress: () => onSelectIncident(inc.id), accessibilityRole: 'button' as const }
                : {};
              const cy = inc.mapY - 18;
              return (
                <G key={inc.id} {...pressProp}>
                  {(isSelected || isUrgent) && (
                    <Circle
                      cx={inc.mapX}
                      cy={cy}
                      r={isSelected ? '32' : '24'}
                      fill={isUrgent ? 'rgba(220,38,38,0.20)' : pinFill}
                      opacity={isUrgent ? 1 : 0.22}
                    />
                  )}
                  <Circle
                    cx={inc.mapX}
                    cy={cy}
                    r="18"
                    fill={pinFill}
                    stroke="#FFFFFF"
                    strokeWidth={isSelected ? '4' : '3'}
                  />
                  {spec.kind === 'flood_flow' || spec.kind === 'lake_breach' ? (
                    <>
                      <Path
                        d={`M ${inc.mapX - 9} ${cy - 4} Q ${inc.mapX - 4} ${cy - 8}, ${inc.mapX} ${cy - 4} T ${inc.mapX + 9} ${cy - 4}`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                      />
                      <Path
                        d={`M ${inc.mapX - 9} ${cy + 3} Q ${inc.mapX - 4} ${cy - 1}, ${inc.mapX} ${cy + 3} T ${inc.mapX + 9} ${cy + 3}`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                      />
                    </>
                  ) : spec.kind === 'accident' ? (
                    <>
                      <Rect x={inc.mapX - 8} y={cy - 3} width="16" height="7" rx="2.5" fill="#FFFFFF" />
                      <Path
                        d={`M ${inc.mapX - 5} ${cy - 3} L ${inc.mapX - 3} ${cy - 8} L ${inc.mapX + 3} ${cy - 8} L ${inc.mapX + 5} ${cy - 3} Z`}
                        fill="#FFFFFF"
                      />
                    </>
                  ) : spec.kind === 'basement' ? (
                    <Path
                      d={`M ${inc.mapX} ${cy - 8} L ${inc.mapX - 8} ${cy} L ${inc.mapX - 5} ${cy} L ${inc.mapX - 5} ${cy + 7} L ${inc.mapX + 5} ${cy + 7} L ${inc.mapX + 5} ${cy} L ${inc.mapX + 8} ${cy} Z`}
                      fill="#FFFFFF"
                    />
                  ) : spec.kind === 'tree_hazard' ? (
                    <>
                      <Path
                        d={`M ${inc.mapX} ${cy - 8} L ${inc.mapX - 8} ${cy + 7} L ${inc.mapX + 8} ${cy + 7} Z`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.4"
                      />
                      <Line x1={inc.mapX} y1={cy - 2} x2={inc.mapX} y2={cy + 3} stroke="#FFFFFF" strokeWidth="2.2" />
                    </>
                  ) : (
                    <>
                      <Path
                        d={`M ${inc.mapX - 7} ${cy - 3} L ${inc.mapX - 7} ${cy + 3} L ${inc.mapX + 7} ${cy + 3} L ${inc.mapX + 7} ${cy - 3}`}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <Line x1={inc.mapX} y1={cy - 7} x2={inc.mapX} y2={cy + 2} stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
                    </>
                  )}
                </G>
              );
            })
          )}

          {/* User Live GPS Location Beacon in Schematic View */}
          {userProj && (
            <G>
              <Circle cx={userProj.mapX} cy={userProj.mapY} r="28" fill="rgba(0, 102, 232, 0.20)" />
              <Circle
                cx={userProj.mapX}
                cy={userProj.mapY}
                r="13"
                fill="#0066E8"
                stroke="#FFFFFF"
                strokeWidth="4"
              />
            </G>
          )}
        </Svg>

        {/* Map provenance pill top-left */}
        <View style={styles.demoMapTag}>
          <Text style={styles.demoMapTagText}>Bengaluru · Simulated Map</Text>
        </View>

        {/* +/- Zoom Buttons bottom-right */}
      {(onZoomIn || onZoomOut) && (
          <View style={styles.mapZoomStack}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Zoom in map"
              onPress={onZoomIn}
              style={[styles.mapZoomBtn, styles.mapZoomDivider]}
            >
              <Ionicons name="add" size={18} color="#0B2C66" />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Zoom out map"
              onPress={onZoomOut}
              style={styles.mapZoomBtn}
            >
              <Ionicons name="remove" size={18} color="#0B2C66" />
            </TouchableOpacity>
          </View>
        )}
    </View>
  );

  return (
    <View style={fillParent ? { flex: 1, width: '100%', height: '100%' } : styles.mapCard}>
      <CitizenFloodMap
        incidents={incidents}
        wards={wards}
        hotspots={hotspots}
        userLocation={userLocation}
        selectedIncidentId={selectedIncidentId}
        showVerified={showVerified}
        showUnverified={showUnverified}
        showHistorical={showHistorical}
        rainfallMmHr={rainfallMmHr}
        zoom={zoom}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onSelectIncident={onSelectIncident}
        onSelectMapCoords={onSelectMapCoords}
        onMapTouchStateChange={onMapTouchStateChange}
        pinOverride={pinOverride}
        focusWard={focusWard}
        searchFocusWard={searchFocusWard}
        height={height}
        fillParent={fillParent}
        hideTopBadge={hideTopBadge}
        controlsBottomOffset={controlsBottomOffset}
        fallback={schematicFallback}
      />

      {/* Clean Icon & Risk Legend Footer */}
      {!hideFooter && (
        <View style={styles.mapFooter}>
          <View style={styles.mapLegendItem}>
            <View style={[styles.mapLegendDot, { backgroundColor: '#0066E8' }]} />
            <Text style={styles.mapLegendText}>You</Text>
          </View>
          <View style={styles.mapLegendItem}>
            <Ionicons name="water" size={12} color="#0284C7" />
            <Text style={styles.mapLegendText}>Flood</Text>
          </View>
          <View style={styles.mapLegendItem}>
            <Ionicons name="car" size={12} color="#DC2626" />
            <Text style={styles.mapLegendText}>Accident</Text>
          </View>
          <View style={styles.mapLegendItem}>
            <Ionicons name="warning" size={12} color="#EA580C" />
            <Text style={styles.mapLegendText}>Hazard</Text>
          </View>
          {showHistorical && (
            <View style={styles.mapLegendItem}>
              <View style={[styles.mapLegendDot, { backgroundColor: '#EA580C' }]} />
              <Text style={styles.mapLegendText}>
                {rainfallMmHr >= 2.5 ? 'Rain Risk Zone' : 'Known Spot'}
              </Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

export function DemoNoticeBanner({ text }: { text: string }) {
  return (
    <View style={styles.demoBanner} accessibilityRole="text">
      <Ionicons name="information-circle" size={13} color="#0369A1" />
      <Text style={styles.demoBannerText} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

export function SeverityPill({ severity }: { severity: SeverityLevel }) {
  const isDanger = severity === 'critical' || severity === 'high';
  const isWatch = severity === 'medium';
  const color = isDanger ? '#B91C1C' : isWatch ? '#B45309' : '#047857';
  const bg = isDanger ? '#FEF2F2' : isWatch ? '#FFFBEB' : '#ECFDF5';
  const border = isDanger ? '#FECACA' : isWatch ? '#FDE68A' : '#A7F3D0';
  const label = isDanger ? 'Danger' : isWatch ? 'Watch' : 'Low';
  const iconName = isDanger ? 'alert-circle' : isWatch ? 'warning' : 'checkmark-circle';

  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: bg, borderColor: border },
      ]}
    >
      <Ionicons name={iconName} size={11} color={color} />
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

export function StatusPill({ status }: { status: IncidentStatus }) {
  const meta = getStatusMeta(status);
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: `${meta.hex}18`, borderColor: `${meta.hex}55` },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: meta.hex }]} />
      <Text style={[styles.pillText, { color: CITIZEN_PALETTE.navy }]}>{meta.label}</Text>
    </View>
  );
}

const PILL_TABS: Array<{
  id: Exclude<CitizenTab, 'report'>;
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
}> = [
  { id: 'home', activeIcon: 'home', inactiveIcon: 'home-outline' },
  { id: 'map', activeIcon: 'map', inactiveIcon: 'map-outline' },
  { id: 'my_reports', activeIcon: 'document-text', inactiveIcon: 'document-text-outline' },
  { id: 'profile', activeIcon: 'settings', inactiveIcon: 'settings-outline' },
];

export function BottomTabBar({
  activeTab,
  onSelectTab,
  labels,
  reportsCount,
}: {
  activeTab: CitizenTab;
  onSelectTab: (tab: CitizenTab) => void;
  labels: {
    home: string;
    map: string;
    report: string;
    myReports: string;
    profile: string;
  };
  reportsCount: number;
}) {
  const [trackWidth, setTrackWidth] = useState(0);
  const pillIndex = PILL_TABS.findIndex((t) => t.id === activeTab);
  const tabWidth = trackWidth > 0 ? trackWidth / PILL_TABS.length : 0;

  const sliderX = useRef(new Animated.Value(0)).current;
  const sliderOpacity = useRef(new Animated.Value(pillIndex >= 0 ? 1 : 0)).current;
  const reportScale = useRef(new Animated.Value(activeTab === 'report' ? 1.05 : 1)).current;
  const prevIndexRef = useRef(pillIndex);

  useEffect(() => {
    if (pillIndex >= 0 && tabWidth > 0) {
      if (prevIndexRef.current < 0) {
        sliderX.setValue(pillIndex * tabWidth);
      } else {
        Animated.spring(sliderX, {
          toValue: pillIndex * tabWidth,
          tension: 195,
          friction: 22,
          useNativeDriver: true,
        }).start();
      }
      Animated.timing(sliderOpacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
    } else if (pillIndex < 0) {
      Animated.timing(sliderOpacity, {
        toValue: 0,
        duration: 160,
        useNativeDriver: true,
      }).start();
    }
    prevIndexRef.current = pillIndex;
  }, [pillIndex, tabWidth, sliderX, sliderOpacity]);

  useEffect(() => {
    Animated.spring(reportScale, {
      toValue: activeTab === 'report' ? 1.06 : 1,
      tension: 210,
      friction: 16,
      useNativeDriver: true,
    }).start();
  }, [activeTab, reportScale]);

  const tabLabelMap: Record<Exclude<CitizenTab, 'report'>, string> = {
    home: labels.home,
    map: labels.map,
    my_reports: labels.myReports,
    profile: labels.profile,
  };

  return (
    <View style={styles.dockOuterWrap}>
      <View style={styles.dockGlassShell} accessibilityRole="tablist">
        {/* Top Centered Camera / Report Action Capsule */}
        <Animated.View style={{ transform: [{ scale: reportScale }], alignSelf: 'center' }}>
          <TouchableOpacity
            accessibilityRole="tab"
            accessibilityLabel={labels.report}
            accessibilityState={{ selected: activeTab === 'report' }}
            onPress={() => onSelectTab('report')}
            activeOpacity={0.86}
            style={[
              styles.reportGlassPill,
              activeTab === 'report' && styles.reportGlassPillActive,
            ]}
          >
            <Ionicons name="camera" size={16} color="#FFFFFF" />
            <Text style={styles.reportGlassPillText} numberOfLines={1}>
              {labels.report}
            </Text>
          </TouchableOpacity>
        </Animated.View>

        {/* Bottom 4-Destination Glass Pill with Sliding Active Bubble */}
        <View
          style={styles.pillTrack}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - trackWidth) > 1) {
              setTrackWidth(w);
              if (pillIndex >= 0) {
                sliderX.setValue(pillIndex * (w / PILL_TABS.length));
              }
            }
          }}
        >
          {tabWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.pillActiveSlider,
                {
                  width: Math.max(44, tabWidth - 6),
                  opacity: sliderOpacity,
                  transform: [{ translateX: Animated.add(sliderX, 3) }],
                },
              ]}
            />
          )}

          {PILL_TABS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <TabButton
                key={item.id}
                icon={isActive ? item.activeIcon : item.inactiveIcon}
                label={tabLabelMap[item.id]}
                active={isActive}
                badge={item.id === 'my_reports' ? reportsCount : undefined}
                onPress={() => onSelectTab(item.id)}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

function TabButton({
  icon,
  label,
  active,
  badge,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  badge?: number;
  onPress: () => void;
}) {
  const iconScale = useRef(new Animated.Value(active ? 1.06 : 1)).current;

  useEffect(() => {
    if (active) {
      iconScale.setValue(0.88);
      Animated.spring(iconScale, {
        toValue: 1.06,
        tension: 240,
        friction: 14,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(iconScale, {
        toValue: 1,
        duration: 150,
        useNativeDriver: true,
      }).start();
    }
  }, [active, iconScale]);

  return (
    <TouchableOpacity
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.tabBtn}
      activeOpacity={0.78}
    >
      <Animated.View style={[styles.tabIconWrap, { transform: [{ scale: iconScale }] }]}>
        <Ionicons
          name={icon}
          size={21}
          color={active ? '#0066E8' : '#64748B'}
        />
        {badge !== undefined && badge > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        )}
      </Animated.View>
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: active ? '#0066E8' : '#475569',
            fontWeight: active ? '700' : '600',
          },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  skyRoot: {
    flex: 1,
    backgroundColor: '#F4F7FB',
  },
  headerBar: {
    minHeight: 56,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
    zIndex: 10,
  },
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  wordmark: {
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  demoChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  sandboxDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#0EA5E9',
  },
  demoChipBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    letterSpacing: 0.2,
  },
  bellIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDot: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  waveContainer: {
    width: '100%',
    overflow: 'hidden',
  },
  progressRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  gradBtnWrap: {
    height: 50,
    borderRadius: 14,
    backgroundColor: '#0066E8',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    shadowColor: '#0066E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  gradBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  gradBtnText: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  glassCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  listRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: CITIZEN_PALETTE.divider,
  },
  listIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: CITIZEN_PALETTE.iconCircleBg,
    borderWidth: 1,
    borderColor: '#D2E5FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: CITIZEN_PALETTE.navy,
  },
  listRowSub: {
    fontSize: 12.5,
    color: CITIZEN_PALETTE.textMuted,
    marginTop: 2,
  },
  rowRightPill: {
    backgroundColor: '#EBF4FF',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  rowRightPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#006CE6',
  },
  mapCard: {
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: CITIZEN_PALETTE.cardBorder,
    shadowColor: '#0B4B94',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.09,
    shadowRadius: 18,
    elevation: 3,
  },
  demoMapTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  demoMapTagText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#334155',
    letterSpacing: 0.2,
  },
  mapZoomStack: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    backgroundColor: 'rgba(255,255,255,0.96)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#D6E4F2',
    overflow: 'hidden',
  },
  mapZoomBtn: {
    width: 34,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapZoomDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2EBF4',
  },
  mapFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EDF3FA',
  },
  mapLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  mapLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  mapLegendText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2B4263',
  },
  mapGeoNote: {
    marginLeft: 'auto',
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  demoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E0F2FE',
    borderBottomWidth: 1,
    borderBottomColor: '#BAE6FD',
    paddingHorizontal: 14,
    paddingVertical: 5,
  },
  demoBannerText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#0369A1',
    letterSpacing: 0.2,
    flex: 1,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  dockOuterWrap: {
    backgroundColor: '#F4F7FB',
    paddingHorizontal: 14,
    paddingTop: 5,
    paddingBottom: Platform.OS === 'android' ? 12 : 9,
  },
  dockGlassShell: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 32,
    borderWidth: 1,
    borderColor: '#DCE7F5',
    paddingTop: 8,
    paddingBottom: 7,
    paddingHorizontal: 8,
    gap: 7,
    shadowColor: '#0066E8',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 16,
    elevation: 8,
  },
  reportGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#0066E8',
    borderWidth: 1,
    borderColor: '#60A5FA',
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 6.5,
    shadowColor: '#0066E8',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 4,
  },
  reportGlassPillActive: {
    backgroundColor: '#1D4ED8',
    borderColor: '#BAE6FD',
  },
  reportGlassPillText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  pillTrack: {
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#DBEAFE',
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  pillActiveSlider: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: 25,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    shadowColor: '#0066E8',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 3,
  },
  tabBtn: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2.5,
    zIndex: 2,
  },
  tabIconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.1,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: '#0066E8',
    borderWidth: 1.5,
    borderColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '800',
  },
});
