import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('../services/androidInterstitial.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function setup() {
  let time = 1000, nextTimer = 0, foreground, readiness;
  let resolveLoad, rejectLoad;
  const timers = new Map(), listeners = new Map(), calls = [];
  const ads = {
    initialized: true, canRequestAds: true, privacyOptionsInProgress: false, isRewardVideoShowing: false,
    subscribeReadiness(fn) { readiness = fn; return () => {}; },
  };
  const imports = {
    '@capacitor-community/admob': {
      InterstitialAdPluginEvents: { Showed: 'shown', Dismissed: 'dismissed', FailedToShow: 'failed' },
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
    './bannerLifecycle': { observeBannerForeground: fn => { foreground = fn; fn(true); return () => {}; } },
    './adDiagnostics': { recordAdEvent() {} },
  };
  const context = {
    exports: {}, require: name => imports[name], document: { hidden: false },
    Date: class extends Date { static now() { return time; } },
    setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, at: time + delay }); return id; },
    clearTimeout: id => timers.delete(id),
  };
  vm.runInNewContext(source, context);
  const controller = context.exports.startAndroidInterstitial('production-id', () => true);
  await flush();
  return {
    controller, ads, calls, foreground, readiness,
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
  s.controller.tryShow(onShown);
  await s.load();
  assert.deepEqual(s.calls, [['load', 'production-id']]);
  s.controller.tryShow(onShown);
  s.controller.tryShow(onShown);
  await flush();
  assert.deepEqual(s.calls, [['load', 'production-id'], ['show', 'sdk-id']]);
  assert.equal(shown, 0);
  s.emit('shown');
  s.emit('dismissed');
  assert.equal(shown, 1);
  s.controller.stop();
});

test('load retries respect foreground and permission, and reward dismissal gates showing', async () => {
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
  s.controller.tryShow(() => assert.fail('Still in cooldown'));
  assert.equal(s.calls.length, 2);
  await s.advance(60_000);
  s.controller.tryShow(() => assert.fail('Native opening failed'));
  assert.equal(s.controller.isPresenting(), true);
  s.emit('failed');
  assert.equal(s.controller.isPresenting(), false);
  s.controller.stop();
});
