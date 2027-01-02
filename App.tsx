
import React, { useState, useRef, useEffect, lazy, Suspense, useCallback } from 'react';
import { NativeBridge } from './services/nativeBridge';
import { canUseRizzSharing } from './services/rizzSharing';
import { isWebPremiumDue, readWebGenerationCount, recordWebGeneration } from './services/webPremiumPrompt';
import { NotificationService } from './services/notificationService';
import { ToastProvider, useToast } from './context/ToastContext';
import { InputMode, RizzResponse, BioResponse, SavedItem, UserProfile, RizzOrBioResponse, ResponseLength, CustomPersona } from './types';
import { supabase } from './services/supabaseClient';
import RizzCard from './components/RizzCard';
import Footer from './components/Footer';
import WebHomeGuide from './components/WebHomeGuide';
import { createDodoPortalSession } from './services/dodoBillingService';
import { AuthService } from './services/authService';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { AdMobService, type RewardVideoSsv } from './services/admobService';
import { startGuestRewardPreload } from './services/guestRewardPreload';
import { startRewardOfferPreload } from './services/rewardOfferPreload';
import { startAdRecovery } from './services/adRecovery';
import { SimpleAds, usesSimpleAds, rewardFailureMessage } from './services/simpleAds';
import { readEarnedClaims, saveEarnedClaim, submitEarnedClaim, recoverEarnedClaims } from './services/rewardClaims';
import { ForegroundSessionClock } from './services/foregroundSessionClock';
import NativeBanner from './components/NativeBanner';
import { OneSignalService } from './services/oneSignalService';
import IAPService from './services/iapService';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { observeNativeNetwork } from './services/networkLifecycle';
import { getApiUrl, runtimeConfig } from './services/runtimeConfig';
import { startAndroidInterstitial } from './services/androidInterstitial';
import { recordAdEvent } from './services/adDiagnostics';
import { readAndroidInterstitialState, recordAndroidInterstitialShown, recordAndroidSuccessfulGeneration, shouldPreloadAndroidInterstitial, type AndroidInterstitialState } from './services/androidInterstitialSchedule';
import {
  canUseNativeAdMob,
  canUseNativeAppEvents,
  canUseNativeCamera,
  canUseNativeGoogleAuth,
  canUseNativeIap,
  canUseNativeNetwork,
  canUseNativeOneSignal,
  canUseNativeStatusBar,
  getNativeAdMobDiagnostics,
} from './services/nativeCapabilities';
import ForceUpdateGate from './components/ForceUpdateGate';
import { loadUpdateGateConfig, type UpdateGateConfig } from './services/updateGateService';
import { createRewardedAdAttempt, getRewardedAdStatus, type RewardedAdStatus } from './services/rewardedAdService';

// Lazy Load Heavy Components / Modals
const PremiumModal = lazy(() => import('./components/PremiumModal'));
const SavedModal = lazy(() => import('./components/SavedModal'));
const InfoPages = lazy(() => import('./components/InfoPages'));
const RizzCoach = lazy(() => import('./components/RizzCoach'));
const LoginPage = lazy(() => import('./components/LoginPage'));
const OnboardingFlow = lazy(() => import('./components/OnboardingFlow'));
const WebPremiumModal = lazy(() => import('./components/WebPremiumModal'));
const WebAppMenu = lazy(() => import('./components/WebAppMenu'));
import ErrorBoundary from './components/ErrorBoundary';
import NoInternetOverlay from './components/NoInternetOverlay';

const IS_WEB_PLATFORM = !Capacitor.isNativePlatform();
const DAILY_CREDITS = IS_WEB_PLATFORM ? 3 : 5;
const IS_ANDROID_PLATFORM = Capacitor.getPlatform() === 'android';
const RIZZ_SHARING_ENABLED = canUseRizzSharing();
const STARTUP_ANIMATION_MS = IS_WEB_PLATFORM ? 2200 : 3000;
const KOFI_SUPPORT_URL = 'https://ko-fi.com/vantalumstudio';
const RIZZLINE_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.rizzline.app';
const GUMROAD_GUIDE_URL = 'https://ameliasmithreal.gumroad.com/l/yzcpp';
const WEB_PROMOTION_ROTATION_MS = 10_000;
const WEB_PROMOTIONS = [
  {
    kind: 'support',
    href: KOFI_SUPPORT_URL,
    icon: '☕',
    logo: '',
    eyebrow: 'Did Rizz Master help today?',
    title: 'Buy the creator a coffee',
    ariaLabel: 'Buy Rizz Master a coffee on Ko-fi',
  },
  {
    kind: 'rizzline',
    href: RIZZLINE_PLAY_STORE_URL,
    icon: '',
    logo: '/rizzline-banner-logo.webp',
    eyebrow: 'Need a pickup line that works?',
    title: 'Install Rizzline',
    ariaLabel: 'Get Rizzline pickup lines on Google Play',
  },
  {
    kind: 'guide',
    href: GUMROAD_GUIDE_URL,
    icon: '',
    logo: '/promotions/make-her-think-about-you-lip-icon.webp',
    eyebrow: 'Make her think about you every night',
    title: 'Get the PDF',
    ariaLabel: 'Get the Make Her Think About You PDF guide on Gumroad',
  },
] as const;
const SILENT_PREMIUM_RESTORE_WAIT_MS = 45000;
const SILENT_PREMIUM_RESTORE_RETRY_MS = 60000;
const SILENT_PREMIUM_RESTORE_MAX_ATTEMPTS = 2;
const REWARDED_STATUS_POLL_ATTEMPTS = 20;
const REWARDED_STATUS_POLL_WINDOW_MS = 30_000;

type RewardedAdPreparationContext = {
  key: string;
  attemptId: string | null;
  ssv?: RewardVideoSsv;
  expiresAt: number | null;
};

// --- PRODUCTION AD CONFIGURATION ---
// Android is the only platform with configured production ad units. Unsupported
// platforms stay empty instead of falling back to Google's test IDs.
const AD_IDS = {
  BANNER: {
    ANDROID: 'ca-app-pub-7381421031784616/7234804095',
    IOS: '',
  },
  REWARD: {
    ANDROID: 'ca-app-pub-7381421031784616/6580197977',
    IOS: '',
  },
  INTERSTITIAL: {
    ANDROID: 'ca-app-pub-7381421031784616/5183026259',
    IOS: '',
  },
};

const getAdId = (type: keyof typeof AD_IDS): string => {
  const platform = Capacitor.getPlatform() as 'ios' | 'android';
  return platform === 'android' ? AD_IDS[type].ANDROID : AD_IDS[type].IOS;
};

const hasProductionAdUnit = (type: keyof typeof AD_IDS) => Boolean(getAdId(type));

const runAdTask = (label: string, task: Promise<boolean>) => {
  void task.then((success) => {
    if (!success) {
      console.warn(`[AdMob] ${label} did not complete successfully.`);
    }
  }).catch((error) => {
    console.warn(`[AdMob] ${label} crashed unexpectedly:`, error);
  });
};

const runStartupTask = (label: string, task: Promise<unknown>) => {
  void task.catch((error) => {
    console.warn(`[Startup] ${label} failed:`, error);
  });
};

type ViewState = 'HOME' | 'PRIVACY' | 'TERMS' | 'SUPPORT' | 'COACH';

const PUBLIC_VIEW_PATHS: Record<Exclude<ViewState, 'HOME' | 'COACH'>, string> = {
  PRIVACY: '/privacy',
  TERMS: '/terms',
  SUPPORT: '/support',
};

const normalizePathname = (pathname: string) => {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
};

const getViewFromLocation = (): ViewState => {
  if (typeof window === 'undefined') {
    return 'HOME';
  }

  const path = normalizePathname(window.location.pathname).toLowerCase();

  switch (path) {
    case '/privacy':
    case '/privacy-policy':
      return 'PRIVACY';
    case '/terms':
    case '/terms-of-service':
      return 'TERMS';
    case '/support':
      return 'SUPPORT';
    case '/coach':
      return 'COACH';
    default:
      return 'HOME';
  }
};

const getPathForView = (view: ViewState) => {
  if (view in PUBLIC_VIEW_PATHS) {
    return PUBLIC_VIEW_PATHS[view as Exclude<ViewState, 'HOME' | 'COACH'>];
  }

  return view === 'COACH' ? '/coach' : '/';
};

const LOADING_MESSAGES = [
  "Analyzing context...",
  "Reading between the lines...",
  "Scanning for red flags...",
  "Consulting the Rizz God...",
  "Drafting fire replies...",
  "Polishing the charm...",
  "Cooking..."
];

// Keep rotating status text isolated so generation progress does not re-render
// the entire app shell every 1.5 seconds.
const LoadingMessage: React.FC = React.memo(() => {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((current) => (current + 1) % LOADING_MESSAGES.length);
    }, 1500);

    return () => clearInterval(timer);
  }, []);

  return <>{LOADING_MESSAGES[index]}</>;
});

// --- VIBE CONFIGURATION ---
// Define which vibes are PRO only
const VIBES_CHAT = [
  { label: "Flirty", isPro: false },
  { label: "Funny", isPro: false },
  { label: "Savage", isPro: true },      // PRO
  { label: "Wholesome", isPro: false },
  { label: "Nonchalant", isPro: false },
  { label: "Intellectual", isPro: true },// PRO
  { label: "Romantic", isPro: true }     // PRO
];

const VIBES_BIO = [
  { label: "Confident", isPro: false },
  { label: "Chill", isPro: false },
  { label: "Funny", isPro: false },
  { label: "Mysterious", isPro: true },  // PRO
  { label: "Adventurous", isPro: false },
  { label: "Direct", isPro: true },      // PRO
  { label: "Witty", isPro: true }        // PRO
];

// Helper for UUID generation with fallback
const generateUUID = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).substring(2);
};

const getTodayDateString = () => new Date().toISOString().split('T')[0];

const clearSignedInCreditShadow = (userId?: string | null) => {
  if (!userId || typeof localStorage === 'undefined' || userId === 'guest_user') {
    return;
  }

  localStorage.removeItem(`rizzmaster_user_credits_${userId}`);
  localStorage.removeItem(`rizzmaster_user_last_reset_${userId}`);
};

const normalizeDailyCreditProfile = (profile: UserProfile): UserProfile => {
  if (profile.id !== 'guest_user') {
    clearSignedInCreditShadow(profile.id);
  }

  return {
    ...profile,
    credits: Math.max(0, profile.credits || 0),
    last_daily_reset: profile.last_daily_reset || getTodayDateString(),
  };
};

const createDefaultProfile = (userId: string, email?: string | null) => {
  const today = getTodayDateString();
  return {
    id: userId,
    email: email || null,
    credits: DAILY_CREDITS,
    is_premium: false,
    last_daily_reset: today,
    shadow_notes: '',
    streak_count: 1,
    last_streak_claim: today,
    total_time_spent_ms: 0,
  };
};

const isMissingRowError = (error: any) => error?.code === 'PGRST116';
const isMissingOptionalSchemaError = (error: any) => (
  error?.code === '42P01' ||
  error?.code === 'PGRST205' ||
  error?.message?.toLowerCase?.().includes('could not find the table')
);

const getErrorMessage = (error: unknown, fallback: string) => (
  error instanceof Error ? error.message : fallback
);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const fetchServerProfile = async (method: 'GET' | 'POST' = 'GET', accessToken?: string | null) => {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  let token = accessToken || null;
  if (!token) {
    const { data: { session } } = await supabase.auth.getSession();
    token = session?.access_token || null;
  }

  if (!token) {
    throw new Error('LOGIN_REQUIRED');
  }

  const maxAttempts = method === 'POST' ? 4 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await fetch(getApiUrl('/api/profile'), {
      method,
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });
    const data = await response.json().catch(() => null);

    if (response.ok) {
      return data as { profile: UserProfile; savedItems?: SavedItem[]; created?: boolean };
    }

    const errorCode = data?.code || data?.error || `Profile API failed with status ${response.status}`;
    const canRetry = (
      method === 'POST' &&
      errorCode === 'PROFILE_BOOTSTRAP_FAILED' &&
      attempt < maxAttempts - 1
    );

    if (canRetry) {
      await wait(500 * (attempt + 1));
      continue;
    }

    throw new Error(errorCode);
  }

  throw new Error('PROFILE_BOOTSTRAP_FAILED');
};

interface SplashScreenProps {
  isAppReady: boolean;
  onComplete: () => void;
}

const SplashScreen: React.FC<SplashScreenProps> = React.memo(({ isAppReady, onComplete }) => {
  const [progress, setProgress] = useState(0);
  const [isExiting, setIsExiting] = useState(false);

  useEffect(() => {
    // Keep the native handoff short, then let the bundled loading screen show
    // its progress instead of jumping straight to the ready state.
    const timers = [30, 70, 100].map(value =>
      setTimeout(() => setProgress(value), STARTUP_ANIMATION_MS * value / 100)
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  // Monitor for completion
  useEffect(() => {
    // Both platforms wait for the same deterministic animation. Android used
    // to exit as soon as auth was ready, which made the startup screen appear
    // to be skipped on fast launches.
    if (!isAppReady || progress < 100) return;
    setIsExiting(true);
    const timer = setTimeout(onComplete, IS_WEB_PLATFORM ? 800 : 250);
    return () => clearTimeout(timer);
  }, [progress, isAppReady, onComplete]);

  const startupComplete = isAppReady && progress >= 100;

  return (
    <div className={`fixed inset-0 z-[9999] bg-black flex flex-col items-center justify-center overflow-hidden transition-opacity ${IS_WEB_PLATFORM ? 'duration-[800ms]' : 'duration-150'} ${isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
      <div className="native-splash-orb absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-rose-900/20 rounded-full blur-[100px] animate-pulse-glow" />
      <div className="native-splash-orb absolute top-1/4 left-1/4 w-[300px] h-[300px] bg-amber-900/10 rounded-full blur-[80px] animate-float" />

      <div className="relative z-10 flex flex-col items-center justify-center w-full max-w-4xl px-4">
        <div className="relative mb-12">
          <h1 className="native-startup-title text-6xl md:text-8xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-rose-200 via-amber-100 to-rose-200 animate-text-shimmer drop-shadow-2xl">
            Rizz Master
          </h1>
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent blur-xl opacity-50 animate-text-shimmer" style={{ backgroundSize: '200% 100%' }}></div>
        </div>
        <div className="w-64 md:w-80 h-[2px] bg-white/10 rounded-full overflow-hidden relative">
          <div
            className="absolute inset-0 bg-gradient-to-r from-rose-500 via-amber-400 to-rose-500 origin-left"
            style={{
              animation: `appStartupProgress ${STARTUP_ANIMATION_MS}ms linear forwards`,
              transform: 'scaleX(0.12)',
            }}
          />
        </div>
        <div className="mt-4 h-10 overflow-hidden flex flex-col items-center">
          <p className="text-[10px] md:text-xs font-bold tracking-[0.5em] text-white/40 uppercase animate-fade-in-up">
            {!IS_WEB_PLATFORM
              ? (startupComplete ? 'READY.' : 'AUTHENTICATING...')
              : progress < 30 ? 'ANALYZING...' : progress < 70 ? 'COOKING...' : (startupComplete ? 'READY.' : 'AUTHENTICATING...')}
          </p>
          {progress >= 100 && !isAppReady && (
            <p className="text-[9px] text-white/20 mt-2 animate-pulse">
              JUST A MOMENT...
            </p>
          )}
        </div>
      </div>
    </div>
  );
});

interface AppProps {
  onNavigateToPath?: (path: string) => void;
}

const AppContent: React.FC<AppProps> = React.memo(({ onNavigateToPath }) => {
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-black z-50" />}>
      <AppContentInner onNavigateToPath={onNavigateToPath} />
    </Suspense>
  );
});

const AppContentInner: React.FC<AppProps> = ({ onNavigateToPath }) => {
  const { showToast } = useToast();

  // Auth State
  const [session, setSession] = useState<any>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [webQuota, setWebQuota] = useState<{ id: string; remaining: number } | null>(null);
  const quotaProfileId = profile?.id;
  const quotaPremium = profile?.is_premium;
  const usableCredits = IS_WEB_PLATFORM
    ? (webQuota && webQuota.id === quotaProfileId ? webQuota.remaining : Math.min(DAILY_CREDITS, profile?.credits ?? 0))
    : profile?.credits ?? 0;
  useEffect(() => {
    setWebQuota(null);
    if (!IS_WEB_PLATFORM || !quotaProfileId || quotaPremium) return;
    let active = true;
    let latest = 0;
    const refresh = async () => {
      const request = ++latest;
      try {
        const { getWebCreditsRemaining } = await import('./services/rizzService');
        const remaining = await getWebCreditsRemaining();
        if (active && request === latest && typeof remaining === 'number') {
          setWebQuota({ id: quotaProfileId, remaining });
        }
      } catch {
        // Generation still checks the server balance.
      }
    };
    void refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('rizz-web-credits-changed', refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('rizz-web-credits-changed', refresh);
    };
  }, [quotaProfileId, quotaPremium]);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [updateGateConfig, setUpdateGateConfig] = useState<UpdateGateConfig | null>(null);

  // Refs
  const profileRef = useRef<UserProfile | null>(null);
  const isGuestRef = useRef(false);
  const authUserIdRef = useRef<string | null>(null);
  const profileLoadTaskRef = useRef<{ userId: string; promise: Promise<void> } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const sessionChannelRef = useRef<BroadcastChannel | null>(null);
  const rewardedAdAttemptRef = useRef<string | null>(null);
  const rewardedAdPreparationContextRef = useRef<RewardedAdPreparationContext | null>(null);
  const rewardedAdPreparationPromiseRef = useRef<{
    key: string;
    promise: Promise<RewardedAdPreparationContext>;
  } | null>(null);
  const rewardedAdInProgressRef = useRef(false);
  const rewardedAdIdentityVersionRef = useRef(0);
  const generationSessionVersionRef = useRef(0);
  const loadingRef = useRef(false);
  const savedItemsRef = useRef<SavedItem[]>([]);
  const interstitialRef = useRef<ReturnType<typeof startAndroidInterstitial> | null>(null);
  const interstitialPreloadIdentity = useRef<string | null>(null);
  const interstitialActivityAt = useRef<number | null>(null);

  // Splash State
  const [showSplash, setShowSplash] = useState(true);

  // Onboarding State
  const [showOnboarding, setShowOnboarding] = useState(false);

  // App State
  const [currentView, setCurrentView] = useState<ViewState>(() => getViewFromLocation());
  const [mode, setMode] = useState<InputMode>(InputMode.CHAT);
  const [image, setImage] = useState<string | null>(null);
  const [selectedVibe, setSelectedVibe] = useState<string | null>(null);
  const [responseLength, setResponseLength] = useState<ResponseLength>('medium');

  // Loading State
  const [loading, setLoading] = useState(false);

  const [result, setResult] = useState<RizzOrBioResponse | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);

  // Modals & Flags
  const [showPremiumModal, setShowPremiumModal] = useState(false);
  const [interstitialPresenting, setInterstitialPresenting] = useState(false);
  const [completedAndroidGeneration, setCompletedAndroidGeneration] = useState<{
    identity: string;
    view: 'HOME' | 'COACH';
    opportunity: AndroidInterstitialState;
    hostReady?: boolean;
  } | null>(null);
  const deferredInterstitial = useRef<{ opportunity: AndroidInterstitialState; expiresAt: number } | null>(null);
  const [showCreditsExhaustedModal, setShowCreditsExhaustedModal] = useState(false);
  const [privacyOptionsRequired, setPrivacyOptionsRequired] = useState(false);
  const [isPrivacyFormOpen, setIsPrivacyFormOpen] = useState(false);
  const [rewardedAdStatus, setRewardedAdStatus] = useState<'idle' | 'loading' | 'checking' | 'pending' | 'success' | 'error'>('idle');
  const [isRewardedAdLoading, setIsRewardedAdLoading] = useState(false);
  const [rewardedAdRequiredCredits, setRewardedAdRequiredCredits] = useState<1 | 2>(1);
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [showRizzShareCard, setShowRizzShareCard] = useState(false);
  const [showWebMenu, setShowWebMenu] = useState(false);
  const [webPromotionIndex, setWebPromotionIndex] = useState(() => IS_WEB_PLATFORM ? Math.floor(Math.random() * WEB_PROMOTIONS.length) : 0);
  const [isWebPromotionPaused, setIsWebPromotionPaused] = useState(false);
  const [showWebPremiumModal, setShowWebPremiumModal] = useState(false);
  const [pendingWebPremium, setPendingWebPremium] = useState<{ identity: string; view: 'HOME' | 'COACH' } | null>(null);
  const [webPremiumReason, setWebPremiumReason] = useState<'credits' | 'premium'>('premium');
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [isSessionBlocked, setIsSessionBlocked] = useState(false);
  const [isProfileLoadingHung, setIsProfileLoadingHung] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const lastOfflineStatusRef = useRef(false);
  const adRecoveryRef = useRef<ReturnType<typeof startAdRecovery> | null>(null);
  const refreshNetworkRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    if (!IS_WEB_PLATFORM || isWebPromotionPaused) return;

    const intervalId = window.setInterval(() => {
      setWebPromotionIndex((current) => (current + 1) % WEB_PROMOTIONS.length);
    }, WEB_PROMOTION_ROTATION_MS);

    return () => window.clearInterval(intervalId);
  }, [isWebPromotionPaused]);

  loadingRef.current = loading;
  savedItemsRef.current = savedItems;

  // Custom Personas State
  const [customPersonas, setCustomPersonas] = useState<CustomPersona[]>([]);
  const [showPersonaModal, setShowPersonaModal] = useState(false);
  const [editingPersona, setEditingPersona] = useState<CustomPersona | null>(null);
  const [personaName, setPersonaName] = useState('');
  const [personaInstruction, setPersonaInstruction] = useState('');

  const beginAndroidGeneration = useCallback(() => {
    interstitialActivityAt.current = Date.now();
    interstitialRef.current?.refresh();
  }, []);

  const recordAndroidGeneration = useCallback((identity: string, view: 'HOME' | 'COACH' = 'HOME') => {
    if (!IS_ANDROID_PLATFORM || stateRef.current.currentView !== view) return;
    const currentProfile = profileRef.current;
    if (!currentProfile || currentProfile.id !== identity || currentProfile.is_premium) return;

    interstitialActivityAt.current = Date.now();
    setCompletedAndroidGeneration({ identity, view, opportunity: recordAndroidSuccessfulGeneration(identity) });
  }, []);

  const recordCoachGeneration = useCallback((identity: string) => {
    if (!IS_WEB_PLATFORM) {
      recordAndroidGeneration(identity, 'COACH');
      return;
    }
    const user = profileRef.current;
    if (user?.id !== identity || user.is_premium || stateRef.current.currentView !== 'COACH') return;
    if (isWebPremiumDue(recordWebGeneration(identity))) setPendingWebPremium({ identity, view: 'COACH' });
  }, [recordAndroidGeneration]);

  // Guest Mode State
  const [isGuest, setIsGuest] = useState(false);
  const [loginReason, setLoginReason] = useState<'premium' | undefined>(undefined);

  const generationInputsRef = useRef({
    mode,
    image,
    selectedVibe,
    responseLength,
    customPersonas,
  });
  generationInputsRef.current = {
    mode,
    image,
    selectedVibe,
    responseLength,
    customPersonas,
  };

  useEffect(() => {
    let cancelled = false;

    loadUpdateGateConfig()
      .then((config) => {
        if (!cancelled) {
          setUpdateGateConfig(config);
        }
      })
      .catch((error) => {
        console.warn('[UpdateGate] Failed to load update gate config:', error);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleGuestEntry = useCallback(() => {
    isGuestRef.current = true;
    setIsGuest(true);
    setIsSessionBlocked(false);
    setIsProfileLoadingHung(false);
    setProfileLoadError(null);
    if (supabase) {
      supabase.auth.signOut().catch(() => {});
    }
    const guestNotes = localStorage.getItem('rizzmaster_guest_shadow_notes') || 'Playing it cool as a guest. 😎';

    // --- GUEST CREDIT EXPLOIT FIX ---
    let guestCredits = DAILY_CREDITS;
    const lastReset = localStorage.getItem('rizzmaster_guest_last_reset');
    const todayStr = new Date().toDateString();

    if (lastReset === todayStr) {
      const savedCredits = localStorage.getItem('rizzmaster_guest_credits');
      const parsedCredits = savedCredits !== null ? parseInt(savedCredits, 10) : NaN;
      guestCredits = Number.isFinite(parsedCredits)
        ? Math.max(IS_WEB_PLATFORM ? Math.min(parsedCredits, DAILY_CREDITS) : parsedCredits, 0)
        : DAILY_CREDITS;
      localStorage.setItem('rizzmaster_guest_credits', guestCredits.toString());
    } else {
      // New day (or first time), reset to DAILY_CREDITS and store new date
      localStorage.setItem('rizzmaster_guest_last_reset', todayStr);
      localStorage.setItem('rizzmaster_guest_credits', DAILY_CREDITS.toString());
    }

    // Provide a mock guest profile
    const guestProfile = {
      id: 'guest_user',
      email: 'guest@rizzmaster.local',
      credits: guestCredits, // Dynamically loaded
      is_premium: false,
      last_daily_reset: new Date().toISOString(),
      shadow_notes: guestNotes
    } as UserProfile;
    profileRef.current = guestProfile;
    setProfile(guestProfile);
    if (IS_WEB_PLATFORM) window.scrollTo(0, 0);
    showToast(`Entered Guest Mode! ⚡ (${guestCredits} Credits)`, "info");
  }, [showToast]);

  const enterAsGuest = () => {
    setLoginReason(undefined);
    handleGuestEntry();
  };

  const handleExitGuestMode = useCallback(() => {
    IAPService.clearUser();
    ++generationSessionVersionRef.current;
    isGuestRef.current = false;
    setIsGuest(false);
    setIsSessionBlocked(false);
    setIsProfileLoadingHung(false);
    setProfileLoadError(null);
    profileRef.current = null;
    authUserIdRef.current = null;
    setProfile(null);
    setSession(null);
    setCurrentView('HOME');
    loadingRef.current = false;
    setLoading(false);
    setSavedItems([]);
    setResult(null);
    setImage(null);
    setInputError(null);
    setSelectedVibe(null);
    setCustomPersonas([]);
    setEditingPersona(null);
    setPersonaName('');
    setPersonaInstruction('');
    setShowPremiumModal(false);
    setCompletedAndroidGeneration(null);
    setShowCreditsExhaustedModal(false);
    setShowSavedModal(false);
    setShowPersonaModal(false);
    setShowWebMenu(false);
    setShowWebPremiumModal(false);
    setPendingWebPremium(null);
    if (textareaRef.current) textareaRef.current.value = '';
    window.history.replaceState({ view: 'HOME' }, '', '/');

    // Privacy: Wipe all session-based Rizz AI data
    localStorage.removeItem('rizz_coach_messages_v2_guest_user');
    localStorage.removeItem('rizzmaster_guest_shadow_notes');
    localStorage.removeItem('rizz_coach_shadow_notes_guest_user');
    localStorage.removeItem('rizz_custom_personas_guest_user');

    // Legacy generic cleanup
    localStorage.removeItem('rizz_coach_messages_v2');
  }, []);

  useEffect(() => {
    isGuestRef.current = isGuest;
  }, [isGuest]);

  useEffect(() => {
    ++rewardedAdIdentityVersionRef.current;
    ++generationSessionVersionRef.current;
    loadingRef.current = false;
    setLoading(false);
    rewardedAdPreparationContextRef.current = null;
    rewardedAdPreparationPromiseRef.current = null;
    rewardedAdAttemptRef.current = null;
    rewardedAdInProgressRef.current = false;
    AdMobService.invalidateRewardVideo();
    setRewardedAdStatus('idle');
    setIsRewardedAdLoading(false);
  }, [profile?.id, isGuest]);

  const interstitialIdentity = IS_ANDROID_PLATFORM && profile && !profile.is_premium &&
    (currentView === 'HOME' || currentView === 'COACH') && !showOnboarding &&
    !isSessionBlocked && !isOffline && !updateGateConfig?.blocked ? profile.id : null;
  const interstitialUiBusy = showSplash || isPrivacyFormOpen || isRewardedAdLoading || showPremiumModal ||
    showCreditsExhaustedModal || showSavedModal || showRizzShareCard || showPersonaModal;

  useEffect(() => {
    if (!IS_ANDROID_PLATFORM || !canUseNativeAdMob()) return;
    const controller = startAndroidInterstitial(getAdId('INTERSTITIAL'), () => {
      const identity = interstitialPreloadIdentity.current;
      const user = profileRef.current;
      if (!identity || user?.id !== identity || user.is_premium) return false;
      const state = readAndroidInterstitialState(identity);
      if (user.credits <= 0 && state.count < state.nextAdAt) return false;
      return shouldPreloadAndroidInterstitial(state, interstitialActivityAt.current);
    }, setInterstitialPresenting);
    interstitialRef.current = controller;
    return () => {
      interstitialRef.current = null;
      controller.stop();
    };
  }, []);

  useEffect(() => {
    if (interstitialPreloadIdentity.current !== interstitialIdentity) interstitialActivityAt.current = null;
    interstitialPreloadIdentity.current = interstitialIdentity;
    interstitialRef.current?.refresh();
  }, [interstitialIdentity, interstitialUiBusy, completedAndroidGeneration]);

  useEffect(() => {
    if (!completedAndroidGeneration) return;
    const { identity, view, opportunity } = completedAndroidGeneration;
    const clear = () => {
      if (deferredInterstitial.current?.opportunity === opportunity) deferredInterstitial.current = null;
      setCompletedAndroidGeneration(previous => previous?.opportunity === opportunity ? null : previous);
    };
    if (view !== currentView || identity !== interstitialIdentity || profileRef.current?.id !== identity ||
        profileRef.current.is_premium) { clear(); return; }
    const current = readAndroidInterstitialState(identity);
    if (current.utcDay !== opportunity.utcDay) { clear(); return; }
    const due = current.count >= current.nextAdAt;
    const editing = document.activeElement?.matches('textarea, input, [contenteditable="true"]');
    const busy = loading || interstitialUiBusy;
    // Share one deadline between UI transitions and a finishing native load.
    // Rendering a long response on a slow device should not consume it.
    const pending = deferredInterstitial.current;
    const expiresAt = pending?.opportunity === opportunity ? pending.expiresAt : Date.now() + 350;
    const remaining = expiresAt - Date.now();
    const blocked = document.hidden || editing || rewardedAdInProgressRef.current || isPrivacyFormOpen;
    // Allow a transient UI transition to finish only inside this response's
    // display window. Never interrupt a new interaction or a resumed session.
    const mayWait = due && !blocked && remaining > 0;
    const stopWaiting = mayWait && !busy && !completedAndroidGeneration.hostReady ? interstitialRef.current?.watchPendingAd(() => {
      if (deferredInterstitial.current?.opportunity !== opportunity) return;
      setCompletedAndroidGeneration(previous => previous === completedAndroidGeneration ? { ...previous, hostReady: true } : previous);
    }) : undefined;
    if (mayWait && (busy || stopWaiting)) {
      deferredInterstitial.current = { opportunity, expiresAt };
      const cancel = () => {
        if (deferredInterstitial.current?.opportunity !== opportunity) return;
        deferredInterstitial.current = null;
        recordAdEvent('interstitial.opportunity');
        recordAdEvent('interstitial.skipped', busy ? 'ui-busy' : 'ad-or-host-pending');
        interstitialRef.current?.onGenerationCompleted();
        clear();
      };
      const timer = setTimeout(cancel, remaining);
      const events = ['pointerdown', 'keydown', 'wheel', 'input', 'focusin', 'visibilitychange'] as const;
      for (const event of events) document.addEventListener(event, cancel, true);
      return () => {
        stopWaiting?.();
        clearTimeout(timer);
        for (const event of events) document.removeEventListener(event, cancel, true);
      };
    }
    deferredInterstitial.current = null;
    clear();
    const canShow = due && !blocked && !busy && remaining > 0;
    if (due) {
      recordAdEvent('interstitial.opportunity');
      if (!canShow) {
        const reason = document.hidden ? 'background' : editing ? 'input-focused' :
          rewardedAdInProgressRef.current ? 'reward-active' : isPrivacyFormOpen ? 'privacy-form' : 'ui-busy';
        recordAdEvent('interstitial.skipped', reason);
      }
    }
    interstitialRef.current?.onGenerationCompleted(canShow ? () => recordAndroidInterstitialShown(identity, current) : undefined);
  }, [completedAndroidGeneration, currentView, interstitialIdentity, interstitialUiBusy, isPrivacyFormOpen, loading]);

  useEffect(() => {
    if (profile?.id) {
      try {
        const stored = localStorage.getItem(`rizz_custom_personas_${profile?.id}`);
        if (stored) setCustomPersonas(JSON.parse(stored));
      } catch (e) {
        console.warn("Failed to load personas:", e);
      }
    } else {
      setCustomPersonas([]);
    }
  }, [profile?.id]);

  const saveCustomPersonas = useCallback((newPersonas: CustomPersona[]) => {
    const profileId = profileRef.current?.id;
    if (!profileId) return;
    setCustomPersonas(newPersonas);
    localStorage.setItem(`rizz_custom_personas_${profileId}`, JSON.stringify(newPersonas));
  }, []);

  // Ref to track state for event listeners without re-binding
  const stateRef = useRef({
    currentView,
    showPremiumModal,
    showCreditsExhaustedModal,
    showSavedModal,
    showOnboarding,
  });

  // Keep stateRef in sync
  useEffect(() => {
    stateRef.current = { currentView, showPremiumModal, showCreditsExhaustedModal, showSavedModal, showOnboarding };
  }, [currentView, showPremiumModal, showCreditsExhaustedModal, showSavedModal, showOnboarding]);

  const isPublicInfoView =
    currentView === 'PRIVACY' ||
    currentView === 'TERMS' ||
    currentView === 'SUPPORT';

  // Handle Status Bar Visibility on Scroll
  useEffect(() => {
    if (!canUseNativeStatusBar()) return;

    let isStatusBarVisible = false; // Track local state to prevent spamming bridge

    // Initial Hide
    StatusBar.hide().catch(() => { }); // Catch potential errors on initial hide

    let ticking = false;

    // Handle Status Bar Visibility on Scroll with Debounce
    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollY = window.scrollY;
          const shouldBeVisible = scrollY > 50;

          if (shouldBeVisible && !isStatusBarVisible) {
            isStatusBarVisible = true;
            StatusBar.show().catch(() => { });
            StatusBar.setStyle({ style: Style.Dark }).catch(() => { });
            StatusBar.setOverlaysWebView({ overlay: true }).catch(() => { });
          } else if (!shouldBeVisible && isStatusBarVisible) {
            isStatusBarVisible = false;
            StatusBar.hide().catch(() => { });
          }
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Network Connectivity Monitoring
  useEffect(() => {
    if (!canUseNativeNetwork()) return;
    let initial = true;
    const observer = observeNativeNetwork(connected => {
      const isNowOffline = !connected;
      const wasOffline = lastOfflineStatusRef.current;

      // Update State
      setIsOffline(isNowOffline);
      lastOfflineStatusRef.current = isNowOffline;
      adRecoveryRef.current?.setOnline(connected);

      // Only show toast if the status actually CHANGED
      if (!initial && isNowOffline !== wasOffline) {
        if (!isNowOffline) {
          showToast("Connection Restored 📡", "success");
        } else {
          showToast("Connection Lost ⚠️", "error");
        }
      }
      initial = false;
    });
    refreshNetworkRef.current = observer.refresh;
    return () => {
      refreshNetworkRef.current = null;
      observer.dispose();
    };
  }, [showToast]);

  // Sync the ref without coupling notification updates to every profile refresh.
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    // Link OneSignal External ID when profile is loaded
    if (canUseNativeOneSignal() && profile?.id) {
      OneSignalService.setExternalId(profile.id);
    }
  }, [profile?.id]);

  // Track foreground session time for analytics without waking the WebView.
  const foregroundSessionClock = useRef(new ForegroundSessionClock());
  const backgroundTimestamp = useRef<number | null>(null);

  // Track Active Time (Foreground)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    // Track the current foreground segment with timestamps instead of a 1-second
    // interval. This avoids waking the WebView continuously while the app is idle.
    foregroundSessionClock.current.start(Date.now());

    // Initial setup listener for App state to handle background/foreground
    let cancelled = false;
    let appStateListener: any;

    // Using a separate listener specifically for the vital time tracking
    // to keep it decoupled from the ad refresh logic below.
    const handleAppStateChange = async ({ isActive }: { isActive: boolean }) => {
      const now = Date.now();

      if (isActive) {
        // App came to FOREGROUND
        if (backgroundTimestamp.current !== null) {
          foregroundSessionClock.current.start(now);
          // We are no longer in the background
          backgroundTimestamp.current = null;

          // Record usage and refresh notification schedule
          if (profileRef.current && !stateRef.current.showOnboarding &&
              localStorage.getItem('rizz_onboarding_completed') === 'true') {
            await NotificationService.recordUsage();
            await NotificationService.schedulePersonalizedNotifications();
          }

          // Do not warm-load full-screen ads on resume. Broad resume preloads create
          // matched requests that often expire unused and hurt AdMob show rate.
        }
      } else {
        // App went to BACKGROUND — flush session time to Supabase
        const sessionTimeMs = foregroundSessionClock.current.pause(now);
        backgroundTimestamp.current = now;
        if (sessionTimeMs > 0) {
          const currentProfile = profileRef.current;
          if (supabase && currentProfile && currentProfile.id !== 'guest_user') {
            supabase.rpc('increment_total_time_spent', { input_ms: sessionTimeMs })
              .then(({ error }) => {
                if (error) console.warn('[Analytics] Time flush failed:', error.message);
                else console.log(`[Analytics] Flushed ${Math.round(sessionTimeMs / 1000)}s of session time.`);
              });
          }
        }
      }
    };
    const handleVisibilityChange = () => {
      void handleAppStateChange({ isActive: document.visibilityState !== 'hidden' });
    };

    if (canUseNativeAppEvents()) {
      CapacitorApp.addListener('appStateChange', handleAppStateChange).then(listener => {
        // Remove a listener that resolved after teardown (including StrictMode).
        if (cancelled) {
          listener.remove();
          return;
        }
        appStateListener = listener;
      }).catch(error => {
        if (cancelled) return;
        console.warn('[AdMob] App-state listener failed; using document visibility:', error);
        document.addEventListener('visibilitychange', handleVisibilityChange);
      });
    } else {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      cancelled = true;
      if (appStateListener) appStateListener.remove();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);
  // --- END ACTIVE TIME TRACKING ---

  // Check for Onboarding on Mount
  useEffect(() => {
    const hasSeenOnboarding = localStorage.getItem('rizz_onboarding_completed');
    if (!hasSeenOnboarding) {
      setShowOnboarding(true);
    }
  }, []);

  // Only ask after onboarding and successful guest/account entry. Neither
  // notification permission nor reminder scheduling participates in app readiness.
  useEffect(() => {
    if (showSplash || showOnboarding || !profile?.id ||
        localStorage.getItem('rizz_onboarding_completed') !== 'true') return;
    let active = true;
    runStartupTask('OneSignal initialization', OneSignalService.initialize());
    runStartupTask('Local notifications initialization', NotificationService.initialize(() => active));
    return () => { active = false; };
  }, [showSplash, showOnboarding, profile?.id]);

  const handleOnboardingComplete = useCallback(() => {
    localStorage.setItem('rizz_onboarding_completed', 'true');
    setShowOnboarding(false);
  }, []);

  const handleUpgrade = useCallback(async (purchaseData?: any): Promise<boolean> => {
    const currentProfile = profileRef.current;
    // If guest taps Upgrade, close the modal and send them to sign-in/sign-up
    if (!currentProfile || currentProfile.id === 'guest_user' || isGuestRef.current) {
      setShowPremiumModal(false);
      setRewardedAdStatus('idle');
      setIsRewardedAdLoading(false);
      rewardedAdAttemptRef.current = null;
      setLoginReason('premium');
      handleExitGuestMode();
      return false;
    }

    let platform = Capacitor.getPlatform();
    let productId = '';
    let transactionId = '';
    let orderId = '';
    let basePlanId = null;
    let purchaseToken = '';
    let rawReceipt = null;
    let plan = null;

    if (purchaseData && typeof purchaseData === 'object') {
      platform = purchaseData.platform || platform;
      productId = purchaseData.productId;
      transactionId = purchaseData.transactionId || purchaseData.orderId;
      orderId = purchaseData.orderId || '';
      basePlanId = purchaseData.basePlanId;
      purchaseToken = purchaseData.purchaseToken;
      rawReceipt = purchaseData.rawReceipt;
      plan = purchaseData.plan || null;
    } else {
      // Fallback to searching products (only if absolutely necessary)
      const products = IAPService.products;
      const mainSub = products.find(p => p.state === 'owned' || p.state === 'approved' || p.state === 'verified');

      if (!mainSub) {
        console.log('handleUpgrade: No owned IAP product found — skipping verification.');
        return false;
      }
      productId = mainSub.id;
      transactionId = mainSub.transactionId || (mainSub as any)?.purchase?.transactionId;
    }

    if (platform === 'android') {
      if (!productId || !purchaseToken) {
        console.warn('handleUpgrade: Missing required Android purchase fields (productId, purchaseToken).');
        showToast("Purchase verification failed: Missing token. Please try again.", "error");
        return false;
      }
      if (!transactionId) {
        transactionId = orderId || purchaseToken;
      }
    } else {
      if (!transactionId) {
        console.warn('handleUpgrade: Owned product found but no transactionId — skipping.');
        return false;
      }
    }

    try {
      if (!supabase) {
        showToast("Login system is not ready. Please restart the app.", "error");
        return false;
      }

      const { data: { session: activeSession } } = await supabase.auth.getSession();

      console.log(`IAP verification auth check ${JSON.stringify({
        hasSupabaseClient: Boolean(supabase),
        profileId: currentProfile?.id,
        profileEmail: currentProfile?.email,
        hasSession: Boolean(activeSession),
        sessionUserId: activeSession?.user?.id || null,
        sessionEmail: activeSession?.user?.email || null,
        hasAccessToken: Boolean(activeSession?.access_token),
        platform,
        productId,
        hasPurchaseToken: Boolean(purchaseToken),
      })}`);

      if (!activeSession?.access_token || !activeSession?.user?.id) {
        console.warn("IAP: No valid Supabase session during purchase verification.");
        showToast("Please sign in again before restoring or buying premium.", "error");
        return false;
      }

      if (currentProfile.id !== activeSession.user.id) {
        console.warn(`IAP: Profile/session mismatch during purchase verification ${JSON.stringify({
          profileId: currentProfile.id,
          sessionUserId: activeSession.user.id,
        })}`);
        showToast("Account mismatch. Please sign out, sign back in, and retry.", "error");
        return false;
      }

      const token = activeSession.access_token;

      const response = await fetch(getApiUrl('/api/verify-purchase'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          platform,
          productId,
          transactionId,
          orderId,
          plan,
          intent: purchaseData?.intent || 'purchase',
          ownerUserId: currentProfile.id,
          basePlanId,
          purchaseToken,
          rawReceipt,
          expiresAt: purchaseData?.expiresAt || purchaseData?.expirationDate || null
        })
      });

      const resData = await response.json().catch(() => null);
      if (!response.ok) {
        if (resData?.code === 'PURCHASE_ACCOUNT_MISMATCH') {
          throw new Error('This purchase was started for a different Rizzmaster account. Please retry while signed into this account.');
        }
        if (resData?.code === 'PURCHASE_ALREADY_LINKED') {
          throw new Error('This Play Store subscription is already linked to another Rizzmaster account. Log in with that account or contact support.');
        }
        const code = resData?.code ? ` (${resData.code})` : '';
        throw new Error(`${resData?.error || `Server returned status ${response.status}`}${code}`);
      }

      if (resData && resData.profile) {
        setProfile(resData.profile);
        profileRef.current = resData.profile;
      } else {
        const synced = await syncProfile();
        if (!synced || !synced.is_premium) {
          throw new Error("Purchase was verified, but premium status did not sync to your profile.");
        }
      }

      if (stateRef.current.showPremiumModal) {
        window.history.back();
      }

      showToast(`Welcome to the Elite Club! 👑`, 'success');
      return true;
    } catch (err) {
      console.error("Failed to verify purchase:", err);
      showToast(getErrorMessage(err, "Purchase verification failed. Please try again or contact support."), "error");
      return false;
    }
  }, [showToast, handleExitGuestMode]);


  // Initialize native services after the first paint so startup work does not
  // compete with the initial WebView render.

  // Initialize Native Services
  useEffect(() => {
    const diagnostics = getNativeAdMobDiagnostics();
    console.log('[AdMob] Native capabilities', diagnostics);
    if (!diagnostics.native) return;
    if (!diagnostics.adMobAvailable) {
      console.error('[AdMob] This native shell has no AdMob plugin; no ad requests can be made.');
      return;
    }
    const timer = setTimeout(() => {
      adRecoveryRef.current = startAdRecovery(!lastOfflineStatusRef.current);
    }, 1000);
    const stopReadiness = AdMobService.subscribeReadiness(() => {
      setPrivacyOptionsRequired(AdMobService.isPrivacyOptionsRequired());
    });
    return () => {
      clearTimeout(timer);
      stopReadiness();
      adRecoveryRef.current?.stop();
      adRecoveryRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!canUseNativeAppEvents()) return;

    const timerIds: ReturnType<typeof setTimeout>[] = [];
    let isMounted = true;

    // Defer heavy native plugin initialization so the initial React render is fully unblocked
    timerIds.push(setTimeout(() => {
      // In-App Purchases
      try {
        IAPService.initialize(
          (purchaseData) => handleUpgrade(purchaseData),
          (errorMessage) => {
            showToast(errorMessage, 'error');
          }
        );
      } catch (error) {
        console.warn('[Startup] IAP initialization failed:', error);
      }
    }, 1000)); // Deferred by 1 second to prioritize frame rendering initial paint

    const silentPremiumRestoreAttemptsRef = { current: 0 };

    // --- SILENT PREMIUM RE-CHECK ---
    // If a premium user is still marked unverified, attempt a background restore
    // without revoking access unless the backend later returns an explicit store failure.
    timerIds.push(setTimeout(async () => {
      // Wait for profile to settle if it hasn't yet (avoid false revocations)
      const checkVerification = async () => {
        const currentProfile = profileRef.current;
        if (!currentProfile) {
          // If profile not loaded yet, retry once after 5s
          if (!isMounted) return;
          timerIds.push(setTimeout(checkVerification, 5000));
          return;
        }

        if (currentProfile.is_premium && currentProfile.premium_source === 'unverified') {
          const attempt = silentPremiumRestoreAttemptsRef.current + 1;
          silentPremiumRestoreAttemptsRef.current = attempt;
          console.log(`IAP: User is premium but 'unverified'. Starting silent restore check (attempt ${attempt}/${SILENT_PREMIUM_RESTORE_MAX_ATTEMPTS})...`);
          try {
            await IAPService.restore(currentProfile.id);

            // Give store verification more time to settle before deciding it was inconclusive.
            timerIds.push(setTimeout(async () => {
              if (!isMounted) return;
              const refreshedProfile = profileRef.current;
              if (refreshedProfile?.is_premium && refreshedProfile.premium_source === 'unverified') {
                if (attempt < SILENT_PREMIUM_RESTORE_MAX_ATTEMPTS) {
                  console.warn('IAP: Silent restore was inconclusive. Retrying later without revoking premium.');
                  timerIds.push(setTimeout(checkVerification, SILENT_PREMIUM_RESTORE_RETRY_MS));
                  return;
                }
                console.warn('IAP: Silent restore remained inconclusive after retries. Keeping premium until backend returns an explicit invalid, expired, or revoked store verification.');
              } else if (!refreshedProfile?.is_premium || refreshedProfile.premium_source !== 'unverified') {
                silentPremiumRestoreAttemptsRef.current = 0;
              }
            }, SILENT_PREMIUM_RESTORE_WAIT_MS));
          } catch (e) {
            console.error("IAP: Re-verification process error", e);
            if (attempt < SILENT_PREMIUM_RESTORE_MAX_ATTEMPTS && isMounted) {
              timerIds.push(setTimeout(checkVerification, SILENT_PREMIUM_RESTORE_RETRY_MS));
            }
          }
        } else {
          silentPremiumRestoreAttemptsRef.current = 0;
        }
      };

      checkVerification();
    }, 5000));

    return () => {
      isMounted = false;
      timerIds.forEach(id => clearTimeout(id));
    };
  }, [handleUpgrade, showToast]);

  // Handle History API for Mobile Back Button support
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const state = event.state || {};
      setCurrentView(state.view || getViewFromLocation());
      setShowPremiumModal(!!state.premium);
      setShowSavedModal(!!state.saved);
      if (!state.premium) {
        setRewardedAdStatus('idle');
        setIsRewardedAdLoading(false);
        rewardedAdAttemptRef.current = null;
      }
    };

    if (!window.history.state) {
      const initialView = getViewFromLocation();
      window.history.replaceState({ view: initialView }, '', getPathForView(initialView));
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Native Back Button Handler
  useEffect(() => {
    if (!canUseNativeAppEvents()) return;

    let backButtonListener: any;

    const setupBackListener = async () => {
      // Only remove the back-button listener specifically — removeAllListeners() would
      // also kill the appStateChange listeners registered by other effects on the same mount.
      if (backButtonListener) backButtonListener.remove();

      backButtonListener = await CapacitorApp.addListener('backButton', ({ canGoBack }) => {
        // Ad controls and pod transitions belong to the SDK. A queued app Back
        // event must not close a modal, navigate history, or exit under the ad.
        if (AdMobService.isRewardVideoShowing || interstitialRef.current?.isPresenting()) return;
        if (document.querySelector('.rm-share-dialog[open]')) {
          window.dispatchEvent(new Event('rizzmaster:close-share-card'));
          return;
        }
        const { currentView, showPremiumModal, showCreditsExhaustedModal, showSavedModal } = stateRef.current;

        if (showCreditsExhaustedModal) {
          setShowCreditsExhaustedModal(false);
          return;
        }

        if (showPremiumModal || showSavedModal) {
          window.history.back();
          return;
        }

        if (currentView !== 'HOME') {
          window.history.back();
          return;
        }

        const shouldExit = window.confirm("Do you want to exit Rizz Master?");
        if (shouldExit) {
          CapacitorApp.exitApp();
        }
      });
    };

    setupBackListener();
    return () => { backButtonListener?.remove(); };
  }, []);

  // Navigation Wrappers
  const handleViewNavigation = useCallback(async (view: ViewState) => {
    if (loadingRef.current) return;
    if (view === stateRef.current.currentView) return;

    window.history.pushState({ view }, '', getPathForView(view));
    setCurrentView(view);
  }, []);

  const handleBackNavigation = useCallback(() => {
    if (loadingRef.current) {
      window.history.pushState({ view: stateRef.current.currentView }, '');
      return;
    }
    // Navigate back immediately — don't block on the ad
    const state = window.history.state;
    if (state && (state.view !== 'HOME' || state.saved || state.premium)) {
      window.history.back();
    } else {
      // Fallback: directly set the view in case history is missing
      setCurrentView('HOME');
      setShowPremiumModal(false);
      setCompletedAndroidGeneration(null);
      setShowSavedModal(false);
      setRewardedAdStatus('idle');
      setIsRewardedAdLoading(false);
      rewardedAdAttemptRef.current = null;
      window.history.replaceState({ view: 'HOME' }, '', '/');
    }


  }, []);

  const handleOpenPremium = useCallback(() => {
    if (IS_WEB_PLATFORM) {
      setWebPremiumReason('premium');
      setShowWebPremiumModal(true);
      return;
    }

    // Guests see the premium modal first so they understand what they're getting
    window.history.pushState({ view: stateRef.current.currentView, premium: true }, '');
    setRewardedAdStatus('idle');
    setIsRewardedAdLoading(false);
    rewardedAdAttemptRef.current = null;
    setShowPremiumModal(true);
  }, []);

  const canShowWebPrompt = !loading && !showSplash && !showOnboarding && !isSessionBlocked && !isOffline &&
    !showPremiumModal && !showCreditsExhaustedModal && !showSavedModal && !showRizzShareCard &&
    !showPersonaModal && !showWebMenu;

  useEffect(() => {
    if (!IS_WEB_PLATFORM || !pendingWebPremium) return;
    if (profile?.id !== pendingWebPremium.identity || profile.is_premium || currentView !== pendingWebPremium.view || showWebPremiumModal) {
      setPendingWebPremium(null);
      return;
    }
    if (canShowWebPrompt) {
      setPendingWebPremium(null);
      handleOpenPremium();
    }
  }, [pendingWebPremium, profile?.id, profile?.is_premium, currentView, showWebPremiumModal, canShowWebPrompt, handleOpenPremium]);

  const handleCreditsExhausted = useCallback((requiredCredits: 1 | 2 = 1) => {
    if (IS_WEB_PLATFORM) {
      setWebPremiumReason('credits');
      setShowWebPremiumModal(true);
      return;
    }

    setRewardedAdRequiredCredits(requiredCredits);
    if (rewardedAdStatus === 'error' || rewardedAdStatus === 'success') {
      setRewardedAdStatus('idle');
    }
    setShowCreditsExhaustedModal(true);
  }, [rewardedAdStatus]);

  const getRewardedAdPreparationContext = useCallback((
    profileForReward: UserProfile,
    requiredCredits: 1 | 2,
  ): Promise<RewardedAdPreparationContext> => {
    const isGuestProfile = profileForReward.id === 'guest_user' || isGuestRef.current;
    const key = `${isGuestProfile ? 'guest' : profileForReward.id}:${requiredCredits}`;
    const cachedContext = rewardedAdPreparationContextRef.current;
    if (
      cachedContext?.key === key &&
      (cachedContext.expiresAt === null || cachedContext.expiresAt > Date.now() + 30_000)
    ) {
      return Promise.resolve(cachedContext);
    }

    const inFlight = rewardedAdPreparationPromiseRef.current;
    if (inFlight?.key === key) return inFlight.promise;

    const promise: Promise<RewardedAdPreparationContext> = isGuestProfile
      ? Promise.resolve({ key, attemptId: null, expiresAt: null })
      : createRewardedAdAttempt(requiredCredits).then((attempt) => {
          const parsedExpiry = Date.parse(attempt.expiresAt);
          return {
            key,
            attemptId: attempt.attemptId,
            ssv: {
              userId: profileForReward.id,
              customData: attempt.customData || attempt.attemptId,
            },
            expiresAt: Number.isFinite(parsedExpiry) ? parsedExpiry : 0,
          };
        });

    rewardedAdPreparationPromiseRef.current = { key, promise };
    void promise
      .then((context) => {
        const activeProfile = profileRef.current;
        const stillSameIdentity = activeProfile?.id === profileForReward.id &&
          (isGuestProfile ? (activeProfile.id === 'guest_user' || isGuestRef.current) : !isGuestRef.current);
        if (rewardedAdPreparationPromiseRef.current?.promise === promise && stillSameIdentity) {
          rewardedAdPreparationContextRef.current = context;
          rewardedAdAttemptRef.current = context.attemptId;
        }
      })
      .catch(() => {})
      .finally(() => {
        if (rewardedAdPreparationPromiseRef.current?.promise === promise) {
          rewardedAdPreparationPromiseRef.current = null;
        }
      });

    return promise;
  }, []);

  const guestRewardPreloadEligible = Boolean(
    !usesSimpleAds() && !IS_WEB_PLATFORM && !showSplash && !showOnboarding && !isOffline && profile &&
    (isGuest || profile.id === 'guest_user') && !profile.is_premium &&
    (profile.credits || 0) <= 2 && canUseNativeAdMob() && hasProductionAdUnit('REWARD')
  );
  useEffect(() => {
    if (!guestRewardPreloadEligible) return;
    const identityVersion = rewardedAdIdentityVersionRef.current;
    const isCurrentGuest = () =>
      identityVersion === rewardedAdIdentityVersionRef.current &&
      profileRef.current?.id === 'guest_user' &&
      !profileRef.current.is_premium && (profileRef.current.credits || 0) <= 2;
    // Stable eligibility avoids cancelling the same preload as credits go 2 -> 1 -> 0.
    return startGuestRewardPreload(getAdId('REWARD'), isCurrentGuest);
  }, [guestRewardPreloadEligible, profile?.id]);

  useEffect(() => {
    if (
      usesSimpleAds() ||
      !showCreditsExhaustedModal ||
      IS_WEB_PLATFORM ||
      !profile ||
      profile.is_premium ||
      (profile.credits || 0) >= rewardedAdRequiredCredits ||
      !canUseNativeAdMob() ||
      !hasProductionAdUnit('REWARD')
    ) {
      return;
    }

    const identity = rewardedAdIdentityVersionRef.current;
    const currentProfile = profile;
    return startRewardOfferPreload(async canPrepare => {
      if (!canPrepare()) return false;
      const context = await getRewardedAdPreparationContext(currentProfile, rewardedAdRequiredCredits);
      if (!canPrepare()) return false;
      return AdMobService.prepareRewardVideo(getAdId('REWARD'), context.ssv, canPrepare);
    }, () => identity === rewardedAdIdentityVersionRef.current &&
      profileRef.current?.id === currentProfile.id && !profileRef.current.is_premium &&
      (profileRef.current.credits || 0) < rewardedAdRequiredCredits && !lastOfflineStatusRef.current);
  }, [getRewardedAdPreparationContext, profile?.id, profile?.is_premium, profile?.credits, rewardedAdRequiredCredits, showCreditsExhaustedModal]);

  useEffect(() => {
    if (!IS_WEB_PLATFORM || loginReason !== 'premium' || !session || !profile || isGuest) return;
    setWebPremiumReason('premium');
    setShowWebPremiumModal(true);
    setLoginReason(undefined);
  }, [isGuest, loginReason, profile, session]);

  const handleOpenSaved = useCallback(() => {
    window.history.pushState({ view: stateRef.current.currentView, saved: true }, '');
    setShowSavedModal(true);
  }, []);

  const handleOpenPrivacyOptions = useCallback(async () => {
    if (interstitialRef.current?.isPresenting()) return;
    setIsPrivacyFormOpen(true);
    try {
      const canRequestAds = await AdMobService.showPrivacyOptionsForm();
      setPrivacyOptionsRequired(AdMobService.isPrivacyOptionsRequired());
      if (!canRequestAds) console.warn('[AdMob] Privacy permission remains unavailable.');
    } finally {
      setIsPrivacyFormOpen(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setProfileLoadError(null);
      setIsAuthReady(true);
      return;
    }

    // FAIL-SAFE: If authentication takes more than 10 seconds, force the app to "ready" 
    // to prevent a permanent blank screen.
    const failSafeTimeout = setTimeout(() => {
      if (!isAuthReady) {
        console.warn("Startup Hang Detected: Forcing App Ready (Fail-safe)");
        setIsAuthReady(true);
      }
    }, 10000);

    supabase.auth.getSession().then(({ data: { session } }) => {
      authUserIdRef.current = session?.user?.id || null;
      setSession(session);
      setIsSessionBlocked(false);
      setProfileLoadError(null);
      setIsProfileLoadingHung(false);
      clearTimeout(failSafeTimeout);
      setIsAuthReady(true);
      if (session && !isGuestRef.current) {
        if (profileRef.current?.id && profileRef.current.id !== session.user.id) {
          profileRef.current = null;
          setProfile(null);
          setSavedItems([]);
        }
        void loadUserDataSafe(session.user.id, session.user.email, session.access_token)
          .catch(e => console.error("Session Load Auth Err:", e));
      }
    }).catch(err => {
      console.error("Auth Session Error:", err);
      clearTimeout(failSafeTimeout);
      setIsAuthReady(true);
    });


    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      authUserIdRef.current = session?.user?.id || null;
      setSession(session);
      setIsSessionBlocked(false);
      setProfileLoadError(null);
      setIsProfileLoadingHung(false);
      if (session && !isGuestRef.current) {
        if (profileRef.current?.id && profileRef.current.id !== session.user.id) {
          profileRef.current = null;
          setProfile(null);
          setSavedItems([]);
        }
        loadUserDataSafe(session.user.id, session.user.email, session.access_token)
          .catch((e) => {
            console.error("Auth State Load Error:", e);
            setIsProfileLoadingHung(true);
          });
      } else {
        if (isGuestRef.current) {
          return;
        }
        setProfile(null);
        setSavedItems([]);
      }
    });

    return () => {
      clearTimeout(failSafeTimeout);
      subscription.unsubscribe();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Profile Loading Timeout: Prevent indefinite loading spinner
  useEffect(() => {
    if (session && !profile && !isProfileLoadingHung) {
      const timer = setTimeout(() => {
        setIsProfileLoadingHung(true);
      }, 8000); // 8 seconds timeout
      return () => clearTimeout(timer);
    } else if (profile) {
      setIsProfileLoadingHung(false);
    }
  }, [session, profile, isProfileLoadingHung]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('rizz_session_sync');
    sessionChannelRef.current = channel;

    channel.postMessage({ type: 'NEW_SESSION_STARTED' });
    channel.onmessage = (event) => {
      if (event.data.type === 'NEW_SESSION_STARTED') {
        setIsSessionBlocked(true);
      }
    };
    return () => {
      channel.close();
      sessionChannelRef.current = null;
    };
  }, []);

  const handleReclaimSession = useCallback(() => {
    setIsSessionBlocked(false);
    sessionChannelRef.current?.postMessage({ type: 'NEW_SESSION_STARTED' });
  }, []);

  function loadUserDataSafe(userId: string, email?: string | null, accessToken?: string | null): Promise<void> {
    if (profileLoadTaskRef.current?.userId === userId) return profileLoadTaskRef.current.promise;
    const promise = performUserDataLoad(userId, email, accessToken);
    profileLoadTaskRef.current = { userId, promise };
    const release = () => {
      if (profileLoadTaskRef.current?.promise === promise) profileLoadTaskRef.current = null;
    };
    void promise.then(release, release);
    return promise;
  }

  async function performUserDataLoad(userId: string, email?: string | null, accessToken?: string | null) {
    if (!supabase) return;
    setIsProfileLoadingHung(false);
    setProfileLoadError(null);

    try {
      const repaired = await fetchServerProfile('POST', accessToken);
      let profileData = repaired.profile;
      if (authUserIdRef.current !== userId) return;
      if (profileData) {
        // Authentication can finish as soon as the account profile is ready;
        // saved-item and daily-credit requests must not hold the login spinner.
        const readyProfile = normalizeDailyCreditProfile(profileData as UserProfile);
        profileRef.current = readyProfile;
        setProfile(readyProfile);
      }

      if (Array.isArray(repaired.savedItems)) {
        setSavedItems(repaired.savedItems as SavedItem[]);
      } else {
        const { data: savedData, error: savedError } = await supabase
          .from('saved_items')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });

        if (authUserIdRef.current !== userId) return;

        if (savedError) {
          console.warn('[Profile] Saved items load failed:', savedError.message);
          setSavedItems([]);
        } else {
          setSavedItems((savedData || []) as SavedItem[]);
        }
      }

      if (profileData) {
        try {
          const { data: claimData, error: claimError } = await supabase.rpc('claim_daily_credits_and_streak');
          if (authUserIdRef.current !== userId) return;
          if (claimError) {
            console.error("Failed to claim daily credits and streak:", claimError);
          } else if (claimData) {
            if (claimData.profile) {
              profileData = claimData.profile;
            }
            if (claimData.streak_msg && claimData.streak_msg.trim()) {
              setTimeout(() => {
                if (authUserIdRef.current === userId) showToast(claimData.streak_msg, 'success');
              }, 1500);
            }
          }
        } catch (err) {
          console.error("Daily claim error:", err);
        }
      }

      if (!profileData) {
        setProfileLoadError("Your session is active, but your profile data did not load.");
        setIsProfileLoadingHung(true);
        return;
      }

      if (authUserIdRef.current !== userId) {
        return;
      }

      profileData = normalizeDailyCreditProfile(profileData as UserProfile);
      setProfile(profileData as UserProfile);
      profileRef.current = profileData as UserProfile;

      Promise.resolve(supabase.from('user_activity_log').upsert(
        [{ user_id: userId, active_date: new Date().toISOString().slice(0, 10) }],
        { onConflict: 'user_id,active_date', ignoreDuplicates: true }
      ))
        .then(({ error }) => {
          if (error && !isMissingOptionalSchemaError(error)) {
            console.warn('[Analytics] Activity log insert failed:', error.message);
          }
        })
        .catch((e: unknown) => console.warn('[Analytics] Activity log insert error:', e));

      if (!profileData.shadow_notes) {
        try {
          const localNotes = localStorage.getItem(`rizz_coach_shadow_notes_${userId}`) || localStorage.getItem('rizz_coach_shadow_notes');
          if (localNotes && localNotes.trim()) {
            const { data: migratedProfile, error: migrateError } = await supabase
              .from('profiles')
              .update({ shadow_notes: localNotes })
              .eq('id', userId)
              .select()
              .single();

            if (migrateError) {
              console.warn("Migration check failed:", migrateError.message);
            } else if (migratedProfile) {
              if (authUserIdRef.current !== userId) {
                return;
              }
              const normalizedProfile = normalizeDailyCreditProfile(migratedProfile as UserProfile);
              setProfile(normalizedProfile);
              profileRef.current = normalizedProfile;
            }
          }
        } catch (err) {
          console.warn("Migration check failed:", err);
        }
      } else {
        localStorage.setItem(`rizz_coach_shadow_notes_${userId}`, profileData.shadow_notes);
      }
    } catch (e) {
      if (authUserIdRef.current !== userId) return;
      console.error("Error loading user data", e);
      showToast("Could not load your account data. Please try again.", "error");
      setProfileLoadError("We couldn't finish loading your account data.");
      setIsProfileLoadingHung(true);
    }
  }

  const retryProfileLoad = useCallback(() => {
    if (!session?.user?.id) {
      window.location.reload();
      return;
    }

    setIsProfileLoadingHung(false);
    setProfileLoadError(null);
    loadUserDataSafe(session.user.id, session.user.email, session.access_token)
      .catch((error) => {
        console.error("Retry profile load failed:", error);
        setProfileLoadError("Retry failed. Please try again.");
        setIsProfileLoadingHung(true);
      });
  }, [session]);

  const handleLogout = useCallback(async () => {
    const currentProfile = profileRef.current;

    if (isGuestRef.current || currentProfile?.id === 'guest_user') {
      handleExitGuestMode();
      showToast("Successfully logged out 👋", 'success');
      return;
    }
    if (!window.confirm("Are you sure you want to log out of Rizz Master?")) return;

    try {
      if (supabase) await supabase.auth.signOut();

      // Clear AI Session Data
      if (currentProfile?.id) {
        clearSignedInCreditShadow(currentProfile.id);
        localStorage.removeItem(`rizz_coach_messages_v2_${currentProfile.id}`);
        localStorage.removeItem(`rizz_coach_shadow_notes_${currentProfile.id}`);
        localStorage.removeItem(`rizz_custom_personas_${currentProfile.id}`);
      }
      localStorage.removeItem('rizz_coach_messages_v2');
      localStorage.removeItem('rizzmaster_guest_shadow_notes');
      localStorage.removeItem('rizz_coach_shadow_notes');

      if (canUseNativeGoogleAuth()) {
        try { await AuthService.signOutGoogle(); } catch (error) { console.warn("Native Logout err", error); }
      }
      if (canUseNativeOneSignal()) {
        OneSignalService.logout();
      }
    } catch (err) {
      console.error("Logout failed:", err);
    } finally {
      IAPService.clearUser();
      setSession(null);
      setProfile(null);
      setSavedItems([]);
      setCompletedAndroidGeneration(null);
      setIsSessionBlocked(false);
      setIsProfileLoadingHung(false);
      setProfileLoadError(null);
      setResult(null);
      setImage(null);
      setInputError(null);
      setSelectedVibe(null);
      setCurrentView('HOME');
      setShowPremiumModal(false);
      setShowSavedModal(false);
      setRewardedAdStatus('idle');
      setIsRewardedAdLoading(false);
      rewardedAdAttemptRef.current = null;
      showToast("Successfully logged out 👋", 'success');
      window.history.replaceState({ view: 'HOME' }, '', '/');
    }
  }, [showToast, handleExitGuestMode]);




  const updateCredits = useCallback((newAmountOrUpdater: number | ((prev: number) => number)) => {
    const baseProfile = profileRef.current;
    if (!baseProfile) return;

    let newAmount = typeof newAmountOrUpdater === 'function'
      ? newAmountOrUpdater(baseProfile.credits || 0)
      : newAmountOrUpdater;

    newAmount = Math.max(0, newAmount);

    const updated = { ...baseProfile, credits: newAmount };
    profileRef.current = updated;

    if (baseProfile.id === 'guest_user') {
      localStorage.setItem('rizzmaster_guest_credits', newAmount.toString());
    }

    setProfile(updated);
  }, []);

  const syncProfile = useCallback(async () => {
    if (!supabase) return null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return null;
    
    try {
      const repaired = await fetchServerProfile('POST', session.access_token);
      const normalizedProfile = normalizeDailyCreditProfile(repaired.profile as UserProfile);
      setProfile(normalizedProfile);
      profileRef.current = normalizedProfile;
      if (Array.isArray(repaired.savedItems)) {
        setSavedItems(repaired.savedItems as SavedItem[]);
      }
      return normalizedProfile;
    } catch (repairError) {
      console.warn('[Profile] Server sync repair failed:', repairError);
    }
    return null;
  }, []);

  const handleWatchLegacyRewardedAd = useCallback(async (requiredCreditsOverride?: 1 | 2) => {
    const currentProfile = profileRef.current;
    const requiredCredits = requiredCreditsOverride ?? rewardedAdRequiredCredits;
    const openedFromPremiumModal = showPremiumModal;
    const pendingAttemptId = rewardedAdStatus === 'pending' ? rewardedAdAttemptRef.current : null;
    if (
      !currentProfile ||
      currentProfile.is_premium ||
      (currentProfile.credits || 0) >= requiredCredits ||
      rewardedAdInProgressRef.current ||
      (rewardedAdStatus === 'pending' && !pendingAttemptId)
    ) {
      return;
    }

    const rewardAdId = getAdId('REWARD');
    if (!rewardAdId) {
      setRewardedAdStatus('error');
      showToast('Rewarded ads are not configured for this platform.', 'error');
      return;
    }

    rewardedAdInProgressRef.current = true;
    setIsRewardedAdLoading(true);
    setRewardedAdStatus(pendingAttemptId ? 'pending' : 'loading');
    const identityVersion = rewardedAdIdentityVersionRef.current;
    const stillSameUser = () => rewardedAdIdentityVersionRef.current === identityVersion && profileRef.current?.id === currentProfile.id;

    try {
      if (!canUseNativeAdMob()) {
        setRewardedAdStatus('error');
        showToast('Rewarded ads are unavailable in this app build. Please update and try again.', 'error');
        return;
      }

      let attemptId = pendingAttemptId;
      if (!attemptId) {
        const preparationContext = await getRewardedAdPreparationContext(currentProfile, requiredCredits);
        if (!stillSameUser()) return;
        rewardedAdAttemptRef.current = preparationContext.attemptId;
        const earned = await AdMobService.showRewardVideo(rewardAdId, preparationContext.ssv);
        if (!stillSameUser()) return;
        if (!earned) {
          setRewardedAdStatus('error');
          showToast('The rewarded ad could not be completed. No credits were added.', 'error');
          return;
        }

        if (rewardedAdPreparationContextRef.current?.key === preparationContext.key) {
          rewardedAdPreparationContextRef.current = null;
        }

        if (isGuest || currentProfile.id === 'guest_user') {
          updateCredits((previous) => previous + 5);
          rewardedAdAttemptRef.current = null;
          setRewardedAdStatus('success');
          setShowCreditsExhaustedModal(false);
          showToast('5 credits added. You can continue generating.', 'success');
          if (openedFromPremiumModal) handleBackNavigation();
          return;
        }

        attemptId = preparationContext.attemptId;
        if (!attemptId) {
          setRewardedAdStatus('error');
          showToast('Reward verification could not be started. No credits were added.', 'error');
          return;
        }
      }

      setRewardedAdStatus('pending');
      let latestStatus: RewardedAdStatus = 'pending';
      const verificationDeadline = Date.now() + REWARDED_STATUS_POLL_WINDOW_MS;
      for (let poll = 0; poll < REWARDED_STATUS_POLL_ATTEMPTS; poll += 1) {
        if (Date.now() >= verificationDeadline) break;
        await wait(poll === 0 ? 250 : 1500);
        if (!stillSameUser()) return;
        if (Date.now() >= verificationDeadline) break;

        let status;
        try {
          status = await getRewardedAdStatus(attemptId);
        } catch (pollError) {
          if (!stillSameUser()) return;
          const responseStatus = Number((pollError as { status?: number })?.status || 0);
          if (responseStatus === 409 || responseStatus >= 500 || responseStatus === 0) {
            console.warn('[AdMob] Reward confirmation retry scheduled.', { poll, responseStatus });
            continue;
          }
          throw pollError;
        }
        if (!stillSameUser()) return;
        latestStatus = status.status;

        if (status.status === 'granted') {
          const grantedCredits = Number(status.credits);
          if (Number.isFinite(grantedCredits) && profileRef.current) {
            const creditedProfile = { ...profileRef.current, credits: grantedCredits };
            profileRef.current = creditedProfile;
            setProfile(creditedProfile);
          }
          rewardedAdAttemptRef.current = null;
          setRewardedAdStatus('success');
          setShowCreditsExhaustedModal(false);
          showToast('5 credits added. You can continue generating.', 'success');
          if (openedFromPremiumModal) handleBackNavigation();
          return;
        }
        if (status.status === 'rejected' || status.status === 'expired') break;
      }

      if (latestStatus === 'pending') {
        setRewardedAdStatus('pending');
        showToast('Reward verification is still pending. Your credits will appear shortly.', 'info');
      } else {
        rewardedAdAttemptRef.current = null;
        setRewardedAdStatus('error');
        showToast('The reward could not be verified. No credits were added.', 'error');
      }
    } catch (error) {
      if (!stillSameUser()) return;
      console.warn('[AdMob] Rewarded credit flow failed:', error instanceof Error ? error.message : error);
      setRewardedAdStatus('error');
      showToast('Reward verification is temporarily unavailable. No credits were added.', 'error');
    } finally {
      if (stillSameUser()) {
        rewardedAdInProgressRef.current = false;
        setIsRewardedAdLoading(false);
      }
    }
  }, [getRewardedAdPreparationContext, handleBackNavigation, isGuest, rewardedAdRequiredCredits, rewardedAdStatus, showPremiumModal, showToast, updateCredits]);

  const simplePreloadEligible = Boolean(usesSimpleAds() && !showSplash && !showOnboarding &&
    currentView === 'HOME' && !isOffline && profile && !profile.is_premium && (profile.credits || 0) <= 2);
  useEffect(() => {
    if (!usesSimpleAds()) return;
    const identity = rewardedAdIdentityVersionRef.current;
    SimpleAds.setRewardEligibility(getAdId('REWARD'), simplePreloadEligible ? () =>
      identity === rewardedAdIdentityVersionRef.current && Boolean(profileRef.current &&
      !profileRef.current.is_premium && (profileRef.current.credits || 0) <= 2) : null);
    return () => SimpleAds.setRewardEligibility(getAdId('REWARD'), null);
  }, [simplePreloadEligible, profile?.id]);

  useEffect(() => {
    if (!usesSimpleAds() || isOffline || !profile?.id || profile.id === 'guest_user') return;
    const account = profile.id;
    const identity = rewardedAdIdentityVersionRef.current;
    let stopped = false;
    const current = () => !stopped && identity === rewardedAdIdentityVersionRef.current && profileRef.current?.id === account;
    const recover = async () => {
      if (!current() || !SimpleAds.active || !SimpleAds.online) return;
      const result = await recoverEarnedClaims(account, current);
      if (!current() || !result) return;
      if (result.status === 'granted' && result.credits !== undefined && profileRef.current) {
        const updated = { ...profileRef.current, credits: result.credits };
        profileRef.current = updated; setProfile(updated); setRewardedAdStatus('success');
        showToast('Your earned ad credits have been added.', 'success');
      } else if (readEarnedClaims(account).length) setRewardedAdStatus('pending');
    };
    void recover();
    const stop = SimpleAds.subscribeReadiness(() => { void recover(); });
    return () => { stopped = true; stop(); };
  }, [profile?.id, isOffline, showToast]);

  const handleWatchRewardedAd = useCallback(async (requiredCreditsOverride?: 1 | 2) => {
    if (interstitialRef.current?.isPresenting()) return;
    if (!usesSimpleAds()) { await handleWatchLegacyRewardedAd(requiredCreditsOverride); return; }
    const user = profileRef.current;
    if (!user || user.is_premium || rewardedAdInProgressRef.current) return;
    const requiredCredits = requiredCreditsOverride ?? rewardedAdRequiredCredits;
    const guest = user.id === 'guest_user';
    const pending = guest ? null : readEarnedClaims(user.id)[0];
    if (!pending && (user.credits || 0) >= requiredCredits) return;
    const identity = rewardedAdIdentityVersionRef.current;
    const same = () => identity === rewardedAdIdentityVersionRef.current && profileRef.current?.id === user.id;
    rewardedAdInProgressRef.current = true;
    setIsRewardedAdLoading(true); setRewardedAdStatus(pending ? 'pending' : 'loading');
    const claim = pending ?? { claimId: crypto.randomUUID(), requiredCredits };
    let earned = Boolean(pending);
    let creditGranted = false, announced = false;
    let granting: Promise<void> | null = null;
    const finishGrantUi = () => {
      if (!same() || announced || SimpleAds.isRewardVideoShowing) return;
      announced = true;
      setRewardedAdStatus('success'); setShowCreditsExhaustedModal(false);
      showToast('5 credits added. You can continue generating.', 'success');
      if (showPremiumModal) handleBackNavigation();
    };
    const grant = async () => {
      if (guest) {
        if (!same()) return;
        updateCredits(previous => previous + 5);
      } else {
        const result = await submitEarnedClaim(user.id, claim);
        if (!same()) return;
        if (result.status === 'pending') {
          setRewardedAdStatus('pending');
          showToast('Your earned reward is saved. We will retry adding the credits.', 'info'); return;
        }
        if (result.status === 'rejected') {
          setRewardedAdStatus('error'); showToast('This credit claim was declined. Please contact support if needed.', 'error'); return;
        }
        if (profileRef.current && result.credits !== undefined) {
          const updated = { ...profileRef.current, credits: result.credits };
          profileRef.current = updated; setProfile(updated);
        }
      }
      creditGranted = true;
      // Persist/grant immediately when earned, but don't navigate or close the
      // offer underneath the SDK's fullscreen/pod transition.
      finishGrantUi();
    };
    try {
      if (pending) { await grant(); return; }
      const viewing = await SimpleAds.watchRewardVideo(getAdId('REWARD'), undefined, undefined, () => {
        if (earned || !same()) return;
        earned = true;
        if (!guest) saveEarnedClaim(user.id, claim);
        granting = grant();
        void granting.catch(() => { if (same()) setRewardedAdStatus('pending'); });
      }, () => {
        if (same() && !earned) setRewardedAdStatus('checking');
      });
      if (granting) await granting;
      if (creditGranted) finishGrantUi();
      if (!earned && same()) {
        setRewardedAdStatus(viewing.reason === 'cancelled' ? 'idle' : 'error');
        if (viewing.reason !== 'cancelled') showToast(rewardFailureMessage(viewing), 'info');
      }
    } catch (error) {
      if (same()) { setRewardedAdStatus(earned ? 'pending' : 'error'); showToast(earned ? 'Your reward is pending. Please retry.' : 'The ad is unavailable. Please try again.', 'info'); }
    } finally {
      if (same()) { rewardedAdInProgressRef.current = false; setIsRewardedAdLoading(false); }
    }
  }, [handleWatchLegacyRewardedAd, rewardedAdRequiredCredits, updateCredits, showToast, showPremiumModal, handleBackNavigation]);

  const handleRestorePurchases = useCallback(async () => {
    if (!profileRef.current) return;
    if (canUseNativeIap()) {
      IAPService.restore(profileRef.current.id);
    } else {
      showToast('Restore purchases is only available in the mobile app.', 'info');
    }
  }, [showToast]);

  const toggleSave = useCallback(async (content: string, type: 'tease' | 'smooth' | 'chaotic' | 'bio') => {
    const currentProfile = profileRef.current;
    if (!currentProfile) return;

    const isGuestUser = currentProfile.id === 'guest_user';
    const currentItems = savedItemsRef.current;
    const exists = currentItems.find(item => item.content === content);

    if (exists) {
      const originalItems = currentItems;
      const newItems = currentItems.filter(item => item.id !== exists.id);
      savedItemsRef.current = newItems;
      setSavedItems(newItems);
      showToast("Removed from saved", 'info');

      if (!isGuestUser && supabase) {
        const { error } = await supabase.from('saved_items').delete().eq('id', exists.id);
        if (error) {
          console.error("Delete saved item failed:", error);
          savedItemsRef.current = originalItems;
          setSavedItems(originalItems);
          showToast("Failed to remove gem", "error");
        }
      }
    } else {
      const tempId = generateUUID();
      const newItem: SavedItem = {
        id: tempId,
        user_id: currentProfile.id,
        content,
        type,
        created_at: new Date().toISOString()
      };

      const newItems = [newItem, ...currentItems];
      savedItemsRef.current = newItems;
      setSavedItems(newItems);
      showToast("Saved to your gems", 'success');

      if (!isGuestUser && supabase) {
        const { data, error } = await supabase
          .from('saved_items')
          .insert([{ user_id: currentProfile.id, content, type }])
          .select()
          .single();

        if (error || !data) {
          console.error("Save item error:", error);
          const rolledBackItems = savedItemsRef.current.filter(item => item.id !== tempId);
          savedItemsRef.current = rolledBackItems;
          setSavedItems(rolledBackItems);
          showToast("Failed to save gem", "error");
        } else {
          const updatedItems = savedItemsRef.current.map(item => item.id === tempId ? (data as SavedItem) : item);
          savedItemsRef.current = updatedItems;
          setSavedItems(updatedItems);
        }
      }
    }
  }, [showToast]);

  const handleDeleteSaved = useCallback(async (id: string) => {
    const isGuestUser = profileRef.current?.id === 'guest_user';
    const originalItems = savedItemsRef.current;
    const newItems = originalItems.filter(item => item.id !== id);
    savedItemsRef.current = newItems;
    setSavedItems(newItems);
    showToast("Item deleted", 'info');

    if (!isGuestUser && supabase) {
      const { error } = await supabase.from('saved_items').delete().eq('id', id);
      if (error) {
        console.error("Delete saved item error:", error);
        savedItemsRef.current = originalItems;
        setSavedItems(originalItems);
        showToast("Failed to delete gem", "error");
      }
    }
  }, [showToast]);

  const handleDeleteAccount = useCallback(async () => {
    // Confirmation is handled by the InfoPages UI — no window.confirm needed here.
    const currentProfile = profileRef.current;
    if (!currentProfile) return;

    if (currentProfile.id === 'guest_user' || isGuestRef.current) {
      localStorage.removeItem('rizzmaster_guest_shadow_notes');
      localStorage.removeItem('rizzmaster_guest_credits');
      localStorage.removeItem('rizzmaster_guest_last_reset');
      handleExitGuestMode();
      showToast("Guest account deleted", 'success');
      return;
    }

    if (!supabase) return;

    loadingRef.current = true;
    setLoading(true);

    try {
      const { data: { session: activeSession } } = await supabase.auth.getSession();
      if (!activeSession?.access_token) {
        throw new Error('Your session expired. Please sign in again.');
      }

      const response = await fetch(getApiUrl('/api/delete-account'), {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeSession.access_token}`,
        },
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (payload?.code === 'ACTIVE_DODO_SUBSCRIPTION' && IS_WEB_PLATFORM) {
          const portal = await createDodoPortalSession();
          window.location.assign(portal.portalUrl);
          return;
        }
        throw new Error(payload?.error || 'Failed to delete account.');
      }

      // 2. Sign Out & Cleanup (Only if server delete succeeded)
      await supabase.auth.signOut();

      // Clear AI Session Data
      localStorage.removeItem(`rizz_coach_messages_v2_${currentProfile.id}`);
      localStorage.removeItem(`rizz_coach_shadow_notes_${currentProfile.id}`);
      clearSignedInCreditShadow(currentProfile.id);
      localStorage.removeItem('rizzmaster_guest_shadow_notes');

      // Cleanup any dangling legacy global data
      localStorage.removeItem('rizz_coach_messages_v2');
      localStorage.removeItem('rizz_coach_shadow_notes');
      if (currentProfile?.id) {
        localStorage.removeItem(`rizz_custom_personas_${currentProfile.id}`);
      }

      // Clear Local State
      setSession(null);
      setProfile(null);
      setSavedItems([]);
      setResult(null);
      setCurrentView('HOME');

      showToast("Account permanently deleted", 'success');
      window.history.replaceState({ view: 'HOME' }, '', '/');

    } catch (err: any) {
      console.error("Delete Account Critical Error:", err);
      showToast(err.message || 'Failed to delete account.', 'error');
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [showToast, handleExitGuestMode]);

  const handleSaveWrapper = useCallback((content: string, type: 'tease' | 'smooth' | 'chaotic' | 'bio') => {
    toggleSave(content, type);
  }, [toggleSave]);

  const handleReport = useCallback(async (content?: string) => {
    if (!profileRef.current) return;
    try {
      if (!supabase) {
        throw new Error('Supabase is unavailable.');
      }
      const { error } = await supabase.from('reports').insert([
        {
          user_id: profileRef.current.id === 'guest_user' ? null : profileRef.current.id,
          content: content || 'General Report',
          type: 'content_report'
        }
      ]);
      if (error) {
        throw error;
      }
      showToast('Report submitted. We will review this.', 'info');
    } catch (err) {
      console.error("Report failed:", err);
      showToast('Failed to send report.', 'error');
    }
  }, [showToast]);

  const handleImageUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        showToast('Image too large. Max 5MB.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        setImage(reader.result as string);
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      reader.onerror = () => {
        console.error('FileReader error reading image.');
        showToast('Failed to load image. Please try another file.', 'error');
      };
      reader.readAsDataURL(file);
      setInputError(null);
    }
  }, [showToast]);


  const handleCameraCapture = useCallback(async () => {
    if (!canUseNativeCamera()) {
      fileInputRef.current?.click();
      return;
    }

    try {
      const permissions = await Camera.checkPermissions();
      if (permissions.camera !== 'granted') {
        const request = await Camera.requestPermissions({ permissions: ['camera'] });
        if (request.camera !== 'granted') {
          showToast('Camera permission is required to take photos.', 'error');
          return;
        }
      }

      const photo = await Camera.getPhoto({
        quality: 90,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Camera
      });

      if (photo.dataUrl) {
        setImage(photo.dataUrl);
        setInputError(null);
      }
    } catch (e: any) {
      // Don't show toast if user cancelled
      if (e.message !== 'User cancelled photos app') {
        console.error('Camera Error:', e);
        showToast('Failed to open camera.', 'error');
      }
    }
  }, [showToast]);

  const handleGalleryCapture = useCallback(async () => {
    if (!canUseNativeCamera()) {
      fileInputRef.current?.click();
      return;
    }

    try {
      // Use the system photo picker where available so we do not request broad storage access.
      const photo = await Camera.getPhoto({
        quality: 90,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Photos
      });

      if (photo.dataUrl) {
        setImage(photo.dataUrl);
        setInputError(null);
      }
    } catch (e: any) {
      // Don't show toast if user cancelled
      if (e.message !== 'User cancelled photos app') {
        console.error('Gallery Error:', e);
        showToast('Failed to open gallery.', 'error');
      }
    }
  }, [showToast]);

  const handleVibeClick = useCallback((vibe: { label: string, isPro: boolean }) => {
    const isPremium = profileRef.current?.is_premium;

    if (vibe.isPro && !isPremium) {
      showToast(`'${vibe.label}' is a Pro vibe!`, 'error');
      handleOpenPremium();
      return;
    }

    setSelectedVibe(prev => prev === vibe.label ? null : vibe.label);
  }, [handleOpenPremium, showToast]);


  const handleGenerate = useCallback(async (textToProcess?: string) => {
    if (loadingRef.current) return;

    const {
      mode: activeMode,
      image: activeImage,
      selectedVibe: activeVibe,
      responseLength: activeResponseLength,
      customPersonas: activePersonas,
    } = generationInputsRef.current;
    
    const currentProfile = profileRef.current;
    if (!currentProfile) {
      console.error("handleGenerate: currentProfile is null.");
      return;
    }

    const finalProcessText = typeof textToProcess === 'string'
      ? textToProcess
      : (textareaRef.current?.value || '');

    if (activeMode === InputMode.CHAT && !finalProcessText.trim() && !activeImage) {
      setInputError("Give me some context! Paste the chat or upload a screenshot.");
      return;
    }
    if (activeMode === InputMode.BIO && !finalProcessText.trim()) {
      setInputError("I can't write a bio for a ghost! Tell me about your hobbies, job, or vibes.");
      return;
    }
    setInputError(null);

    const cost: 1 | 2 = (activeMode === InputMode.CHAT && activeImage) ? 2 : 1;

    // Insufficient credits belong to the premium/rewarded flow.
    const availableCredits = !IS_WEB_PLATFORM
      ? currentProfile.credits ?? 0
      : webQuota?.id === currentProfile.id
        ? webQuota.remaining
        : DAILY_CREDITS;
    if (!currentProfile.is_premium && availableCredits < cost) {
      handleCreditsExhausted(cost);
      return;
    }

    if (IS_ANDROID_PLATFORM && !currentProfile.is_premium) {
      textareaRef.current?.blur();
      beginAndroidGeneration();
    }
    if (IS_WEB_PLATFORM && !currentProfile.is_premium && isWebPremiumDue(readWebGenerationCount(currentProfile.id) + 1)) {
      void import('./components/WebPremiumModal').catch(() => { /* Lazy rendering can retry later. */ });
    }
    loadingRef.current = true;
    setLoading(true);

    // --- GENERATION START ---
    const generationSessionVersion = generationSessionVersionRef.current;
    const stillSameGenerationSession = () => generationSessionVersionRef.current === generationSessionVersion &&
      profileRef.current?.id === currentProfile.id;
    const shouldManageLocalCredits = !currentProfile.is_premium;
    const shouldSyncSignedInProfile = !isGuestRef.current && currentProfile.id !== 'guest_user';
    let skipFinalProfileSync = !shouldSyncSignedInProfile;
    let creditsAdjustedOptimistically = false;
    const refundOptimisticCredits = () => {
      if (!shouldManageLocalCredits || !creditsAdjustedOptimistically) return;
      updateCredits(prevCredits => prevCredits + cost);
      creditsAdjustedOptimistically = false;
    };

    try {
      // Optimistic credit deduction for all non-premium users (including guests)
      if (shouldManageLocalCredits) {
        updateCredits(prevCredits => prevCredits - cost);
        creditsAdjustedOptimistically = true;
      }

      const customInstruction = activeVibe?.startsWith('custom:')
        ? activePersonas.find(p => p.id === activeVibe.split(':')[1])?.instruction
        : undefined;

      let res;
      const { generateRizz, generateBio } = await import('./services/rizzService');
      if (!stillSameGenerationSession()) return;
      if (activeMode === InputMode.CHAT) {
        res = await generateRizz(finalProcessText, activeImage || undefined, activeVibe || undefined, activeResponseLength, customInstruction);
      } else {
        res = await generateBio(finalProcessText, activeVibe || undefined, activeResponseLength, customInstruction);
      }
      if (!stillSameGenerationSession()) return;

      if ('potentialStatus' in res && (res.potentialStatus === 'Error' || res.potentialStatus === 'Blocked')) {
        refundOptimisticCredits();

        if (res.potentialStatus === 'Blocked') {
          showToast('Request blocked by Safety Policy.', 'error');
        } else {
          showToast('Service unavailable. Credits refunded.', 'error');
        }
        setResult(res);
      } else if ('analysis' in res && (res.analysis === 'System Error' || res.analysis === 'Safety Policy Violation')) {
        refundOptimisticCredits();
        showToast(res.analysis, 'error');
        setResult(res);
      } else {
        creditsAdjustedOptimistically = false;
        skipFinalProfileSync = !shouldSyncSignedInProfile;
        setResult(res);

        if (IS_WEB_PLATFORM && !currentProfile.is_premium) {
          if (isWebPremiumDue(recordWebGeneration(currentProfile.id))) {
            setPendingWebPremium({ identity: currentProfile.id, view: 'HOME' });
          }
        } else {
          recordAndroidGeneration(currentProfile.id);
        }
      }

    } catch (error: any) {
      if (!stillSameGenerationSession()) return;
      console.error(error);
      if (error.message === 'LOGIN_REQUIRED') {
         setLoginReason(undefined);
         refundOptimisticCredits();
         if (shouldSyncSignedInProfile && supabase) {
           await supabase.auth.signOut().catch((signOutError) => {
             console.warn('Forced sign-out after auth failure failed:', signOutError);
           });
           setSession(null);
           setProfile(null);
           setSavedItems([]);
           profileRef.current = null;
           showToast('Your session expired. Please sign in again.', 'info');
         } else {
           showToast('Authentication failed for this request. Please try again.', 'error');
         }
         return;
      }
      if (error.message === 'INSUFFICIENT_CREDITS') {
         refundOptimisticCredits();
         handleCreditsExhausted(cost);
         if (shouldSyncSignedInProfile) {
           syncProfile().catch(() => {});
         }
         return;
      }
      if (error.message === 'PROFILE_NOT_FOUND') {
         refundOptimisticCredits();
         if (shouldSyncSignedInProfile) {
           await syncProfile().catch(() => null);
         }
         showToast('Profile repaired. Try again.', 'info');
         return;
      }
      if (error.message === 'PROFILE_BOOTSTRAP_FAILED') {
         refundOptimisticCredits();
         if (shouldSyncSignedInProfile) {
           await syncProfile().catch(() => null);
         }
         showToast('We could not prepare your account for generation. Please retry in a moment.', 'error');
         return;
      }
      if (error.message === 'SUPABASE_BACKEND_UNAVAILABLE') {
         refundOptimisticCredits();
         showToast('Signed-in generation is temporarily unavailable on the server. Please retry shortly.', 'error');
         return;
      }
      showToast('The wingman tripped! Try again.', 'error');
      refundOptimisticCredits();
    } finally {
      if (stillSameGenerationSession()) {
        loadingRef.current = false;
        setLoading(false);
      }
      // Don't call syncProfile for guests — they have no Supabase session
      if (stillSameGenerationSession() && shouldSyncSignedInProfile && !skipFinalProfileSync) {
        await syncProfile().catch(() => null);
      }
    }
  }, [showToast, handleCreditsExhausted, updateCredits, syncProfile, beginAndroidGeneration, recordAndroidGeneration, webQuota]);

  const isSaved = useCallback((content: string) => savedItems.some(item => item.content === content), [savedItems]);
  const clear = useCallback(() => {
    setImage(null);
    setResult(null);
    setInputError(null);
    setSelectedVibe(null);
    // Also imperatively clear the uncontrolled textarea
    if (textareaRef.current) textareaRef.current.value = '';
  }, []);

  const updateShadowNotes = useCallback(async (newNotes: string) => {
    const currentProfile = profileRef.current;
    if (!currentProfile) return;

    setProfile(prev => prev ? { ...prev, shadow_notes: newNotes } : null);
    
    // Always sync to local storage for offline persistence
    localStorage.setItem(`rizz_coach_shadow_notes_${currentProfile.id}`, newNotes);

    if (!isGuestRef.current && currentProfile.id !== 'guest_user' && supabase) {
      Promise.resolve(supabase.from('profiles')
        .update({ shadow_notes: newNotes })
        .eq('id', currentProfile.id))
        .then(({ error }) => { if (error) console.error("Shadow Notes Sync Error:", error); })
        .catch((e: unknown) => console.warn('[ShadowNotes] Sync error:', e));
    }
  }, []);

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  const handleRetryNetwork = useCallback(async () => {
    await refreshNetworkRef.current?.();
  }, []);

  const handleCoachGoPremium = useCallback(() => {
    handleBackNavigation();
    handleOpenPremium();
  }, [handleBackNavigation, handleOpenPremium]);

  const handleCoachOpenWebMenu = useCallback(() => {
    setShowWebMenu(true);
  }, []);

  const handleCoachLoginRequired = useCallback(() => {
    setLoginReason('premium');
    handleExitGuestMode();
  }, [handleExitGuestMode]);

  const handleAddPersona = useCallback(() => {
    const currentProfile = profileRef.current;
    const personas = generationInputsRef.current.customPersonas;
    const limit = currentProfile?.is_premium ? 3 : 1;

    if (personas.length >= limit) {
      if (!currentProfile?.is_premium) {
        showToast("Free users can only have 1 custom persona. Upgrade to get 3!", "info");
        handleOpenPremium();
      } else {
        showToast("Pro users can have up to 3 custom personas.", "info");
      }
      return;
    }

    setEditingPersona(null);
    setPersonaName('');
    setPersonaInstruction('');
    setShowPersonaModal(true);
  }, [handleOpenPremium, showToast]);

  const handleEditPersona = useCallback((persona: CustomPersona) => {
    setEditingPersona(persona);
    setPersonaName(persona.name);
    setPersonaInstruction(persona.instruction);
    setShowPersonaModal(true);
  }, []);

  if (updateGateConfig?.blocked) {
    return <ForceUpdateGate config={updateGateConfig} />;
  }

  return (
    <div className="web-app-root relative min-h-screen overflow-x-hidden">
      <NativeBanner
        adId={getAdId('BANNER')}
        online={!isOffline}
        enabled={Boolean(hasProductionAdUnit('BANNER') && profile && !profile.is_premium && (session || isGuest) && !updateGateConfig?.blocked)}
        suspended={showSplash || showOnboarding || currentView !== 'HOME' || isSessionBlocked || isOffline || interstitialPresenting || showPremiumModal || showSavedModal || showRizzShareCard || showCreditsExhaustedModal || showPersonaModal || (isRewardedAdLoading && rewardedAdStatus !== 'pending') || isPrivacyFormOpen}
        onConsentReady={setPrivacyOptionsRequired}
      />

      {showSplash && (
        <SplashScreen
          isAppReady={isAuthReady}
          onComplete={handleSplashComplete}
        />
      )}

      {/* No Internet Overlay */}
      <NoInternetOverlay
        isVisible={isOffline}
        onRetry={handleRetryNetwork}
      />

      {IS_WEB_PLATFORM && onNavigateToPath && showWebMenu && (
        <Suspense fallback={null}>
          <WebAppMenu
            isOpen
            onClose={() => setShowWebMenu(false)}
            onOpenRizz={() => { void handleViewNavigation('HOME'); }}
            onOpenCoach={() => { void handleViewNavigation('COACH'); }}
            onOpenSaved={handleOpenSaved}
            onNavigateToPath={onNavigateToPath}
            onLogout={() => { void handleLogout(); }}
          />
        </Suspense>
      )}
      {IS_WEB_PLATFORM && showWebPremiumModal && (
        <Suspense fallback={null}>
          <WebPremiumModal
            isOpen={showWebPremiumModal}
            isAuthenticated={Boolean(session && profile && !isGuest)}
            isPremium={profile?.is_premium === true}
            premiumSource={profile?.premium_source}
            reason={webPremiumReason}
            onClose={() => setShowWebPremiumModal(false)}
            onLoginRequired={() => {
              setLoginReason('premium');
              handleExitGuestMode();
            }}
          />
        </Suspense>
      )}
      {!IS_WEB_PLATFORM && showPremiumModal && (
        <Suspense fallback={null}>
          <PremiumModal
            onClose={handleBackNavigation}
            onUpgrade={handleUpgrade}
            onRestore={handleRestorePurchases}
            isGuest={isGuest}
            userId={profile?.id || null}
          />
        </Suspense>
      )}
      {IS_WEB_PLATFORM && onNavigateToPath && !profile && !showSplash && (
        <button onClick={() => setShowWebMenu(true)} aria-label="Open navigation menu" className="fixed left-4 top-4 z-[150] flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-black/60 text-white/75 shadow-lg backdrop-blur transition-colors hover:bg-white/10 hover:text-white">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" /></svg>
        </button>
      )}

      {!IS_WEB_PLATFORM && showCreditsExhaustedModal && (
        <div className="fixed inset-0 z-[220] flex items-center justify-center p-4" role="presentation">
          <button
            type="button"
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            aria-label="Close credits dialog"
            onClick={() => setShowCreditsExhaustedModal(false)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="credits-exhausted-title"
            className="relative w-full max-w-md overflow-hidden rounded-3xl border border-amber-300/25 bg-[#100d16] p-6 shadow-2xl shadow-rose-950/40"
          >
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rose-500 via-amber-300 to-rose-500" />
            <button
              type="button"
              onClick={() => setShowCreditsExhaustedModal(false)}
              aria-label="Close"
              className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-lg text-white/60 hover:text-white"
            >
              ×
            </button>
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/10 text-2xl text-amber-200" aria-hidden="true">
              ⚡
            </div>
            <h2 id="credits-exhausted-title" className="pr-10 text-2xl font-black text-white">Need more credits?</h2>
            <p className="mt-2 text-sm leading-6 text-white/60">
              This action needs {rewardedAdRequiredCredits} {rewardedAdRequiredCredits === 1 ? 'credit' : 'credits'}; you have {profile?.credits || 0}. Watch an ad for 5 more, or choose Premium for unlimited generations.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowCreditsExhaustedModal(false);
                  handleOpenPremium();
                }}
                className="min-h-14 rounded-2xl bg-gradient-to-r from-yellow-500 to-amber-600 px-3 py-3 text-sm font-extrabold text-black shadow-lg shadow-amber-500/10 transition hover:brightness-110 active:scale-[0.98]"
              >
                Go Premium
              </button>
              <button
                type="button"
                onClick={() => { void handleWatchRewardedAd(rewardedAdRequiredCredits); }}
                disabled={isRewardedAdLoading}
                className="min-h-14 rounded-2xl border border-amber-300/35 bg-amber-300/10 px-3 py-3 text-sm font-extrabold text-amber-100 transition hover:bg-amber-300/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isRewardedAdLoading ? (rewardedAdStatus === 'pending' || rewardedAdStatus === 'checking' ? 'Checking reward...' : 'Opening ad...') : rewardedAdStatus === 'pending' ? 'Check reward' : 'Watch ad · +5'}
              </button>
            </div>
            {rewardedAdStatus === 'checking' ? (
              <p className="mt-4 text-center text-xs text-amber-100/80" role="status">Waiting for the ad to confirm your reward...</p>
            ) : rewardedAdStatus === 'pending' ? (
              <p className="mt-4 text-center text-xs text-amber-100/80" role="status">{usesSimpleAds() ? 'Your earned reward is saved. We will retry adding the credits.' : 'Reward verification is pending. Credits will appear when confirmed.'}</p>
            ) : rewardedAdStatus === 'error' ? (
              <p className="mt-4 text-center text-xs text-rose-200/80" role="status">{usesSimpleAds() ? 'The ad or credit claim did not complete. You can try again.' : 'The ad could not be completed or verified. You can try again.'}</p>
            ) : (
              <p className="mt-4 text-center text-xs text-white/35">Credits are added after the rewarded ad is completed.</p>
            )}
          </section>
        </div>
      )}

      {/* Onboarding Flow: Shows after Splash if not completed */}
      {!showSplash && showOnboarding && !isPublicInfoView && (
        <OnboardingFlow onComplete={handleOnboardingComplete} />
      )}

      <div className={showSplash ? 'pointer-events-none' : ''}>
        {isPublicInfoView ? (
          <div className="safe-top safe-bottom">
            <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center text-white">Loading...</div>}>
              <InfoPages
                page={currentView}
                onBack={handleBackNavigation}
                onDeleteAccount={handleDeleteAccount}
              />
            </Suspense>
          </div>
        ) : isSessionBlocked ? (
          <div className="min-h-[100dvh] flex flex-col items-center justify-center p-4 relative overflow-hidden bg-black safe-top safe-bottom">
            <div className="glass max-w-md w-full p-8 rounded-3xl border border-white/10 text-center relative z-10 shadow-2xl">
              <h1 className="text-2xl font-bold mb-4 text-white">Session Paused</h1>
              <button onClick={() => { handleReclaimSession(); }} className="w-full rizz-gradient py-3.5 rounded-xl font-bold text-white">
                Use Here Instead
              </button>
            </div>
          </div>
        ) : (!session && !isGuest) ? (
          <>
            <LoginPage onGuestEntry={enterAsGuest} reason={loginReason} />
            {IS_WEB_PLATFORM && <WebHomeGuide onPremium={handleOpenPremium} onTryGuest={enterAsGuest} />}
          </>
        ) : !profile ? (
          <div className="min-h-screen flex flex-col items-center justify-center text-white p-4 bg-black safe-top safe-bottom">
            <div className="absolute inset-0 bg-rose-900/5 blur-[100px] pointer-events-none" />

            {isProfileLoadingHung ? (
              <div className="relative z-10 max-w-sm w-full glass p-8 rounded-3xl border border-white/10 text-center animate-fade-in">
                <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center text-3xl mb-6 mx-auto border border-white/10">
                  🔌
                </div>
                <h2 className="text-xl font-bold text-white mb-3">
                  {profileLoadError ? 'Profile load failed' : 'Connection is weak'}
                </h2>
                <p className="text-sm text-white/50 mb-8">
                  {profileLoadError || 'Taking longer than usual to fetch your profile.'}
                </p>
                <button
                  onClick={retryProfileLoad}
                  className="w-full py-3.5 rizz-gradient rounded-xl font-bold text-white active:scale-95 transition-all"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center animate-fade-in">
                <svg className="animate-spin h-8 w-8 text-rose-500 mb-4" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                <p className="text-white/50 animate-pulse font-medium tracking-wide">COOKING PROFILE...</p>
              </div>
            )}
          </div>
        ) : currentView === 'COACH' ? (
          <div className={`${IS_WEB_PLATFORM ? 'animate-slide-in-right-view' : 'native-coach-shell'} fixed inset-0 z-[100] bg-black`}>
            <Suspense fallback={null}>
              <RizzCoach
                key={profile?.id || 'guest_user'}
                userId={profile?.id || 'guest_user'}
                isOpen={true}
                onClose={handleBackNavigation}
                credits={usableCredits}
                onUpdateCredits={updateCredits}
                isPremium={profile?.is_premium || false}
                onGoPremium={handleCoachGoPremium}
                onCreditsExhausted={handleCreditsExhausted}
                onGenerationStarted={beginAndroidGeneration}
                onGenerationCompleted={recordCoachGeneration}
                onOpenWebMenu={IS_WEB_PLATFORM && onNavigateToPath ? handleCoachOpenWebMenu : undefined}
                onLoginRequired={handleCoachLoginRequired}
                shadowNotes={profile?.shadow_notes || ''}
                onUpdateShadowNotes={updateShadowNotes}
                customPersonas={customPersonas}
                onAddPersona={handleAddPersona}
                onEditPersona={handleEditPersona}
              />
              {showPersonaModal && (
                <div className="fixed inset-0 z-[200] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
                  <div className="bg-[#111] rounded-3xl p-6 w-full max-w-md border border-white/10 animate-scale-up relative">
                    <button onClick={() => setShowPersonaModal(false)} className="absolute top-4 right-4 text-white/50 hover:text-white pb-1 w-8 h-8 rounded-full border border-white/10 bg-white/5">✕</button>
                    <h2 className="text-xl font-bold text-white mb-4">{editingPersona ? 'Edit Persona' : 'New Persona'}</h2>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-white/50 uppercase tracking-widest mb-2">Persona Name</label>
                        <input
                          type="text"
                          maxLength={20}
                          value={personaName}
                          onChange={(e) => setPersonaName(e.target.value)}
                          placeholder="e.g. Tough Boss, Shy Nerd"
                          className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-sm focus:ring-2 focus:ring-rose-500/50 outline-none text-white placeholder:text-white/20"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-white/50 uppercase tracking-widest mb-2">Instructions / Rules</label>
                        <textarea
                          value={personaInstruction}
                          onChange={(e) => setPersonaInstruction(e.target.value)}
                          placeholder="e.g. You are a tough but fair boss. Be sarcastic but give good advice."
                          className="w-full h-32 bg-black/40 border border-white/10 rounded-xl p-3 text-sm focus:ring-2 focus:ring-rose-500/50 outline-none resize-none text-white placeholder:text-white/20"
                        />
                      </div>
                      <div className="flex gap-3 pt-2">
                        <button onClick={() => {
                          const name = personaName.trim();
                          const inst = personaInstruction.trim();
                          if (!name || !inst) { showToast("Name and instructions required", "error"); return; }
                          if (editingPersona) {
                            saveCustomPersonas(customPersonas.map(p => p.id === editingPersona.id ? { ...p, name, instruction: inst } : p));
                            showToast("Persona updated", "success");
                          } else {
                            saveCustomPersonas([...customPersonas, { id: generateUUID(), name, instruction: inst }]);
                            showToast("Persona created", "success");
                          }
                          setShowPersonaModal(false);
                        }} className="flex-1 bg-white text-black font-bold py-3 rounded-xl hover:bg-white/90 transition-all active:scale-95">Save</button>
                        {editingPersona && (
                          <button onClick={() => {
                            if (window.confirm("Delete this persona?")) {
                              saveCustomPersonas(customPersonas.filter(p => p.id !== editingPersona.id));
                              if (selectedVibe === `custom:${editingPersona.id}`) setSelectedVibe(null);
                              setShowPersonaModal(false);
                              showToast("Persona deleted", "info");
                            }
                          }} className="px-4 bg-rose-500/10 text-rose-500 font-bold py-3 rounded-xl hover:bg-rose-500/20 transition-all border border-rose-500/20 active:scale-95">Delete</button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Suspense>
          </div>
          ) : (
              <div className={`web-app-shell relative min-h-[100dvh] flex flex-col safe-top ${currentView === 'HOME' ? 'animate-fade-in' : 'animate-view-zoom-out'}`}>

              <div className="web-app-backdrop fixed inset-0 z-[-1] pointer-events-none overflow-hidden" />

              <Suspense fallback={null}>
                {showSavedModal && <SavedModal
                  isOpen
                  onClose={handleBackNavigation}
                  savedItems={savedItems}
                  onDelete={handleDeleteSaved}
                />}
              </Suspense>



              <div className="web-app-sticky-header">
              <nav className={`web-app-topbar ${IS_WEB_PLATFORM ? 'web-app-topbar-with-support' : ''}`}>
                <div className="web-app-topbar-leading">
                  {IS_WEB_PLATFORM && onNavigateToPath && (
                    <button onClick={() => setShowWebMenu(true)} aria-label="Open navigation menu" className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/70 transition-colors hover:bg-white/10 hover:text-white">
                      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" /></svg>
                    </button>
                  )}
                <button onClick={handleLogout} className="web-app-logout px-3 py-1.5 text-xs md:text-sm text-white/40 hover:text-white hover:bg-white/5 rounded-lg transition-all uppercase tracking-widest font-medium border border-transparent hover:border-white/10 flex items-center gap-2 active:scale-95">
                  <span className="text-lg">←</span> <span>Logout</span>
                </button>
                </div>

                <div className="web-app-topbar-actions">

                  <button onClick={handleOpenSaved} className="web-app-topbar-button p-2 md:px-4 md:py-2 bg-white/5 hover:bg-white/10 rounded-full flex items-center gap-1.5 transition-all border border-white/5 active:scale-95">
                    <span className="text-rose-500 text-base md:text-lg">♥</span>
                    <span className="hidden md:inline text-xs font-bold text-white">Saved</span>
                  </button>

                  {!profile?.is_premium && (
                    <button onClick={() => handleOpenPremium()} className="web-app-premium-button hidden md:flex px-4 py-2 bg-gradient-to-r from-yellow-600 to-yellow-400 text-black text-xs font-bold rounded-full items-center gap-1 hover:brightness-110 transition-all active:scale-95">
                      <span>👑</span> Go Premium
                    </button>
                  )}

                  <div
                    onClick={() => showToast(IS_WEB_PLATFORM ? "Web credits reset to 3 daily." : "Credits reset to 5 daily. Extra ad credits do not stack.", "info")}
                    className={`web-app-credits flex items-center gap-2 px-3 py-1.5 md:px-4 md:py-2 rounded-full border backdrop-blur-md cursor-pointer active:scale-95 transition-all ${profile?.is_premium ? 'bg-yellow-500/10 border-yellow-500/30' : 'bg-white/5 border-white/10'}`}
                  >
                    <span className={profile?.is_premium ? "text-yellow-400 text-lg" : "text-yellow-400 text-lg"}>
                      {profile?.is_premium ? '👑' : '⚡'}
                    </span>
                    <span className={`font-bold text-xs md:text-sm ${profile?.is_premium ? 'text-yellow-400' : 'text-white'}`}>
                      {profile?.is_premium ? 'Unlimited' : `${usableCredits} Credits`}
                    </span>
                  </div>
                </div>
              </nav>
              <div className="native-banner-slot" aria-hidden="true">
                <div className="native-banner-anchor">Advertisement</div>
              </div>
              </div>

              {IS_WEB_PLATFORM && (
                <a
                  href={WEB_PROMOTIONS[webPromotionIndex].href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`web-support-banner web-support-banner--${WEB_PROMOTIONS[webPromotionIndex].kind}`}
                  aria-label={WEB_PROMOTIONS[webPromotionIndex].ariaLabel}
                  onMouseEnter={() => setIsWebPromotionPaused(true)}
                  onMouseLeave={() => setIsWebPromotionPaused(false)}
                  onFocus={() => setIsWebPromotionPaused(true)}
                  onBlur={() => setIsWebPromotionPaused(false)}
                >
                  {WEB_PROMOTIONS[webPromotionIndex].logo ? (
                    <picture className="web-support-banner-logo" aria-hidden="true">
                      <source srcSet={WEB_PROMOTIONS[webPromotionIndex].logo} type="image/webp" />
                      <img src={WEB_PROMOTIONS[webPromotionIndex].logo} alt="" width="32" height="32" />
                    </picture>
                  ) : (
                    <span className="web-support-banner-icon" aria-hidden="true">{WEB_PROMOTIONS[webPromotionIndex].icon}</span>
                  )}
                  <span className="web-support-banner-copy">
                    <span className="web-support-banner-eyebrow">{WEB_PROMOTIONS[webPromotionIndex].eyebrow}</span>
                    <span className="web-support-banner-title">{WEB_PROMOTIONS[webPromotionIndex].title}</span>
                  </span>
                  <span className="web-support-banner-arrow" aria-hidden="true">↗</span>
                </a>
              )}

              <header className="web-app-heading text-center mb-6 md:mb-8">
                <div className="inline-block relative">
                  <h1 className="web-app-title text-5xl md:text-7xl font-black mb-2 tracking-tighter bg-gradient-to-r from-rose-400 via-amber-200 to-rose-400 bg-clip-text text-transparent pb-2 animate-text-shimmer">
                    Rizz Master
                  </h1>
                  {profile?.is_premium && <div className="absolute -top-4 -right-6 md:-right-8 rotate-12 bg-yellow-500 text-black font-bold text-[10px] md:text-xs px-2 py-1 rounded shadow-lg">PRO</div>}
                </div>
                <p className="web-app-subtitle text-white/60 text-sm md:text-xl font-light max-w-md mx-auto leading-relaxed">
                  Never send a boring text again.
                </p>
              </header>

              {/* Main Mode Selection */}
              <div className="web-app-tabs flex gap-3 mb-6 max-w-lg mx-auto w-full select-none">
                <button onClick={() => { setMode(InputMode.CHAT); if (textareaRef.current) textareaRef.current.value = ''; setImage(null); setResult(null); setInputError(null); }} className={`flex-1 py-3.5 rounded-2xl font-medium text-[13px] md:text-base transition-all duration-300 ${mode === InputMode.CHAT ? 'rizz-gradient text-white shadow-lg shadow-rose-500/20 shadow-purple-500/20' : 'bg-white/5 border border-white/10 text-white/60 hover:text-white hover:bg-white/10'}`}>Chat Reply</button>
                <button onClick={() => { setMode(InputMode.BIO); if (textareaRef.current) textareaRef.current.value = ''; setImage(null); setResult(null); setInputError(null); }} className={`flex-1 py-3.5 rounded-2xl font-medium text-[13px] md:text-base transition-all duration-300 ${mode === InputMode.BIO ? 'rizz-gradient text-white shadow-lg shadow-rose-500/20 shadow-purple-500/20' : 'bg-white/5 border border-white/10 text-white/60 hover:text-white hover:bg-white/10'}`}>Profile Bio</button>
                <button onClick={() => { handleViewNavigation('COACH'); }} className="flex-1 py-3.5 rounded-2xl font-medium text-[13px] md:text-base transition-all duration-300 bg-white/5 border border-white/10 text-white/60 hover:text-white hover:bg-white/10 flex items-center justify-center gap-1.5">Rizz AI</button>
              </div>

              <div className="web-app-workspace grid grid-cols-1 lg:grid-cols-2 gap-6 md:gap-8 items-start">
                <section className="web-app-panel web-app-input-panel glass rounded-3xl p-5 md:p-6 border border-white/10 lg:sticky lg:top-8 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto custom-scrollbar">
                  <div className="mb-4">
                    <div className="flex justify-between items-center mb-2">
                      <label className="block text-xs font-bold text-white/50 uppercase tracking-widest">
                        {mode === InputMode.CHAT ? 'The Context' : 'About You'}
                      </label>
                      <div className="flex items-center gap-3">
                        <button onClick={() => { if (textareaRef.current) textareaRef.current.value = ''; }} className="text-xs text-white/30 hover:text-white">Clear</button>
                      </div>
                    </div>
                    <textarea
                      ref={textareaRef}
                      defaultValue=""
                      onChange={() => { if (inputError) setInputError(null); }}
                      placeholder={mode === InputMode.CHAT ? "Paste chat. Get Rizz." : "Hobbies, job, vibes..."}
                      onFocus={() => { void import('./services/rizzService').catch(() => {}); }}
                      className="web-app-textarea w-full h-32 md:h-40 bg-black/40 border border-white/10 rounded-2xl p-4 text-sm md:text-base focus:ring-2 focus:ring-rose-500/50 focus:outline-none resize-none transition-all placeholder:text-white/20"
                      style={{ fontSize: '16px' }}
                    />
                  </div>

                  <div className="mb-6">
                    <label className="block text-xs font-bold text-white/50 uppercase tracking-widest mb-3">
                      Select Vibe (Optional)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(mode === InputMode.CHAT ? VIBES_CHAT : VIBES_BIO).map((vibe) => (
                        <button
                          key={vibe.label}
                          onClick={() => handleVibeClick(vibe)}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all active:scale-95 flex items-center gap-1.5 ${selectedVibe === vibe.label
                            ? 'bg-rose-500/20 border-rose-500 text-rose-300'
                            : vibe.isPro && !profile?.is_premium
                              ? 'bg-white/5 border-yellow-500/30 text-white/40 hover:bg-white/10'
                              : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white'
                            }`}
                        >
                          {vibe.label}
                          {vibe.isPro && !profile?.is_premium && <span className="text-[10px]">🔒</span>}
                          {vibe.isPro && profile?.is_premium && selectedVibe !== vibe.label && <span className="text-[10px] text-yellow-500">👑</span>}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mb-6">
                    <label className="block text-xs font-bold text-white/50 uppercase tracking-widest mb-3">
                      Response Length
                    </label>
                    <div className="web-app-segmented flex p-0.5 bg-white/5 rounded-xl border border-white/10 select-none w-fit">
                      <button
                        onClick={() => setResponseLength('short')}
                        className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all min-w-[80px] ${responseLength === 'short' ? 'bg-rose-500 text-white shadow-lg' : 'text-white/40 hover:text-white/60'}`}
                      >
                        SHORT
                      </button>
                      <button
                        onClick={() => setResponseLength('medium')}
                        className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all min-w-[80px] ${responseLength === 'medium' ? 'bg-rose-500 text-white shadow-lg' : 'text-white/40 hover:text-white/60'}`}
                      >
                        MEDIUM
                      </button>
                      <button
                        onClick={() => setResponseLength('long')}
                        className={`px-4 py-1.5 rounded-lg text-[10px] font-black transition-all min-w-[80px] ${responseLength === 'long' ? 'bg-rose-500 text-white shadow-lg' : 'text-white/40 hover:text-white/60'}`}
                      >
                        LONG
                      </button>
                    </div>
                  </div>

                  {mode === InputMode.CHAT && (
                    <div className="mb-4 md:mb-6">
                      <div className="grid grid-cols-2 gap-3 mb-3">
                        <button
                          onClick={handleCameraCapture}
                          className="web-app-media-button flex items-center justify-center gap-2 py-3 bg-white/5 border border-white/10 rounded-2xl hover:bg-white/10 transition-all active:scale-[0.98]"
                        >
                          <span className="text-xl">📸</span>
                          <span className="text-sm font-bold text-white/80">Camera</span>
                        </button>
                        <button
                          onClick={handleGalleryCapture}
                          className="web-app-media-button flex items-center justify-center gap-2 py-3 bg-white/5 border border-white/10 rounded-2xl hover:bg-white/10 transition-all active:scale-[0.98]"
                        >
                          <span className="text-xl">🖼️</span>
                          <span className="text-sm font-bold text-white/80">Gallery</span>
                        </button>
                      </div>

                      {image && (
                        <div
                          className="group border-2 border-dashed border-white/10 rounded-2xl transition-all p-2 relative"
                        >
                          <img src={image} alt="Preview" className="w-full max-h-48 object-contain rounded-lg mx-auto" />
                          <button onClick={(e) => { e.stopPropagation(); setImage(null); }} className="absolute top-2 right-2 bg-black/80 text-white rounded-full w-8 h-8 flex items-center justify-center text-sm border border-white/20">✕</button>
                        </div>
                      )}
                      <input type="file" accept="image/*" className="hidden" ref={fileInputRef} onChange={handleImageUpload} />
                    </div>
                  )}

                  {inputError && (
                    <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 rounded-xl flex items-center justify-center gap-2 animate-pulse">
                      <span className="text-lg">⚠️</span>
                      <p className="text-sm text-red-200 font-medium">{inputError}</p>
                    </div>
                  )}

                  {(profile?.is_premium || usableCredits > 0) ? (
                    <button
                      onClick={() => handleGenerate(textareaRef.current?.value || '')}
                      disabled={loading}
                      className={`web-app-generate-button w-full py-3.5 md:py-4 rounded-2xl font-bold text-base md:text-lg shadow-xl hover:opacity-90 active:scale-[0.98] transition-all disabled:opacity-30 disabled:cursor-not-allowed ${profile?.is_premium
                        ? "bg-gradient-to-r from-yellow-500 to-amber-600 text-black"
                        : "rizz-gradient text-white"
                        }`}
                    >
                      {loading ? (
                        <span className="flex items-center justify-center gap-2 animate-pulse">
                          <svg className={`animate-spin h-5 w-5 ${profile?.is_premium ? 'text-black' : 'text-white'}`} viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                          <LoadingMessage />
                        </span>
                      ) : (
                        profile?.is_premium ? "Get Rizz (VIP)" : `Get Rizz (${(mode === InputMode.CHAT && image) ? 2 : 1} ⚡)`
                      )}
                    </button>
                  ) : (
                    <div className={`grid gap-2 ${IS_WEB_PLATFORM ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      <button onClick={() => handleOpenPremium()} className="w-full min-h-[58px] bg-gradient-to-r from-yellow-500 to-amber-600 text-black px-2 py-3 rounded-2xl font-bold text-sm md:text-base shadow-xl hover:brightness-110 active:scale-[0.98] transition-all flex flex-col items-center justify-center animate-pulse">
                        <span>Go Premium</span>
                        <span className="text-[10px] uppercase tracking-wide opacity-70">Unlimited access</span>
                      </button>
                      {!IS_WEB_PLATFORM && !profile?.is_premium && (
                        <button
                          type="button"
                          onClick={() => handleWatchRewardedAd(mode === InputMode.CHAT && image ? 2 : 1)}
                          disabled={isRewardedAdLoading}
                          className="w-full min-h-[58px] rounded-2xl border border-amber-300/30 bg-amber-300/10 px-2 py-3 text-xs font-bold text-amber-200 transition hover:bg-amber-300/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 flex flex-col items-center justify-center"
                        >
                          <span>{isRewardedAdLoading ? (rewardedAdStatus === 'pending' || rewardedAdStatus === 'checking' ? 'Checking reward...' : 'Opening ad...') : rewardedAdStatus === 'pending' ? 'Check reward' : 'Watch an ad'}</span>
                          <span className="text-[10px] uppercase tracking-wide text-amber-200/70">+5 credits</span>
                        </button>
                      )}
                    </div>
                  )}
                  {!profile?.is_premium && (
                    <p
                      onClick={() => showToast(IS_WEB_PLATFORM ? "Web credits reset to 3 daily." : "Credits reset to 5 daily. Extra ad credits do not stack.", "info")}
                      className="web-app-credit-note text-center text-[10px] md:text-xs text-white/30 mt-3 md:mt-4 cursor-pointer hover:text-white transition-colors"
                    >
                      {usableCredits} daily credits remaining. <span className="text-yellow-500/80 cursor-pointer hover:underline" onClick={(e) => { e.stopPropagation(); handleOpenPremium(); }}>Upgrade.</span>
                    </p>
                  )}
                </section>

                <section className="web-app-results-panel flex flex-col gap-4 md:gap-6 min-h-[300px]">
                  {!result && !loading && (
                    <div className="web-app-empty-state h-full flex flex-col items-center justify-center text-white/20 py-6 px-4 text-center border-2 border-dashed border-white/5 rounded-3xl bg-white/[0.02] select-none">
                      <span className="text-5xl md:text-6xl mb-4 grayscale opacity-50">✨</span>
                      <p className="text-sm md:text-xl font-medium max-w-[200px] md:max-w-none mx-auto">Results will appear here.</p>
                    </div>
                  )}

                  {result && 'tease' in result && (
                    <>
                      <div className="web-app-result-card glass rounded-3xl p-5 md:p-6 border border-white/10 animate-fade-in-up">
                        <div className="flex justify-between items-center mb-3">
                          <h3 className="text-xs font-bold uppercase tracking-widest text-white/40">Analysis</h3>
                          <span className="text-2xl md:text-3xl font-black text-white">{result.loveScore}%</span>
                        </div>
                        <div className="mb-4">
                          <div className="text-xl md:text-2xl font-black text-rose-500 uppercase italic leading-none">{result.potentialStatus}</div>
                        </div>
                        <div className="relative h-3 md:h-4 bg-black/40 rounded-full overflow-hidden border border-white/5">
                          <div className="absolute top-0 left-0 h-full rizz-gradient transition-all duration-1000 ease-out" style={{ width: `${result.loveScore}%` }}></div>
                        </div>
                        {result.analysis && <p className="mt-4 text-xs md:text-sm text-white/60 leading-relaxed border-t border-white/5 pt-3">{result.analysis}</p>}
                      </div>

                      <div className="grid gap-3 md:gap-4 pb-6">
                        <RizzCard label="Tease" content={result.tease} icon="😏" color="from-purple-500 to-indigo-500" isSaved={isSaved(result.tease)} type="tease" onSave={handleSaveWrapper} onReport={handleReport} delay={0.1} enableSharing={RIZZ_SHARING_ENABLED} onCardOpenChange={setShowRizzShareCard} />
                        <RizzCard label="Smooth" content={result.smooth} icon="🪄" color="from-blue-500 to-cyan-500" isSaved={isSaved(result.smooth)} type="smooth" onSave={handleSaveWrapper} onReport={handleReport} delay={0.2} enableSharing={RIZZ_SHARING_ENABLED} onCardOpenChange={setShowRizzShareCard} />
                        <RizzCard label="Chaotic" content={result.chaotic} icon="🤡" color="from-orange-500 to-red-500" isSaved={isSaved(result.chaotic)} type="chaotic" onSave={handleSaveWrapper} onReport={handleReport} delay={0.3} enableSharing={RIZZ_SHARING_ENABLED} onCardOpenChange={setShowRizzShareCard} />
                      </div>
                    </>
                  )}

                  {result && 'bio' in result && (
                    <div className="web-app-result-card glass rounded-3xl p-6 md:p-8 border border-white/10 animate-fade-in-up pb-6">
                      <div className="flex items-center gap-2 mb-4 md:mb-6">
                        <span className="text-2xl">📝</span>
                        <h3 className="text-xs md:text-sm font-semibold uppercase tracking-widest text-white/60">Bio Result</h3>
                        <div className="ml-auto flex gap-2">
                          <button onClick={() => { NativeBridge.copyToClipboard(result.bio); showToast('Bio copied!', 'success'); }} className="p-2 rounded-full hover:bg-white/10 transition-all text-white/50 hover:text-white"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" /></svg></button>
                          <button onClick={() => toggleSave(result.bio, 'bio')} className={`p-2 rounded-full hover:bg-white/10 transition-all ${isSaved(result.bio) ? 'text-rose-500' : 'text-white/50 hover:text-rose-400'}`}><svg className="w-5 h-5" fill={isSaved(result.bio) ? "currentColor" : "none"} stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" /></svg></button>
                        </div>
                      </div>
                      <p className="text-lg md:text-xl leading-relaxed font-medium mb-6 md:mb-8 text-white">{result.bio}</p>
                      <div className="p-4 bg-white/5 rounded-2xl border border-white/5 mb-4"><h4 className="text-[10px] uppercase font-bold text-rose-400 mb-1">Why it works</h4><p className="text-xs md:text-sm text-white/60">{result.analysis}</p></div>
                      <button onClick={() => { NativeBridge.copyToClipboard(result.bio); showToast('Bio copied!', 'success'); }} className="w-full py-3 border border-white/20 rounded-xl hover:bg-white/5 transition-colors text-sm font-medium flex items-center justify-center gap-2"><span>📋</span> Copy Bio</button>
                    </div>
                  )}
                </section>
              </div>

              {IS_WEB_PLATFORM && (
                <WebHomeGuide
                  onPremium={handleOpenPremium}
                  isPremium={profile.is_premium}
                  onReturnToTool={() => {
                    textareaRef.current?.scrollIntoView({ block: 'center' });
                    textareaRef.current?.focus({ preventScroll: true });
                  }}
                />
              )}
              <Footer
                className="web-app-footer mt-2 md:mt-4"
                onNavigate={handleViewNavigation}
                onWebNavigate={IS_WEB_PLATFORM ? onNavigateToPath : undefined}
                onOpenPrivacyOptions={!IS_WEB_PLATFORM && privacyOptionsRequired ? handleOpenPrivacyOptions : undefined}
              />
            </div>
          )}
      </div>
    </div>
  );
}

// Wrap AppContent with Provider
const App: React.FC<AppProps> = ({ onNavigateToPath }) => {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <Suspense fallback={<div className="min-h-screen bg-black" />}>
          <AppContent onNavigateToPath={onNavigateToPath} />
        </Suspense>
      </ToastProvider>
    </ErrorBoundary>
  );
};

export default App;
