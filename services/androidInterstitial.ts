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
  let presentation: { onShown: () => void; shown: boolean } | null = null;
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
  const finish = (failed: boolean) => {
    if (!presentation) return;
    if (failed) recordAdEvent('interstitial.show-failed');
    else confirmShown(); // A dismissal also confirms that the SDK displayed it.
    presentation = null;
    clearTimeout(returnTimer);
    interactiveSince = null;
    refresh();
  };
  const checkDismissal = async () => {
    const attempt = presentation;
    if (stopped || !attempt?.shown) return;
    const interactive = foreground && !document.hidden &&
      await SimpleAds.isAdHostInteractive().catch(() => false);
    if (stopped || presentation !== attempt) return;
    if (foreground && interactive) {
      interactiveSince ??= Date.now();
      if (Date.now() - interactiveSince >= HOST_RETURN_GRACE_MS) {
        recordAdEvent('interstitial.recovered-missing-dismissal');
        finish(false);
        return;
      }
    } else {
      interactiveSince = null;
    }
    returnTimer = setTimeout(() => { void checkDismissal(); }, 1000);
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
      if (SimpleAds.state.presentationRecovery) {
        returnTimer = setTimeout(() => { void checkDismissal(); }, 1000);
      }
    })),
    observe(AdMob.addListener(InterstitialAdPluginEvents.Dismissed, () => finish(false))),
    observe(AdMob.addListener(InterstitialAdPluginEvents.FailedToShow, () => finish(true))),
    observe(AdMob.addListener(RewardAdPluginEvents.Dismissed, () => { skipGenerationAfterReward = true; })),
  ]).then(() => { listenersReady = true; refresh(); }).catch(() => {
    recordAdEvent('interstitial.listener-failed');
  });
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
        return;
      }
      const now = Date.now();
      if (!onShown || !ready() || presentation || AdMobService.isRewardVideoShowing ||
          !cached || cached.expiresAt <= now) return;

      const { adUnitId } = cached;
      cached = null;
      const attempt = { onShown, shown: false };
      presentation = attempt;
      void AdMob.showInterstitial({ adId: adUnitId }).catch(() => {
        if (presentation === attempt && !attempt.shown) finish(true);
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
