import { AdMob, InterstitialAdPluginEvents, RewardAdPluginEvents } from '@capacitor-community/admob';
import type { PluginListenerHandle } from '@capacitor/core';
import { recordAdEvent } from './adDiagnostics';
import { AdMobService } from './admobService';
import { observeBannerForeground } from './bannerLifecycle';
import { SimpleAds } from './simpleAds';

const CACHE_MS = 55 * 60_000;
const RETRY_MS = 30_000;
const LOAD_TIMEOUT_MS = 90_000;
const HOST_RETURN_GRACE_MS = 5000;
const HOST_FOCUS_RECHECK_MS = 80;

/** Owns one native interstitial. SDK callbacks alone advance the schedule. */
export function startAndroidInterstitial(adId: string, canPreload: () => boolean, onPresenting?: (active: boolean) => void) {
  let stopped = false;
  let foreground = false;
  let listenersReady = false;
  let loading: { revision: number } | null = null;
  let pendingBreak: { check: () => Promise<void>; cancel: () => void } | undefined;
  let allowLoadEvents = true;
  let loadTimer: ReturnType<typeof setTimeout> | undefined;
  let cached: { adUnitId: string; expiresAt: number } | null = null;
  let consentRevision = 0;
  let retryAt = 0;
  let skipGenerationAfterReward = false;
  let presentation: { onShown: () => void; shown: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let interactiveSince: number | null = null;
  const handles = new Set<PluginListenerHandle>();

  const ready = () => !stopped && foreground && !document.hidden && AdMobService.initialized &&
    AdMobService.canRequestAds && !AdMobService.privacyOptionsInProgress;

  const refresh = () => {
    clearTimeout(timer);
    if (!listenersReady || !ready() || loading || presentation || skipGenerationAfterReward ||
        AdMobService.isRewardVideoShowing || !canPreload()) return;
    const now = Date.now();
    if (cached && cached.expiresAt > now) return;
    if (cached) {
      recordAdEvent('interstitial.cache-expired');
      cached = null;
    }
    if (retryAt > now) {
      timer = setTimeout(refresh, retryAt - now);
      return;
    }
    const request = { revision: consentRevision };
    loading = request;
    recordAdEvent('interstitial.request');
    loadTimer = setTimeout(() => {
      if (loading !== request || stopped) return;
      if (SimpleAds.state.interstitialLoadFencing) {
        // The upgraded bridge rejects superseded native callbacks before they
        // can overwrite the replacement cache.
        settleLoad(request, undefined, 'timeout');
      } else {
        // Old APKs share one native cache by ad ID. Wait for the original load
        // to settle rather than starting a second request that can race it.
        recordAdEvent('interstitial.load-pending', 'legacy-bridge');
      }
    }, LOAD_TIMEOUT_MS);
    void AdMob.prepareInterstitial({ adId }).then(({ adUnitId }) => {
      settleLoad(request, adUnitId);
    }, error => settleLoad(request, undefined, error?.code));
  };

  // The Android plugin sends both a bridge result and an SDK event. Either
  // can finish an outstanding load. Late promise results belong to their original request.
  const settleLoad = (request: typeof loading, adUnitId?: string, code?: number | string) => {
    if (stopped || !request || request !== loading) return;
    clearTimeout(loadTimer);
    loading = null;
    // Events carry no request ID. After an abandoned request, only use
    // request-specific bridge results so a late event cannot settle its replacement.
    if (code === 'timeout' || request.revision !== consentRevision) allowLoadEvents = false;
    if (request.revision !== consentRevision) {
      recordAdEvent('interstitial.discarded-consent');
    } else if (adUnitId) {
      cached = { adUnitId, expiresAt: Date.now() + CACHE_MS };
      recordAdEvent('interstitial.loaded');
    } else {
      retryAt = Date.now() + RETRY_MS;
      recordAdEvent('interstitial.load-failed', code);
    }
    refresh();
    void pendingBreak?.check();
  };

  const confirmShown = () => {
    if (!presentation || presentation.shown) return;
    presentation.shown = true;
    recordAdEvent('interstitial.shown');
    presentation.onShown();
  };
  const finish = (failed: boolean, code?: number | string) => {
    if (!presentation) return;
    if (failed) recordAdEvent('interstitial.show-failed', code);
    else confirmShown(); // A dismissal also confirms that the SDK displayed it.
    presentation = null;
    onPresenting?.(false);
    clearTimeout(returnTimer);
    returnTimer = undefined;
    interactiveSince = null;
    refresh();
  };
  const scheduleHostCheck = () => {
    if (returnTimer !== undefined || !SimpleAds.state.presentationRecovery || !foreground) return;
    returnTimer = setTimeout(() => {
      returnTimer = undefined;
      void checkPresentation();
    }, 1000);
  };
  const checkPresentation = async () => {
    const attempt = presentation;
    if (stopped || !attempt) return;
    const interactive = foreground && !document.hidden &&
      await SimpleAds.isAdHostInteractive().catch(() => false);
    if (stopped || presentation !== attempt) return;
    if (foreground && !document.hidden && interactive) {
      interactiveSince ??= Date.now();
      if (Date.now() - interactiveSince >= HOST_RETURN_GRACE_MS) {
        if (attempt.shown) {
          recordAdEvent('interstitial.recovered-missing-dismissal');
          finish(false);
        } else {
          // An accepted bridge call alone does not confirm that an ad was displayed.
          finish(true, 'no-show-callback');
        }
        return;
      }
    } else {
      interactiveSince = null;
    }
    scheduleHostCheck();
  };
  const observe = async (registration: Promise<PluginListenerHandle>) => {
    const handle = await registration;
    if (stopped) await handle.remove();
    else handles.add(handle);
  };
  void Promise.all([
    observe(AdMob.addListener(InterstitialAdPluginEvents.Loaded, info => {
      if (allowLoadEvents && info?.adUnitId === adId) settleLoad(loading, info.adUnitId);
    })),
    observe(AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, error => {
      // The plugin also emits FailedToLoad for a show with no native cache.
      if (Number(error?.code) === -1) {
        if (presentation && !presentation.shown) finish(true, 'missing-native-cache');
        return;
      }
      if (allowLoadEvents) settleLoad(loading, undefined, error?.code);
    })),
    observe(AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
      if (!presentation || presentation.shown) return;
      confirmShown();
      interactiveSince = null;
      scheduleHostCheck();
    })),
    observe(AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => finish(false))),
    observe(AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, error => finish(true, error?.code))),
    observe(AdMob.addListener(RewardAdPluginEvents.Dismissed, () => {
      pendingBreak?.cancel();
      skipGenerationAfterReward = true;
    })),
  ]).then(() => { listenersReady = true; refresh(); }).catch(() => {
    recordAdEvent('interstitial.listener-failed');
  });
  // On Android the stock plugin emits this event from its paid callback.
  // It is useful for diagnosis, but is not a count of all SDK impressions.
  void observe(AdMob.addListener(InterstitialAdPluginEvents.AdImpression, info => {
    if (!stopped) recordAdEvent('interstitial.paid-event', info?.networkName);
  })).catch(() => recordAdEvent('interstitial.paid-listener-failed'));
  // The app's upgraded bridge forwards the actual SDK impression separately.
  // Old APKs simply never emit this event.
  void observe(AdMob.addListener('interstitialAdSdkImpression' as any, () => {
    if (!stopped) recordAdEvent('interstitial.impression');
  })).catch(() => {});
  const stopForeground = observeBannerForeground(active => {
    foreground = active;
    if (!active) {
      interactiveSince = null;
      pendingBreak?.cancel();
    }
    else if (presentation) scheduleHostCheck();
    refresh();
  });
  const stopReadiness = AdMobService.subscribeReadiness(() => {
    if (!AdMobService.canRequestAds || AdMobService.privacyOptionsInProgress) {
      ++consentRevision;
      cached = null;
      pendingBreak?.cancel();
    }
    refresh();
  });

  return {
    refresh,
    isPresenting: () => presentation !== null,
    // A visible WebView can precede Android window focus. Keep the creative
    // cached until the host is ready, within React's original response window.
    watchPendingAd(wake: () => void) {
      if (!ready() || skipGenerationAfterReward || presentation || AdMobService.isRewardVideoShowing) return;
      if (!loading && (!cached || !SimpleAds.state.presentationRecovery)) return;
      pendingBreak?.cancel();
      let focusTimer: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => {
        clearTimeout(focusTimer);
        if (pendingBreak === wait) pendingBreak = undefined;
      };
      const check = async () => {
        if (pendingBreak !== wait || loading || !ready()) return;
        if (cached && SimpleAds.state.presentationRecovery) {
          const interactive = await SimpleAds.isAdHostInteractive().catch(() => false);
          if (pendingBreak !== wait || !ready()) return;
          if (!interactive) {
            focusTimer = setTimeout(check, HOST_FOCUS_RECHECK_MS);
            return;
          }
        }
        cancel();
        wake();
      };
      const wait = { check, cancel };
      pendingBreak = wait;
      if (!loading) void check();
      return cancel;
    },
    onGenerationCompleted(onShown?: () => void) {
      if (skipGenerationAfterReward) {
        skipGenerationAfterReward = false;
        if (onShown) recordAdEvent('interstitial.skipped', 'after-reward');
        refresh();
        return;
      }
      if (!onShown) return;
      const now = Date.now();
      if (!ready() || presentation || AdMobService.isRewardVideoShowing) {
        recordAdEvent('interstitial.skipped', 'unavailable');
        return;
      }
      if (!cached || cached.expiresAt <= now) {
        recordAdEvent('interstitial.skipped', 'no-ready-ad');
        refresh();
        return;
      }

      const { adUnitId } = cached;
      cached = null;
      const attempt = { onShown, shown: false };
      presentation = attempt;
      onPresenting?.(true);
      recordAdEvent('interstitial.show-attempt');
      // Start even when the bridge loses both the acknowledgement and show event.
      scheduleHostCheck();
      void AdMob.showInterstitial({ adId: adUnitId }).catch(error => {
        if (!stopped && presentation === attempt && !attempt.shown) {
          if (error?.code === 'AD_EXPIRED') recordAdEvent('interstitial.cache-expired', 'native');
          finish(true, error?.code);
        }
      });
    },
    stop() {
      stopped = true;
      pendingBreak?.cancel();
      clearTimeout(timer);
      clearTimeout(loadTimer);
      clearTimeout(returnTimer);
      stopForeground();
      stopReadiness();
      for (const handle of handles) void handle.remove().catch(() => {});
    },
  };
}
