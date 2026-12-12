import type { LanguageCode } from '@floodguard/shared';

export interface TranslationBundle {
  appName: string;
  tagline: string;
  greeting: string;
  reportFlooding: string;
  reportSubtext: string;
  forecastsTitle: string;
  confirmedTitle: string;
  underReviewTitle: string;
  recentUpdatesTitle: string;
  navHome: string;
  navMap: string;
  navReport: string;
  navMyReports: string;
  navProfile: string;
  demoBanner: string;
  alertsTitle: string;
  openFloodMap: string;
  unreadAlertsLabel: string;
  reportFormTitle: string;
  myReportsBanner: string;
  profileBanner: string;
  syncErrorTitle: string;
  retrySync: string;
  helplineBanner: string;
  photoSafetyNote: string;
  mapViewLabel: string;
  listViewLabel: string;
  freshSyncedLabel: string;
  allSeveritiesLabel: string;
  clearFiltersLabel: string;
  reportNearbyLabel: string;
  noMapIncidentsLabel: string;
}

export const TRANSLATIONS: Record<LanguageCode, TranslationBundle> = {
  en: {
    appName: 'FLOODGUARD',
    tagline: 'Predict. Understand. Prioritize. Respond. Prevent.',
    greeting: 'Stay safe in Bengaluru',
    reportFlooding: 'Report Flooding',
    reportSubtext: 'Share photo, GPS pin & details to alert city responders',
    forecastsTitle: 'Weather Advisories (Forecasts — Not Ground Reports)',
    confirmedTitle: 'Verified & Active Flood Incidents',
    underReviewTitle: 'Under Operator Verification (Not Yet Confirmed)',
    recentUpdatesTitle: 'Recent Updates on Your Reports',
    navHome: 'Home',
    navMap: 'Map',
    navReport: 'Report',
    navMyReports: 'My Reports',
    navProfile: 'Profile',
    demoBanner: 'DEMO MODE • Synthetic Bengaluru Scenario Data',
    alertsTitle: 'Alerts & Advisories',
    openFloodMap: 'Open Flood Map',
    unreadAlertsLabel: 'Unread Alert(s)',
    reportFormTitle: 'Report Urban Flooding',
    myReportsBanner: 'MY REPORTS • Synced with Authority Operations',
    profileBanner: 'PROFILE & SETTINGS • Bengaluru Citizen Safety Preferences',
    syncErrorTitle: 'Backend connection issue — showing last cached data.',
    retrySync: 'Retry',
    helplineBanner: 'Immediate danger? Call Official Emergency 112 or BBMP Control Room 1533',
    photoSafetyNote: 'Photo optional — never enter deep water or traffic to take pictures.',
    mapViewLabel: 'Map View',
    listViewLabel: 'Accessible List',
    freshSyncedLabel: 'Last Synced',
    allSeveritiesLabel: 'All Severities',
    clearFiltersLabel: 'Clear Filters',
    reportNearbyLabel: 'Report Nearby',
    noMapIncidentsLabel: 'No incidents match your current map filters.',
  },
  kn: {
    appName: 'FLOODGUARD',
    tagline: 'ಮುನ್ಸೂಚನೆ • ಅರಿವು • ಆದ್ಯತೆ • ಸ್ಪಂದನೆ • ತಡೆಗಟ್ಟುವಿಕೆ',
    greeting: 'ಬೆಂಗಳೂರಿನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿರಿ',
    reportFlooding: 'ಪ್ರವಾಹ ವರದಿ ಮಾಡಿ',
    reportSubtext: 'ಫೋಟೋ ಮತ್ತು ಸ್ಥಳದ ಮಾಹಿತಿಯನ್ನು ನಗರ ತಂಡಗಳಿಗೆ ಕಳುಹಿಸಿ',
    forecastsTitle: 'ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ (ಅಣಕು ಎಚ್ಚರಿಕೆ — ನೇರ ದೃಢೀಕರಣವಲ್ಲ)',
    confirmedTitle: 'ದೃಢೀಕೃತ ಮತ್ತು ಸಕ್ರಿಯ ಪ್ರವಾಹ ಘಟನೆಗಳು',
    underReviewTitle: 'ಪರಿಶೀಲನೆಯಲ್ಲಿರುವ ವರದಿಗಳು',
    recentUpdatesTitle: 'ನಿಮ್ಮ ವರದಿಗಳ ಇತ್ತೀಚಿನ ಮಾಹಿತಿ',
    navHome: 'ಮುಖಪುಟ',
    navMap: 'ನಕ್ಷೆ',
    navReport: 'ವರದಿ',
    navMyReports: 'ನನ್ನ ವರದಿಗಳು',
    navProfile: 'ಪ್ರೊಫೈಲ್',
    demoBanner: 'ಡೆಮೊ ಮೋಡ್ • ಬೆಂಗಳೂರು ಪ್ರಾಯೋಗಿಕ ದತ್ತಾಂಶ',
    alertsTitle: 'ಎಚ್ಚರಿಕೆಗಳು ಮತ್ತು ಸೂಚನೆಗಳು',
    openFloodMap: 'ನಕ್ಷೆ ತೆರೆಯಿರಿ',
    unreadAlertsLabel: 'ಓದದ ಎಚ್ಚರಿಕೆ(ಗಳು)',
    reportFormTitle: 'ನಗರ ಪ್ರವಾಹ ವರದಿ ಮಾಡಿ',
    myReportsBanner: 'ನನ್ನ ವರದಿಗಳು • ಅಧಿಕಾರಿಗಳ ಸ್ಥಿತಿಯೊಂದಿಗೆ ಸಿಂಕ್ ಆಗಿದೆ',
    profileBanner: 'ಪ್ರೊಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    syncErrorTitle: 'ಸರ್ವರ್ ಸಂಪರ್ಕದಲ್ಲಿ ತೊಂದರೆ — ಹಳೆಯ ಮಾಹಿತಿ ತೋರಿಸಲಾಗುತ್ತಿದೆ.',
    retrySync: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    helplineBanner: 'ತುರ್ತು ಅಪಾಯವಿದ್ದರೆ ಅಧಿಕೃತ ಸಹಾಯವಾಣಿ 112 ಅಥವಾ ಬಿಬಿಎಂಪಿ 1533 ಕರೆ ಮಾಡಿ',
    photoSafetyNote: 'ಫೋಟೋ ಐಚ್ಛಿಕ — ಫೋಟೋ ತೆಗೆಯಲು ನೀರಿನಲ್ಲಿ ಅಥವಾ ಸಂಚಾರದಲ್ಲಿ ಇಳಿಯಬೇಡಿ.',
    mapViewLabel: 'ನಕ್ಷೆ ನೋಟ',
    listViewLabel: 'ಸುಲಭ ಪಟ್ಟಿ',
    freshSyncedLabel: 'ಕೊನೆಯ ನವೀಕರಣ',
    allSeveritiesLabel: 'ಎಲ್ಲಾ ತೀವ್ರತೆ',
    clearFiltersLabel: 'ಫಿಲ್ಟರ್ ತೆರವುಗೊಳಿಸಿ',
    reportNearbyLabel: 'ಹತ್ತಿರದಲ್ಲಿ ವರದಿ ಮಾಡಿ',
    noMapIncidentsLabel: 'ಪ್ರಸ್ತುತ ಫಿಲ್ಟರ್‌ಗಳಿಗೆ ಯಾವುದೇ ಘಟನೆಗಳಿಲ್ಲ.',
  },
  hi: {
    appName: 'FLOODGUARD',
    tagline: 'पूर्वानुमान • समझ • प्राथमिकता • प्रतिक्रिया • रोकथाम',
    greeting: 'बेंगलुरु में सुरक्षित रहें',
    reportFlooding: 'जलभराव की रिपोर्ट करें',
    reportSubtext: 'तत्काल सहायता के लिए फोटो और स्थान साझा करें',
    forecastsTitle: 'मौसम पूर्वानुमान चेतावनी (सिम्युलेटेड — पुष्टि नहीं)',
    confirmedTitle: 'सत्यापित एवं सक्रिय जलभराव घटनाएं',
    underReviewTitle: 'समीक्षाधीन रिपोर्ट (पुष्टि शेष)',
    recentUpdatesTitle: 'आपकी रिपोर्ट के ताज़ा अपडेट',
    navHome: 'होम',
    navMap: 'मैप',
    navReport: 'रिपोर्ट',
    navMyReports: 'मेरी रिपोर्ट',
    navProfile: 'प्रोफ़ाइल',
    demoBanner: 'डेमो मोड • बेंगलुरु सिंथेटिक डेटा',
    alertsTitle: 'अलर्ट और सूचनाएं',
    openFloodMap: 'बाढ़ मानचित्र खोलें',
    unreadAlertsLabel: 'अपठित अलर्ट',
    reportFormTitle: 'शहरी जलभराव की रिपोर्ट करें',
    myReportsBanner: 'मेरी रिपोर्ट • नियंत्रण कक्ष से सिंक',
    profileBanner: 'प्रोफ़ाइल और सुरक्षा प्राथमिकताएं',
    syncErrorTitle: 'बैकएंड कनेक्शन त्रुटि — पिछला कैश डेटा दिख रहा है।',
    retrySync: 'पुनः प्रयास करें',
    helplineBanner: 'आपात स्थिति में तुरंत 112 या BBMP नियंत्रण कक्ष 1533 पर कॉल करें',
    photoSafetyNote: 'फोटो वैकल्पिक है — फोटो लेने के लिए कभी बाढ़ के पानी में न उतरें।',
    mapViewLabel: 'मैप दृश्य',
    listViewLabel: 'सुलभ सूची',
    freshSyncedLabel: 'अंतिम सिंक',
    allSeveritiesLabel: 'सभी गंभीरता',
    clearFiltersLabel: 'फ़िल्टर साफ़ करें',
    reportNearbyLabel: 'पास में रिपोर्ट करें',
    noMapIncidentsLabel: 'वर्तमान फ़िल्टर से कोई घटना मेल नहीं खाती।',
  },
  te: {
    appName: 'FLOODGUARD',
    tagline: 'ముందస్తు అంచనా • అవగాహన • ప్రాధాన్యత • స్పందన • నివారణ',
    greeting: 'బెంగళూరులో సురక్షితంగా ఉండండి',
    reportFlooding: 'వరద నివేదిక పంపండి',
    reportSubtext: 'ఫోటో మరియు లొకేషన్ వివరాలు నగర బృందాలకు పంపండి',
    forecastsTitle: 'వాతావరణ ముందస్తు సూచనలు (అంచనా మాత్రమే — ప్రత్యక్ష నివేదిక కాదు)',
    confirmedTitle: 'ధృవీకరించబడిన క్రియాశీల వరద ఘటనలు',
    underReviewTitle: 'సమీక్షలో ఉన్న నివేదికలు (ధృవీకరణ పెండింగ్)',
    recentUpdatesTitle: 'మీ నివేదికల తాజా వివరాలు',
    navHome: 'హోమ్',
    navMap: 'మ్యాప్',
    navReport: 'నివేదించండి',
    navMyReports: 'నా నివేదికలు',
    navProfile: 'ప్రొఫైల్',
    demoBanner: 'డెమో మోడ్ • బెంగళూరు ప్రయోగాత్మక డేటా',
    alertsTitle: 'హెచ్చరికలు మరియు సూచనలు',
    openFloodMap: 'వరద మ్యాప్ తెరవండి',
    unreadAlertsLabel: 'చదవని హెచ్చరిక(లు)',
    reportFormTitle: 'నగర వరద నీటి నిల్వ నివేదించండి',
    myReportsBanner: 'నా నివేదికలు • అథారిటీ స్థితితో సింక్ చేయబడింది',
    profileBanner: 'ప్రొఫైల్ మరియు భద్రతా సెట్టింగ్‌లు',
    syncErrorTitle: 'సర్వర్ కనెక్షన్ లోపం — చివరి క్యాష్ డేటా చూపబడుతోంది.',
    retrySync: 'మళ్ళీ ప్రయత్నించండి',
    helplineBanner: 'తక్షణ ప్రమాదంలో ఉన్నారా? 112 లేదా BBMP కంట్రోల్ రూమ్ 1533కు కాల్ చేయండి',
    photoSafetyNote: 'ఫోటో ఐచ్ఛికం — ఫోటో కోసం లోతైన నీటిలోకి లేదా ట్రాఫిక్‌లోకి వెళ్లవద్దు.',
    mapViewLabel: 'మ్యాప్ వీక్షణ',
    listViewLabel: 'సులభ జాబితా',
    freshSyncedLabel: 'చివరి అప్‌డేట్',
    allSeveritiesLabel: 'అన్ని తీవ్రతలు',
    clearFiltersLabel: 'ఫిల్టర్లు క్లియర్ చేయండి',
    reportNearbyLabel: 'సమీపంలో నివేదించండి',
    noMapIncidentsLabel: 'ప్రస్తుత ఫిల్టర్‌లకు సరిపోయే ఘటనలు లేవు.',
  },
};
