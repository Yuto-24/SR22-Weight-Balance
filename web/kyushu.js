"use strict";

// Same release boundary and five fields as kyushu-wx /airports/.
const Kyushu = (() => {
  const source = "https://kyushu-wx.yuto24.com/airports/";
  const names = { RJFM:"宮崎", RJFK:"鹿児島", RJFU:"長崎", RJFT:"熊本", RJFG:"種子島", RJFO:"大分", RJFS:"佐賀" };
  const hours = Array.from({length:9}, (_,i)=>String(9+i).padStart(2,"0")+"00");
  const stamp = (time) => time.slice(0,2)+":"+time.slice(2);
  // 15:00 JST = 06:00 UTC, or midnight on the next published day after adding 18 hours.
  const day = (now = Date.now()) => new Date(now+18*3600000).toISOString().slice(0,10);
  function parse(payload, target) {
    if(payload?.date_jst!==target) throw Error("対象日の予報はまだ配信されていません。");
    const forecasts = new Map();
    if(!Array.isArray(payload.forecasts)||payload.forecasts.length>63) throw Error("予報の形式が異なります。");
    for (const record of payload.forecasts) {
      const {airport,time,rwy,wind,temp,qnh,model_run_utc:run} = record||{};
      const key = airport+":"+time;
      if (typeof airport!=="string"||!Object.hasOwn(names,airport)||!hours.includes(time)||forecasts.has(key)
        ||typeof rwy!=="string"||!/^(0[1-9]|[12]\d|3[0-6])$/.test(rwy)
        ||typeof wind!=="string"||!/^\d{5}$/.test(wind)||Number(wind.slice(0,3))>360
        ||!Number.isInteger(temp)||typeof qnh!=="string"||!/^\d{4}$/.test(qnh)
        ||typeof run!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(run)
        ||!Number.isFinite(Date.parse(run))||new Date(run).toISOString().replace(".000Z","Z")!==run)
        throw Error("予報データを確認できません。");
      forecasts.set(key,{airport,time,rwy,wind,temp,qnh,run});
    }
    return forecasts;
  }
  const routes = {
    dep:["dep","depRWY","depWind","depTemp","depQnh"],
    dest:["dest","destRWY","destWind","destTemp","destQnh"],
  };
  for(const leg of [2,3]){
    routes["from"+leg]=["from"+leg,"rwy"+leg,"wind"+leg,"temp"+leg,"qnh"+leg];
    routes["to"+leg]=["to"+leg,"destRwy"+leg,"destWind"+leg,"destTemp"+leg,"destQnh"+leg];
  }
  const targets=Object.keys(routes);
  const applied=new Map(),undo=new Map();
  // Preserve which fields still belong to a forecast, without caching the feed.
  function sources(){
    return Object.fromEntries(Array.from(applied,([route,entry])=>
      [route,{...entry,edited:[...entry.edited]}]));
  }
  function restoreSources(input,saved){
    if(!saved||typeof saved!=="object"||Array.isArray(saved))throw Error();
    const entries=[];
    for(const route of targets){
      const time=input[route+"Time"],entry=saved[route];
      if(!time&&!entry)continue;
      const keys=routes[route].slice(1);
      if(!hours.includes(time)||!Object.hasOwn(names,input[route])||
        entry?.time!==time||entry.code!==input[route]||!input.date||entry.date!==input.date||
        !RunwayPerformance.directions(entry.code).includes(entry.rwy)||
        !Array.isArray(entry.edited)||entry.edited.some(key=>!keys.includes(key)))throw Error();
      entries.push([route,{...entry,edited:new Set(entry.edited)}]);
    }
    for(const [route,entry] of entries)applied.set(route,entry);
  }
  let status="idle", message="", records=new Map(), date="", controller;
  function invalidate(k){
    for(const route of targets)if(k==="date"||routes[route].includes(k))undo.delete(route);
    for(const [route,entry] of applied){
      const [airport,...keys]=routes[route];
      if(k==="date"||k===airport){
        for(const key of keys)if(!entry.edited.has(key))data[key]="";
        applied.delete(route);
      }else if(keys.includes(k)){
        entry.edited.add(k);
        if(entry.edited.size===keys.length){applied.delete(route);data[route+"Time"]="";}
      }
    }
  }
  function forget(route){
    applied.delete(route);
    undo.delete(route);
  }
  function current(){return status==="ready"&&day()===date}
  function summary(route){
    const e=applied.get(route);
    const [,,wind,temp,qnh]=routes[route].map(key=>String(data[key]??'').trim());
    const time=data[route+'Time'];
    const stale=e&&(e.date!==day()||e.date!==data.date);
    const state=stale?'予報対象日外':e?.edited.size?'一部手入力':!e&&(wind||temp||qnh)?'手入力':'';
    const item=(key,label,value)=>'<div><dt>'+label+'</dt><dd data-weather="'+key+'">'+esc(value||'—')+'</dd></div>';
    return '<dl class="airportWeather">'+
      item('time','時刻 JST',time?stamp(time):'')+item('rwy','予想 RWY',e?.rwy)+
      item('wind','風（磁方位）',/^\d{5}$/.test(wind)?wind.slice(0,3)+'° / '+Number(wind.slice(3))+' kt':'')+
      item('temp','気温',/^-?\d+(\.\d+)?$/.test(temp)?temp+' °C':'')+
      item('qnh','QNH',/^\d{4}$/.test(qnh)&&Number(qnh)?(Number(qnh)/100).toFixed(2)+' inHg':'')+
      '</dl>'+(state?'<small class="wxStatus">'+state+'</small>':'');
  }
  function info(route){
    const code=data[route],supported=Object.hasOwn(names,code);
    if(!code)return "空港を選択してください。";
    if(!supported)return "予報対象外";
    if(data.date!==day())return "予報対象日は "+day();
    if(status==="error")return message;
    if(status==="loading"||status==="idle")return "予報を取得中…";
    if(!current())return "配信対象日が変わりました。再取得してください。";
    if(!hours.some(t=>records.has(code+":"+t)))return "予報なし";
    return "";
  }
  function block(route){
    return '<div class="timeCell" data-forecast="'+route+'"></div>';
  }
  function widget(route){
    const reason=info(route),code=data[route],time=data[route+'Time']||'';
    const missing=time&&!records.has(code+":"+time);
    const why=code?(reason||(missing?'指定時刻の予報なし':'')):'';
    const options=(time&&!hours.includes(time)?'<option selected value="'+time+'">'+stamp(time)+'</option>':'')+hours.map(t=>'<option value="'+t+'"'+(records.has(code+":"+t)?'':' disabled')+(time===t?' selected':'')+'>'+stamp(t)+(records.has(code+":"+t)?'':' 欠測')+'</option>').join('');
    return '<label>時刻 JST<select aria-label="'+route+' 予報時刻 JST" data-wx-time="'+route+'"'+(reason?' disabled':'')+'>'+
     '<option value="" disabled'+(time?'':' selected')+'>選択</option>'+options+'</select></label>'+
     (undo.has(route)?'<button class="link" data-undo-wx="'+route+'">元に戻す</button>':'')+
     (why&&status!=='loading'&&!undo.has(route)?'<button class="link" data-manual-wx="'+route+'">手入力</button>':'')+
     (why?'<small role="status">'+why+'</small>':applied.get(route)?.edited.size?'<small>一部手修正</small>':'');
  }
  function draw(){
    const widgets=document.querySelectorAll('[data-forecast]');
    widgets.forEach(el=>el.innerHTML=widget(el.dataset.forecast));
    if(widgets.length)syncLegRequirements();
    document.querySelectorAll('[data-source-wx]').forEach(el=>el.innerHTML=summary(el.dataset.sourceWx));
  }
  async function load(){
    if(status==="loading")return;
    status="loading";records.clear();draw();
    const target=day();
    controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch(source+'latest.json',{cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response.ok)throw Error();
      const parsed=parse(await response.json(),target);
      if(day()!==target)throw Error("対象日が変わりました。");
      status="ready";date=target;records=parsed;
    }catch(e){
      status="error";
      message=/^(対象日|予報)/.test(e.message)?e.message:"予報を取得できませんでした。";
    }finally{
      clearTimeout(timeout);
      draw();
    }
  }
  function mounted(){
    if(document.querySelector('[data-forecast]')&&(status==='idle'||status==='ready'&&day()!==date))load();
    else draw();
  }
  function restoreWeather(route){
    const prior=undo.get(route);
    if(!prior)return;
    undo.delete(route);
    if(prior.entry)applied.set(route,prior.entry);
    else applied.delete(route);
    data[route+"Time"]=prior.time;
    write(route,prior.values);
  }
  function apply(route,time){
    const code=data[route];
    const r=info(route)?null:records.get(code+":"+time);
    const keys=routes[route].slice(1);
    undo.set(route,{time:data[route+"Time"]||"",entry:applied.get(route),values:keys.map(k=>data[k])});
    data[route+"Time"]=r?time:"";
    if(!r){
      const prev=applied.get(route);
      applied.delete(route);
      write(route,keys.map(k=>prev&&!prev.edited.has(k)?'':data[k]));
      return;
    }
    applied.set(route,{date,time,code,rwy:r.rwy,edited:new Set()});
    write(route,[r.rwy,r.wind,String(r.temp),r.qnh]);
  }
  function write(route,values){
    const keys=routes[route].slice(1);
    keys.forEach((key,i)=>{
      data[key]=values[i];
      const el=document.querySelector('[data-k="'+key+'"]');
      if(el)el.value=values[i]??"";
    });
    update();draw();saveFlight();
    document.querySelector('[data-wx-time="'+route+'"]')?.focus({preventScroll:true});
  }
  function changed(key){
    if(key==="date"||targets.includes(key)){
      invalidate(key);
      for(const route of targets)if(key==="date"||key===route){
        data[route+"Time"]="";
        for(const field of routes[route].slice(1)){
          if(key===route)data[field]="";
          const el=document.querySelector('[data-k="'+field+'"]');
          if(el)el.value=data[field]??'';
        }
      }
      mounted();
    }else if(targets.some(r=>routes[r].includes(key))){
      invalidate(key);draw();
    }
  }
  if(typeof document!=="undefined"){
    document.addEventListener("change",e=>{
      const route=e.target.dataset.wxTime;
      if(route)apply(route,e.target.value);
    });
    document.addEventListener("click",e=>{
      const button=e.target.closest("button");
      if(!button)return;
      if(button.hasAttribute("data-refresh-wx"))load();
      if(button.dataset.manualWx){
        const key=routes[button.dataset.manualWx][1];
        const field=document.querySelector('[data-k="'+key+'"]');
        field.closest('details').open=true;
        field.focus({preventScroll:true});
        field.scrollIntoView({block:'center'});
      }
      if(button.dataset.undoWx)restoreWeather(button.dataset.undoWx);
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)mounted()});
    setInterval(()=>{if(!document.hidden&&status==='ready'&&day()!==date)mounted()},60000);
  }
  return {day,parse,block,mounted,changed,forget,sources,restoreSources,fields:route=>routes[route],reset:()=>{applied.clear();undo.clear()}};
})();
if(typeof module!=="undefined")module.exports=Kyushu;
