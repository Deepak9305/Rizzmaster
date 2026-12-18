import { AdMob, BannerAdPluginEvents, BannerAdSize, BannerAdPosition } from '@capacitor-community/admob';
import type { PluginListenerHandle } from '@capacitor/core';
import { SimpleAds, bounded } from './simpleAds';
import { recordAdEvent } from './adDiagnostics';

export class SimpleBannerController {
    private desired: 'visible' | 'hidden' | 'removed' = 'removed';
    private attached = false;
    private visible = false;
    private loaded = false;
    private disposed = false;
    private dirty = false;
    private width = 320;
    private height = 50;
    private adaptive = false;
    private sizeDirty = false;
    private online = true;
    private retryAt = 0;
    private verify = false;
    private recheckAt = 0;
    private lastReplacement = -Infinity;
    private positionFailures = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private loadTimer: ReturnType<typeof setTimeout> | null = null;
    private queue: Promise<void> = Promise.resolve();
    private listeners: PluginListenerHandle[] = [];
    private unsubscribe: () => void;
    constructor(private adId: string, private margin: number, private reserve: (height: number) => void,
        private consentReady: (required: boolean) => void, private move?: (margin: number) => Promise<boolean>,
        private readVisible?: () => Promise<boolean | undefined>,
        private onSize?: (width: number, height: number) => void) {
        this.unsubscribe = SimpleAds.subscribeReadiness(() => { void this.reconcile(); });
    }
    setMode(mode: 'visible' | 'hidden' | 'removed') {
        if (mode === 'visible') this.verify = true;
        this.desired = mode;
        return this.reconcile();
    }
    setNetworkAvailable(online: boolean) { this.online = online; return this.reconcile(); }
    setTopMargin(margin: number, width = this.width, height = this.height, adaptive = this.adaptive) {
        this.sizeDirty ||= this.attached && (adaptive !== this.adaptive || (adaptive && width !== this.width));
        this.dirty ||= this.margin !== margin;
        if (this.margin !== margin) this.positionFailures = 0;
        this.margin = margin; this.width = width; this.height = height; this.adaptive = adaptive;
        return this.reconcile();
    }
    private clearTimers() {
        if (this.timer) clearTimeout(this.timer);
        if (this.loadTimer) clearTimeout(this.loadTimer);
        this.timer = this.loadTimer = null;
    }
    private retry() {
        this.retryAt = Date.now() + 30_000;
        this.schedule();
    }
    private schedule(delay = this.retryAt - Date.now()) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        if (!this.disposed && this.desired === 'visible' && this.online && SimpleAds.active) {
            this.timer = setTimeout(() => { this.timer = null; void this.reconcile(); }, Math.max(1, delay));
        }
    }
    private reconcile() {
        this.queue = this.queue.then(() => this.update()).catch(error => {
            recordAdEvent('banner.bridge-error');
            console.warn('[Ads] Banner operation failed', error);
            this.retry();
        });
        return this.queue;
    }
    private async listen() {
        if (this.listeners.length) return;
        const add = async (event: any, callback: (info: any) => void) => {
            let expired = false;
            const registration = AdMob.addListener(event, callback);
            void registration.then(handle => { if (expired || this.disposed) void handle.remove().catch(() => {}); }).catch(() => {});
            try { this.listeners.push(await bounded('Banner listener', registration, 5000)); }
            catch (error) { expired = true; throw error; }
        };
        try {
            await add(BannerAdPluginEvents.Loaded, () => {
                if (!this.attached) return;
                this.loaded = true;
                this.verify = true;
                if (this.positionFailures) {
                    this.positionFailures = 0;
                    this.dirty = true;
                }
                this.retryAt = 0;
                this.clearTimers();
                recordAdEvent('banner.loaded');
                void this.reconcile();
            });
            await add(BannerAdPluginEvents.FailedToLoad, error => {
                // Upstream destroys the view even when an automatic refresh fails.
                if (!this.attached) return;
                this.attached = this.loaded = this.visible = false;
                this.recheckAt = 0;
                this.reserve(0); this.clearTimers();
                recordAdEvent('banner.failed', error?.code); this.retry();
            });
            if (this.onSize && BannerAdPluginEvents.SizeChanged) {
                await add(BannerAdPluginEvents.SizeChanged, size => this.applySize(size));
            }
        } catch (error) {
            this.listeners.splice(0).forEach(handle => { void handle.remove().catch(() => {}); });
            throw error;
        }
        // Optional telemetry must never block banner loading.
        void add(BannerAdPluginEvents.AdImpression, () => recordAdEvent('banner.impression')).catch(() => {});
        if (BannerAdPluginEvents.AdPaid) {
            void add(BannerAdPluginEvents.AdPaid, info => recordAdEvent('banner.paid-event', info?.networkName)).catch(() => {});
        }
    }
    private applySize(size?: { width: number; height: number }) {
        if (size && this.attached && this.eligible() && Number.isFinite(size.width) && Number.isFinite(size.height) &&
            size.width > 0 && size.height > 0) this.onSize?.(size.width, size.height);
    }
    private async remove() {
        this.clearTimers();
        if (this.attached) await bounded('Banner removal', AdMob.removeBanner());
        this.attached = this.visible = this.loaded = false;
        this.recheckAt = 0;
        this.reserve(0);
    }
    private eligible() {
        return !this.disposed && this.desired === 'visible' && this.online && !this.sizeDirty &&
            SimpleAds.ready() && !SimpleAds.isRewardVideoShowing;
    }
    private missingView(error: unknown) {
        const message = error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
        return /banner.*(?:never shown|removed before|not (?:available|found)|no cached view)|no cached view/i.test(message);
    }
    private async verifyView(resumed: boolean) {
        if (!this.verify || (!this.loaded && !resumed && !this.recheckAt)) return;
        if (this.recheckAt > Date.now()) { this.schedule(this.recheckAt - Date.now()); return; }
        if (this.onSize && SimpleAds.state.bannerSizing) {
            try {
                this.applySize(await bounded('Displayed banner size', AdMob.getBannerSize(), 1500));
            } catch { /* Keep the reserved size and native visibility check. */ }
        }
        if (!this.eligible() || !this.attached) return;
        if (!this.readVisible) { this.verify = false; return; }
        const visible = await this.readVisible();
        if (!this.eligible() || !this.attached) return;
        if (visible !== false) {
            if (visible && this.recheckAt) recordAdEvent('banner.restored');
            this.recheckAt = 0;
            this.verify = false;
            return;
        }
        // Android can resolve resumeBanner even if there is no AdView. Give
        // the existing view a frame to reattach before testing for actual loss.
        if (!this.recheckAt) {
            recordAdEvent('banner.hidden-after-load');
            if (this.move) await this.move(this.margin).catch(() => false);
            if (!this.eligible() || !this.attached) return;
            if (!resumed) await bounded('Banner restore', AdMob.resumeBanner());
            if (!this.eligible() || !this.attached) return;
            this.recheckAt = Date.now() + 250;
            this.schedule(250);
            return;
        }
        const present = await this.move?.(this.margin);
        if (!this.eligible() || !this.attached) return;
        this.recheckAt = 0;
        if (present === false && Date.now() - this.lastReplacement >= 30_000) {
            this.lastReplacement = Date.now();
            recordAdEvent('banner.recreate-missing');
            await this.remove();
            if (this.eligible()) void this.reconcile();
        } else {
            // Preserve an attached ad and retry resume without issuing ad requests.
            // Keep tracking the possibly visible view so an ineligible screen
            // can still hide it while we wait for the next check.
            this.retry();
        }
    }
    private async update() {
        this.consentReady(SimpleAds.isPrivacyOptionsRequired());
        if (this.disposed || this.desired === 'removed') { await this.remove(); return; }
        if (!SimpleAds.canRequestAds || SimpleAds.privacyOptionsInProgress) {
            await this.remove(); return;
        }
        if (this.desired !== 'visible' || !this.online || !SimpleAds.active || SimpleAds.isRewardVideoShowing) {
            this.clearTimers();
            this.recheckAt = 0;
            if (this.attached && this.visible) {
                try {
                    await bounded('Banner hide', AdMob.hideBanner());
                } catch (error) {
                    if (!this.missingView(error)) throw error;
                    this.attached = this.loaded = false;
                }
            }
            this.visible = false; this.reserve(0); return;
        }
        if (!SimpleAds.initialized) return;
        if (this.sizeDirty) { await this.remove(); this.sizeDirty = false; }
        if (this.retryAt > Date.now()) { this.schedule(); return; }
        await this.listen();
        // State can change during listener registration.
        if (!this.eligible() || this.retryAt > Date.now()) return;
        if (!this.attached) {
            recordAdEvent('banner.request');
            this.attached = true; this.visible = true; this.loaded = false;
            try {
                await bounded('Banner creation', AdMob.showBanner({ adId: this.adId, isTesting: false,
                    adSize: this.adaptive ? BannerAdSize.ADAPTIVE_BANNER : BannerAdSize.BANNER,
                    position: BannerAdPosition.TOP_CENTER, margin: this.margin }));
            } catch (error) {
                if (!this.loaded) { await this.remove(); throw error; }
            }
            if (!this.eligible() || !this.attached) return;
            this.dirty = true;
            this.positionFailures = 0;
        }
        if (!this.loaded && !this.loadTimer) {
            const timer = this.loadTimer = setTimeout(() => {
                this.queue = this.queue.then(async () => {
                    if (this.loadTimer !== timer || this.loaded || !this.attached || !this.eligible()) return;
                    recordAdEvent('banner.load-timeout');
                    await this.remove();
                    this.retry();
                }).catch(() => this.retry());
            }, 90000);
        }
        if (this.dirty) {
            const margin = this.margin;
            const moved = await this.move?.(margin).catch(() => false);
            if (!this.eligible() || !this.attached) return;
            this.dirty = margin !== this.margin || (moved === false && ++this.positionFailures <= 3);
            if (moved !== false) this.positionFailures = 0;
            if (this.dirty) this.schedule(500);
        }
        const resumed = !this.visible;
        if (resumed) {
            try {
                await bounded('Banner resume', AdMob.resumeBanner());
            } catch (error) {
                if (!this.missingView(error)) throw error;
                this.attached = this.loaded = false;
                this.clearTimers();
                if (this.eligible()) void this.reconcile();
                return;
            }
            if (!this.attached) return;
            this.visible = this.verify = true;
            if (!this.eligible()) return;
        }
        this.reserve(this.height);
        await this.verifyView(resumed);
    }
    async dispose() {
        this.disposed = true; this.unsubscribe(); this.clearTimers();
        await this.reconcile();
        await Promise.allSettled(this.listeners.splice(0).map(handle => handle.remove()));
    }
}
