"use strict";
const $=s=>document.querySelector(s);
const all=s=>Array.from(document.querySelectorAll(s));
const { airports, slopes, intersections, directions, strips, taxiways, twyStart, pressureAltitude, performanceDistances } = RunwayPerformance;
const sheets={help:'使い方',input:'INPUT',balance:'W&B',airport:'空港別',settings:'設定'};
let editGrade='';
function slopeValues(code,rwy){
 const initial=slopes[code]?.[rwy];
 return initial?(prefs.grades?.[code]?.[rwy]??initial):null;
}
function selectedRunway(a,reverse=false){
 const pair=directions(data[a]);
 const rwy=data[Kyushu.fields(a)[1]];
 return pair.includes(rwy)?(reverse?pair.find(v=>v!==rwy):rwy):'';
}
function runwaySlope(a,landing,reverse){
 return slopeValues(data[a],selectedRunway(a,reverse))?.[Number(landing)]??null;
}
function intersection(key,role='dep',reverse=key==='oppIntersection'){
 const code=data[role],rwy=selectedRunway(role,reverse);
 const choices=(intersections[code]||[]).filter(v=>twyStart(rwy,v,reverse,code));
 const value=data[key]??'通常';
 const ok=choices.includes(value);
 if(rwy&&!ok)data[key]='';
 const hint=!code?'空港を選択':!rwy?'RWY を選択':!choices.length?'候補なし':'TWY を選択';
 const prompt=ok?'':'<option value="" selected disabled>'+hint+'</option>';
 const options=choices.map(v=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('');
 return '<select data-k="'+key+'" data-rwy="'+(rwy||'')+'" aria-label="'+(reverse?'逆方向の TWY':'TWY')+'"'+(choices.length?'':' disabled')+'>'+prompt+options+'</select>';
}
function syncInputTwy(){
 for(const n of [1,2,3]){
  const from=endpoints(n)[0];
  for(const reverse of [false,true]){
   const key=twyKey(reverse,from);
   const el=$('.runwaySettings [data-k="'+key+'"]');
   if(el&&el.dataset.rwy!==selectedRunway(from,reverse))el.outerHTML=intersection(key,from,reverse);
  }
 }
}
const unknown={id:'unknown',name:'未設定',weight:'170'};
let selected='takeoff',editPlane='';
let result;
// Aircraft and baggage rules belong to the flight. Seat edits apply from
// the selected leg onwards, until a later leg supplies its own change.
let activeLeg=1, overrides=[null,null,{},{}], legs=[],current;
const endpoints=n=>n===1?['dep','dest']:['from'+n,'to'+n];
const legLabel=n=>endpoints(n).map(k=>data[k]||'—').join(' → ');
const routeLabel=n=>endpoints(n).some(k=>data[k])?legLabel(n):'';
const activeKey=(key,n=activeLeg)=>n>1&&['taxi','burnMode','burn','hours','minutes','ac','flaps'].includes(key)?(key==='taxi'?'run':key)+n:key;
const seatOwner=n=>n===1?data:overrides[n];
const usesFront=id=>legs.slice(1).some(l=>l.input.pick1===id);
function saveSeat(i,pick,name,weight,owner=seatOwner(activeLeg)){
 Object.assign(owner,{['pick'+i]:pick,['name'+i]:name,['seat'+i]:weight});
}
function syncPerson(id,person){
 for(const obj of [data,overrides[2],overrides[3]])for(let i=0;i<4;i++){
  if(obj['pick'+i]!==id)continue;
  if(person){obj['name'+i]=person.name;obj['seat'+i]=person.weight}
  else obj['pick'+i]='once';
 }
}
function legPlan(n,prev){
 const input={...data};
 for(let i=2;i<=n;i++)Object.assign(input,overrides[i]);
 if(n>1){
  for(const key of ['taxi','burnMode','burn','hours','minutes','ac','flaps'])input[key]=data[activeKey(key,n)];
  input.burnMode??=input.burn?'nav':'time';
  input.fuel=Number.isFinite(prev.result?.remaining)?prev.result.remaining.toFixed(6):'';
 }
 const plan={input,result:null,error:'',source:n};
 try{
  if(prev?.error){
   plan.source=prev.source;
   throw Error(prev.error);
  }
  if(!input.code)throw Error('機体を選択してください。');
  const occupied=new Set();
  for(let i=0;i<4;i++){
   const id=input['pick'+i];
   if(!id)continue;
   if((i===1||id!=='once')&&!seatPerson(id,i)){
    throw Error(i===1?'右前席は教官または未設定を選択してください。':seatNames[i]+' の搭乗者を名簿から選び直してください。');
   }
   if(!Number(input['seat'+i]))throw Error(seatNames[i]+' の重量を入力するか、空席を選んでください。');
   if(id===unknown.id||id==='once')continue;
   if(occupied.has(id))throw Error('同じ搭乗者が複数の席にいます。座席を選び直してください。');
   occupied.add(id);
  }
  input.bag=bags(prefs.fixed,prefs.per,input)?.raw;
  plan.result=Balance.calculate(input,{partial:true});
  plan.error=plan.result.incomplete||'';
 }catch(e){plan.error=e.message}
 return plan;
}
function calculateTrip(){
 legs=[null];
 for(const n of [1,2,3])legs[n]=legPlan(n,legs[n-1]);
 current=legs[activeLeg].input;
 result=legs[activeLeg].result;
}
function legPicker(){
 return '<label class="row legPicker">表示レグ<select id="flightLeg" aria-label="表示レグ">'+[1,2,3].map(n=>
  '<option value="'+n+'" '+(activeLeg===n?'selected':'')+'>第'+n+'レグ　'+routeLabel(n)+'</option>').join('')+'</select></label>';
}
function setLeg(n){
 if(![1,2,3].includes(n))return;
 const wasArrival=airportRole===endpoints(activeLeg)[1];
 activeLeg=n;
 const [from,to]=endpoints(n);
 airportRole=wasArrival&&data[to]?to:data[from]?from:data[to]?to:from;
 showReverse=false;
}
function resetSeatsButton(){
 if(activeLeg===1)return '';
 return '<button class="link" id="inheritSeats" '+(Object.keys(overrides[activeLeg]).length?'':'hidden')+'>前レグの座席に戻す</button>';
}
const chartPhases={zero:'Z/F',takeoff:'T.O',landing:'Landing'};
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const fmt=(v,n=1)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—';
const val=k=>String(current[k]??'').trim()!==''?Number(current[k]):NaN;
const inputValue=k=>/^(?:pick[0-3]|name[0-3]|seat[0-3]|fuel)$/.test(k)?current[k]:data[k];
const num=(k,label,extra='')=>field(k,label,'inputmode="decimal" class="number" '+extra);
const field=(k,label,extra='')=>`<input data-k="${k}" aria-label="${label}" autocomplete="off" value="${esc(inputValue(k))}" ${extra}>`;
const select=(k,label,opts,prompt='')=>`<select data-k="${k}" aria-label="${label}">${prompt?'<option disabled selected value="">'+esc(prompt)+'</option>':''}${opts.map(item=>{const [v,t]=Array.isArray(item)?item:[item,item];return `<option value="${esc(v)}" ${v===(inputValue(k)??'')?'selected':''}>${esc(t)}</option>`}).join('')}</select>`;
const cell=(key,text='—')=>`<span data-out="${key}">${text}</span>`;
const out=(key,text)=>all('[data-out="'+key+'"]').forEach(e=>e.textContent=text);
const reg=()=>select('code','機体コード',[['','機体を選択'],...aircraft.map(a=>a.code)]);
const airport=(k,label)=>select(k,label,[['','選択'],...airports]);
const labels=['Pilot','Front Passenger','Rear Passenger 1','Rear Passenger 2'];
const seatNames=['左前席','右前席','左後席','右後席'];
const phases={zero:'Zero Fuel Condition',ramp:'RAMP CONDITION',takeoff:'Takeoff Condition',landing:'Landing Condition'};
const labeled=(t,input)=>`<label>${t}${input}</label>`;
const link=(page,label)=>`<button class="link" data-go="${page}">${label} ↗</button>`;
const panel=(title,body,action='',variant='')=>`<section class="paper ${variant}">
 <header class="head row between"><h2>${title}</h2>${action}</header>${body}</section>`;
const opts=(key,label,options)=>select(key,label,[['','—'],...options]);
const row=(i,title,name,qty,wt,arm,mo,cg='—')=>`<tr class="${[6,8,10].includes(i)?'quantity':''}"><td>${i}</td><th scope="row">${title}</th><td>${name}</td><td>${qty}</td><td>${wt}</td><td>${arm}</td><td>${mo}</td><td>${cg}</td></tr>`;
function total(i,key,formula){
 return `<tr class="total ${key}"><td>${i}</td><th colspan="3">${key==='ramp'?phases[key]+' <small>'+formula+'</small>':'<button data-phase="'+key+'">'+phases[key]+' <small>'+formula+'</small></button>'}</th><td>${cell(key+'Wt')}</td><td class="na" aria-label="対象外"></td><td>${cell(key+'Mo')}</td><td>${cell(key+'Cg')}</td></tr>`;
}
const storeKey='sr22.review.preferences.v2';
const defaults={fuel:'90',fixed:'49',per:'2.5',people:[]};
let storageError='',toastTimer;
function notify(message){
 clearTimeout(toastTimer);
 $('#toast').textContent=message;
 toastTimer=setTimeout(()=>$('#toast').textContent='',2600);
}
function loadPrefs(){
 try{
  const parsed=JSON.parse(localStorage.getItem(storeKey)||'null');
  if(!parsed)return structuredClone(defaults);
  if(!Array.isArray(parsed.people)||!valid(parsed.fixed)||!valid(parsed.per))throw Error();
  if(parsed.fleet && Object.entries(parsed.fleet).some(([code,p])=>!aircraft.some(a=>a.code===code)||!valid(p.empty)||!valid(p.index)||+p.empty<=0||+p.index<=0))throw Error();
  if(parsed.grades&&Object.entries(parsed.grades).some(([code,rows])=>!slopes[code]||
    Object.entries(rows).some(([rwy,v])=>!slopes[code][rwy]||!Array.isArray(v)||v.length!==2||!v.every(validGrade))))throw Error();
  if((parsed.fuel&&!valid(parsed.fuel))||(parsed.taxi&&!['yes','no'].includes(parsed.taxi)))throw Error();
  if(!parsed.fuel)parsed.fuel='90';
  return parsed;
 }catch{storageError='このブラウザの保存データを読み込めません。';return structuredClone(defaults)}
}
const valid=v=>/^\d{1,6}(\.\d{1,6})?$/.test(String(v).trim());
const validGrade=v=>/^[+-]?(?:\d{1,3}(?:\.\d{1,6})?|\.\d{1,6})$/.test(String(v).trim());
let prefs=loadPrefs(), editing=null;
function plane(code){
 const original=aircraft.find(a=>a.code===code);
 if(!original)return {code:'',empty:'',index:''};
 const custom=prefs.fleet?.[code];
 return custom?{code,empty:custom.empty,index:custom.index}:original;
}
function newFlight(){
 const conditions={};
 for(const n of [1,2,3]){
  conditions[activeKey('ac',n)]='ON';
  conditions[activeKey('flaps',n)]='100%';
 }
 return {
  ...conditions,
  date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'}),
  code:'',seat0:0,seat1:0,seat2:0,seat3:0,
  fuel:prefs.fuel||defaults.fuel,taxi:prefs.taxi??'',burnMode:'nav',
  intersection:'通常',oppIntersection:'通常'
 };
}
let data;
// Store only editable fields. Rebuild master references, carried departures,
// seat inheritance and calculated values before the first render.
const flightKey='sr22.review.flight.v1';
const resetKey=flightKey+'.reset';
let savedFlight,resetId,flightError='',pendingSync=false;
function flightUnchanged(){
 return !pendingSync&&savedFlight!==undefined&&localStorage.getItem(resetKey)===resetId&&localStorage.getItem(flightKey)===savedFlight;
}
const flightFields={date:null,code:aircraft.map(a=>a.code),fuel:null,dep:airports,dest:airports,to2:airports,to3:airports};
for(const n of [1,2,3]){
 for(const [key,options] of Object.entries({
  taxi:['yes','no'],burnMode:['nav','time'],burn:null,hours:null,minutes:null,ac:['ON','OFF'],flaps:['100%','50%','0%']
 }))flightFields[activeKey(key,n)]=options;
 for(const route of endpoints(n)){
  for(const key of Kyushu.fields(route).slice(1))flightFields[key]=null;
  flightFields[route+'Time']=null;
  for(const reverse of [false,true])flightFields[twyKey(reverse,route)]=null;
 }
}
function seatPerson(id,i){
 return roster().find(p=>p.id===id&&(i!==1||p===unknown||p.role==='instructor'));
}
function flightSnapshot(removedId){
 const fields={};
 for(const key of Object.keys(flightFields))fields[key]=data[key]??'';
 for(const n of [2,3])fields['burnMode'+n]=legs[n].input.burnMode;
 const seats=[1,2,3].map(n=>seatNames.map((_,i)=>{
  const owner=seatOwner(n),id=owner['pick'+i];
  // null inherits the preceding leg, '' explicitly leaves the seat empty.
  if(id==='once'||(removedId&&id===removedId))return {name:owner['name'+i],weight:owner['seat'+i]};
  if(id&&!seatPerson(id,i))throw Error();
  return id??(n===1?'':null);
 }));
 return JSON.stringify({fields,seats,weather:Kyushu.sources()});
}
function readFlight(raw){
 const {fields,seats,weather}=JSON.parse(raw);
 const next={};
 for(const [key,options] of Object.entries(flightFields)){
  const value=fields[key];
  if(typeof value!=='string'||/[\r\n]/.test(value)||(value&&options&&!options.includes(value)))throw Error();
  next[key]=value;
 }
 const date=document.createElement('input');
 date.type='date';date.value=next.date;
 if(date.value!==next.date)throw Error();
 next.from2=next.dest;next.from3=next.to2;
 for(const n of [1,2,3]){
  if(!next[activeKey('burnMode',n)])throw Error();
  for(const route of endpoints(n)){
   const code=next[route],rwy=next[Kyushu.fields(route)[1]];
   if(rwy&&!directions(code).includes(rwy))throw Error();
   for(const reverse of [false,true]){
    const choice=next[twyKey(reverse,route)];
    if(choice&&choice!=='通常'&&!intersections[code]?.includes(choice))throw Error();
   }
  }
 }
 Object.assign(next,plane(next.code));
 if(!Array.isArray(seats)||seats.length!==3)throw Error();
 const owners=[next,{},{}];
 seats.forEach((row,leg)=>{
  if(!Array.isArray(row)||row.length!==4)throw Error();
  row.forEach((value,i)=>{
   if(value===null&&leg>0)return;
   if(typeof value==='string'){
    const p=seatPerson(value,i);
    if(value&&!p)throw Error();
    saveSeat(i,value,p?.name??'',p?.weight??0,owners[leg]);
   }else{
    if(i===1||typeof value?.name!=='string'||typeof value.weight!=='string'||/[\r\n]/.test(value.name+value.weight))throw Error();
    saveSeat(i,'once',value.name,value.weight,owners[leg]);
   }
  });
 });
 Kyushu.restoreSources(next,weather);
 data=next;overrides=[null,null,owners[1],owners[2]];
}
function loadFlight(){
 pendingSync=false;
 data=newFlight();overrides=[null,null,{},{}];Kyushu.reset();
 flightError='';
 try{
  savedFlight=undefined;
  resetId=localStorage.getItem(resetKey);
  savedFlight=localStorage.getItem(flightKey);
  if(savedFlight!==null&&!storageError)readFlight(savedFlight);
 }catch{flightError='保存されたフライトを復元できませんでした。'}
}
function showStorageStatus(){
 $('#notice').textContent=storageError||flightError;
 $('#notice').hidden=!(storageError||flightError);
}
function saveFlight(clear=false){
 try{
  if(savedFlight===undefined||(!clear&&storageError))throw Error();
  if(!flightUnchanged()){
   flightError='別の画面で保存内容が変わりました。再読み込みしてください。';
   return false;
  }
  if(clear){
   // A failed write can also leave the flight key absent. Invalidate old tabs
   // even if the key is absent both before and after an explicit reset.
   const id=String(Date.now())+'-'+Math.random();
   localStorage.setItem(resetKey,id);
   resetId=id;
   localStorage.removeItem(flightKey);
   savedFlight=null;
  }else{
   refreshMasters(loadPrefs());
   const next=flightSnapshot();
   try{localStorage.setItem(flightKey,next)}
   catch{
    // A failed replacement must not bring back older inputs on the next visit.
    if(flightUnchanged()){
     localStorage.removeItem(flightKey);
     savedFlight=null;
    }
    flightError='フライトを保存できませんでした。再読み込みすると入力が失われます。';
    return false;
   }
   savedFlight=next;
  }
  flightError='';
  return true;
 }catch{
  flightError=clear?'保存されたフライトを初期化できませんでした。':'フライトを保存できませんでした。以前の入力が残っている可能性があります。';
  return false;
 }finally{showStorageStatus()}
}

// Rebind an unsaved draft without loading an older flight from storage.
function refreshMasters(next,redraw=true){
 if(storageError)throw Error();
 if(JSON.stringify(next)===JSON.stringify(prefs))return;
 prefs=next;
 Object.assign(data,plane(data.code));
 for(const owner of [data,overrides[2],overrides[3]])for(let i=0;i<4;i++){
  const id=owner['pick'+i];
  if(!id||id==='once')continue;
  const person=seatPerson(id,i);
  // Keep an invalid selection visible for correction, but discard its old weight.
  saveSeat(i,id,person?.name??'',person?.weight??'',owner);
 }
 if(redraw)render();
}
function savePrefs(next,removedId){
 try{
  if(storageError)throw Error();
  const rosterChanged=JSON.stringify(next.people)!==JSON.stringify(prefs.people);
  if(JSON.stringify(loadPrefs())!==JSON.stringify(prefs)||storageError||(rosterChanged&&!flightUnchanged())){
   alert('別の画面で保存内容が変わりました。再読み込みしてから編集してください。');return false;
  }
  // Convert occupied seats first. If that write fails, the roster is untouched.
  const assigned=removedId&&legs.slice(1).some(l=>seatNames.some((_,i)=>l.input['pick'+i]===removedId));
  const prior=savedFlight;
  if(assigned){
   const converted=flightSnapshot(removedId);
   localStorage.setItem(flightKey,converted);
   savedFlight=converted;
  }
  try{localStorage.setItem(storeKey,JSON.stringify(next))}
  catch(error){
   if(assigned&&flightUnchanged()){
    if(prior===null)localStorage.removeItem(flightKey);
    else localStorage.setItem(flightKey,prior);
    savedFlight=prior;
   }
   throw error;
  }
  prefs=next;
  return true;
 }catch{alert('保存できませんでした。ブラウザの保存設定を確認してください。');return false}
}
function bags(fixed=prefs.fixed,per=prefs.per,source=current){
 if(!valid(fixed)||!valid(per))return null;
 const seats=seatNames.map((_,i)=>source['seat'+i]);
 if(seats.some(v=>!valid(v)))return null;
 const count=seats.filter(v=>Number(v)>0).length;
 const raw=(Math.round(fixed*1e6)+count*Math.round(per*1e6))/1e6;
 return {count,raw,weight:Math.ceil(raw)};
}
function formula(fixed=prefs.fixed,per=prefs.per){
 const b=bags(fixed,per);
 if(!b)return '固定重量・人数分の重量と各席の入力を確認してください。';
 const rounded=b.raw===b.weight?'':` → ${b.weight} lb`;
 return `${Number(fixed)} + ${Number(per)} × ${b.count}人 = ${b.raw} lb${rounded}`;
}
const roleLabels={instructor:'教官',student:'学生'};
const classified=p=>Object.hasOwn(roleLabels,p.role);
function roster(){
 return [unknown,...prefs.people.filter(classified)];
}
function eligible(person,i){
 if(person.id===unknown.id)return true;
 return (i!==1||person.role==='instructor')&&
  !seatNames.some((_,j)=>j!==i&&current['pick'+j]===person.id);
}
function pickControl(picker,free=''){
 return '<div class="pickControl'+(free?' typing':'')+'">'+picker+free+'</div>';
}
function seatSelect(i){
 const id=current['pick'+i],label=seatNames[i];
 const people=roster().filter(p=>eligible(p,i));
 const choices=[['','空席']];
 for(const p of people){
  const role=roleLabels[p.role];
  choices.push([p.id,role?p.name+'（'+role+'）':p.name]);
 }
 if(i!==1)choices.push(['once','自由入力']);
 const missing=id&&!choices.some(([value])=>value===id);
 const picker=select('pick'+i,label+'の搭乗者',choices,missing?'割当を確認':'');
 const free=id==='once'&&i!==1?field('name'+i,label+' 呼称','maxlength="24" placeholder="自由入力"'):'';
 return pickControl(picker,free);
}
function chooseSeat(k,id){
 const i=Number(k.slice(-1)),person=roster().find(p=>p.id===id);
 if(id&&!(id==='once'&&i!==1)&&(!person||!eligible(person,i))){render();return}
 saveSeat(i,id,person?.name||'',person?.weight??(id?'':0));
 render();
}
function loading(){
 const nameRows=labels.map((label,i)=>`<tr><td>${['2','','3',''][i]}</td>
 <th scope="row">${label}</th><td colspan="2">${seatSelect(i)}</td>
 <td>${current['pick'+i]==='once'?num('seat'+i,seatNames[i]+' 重量 lb'):cell('seatWt'+i)}</td>
 <td>${i<2?'143.5':'180.0'}</td><td>${cell('m'+i)}</td><td></td></tr>`).join('');
 return `<div class="scroll"><table class="load" aria-label="重量重心計算表">
 <colgroup>${[4,23,15,10,13,9,15,11].map(n=>'<col style="width:'+n+'%">').join('')}</colgroup>
 <thead><tr><th>No.</th><th>Position</th><th>Name / 条件</th><th>Qty<small>US gal</small></th><th>Weight<small>lb</small></th><th>Arm<small>in</small></th><th>Moment / 1000<small>lb·in</small></th><th>CG<small>in</small></th></tr></thead>
 <tbody>
 <tr><td>1</td><th scope="row">Basic Empty Weight</th><td colspan="2">${pickControl(reg())}</td>
 <td>${cell('emptyWt')}</td><td>${cell('emptyArm')}</td><td>${cell('emptyMo')}</td><td></td></tr>
 ${nameRows}
 ${row(4,'Baggage Compartment',cell('count'),'',cell('bag'),'208.0',cell('bagMo'),'')}
 ${total(5,'zero','1 + 2 + 3 + 4')}
 ${row(6,'Fuel Loading',activeLeg===1?'6 lb/gal':'前レグ残燃料',activeLeg===1?num('fuel','搭載燃料 US gal'):cell('loaded'),cell('fuelWt'),'154.9',cell('fuelMo'),'')}
 ${total(7,'ramp','5 + 6')}
 ${row(8,'Start, Taxi &amp; Run Up','<button class="link runLink" data-go="input" data-anchor="runUp'+activeLeg+'" aria-label="第'+activeLeg+'レグの Run up を入力">'+(current.taxi==='yes'?'有':current.taxi==='no'?'無':'選択')+' ↗</button>',cell('taxiGal'),cell('taxiWt'),'154.9',cell('taxiMo'),'')}
 <tr class="leg"><td>◆</td><th colspan="7">${cell('leg')} <small>第${activeLeg}レグ</small></th></tr>
 ${total(9,'takeoff','7 − 8')}
 ${row(10,'Less Fuel for FLT','<button class="link burnLink" data-go="input" data-anchor="burnLeg'+activeLeg+'" aria-label="第'+activeLeg+'レグの消費燃料を入力">'+cell('burnSource')+' ↗</button>',cell('used'),cell('burnWt'),'154.9',cell('burnMo'),'')}
 ${total(11,'landing','9 − 10')}
 </tbody></table></div>`;
}
function reportHead(){
 return `<div class="row sheetTitle"><h1>Weight &amp; Balance</h1>
 <label class="row">DATE ${field('date','飛行日','type="date"')}</label>
 <button class="primary" data-go="airport">空港別へ →</button></div>
 <div class="row facts"><span>AIRCRAFT <b>${cell('code')}</b></span><span>TYPE <b>SR22 G6</b></span><span id="inlineMessage" role="status" hidden></span>${resetSeatsButton()}</div>`;
}
function airportTime(k,label){
 return '<div class="station"><label>'+label+airport(k,label+' 空港')+'</label>'+Kyushu.block(k)+'</div>';
}
function weatherDetails(route){
 const dep=route==='dep'||route.startsWith('from');
 const n=route.slice(-1);
 const keys=route==='dep'||route==='dest'?['RWY','Wind','Temp','Qnh'].map(s=>route+s):
  (dep?['rwy','wind','temp','qnh']:['destRwy','destWind','destTemp','destQnh']).map(s=>s+n);
 const [r,w,t,q]=keys;
 return '<div class="wxFields" data-weather-for="'+route+'"><b>'+(dep?'出発':'到着')+'</b>'+
  labeled('RWY',opts(r,'滑走路',directions(data[route])))+
  labeled('風 · 磁方位 / kt',field(w,'風 · 磁方位 / kt','inputmode="numeric" placeholder="27008"'))+
  labeled('気温 °C',num(t,'気温'))+
  labeled('QNH · inHg ×100',num(q,'QNH','placeholder="2992"'))+'</div>';
}
function routeLine(from,to,n=''){
 const origin=n?'<div class="station"><label>出発空港<output>'+esc(data[from]||'前レグの到着地')+'</output></label>'+Kyushu.block(from)+'</div>':airportTime(from,'出発空港');
 return '<div class="routeLine">'+origin+'<span aria-hidden="true">→</span>'+airportTime(to,'到着空港')+'</div>'+
 '<details class="wxManual" id="conditions'+n+'"><summary>気象・滑走路</summary>'+
 '<div class="detailsBody">'+weatherDetails(from)+weatherDetails(to)+
 '</div></details>';
}
function legFuel(n){
 const key=k=>activeKey(k,n);
 const label='第'+n+'レグ ';
 const method=(value,title)=>`<label><input type="radio" name="method${n}" data-method="${n}" value="${value}"><span>${title}</span></label>`;
 const hours=num(key('hours'),label+'飛行時間（時）','placeholder="時"');
 const minutes=num(key('minutes'),label+'飛行時間（分）','placeholder="分"');
 return `<div class="formRow legFuel" id="burnLeg${n}" role="group" aria-label="${label}消費燃料">
 <h3>消費燃料</h3><div>
 <div class="burnEntry">
  <fieldset><legend>入力方法</legend><div class="methodChoice">${method('nav','NAV B/O')}${method('time','FLT TIME')}</div></fieldset>
  <label data-mode="nav">消費量 US gal${num(key('burn'),label+'NAV B/O US gal')}</label>
  <div data-mode="time"><span>飛行時間</span><div class="flightDuration row">${hours}<span aria-hidden="true">:</span>${minutes}</div></div>
  <div class="burnResult"><span>Less Fuel for FLT</span><output>${cell('used'+n)} <small>US gal</small></output></div>
 </div>
 <p class="burnError error" role="status" hidden></p>
 ${n===1?'':`<div class="legTotals row between">
  <span>搭載燃料 <b>${cell('loaded'+n)}</b> US gal</span>
  <span>着陸時の残燃料 <b>${cell('remaining'+n)}</b> US gal</span>
 </div>`}
 </div></div>`;
}
function runwayFields(n){
 const from=endpoints(n)[0];
 const run=select(activeKey('taxi',n),'第'+n+'レグ Run up',[['','選択'],['yes','有'],['no','無']]);
 return `<div class="formRow">
  <h3>離着陸条件</h3><div class="fields runwaySettings">
   <label id="runUp${n}">Run up${run}</label>
   ${labeled('TWY · Intersection',intersection(twyKey(false,from),from,false))}
   ${labeled('逆方向の TWY',intersection(twyKey(true,from),from,true))}
   ${labeled('Air Conditioner',opts(activeKey('ac',n),'第'+n+'レグ 冷房',['ON','OFF']))}
   ${labeled('Flaps（到着時）',opts(activeKey('flaps',n),'第'+n+'レグ フラップ',['100%','50%','0%']))}
  </div></div>`;
}
function legSection(n){
 const [from,to]=endpoints(n);
 const first=n===1;
 const calendar=`<label class="row">飛行日 ${field('date','飛行日','type="date"')}</label>
  <button class="outline" id="handoff">NavMate から読み込む</button>
  <button class="link" data-refresh-wx>九州の予報を再取得</button>`;
 return `<section id="leg${n}" class="legSection" aria-labelledby="legTitle${n}" tabindex="-1">
  <header class="formRow ${first?'rule':''}">
   <h2 id="legTitle${n}">第${n}レグ${first?'':'<small>任意</small>'}</h2>
   ${first?`<div class="row between">${calendar}</div>`:''}
  </header>
  <div class="formRow"><h3>経路</h3><div>${routeLine(from,to,first?'':n)}</div></div>
  ${legFuel(n)}
  ${runwayFields(n)}
  <footer><button data-leg-link="${n}" class="${first?'primary':'outline'}">第${n}レグの W&amp;B へ →</button></footer>
 </section>`;
}
// The carried departure and default switches alone do not start another leg.
function syncLegRequirements(){
 const filled=key=>String(data[key]??'').trim()!=='';
 let active=false;
 for(const n of [3,2,1]){
  const [from,to]=endpoints(n);
  const key=k=>activeKey(k,n);
  const fuelKeys=data[key('burnMode')]==='nav'?['burn']:['hours','minutes'];
  active=active||n===1||[to,from+'Time',...Kyushu.fields(from).slice(1),key('taxi'),...fuelKeys.map(key)].some(filled)
   ||data[key('ac')]!=='ON'||data[key('flaps')]!=='100%';
  const section=$('#leg'+n);
  for(const el of section.querySelectorAll('[data-k], [data-wx-time]')){
   const route=el.dataset.wxTime;
   const manual=el.closest('[data-weather-for]');
   let needed=active&&!el.disabled&&!el.closest('[hidden]');
   if(route)needed=needed&&!Kyushu.fields(route).slice(1).every(filled);
   if(manual)needed=needed&&filled(manual.dataset.weatherFor);
   el.required=needed;
  }
 }
}
function handoffPreview(p,patch){
 const used=Balance.fuelUsed(patch);
 const left=Math.round(+patch.fuel*1e6)-Math.round(used*1e6)-p.taxiRunupUsGal*1e6;
 if(left<0)throw Error('地上と飛行の消費量が搭載燃料を超えています。');
 const wx=(field,unit='')=>field.value===null?(field.source==='inapplicable'?'対象外':'欠測'):
  esc(field.value)+unit+' <small>'+esc(field.source)+'</small>';
 const column=(a,k)=>[
  a.icao,
  wx(a.runway)+(a.runway.value&&!patch[k+'RWY']?'（未対応・空欄）':''),
  wx(a.oatC,' °C'),
  wx(a.qnhInHg,' inHg')+(patch[k+'Qnh']?' → '+patch[k+'Qnh']:''),
  wx(a.windFromDeg,'°')+' / '+wx(a.windKt,' kt')
 ];
 const dep=column(p.departure,'dep'),dest=column(p.arrival,'dest');
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
 const load=bags(prefs.fixed,prefs.per,data);
 return `<p><b>${p.flightDate}</b> ${p.flightDate<today?'<strong class="error">過去の飛行日</strong>':''}
 　ETD ${p.etdJst.slice(11,19)} JST　ETA ${p.etaUtc.slice(0,-1).replace('T',' ')} UTC　ETE ${p.eteSeconds} 秒</p>
 <table><thead><tr><th>第1レグ</th><th>出発</th><th>到着</th></tr></thead><tbody>
 ${['空港','RWY','気温','QNH','風（参考）'].map((name,i)=>`<tr><th>${name}</th><td>${dep[i]}</td><td>${dest[i]}</td></tr>`).join('')}
 </tbody></table>
 <p>風（磁方位）・予報時刻・欠測・対象外は空欄になります。TWY は通常に戻ります。</p>
 <p>FOB <b>${patch.fuel} US gal</b>（地上消費前）　Run up <b>${p.taxiRunupUsGal} US gal</b>　後続レグの残燃料も再計算します。</p>
 <p id="burnCheck">NAV B/O <b>${patch.burn} US gal</b>（NAV LOG 表示値）　着陸時の残燃料 ${left/1e6} US gal</p>
 <p>機体 ${esc(data.code||'未選択')}　搭乗者 ${load?.count??'—'} 人　手荷物 ${load?.weight??'—'} lb（W&amp;B・設定で確認）</p>
 <label class="row"><input type="checkbox" id="checkFlight">最新の飛行条件を確認し、機体・搭乗者・手荷物・設定を変えずに第1レグを置き換える</label>`;
}

function openHandoff(){
 const dialog=document.createElement('dialog');
 dialog.id='flightImport';
 dialog.setAttribute('aria-labelledby','importTitle');
 dialog.innerHTML=`<div class="row between"><h2 id="importTitle">NavMate の飛行条件（試作）</h2>
 <button id="chooseFlight">JSON を選択</button></div>
 <input type="file" accept=".json,application/json" hidden>
 <div id="preview" role="status"></div>
 <div class="row"><button id="cancelImport">キャンセル</button>
 <button id="applyFlight" class="primary" disabled>第1レグに反映</button></div>`;
 $('#sheet').append(dialog);
 const find=selector=>dialog.querySelector(selector);
 const picker=find('input'),preview=find('#preview'),apply=find('#applyFlight');
 const choose=find('#chooseFlight');
 dialog.onclose=()=>dialog.remove();
 find('#cancelImport').onclick=()=>dialog.close();
 choose.onclick=()=>{
  apply.disabled=true;
  apply.onclick=null;
  preview.textContent='';
  picker.value='';
  picker.click();
 };
 picker.onchange=async()=>{
  const file=picker.files[0];
  if(!file)return;
  preview.textContent='読み込み中…';
  let bytes;
  try{
   if(file.size<=64*1024)bytes=await file.arrayBuffer();
  }catch{ /* Do not display file paths or raw decoder errors. */ }
  if(!dialog.isConnected||!dialog.open||picker.files[0]!==file)return;
  if(!bytes){preview.textContent=file.size>64*1024?'64 KiB 以下の JSON を選択してください。':'ファイルを読み込めませんでした。';return}
  try{
   const p=Handoff.decode(bytes);
   const patch=Handoff.inputs(p,RunwayPerformance);
   const move=data.from2!==patch.dest;
   const dayChanged=data.date!==patch.date;
   // The date is shared, and the second departure follows the first arrival.
   const laterRoutes=['from2','to2','from3','to3'];
   const later=data.to2||data.to3||laterRoutes.some(k=>
    data[k+'Time']||Kyushu.fields(k).slice(1).some(key=>data[key])||
    ['Twy','OppTwy'].some(suffix=>data[k+suffix]&&data[k+suffix]!=='通常'));
   if((dayChanged||move)&&later){
    preview.textContent='飛行日または第2レグの出発地が変わります。後続レグの入力を保護するため、反映できません。';
    return;
   }
   preview.innerHTML=handoffPreview(p,patch);
   const confirmed=find('#checkFlight');
   confirmed.onchange=()=>{apply.disabled=!confirmed.checked};
   apply.onclick=()=>{
    if(!confirmed.checked)return;
    for(const k of ['dep','dest'])Kyushu.forget(k);
    if(dayChanged)for(const k of laterRoutes)Kyushu.forget(k);
    if(move){
     Kyushu.forget('from2');
     patch.from2=patch.dest;
     patch.from2Twy=patch.from2OppTwy='通常';
    }
    Object.assign(data,patch);
    dialog.close();
    setLeg(1);
    render();
    saveFlight();
    $('#conditions').open=true;
    $('#leg1').focus();
   };
  }catch(e){preview.textContent=e.message}
 };
 dialog.showModal();
 choose.click();
}

function flightPage(){
 return `<div class="reading flightPage">${[1,2,3].map(legSection).join('')}</div>`;
}
function peopleRows(){
 // Preserve older entries without silently assigning an instructor or student role.
 return [...Object.keys(roleLabels),null].map(role=>{
  const people=prefs.people.filter(p=>role?p.role===role:!classified(p));
  if(!role&&!people.length)return '';
  const title=role?roleLabels[role]+'リスト':'区分を設定してください';
  return '<section class="roleGroup"><h3>'+title+' <small>'+people.length+' 人</small></h3>'+
  (people.length?`<table class="people"><thead><tr><th>呼称</th><th>重量 lb</th><th>操作</th></tr></thead><tbody>
 ${people.map(p=>`<tr><th>${esc(p.name)}</th><td>${fmt(Number(p.weight))}</td><td><button data-person="${esc(p.id)}">編集</button> <button class="danger" data-delete="${esc(p.id)}">削除</button></td></tr>`).join('')}</tbody></table>`:
 '')+'</section>';
 }).join('');
}
function peoplePage(){
 return `<section id="roster" aria-labelledby="rosterHeading" tabindex="-1">
 <header class="rule row between"><h2 id="rosterHeading">搭乗者リスト</h2>${link('balance','座席を割り当てる')}</header>
 <form id="personForm" class="personForm row">
 <label>区分<select id="personRole" required>${Object.entries(roleLabels).map(([key,name])=>'<option value="'+key+'">'+name+'</option>').join('')}</select></label>
 <label>呼称<input id="personName" maxlength="24" required autocomplete="off"></label>
 <label>重量 lb<input id="personWeight" inputmode="decimal" required autocomplete="off"></label>
 <button type="submit" class="primary">追加</button>
 <button type="button" data-cancel hidden>取消</button></form>
 <div class="fixedPerson row between"><span>共通　未設定（170 lb 固定）</span><small>名簿はこのブラウザに保存</small></div>
 <div id="peopleRows" class="scroll">${peopleRows()}</div>
 </section>`;
}
function editPerson(id){
 const p=prefs.people.find(p=>p.id===id);
 editing=p?.id??null;
 const role=$('#personRole');
 if(p)role.value=classified(p)?p.role:'';
 else if(!role.value)role.selectedIndex=0;
 $('#personName').value=p?.name??'';
 $('#personWeight').value=p?.weight??'';
 $('#personForm [type=submit]').textContent=p?'保存':'追加';
 $('#personForm [data-cancel]').hidden=!p;
 (role.value?$('#personName'):role).focus({preventScroll:!p});
}
function gradeRows(){
 return airports.map(code=>{
  const pair=directions(code),edit=editGrade===code;
  const values=pair.map(rwy=>slopeValues(code,rwy));
  const boxes=pair.map((rwy,i)=>'<td><b>'+rwy+'</b></td>'+values[i].map((v,j)=>
   '<td>'+(edit?'<input required form="gradeForm" id="grade'+i+j+'" aria-label="'+code+' '+rwy+(j?' 着陸':' 離陸')+' 勾配 %" value="'+esc(v)+'" autocomplete="off">':esc(v))+'</td>').join('')).join('');
  return '<tr><th>'+code+'</th>'+boxes+'<td>'+(edit?'<button form="gradeForm" class="primary">保存</button> <button data-grade="">取消</button>':'<button data-grade="'+code+'">編集</button>')+'</td></tr>';
 }).join('');
}
function settingsPage(){
 return `<div class="reading settingsPage">
 ${peoplePage()}
 <section aria-labelledby="defaultsTitle">
 <h2 id="defaultsTitle" class="rule">荷物・燃料</h2>
 <form id="ruleForm" class="formRow" tabindex="-1">
  <h3>荷物の標準重量</h3>
  <div class="rates">
   <label>固定重量 lb<input id="fixed" required inputmode="decimal" value="${esc(prefs.fixed)}"></label>
   <label>1人あたり lb<input id="per" required inputmode="decimal" value="${esc(prefs.per)}"></label>
   <button type="submit" class="outline">標準重量を保存</button>
   <output id="formula" for="fixed per">${formula()}</output>
   <button type="button" class="link" id="defaults">初期値を入力</button>
  </div>
 </form>
 <form id="fuelForm" class="formRow">
  <h3>燃料の初期値<small>新しいフライト用</small></h3>
  <div class="rates">
   <label>搭載量 US gal<input id="defaultFuel" inputmode="decimal" placeholder="90" value="${esc(prefs.fuel)}"></label>
   <label>Start, Taxi &amp; Run Up<select id="defaultTaxi">${[['','未設定'],['yes','有'],['no','無']].map(([k,t])=>'<option value="'+k+'" '+(prefs.taxi===k?'selected':'')+'>'+t+'</option>').join('')}</select></label>
   <button class="outline">燃料の初期値を保存</button>
  </div>
 </form>
 </section>
 <details id="fleet"><summary>機体表 <small>${aircraft.length} 機</small></summary>
 <form id="planeForm"></form><table class="fleet"><thead><tr><th>機体</th><th>重量 lb</th><th>Moment / 1000</th><th>操作</th></tr></thead><tbody>${fleetRows()}</tbody></table></details>
 <details id="grades"><summary>滑走路勾配（RWY Slope）<small>${airports.length} 空港</small></summary>
 <form id="gradeForm"></form>
 <table class="grades"><thead><tr><th>空港</th>${'<th>RWY</th><th>離陸 %</th><th>着陸 %</th>'.repeat(2)}<th>操作</th></tr></thead><tbody>${gradeRows()}</tbody></table></details>
 </div>`;
}
function help(){
 const steps=[
  ['input','出発・到着空港と時刻を選び、','各レグの消費燃料を入力'],
  ['balance','機体・搭乗者・燃料を指定し、','離着陸時の重量と重心を確認'],
  ['airport','滑走路と離陸開始位置を選び、','離陸距離と着陸距離を確認']
 ];
 const topics=[
  ['搭乗者・荷物',[
   ['登録した人を座席に割り当てられない','同じレグで別の席にいる人は候補から外れます。右前席で選べるのは教官と「未設定」だけです。','搭乗者リスト','roster'],
   ['「未設定」と「自由入力」の違い','「未設定」は 170 lb 固定で、複数の席に使えます。「自由入力」の呼称と重量は、そのフライトだけに使い、名簿には残しません。'],
   ['荷物の重量と端数の扱い','固定重量に搭乗人数分の重量を加え、合計を 1 lb 単位で切り上げます。','荷物の標準重量','ruleForm']
  ]],
  ['フライト',[
   ['次のレグに引き継ぐ項目','前のレグの到着空港が次の出発空港になります。機体と座席は引き継ぎ、着陸時の残燃料を次の搭載量に使います。途中給油は含みません。座席の変更は次にその席を変えるまで有効です。'],
   ['NAV B/O と FLT TIME の使い分け','消費量が分かるときは NAV B/O、飛行時間から求めるときは FLT TIME を選びます。FLT TIME は毎時 16.5 US gal で換算します。どちらも各レグで 0.1 US gal 単位に切り上げ、その量を残燃料と着陸時の重量・重心の計算に使います。'],
   ['再読み込み後に残るデータ','フライトの入力内容は「新しいフライト」を始めるまで、タブを閉じてもこのブラウザに残ります。名簿・機体表・荷物の標準重量・燃料初期値・滑走路勾配はこのブラウザに残ります。名簿や機体表の変更は使用中のレグにも、燃料初期値の変更は次のフライトから反映されます。','設定']
  ]],
  ['気象・滑走路',[
   ['空港の予報が表示されない','飛行日と予報の対象日を確認してください。対象外の空港や欠測時は、INPUT の「気象・滑走路」で手入力できます。時刻は日本時間です。'],
   ['風と QNH の入力形式','風は磁方位 3 桁と風速 2 桁を続けます。270°・8 kt は 27008、QNH 29.92 inHg は 2992 と入力します。'],
   ['滑走路の方向によって選べる TWY が変わる理由','「通常」を含め、開始位置から使用方向の滑走路末端まで 1,200 m 以上残る候補に限ります。残距離は登録された滑走路長と開始位置の差を 3.3 で割った概算で、公示 TORA との照合は未実施です。']
  ]],
  ['重心・性能表',[
   ['重心図の記号と後方限界','Z/F は燃料なし、T.O は離陸時、Landing は着陸時の重心です。後方限界には飛行規程 図2-1 の 148.1 in を使います。元の重心図にある 148.2 in とは異なります。'],
   ['離着陸距離の計算に使う重量','選択中のレグの離陸重量を出発空港、着陸重量を到着空港に使います。距離が「—」のときは、気象条件と W&B、前レグの残燃料を確認してください。'],
   ['P.A.、GND、AIR、TTL の意味','P.A. は空港標高と QNH から求めた気圧高度です。性能表を参照するときだけ 500 ft 単位で切り上げます。GND は地上滑走距離、AIR は空中距離、TTL はその合計です。']
  ]]
 ];
 const question=([title,answer,label,anchor])=>
  `<details><summary>${esc(title)}</summary><div class="faqAnswer"><p>${esc(answer)}</p>
   ${label?`<button class="link" data-go="settings" data-anchor="${anchor||''}">${esc(label)}</button>`:''}</div></details>`;
 return `<div class="reading guide">
 <section aria-labelledby="howHeading">
 <h1 class="rule" id="howHeading">使い方</h1>
 <ol class="steps">${steps.map(([key,selection,task])=>`<li><button class="link" data-go="${key}">${esc(sheets[key])}</button>
 <p>${esc(selection)}<span>${esc(task)}</span></p></li>`).join('')}</ol>
 </section>
 <section class="faq" aria-labelledby="faqHeading">
 <h2 class="rule" id="faqHeading">FAQ</h2>
 ${topics.map(([topic,items])=>`<section><h3>${esc(topic)}</h3><div>${items.map(question).join('')}</div></section>`).join('')}
 </section></div>`;
}
function fleetRows(){
 return aircraft.map(({code})=>{
  const a=plane(code);
  const edit=editPlane===code;
  const box=(id,label,v)=>'<input id="'+id+'" aria-label="'+code+' '+label+'" inputmode="decimal" required value="'+esc(v)+'" form="planeForm">';
  return '<tr class="'+(data.code===code?'activePlane':'')+'"><th>'+code+'</th><td>'+
    (edit?box('planeWt','重量 lb',a.empty):fmt(Number(a.empty)))+'</td><td>'+
    (edit?box('planeMo','Moment / 1000',a.index):fmt(Number(a.index),2))+'</td><td>'+
    (edit?'<button class="primary" form="planeForm" type="submit">保存</button> <button data-plane="">取消</button>':
    '<button data-plane="'+code+'">編集</button>')+'</td></tr>';
 }).join('');
}
document.addEventListener('submit',e=>{
 e.preventDefault();
 let next=structuredClone(prefs),note='';
 if(e.target.id==='gradeForm'){
  const code=editGrade,grades={};
  for(const [i,rwy] of directions(code).entries()){
   const pair=[0,1].map(j=>$('#grade'+i+j).value.trim());
   if(!pair.every(validGrade))return alert('勾配は正負の数値で入力してください（小数点以下6桁以内）。');
   grades[rwy]=pair.map(Number);
  }
  next.grades={...next.grades,[code]:grades};
  if(savePrefs(next)){
   editGrade='';
   $('.grades tbody').innerHTML=gradeRows();
   notify(code+' の滑走路勾配を保存しました。');
  }
  return;
 }
 if(e.target.id==='fuelForm'){
  next.fuel=$('#defaultFuel').value.trim()||'90';
  next.taxi=$('#defaultTaxi').value;
  if(next.fuel&&!valid(next.fuel))return alert('搭載量は 0 以上の数値で入力してください。');
  if(savePrefs(next)){$('#defaultFuel').value=prefs.fuel;notify('新しいフライト用の燃料の初期値を保存しました。')}
  return;
 }
 if(e.target.id==='planeForm'){
  const empty=$('#planeWt').value.trim(),index=$('#planeMo').value.trim();
  if(!valid(empty)||!valid(index)||+empty<=0||+index<=0)return alert('重量とモーメントには 0 より大きい数値を入力してください。');
  next.fleet={...next.fleet,[editPlane]:{empty,index}};
  if(savePrefs(next)){
   if(data.code===editPlane)Object.assign(data,plane(editPlane));
   notify(editPlane+' の機体情報を保存しました。');
   editPlane='';
   $('.fleet tbody').innerHTML=fleetRows();
   update();
  }
  return;
 }
 if(e.target.id==='personForm'){
  const name=$('#personName').value.trim(),weight=$('#personWeight').value.trim();
  if(!name||!valid(weight)||Number(weight)<=0)return alert('呼称と、0 より大きい重量を入力してください。');
  if(name===unknown.name)return alert('未設定は固定の候補です。別の呼称を入力してください。');
  const role=$('#personRole').value;
  if(!Object.hasOwn(roleLabels,role))return alert('区分を選択してください。');
  if(next.people.some(p=>p.name===name&&p.role===role&&p.id!==editing))return alert('この区分には同じ呼称が登録されています。');
  if(editing&&usesFront(editing)&&role!=='instructor')return alert('右前席の割り当てを解除してから区分を変更してください。');
  const record={id:editing||crypto.randomUUID(),name,weight,role};
  if(editing)next.people=next.people.map(p=>p.id===editing?record:p);
  else next.people.push(record);
  note='搭乗者を保存しました。';
 }else{
  next.fixed=$('#fixed').value.trim();next.per=$('#per').value.trim();
  if(!valid(next.fixed)||!valid(next.per))return alert('固定重量と1人あたりの重量を 0 以上の数値で入力してください。');
  note='荷物の標準重量を保存しました。';
 }
 if(savePrefs(next)){
  if(e.target.id==='personForm'){
   if(editing){
    const person=prefs.people.find(p=>p.id===editing);
    syncPerson(editing,person);
    calculateTrip();
    $('#formula').textContent=formula($('#fixed').value,$('#per').value);
   }
   $('#peopleRows').innerHTML=peopleRows();
   editPerson(null);
   update();
  }else update();
  notify(note);
 }
});
document.addEventListener('input',e=>{
 if(e.target.closest('#ruleForm'))$('#formula').textContent=formula($('#fixed').value,$('#per').value);
});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b)return;
 if(b.hasAttribute('data-grade')){
  editGrade=b.dataset.grade;
  $('.grades tbody').innerHTML=gradeRows();
  $('#grade00')?.focus({preventScroll:true});
 }
 if(b.hasAttribute('data-plane')){
  editPlane=b.dataset.plane;
  $('.fleet tbody').innerHTML=fleetRows();
  $('#planeWt')?.focus({preventScroll:true});
 }
 if(b.hasAttribute('data-cancel')||b.dataset.person){
  editPerson(b.dataset.person);
 }
 if(b.dataset.delete&&usesFront(b.dataset.delete))return alert('右前席の割り当てを解除してから削除してください。');
 if(b.dataset.delete&&confirm('この搭乗者をリストから削除しますか？ 今回の座席入力は残ります。')){
  const next={...prefs,people:prefs.people.filter(p=>p.id!==b.dataset.delete)};
  if(savePrefs(next,b.dataset.delete)){
   syncPerson(b.dataset.delete,null);
   calculateTrip();
   $('#peopleRows').innerHTML=peopleRows();
   if(editing===b.dataset.delete)editPerson(null);
  }
 }
 if(b.id==='defaults'){
  $('#fixed').value=defaults.fixed;$('#per').value=defaults.per;$('#formula').textContent=formula(defaults.fixed,defaults.per);
 }
});
function wb(){
 const plot=`<div class="chartPlot"><svg id="chart" role="img" aria-label="重心包囲線図　Z/F、T.O、Landing"></svg></div>
 <div class="chartKey row"><span>Envelope</span><span>Max Zero Fuel</span></div>`;
 return `<div class="layout">
 <section class="main">${reportHead()}${loading()}</section>
 ${panel('Weight and Balance Chart',plot,'','chartPanel')}</div>`;
}
let airportRole='dep',showReverse=false;
function ensureAirport(){
 const route=endpoints(activeLeg);
 if(!route.includes(airportRole)||!data[airportRole]){
  airportRole=route.find(k=>data[k])||route[0];
  showReverse=false;
 }
 if(!selectedRunway(airportRole))showReverse=false;
}
function twyKey(reverse,role=airportRole){
 if(role==='dep')return reverse?'oppIntersection':'intersection';
 return role+(reverse?'OppTwy':'Twy');
}
function airportConditions(role){
 const [code,rwy,wind,temp,qnh]=Kyushu.fields(role).map(key=>data[key]);
 const arrival=role===endpoints(activeLeg)[1];
 const phase=arrival?'landing':'takeoff';
 const weight=result?.rows.find(r=>r.phase===phase)?.weight;
 return {code,rwy,wind,temp,qnh,pa:pressureAltitude(code,qnh),arrival,weight,source:legs[activeLeg].source,flaps:current.flaps,ac:current.ac};
}
function distanceData(rev=false){
 const code=data[airportRole],rwy=selectedRunway(airportRole,rev);
 const twy=twyStart(rwy,data[twyKey(rev)]??'通常',rev,code);
 const conditions=airportConditions(airportRole);
 return {rwy,twy,conditions,rows:[false,true].map(landing=>{
  const grade=runwaySlope(airportRole,landing,rev);
  // Only the low-weight reciprocal departure (DATA AD17) tests the primary slope sign.
  const usePrimarySign=!landing&&rev&&!conditions.arrival&&conditions.weight<=2900;
  const signGrade=usePrimarySign?runwaySlope(airportRole,false,false):grade;
  const values=performanceDistances(conditions,landing,rev,grade,signGrade);
  return {...values,appliedGrade:grade,start:landing?(rwy?taxiways[code].landing:null):(twy?.start??null)};
 })};
}
function airportPage(){
 ensureAirport();
 const [from,to]=endpoints(activeLeg);
 if(!data[airportRole])return panel('第'+activeLeg+'レグ　経路未入力','',
  '<button class="primary" data-go="input" data-anchor="leg'+activeLeg+'">INPUT で経路を入力 →</button>');
 const btn=k=>'<button data-end="'+k+'" aria-pressed="'+(airportRole===k)+'" '+(data[k]?'':'disabled')+'>'+(k===from?'出発空港':'到着空港')+'　'+(data[k]||'—')+'</button>';
 return `<section class="airportSheet">
 <div class="airportTop row between"><div class="switches row">${btn(from)}${btn(to)}</div>
 <div class="airportStrip row"><h2>${data[airportRole]}　RWY ${strips[data[airportRole]].slice(0,2).join(' / ')}　<span>${fmt(strips[data[airportRole]][2],0)} ft</span></h2>
 <button class="link" data-go="input" data-anchor="leg${activeLeg}">INPUT ↗</button></div></div>
 <div id="airportBody"></div>
 <details class="taxiReference"><summary>Intersection Departure　TWY 別の開始位置</summary><div id="twyMatrix"></div></details>
 </section>`;
}
async function showAirportChart(map,status){
 // Keep each render's elements together, even if the airport changes while decoding.
 try{
  await Promise.all([...map.querySelectorAll('img')].map(img=>img.decode()));
 }catch{
  status.textContent='空港図を読み込めませんでした。';
  return;
 }
 status.hidden=true;
 map.hidden=false;
}
function refreshAirport(){
 if(!$('#airportBody'))return;
 if(!selectedRunway(airportRole))showReverse=false;
 const code=data[airportRole],[left,right,len,x1,x2,y]=strips[code];
 const rwy=selectedRunway(airportRole),opp=selectedRunway(airportRole,true);
 const startRow=rev=>`<div class="twyLine" data-start="${Number(rev)}">
  <b>${(rev?opp:rwy)||'—'}</b>
  ${intersection(twyKey(rev),airportRole,rev)}
  <span data-start-value></span><span data-remaining></span>
 </div>`;
 $('#airportBody').innerHTML=`
 <div class="airportGrid">
 <div class="chartPaper">
 <span role="status">空港図を読み込み中…</span>
 <div hidden class="mapImage${code==='RJFT'?' kumamoto':''}" style="--ratio:${code==='RJFK'?1.711:code==='RJFT'?1.615:1.425};--rwy-y:${y}%">
 <img alt="${code} 空港チャート全図" src="charts/${code}.png">
 ${code==='RJFT'?'<img class="runwayPlan" src="charts/RJFT.png" alt=""><img class="slopeProfile" src="charts/RJFT.png" alt="">':''}
 <div id="lanes" style="left:${x1}%;width:${x2-x1}%"></div></div></div>
 <div class="airportControls">
 <div class="runwayLine row between">
  <span>使用 RWY <strong>${rwy||'—'}</strong></span>
  <button id="toggleReverse" aria-label="逆 RWY" aria-pressed="${showReverse}" aria-controls="lanes reverseStart distanceRows" ${opp?'':'disabled'}>逆 RWY ${showReverse?'OFF':'ON'}</button>
 </div>
 <div class="startGrid">
  <div class="twyHeading"><span>RWY</span><span>START · TWY</span><span>開始位置 ft</span><span>残距離 m</span></div>
  ${startRow(false)}
  <div id="reverseStart" ${showReverse?'':'hidden'}>${startRow(true)}</div>
 </div>
 <div class="distCard">
  <div class="distanceField"><span>RWY</span><span>ft</span><span>GND</span><span>AIR</span><span>TTL</span></div>
  <div id="distanceRows"></div>
 </div>
 <div data-source-wx="${airportRole}"></div>
 <div id="laneNote" role="status"></div>
 <div class="key5 chartKey row"><span>地上滑走</span><span>空中</span></div>
 </div></div>
 <div class="perfHeading row between"><h2>Take Off and Landing Data</h2>
 <span>Air Conditioner ${esc(current.ac||'—')}　Flaps ${esc(airportRole===endpoints(activeLeg)[1]?current.flaps||'—':'100%')}</span></div>
 <div id="performance"></div>`;
 showAirportChart($('.mapImage'),$('.chartPaper [role="status"]'));
 for(const el of all('.airportControls select'))el.required=!el.disabled;
 const dirs=[left,right];
 $('#twyMatrix').innerHTML='<table><thead><tr><th>TWY</th>'+dirs.map(r=>'<th>RWY '+r+' · ft</th>').join('')+'</tr></thead><tbody>'+
 intersections[code].map(t=>{
  const starts=dirs.map(r=>twyStart(r,t,r===opp,code));
  return starts.some(Boolean)?'<tr><th>'+t+'</th>'+starts.map(point=>'<td>'+fmt(point?.start,0)+'</td>').join('')+'</tr>':'';
 }).join('')+'</tbody></table>';
 drawDistances();
}
function drawDistances(){
 if(!$('#lanes'))return;
 const [,right,len]=strips[data[airportRole]];
 const directions=[distanceData(false),distanceData(true)];
 const notes=new Set(),lines=[],fields=[];
 const visible=showReverse?directions:directions.slice(0,1);
 for(const [dir,{rwy,twy,rows}] of visible.entries()){
  const startRow=$('[data-start="'+dir+'"]');
  startRow.querySelector('[data-start-value]').textContent=twy?twy.label+' · '+fmt(twy.start,0):'—';
  startRow.querySelector('[data-remaining]').textContent=twy?'約 '+fmt(twy.remainingM,0):'—';
  if(rwy&&!twy)notes.add('RWY '+rwy+'　'+(startRow.querySelector('select').disabled?'残り 1,200 m 以上と確認できる TWY がありません。':'離陸の開始位置を選択してください。'));
  for(const [i,{start,ground,air,total,reason}] of rows.entries()){
   const phase=i?'land':'depart',label=i?'着陸':'離陸',key=dir*2+i;
   fields.push(`<div class="distanceField ${phase}Value">
    <span>${rwy||'—'}</span><b>${label}</b>
    <output data-ground="${key}">${fmt(ground,0)}</output><output data-air="${key}">${fmt(air,0)}</output>
    <strong data-distance="${key}">${fmt(total,0)}</strong></div>`);
   if(reason)notes.add(reason);
   if(!rwy||!Number.isFinite(start)||!Number.isFinite(total)||total<=0)continue;
   if(start+total>len){notes.add('RWY '+rwy+'　'+label+'の表示が滑走路の範囲を超えます。');continue}
   const side=rwy===right?'right':'left';
   // Runway coordinates start at the threshold for this direction.
   // Landing crosses the airborne segment first, takeoff the ground segment.
   lines.push(`<div class="lane ${phase} ${side}" data-row="${key}" data-rwy="${rwy}"
    style="${side}:${100*start/len}%;width:${100*total/len}%"><i style="width:${100*(i?air:ground)/total}%"></i></div>`);
  }
 }
 $('#distanceRows').innerHTML=fields.join('');
 $('#lanes').classList.toggle('both',showReverse);
 $('#lanes').innerHTML=lines.join('');
 $('#laneNote').textContent=[...notes].join(' ');
 $('#performance').innerHTML=performanceTable(directions);
 if(showReverse){
  const note=$('#performance .calcNote');
  if(note)$('#laneNote').append(note);
 }
}
function performanceTable(directions){
 const {weight,temp,pa,arrival}=airportConditions(airportRole);
 const tr=rev=>{
  const info=directions[Number(rev)];
  return info.rows.map(({start,ground,air,total,appliedGrade:grade},i)=>{
   return '<tr class="'+(rev?'oppositeLine':'')+'"><th>'+(rev?'逆 ':'')+(i?'Landing':'Take Off')+'</th><td>'+esc(info.rwy||'—')+'</td><td>'+esc(grade??'—')+
    '</td><td>'+esc(String(temp??'')||'—')+'</td><td>'+fmt(pa,0)+'</td><td>'+fmt(weight)+'</td>'+
    [start,ground,air,total].map(v=>'<td>'+fmt(v,0)+'</td>').join('')+'</tr>';
  }).join('');
 };
 const differences=[];
 if(!arrival&&weight<=2900&&weight>0&&((runwaySlope(airportRole,false,true)>0)!==(runwaySlope(airportRole,false,false)>0))){
  differences.push('逆方向の離陸補正は通常方向の勾配の符号で判定');
 }
 return '<table class="performance flightPerf"><thead><tr>'+['Item','RWY','適用勾配 %','Temp °C','P.A. ft','Wt. lb','START ft','GND ft','AIR ft','TTL ft'].map(t=>'<th>'+t+'</th>').join('')+'</tr></thead><tbody>'+tr(false)+tr(true)+'</tbody></table>'+differences.map(t=>'<p class="calcNote warning">'+t+'</p>').join('');
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b||page!=='airport')return;
 const d=b.dataset;
 if(d.end&&endpoints(activeLeg).includes(d.end)&&data[d.end]){airportRole=d.end;showReverse=false;render()}
 else if(b.id==='toggleReverse'){
  showReverse=!showReverse;
  b.setAttribute('aria-pressed',String(showReverse));
  b.textContent=showReverse?'逆 RWY OFF':'逆 RWY ON';
  $('#reverseStart').hidden=!showReverse;
  drawDistances();
 }
});
function draw(rows){
 const svg=$('#chart');
 const width=Math.max(260,svg.clientWidth),height=Math.max(280,svg.clientHeight);
 const x=cg=>48+(cg-136)/14*(width-70);
 const y=lb=>26+(3700-lb)/1700*(height-72);
 svg.setAttribute('viewBox','0 0 '+width+' '+height);
 const tick=(a,b,t,anchor='middle')=>
  `<text x="${a}" y="${b}" text-anchor="${anchor}" fill="var(--muted)" font-size="12">${t}</text>`;
 let html=tick(38,17,'lbs','end')+tick((x(136)+x(150))/2,height-6,'inch');
 for(let cg=136;cg<=150;cg++){
  html+=`<path d="M${x(cg)} ${y(3700)}V${y(2000)}" stroke="${cg%2?'var(--slate-100)':'var(--slate-200)'}"/>`;
  if(cg%2===0)html+=tick(x(cg),height-26,cg);
 }
 for(let lb=2000;lb<=3700;lb+=100){
  html+=`<path d="M${x(136)} ${y(lb)}H${x(150)}" stroke="${lb%200?'var(--slate-100)':'var(--slate-200)'}"/>`;
  if(lb%200===0)html+=tick(39,y(lb)+4,lb,'end');
 }
 const envelope=Balance.limits.map(([cg,lb])=>x(cg)+','+y(lb)).join(' ');
 html+=`<polygon points="${envelope}" fill="var(--envelope-fill)" fill-opacity=".78" stroke="var(--envelope)" stroke-width="2"/>
  <path d="M${x(139.1+4.1*7/9)} ${y(3400)}H${x(148.1)}" stroke="var(--amber-700)" stroke-width="1.6" stroke-dasharray="6 4"/>`;
 const points=rows.filter(r=>chartPhases[r.phase]&&!offChart(r))
  .map(r=>({label:chartPhases[r.phase],color:'var(--phase-'+r.phase+')',phase:r.phase,x:x(r.cg),y:y(r.weight)}));
 const z=points.find(p=>p.phase==='zero'),t=points.find(p=>p.phase==='takeoff');
 if(z&&t)html+=`<line class="fuelSegment" x1="${z.x}" y1="${z.y}" x2="${t.x}" y2="${t.y}" stroke="var(--navy-800)" stroke-width="1.2" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`;
 // Reserve separate label rows even when the points coincide. Never move a data point.
 const occupied=[];
 let markers='',highlight='',labels='';
 for(const p of points){
  const left=p.x>x(150)-76,side=left?-1:1;
  let labelY=p.y;
  for(const offset of [0,-21,21,-42,42]){
   const at=p.y+offset;
   if(at<y(3700)-6||at>y(2000)+2||occupied.some(v=>Math.abs(at-v)<19))continue;
   labelY=at;break;
  }
  occupied.push(labelY);
  const labelX=p.x+side*(labelY===p.y?13:21);
  if(labelY!==p.y)html+=`<path d="M${p.x} ${p.y}L${labelX-side*3} ${labelY}" stroke="${p.color}" stroke-width="1"/>`;
  labels+=`<text x="${labelX}" y="${labelY+4.5}" text-anchor="${left?'end':'start'}" fill="${p.color}" font-size="13" font-weight="bold" stroke="var(--surface)" stroke-width="3" paint-order="stroke">${p.label}</text>`;
  const marker=`<circle data-point="${p.phase}" cx="${p.x}" cy="${p.y}" r="5.5" fill="${p.color}" stroke="var(--surface)" stroke-width="1.6"/>`;
  if(selected===p.phase)highlight=`<circle cx="${p.x}" cy="${p.y}" r="9" stroke="${p.color}" fill="none" stroke-width="1.8"/>`+marker;
  else markers+=marker;
 }
 svg.innerHTML=html+markers+highlight+labels;
}
function offChart({ cg, weight }) {
  return !Number.isFinite(cg) || !Number.isFinite(weight) || cg < 136 || cg > 150 || weight < 2000 || weight > 3700;
}
// Display only. Retain the original decimal strings for editing and calculations.
function showNumber(input,editing){
 const v=inputValue(input.dataset.k);
 const display=!editing&&valid(v)?fmt(Number(v)).replaceAll(',',''):String(v??'');
 if(input.value!==display){
  input.value=display;
  if(editing)input.select();
 }
}
for(const event of ['focusin','focusout'])document.addEventListener(event,e=>{
 if(e.target.matches('.load input.number'))showNumber(e.target,event==='focusin');
});
function update(){
 calculateTrip();
 if(page==='input')syncInputTwy();
 const plan=legs[activeLeg],leg=legLabel(activeLeg);
 if(!$('#flightLeg'))$('#legSlot').textContent=routeLabel(activeLeg);
 out('leg',leg);out('flightDate',data.date||'—');
 if(page==='input')for(const n of [1,2,3]){
  const {input,result:r}=legs[n];
  const group=$('#burnLeg'+n),error=group.querySelector('.burnError');
  const mode=input.burnMode;
  group.querySelector('[data-method][value="'+mode+'"]').checked=true;
  for(const pane of group.querySelectorAll('[data-mode]'))pane.hidden=pane.dataset.mode!==mode;
  out('loaded'+n,input.fuel===''?'—':fmt(Number(input.fuel)));
  out('remaining'+n,fmt(r?.remaining));
  let used,problem='';
  try{used=Balance.fuelUsed(input)}catch(e){
   const entries=mode==='nav'?[input.burn]:[input.hours,input.minutes];
   if(entries.some(v=>String(v??'').trim()))problem=e.message;
  }
  if(!problem&&r?.incomplete&&input.taxi&&Number.isFinite(used))problem=r.incomplete;
  out('used'+n,fmt(used));
  error.textContent=problem;
  error.hidden=!problem;
 }
 if(page==='input')syncLegRequirements();
 let message=plan.error?'第'+plan.source+'レグ　'+plan.error:
 [ ...result.warnings,...result.rows.flatMap(r=>r.issues.map(t=>phases[r.phase]+'　'+t))].join(' ／ ');
 showStorageStatus();
 if($('#inlineMessage')){
  $('#inlineMessage').textContent=message;
  $('#inlineMessage').hidden=!message;
 }
 out('emptyWt',fmt(val('empty')));out('emptyMo',fmt(val('index'),2));
 for(let i=0;i<4;i++)out('seatWt'+i,fmt(val('seat'+i)));

 out('code',data.code||'未選択');
 const kg=bags();
 out('count',kg?kg.count+' 人':'—');

 out('emptyArm',val('empty')>0?fmt(val('index')*1000/val('empty')):'—');
 for(let i=0;i<4;i++)out('m'+i,fmt(val('seat'+i)*(i<2?143.5:180)/1000,2));
 const bagWeight=kg?.weight;
 out('bag',fmt(bagWeight));
 out('bagMo',fmt(bagWeight*208/1000,2));
 out('burnSource',current.burnMode==='time'?'FLT TIME':'NAV B/O');
 out('loaded',fmt(val('fuel')));

 let fuelUsed;
 try{fuelUsed=Balance.fuelUsed(current)}catch{ /* Incomplete inputs leave the W&B row blank. */ }
 out('used',fmt(fuelUsed));
 out('taxiGal',fmt(result?.taxi/6));
 for(const [k,w] of [['fuel',val('fuel')*6],['taxi',-result?.taxi],['burn',-fuelUsed*6]]){
  out(k+'Wt',fmt(w+0));out(k+'Mo',fmt(w*154.9/1000+0,2));
 }
 for(const k of Object.keys(phases)){
  const r=result?.rows.find(r=>r.phase===k);
  $('.total.'+k)?.classList.toggle('exceeded',!!r?.issues.length);
  out(k+'Wt',fmt(r?.weight));out(k+'Mo',fmt(r?.index,2));out(k+'Cg',fmt(r?.cg));
 }
 if($('#chart')){
  for(const el of all('.load input.number'))if(document.activeElement!==el)showNumber(el,false);
  draw(result?.rows??[]);
 }
 all('[data-phase]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.phase===selected));
}
let page;
function render(){
 calculateTrip();
 $('#legSlot').innerHTML=['balance','airport','settings'].includes(page)?legPicker():'';
 $('nav').innerHTML=Object.entries(sheets).map(([k,t])=>`<button data-go="${k}" aria-pressed="${page===k}">${t}</button>`).join('');
 $('#sheet').innerHTML=({balance:wb,input:flightPage,settings:settingsPage,airport:airportPage,help})[page]();
 document.body.dataset.page=page;
 if(page==='balance'){
  for(const el of all('.layout [data-k]'))el.required=/^(date|code|pick0|seat[0-3]|fuel)$/.test(el.dataset.k);
 }
 update();
 refreshAirport();
 Kyushu.mounted();
}
function go(next,push=true){
 clearTimeout(toastTimer);
 $('#toast').textContent='';
 editPlane='';editGrade='';
 if(next==='takeoff'||next==='landing'){selected=next;next='balance'}
 if(next==='reverse')next='airport';
 if(['list','people'].includes(next))next='settings';
 if(page==='settings'&&flightError&&!pendingSync){
  // Master updates were deferred to keep the settings form and unsaved flight intact.
  try{refreshMasters(loadPrefs(),false)}
  catch{flightError='フライトは未保存です。名簿・設定の変更を反映できませんでした。'}
 }
 page=Object.hasOwn(sheets,next)?next:'input';
 editing=null;
 if(pendingSync){
  prefs=loadPrefs();
  loadFlight();
 }
 if(push&&location.protocol!=='file:')history.pushState(null,'',location.pathname+'?view='+page);
 render();
 window.scrollTo(0,0);
 $('nav [aria-pressed=true]').scrollIntoView({block:'nearest',inline:'nearest'});
}
function editFlight(e){
 const k=e.target.dataset.k;
 if(k.startsWith('pick')){chooseSeat(k,e.target.value);return}
 if(k==='code'){Object.assign(data,plane(e.target.value));update();return}
 if(/^(seat|name)[0-3]$/.test(k)){
  const i=k.slice(-1);
  saveSeat(i,'once',k.startsWith('name')?e.target.value:current['name'+i],k.startsWith('seat')?e.target.value:current['seat'+i]);
  if($('#inheritSeats'))$('#inheritSeats').hidden=false;
 }else data[k]=e.target.value;
 Kyushu.changed(k);
 if(page==='airport'){drawDistances();return}
 if(['dep','dest','to2','to3'].includes(k)){
  if(k==='dep'){data.intersection='通常';data.oppIntersection='通常'}
  const follow={dest:'from2',to2:'from3'}[k];
  if(follow){data[follow]=data[k];Kyushu.changed(follow)}
  if(k==='dest'){data.destTwy=data.destOppTwy='通常'}
  for(const key of [k,follow].filter(Boolean))data[key+'Twy']=data[key+'OppTwy']='通常';
  if(endpoints(activeLeg).some(r=>r===k||r===follow))setLeg(activeLeg);
  const open=all('details[open]').map(el=>el.id);
  const y=scrollY;
  render();
  all('details').forEach(el=>el.open=open.includes(el.id));
  window.scrollTo(0,y);
  $('[data-k="'+k+'"]').focus({preventScroll:true});
  return;
 }
 all('[data-k="'+k+'"]').forEach(el=>{if(el!==e.target)el.value=e.target.value});
 update();
}
document.addEventListener('input',e=>{
 if(!e.target.dataset.k)return;
 editFlight(e);
 saveFlight();
});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b)return;
 if(b.id==='handoff'){openHandoff();return}
 if(b.dataset.legLink){setLeg(Number(b.dataset.legLink));go('balance');return}
 if(b.id==='inheritSeats'){overrides[activeLeg]={};render();saveFlight();return}
 const {go:target,phase}=b.dataset;
 if(target){
  go(target);
  if(b.dataset.anchor){
   const section=document.getElementById(b.dataset.anchor);
   section?.scrollIntoView({block:'center'});
   const focusTarget=section?.control||section?.querySelector('[data-mode]:not([hidden]) input')||section;
   focusTarget?.focus({preventScroll:true});
  }
 }
 if(phase){selected=phase;update()}

 if(b.id==='clear'&&confirm('新しいフライトを始めますか？ 保存済みの設定は残ります。')){
  if(!saveFlight(true))return;
  loadFlight();
  activeLeg=1;airportRole='dep';showReverse=false;selected='takeoff';
  go('input');
 }
});
document.addEventListener('change',e=>{
 if(e.target.dataset.method){
  const n=Number(e.target.dataset.method);
  data[activeKey('burnMode',n)]=e.target.value;
  update();saveFlight();
 }
 if(e.target.id==='flightLeg'){setLeg(Number(e.target.value));render()}
});
function restore(){go(new URLSearchParams(location.search).get('view'),false)}
window.addEventListener('popstate',restore);
// Fit the whole workbook to narrower windows. Keep the browser's native pinch zoom.
function fitWorkbook(){
 const root=document.documentElement;
 const base=parseFloat(getComputedStyle(document.body).minWidth);
 const scale=Math.min(1,Math.max(.75,root.clientWidth/base));
 if(!Number.isFinite(scale))return;
 document.body.style.setProperty('--sheet-scale',String(scale));
 if($('#chart'))draw(result?.rows??[]);
}
fitWorkbook();
window.addEventListener('resize',fitWorkbook);
// Refresh a clean tab after another tab changes or clears the flight.
// Never replace unsaved edits or a settings form in progress.
function syncFlight(){
 if(pendingSync||storageError)return;
 try{
  const nextPrefs=loadPrefs();
  if(flightError){
   if(page!=='settings')refreshMasters(nextPrefs);
   return;
  }
  if(!storageError&&flightUnchanged()&&JSON.stringify(nextPrefs)===JSON.stringify(prefs))return;
  if(page==='settings'){
   pendingSync=true;
   flightError='別の画面で保存内容が変わりました。再読み込みしてください。';
   showStorageStatus();
   return;
  }
  prefs=nextPrefs;
  loadFlight();
  render();
 }catch{
  flightError='保存されたフライトを復元できませんでした。';
  showStorageStatus();
 }
}
window.addEventListener('storage',e=>{if([storeKey,flightKey,resetKey,null].includes(e.key))syncFlight()});
window.addEventListener('pageshow',e=>{if(e.persisted)syncFlight()});
loadFlight();
restore();
