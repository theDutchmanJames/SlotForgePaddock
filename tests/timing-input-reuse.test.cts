'use strict';
import type { Store as OpenStore } from '../types/any-tests-b.js';
/** tests/support/timing-fixtures.cjs, with its payloads typed as the Timing payloads they are */
type TimingFixtures={fixtures(store?: OpenStore): {store: OpenStore; profiles: ReturnType<import('../src/timing-integration.cjs').TimingIntegrationApi['profile']>[]; normal: TimingActive; multi: TimingActive; endurance: TimingActive; correction: TimingActive; withdrawal: TimingWithdrawal}};
type TimingActive=import('../types/any-src-services.js').TimingActive;
type TimingWithdrawal=import('../types/any-src-services.js').TimingWithdrawal;
const test: typeof import('node:test')=require('node:test'),assert: typeof import('node:assert/strict')=require('node:assert/strict'),projection: import('../src/timing-projection.cjs').TimingProjection=require('../src/timing-projection.cjs'),R=require('../renderer/timing-results-model.js'),P=require('../renderer/pace-model.js');
/** a correction case: its name, the lap edit, and whether overlap, summary and stint reuse are expected */
/** a session record cut down to its payload, all that build() reads here */
type ProjectedRecord=Parameters<import('../src/timing-projection.cjs').TimingProjection['build']>[0];
type Case=[name: string,edit: (lap: import('../types/any-src-services.js').TimingLap)=>void,overlap: boolean,summary: boolean,reuse: boolean];
const cases: Case[]=[
 ['distance',(l)=>l.distanceM=35,false,true,true],
 ['unknown distance',(l)=>l.distanceM=null,false,true,true],
 ['distance eligibility',(l)=>l.countsForDistance=false,false,true,true],
 ['reason',(l)=>l.reason='Checked again',false,false,true],
 ['lap ID',(l)=>l.id='changed-lap',false,false,false],
 ['lap number',(l)=>l.number=17,false,false,false],
 ['duration',(l)=>l.durationMs=9000,true,true,false],
 ['completion time',(l)=>l.endedAtMs=32000,true,false,false],
 ['record eligibility',(l)=>l.recordEligible=false,false,true,false],
 ['validity',(l)=>{l.valid=false;l.recordEligible=false;},false,true,false],
 ['pit flag',(l)=>{l.pit=true;l.recordEligible=false;},false,true,false],
 ['stint',(l)=>l.stintId='stint-2',false,false,false]
];
for(const [name,edit,overlap,summary,reuse]of cases)test(name+' correction recalculates only dependent figures and retains full calculation parity',(t)=>{
 const payload=(require('./support/timing-fixtures.cjs') as TimingFixtures).fixtures().multi,record={payload},prior=projection.build(record as unknown as ProjectedRecord,null).lite,next=structuredClone(record);next.payload.revision++;edit(next.payload.participants[0].laps[name==='completion time'?2:0]);
 let overlapCalls=0,summaryCalls=0,cached!: Map<string, unknown>;const oldOverlap=R.participantRequiresCorrection,oldSummary=R.participantSummary,oldRuns=P.sessionRuns;
 t.mock.method(R,'participantRequiresCorrection',(p: unknown)=>{overlapCalls++;return oldOverlap(p);});t.mock.method(R,'participantSummary',(...args: unknown[])=>{summaryCalls++;return oldSummary(...args);});t.mock.method(P,'sessionRuns',(...args: unknown[])=>{cached=args[4] as Map<string, unknown>;return oldRuns(...args);});
 const result=projection.build(next as unknown as ProjectedRecord,prior).lite;assert.equal(overlapCalls,Number(overlap));assert.equal(summaryCalls,Number(summary));assert.equal(cached!.has('entry-1'),reuse);assert.equal(cached!.has('entry-2'),true);
 assert.deepEqual(result._query.summaries,R.summaries(next.payload));assert.deepEqual(result._query.runs,oldRuns(next.payload));
});
test('older hint versions safely recompute and upgrade to selective input signatures',()=>{
 const record={payload:(require('./support/timing-fixtures.cjs') as TimingFixtures).fixtures().multi},prior=projection.build(record as unknown as ProjectedRecord,null).lite;prior._query.calculations.version=1;const next=projection.build(record as unknown as ProjectedRecord,prior).lite;assert.equal(next._query.calculations.version,2);assert.deepEqual(next._query.summaries,R.summaries(record.payload));assert.deepEqual(next._query.runs,P.sessionRuns(record.payload));
});
