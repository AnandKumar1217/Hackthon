export type CitizenNavTab = 'home' | 'map' | 'report' | 'my_reports' | 'profile';

export type CitizenModalKind =
  | 'location_picker'
  | 'landmark_editor'
  | 'confirm_erase'
  | 'privacy_detail'
  | 'help_detail';

export type CitizenSecondaryKind =
  | 'confirmation'
  | 'report_detail'
  | 'alerts'
  | 'alternate_route';

export type CitizenSecondarySubView =
  | 'alert_detail'
  | 'alert_filters'
  | 'report_add_info';

export type HomeSubView = 'main' | 'road_advisories';
export type MapSubView = 'main' | 'filters' | 'preview' | 'details' | 'list';
export type ReportSubView = 1 | 2 | 3 | 'offline_queue';
export type ProfileSubView =
  | 'hub'
  | 'edit_profile'
  | 'settings'
  | 'notif_prefs'
  | 'accessibility'
  | 'privacy'
  | 'safety_help'
  | 'track_report';

export interface CitizenNavState {
  stage: 'splash' | 'onboarding' | 'auth' | 'main';
  activeTab: string; // supports standard CitizenNavTab and arbitrary future top-level tabs like 'discover' | 'chats'
  secondary: CitizenSecondaryKind | null;
  secondarySubView: CitizenSecondarySubView | null;
  activeModal: CitizenModalKind | null;
  homeSubView: HomeSubView;
  mapSubView: MapSubView;
  reportSubView: ReportSubView;
  reportOfflineReturnStep: 1 | 3;
  profileSubView: ProfileSubView;
  exitArmedUntilMs: number;
}

export interface CitizenBackResult {
  handled: boolean;
  action:
    | 'close_modal'
    | 'close_secondary_subview'
    | 'close_secondary'
    | 'pop_nested_flow'
    | 'fallback_to_home'
    | 'auth_to_onboarding'
    | 'arm_exit'
    | 'exit_app';
  nextState: CitizenNavState;
}

export function createInitialCitizenNavState(
  overrides: Partial<CitizenNavState> = {},
): CitizenNavState {
  return {
    stage: 'main',
    activeTab: 'home',
    secondary: null,
    secondarySubView: null,
    activeModal: null,
    homeSubView: 'main',
    mapSubView: 'main',
    reportSubView: 1,
    reportOfflineReturnStep: 1,
    profileSubView: 'hub',
    exitArmedUntilMs: 0,
    ...overrides,
  };
}

/**
 * Top-level tab switching treats every bottom tab as an independent destination.
 * No sequential tab history stack is ever pushed.
 */
export function selectTopLevelTab(
  state: CitizenNavState,
  nextTab: string,
): CitizenNavState {
  return {
    ...state,
    secondary: null,
    secondarySubView: null,
    activeModal: null,
    activeTab: nextTab,
  };
}

/**
 * Unified Back policy matching Android LIFO handler precedence:
 * 1. Dismiss any open modal
 * 2. Step back inside nested secondary subviews or close secondary flow -> parent tab
 * 3. Step back inside nested flow of the active tab -> parent screen
 * 4. Any non-Home tab at root -> fallback directly to 'home' (never another tab)
 * 5. Home tab at root -> double-back exit guard
 */
export function resolveCitizenBackAction(
  state: CitizenNavState,
  nowMs = 0,
): CitizenBackResult {
  if (state.stage === 'main') {
    if (state.activeModal) {
      return {
        handled: true,
        action: 'close_modal',
        nextState: { ...state, activeModal: null },
      };
    }

    if (state.secondary) {
      if (state.secondary === 'confirmation') {
        return {
          handled: true,
          action: 'close_secondary',
          nextState: {
            ...state,
            secondary: null,
            secondarySubView: null,
            activeTab: 'home',
          },
        };
      }

      if (state.secondary === 'alerts') {
        if (state.secondarySubView === 'alert_detail' || state.secondarySubView === 'alert_filters') {
          return {
            handled: true,
            action: 'close_secondary_subview',
            nextState: { ...state, secondarySubView: null },
          };
        }
      }

      if (state.secondary === 'report_detail' && state.secondarySubView === 'report_add_info') {
        return {
          handled: true,
          action: 'close_secondary_subview',
          nextState: { ...state, secondarySubView: null },
        };
      }

      return {
        handled: true,
        action: 'close_secondary',
        nextState: {
          ...state,
          secondary: null,
          secondarySubView: null,
        },
      };
    }

    if (state.activeTab === 'home' && state.homeSubView === 'road_advisories') {
      return {
        handled: true,
        action: 'pop_nested_flow',
        nextState: { ...state, homeSubView: 'main' },
      };
    }

    if (state.activeTab === 'map' && state.mapSubView !== 'main') {
      return {
        handled: true,
        action: 'pop_nested_flow',
        nextState: { ...state, mapSubView: 'main' },
      };
    }

    if (state.activeTab === 'report' && state.reportSubView !== 1) {
      let nextStep: ReportSubView = 1;
      if (state.reportSubView === 'offline_queue') {
        nextStep = state.reportOfflineReturnStep;
      } else if (state.reportSubView === 3) {
        nextStep = 2;
      } else if (state.reportSubView === 2) {
        nextStep = 1;
      }
      return {
        handled: true,
        action: 'pop_nested_flow',
        nextState: { ...state, reportSubView: nextStep },
      };
    }

    if (state.activeTab === 'profile' && state.profileSubView !== 'hub') {
      const nextProf: ProfileSubView =
        state.profileSubView === 'notif_prefs' || state.profileSubView === 'accessibility'
          ? 'settings'
          : 'hub';
      return {
        handled: true,
        action: 'pop_nested_flow',
        nextState: { ...state, profileSubView: nextProf },
      };
    }

    if (state.activeTab !== 'home') {
      return {
        handled: true,
        action: 'fallback_to_home',
        nextState: { ...state, activeTab: 'home' },
      };
    }
  }

  if (state.stage === 'auth') {
    return {
      handled: true,
      action: 'auth_to_onboarding',
      nextState: { ...state, stage: 'onboarding' },
    };
  }

  if (nowMs < state.exitArmedUntilMs) {
    return {
      handled: false,
      action: 'exit_app',
      nextState: state,
    };
  }

  return {
    handled: true,
    action: 'arm_exit',
    nextState: {
      ...state,
      exitArmedUntilMs: nowMs + 2200,
    },
  };
}
