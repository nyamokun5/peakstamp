export function placementCards(snapshot,entries){
 const number=value=>{
  if(value==null||value==='')return null;
  const label=String(value).normalize('NFKC').trim();
  const n=label.match(/^(?:team\s*|チーム\s*)?([1-6])(?:番|チーム)?$/i);
  if(!n)throw Error('対戦チームは1〜6で入力してください');
  return Number(n[1]);
 };
 if(entries.length!==3)throw Error('順位決定戦3試合の動画を選んでください');
 const cards=snapshot.matches.map(m=>{
  const entry=entries.find(e=>e.seq===m.seq);
  if(!entry||!m.matchId)throw Error('順位決定戦の試合番号を確認してください');
  return {seq:m.seq,match_id:m.matchId,left_team:number(entry.a),right_team:number(entry.b),
   expected_left:number(m.leftTeam),expected_right:number(m.rightTeam)};
 }).sort((a,b)=>a.seq-b.seq);
 const teams=cards.flatMap(c=>[c.left_team,c.right_team]);
 if(teams.includes(null)||new Set(teams).size!==6)throw Error('6チームが1回ずつ出場するように対戦カードを確認してください');
 return cards;
}
