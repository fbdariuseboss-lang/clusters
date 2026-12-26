'use strict';
/* Citiri suplimentare, DOAR CITIRE: butonul BC, ACC/Distronic, consum, temperatura uleiului din cutie,
   autonomia electrica si puterea/cuplul din afisajul Sport BMW. Numele semnalelor sunt din catalogul masinii.
   Fiecare interfata e pornita abia cand bordul ales o foloseste (sau cand deschizi logurile), ca sa nu
   incarce masina degeaba. NECONFIRMATE pe X4 M: liniile din loguri arata ce vine de fapt. */

var SCALE=[80,160,240,320,400,480,560,640,720,800,880,960,120,200,40];   // enum scalare afisaj Sport -> capatul cadranului
var EGS={ ecu:0x18, did:'6000', bytes:1, at:0, factor:1, offset:-40, min:-39, max:180, timeoutMs:1000 };
var DDE={ ecu:0x12, did:'46F0', bytes:1, at:0, factor:1, offset:-40, min:-39, max:180, timeoutMs:1000 };

function find(o,key,depth){
  if(!o || typeof o!=='object') return undefined;
  if(o[key]!==undefined) return o[key];
  if((depth||0)>2) return undefined;
  for(var k in o){ var r=find(o[k],key,(depth||0)+1); if(r!==undefined) return r; }
  return undefined;
}
function num(x){ return typeof x==='number' && isFinite(x); }
/* KILOMETRAJ TOTAL: nu stim in ce camp il trimite masina, asa ca cautam in obiectele deja citite (BasicDataSet, bcData, interfata de raza) orice camp numeric
   al carui nume seamana cu kilometraj / odometru. Cheia gasita si valoarea apar in loguri (CITIRE DATE); numele campurilor din BasicDataSet (fara valori) la fel. */
var ODO={ key:'', val:NaN, at:0, keys:'' }, ODO_RE=/mileage|odometer|kilometer|kmstand|km_stand|totaldist|distancetotal|overalldist|gesamtstrecke|laufleistung/i;
function scanOdo(v, tag){
  var found=null, names=[];
  (function walk(o, d, p){
    if(!o || typeof o!=='object' || d>4) return;
    for(var k in o){ var x=o[k];
      if(x && typeof x==='object'){ walk(x, d+1, p+k+'.'); continue; }
      if(/^\d+$/.test(k)) continue;
      if(names.length<45) names.push(k);
      if(!found && ODO_RE.test(k) && typeof x==='number' && isFinite(x) && x>=0) found={ k:p+k, v:x };
    }
  })(v, 0, '');
  if(found){ ODO.key=tag+'.'+found.k; ODO.val=found.v; ODO.at=Date.now(); }
  if(tag==='BasicDataSet' && names.length) ODO.keys=names.join(' ');
}
function short(v){ try { return JSON.stringify(v).slice(0,200); } catch(e){ return String(v); } }

module.exports=function(deps){
  var on={}, X={};
  var bc={ last:null, seen:[], presses:0, at:0 };
  var sp={ pKw:null, tNm:null, pPct:null, tPct:null, raw:'nu a venit', rawS:'nu a venit' };
  var acc={ lim:0, state:0, mod:0, wheel:0, hadWheel:false, set:NaN, bars:NaN, raw:'nu a venit' };
  var cons={ cur:NaN, avg:NaN, elCur:NaN, elAvg:NaN, speed:NaN, unit:'', tip:null, raw:'nu a venit', fields:'', all:[] };
  var gb={ basic:null, basicFirst:null, basicOk:false, uds:null, udsAt:0, fails:[0,0], busy:false, since:0, why:'-' };
  var er={ km:NaN, raw:'nu a venit' };

  /* ---- BC (capatul manetei de semnalizare): bitul 64 cat e apasat; 1/2/4/8 = semnalizarea, deci cu semnal vine ex. 72 ---- */
  function onStalk(v){
    var x=find(v,'operationColumnStalks'); if(x===undefined) return;
    if(bc.seen.length<8 && bc.seen.indexOf(x)<0){ bc.seen.push(x); deps.note('BC maneta valoare noua: '+x); }
    var down=function(n){ return n>0 && n<128 && (n&64)!==0; };   // 255 = valoare invalida
    if(down(x) && !down(bc.last) && Date.now()-bc.at>300){ bc.at=Date.now(); bc.presses++; deps.next(); }
    bc.last=x;
  }

  /* ---- afisajul Sport: % din cadran x capatul cadranului ---- */
  function scaleOf(x,torque){
    if(typeof x==='string'){ var m=/^_(\d+)$/.exec(x); return m && (torque || m[1]!=='5') ? 8*Number(m[1]) : null; }
    return num(x) && x>=0 && x<(torque?15:14) ? SCALE[x] : null;
  }
  X.feedScaling=function(v){ if(!v) return; sp.rawS=short(v);
    var p=scaleOf(find(v,'displaySportEnginePowerBaseScalingValue'),false), t=scaleOf(find(v,'displaySportEngineTorqueBaseScalingValue'),true);
    if(p!==null) sp.pKw=p; if(t!==null) sp.tNm=t; };
  X.feedSport=function(v){ if(!v) return; sp.raw=short(v);
    var p=v.displaySportEnginePower, t=v.displaySportEngineTorque;
    if(num(p) && num(t) && p<=100 && t<=100){ sp.pPct=p; sp.tPct=t; } else { sp.pPct=null; sp.tPct=null; } };
  /* -> {kw, nm} ca pe afisajul BMW, sau null (atunci ramane calculul din cuplu x turatie) */
  X.sport=function(){
    if(sp.pPct===null || !sp.pKw || !sp.tNm) return null;
    var full=deps.units().power==='hp' ? sp.pKw/1.35962 : sp.pKw;   // cadranul e in unitatea de putere a masinii (CP sau kW)
    return { kw:sp.pPct/100*full, nm:sp.tPct/100*sp.tNm };
  };

  /* ---- volanul asistentului: 0 nimic, 1 gri, 2 verde, 3 galben (pune mana), 4 rosu (preia) ----
     Numerele sunt cele din aplicatia prietenului (cu acordul lui); numele de pe masina inca nu le-am vazut. */
  function wheelOf(w,hands){
    var s=0;
    if(typeof w==='number') s={ 1:1, 2:2, 4:3, 8:4 }[w]||0;
    else if(typeof w==='string'){ var t=w.toUpperCase(); s=/OFF|NONE|INVALID/.test(t)?0:/RED|TOR/.test(t)?4:/YELLOW|HOR/.test(t)?3:/GREEN/.test(t)?2:/GR[AE]Y|STANDBY|INACTIVE|PASSIVE/.test(t)?1:/ACTIVE/.test(t)?2:1; }
    return (s===1||s===2) && (hands===1||hands===true) ? 3 : s;
  }
  /* volanul de pe bord, ca la BMW: cu limitatorul dispare; la cancel e gri; banda pierduta = ce trimite masina (galben),
     apoi gri pana o citeste iar */
  function wheelShown(){
    if(acc.lim) return 0;
    if(acc.wheel>=3) return acc.wheel;
    if(!acc.state || acc.mod===1) return 0;   // doar distanta: fara volan
    if(acc.state===1) return acc.hadWheel||acc.wheel ? 1 : 0;
    return acc.wheel || (acc.hadWheel ? 1 : 0);
  }
  /* ---- ACC / limitator: 0 oprit, 1 in asteptare, 2 activ ---- */
  function onAssist(v){
    acc.n=(acc.n||0)+1;
    noteDisplay(v,'',0);
    noteLim(v);
    var sym=find(v,'ldmSym');
    // viteza setata se ia si de la limitator (nu doar ACC), cat timp functia nu e oprita
    if(sym===undefined){ acc.raw='a venit fara ldmSym: '+Object.keys((v&&v.functionalLibraryData)||v||{}).slice(0,12).join(','); return; }
    var col=find(v,'ldmSymColor'), set=find(v,'cruiseCtrlSpeedHUD'), bars=find(v,'accBarsHUD');
    acc.raw='sym='+sym+' col='+col+' set='+set+' bars='+bars+' symACC='+find(v,'symbolACC')+' statusLimiter='+find(v,'statusLimiter')+' volan='+find(v,'steeringWheel')+' maini='+find(v,'ldmHandsSymbol');
    acc.wheel=wheelOf(find(v,'steeringWheel'), find(v,'ldmHandsSymbol'));
    /* pe masina valorile vin ca NUME (LDM_SYM_ACC_ASSIST, LDM_ACTIVE, LDM_OFF); pe alte versiuni ca numere */
    var isAcc, isLim, on, full;
    /* limitatorul e "SLD" (7-12 ca numar); are si el variante _ASSIST / _AUTO, deci nu trebuie luat drept ACC */
    if(typeof sym==='string'){ isLim=/SLD|LIM/i.test(sym); isAcc=!isLim && /ACC|ASSIST|DCC/i.test(sym); full=/ASSIST_ASSIST/i.test(sym); }
    else { isAcc=(sym>=1&&sym<=5)||(sym>=35&&sym<=37)||(sym>=67&&sym<=69); isLim=sym>=7&&sym<=12; full=false; }
    if(typeof col==='string') on=/OFF|NONE|INVALID/i.test(col) ? 0 : /INACTIVE|STANDBY|PASSIVE|INTERRUPT/i.test(col) ? 1 : /ACTIVE|OVERRIDE|CRITICAL/i.test(col) ? 2 : 1;
    else on=(col===1||col===2||col===4) ? 2 : col===3 ? 1 : 0;
    if(!on && typeof sym==='string' && (isAcc||isLim)) on=1;   // ACC / limitator ales dar oprit din Cancel: ramane gri
    acc.state=isAcc ? on : 0;
    acc.lim=isLim ? on : 0;   // 0 oprit, 1 asteptare, 2 activ
    acc.mod=!acc.state ? 0 : full ? 2 : 1;   // 1 = doar distanta, 2 = cu asistentul de directie
    acc.set=on && num(set) && set>=1 && set<=330 ? set : NaN;
    acc.bars=acc.state && num(bars) && bars>=1 && bars<=4 ? bars : NaN;
    if(!acc.state) acc.hadWheel=false; else if(acc.state===2 && (acc.wheel>0 || acc.mod===2)) acc.hadWheel=true;   // directia a fost in joc
  }

  /* ---- LIMITATORUL de viteza (LIM): inca nu stim ce trimite masina -> tinem istoric cu tot ce se schimba in datele de asistenta ---- */
  var lm={ prev:null, ev:[], combos:[], keys:[], noisy:{} };
  function flat(o,p,out,d){ if(!o || typeof o!=='object' || d>3) return out;
    for(var k in o){ var v=o[k], n=p?p+'.'+k:k; if(v!==null && typeof v==='object') flat(v,n,out,d+1); else out[n]=String(v).slice(0,40); } return out; }
  function noteLim(v){
    var now=flat((v&&v.functionalLibraryData)||v,'',{},0), t=new Date().toISOString().slice(11,19), ch=[], k;
    lm.keys=Object.keys(now);
    var c='sym='+find(v,'ldmSym')+' col='+find(v,'ldmSymColor')+' symACC='+find(v,'symbolACC');
    var set=find(v,'cruiseCtrlSpeedHUD'), hit=null, i;
    for(i=0;i<lm.combos.length;i++) if(lm.combos[i].c===c) hit=lm.combos[i];
    if(!hit){ lm.combos.push(hit={ c:c, t:t, set:[] }); if(lm.combos.length>10) lm.combos.shift(); }
    if(hit.set.indexOf(set)<0){ hit.set.push(set); if(hit.set.length>4) hit.set.shift(); }
    if(lm.prev) for(k in now) if(now[k]!==lm.prev[k]){
      lm.noisy[k]=(lm.noisy[k]||0)+1;
      if(lm.noisy[k]<=25) ch.push(k.split('.').pop()+':'+lm.prev[k]+'>'+now[k]);   // ce se schimba fara oprire nu mai e notat
    }
    lm.prev=now;
    if(ch.length){ lm.ev.push(t+' '+ch.slice(0,8).join(' ')); if(lm.ev.length>10) lm.ev.shift(); }
  }
  function limiterLines(){
    var L=['NOU LIMITATOR acum: '+(acc.n?acc.raw:'datele de asistenta nu au venit')+' | citiri='+(acc.n||0)];
    lm.combos.forEach(function(x){ L.push(('NOU LIMITATOR vazut '+x.t+' '+x.c+' set='+x.set.join(',')).slice(0,150)); });
    lm.ev.slice().reverse().forEach(function(e){ for(var i=0;i<e.length && i<200;i+=100) L.push('NOU LIMITATOR schimbare '+e.slice(i,i+100)); });
    var names=lm.keys.map(function(k){ return k.replace(/^functionalLibraryData\./,''); }).join(' ');
    for(var i=0;i<names.length && i<900;i+=100) L.push('NOU LIMITATOR campuri '+names.slice(i,i+100));
    return L;
  }

  /* ---- consum (calculatorul de bord): valorile sunt x10 ---- */
  var RESET={ INDIVIDUAL:1, REFUEL:2, CHARGE:3, STARTOFDRIVING:4, LONGTERM:5 };
  var TIP={ 1:3, 2:1, 3:4, 4:0, 5:2 };   // -> CONSUM_TIPURI din motor
  function en(x){ return num(x) ? x : RESET[String(x)]; }
  function val(x){ return num(x) && x>=0 && x<0xfffd ? x/10 : NaN; }
  function unitName(u){ if(u===1) return 'l/100km'; if(u===2||u===3) return 'mpg'; if(u===4) return 'km/l';
    var s=String(u).toUpperCase(); if(s==='CONSUMPTION_KM') return 'l/100km'; if(s==='CONSUMPTION_UK'||s==='CONSUMPTION_US') return 'mpg'; return /MPG/.test(s)?'mpg':/KM.?L$|KM_PER_L/.test(s)?'km/l':/100/.test(s)?'l/100km':''; }
  function onCons(v){
    cons.raw=short(v);
    try { scanOdo(v,'bcData'); } catch(e){}
    var list=find(v,'bcData')||find(v,'bcData3'); if(!list || !list.length) return;
    var act=en(find(v,'activeResetLogic')), e=null, i;
    for(i=0;i<list.length;i++) if(en(list[i].resetOption)===act) e=list[i];
    if(!e) return;
    var u=find(v,'consumption'); if(u===undefined) u=find(v,'currentConsumptionCombustion');
    cons.unit=unitName(u); cons.tip=TIP[act];
    cons.cur=val(e.consumptionCombustionCurrentDigit!==undefined ? e.consumptionCombustionCurrentDigit : e.currentConsumption);
    cons.avg=val(e.consumptionCombustionAverageDigit!==undefined ? e.consumptionCombustionAverageDigit : e.consumptionAverage);
    cons.elCur=val(e.consumptionElectricCurrentDigit);
    cons.elAvg=val(e.consumptionElectricAverageDigit!==undefined ? e.consumptionElectricAverageDigit : e.consumptionElectricAverage);
    cons.speed=val(e.speedAverage);
    /* TOATE campurile intrarii active (pagina Date calatorie: durata, distanta etc.) - le notam brut ca sa le mapam dupa o cursa */
    try { cons.fields=Object.keys(e).map(function(k){ var x=e[k]; return k+'='+(typeof x==='object'?JSON.stringify(x):x); }).join(' '); } catch(er){}
    try { cons.all=list.map(function(x){ return 'reset='+x.resetOption+' '+Object.keys(x).filter(function(k){ return /dist|time|zeit|dauer|duration|strecke|km|speed|travel|elapsed|trip/i.test(k); }).map(function(k){ return k+'='+x[k]; }).join(' '); }); } catch(er){}
  }

  /* ---- ulei cutie: intai din semnale (raw - 48); daca nu se schimba niciodata, prin diagnoza 0x22 ---- */
  /* frana de mana: inca nu stim ce valori trimite masina (nici pentru autohold) -> le notam brut in loguri */
  var hb={ raw:'nu a venit', seen:[] };
  function onHandBrake(v){
    hb.raw=short(v);
    var t=new Date().toISOString().slice(11,19), last=hb.seen[hb.seen.length-1];
    if(!last || last.v!==hb.raw){ hb.seen.push({ t:t, v:hb.raw }); if(hb.seen.length>6) hb.seen.shift(); }
  }
  function onBds(v){
    try { scanOdo(v,'BasicDataSet'); } catch(e){}
    var raw=find(v,'valueTemperatureTransmissionOil');
    if(!num(raw) || raw===255) return;
    if(gb.basicFirst===null) gb.basicFirst=raw; else if(raw!==gb.basicFirst) gb.basicOk=true;   // unele masini trimit mereu acelasi numar
    gb.basic=raw-48;
  }
  function gbTemp(){
    if(gb.basicOk) return gb.basic;
    return gb.uds!==null && Date.now()-gb.udsAt<60000 ? gb.uds : NaN;
  }
  function gbTick(){
    if(!on.gb || gb.basicOk || gb.busy || Date.now()-gb.since<20000) return;
    var cd=deps.carData(); if(!cd || cd.demo || !(cd.rpm>300)) return;
    var i=gb.fails[0]<3 ? 0 : (gb.fails[1]<3 && deps.isDiesel()) ? 1 : -1; if(i<0) return;
    gb.busy=true;
    deps.diagRead(i?DDE:EGS).then(function(t){
      gb.busy=false;
      if(num(t)){ if(gb.uds===null) deps.note('ulei cutie prin diagnoza '+(i?'DDE 46F0':'EGS 6000')+': '+t+' C'); gb.uds=t; gb.udsAt=Date.now(); gb.fails[i]=0; }
      else { gb.fails[i]++; gb.why='fara raspuns '+(i?'DDE':'EGS'); }
    }, function(e){ gb.busy=false; gb.fails[i]++; gb.why=String(e&&e.message||e); });
  }

  /* ---- limita de viteza (indicatorul recunoscut de masina): clasa x 5; 1 = limita, 2 = sfarsit de limita ---- */
  var sli={ v:0, unit:'kmh', raw:'nu a venit' };
  var SLI_W={ NICHT_VERFUEGBAR:0, BESCHRAENKUNG:1, AUFHEBUNG:2, UNGUELTIG:3 };
  /* loguri pentru limita: cate mesaje au venit, ultimele diferite (brut), ce mai apare in datele de afisaj si in catalogul masinii */
  var lim={ n:0, at:0, hist:[], disp:{}, cat:null, catState:'necitit', odo:[], ctx:[] };
  function hhmm(){ return new Date().toISOString().slice(11,19); }
  function noteSli(v){
    lim.n++; lim.at=Date.now();
    var raw; try { raw=JSON.stringify(v).slice(0,330); } catch(e){ raw=String(v); }
    var last=lim.hist[lim.hist.length-1];
    if(!last || last.raw!==raw){ lim.hist.push({ t:hhmm(), raw:raw }); if(lim.hist.length>5) lim.hist.shift(); deps.note('limita viteza: '+raw.slice(0,160)); }
  }
  var LIMKEY=/limit|sli|tsr|sign|sla|tempo|warnspeed|speedwarn/i;
  function noteDisplay(o,path,depth){
    if(!o || typeof o!=='object' || depth>3) return;
    for(var k in o){ var v=o[k], p=path?path+'.'+k:k;
      if(v!==null && typeof v==='object'){ noteDisplay(v,p,depth+1); continue; }
      if(!LIMKEY.test(k) || /ldmSym|symbolACC/i.test(k)) continue;
      var d=lim.disp[p]; if(!d){ if(Object.keys(lim.disp).length>=12) continue; d=lim.disp[p]=[]; }
      var x=String(v); if(d.indexOf(x)<0 && d.length<5) d.push(x); }
  }
  /* numele legate de limita din catalogul SOME/IP al masinii: citit o data, ca text, pe bucati (fara sa blocheze) */
  function searchCatalog(){
    if(lim.cat) return; lim.cat=[]; lim.catState='se citeste';
    require('fs').readFile(deps.catalogPath||'/etc/oap/someip/someip-interfaces.json','utf8',function(err,txt){
      if(err){ lim.catState='negasit ('+(err.code||err.message)+')'; return; }
      var re=/"([A-Za-z0-9_.]{3,120})"/g, want=/TrafficSign|SpeedLimit|LimitSpeed|Tempolimit|SpeedWarning|Limiter|ManualSpeed/i, pos=0, seen={}, seenO={}, oWant=/MileageVehicle|Odometer|DistanceTotal|KmStand|TotalDist|OverallDist|Laufleistung|TripMeter|TotalMileage/i, cWant=/MileageVehicle|DistanceTotal|Odometer/i, STEP=16384;
      (function step(){ var part=txt.substr(pos,STEP+200), m; re.lastIndex=0;
        while((m=re.exec(part))){ if(want.test(m[1]) && !seen[m[1]]){ seen[m[1]]=1; if(lim.cat.length<60) lim.cat.push(m[1]); }
          if(/MileageVehicleWrapper$/.test(m[1]) && txt.substr(pos+m.index-7,7)==='"type":' && lim.ctx.length<4){ var at=pos+m.index, back=txt.slice(Math.max(0,at-40000),at), ifs=back.match(/"(de\.bmw\.[A-Za-z0-9_.]{5,100})"/g)||[], itf='?', q; for(q=ifs.length-1;q>=0;q--) if(!/types/i.test(ifs[q])){ itf=ifs[q].replace(/"/g,''); break; } lim.ctx.push('USO '+itf+' | '+txt.substr(Math.max(0,at-80),80).replace(/\s+/g,' ')); }
          if(oWant.test(m[1]) && !seenO[m[1]]){ seenO[m[1]]=1; if(lim.odo.length<60) lim.odo.push(m[1]); } }
        pos+=STEP; if(pos<txt.length) setTimeout(step,8); else { txt=null; lim.catState='gata, '+lim.cat.length+' nume'; } })();
    });
  }
  function chunks(prefix,str){ var out=[], i; for(i=0;i<str.length && i<440;i+=100) out.push(prefix+str.slice(i,i+100)); return out; }
  function limitLines(){
    searchCatalog();
    var L=['NOU LIMITA VITEZA: '+(sli.v?sli.v+' '+sli.unit:'-')+' | '+sli.raw,
      'NOU LIMITA mesaje='+lim.n+(lim.n?' | ultimul acum '+Math.round((Date.now()-lim.at)/1000)+'s':' | semnalul TrafficSignRecognition nu a trimis nimic')+' | ascultat='+(on.sli?'da':'nu')];
    lim.hist.slice().reverse().forEach(function(h){ L=L.concat(chunks('NOU LIMITA '+h.t+' ', h.raw)); });
    var dk=Object.keys(lim.disp);
    L.push('NOU LIMITA in datele de afisaj: '+(dk.length?'':'nimic (citiri='+(acc.n||0)+')'));
    dk.forEach(function(k){ L.push('NOU LIMITA  '+k.slice(-70)+' = '+lim.disp[k].join(', ').slice(0,60)); });
    L.push('NOU LIMITA catalog: '+lim.catState);
    var names=(lim.cat||[]).join(' ');
    for(var i=0;i<names.length && i<900;i+=100) L.push('NOU LIMITA  '+names.slice(i,i+100));
    return L;
  }
  function onSli(v){
    noteSli(v);
    var c=find(v,'presentClassLimitSpeed'); if(c===undefined) return;
    var w=find(v,'presentWithdrawalLimitSpeed'), u=find(v,'unitOfMeasurementSpeedLimit');
    sli.raw='clasa='+c+' tip='+w+' unit='+u;
    if(typeof c==='string'){ var m=/^_(\d+)$/.exec(c); c=m?Number(m[1])/5 : c==='AUFHEBUNG_ALLES'?0 : /^GONG/.test(c)?29 : 255; }
    if(typeof w==='string') w=SLI_W[w];
    if(c===29) return;   // doar cerere de sunet: ramane limita dinainte
    sli.unit=(u===1||u==='MPH')?'mph':'kmh';
    sli.v=(w===1 && num(c) && c>=1 && c<=30 && c%1===0) ? c*5 : 0;   // orice altceva = nu stim, deci nimic
  }

  function onRange(v){ er.raw=short(v); try { scanOdo(v,'KombiIF'); } catch(e){} var x=find(v,'displayRangeElectricVehicle'); er.km=num(x) && x>=0 && x<=4000 && x!==0xffd ? x : NaN; }

  var MEDIA=require('./media_now.js')({ R:deps.R, op:deps.op, wanted:deps.coverWanted, watch:deps.watchPrivate });
  var GROUPS={
    media:  function(){ MEDIA.start(); },
    bc:     function(){ deps.watch('de.bmw.body.Light', { IndicatorSteeringColumn:onStalk }); },
    acc:    function(){ deps.watch('de.bmw.infotainment.displaydataserver.DisplayDataServer', { functionalLibraryData:onAssist }, 1000); },   // o intrebam in fiecare secunda: nu anunta singura
    cons:   function(){ deps.watch('de.bmw.infotainment.resetlogic.ResetLogic2', { bcDataAll:onCons }, 10000); },
    gb:     function(){ gb.since=Date.now(); deps.watch('de.bmw.infrastructure.analytics.BasicDataSet', { basicDataSet:onBds }, 5000); var t=setInterval(gbTick, 10000); if(t.unref) t.unref(); },
    sli:    function(){ deps.watch('de.bmw.dass.TrafficSignRecognition', { TrafficSignRecognition:onSli }, 2000); },
    hb:     function(){ deps.watch('de.bmw.infotainment.vehicle.CDS', { statusHandBrake:onHandBrake }, 2000); },
    erange: function(){ deps.watch('de.bmw.infotainment.KombiIF', { displayRangeElectricVehicle:onRange }, 10000); }
  };
  function start(g){ if(on[g]) return; on[g]=true; try { GROUPS[g](); } catch(e){ deps.note('semnal '+g+': '+(e&&e.message||e)); } }
  X.all=function(){ for(var g in GROUPS) start(g); };

  /* ce foloseste bordul ales (fara imagini: sirurile lungi sunt sarite) */
  var USES={ acc:/%acc|"signal":"acc|"signal":"volan"/, cons:/%consum|consum|%electric_consum|%viteza_med%|%unit_consumption%/, gb:/temp_cutie|%gearbox_temp%/, erange:/km_electric|%electric_range%/, sli:/%speed_limit%|limita_viteza|depasire_limita/, media:/%song%|%melodie%|%artist%|%album%|%media_|"signal":"media_|"mediaCover":true/ };
  X.need=function(design, widgets){
    if(widgets) start('bc');
    if(design){ start('hb'); start('sli'); start('acc'); }
    if(!design) return;
    var s; try { s=JSON.stringify(design.root||[], function(k,v){ return (typeof v==='string' && v.length>300) ? undefined : v; }); } catch(e){ return; }
    for(var g in USES) if(USES[g].test(s)) start(g);
  };

  X.fill=function(o){
    MEDIA.fill(o);
    o.acc=acc.state; o.volan=wheelShown(); o.acc_text=acc.lim||acc.state; o.acc_mod=acc.mod; o.acc_viteza=acc.set; o.acc_distanta=acc.bars; o.limitator=acc.lim;
    o.temp_cutie=gbTemp(); o.km_electric=er.km; if(ODO.at) o.km_total=ODO.val;
    if(isFinite(cons.cur)) o.consum=cons.cur; if(isFinite(cons.avg)) o.consum_med=cons.avg; if(cons.tip!=null) o.consum_tip=cons.tip;
    o.consum_tip_lipsa=cons.tip==null; o.consum_lipsa=!isFinite(cons.cur); o.consum_med_lipsa=!isFinite(cons.avg);
    o.consum_el=cons.elCur; o.consum_el_med=cons.elAvg; o.viteza_med=cons.speed; o.u_consum_txt=cons.unit||'l/100km';
    // limita in unitatea afisata pe bord; depasire = viteza reala (km/h) peste limita reala
    var shown=deps.units().speed||'kmh', lk=sli.v*(sli.unit==='mph'?1.609344:1);
    o.limita_viteza=!sli.v ? 0 : sli.unit===shown ? sli.v : Math.round(shown==='mph' ? lk/1.609344 : lk);
    o.depasire_limita=(sli.v && o.viteza>lk+0.5) ? 1 : 0;
    // o singura faza de pulsare (500ms), doar cat e ceva de pulsat: altfel nu redesenam degeaba
    o.puls=(o.volan>=3 || o.depasire_limita) ? (Math.floor(Date.now()/500)&1) : 0; o.volan_blink=o.volan>=3 ? o.puls : 0;
    return o;
  };
  X.key=function(s){ return [s.acc, s.volan, s.volan_blink, s.limitator, s.acc_mod, s.acc_viteza, s.acc_distanta, Math.round(s.temp_cutie), s.km_electric, s.consum_el, s.consum_el_med, s.viteza_med, s.u_consum_txt, s.melodie, s.artist, s.album, s.cover_src, s.media_trecut, s.media_total, s.limita_viteza, s.depasire_limita, s.puls, s.viteza_lipsa].join('/'); };

  function f(x){ return isFinite(x) ? String(Math.round(x*10)/10) : '-'; }
  /* DATE CALATORIE (durata, distanta...): campurile brute ale intrarii active din calculatorul de bord + cele cu dist/time/speed din toate intrarile */
  function tripLines(){
    var o=[], s=cons.fields||'', i;
    o.push('KM TOTALI MASINA: '+(ODO.at ? Math.round(ODO.val)+' km   (camp '+ODO.key+', valoare citita '+ODO.val+', acum '+Math.round((Date.now()-ODO.at)/1000)+'s)' : 'nu am gasit niciun camp de kilometraj in datele citite (inca)'));
    if(!ODO.at){ searchCatalog(); var on2=(lim.odo||[]).join(' '); o.push('km in catalogul masinii ('+lim.catState+'): '+(on2?'':'nimic gasit')); for(i=0;i<on2.length && i<330;i+=110) o.push('   '+on2.slice(i,i+110));
      (lim.ctx||[]).forEach(function(t,n){ for(i=0;i<t.length;i+=110) o.push((i?'   ':'ctx'+(n+1)+': ')+t.slice(i,i+110)); }); }
    if(!ODO.at){ var ks=ODO.keys||'(BasicDataSet nu a trimis nimic)'; for(i=0;i<ks.length && i<330;i+=110) o.push((i?'   ':'campuri BasicDataSet: ')+ks.slice(i,i+110)); }
    for(i=0;i<s.length && i<420;i+=105) o.push((i?'NOU DRUM ...  ':'NOU DRUM campuri activ: ')+s.slice(i,i+105));
    if(!s) o.push('NOU DRUM campuri activ: (nu a venit bcData)');
    (cons.all||[]).forEach(function(x){ o.push(('NOU DRUM '+x).slice(0,118)); });
    return o;
  }
  X.tripLines=function(){ X.all(); return tripLines(); };
  X.lines=function(){
    X.all();
    var s=X.sport();
    return limiterLines().concat(limitLines(), tripLines(), [
      'NOU BC: apasari='+bc.presses+' | valori vazute='+(bc.seen.join(' ')||'nu a venit'),
      'NOU FRANA acum: '+hb.raw,
      'NOU FRANA schimbari: '+(hb.seen.map(function(x){ return x.t+' '+x.v; }).join(' | ')||'niciuna'),
      'NOU ACC: citiri='+(acc.n||0)+' stare='+acc.state+' mod='+acc.mod+' limitator='+acc.lim+' setat='+f(acc.set)+' distanta='+f(acc.bars)+' | '+acc.raw,
      'NOU PUTERE sport: '+(s?Math.round(s.kw*1.35962)+'CP '+Math.round(s.nm)+'Nm':'-')+' | cadran '+sp.pKw+'/'+sp.tNm+' % '+sp.pPct+'/'+sp.tPct,
      'NOU PUTERE brut: '+sp.raw+' | scala '+sp.rawS,
      'NOU ULEI CUTIE: '+f(gbTemp())+' C | semnal='+f(gb.basic===null?NaN:gb.basic)+(gb.basicOk?' (se schimba)':' (inca neschimbat)')+' diagnoza='+(gb.uds===null?gb.why:gb.uds),
      'NOU CONSUM: acum='+f(cons.cur)+' mediu='+f(cons.avg)+' '+cons.unit+' | electric '+f(cons.elCur)+'/'+f(cons.elAvg)+' | viteza medie '+f(cons.speed),
      'NOU CONSUM brut: '+cons.raw,
      deps.installLine ? deps.installLine() : '',
      MEDIA.line(),
      'NOU AUTONOMIE electrica: '+f(er.km)+' km | '+er.raw
    ]);
  };
  return X;
};
