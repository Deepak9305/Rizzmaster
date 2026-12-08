import { AdMob, InterstitialAdPluginEvents, RewardAdPluginEvents } from '@capacitor-community/admob';
import type { PluginListenerHandle } from '@capacitor/core';
import { recordAdEvent } from './adDiagnostics';
import { AdMobService } from './admobService';
import { observeBannerForeground } from './bannerLifecycle';
import { SimpleAds } from './simpleAds';

const CACHE_MS = 55 * 60_000;
const RETRY_MS = 30_000;
const HOST_RETURN_GRACE_MS = 5000;

/** Owns one native interstitial. SDK callbacks alone advance the schedule. */
export function startAndroidInterstitial(adId: string, canPreload: () => boolean) {
  let stopped = false;
  let foreground = false;
  let listenersReady = false;
  let loading = false;
  let cached: { adUnitId: string; expiresAt: number } | null = null;
  let consentRevision = 0;
  let retryAt = 0;
  let skipGenerationAfterReward = false;
  let presentation: { onShown: () => void; shown: boolean; acknowledged: boolean } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let interactiveSince: number | null = null;
  const handles = new Set<PluginListenerHandle>();

  const ready = () => !stopped && foreground && !document.hidden && AdMobService.initialized &&
    AdMobService.canRequestAds && !AdMobService.privacyOptionsInProgress;

  const refresh = () => {
    clearTimeout(timer);
    if (!listenersReady || !ready() || !canPreload() || loading || presentation || AdMobService.isRewardVideoShowing) return;
    const now = Date.now();
    const nextLoad = cached?.expiresAt ?? retryAt;
    if (nextLoad > now) {
      timer = setTimeout(refresh, nextLoad - now);
      return;
    }
    cached = null;
    loading = true;
    const revision = consentRevision;
    recordAdEvent('interstitial.request');
    void AdMob.prepareInterstitial({ adId }).then(({ adUnitId }) => {
      if (stopped || revision !== consentRevision) return;
      cached = { adUnitId, expiresAt: Date.now() + CACHE_MS };
      recordAdEvent('interstitial.loaded');
    }).catch(() => {
      retryAt = Date.now() + RETRY_MS;
      recordAdEvent('interstitial.load-failed');
    }).finally(() => {
      loading = false;
      refresh();
    });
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
    clearTimeout(returnTimer);
    returnTimer = undefined;
    interactiveSince = null;
    refresh();
  };
  const scheduleHostCheck = () => {
    if (returnTimer !== undefined || !SimpleAds.state.presentationRecovery) return;
    returnTimer = setTimeout(() => {
      returnTimer = undefined;
      void checkPresentation();
    }, 1000);
  };
  const checkPresentation = async () => {
    const attempt = presentation;
    if (stopped || !attempt || (!attempt.shown && !attempt.acknowledged)) return;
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
    observe(AdMob.addListener(InterstitialAdPluginEvents.Showed, () => {
      if (!presentation || presentation.shown) return;
      confirmShown();
      interactiveSince = null;
      scheduleHostCheck();
    })),
    observe(AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => finish(false))),
    observe(AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, error => finish(true, error?.code))),
    observe(AdMob.addListener(RewardAdPluginEvents.Dismissed, () => { skipGenerationAfterReward = true; })),
  ]).then(() => { listenersReady = true; refresh(); }).catch(() => {
    recordAdEvent('interstitial.listener-failed');
  });
  // On Android the stock plugin emits this event from its paid callback.
  // It is useful for diagnosis, but is not a count of all SDK impressions.
  void observe(AdMob.addListener(InterstitialAdPluginEvents.AdImpression, () => {
    if (!stopped) recordAdEvent('interstitial.paid-event');
  })).catch(() => recordAdEvent('interstitial.paid-listener-failed'));
  const stopForeground = observeBannerForeground(active => {
    foreground = active;
    if (!active) interactiveSince = null;
    refresh();
  });
  const stopReadiness = AdMobService.subscribeReadiness(() => {
    if (!AdMobService.canRequestAds || AdMobService.privacyOptionsInProgress) {
      ++consentRevision;
      cached = null;
    }
    refresh();
  });

  return {
    refresh,
    isPresenting: () => presentation !== null,
    onGenerationCompleted(onShown?: () => void) {
      if (skipGenerationAfterReward) {
        skipGenerationAfterReward = false;
        if (onShown) recordAdEvent('interstitial.skipped', 'after-reward');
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
        return;
      }

      const { adUnitId } = cached;
      cached = null;
      const attempt = { onShown, shown: false, acknowledged: false };
      presentation = attempt;
      recordAdEvent('interstitial.show-attempt');
      void AdMob.showInterstitial({ adId: adUnitId }).then(() => {
        if (stopped || presentation !== attempt) return;
        attempt.acknowledged = true;
        scheduleHostCheck();
      }).catch(error => {
        if (!stopped && presentation === attempt && !attempt.shown) finish(true, error?.code);
      });
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(returnTimer);
      stopForeground();
      stopReadiness();
      for (const handle of handles) void handle.remove().catch(() => {});
    },
  };
}
