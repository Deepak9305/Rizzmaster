import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({ configFile:false, server:{ middlewareMode:true, watch:null, hmr:false }, appType:'custom' });
after(() => server.close());
const { isWebPremiumDue, readWebGenerationCount, saveWebGenerationCount } = await server.ssrLoadModule('/services/webPremiumPrompt.ts');

test('web Premium appears after two successful generations and five more thereafter', () => {
  assert.deepEqual(Array.from({length:23}, (_,n)=>n).filter(isWebPremiumDue), [2,7,12,17,22]);
});

test('tab count survives remounts, rejects corrupt storage, and tolerates blocked storage', () => {
  let value = null;
  globalThis.sessionStorage = { getItem:()=>value, setItem:(_key,next)=>{value=next;} };
  try {
    assert.equal(readWebGenerationCount(),0);
    saveWebGenerationCount(6);
    assert.equal(readWebGenerationCount(),6);
    for (const invalid of ['NaN','-3','2.5','Infinity']) {
      value=invalid;
      assert.equal(readWebGenerationCount(),0);
    }
    globalThis.sessionStorage = { getItem:()=>{throw new Error('blocked');}, setItem:()=>{throw new Error('blocked');} };
    assert.equal(readWebGenerationCount(),0);
    assert.doesNotThrow(()=>saveWebGenerationCount(7));
  } finally { delete globalThis.sessionStorage; }
});
