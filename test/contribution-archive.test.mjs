import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMonthlyPayroll,createMonthlyPayroll,enableMonthlyPayrollContributionEvidence} from '../web/domain/monthly-payroll.mjs';
import {createContributionArchive,archiveSettledContributionPeriod,contributionArchiveWindow,
 validateContributionArchive} from '../web/domain/contribution-archive.mjs';
const first=31*1440, second=59*1440, p0=first-60;
const start=()=>enableMonthlyPayrollContributionEvidence(createMonthlyPayroll({minute:p0}));
const step=(p,to,paidMinutes=0)=>advanceMonthlyPayroll(p,'0',{from:p.throughMinute,to,paidMinutes}).state;
function twoPaydays(){
 const s=start(),a=createContributionArchive('p',s);
 let p=step(s,first,60);
 const one=archiveSettledContributionPeriod(a,'p',p).archive;
 p=step(p,first+20,20);p=step(p,second,0);
 return {a,one,two:archiveSettledContributionPeriod(one,'p',p).archive,p};
}
test('two actual closed periods survive archival, clipping, and JSON restore',()=>{
 const {one,two}=twoPaydays();
 assert.equal(one.periods.length,1);assert.equal(two.periods.length,2);
 const restored=JSON.parse(JSON.stringify(two));
 assert.equal(validateContributionArchive(restored),true);
 assert.deepEqual(contributionArchiveWindow(restored,p0+10,second),{
  from:p0+10,to:second,trackedFrom:p0,trackedThrough:second,
  coverage:'all_settled_periods',spans:[{from:p0+10,to:first+20}],unlocatedPeriods:[]
 });
});
test('repeating the last settled period is idempotent and another actor cannot reuse it',()=>{
 const {two,p}=twoPaydays();
 const again=archiveSettledContributionPeriod(two,'p',p);
 assert.equal(again.status,'already_archived');assert.equal(again.archive,two);
 assert.throws(()=>archiveSettledContributionPeriod(two,'npc.a',p),{code:'ARCHIVE_PAYROLL_MISMATCH'});
});
test('a later snapshot cannot silently fill an unarchived pay boundary',()=>{
 const {a,p}=twoPaydays();
 assert.throws(()=>archiveSettledContributionPeriod(a,'p',p),{code:'ARCHIVE_MISSING_PERIOD'});
 assert.equal(contributionArchiveWindow(a,p0,first).coverage,'missing_period');
});
test('prefix before tracking and open period after a payday are flaggable as missing',()=>{
 const {one}=twoPaydays();
 for(const [from,to] of [[p0-1,first],[p0,first+1]]){
  assert.equal(contributionArchiveWindow(one,from,to).coverage,'missing_period');
 }
});
test('a settled aggregate does not certify guessed spans in any subwindow',()=>{
 const s=start(),a=createContributionArchive('p',s);
 const after=step(s,first,15);
 const done=archiveSettledContributionPeriod(a,'p',after).archive;
 const query=contributionArchiveWindow(done,first-10,first);
 assert.equal(query.coverage,'unlocated_work');
 assert.deepEqual(query.spans,[]);
 assert.deepEqual(query.unlocatedPeriods,[{from:p0,to:first}]);
});
test('zero-dollar closed month is present but does not create contribution intervals',()=>{
 const s=start(),a=createContributionArchive('p',s);
 const p=step(s,first,0), done=archiveSettledContributionPeriod(a,'p',p).archive;
 const query=contributionArchiveWindow(done,p0,first);
 assert.equal(query.coverage,'all_settled_periods');assert.deepEqual(query.spans,[]);
 assert.equal(archiveSettledContributionPeriod(a,'p',s).status,'not_settled');
});
test('tampered period cannot restart a chain or certify overlapping minutes',()=>{
 const {two}=twoPaydays(), raw=structuredClone(two);
 raw.periods[1].from++;
 assert.throws(()=>validateContributionArchive(raw),{code:'INVALID_ARCHIVE_PERIOD'});
 const bad=structuredClone(two);
 bad.periods[0].spans.push({from:p0+1,to:p0+2});
 assert.throws(()=>validateContributionArchive(bad),{code:'INVALID_ARCHIVE_SPANS'});
});
