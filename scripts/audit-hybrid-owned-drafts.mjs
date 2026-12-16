// #38 H4g: same-mode paired timing and exact seven-day oracle replay.
// No change to public engine defaults or game saves.
import assert from 'node:assert/strict';
import {compareHybridOwnedDrafts,verifyIndexedSocialReplay} from './compare-indexed-social.mjs';
for(const mode of ['detailed','deferred']){
 const result=compareHybridOwnedDrafts({npcs:100,pairs:5,repeats:3,mode});
 console.log('HYBRID_OWNED_DRAFT_PAIRED '+JSON.stringify(result));
}
const options={npcs:100,days:7,deferQuietSleep:true};
const base=verifyIndexedSocialReplay(options);
const fast=verifyIndexedSocialReplay({...options,reuseDetailedDrafts:true});
const {detailedDrafts,...comparable}=fast;
assert(detailedDrafts.npcGuardedDraftClones>0&&detailedDrafts.npcDenseWeekCacheHits>0);
assert.deepEqual(comparable,base);
console.log('HYBRID_OWNED_DRAFT_REPLAY '+JSON.stringify(fast));
