import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { AdMob, RewardAdPluginEvents } from '@capacitor-community/admob';
import { observeBannerForeground } from './bannerLifecycle';
import { getAdDeliveryDiagnostics, recordAdEvent } from './adDiagnostics';

export const usesSimpleAds = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AdsStartup');
export type AdsState = {
    canRequestAds: boolean;
    sdkReady: boolean;
    privacyOptionsRequired: boolean;
    busy: boolean;
    formOpen: boolean;
    presentationRecovery?: boolean;
    interstitialLoadFencing?: boolean;
    fullscreenSdkImpressions?: boolean;
    rewardPresentationRecovery?: boolean;
    bannerSizing?: boolean;
    mediationAdapters?: Record<string, { ready: boolean; latencyMs: number }>;
    error?: string;
};
export type RewardResult = { earned: boolean; reason?: 'busy' | 'offline' | 'not-ready' | 'cancelled' | 'load-failed' | 'retry-wait' | 'load-pending' | 'show-failed' | 'show-pending' | 'closed-without-reward'; retryAfterSeconds?: number };
export const rewardFailureMessage = (result: RewardResult): string => {
    switch (result.reason) {
        case 'busy': return 'The previous ad session is still closing. Please wait a moment.';
        case 'offline': return 'You are offline. Reconnect to load an ad.';
        case 'not-ready': return 'Ads are still getting ready. Please try again shortly.';
        case 'load-pending': return 'The ad is still loading. Please wait a moment.';
        case 'retry-wait': return `No ad is available yet. Please try again in ${result.retryAfterSeconds || 60} seconds.`;
        case 'show-pending': return 'The ad is still opening. Please wait before trying again.';
        case 'show-failed': return 'The ad could not open. Please try again.';
        case 'closed-without-reward': return 'The ad ended without confirming a reward. Any delayed earned reward will still be added.';
        default: return 'The ad could not load right now. Please try again shortly.';
    }
};
const Startup = registerPlugin<{
    start(): Promise<AdsState>; getState(): Promise<AdsState>; showPrivacyOptions(): Promise<AdsState>;
    getPresentationState(): Promise<{ hostInteractive: boolean }>;
    addListener(event: 'stateChanged', callback: (state: AdsState) => void): Promise<PluginListenerHandle>;
}>('AdsStartup');

export async function bounded<T>(label: string, work: Promise<T>, ms = 10000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms); })]); }
    finally { if (timer) clearTimeout(timer); }
}

const RETRY_MS = 60000;
const CACHE_MS = 55 * 60000;

/** One readiness/lifecycle source, one native load, and one explicit reward presentation. */
export const SimpleAds = {
    state: { canRequestAds: false, sdkReady: false, privacyOptionsRequired: false, busy: false, formOpen: false } as AdsState,
    active: false, online: true, started: false,
    listeners: new Set<() => void>(),
    runtimeStop: null as (() => void) | null,
    startupTask: null as Promise<boolean> | null,
    startupRetryAt: 0,
    timer: null as ReturnType<typeof setTimeout> | null,
    rewardAdId: '', eligible: null as (() => boolean) | null,
    loadTask: null as Promise<boolean> | null,
    rewardLoad: null as { adId: string; resolve: () => void; reject: (error: unknown) => void } | null,
    requireRewardLoadResult: false,
    loadRetryAt: 0, rewardVideoPreparedAt: 0, cachedAdId: '',
    rewardVideoRequestCount: 0, generation: 0, actionVersion: 0,
    isRewardVideoShowing: false, rewardVideoDisplayStarted: false,
    REWARDED_STALE_AFTER_MS: CACHE_MS,
    get initialized() { return this.state.sdkReady; },
    get canRequestAds() { return this.state.canRequestAds; },
    get privacyOptionsInProgress() { return this.state.formOpen; },
    get rewardVideoPreparing() { return this.loadTask !== null; },
    get rewardVideoReady() { return this.hasFreshRewardVideo(); },
    withNativeTimeout: bounded,
    async isAdHostInteractive() {
        return (await bounded('Ad presentation state', Startup.getPresentationState(), 2500)).hostInteractive === true;
    },
    isPrivacyOptionsRequired() { return this.state.privacyOptionsRequired; },
    subscribeReadiness(callback: () => void) { this.listeners.add(callback); return () => { this.listeners.delete(callback); }; },
    notify() { for (const callback of this.listeners) { try { callback(); } catch (e) { console.warn('[Ads] Observer failed', e); } } },
    getDeliveryDiagnostics() {
        return { ...getAdDeliveryDiagnostics(), ...this.state, foreground: this.active, online: this.online,
            rewardPreparing: this.rewardVideoPreparing, rewardShowing: this.isRewardVideoShowing,
            rewardImpressions: this.state.fullscreenSdkImpressions ? 'available: SDK callback' : 'unavailable: stock plugin exposes paid events only' };
    },
    apply(state: AdsState) {
        const invalidate = (this.state.canRequestAds && !state.canRequestAds) || (!this.state.formOpen && state.formOpen);
        this.state = state;
        recordAdEvent(state.error ? 'startup.error' : 'startup.state');
        if (invalidate) this.invalidateRewardVideo(false);
        else this.notify();
        this.schedule();
        if (this.ready() && this.eligible?.() && !this.isRewardVideoShowing) void this.prepareRewardVideo(this.rewardAdId, undefined, this.eligible);
    },
    ready() { return this.initialized && this.canRequestAds && !this.privacyOptionsInProgress && this.active && this.online; },
    startRuntime(initialOnline: boolean) {
        this.runtimeStop?.();
        this.online = initialOnline;
        let stopped = false;
        let listener: PluginListenerHandle | null = null;
        const diagnosticsListeners: PluginListenerHandle[] = [];
        const observeAdEvent = (event: string | undefined, callback: (info: any) => void) => {
            if (!event) return;
            void AdMob.addListener(event as any, callback).then(handle => {
                if (stopped) void handle.remove();
                else diagnosticsListeners.push(handle);
            }).catch(() => {});
        };
        observeAdEvent('onRewardedVideoAdSdkImpression', () => recordAdEvent('reward.impression'));
        observeAdEvent(RewardAdPluginEvents.AdImpression, info => recordAdEvent('reward.paid-event', info?.networkName));
        // Android sends both a load event and a call result. Either can settle
        // the one outstanding load. Only the per-show promise can grant credits.
        observeAdEvent(RewardAdPluginEvents.Loaded, info => {
            const load = this.rewardLoad;
            if (!stopped && load && info?.adUnitId === load.adId) load.resolve();
        });
        observeAdEvent(RewardAdPluginEvents.FailedToLoad, error => {
            // -1 can also mean a show attempt found no native cache.
            if (!stopped && Number(error?.code) !== -1) this.rewardLoad?.reject(error);
        });
        let revision = 0;
        const registration = Startup.addListener('stateChanged', state => { if (!stopped) { revision++; this.apply(state); } });
        void registration.then(handle => { if (stopped) void handle.remove(); else listener = handle; }).catch(e => console.warn('[Ads] State listener failed', e));
        const stopForeground = observeBannerForeground(active => {
            if (stopped) return;
            this.active = active;
            this.notify();
            if (active) void this.tick(); else this.clearTimer();
        });
        this.runtimeStop = () => {
            stopped = true; stopForeground(); this.clearTimer();
            if (listener) void listener.remove().catch(() => {});
            for (const handle of diagnosticsListeners) void handle.remove().catch(() => {});
            this.active = false;
        };
        const stateRevision = revision;
        void bounded('Ads state', Startup.getState()).then(state => { if (!stopped && revision === stateRevision) this.apply(state); }).catch(() => {});
        return {
            setOnline: (online: boolean) => { if (stopped) return; this.online = online; this.notify(); if (online) void this.tick(); else this.clearTimer(); },
            stop: this.runtimeStop,
        };
    },
    clearTimer() { if (this.timer) clearTimeout(this.timer); this.timer = null; },
    schedule() {
        this.clearTimer();
        if (!this.active || !this.online) return;
        let delay = RETRY_MS;
        if (this.ready() && this.eligible?.()) {
            const now = Date.now();
            if (this.hasFreshRewardVideo(this.rewardAdId)) delay = Math.max(1000, CACHE_MS - (now - this.rewardVideoPreparedAt));
            else if (this.loadRetryAt > now) delay = this.loadRetryAt - now;
        }
        this.timer = setTimeout(() => { this.timer = null; void this.tick(); }, delay);
    },
    async tick() {
        if (!this.active || !this.online) return;
        if (!this.ready() && Date.now() >= this.startupRetryAt) await this.ensureInitialized('startup');
        if (this.ready() && this.eligible?.() && !this.isRewardVideoShowing) await this.prepareRewardVideo(this.rewardAdId, undefined, this.eligible);
        this.schedule();
    },
    ensureInitialized(_context = ''): Promise<boolean> {
        if (!usesSimpleAds() || !this.active || !this.online) return Promise.resolve(false);
        if (this.ready()) return Promise.resolve(true);
        if (this.startupTask) return this.startupTask;
        this.startupTask = (async () => {
            // Native start() returns state promptly and owns outstanding SDK/form operations.
            try { this.apply(await bounded('Ads startup', Startup.start(), 45000)); }
            catch (e) { recordAdEvent('startup.failed'); console.warn('[Ads] Startup unavailable', e); }
            this.startupRetryAt = Date.now() + RETRY_MS;
            return this.ready();
        })().finally(() => { this.startupTask = null; });
        return this.startupTask;
    },
    async showPrivacyOptionsForm() {
        if (!usesSimpleAds() || this.isRewardVideoShowing || this.state.formOpen) return this.canRequestAds;
        try { this.apply(await bounded('Privacy options', Startup.showPrivacyOptions())); }
        catch (e) { console.warn('[Ads] Privacy options unavailable', e); }
        return this.canRequestAds;
    },
    setRewardEligibility(adId: string, eligible: (() => boolean) | null) {
        this.rewardAdId = adId;
        this.eligible = eligible;
        void this.tick();
    },
    invalidateRewardVideo(cancelActions = true) {
        this.generation++;
        if (cancelActions) this.actionVersion++;
        this.cachedAdId = ''; this.rewardVideoPreparedAt = 0;
        this.notify();
    },
    waitForRewardReady(actionVersion: number): Promise<boolean> {
        if (!this.active || !this.online || actionVersion !== this.actionVersion) return Promise.resolve(false);
        if (this.ready()) return Promise.resolve(true);
        return new Promise(resolve => {
            let settled = false;
            const finish = (ready: boolean) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                this.listeners.delete(check);
                resolve(ready);
            };
            const check = () => {
                if (!this.active || !this.online || actionVersion !== this.actionVersion) finish(false);
                else if (this.ready()) finish(true);
            };
            const timer = setTimeout(() => finish(false), 45000);
            this.listeners.add(check);
            // start() returns promptly; the native readiness event completes this wait.
            void this.ensureInitialized('watch').then(check, () => finish(false));
            check();
        });
    },
    hasFreshRewardVideo(adId?: string, _ssv?: unknown): boolean {
        return Boolean(this.cachedAdId && (!adId || adId === this.cachedAdId) && Date.now() - this.rewardVideoPreparedAt < CACHE_MS);
    },
    async prepareRewardVideo(adId: string, _ssv?: unknown, canPrepare: () => boolean = () => true): Promise<boolean> {
        if (this.isRewardVideoShowing || !adId || !canPrepare() || !this.ready()) return false;
        if (this.hasFreshRewardVideo(adId)) return true;
        const generation = this.generation;
        if (this.loadTask) {
            const pending = this.loadTask;
            // A tap made after consent/identity changed can be waiting behind
            // an obsolete preload. Join its replacement within the same timeout.
            const joined = pending.then(loaded => {
                if (generation !== this.generation || !canPrepare()) return false;
                if (!loaded && this.loadTask && this.loadTask !== pending) return this.loadTask;
                return loaded;
            });
            return bounded('Reward load', joined, 35000).catch(() => false);
        }
        if (Date.now() < this.loadRetryAt) return false;
        let requested = false;
        // Keep this underlying promise until native settles, even after the UI wait expires.
        // Stock native caches by ad ID: another overlapping load could replace the wrong ad.
        this.loadTask = Promise.resolve().then(() => {
            if (!this.ready() || !canPrepare() || generation !== this.generation) return;
            requested = true;
            this.rewardVideoRequestCount++;
            recordAdEvent('reward.request');
            return new Promise<void>((resolve, reject) => {
                // Events have no request token. An invalidated load's duplicate
                // event must never make its immediate replacement look ready.
                if (!this.requireRewardLoadResult) this.rewardLoad = { adId, resolve, reject };
                void AdMob.prepareRewardVideoAd({ adId, isTesting: false }).then(() => resolve(), reject);
            });
        }).then(() => {
            if (!requested || generation !== this.generation || !this.canRequestAds || this.privacyOptionsInProgress) return false;
            this.cachedAdId = adId;
            this.rewardVideoPreparedAt = Date.now();
            this.loadRetryAt = 0;
            recordAdEvent('reward.loaded');
            return true;
        }, error => {
            if (generation === this.generation) this.loadRetryAt = Date.now() + RETRY_MS;
            recordAdEvent('reward.failed', error?.code);
            return false;
        }).finally(() => {
            if (requested) this.requireRewardLoadResult = generation !== this.generation;
            this.rewardLoad = null;
            this.loadTask = null;
            this.notify();
            // Eligibility may have returned while an obsolete load was finishing.
            if (generation !== this.generation && this.ready() && this.eligible?.()) void this.tick();
            else this.schedule();
        });
        return bounded('Reward load', this.loadTask, 35000).catch(() => false);
    },
    async showRewardVideo(adId: string, ssv?: unknown, onShow?: () => void, onEarned?: () => void): Promise<boolean> {
        return (await this.watchRewardVideo(adId, ssv, onShow, onEarned)).earned;
    },
    async watchRewardVideo(adId: string, _ssv?: unknown, onShow?: () => void, onEarned?: () => void, onChecking?: () => void): Promise<RewardResult> {
        const fail = (reason: NonNullable<RewardResult['reason']>, retryAfterSeconds?: number): RewardResult => {
            recordAdEvent(`reward.blocked.${reason}`);
            return { earned: false, reason, ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }) };
        };
        if (this.isRewardVideoShowing) return fail('busy');
        const actionVersion = this.actionVersion;
        if (!await this.waitForRewardReady(actionVersion)) return fail(actionVersion !== this.actionVersion ? 'cancelled' : !this.online ? 'offline' : 'not-ready');
        if (actionVersion !== this.actionVersion) return fail('cancelled');
        const generation = this.generation;
        const prepared = await this.prepareRewardVideo(adId);
        if (generation !== this.generation || actionVersion !== this.actionVersion) return fail('cancelled');
        if (!prepared) return fail(this.loadTask ? 'load-pending' : Date.now() < this.loadRetryAt ? 'retry-wait' : 'load-failed', Math.max(0, Math.ceil((this.loadRetryAt - Date.now()) / 1000)));
        if (this.isRewardVideoShowing) return fail('busy');
        if (!this.ready()) return fail(!this.online ? 'offline' : 'not-ready');
        this.isRewardVideoShowing = true;
        this.notify();
        const handles: PluginListenerHandle[] = [];
        let issued = false, earned = false, ended = false, uiResolved = false, dismissed = false;
        let openingExpired = false;
        const canCheckReturn = this.state.presentationRecovery === true;
        let checkingReturn = false, returnedAt: number | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let grace: ReturnType<typeof setTimeout> | null = null;
        let returnTimer: ReturnType<typeof setTimeout> | null = null;
        let resolveUi: (value: RewardResult) => void;
        const result = new Promise<RewardResult>(resolve => { resolveUi = resolve; });
        const deliver = (reason: RewardResult['reason']) => { if (!uiResolved) { uiResolved = true; resolveUi(earned ? { earned: true } : { earned: false, reason }); } };
        const reward = (info: { amount?: number }) => {
            // The stock show promise resolves ONLY from this viewing's native earned
            // callback. Keep accepting it after UI cleanup; global events have no ad ID
            // and can otherwise credit a later viewing for an older ad's callback.
            if (!issued || earned || actionVersion !== this.actionVersion || !Number.isFinite(Number(info?.amount)) || Number(info?.amount) <= 0) return;
            earned = true;
            recordAdEvent('reward.earned');
            onEarned?.();
        };
        const finish = (reason: RewardResult['reason'] = 'closed-without-reward') => {
            if (ended) return;
            ended = true;
            if (timer) clearTimeout(timer);
            if (grace) clearTimeout(grace);
            if (returnTimer) clearTimeout(returnTimer);
            stopReturnChecks();
            handles.forEach(handle => { void handle.remove().catch(() => {}); });
            this.isRewardVideoShowing = false;
            this.rewardVideoDisplayStarted = false;
            this.notify();
            deliver(reason);
            this.schedule();
        };
        const fallbackDismissal = () => {
            if (!grace && dismissed && !ended) grace = setTimeout(() => finish(), 5000);
        };
        const checkReturn = async () => {
            if (ended || !issued || !this.active || checkingReturn || !canCheckReturn) return;
            checkingReturn = true;
            try {
                const hostInteractive = await this.isAdHostInteractive();
                if (ended) return;
                if (hostInteractive && (this.rewardVideoDisplayStarted || dismissed || openingExpired)) {
                    if (returnedAt === null) { returnedAt = Date.now(); onChecking?.(); }
                    if (Date.now() - returnedAt >= 5000) {
                        // The upgraded native executor owns a fullscreen lock too.
                        // Release it only after a stable, still-interactive host return.
                        if (!dismissed && this.state.rewardPresentationRecovery) {
                            const bridge = AdMob as unknown as { recoverRewardPresentation(): Promise<void> };
                            await bounded('Reward presentation recovery', bridge.recoverRewardPresentation(), 2500);
                            if (ended || !this.active) return;
                        }
                        recordAdEvent(dismissed ? 'reward.returned' : 'reward.recovered-missing-dismissal');
                        finish(this.rewardVideoDisplayStarted || dismissed ? 'closed-without-reward' : 'show-failed'); return;
                    }
                } else {
                    // A pod transition can briefly resume the host. Require a stable
                    // focused host, never unlock simply because JS resumed or time passed.
                    returnedAt = null;
                }
            } catch {
                // A transient bridge failure is not evidence that the ad ended.
                returnedAt = null;
                recordAdEvent('reward.presentation-unavailable');
            } finally {
                checkingReturn = false;
                if (!ended && this.active && canCheckReturn) returnTimer = setTimeout(() => { returnTimer = null; void checkReturn(); }, 1000);
            }
        };
        const stopReturnChecks = this.subscribeReadiness(() => {
            if (returnTimer) { clearTimeout(returnTimer); returnTimer = null; }
            if (!this.active) returnedAt = null;
            else void checkReturn();
        });
        const add = async (event: any, callback: (info: any) => void) => {
            let expired = false;
            const registration = AdMob.addListener(event, callback);
            void registration.then(handle => { if (expired) void handle.remove().catch(() => {}); }).catch(() => {});
            try { handles.push(await bounded('Reward listener', registration, 5000)); }
            catch (error) { expired = true; throw error; }
        };
        try {
            await add(RewardAdPluginEvents.Showed, () => {
                if (!issued || ended) return;
                dismissed = false; returnedAt = null;
                if (grace) { clearTimeout(grace); grace = null; }
                this.rewardVideoDisplayStarted = true;
                if (timer) clearTimeout(timer);
                recordAdEvent('reward.shown'); onShow?.();
                void checkReturn();
            });
            await add(RewardAdPluginEvents.Rewarded, () => { if (issued && !ended) recordAdEvent('reward.callback'); });
            await add(RewardAdPluginEvents.Dismissed, () => {
                if (!issued || ended) return;
                dismissed = true;
                if (timer) { clearTimeout(timer); timer = null; }
                recordAdEvent('reward.dismissed');
                onChecking?.();
                if (canCheckReturn) void checkReturn(); else fallbackDismissal();
            });
            await add(RewardAdPluginEvents.FailedToShow, error => { if (issued) { recordAdEvent('reward.show-failed', error?.code); finish('show-failed'); } });
            if (!this.ready() || generation !== this.generation) { finish('cancelled'); return result; }
            this.cachedAdId = ''; this.rewardVideoPreparedAt = 0;
            issued = true;
            recordAdEvent('reward.show-attempt');
            timer = setTimeout(() => {
                // A native show cannot be cancelled through stock plugin APIs. Release
                // the UI wait, but retain ownership until a terminal native callback.
                openingExpired = true;
                recordAdEvent('reward.show-timeout'); deliver('show-pending');
                void checkReturn();
            }, 40000);
            void AdMob.showRewardVideoAd({ adId }).then(reward, error => {
                if (ended) return;
                if (error?.code === 'REWARDED_AD_CANCELLED') {
                    // The new bridge can reject after dispatching dismissal.
                    // It is not a presentation failure and does not release the
                    // lock while native fullscreen content might still be open.
                    dismissed = true;
                    recordAdEvent('reward.closed-without-reward');
                    if (timer) { clearTimeout(timer); timer = null; }
                    if (canCheckReturn) void checkReturn(); else fallbackDismissal();
                    return;
                }
                recordAdEvent('reward.show-failed', error?.code);
                finish('show-failed');
            });
        } catch (e) { console.warn('[Ads] Reward unavailable', e); finish('show-failed'); }
        return result;
    },
};
