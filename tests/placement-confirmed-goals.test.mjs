import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareGoalRows} from '../sposched-review-core.mjs';
import {quickGoalDecisions} from '../sposched-quick-review.mjs';
import {previewIndependentFixtures} from '../sposched-independent-preview.mjs';
import {createGoalDrafts,goalSourceKey,GOAL_STORE_PREFIX} from '../goal-stats.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('three finals accept four confirmed scorers including a manually added goal',()=>{
 const pairs=[[2,4],[1,6],[3,5]];
 const matches=pairs.map(([a,b],i)=>({seq:i+1,title:['5-6','3-4','1-2'][i]+'位決定戦',matchId:id(i+1),
  leftTeam:'Team'+a,rightTeam:'Team'+b,status:'scheduled',existingGoals:[]}));
 const members=['A','B','C','D','E','F','G'];
 const teams=[4,6,5,3,6,2,1];
 const map=fn=>new Map(members.map((name,i)=>[name,fn(i)]));
 const snapshot={eventId:id(9),environment:'production',matches,players:members,rosterSource:'official-current-event-teams',
  playerTeam:map(i=>'チーム'+teams[i]),playerIds:map(i=>id(i+10)),memberIds:map(i=>id(i+20))};
 const person=i=>({name:members[i],team:snapshot.playerTeam.get(members[i]),memberId:id(i+20),playerId:id(i+10)});
 const goals=[1,2,3,3].map((seq,i)=>({seq,matchSeq:seq,source:{name:'match'+seq},id:'goal'+i,manual:i===0,
  confirmedAt:'2026-11-29',matchupConfirmed:true,teamA:matches[seq-1].leftTeam,teamB:matches[seq-1].rightTeam,
  scorer:members[i],assist:i===1?'E':null,assistStatus:i===1?'named':'none',
  ssIdentity:{eventId:id(9),environment:'production',matchId:id(seq),seq,scorer:person(i),assist:i===1?person(4):null}}));
 const plan=()=>{const rows=prepareGoalRows({goals},snapshot);return previewIndependentFixtures({snapshot,rows,decisions:quickGoalDecisions(snapshot,rows)});};
 assert.deepEqual(plan().operations.map(o=>o.action),['create','finish','create','finish','create','create','finish']);
 goals[0].ssIdentity.scorer.playerId=id(99);
 assert.throws(plan);
});
test('saved explicit solo call restores no assist and respects a manual unknown',()=>{
 const source={file:{name:'test.mov',size:5,lastModified:1}};
 const goal={id:'a',timeSeconds:404,origin:'audio',status:'confirmed',quote:'こういちさんソロゴールです',
  rawScorer:'こういち',scorer:'Koichi',assistStatus:'unknown'};
 const storage={getItem:k=>k===GOAL_STORE_PREFIX+goalSourceKey(source)?JSON.stringify({items:[goal]}):null};
 assert.equal(createGoalDrafts(source,storage).items[0].assistStatus,'none');
 goal.userEditedGoalFields=['assistStatus'];
 assert.equal(createGoalDrafts(source,storage).items[0].assistStatus,'unknown');
});
