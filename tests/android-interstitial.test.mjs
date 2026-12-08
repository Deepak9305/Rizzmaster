import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {
  readAndroidInterstitialState,
  recordAndroidInterstitialShown,
  recordAndroidSuccessfulGeneration,
  shouldPreloadAndroidInterstitial,
} from '../services/androidInterstitialSchedule.ts';

const source = ts.transpileModule(readFileSync(new URL('../services/androidInterstitial.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function setup({ canPreload = () => true, recovery = false } = {}) {
  let time = 1000, nextTimer = 0, foreground, readiness;
  let hostInteractive = false;
  let resolveLoad, rejectLoad;
  const timers = new Map(), listeners = new Map(), calls = [], events = [];
  const ads = {
    initialized: true, canRequestAds: true, privacyOptionsInProgress: false, isRewardVideoShowing: false,
    subscribeReadiness(fn) { readiness = fn; return () => {}; },
  };
  const imports = {
    '@capacitor-community/admob': {
      InterstitialAdPluginEvents: { Showed: 'shown', Dismissed: 'dismissed', FailedToShow: 'failed', AdImpression: 'paid' },
      RewardAdPluginEvents: { Dismissed: 'rewardDismissed' },
      AdMob: {
        prepareInterstitial({ adId }) {
          calls.push(['load', adId]);
          return new Promise((resolve, reject) => { resolveLoad = resolve; rejectLoad = reject; });
        },
        async showInterstitial({ adId }) { calls.push(['show', adId]); },
        async addListener(name, fn) {
          listeners.set(name, fn);
          return { remove: async () => listeners.delete(name) };
        },
      },
    },
    './admobService': { AdMobService: ads },
    './simpleAds': { SimpleAds: { state: { presentationRecovery: recovery }, isAdHostInteractive: async () => hostInteractive } },
    './bannerLifecycle': { observeBannerForeground: fn => { foreground = fn; fn(true); return () => {}; } },
    './adDiagnostics': { recordAdEvent: (name, code) => events.push([name, code]) },
  };
  const context = {
    exports: {}, require: name => imports[name], document: { hidden: false },
    Date: class extends Date { static now() { return time; } },
    setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, at: time + delay }); return id; },
    clearTimeout: id => timers.delete(id),
  };
  vm.runInNewContext(source, context);
  const controller = context.exports.startAndroidInterstitial('production-id', canPreload);
  await flush();
  return {
    controller, ads, calls, events, foreground, readiness,
    setHostInteractive: value => { hostInteractive = value; },
    emit: name => listeners.get(name)?.(),
    load: async () => { resolveLoad({ adUnitId: 'sdk-id' }); await flush(); },
    failLoad: async () => { rejectLoad(new Error('No fill')); await flush(); },
    advance: async ms => {
      time += ms;
      for (const [id, timer] of timers) if (timer.at <= time) { timers.delete(id); timer.fn(); }
      await flush();
    },
  };
}

test('a loaded ad waits for another generation and advances only on an SDK show', async () => {
  const s = await setup();
  let shown = 0;
  const onShown = () => shown++;
  s.controller.onGenerationCompleted(onShown);
  await s.load();
  assert.deepEqual(s.calls, [['load', 'production-id']]);
  s.controller.onGenerationCompleted(onShown);
  s.controller.onGenerationCompleted(onShown);
  await flush();
  assert.deepEqual(s.calls, [['load', 'production-id'], ['show', 'sdk-id']]);
  assert.equal(shown, 0);
  s.emit('shown');
  s.emit('dismissed');
  assert.equal(shown, 1);
  s.controller.stop();
});

test('load retries respect foreground and permission, and the next completion after reward is skipped', async () => {
  const s = await setup();
  await s.failLoad();
  await s.advance(29_999);
  assert.equal(s.calls.length, 1);
  s.foreground(false);
  await s.advance(1);
  assert.equal(s.calls.length, 1);
  s.ads.canRequestAds = false;
  s.foreground(true);
  assert.equal(s.calls.length, 1);
  s.ads.canRequestAds = true;
  s.readiness();
  await s.load();
  s.emit('rewardDismissed');
  s.controller.onGenerationCompleted(() => assert.fail('First generation after reward'));
  assert.equal(s.calls.length, 2);
  s.controller.onGenerationCompleted(() => assert.fail('Native opening failed'));
  assert.equal(s.controller.isPresenting(), true);
  s.emit('failed');
  assert.equal(s.controller.isPresenting(), false);
  s.controller.stop();
});

test('preloads at startup and again at 6 and 11, then shows at 3, 8 and 13 across rewarded top-ups', async () => {
  const identity = 'repeat-interstitial-user';
  const day = Date.UTC(2026, 11, 3);
  const current = () => readAndroidInterstitialState(identity, day);
  const s = await setup({ canPreload: () => shouldPreloadAndroidInterstitial(current()) });
  const loads = () => s.calls.filter(([action]) => action === 'load').length;
  const shows = () => s.calls.filter(([action]) => action === 'show').length;
  const displayedAt = [];
  assert.equal(loads(), 1);
  await s.load();

  for (let generation = 1; generation <= 13; generation++) {
    if (generation === 6 || generation === 11) s.emit('rewardDismissed');
    const opportunity = recordAndroidSuccessfulGeneration(identity, day);
    const priorShows = shows();
    s.controller.refresh();
    s.controller.onGenerationCompleted(generation >= opportunity.nextAdAt
      ? () => recordAndroidInterstitialShown(identity, opportunity, day)
      : undefined);
    if (shows() > priorShows) {
      displayedAt.push(generation);
      s.emit('shown');
      s.emit('dismissed');
    }
    assert.equal(loads(), generation >= 11 ? 3 : generation >= 6 ? 2 : 1);
    if (generation === 6 || generation === 11) await s.load();
  }
  assert.deepEqual(displayedAt, [3, 8, 13]);
  s.controller.stop();
});

test('a missed SDK dismissal releases the next preload after stable native host return', async () => {
  const s = await setup({ recovery: true });
  await s.load();
  s.controller.onGenerationCompleted(() => {});
  s.emit('shown');
  await s.advance(20_000);
  assert.equal(s.controller.isPresenting(), true);
  s.setHostInteractive(true);
  await s.advance(1000);
  await s.advance(4999);
  assert.equal(s.controller.isPresenting(), true);
  await s.advance(1000);
  assert.equal(s.controller.isPresenting(), false);
  assert.equal(s.calls.filter(([action]) => action === 'load').length, 2);
  s.controller.stop();
});

test('an acknowledged show with missing SDK callbacks recovers only when the host has focus again', async () => {
  const s = await setup({ recovery: true });
  await s.load();
  s.controller.onGenerationCompleted(() => assert.fail('No SDK show confirmation'));
  await flush();
  await s.advance(20_000);
  assert.equal(s.controller.isPresenting(), true);
  s.setHostInteractive(true);
  await s.advance(1000);
  await s.advance(5000);
  assert.equal(s.controller.isPresenting(), false);
  assert.ok(s.events.some(([name, code]) => name === 'interstitial.show-failed' && code === 'no-show-callback'));
  assert.deepEqual(s.calls, [['load', 'production-id'], ['show', 'sdk-id'], ['load', 'production-id']]);

  await s.load();
  let shown = 0;
  s.controller.onGenerationCompleted(() => shown++);
  s.emit('paid');
  assert.equal(shown, 0);
  assert.ok(s.events.some(([name]) => name === 'interstitial.paid-event'));
  s.emit('shown');
  s.emit('dismissed');
  assert.equal(shown, 1);
  s.controller.stop();
});
