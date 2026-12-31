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

test('the App only defers a due interstitial within the same response and cancels on interaction', () => {
  const app = ts.createSourceFile('App.tsx', readFileSync(new URL('../App.tsx', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(app) === 'useEffect' &&
        node.arguments[1]?.getText(app).startsWith('[completedAndroidGeneration,')) {
      effect = node.arguments[0].getText(app);
    }
    ts.forEachChild(node, visit);
  }
  visit(app);
  assert.ok(effect);
  const script = new vm.Script(ts.transpileModule('(' + effect + ')', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText);
  for (const action of ['clear', 'timeout', 'pointerdown', 'keydown', 'visibilitychange', 'editing', 'switch',
    'load', 'late-load', 'load-tap', 'load-switch', 'load-busy']) {
    const listeners = new Map();
    const opportunity = { count: 3, nextAdAt: 3, utcDay: 'today' };
    let shown = 0, now = 0, loadingAd = action.includes('load'), wake;
    const state = {
      completedAndroidGeneration: { identity: 'user', view: 'HOME', opportunity },
      setCompletedAndroidGeneration: fn => { state.completedAndroidGeneration = fn(state.completedAndroidGeneration); },
      currentView: 'HOME', interstitialIdentity: 'user', profileRef: { current: { id: 'user' } },
      readAndroidInterstitialState: () => opportunity, loading: !loadingAd || action === 'load-busy', interstitialUiBusy: false,
      deferredInterstitial: { current: null }, rewardedAdInProgressRef: { current: false }, isPrivacyFormOpen: false,
      interstitialRef: { current: {
        watchPendingAd(fn) {
          if (!loadingAd) return;
          wake = fn;
          return () => { wake = undefined; };
        },
        onGenerationCompleted: fn => fn?.(),
      } },
      recordAndroidInterstitialShown: () => shown++, recordAdEvent() {},
      Date: { now: () => now }, setTimeout: fn => listeners.set('timeout', fn), clearTimeout: () => listeners.delete('timeout'),
      document: { addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: key => listeners.delete(key),
        activeElement: { matches: () => action === 'editing' } },
    };
    const run = script.runInNewContext(state);
    let cleanup = run();
    assert.equal(shown, 0);
    if (loadingAd) {
      if (action === 'load-busy') {
        cleanup(); now = 200; state.loading = false; cleanup = run();
      }
      assert.ok(wake);
      if (action === 'load-tap') listeners.get('pointerdown')();
      if (action === 'load-switch') state.interstitialIdentity = 'other';
      now = action === 'late-load' || action === 'load-busy' ? 351 : 349;
      loadingAd = false;
      wake();
      cleanup();
      run();
      assert.equal(shown, action === 'load' ? 1 : 0, action);
      assert.equal(state.completedAndroidGeneration, null);
      assert.equal(listeners.size, 0);
      continue;
    }
    listeners.get(action)?.();
    cleanup?.();
    assert.equal(listeners.size, 0);
    now = 150;
    state.loading = false;
    if (action === 'switch') state.interstitialIdentity = 'other';
    run();
    assert.equal(shown, action === 'clear' ? 1 : 0, action);
    assert.equal(state.completedAndroidGeneration, null);
  }
});

test('a finishing native load wakes only the current opportunity and never auto-shows', async () => {
  for (const action of ['ready', 'cancel', 'background', 'consent', 'stop']) {
    const s = await setup();
    let wakes = 0;
    const cancel = s.controller.watchPendingAd(() => wakes++);
    if (action === 'cancel') cancel();
    if (action === 'background') s.foreground(false);
    if (action === 'consent') { s.ads.canRequestAds = false; s.readiness(); }
    if (action === 'stop') s.controller.stop();
    await s.load();
    s.emit('loaded', { adUnitId: 'production-id' });
    assert.equal(wakes, action === 'ready' ? 1 : 0);
    assert.equal(s.calls.length, 1);
    if (action === 'ready' || action === 'cancel') {
      s.controller.onGenerationCompleted(() => {});
      assert.deepEqual(s.calls[1], ['show', 'sdk-id']);
    }
    s.controller.stop();
  }
});

async function setup({ canPreload = () => true, recovery = false, stallShow = false, fencing = false, showError } = {}) {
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
      InterstitialAdPluginEvents: { Loaded: 'loaded', FailedToLoad: 'loadFailed', Showed: 'shown', Dismissed: 'dismissed', FailedToShow: 'failed', AdImpression: 'paid' },
      RewardAdPluginEvents: { Dismissed: 'rewardDismissed' },
      AdMob: {
        prepareInterstitial({ adId }) {
          calls.push(['load', adId]);
          return new Promise((resolve, reject) => { resolveLoad = resolve; rejectLoad = reject; });
        },
        async showInterstitial({ adId }) { calls.push(['show', adId]); if (showError) throw showError; if (stallShow) await new Promise(() => {}); },
        async addListener(name, fn) {
          listeners.set(name, fn);
          return { remove: async () => listeners.delete(name) };
        },
      },
    },
    './admobService': { AdMobService: ads },
    './simpleAds': { SimpleAds: { state: { presentationRecovery: recovery, interstitialLoadFencing: fencing }, isAdHostInteractive: async () => hostInteractive } },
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
  const presenting = [];
  const controller = context.exports.startAndroidInterstitial('production-id', canPreload, active => presenting.push(active));
  await flush();
  return {
    controller, ads, calls, events, foreground, readiness, presenting,
    setHostInteractive: value => { hostInteractive = value; },
    emit: (name, info) => listeners.get(name)?.(info),
    currentLoad: () => resolveLoad,
    load: async () => { resolveLoad({ adUnitId: 'sdk-id' }); await flush(); },
    failLoad: async () => { rejectLoad(new Error('No fill')); await flush(); },
    advance: async ms => {
      time += ms;
      for (const [id, timer] of timers) if (timer.at <= time) { timers.delete(id); timer.fn(); }
      await flush();
    },
  };
}

test('a lost bridge response can be recovered by the SDK load event without double counting', async () => {
  const s = await setup();
  s.emit('loaded', { adUnitId: 'other' });
  assert.equal(s.events.some(([name]) => name === 'interstitial.loaded'), false);
  s.emit('loaded', { adUnitId: 'production-id' });
  await s.load();
  assert.equal(s.events.filter(([name]) => name === 'interstitial.loaded').length, 1);
  s.controller.onGenerationCompleted(() => {});
  assert.deepEqual(s.calls[1], ['show', 'production-id']);
  s.emit('shown'); s.emit('dismissed');
  assert.deepEqual(s.presenting, [true, false]);
  s.controller.stop();
});

test('a stalled preload retries once when eligible, ignoring stale results from the first load', async () => {
  const s = await setup({ fencing: true });
  const late = s.currentLoad();
  await s.advance(90000); await s.advance(29999);
  assert.equal(s.calls.length, 1);
  await s.advance(1);
  assert.equal(s.calls.length, 2);
  late({ adUnitId: 'production-id' }); s.emit('loaded', { adUnitId: 'production-id' }); await flush();
  s.controller.onGenerationCompleted(() => assert.fail('stale load'));
  assert.equal(s.calls.length, 2);
  await s.load();
  s.controller.onGenerationCompleted(() => {});
  assert.deepEqual(s.calls[2], ['show', 'sdk-id']);
  s.controller.stop();
});

test('a legacy APK keeps an unresolved native load serialized after timeout', async () => {
  const s = await setup();
  await s.advance(90000);
  await s.advance(30000);
  s.controller.onGenerationCompleted(() => assert.fail('no loaded ad'));
  assert.deepEqual(s.calls, [['load', 'production-id']]);
  await s.load();
  s.controller.onGenerationCompleted(() => {});
  assert.deepEqual(s.calls[1], ['show', 'sdk-id']);
  s.controller.stop();
});

test('native cache expiration preserves the due opportunity and prepares another ad', async () => {
  const s = await setup({ showError: { code: 'AD_EXPIRED' } });
  await s.load();
  s.controller.onGenerationCompleted(() => assert.fail('expired ad cannot advance the schedule'));
  await flush();
  assert.deepEqual(s.calls.map(([kind]) => kind), ['load','show','load']);
  assert.ok(s.events.some(([event, code]) => event === 'interstitial.cache-expired' && code === 'native'));
  s.emit('paid', { networkName: 'adapter' });
  assert.equal(s.events.some(([event]) => event === 'interstitial.impression'), false);
  s.emit('interstitialAdSdkImpression');
  assert.equal(s.events.filter(([event]) => event === 'interstitial.impression').length, 1);
  s.controller.stop();
});

test('missing native cache releases the fullscreen lock and preserves the new preload', async () => {
  const s = await setup();
  await s.load();
  s.controller.onGenerationCompleted(() => assert.fail('no SDK show'));
  s.emit('loadFailed', { code: -1 });
  s.emit('loadFailed', { code: -1 });
  assert.deepEqual(s.presenting, [true, false]);
  await s.load();
  s.controller.onGenerationCompleted(() => {});
  assert.deepEqual(s.calls.map(([action]) => action), ['load','show','load','show']);
  s.controller.stop();
});

test('a hung show call releases the banner only after stable host focus returns', async () => {
  const s = await setup({ recovery: true, stallShow: true });
  await s.load();
  s.controller.onGenerationCompleted(() => assert.fail('no SDK confirmation'));
  await s.advance(30000);
  assert.deepEqual(s.presenting, [true]);
  s.setHostInteractive(true);
  await s.advance(1000); await s.advance(5000);
  assert.deepEqual(s.presenting, [true, false]);
  assert.deepEqual(s.calls.map(([action]) => action), ['load', 'show', 'load']);
  s.controller.stop();
});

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

test('preloads at 2, 7 and 12, then shows at 3, 8 and 13 across rewarded top-ups', async () => {
  const identity = 'repeat-interstitial-user';
  const day = Date.UTC(2026, 11, 3);
  const current = () => readAndroidInterstitialState(identity, day);
  let activity = null;
  const s = await setup({ recovery: true, canPreload: () => shouldPreloadAndroidInterstitial(current(), activity, day) });
  s.setHostInteractive(true);
  const loads = () => s.calls.filter(([action]) => action === 'load').length;
  const shows = () => s.calls.filter(([action]) => action === 'show').length;
  const displayedAt = [];
  assert.equal(loads(), 0);

  for (let generation = 1; generation <= 13; generation++) {
    if (generation === 6 || generation === 11) s.emit('rewardDismissed');
    activity = day;
    const opportunity = recordAndroidSuccessfulGeneration(identity, day);
    const priorShows = shows();
    s.controller.refresh();
    if (generation >= opportunity.nextAdAt) {
      const show = () => s.controller.onGenerationCompleted(() => recordAndroidInterstitialShown(identity, opportunity, day));
      const stopWaiting = s.controller.watchPendingAd(show);
      if (!stopWaiting) show();
      await flush();
      stopWaiting?.();
    } else {
      s.controller.onGenerationCompleted();
    }
    if (shows() > priorShows) {
      displayedAt.push(generation);
      s.emit('shown');
      s.emit('dismissed');
    }
    assert.equal(loads(), [2, 7, 12].filter(count => count <= generation).length);
    if ([2, 7, 12].includes(generation)) await s.load();
  }
  assert.deepEqual(displayedAt, [3, 8, 13]);
  s.controller.stop();
});

test('a returning user with an overdue counter needs fresh activity before requesting', async () => {
  const state = { count: 4, nextAdAt: 3 };
  let activity = null, now = 1000;
  const s = await setup({ canPreload: () => shouldPreloadAndroidInterstitial(state, activity, now) });
  s.foreground(false);
  s.foreground(true);
  assert.equal(s.calls.length, 0);
  activity = now;
  s.controller.refresh();
  assert.equal(s.calls.length, 1);
  await s.failLoad();
  s.foreground(false);
  now += 60_000;
  await s.advance(60_000);
  s.foreground(true);
  assert.equal(s.calls.length, 1);
  activity = now;
  s.controller.refresh();
  assert.equal(s.calls.length, 2);
  s.controller.stop();
});

test('Android focus can return during the same break without consuming a second ad', async () => {
  for (const inFlight of [true, false]) {
    const s = await setup({ recovery: true });
    if (!inFlight) await s.load();
    let wakes = 0;
    const cancel = s.controller.watchPendingAd(() => wakes++);
    if (inFlight) await s.load();
    await flush();
    assert.equal(wakes, 0);
    s.setHostInteractive(true);
    await s.advance(80);
    assert.equal(wakes, 1);
    cancel();
    assert.equal(s.calls.length, 1);
    s.controller.onGenerationCompleted(() => {});
    assert.deepEqual(s.calls, [['load', 'production-id'], ['show', 'sdk-id']]);
    s.controller.stop();
  }
});

test('leaving a break during focus recovery keeps the ad for the next generation', async () => {
  for (const reason of ['interaction', 'background', 'timeout']) {
    const s = await setup({ recovery: true });
    await s.load();
    const cancel = s.controller.watchPendingAd(() => assert.fail('stale opportunity'));
    if (reason === 'timeout') await s.advance(350);
    if (reason === 'background') s.foreground(false);
    else cancel();
    s.setHostInteractive(true);
    s.foreground(true);
    await s.advance(1000);
    assert.equal(s.calls.length, 1);
    let ready = false;
    s.controller.watchPendingAd(() => { ready = true; });
    await flush();
    assert.ok(ready);
    s.controller.onGenerationCompleted(() => {});
    assert.deepEqual(s.calls, [['load', 'production-id'], ['show', 'sdk-id']]);
    s.controller.stop();
  }
});

test('an unused cache does not request a replacement until the app next checks eligibility', async () => {
  const s = await setup();
  await s.load();
  await s.advance(55 * 60_000);
  assert.deepEqual(s.calls, [['load', 'production-id']]);
  s.controller.onGenerationCompleted(() => assert.fail('Expired ad cannot show'));
  assert.deepEqual(s.calls, [['load', 'production-id'], ['load', 'production-id']]);
  await s.load();
  assert.equal(s.controller.isPresenting(), false);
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
