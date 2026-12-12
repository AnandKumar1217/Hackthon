import { describe, expect, it } from 'vitest';
import {
  createInitialCitizenNavState,
  resolveCitizenBackAction,
  selectTopLevelTab,
} from '../src/navigation/citizenNavigationPolicy';

describe('FLOODGUARD Citizen Bottom Tab & Nested Back Navigation Policy', () => {
  it('Scenario 1: Home -> Map -> Profile -> Back goes to Home (NOT Map)', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'map');
    nav = selectTopLevelTab(nav, 'profile');
    expect(nav.activeTab).toBe('profile');

    const back1 = resolveCitizenBackAction(nav, 1000);
    expect(back1.handled).toBe(true);
    expect(back1.action).toBe('fallback_to_home');
    expect(back1.nextState.activeTab).toBe('home');
  });

  it('Scenario 2: Home -> Discover -> Profile -> Back goes to Home (no tab history stack)', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'discover');
    nav = selectTopLevelTab(nav, 'profile');

    const back = resolveCitizenBackAction(nav, 1000);
    expect(back.handled).toBe(true);
    expect(back.action).toBe('fallback_to_home');
    expect(back.nextState.activeTab).toBe('home');
  });

  it('Scenario 3: Home -> Chats (or My Reports) -> Profile -> Back goes to Home', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'chats');
    nav = selectTopLevelTab(nav, 'profile');
    expect(resolveCitizenBackAction(nav, 1000).nextState.activeTab).toBe('home');

    // Verify existing FLOODGUARD tabs (Home -> My Reports -> Map -> Profile -> Back = Home)
    let nav2 = createInitialCitizenNavState();
    nav2 = selectTopLevelTab(nav2, 'my_reports');
    nav2 = selectTopLevelTab(nav2, 'map');
    nav2 = selectTopLevelTab(nav2, 'profile');
    expect(resolveCitizenBackAction(nav2, 1000).nextState.activeTab).toBe('home');

    // Verify Map -> Home -> Profile -> Back = Home
    let nav3 = createInitialCitizenNavState({ activeTab: 'map' });
    nav3 = selectTopLevelTab(nav3, 'home');
    nav3 = selectTopLevelTab(nav3, 'profile');
    expect(resolveCitizenBackAction(nav3, 1000).nextState.activeTab).toBe('home');
  });

  it('Scenario 4: Map -> Incident Preview -> Back goes straight to Map in 1 step, then Back goes Home', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'map');
    nav = { ...nav, mapSubView: 'preview' };

    const backToMap = resolveCitizenBackAction(nav, 1000);
    expect(backToMap.handled).toBe(true);
    expect(backToMap.action).toBe('pop_nested_flow');
    expect(backToMap.nextState.activeTab).toBe('map');
    expect(backToMap.nextState.mapSubView).toBe('main');

    const backToHome = resolveCitizenBackAction(backToMap.nextState, 1100);
    expect(backToHome.handled).toBe(true);
    expect(backToHome.action).toBe('fallback_to_home');
    expect(backToHome.nextState.activeTab).toBe('home');
  });

  it('Scenario 5: Home -> Report -> Location (Step 2) -> Back = Report (Step 1), then Back = Home', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'report');
    nav = { ...nav, reportSubView: 2 };

    const backToReportPhoto = resolveCitizenBackAction(nav, 1000);
    expect(backToReportPhoto.handled).toBe(true);
    expect(backToReportPhoto.action).toBe('pop_nested_flow');
    expect(backToReportPhoto.nextState.activeTab).toBe('report');
    expect(backToReportPhoto.nextState.reportSubView).toBe(1);

    const backToHome = resolveCitizenBackAction(backToReportPhoto.nextState, 1100);
    expect(backToHome.handled).toBe(true);
    expect(backToHome.action).toBe('fallback_to_home');
    expect(backToHome.nextState.activeTab).toBe('home');
  });

  it('Scenario 6: Profile -> Settings -> Accessibility -> Back = Settings -> Back = Profile -> Back = Home', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'profile');
    nav = { ...nav, profileSubView: 'settings' };
    nav = { ...nav, profileSubView: 'accessibility' };

    const backToSettings = resolveCitizenBackAction(nav, 1000);
    expect(backToSettings.nextState.profileSubView).toBe('settings');
    expect(backToSettings.nextState.activeTab).toBe('profile');

    const backToProfile = resolveCitizenBackAction(backToSettings.nextState, 1100);
    expect(backToProfile.nextState.profileSubView).toBe('hub');
    expect(backToProfile.nextState.activeTab).toBe('profile');

    const backToHome = resolveCitizenBackAction(backToProfile.nextState, 1200);
    expect(backToHome.action).toBe('fallback_to_home');
    expect(backToHome.nextState.activeTab).toBe('home');
  });

  it('Scenario 7: Modal open -> Back closes only the modal without navigating away', () => {
    const nav = createInitialCitizenNavState({
      activeTab: 'report',
      reportSubView: 2,
      activeModal: 'location_picker',
    });

    const back = resolveCitizenBackAction(nav, 1000);
    expect(back.handled).toBe(true);
    expect(back.action).toBe('close_modal');
    expect(back.nextState.activeModal).toBeNull();
    expect(back.nextState.activeTab).toBe('report');
    expect(back.nextState.reportSubView).toBe(2);
  });

  it('Scenario 8: Home root -> Back arms double-back exit and exits on second press without opening any other tab', () => {
    let nav = createInitialCitizenNavState();
    nav = selectTopLevelTab(nav, 'map');
    nav = selectTopLevelTab(nav, 'profile');
    // Back from Profile -> Home
    nav = resolveCitizenBackAction(nav, 1000).nextState;
    expect(nav.activeTab).toBe('home');

    // First Back at Home arms exit (stays on Home)
    const firstHomeBack = resolveCitizenBackAction(nav, 1500);
    expect(firstHomeBack.handled).toBe(true);
    expect(firstHomeBack.action).toBe('arm_exit');
    expect(firstHomeBack.nextState.activeTab).toBe('home');

    // Second Back within 2200ms allows app exit
    const secondHomeBack = resolveCitizenBackAction(firstHomeBack.nextState, 2400);
    expect(secondHomeBack.handled).toBe(false);
    expect(secondHomeBack.action).toBe('exit_app');
  });

  it('preserves parent tab for shared secondary flows (Alternate Route & Report Details)', () => {
    // Alternate Route opened from Home returns to Home
    const fromHome = createInitialCitizenNavState({
      activeTab: 'home',
      secondary: 'alternate_route',
    });
    const r1 = resolveCitizenBackAction(fromHome, 1000);
    expect(r1.nextState.secondary).toBeNull();
    expect(r1.nextState.activeTab).toBe('home');

    // Alternate Route opened from Map returns to Map
    const fromMap = createInitialCitizenNavState({
      activeTab: 'map',
      secondary: 'alternate_route',
    });
    const r2 = resolveCitizenBackAction(fromMap, 1000);
    expect(r2.nextState.secondary).toBeNull();
    expect(r2.nextState.activeTab).toBe('map');

    // Report Details -> Add Info -> Back -> Report Details -> Back -> My Reports
    const addInfo = createInitialCitizenNavState({
      activeTab: 'my_reports',
      secondary: 'report_detail',
      secondarySubView: 'report_add_info',
    });
    const backToDetail = resolveCitizenBackAction(addInfo, 1000);
    expect(backToDetail.nextState.secondary).toBe('report_detail');
    expect(backToDetail.nextState.secondarySubView).toBeNull();

    const backToMyReports = resolveCitizenBackAction(backToDetail.nextState, 1100);
    expect(backToMyReports.nextState.secondary).toBeNull();
    expect(backToMyReports.nextState.activeTab).toBe('my_reports');
  });
});
