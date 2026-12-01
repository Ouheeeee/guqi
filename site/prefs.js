const KEY='guqi-prefs-v1';
const $=(s)=>document.querySelector(s);
let data=[];let idx=0;let selected=null;let records=[];
try{records=JSON.parse(localStorage.getItem(KEY)||'[]')}catch{records=[]}
function coordinate(index,size){return String.fromCharCode(65+index%size)+(Math.floor(index/size)+1)}
function save(){localStorage.setItem(KEY,JSON.stringify(records));updateStats()}
function updateStats(){$('#progress').textContent=records.length;$('#total').textContent=data.length}
function select(index,source){
  if(selected!==null){const old=document.querySelector(`.cell[data-index="${selected}"]`);if(old)old.classList.remove('selected','own')}
  selected={index,source};const cell=document.querySelector(`.cell[data-index="${index}"]`);if(cell)cell.classList.add(source==='ai'?'selected':'own');
  $('#selectedLabel').textContent=`${coordinate(index,current.size)} · ${source==='ai'?'AI 选点':'我的选点'}`;$('#submit').disabled=false;
  document.querySelectorAll('.cand').forEach(el=>el.classList.toggle('active',Number(el.dataset.index)===index&&source==='ai'));
}
let current=null;
function render(){
  current=data[idx];
  const board=$('#board');board.style.gridTemplateColumns=`repeat(${current.size},1fr)`;board.replaceChildren();
  const candMap=new Map(current.candidates.map((c,i)=>[c.index,i+1]));
  current.board.forEach((v,index)=>{
    const cell=document.createElement('button');cell.type='button';cell.className='cell';cell.dataset.index=String(index);
    if(v){const s=document.createElement('span');s.className='stone '+(v===1?'black':'white');cell.append(s)}
    else if(candMap.has(index)){const b=document.createElement('span');b.className='badge';b.textContent=candMap.get(index);cell.append(b);cell.classList.add('ai')}
    if(!v)cell.addEventListener('click',()=>select(index,candMap.has(index)?'ai':'own'));
    board.append(cell);
  });
  $('#turnLabel').textContent=current.turn===1?'黑先':'白先';
  $('#positionLabel').textContent=`${current.size} 路 · #${idx+1}`;
  const list=$('#candidates');list.replaceChildren();
  current.candidates.forEach((c,i)=>{const el=document.createElement('button');el.type='button';el.className='cand';el.dataset.index=String(c.index);el.innerHTML=`<b>${i+1}</b><span>${coordinate(c.index,current.size)}</span><em>内部 ${c.score>0?'+':''}${c.score.toFixed(1)}</em>`;el.addEventListener('click',()=>select(c.index,'ai'));list.append(el)});
  selected=null;$('#selectedLabel').textContent='未选';$('#submit').disabled=true;$('#status').textContent='';updateStats();
}
function next(){if(idx<data.length-1){idx++;render()}else{$('#status').textContent='这一组做完了，可以导出。';$('#submit').disabled=true}}
$('#submit').addEventListener('click',()=>{if(!selected)return;records.push({id:current.id,game:current.game,size:current.size,turn:current.turn,board:current.board,aiCandidates:current.candidates,selected:selected.index,source:selected.source,ts:new Date().toISOString()});save();next()});
$('#skip').addEventListener('click',next);
$('#export').addEventListener('click',()=>{const blob=new Blob([JSON.stringify(records,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='guqi-preferences.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)});
fetch('./prefs-data.json',{cache:'no-store'}).then(r=>r.json()).then(d=>{data=d;updateStats();render()}).catch(e=>{$('#status').textContent='加载局面失败：'+e.message});
