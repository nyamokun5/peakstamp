import {placementCards} from './sposched-placement-cards.mjs';
import {isSixTeamPlacement} from './sposched-fixture-layout.mjs';
import {videoMatchup} from './video-matchup.mjs';
import { matchStorageKey } from './match-label.mjs';
import { createGoalDrafts, saveGoalDrafts, goalSourceKey, GOAL_STORE_PREFIX } from './goal-stats.mjs?v=matchrecover2';

const cardKey = source => 'peakstamp_card_v1:' + matchStorageKey(source);
export function confirmedCard(source, storage) {
  try {
    const card = JSON.parse(storage.getItem(cardKey(source)));
    return card?.seq === source.matchNumber && card.a && card.b ? card : null;
  } catch { return null; }
}
export function applyCard(item, card) {
  if (!card) return item;
  return {...item, matchSeq:String(card.seq), teamA:card.a, teamB:card.b,
    matchupConfirmed:true, ssIdentity:null,
    matchLabel:card.a+' 対 '+card.b, sourceMatchSeqAutofill:false,
    userEditedGoalFields:[...new Set([...(item.userEditedGoalFields || []),'teamA','teamB','matchSeq','matchLabel'])]};
}
// Reuse a human-confirmed VIDEO pairing for roster selection in waiting
// placement slots. This does not supply or authorize an official match ID.
export function inheritVideoMatchupConfirmation(item, source, storage) {
  if(Number(item.matchSeq)!==source.matchNumber)return item;
  let pair=confirmedCard(source,storage);
  if(!pair){
    try{
      const saved=JSON.parse(storage?.getItem('peakstamp_matchup_v1:'+goalSourceKey(source))||'null');
      if(saved?.origin==='manual')pair={a:saved.teamA,b:saved.teamB};
    }catch{}
  }
  const canonical=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/\s/g,'')
    .replace(/^チーム/,'team').replace(/^(?:team)?(\d{1,2})$/,'team$1');
  const expected=pair?[pair.a,pair.b].map(canonical):[];
  const actual=[item.teamA,item.teamB].map(canonical);
  if(expected.length!==2||expected.some(x=>!x)||expected[0]===expected[1]||
     actual.some(x=>!x)||actual.slice().sort().join('|')!==expected.slice().sort().join('|'))return item;
  return item.matchupConfirmed===true?item:{...item,matchupConfirmed:true,ssIdentity:null};
}
function cleanTeam(value) {
  const text=String(value ?? '').normalize('NFKC').trim();
  return /^(?:(?:チーム|team)\s*)?[1-9]\d?$|^(?:赤|青|白|黄|緑|黒|橙|オレンジ|ピンク|紫)(?:チーム)?$/i.test(text) ? text : '';
}
export function spokenPair(value) {
  const text=String(value ?? '').normalize('NFKC').trim()
    .replace(/^(?:第\s*)?[0-9一二三四五六七八九十]+\s*試合(?:目)?[\s、,。:：]*/, '')
    .replace(/(?:です|で(?:す|開始|スタート))?[。.!！\s]*$/, '');
  const parts=text.split(/\s*(?:対|vs\.?)\s*/i);
  if(parts.length!==2) return null;
  const pair=parts.map(cleanTeam);
  return pair.every(Boolean) && pair[0]!==pair[1] ? pair : null;
}
function candidateTeams(source, storage) {
  const saved = confirmedCard(source, storage);
  if (saved) return [[saved.a,saved.b]];
  const {items, transcript} = createGoalDrafts(source, storage);
  const events = (transcript?.data?.utterances || []).filter(e=>e.kind==='match_start');
  return [...events,...items].flatMap(row=>{
    const a = cleanTeam(row.team_a || row.teamA);
    const b = cleanTeam(row.team_b || row.teamB);
    if (a && b) return [[a,b]];
    const label = spokenPair(row.match_label || row.matchLabel);
    const quote = row.kind==='match_start' ? spokenPair(row.quote) : null;
    const pair = label || quote || [];
    if ((a && pair[0] && a!==pair[0]) || (b && pair[1] && b!==pair[1])) return [[a,b]];
    return [[a || pair[0] || '', b || pair[1] || '']];
  });
}
export function showMatchReview(sources, storage, done, snapshot, setTeams) {
  const dialog = document.getElementById('matchReview');
  const rows = dialog.querySelector('fieldset');
  rows.replaceChildren();
  const grouped = new Map();
  for (const source of sources) {
    if (!grouped.has(source.matchNumber)) grouped.set(source.matchNumber, []);
    grouped.get(source.matchNumber).push(source);
  }
  const entries = [];
  for (const [seq, group] of grouped) {
    const placement=isSixTeamPlacement(snapshot);
    const candidates = group.flatMap(src=>{
      if(!placement)return candidateTeams(src,storage);
      const saved=confirmedCard(src,storage);
      if(saved)return [[saved.a,saved.b]];
      const pair=videoMatchup(src,storage);
      return [[pair.teamA,pair.teamB]];
    });
    const line = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = (placement&&snapshot.matches.find(m=>m.seq===seq)?.title)||'第'+seq+'試合'; line.append(title);
    const inputs = ['チームA','チームB'].map((name,i)=>{
      const values = new Set(candidates.map(pair=>pair[i]).filter(Boolean));
      const input = document.createElement('input');
      input.placeholder = name; input.required = true; input.maxLength=40;
      input.setAttribute('aria-label', title.textContent+' '+name);
      if (values.size===1) input.value = [...values][0];
      if(i) line.append(' 対 ');
      line.append(input); return input;
    });
    rows.append(line); entries.push({seq,group,inputs});
  }
  dialog.querySelector('output').textContent='';
  const publish=isSixTeamPlacement(snapshot)&&snapshot.environment==='production'&&setTeams;
  const submit=dialog.querySelector('button[type="submit"]');
  if(submit)submit.textContent=publish?'対戦カードをSSに登録':'確定して次へ';
  dialog.querySelector('form').onsubmit = async event=>{
    event.preventDefault();
    const staged = [];
    for (const {seq,group,inputs} of entries) {
      const [a,b] = inputs.map(input=>input.value.trim());
      if (!a || !b || a===b) {
        dialog.querySelector('output').textContent='第'+seq+'試合の両チームを確認してください。';
        return;
      }
      for (const src of group) staged.push({src,card:{seq,a,b}});
    }
    if(publish){
      if(submit.disabled)return;
      submit.disabled=true;
      try{
        const pairs=entries.map(({seq,inputs})=>({seq,a:inputs[0].value,b:inputs[1].value}));
        await setTeams(snapshot.eventId,placementCards(snapshot,pairs));
      }catch(error){dialog.querySelector('output').textContent=error.message;return;}
      finally{submit.disabled=false;}
    }
    const previous = new Map();
    try {
      for (const {src,card} of staged) {
        for (const key of [cardKey(src), GOAL_STORE_PREFIX+goalSourceKey(src)]) previous.set(key,storage.getItem(key));
        const {items} = createGoalDrafts(src,storage);
        if (items.length && !saveGoalDrafts(src,storage,items.map(item=>applyCard(item,card)))) throw Error();
        storage.setItem(cardKey(src),JSON.stringify(card));
      }
    } catch {
      for (const [key,value] of previous) {
        try { if(value===null) storage.removeItem(key); else storage.setItem(key,value); } catch {}
      }
      dialog.querySelector('output').textContent='保存できませんでした。空き容量を確認して再度お試しください。'; return;
    }
    dialog.close(); done();
  };
  dialog.showModal();
}
