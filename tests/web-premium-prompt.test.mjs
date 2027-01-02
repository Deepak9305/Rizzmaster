import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ configFile:false, server:{ middlewareMode:true, watch:null, hmr:false }, appType:'custom' });
after(() => server.close());
const { isWebPremiumDue, readWebGenerationCount, recordWebGeneration } = await server.ssrLoadModule('/services/webPremiumPrompt.ts');

test('web Premium appears after two successful generations and five more thereafter', () => {
  assert.deepEqual(Array.from({length:23}, (_,n)=>n).filter(isWebPremiumDue), [2,7,12,17,22]);
});

test('counts are per account and reset at UTC midnight, even in an open tab', () => {
  const store = new Map();
  const now = Date.parse('2027-01-01T23:59:59Z');
  globalThis.localStorage = { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) };
  try {
    assert.equal(recordWebGeneration('guest_user', now), 1);
    assert.equal(recordWebGeneration('account', now), 1);
    assert.equal(recordWebGeneration('guest_user', now), 2);
    assert.equal(readWebGenerationCount('account', now), 1);
    assert.equal(readWebGenerationCount('guest_user', now + 1000), 0);
    assert.equal(recordWebGeneration('guest_user', now + 1000), 1);
    assert.equal(recordWebGeneration('guest_user', now + 1000), 2);
    for (const invalid of ['NaN','-3','2.5','Infinity']) {
      store.set('rizz_web_premium:account', '2027-01-01:' + invalid);
      assert.equal(readWebGenerationCount('account', now), 0);
    }
    globalThis.localStorage = { getItem:()=>{throw new Error('blocked');}, setItem:()=>{throw new Error('blocked');} };
    assert.equal(recordWebGeneration('private', now), 1);
    assert.equal(recordWebGeneration('private', now), 2);
  } finally { delete globalThis.localStorage; }
});
