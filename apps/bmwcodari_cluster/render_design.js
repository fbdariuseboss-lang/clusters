'use strict';
/* ============================================================================
   render_design.js — randeaza 1:1 un bord facut in "bmwcodari.ro Cluster
   Configurator" pe Canvas-ul platformei (kit/runtime/canvas.js).

   Este portul direct al functiei drawLayer() din configurator (acelasi model
   de layere: text/imagine/imagebar/map + forme needle/block/dot/bar/ring/tick/
   custom), cu aceleasi conditii si legaturi (bindings).

   Folosire:
     var mk = require('./render_design.js');
     var R  = mk(require('./kit/canvas'));      // pe masina
     R.render(canvas, design, sig);             // sig = valorile curente (vezi main.js)

   sig = { viteza, turatie, temp_apa, temp_ext, combustibil, treapta, putere,
           km, procent_baterie, kw_baterie, consum, consum_med, treapta_manual,
           mod_condus (index), consum_tip (index), nume_strada (text),
           units:{speed,temp,power,dist}, ora:{h,m} }
   ============================================================================ */

module.exports = function (CanvasMod) {
  var Canvas = CanvasMod.Canvas, rgba = CanvasMod.rgba;
  var zlib = require('zlib');
  var PW = 1920, PH = 720;

  /* ---- liste (identice cu configuratorul) ---- */
  var DRIVE_MODES = ['COMFORT','COMFORT+','ECO PRO','ECO PRO INDIVIDUAL','ECO PRO PLUS','SPORT','SPORT+','SPORT INDIVIDUAL','HYBRID','XTRABOOST','ELECTRIC','ADAPTIVE'];
  var GEAR_MODE = ['D','S','N','R','M','P'];   // litera selectorului: 0=D 1=S 2=N 3=R 4=M 5=P
  var CONSUM_TIPURI = ['trip','refuel','factory','individual','recharge'];   // indexul = consum_tip

  /* ---- conversii unitati ---- */
  function cSpeed(v,u){ return u==='mph'? v*0.621371 : v; }
  function cTemp(v,u){ return u==='f'? v*9/5+32 : v; }
  function cPower(v,u){ return u==='hp'? v*1.35962 : v; }
  function cDist(v,u){ return u==='mi'? v*0.621371 : v; }
  function uLbl(kind,u){ return ({speed:{kmh:'km/h',mph:'mph'},temp:{c:'°C',f:'°F'},power:{kw:'kw',hp:'hp'},dist:{km:'km',mi:'mi'}}[kind]||{})[u]||''; }
  function clamp01(x){ return x<0?0:(x>1?1:x); }
  function num(v,d){ var n=parseFloat(v); return isNaN(n)?d:n; }

  /* ---- semnal brut pentru conditii/bindings (unitati de baza) ---- */
  function signalBase(sig,name){
    if(name==='ora'){ var o=sig.ora||{h:0,m:0}; return o.h*60+o.m; }
    if(name==='mod_condus') return sig.mod_condus||0;
    if(name==='consum_tip') return sig.consum_tip||0;
    if(name==='treapta_manual') return sig.treapta_manual||0;
    if(name==='treapta_cutie') return sig.treapta_cutie||0;
    var v=sig[name]; return (typeof v==='number')?v:0;
  }

  function gearLabel(v){ v=Math.round(v); if(v<=0)return 'P'; if(v===1)return 'D1'; return 'D'+v; }

  /* ---- tokeni (identic cu configuratorul) ---- */
  /* EN -> canonic intern. Bordurile noi au tokeni EN; cele vechi raman pe cei RO. */
  var CANON={ '%speed%':'%viteza%','%rpm%':'%turatie%','%coolant_temp%':'%temp_apa%','%outside_temp%':'%temp_ext%',
    '%outside_temp_unit%':'%temperatura_afara%','%fuel%':'%combustibil%','%gear%':'%treapta%','%gear_mode%':'%treapta_manual%',
    '%gear_number%':'%treapta_cutie%','%power%':'%putere%','%range%':'%km%','%driving_mode%':'%mod_condus%','%clock%':'%ora%',
    '%unit_speed%':'%u_viteza%','%unit_temp%':'%u_temp%','%unit_power%':'%u_putere%','%unit_dist%':'%u_dist%',
    '%torque%':'%cuplu%','%torque_max%':'%cuplu_max%','%power_max%':'%putere_max%',
    '%max_power%':'%putere_max%','%max_torque%':'%cuplu_max%',
    '%battery_percent%':'%procent_baterie%','%battery_kw%':'%kw_baterie%','%consumption%':'%consum%','%consumption_type%':'%consum_tip%','%consumption_avg%':'%consum_tip_valoare%','%street_name%':'%nume_strada%','%vehicle_traction%':'%tractiune%','%traction%':'%tractiune%',
    '%song%':'%melodie%','%gearbox_temp%':'%temp_cutie%','%acc%':'%acc_stare%','%acc_mode%':'%acc_mod%','%acc_speed%':'%acc_viteza%','%acc_distance%':'%acc_distanta%','%electric_range%':'%km_electric%','%unit_consumption%':'%u_consum%','%speed_avg%':'%viteza_med%','%electric_consumption%':'%consum_el%','%electric_consumption_avg%':'%consum_el_med%','%tyre_fl%':'%presiune_fl%','%tyre_fr%':'%presiune_fr%','%tyre_rl%':'%presiune_rl%','%tyre_rr%':'%presiune_rr%','%tyre_temp_fl%':'%temp_roata_fl%','%tyre_temp_fr%':'%temp_roata_fr%','%tyre_temp_rl%':'%temp_roata_rl%','%tyre_temp_rr%':'%temp_roata_rr%','%unit_pressure%':'%u_presiune%' };
  function mmss(x){ if(!isFinite(x)||x<0) return '--:--'; var m=Math.floor(x/60), s=Math.floor(x%60); return m+':'+(s<10?'0':'')+s; }
  function token(sig,t){
    var u=sig.units||{speed:'kmh',temp:'c',power:'hp',dist:'km'};
    t=CANON[t]||t;
    switch(t){
      case '%viteza%': if(sig.viteza_lipsa) return '--'; return String(Math.round(cSpeed((sig.viteza_txt!=null?sig.viteza_txt:sig.viteza)||0,u.speed)));   // viteza_txt = valoarea cu ritm ales in Setari (doar textul)
      case '%turatie%': return String(Math.round(sig.turatie||0));
      case '%temp_apa%': return String(Math.round(cTemp(sig.temp_apa||0,u.temp)));
      case '%temp_ext%': return String(Math.round(cTemp(sig.temp_ext||0,u.temp)));
      case '%temperatura_afara%': return Math.round(cTemp(sig.temp_ext||0,u.temp))+uLbl('temp',u.temp);
      case '%combustibil%': return String(Math.round(sig.combustibil||0));
      case '%treapta%': return gearLabel(sig.treapta||0);
      case '%treapta_manual%': return GEAR_MODE[Math.round(sig.treapta_manual||0)]||'D';   // P/R/N/D/S/M
      case '%treapta_cutie%': { var gcut=Math.round(sig.treapta_cutie||0); return (gcut>=1&&gcut<=8)?String(gcut):''; }  // doar 1..8, gol in P/R/N
      case '%cuplu%': return String(Math.round(sig.cuplu||0));
      case '%cuplu_max%': return String(Math.round(sig.cuplu_max||0));
      case '%putere_max%': return String(Math.round(cPower(sig.putere_max||0,u.power)));
      case '%putere%': return String(Math.round(cPower(sig.putere||0,u.power)));
      case '%km%': if(sig.km_lipsa) return '--'; return String(Math.round(cDist(sig.km||0,u.dist)));
      case '%procent_baterie%': if(sig.baterie_lipsa) return '--'; return String(Math.round(sig.procent_baterie||0));
      case '%kw_baterie%': return String(Math.round(sig.kw_baterie||0));
      case '%consum%': if(sig.consum_lipsa) return '--'; return (sig.consum||0).toFixed(1);
      case '%consum_tip%': if(sig.consum_tip_lipsa) return '--'; return CONSUM_TIPURI[Math.round(sig.consum_tip||0)]||'';
      case '%consum_tip_valoare%': if(sig.consum_med_lipsa) return '--'; return (sig.consum_med||0).toFixed(1);
      case '%mod_condus%': return DRIVE_MODES[Math.round(sig.mod_condus||0)]||'';
      case '%nume_strada%': return sig.nume_strada||'';
      case '%tractiune%': return sig.vehicle_traction||'2';
      case '%presiune_fl%': return fPress(sig.presiune_fl,u.press);
      case '%temp_roata_fl%': return isFinite(sig.temp_roata_fl) ? String(Math.round(cTemp(sig.temp_roata_fl,u.temp))) : '--';
      case '%presiune_fr%': return fPress(sig.presiune_fr,u.press);
      case '%temp_roata_fr%': return isFinite(sig.temp_roata_fr) ? String(Math.round(cTemp(sig.temp_roata_fr,u.temp))) : '--';
      case '%presiune_rl%': return fPress(sig.presiune_rl,u.press);
      case '%temp_roata_rl%': return isFinite(sig.temp_roata_rl) ? String(Math.round(cTemp(sig.temp_roata_rl,u.temp))) : '--';
      case '%presiune_rr%': return fPress(sig.presiune_rr,u.press);
      case '%temp_roata_rr%': return isFinite(sig.temp_roata_rr) ? String(Math.round(cTemp(sig.temp_roata_rr,u.temp))) : '--';
      case '%temp_cutie%': return isFinite(sig.temp_cutie) ? String(Math.round(cTemp(sig.temp_cutie,u.temp))) : '--';
      case '%acc_stare%': return sig.acc>0 ? 'ACC' : '';
      case '%acc_mod%': return sig.acc_mod===2 ? 'ASSIST' : sig.acc_mod===1 ? 'ACC' : '';
      case '%acc_viteza%': return sig.acc_viteza>0 ? String(sig.acc_viteza) : '';   // fara viteza setata: niciun text
      case '%acc_distanta%': return isFinite(sig.acc_distanta) ? String(sig.acc_distanta) : '--';
      case '%km_electric%': return isFinite(sig.km_electric) ? String(Math.round(cDist(sig.km_electric,u.dist))) : '--';
      case '%u_consum%': return sig.u_consum_txt||'l/100km';
      case '%viteza_med%': return isFinite(sig.viteza_med) ? String(Math.round(sig.viteza_med)) : '--';
      case '%consum_el%': return isFinite(sig.consum_el) ? sig.consum_el.toFixed(1) : '--';
      case '%consum_el_med%': return isFinite(sig.consum_el_med) ? sig.consum_el_med.toFixed(1) : '--';
      case '%speed_limit%': return sig.limita_viteza>0 ? String(Math.round(sig.limita_viteza)) : '--';
      case '%media_timeelapsed%': return mmss(sig.media_trecut);
      case '%media_timetotal%': return mmss(sig.media_total);
      case '%media_timeleft%': return mmss(sig.media_ramas);
      case '%melodie%': return sig.melodie||'';
      case '%artist%': return sig.artist||'';
      case '%album%': return sig.album||'';
      case '%u_presiune%': return u.press==='psi'?'psi':u.press==='kpa'?'kPa':'bar';
      case '%ora%': { var o=sig.ora||{h:0,m:0}; return (''+o.h).replace(/^(\d)$/,'0$1')+':'+(''+o.m).replace(/^(\d)$/,'0$1'); }
      case '%u_viteza%': return uLbl('speed',u.speed);
      case '%u_temp%': return uLbl('temp',u.temp);
      case '%u_putere%': return uLbl('power',u.power);
      case '%u_dist%': return uLbl('dist',u.dist);
      default: return t;
    }
  }
  var TOKENS = ['%speed%','%rpm%','%coolant_temp%','%outside_temp%','%outside_temp_unit%','%fuel%','%gear%','%gear_mode%','%gear_number%','%power%','%power_max%','%torque%','%torque_max%','%range%','%driving_mode%','%clock%','%unit_speed%','%unit_temp%','%unit_power%','%unit_dist%',
    '%viteza%','%turatie%','%temp_apa%','%temp_ext%','%temperatura_afara%','%combustibil%','%treapta%','%treapta_manual%','%treapta_cutie%','%cuplu%','%cuplu_max%','%putere%','%putere_max%','%km%','%procent_baterie%','%kw_baterie%','%consum%','%consum_tip%','%consum_tip_valoare%','%mod_condus%','%nume_strada%','%tractiune%','%ora%','%u_viteza%','%u_temp%','%u_putere%','%u_dist%'];
  TOKENS.push('%max_power%','%max_torque%','%battery_percent%','%battery_kw%','%consumption%','%consumption_type%','%consumption_avg%','%street_name%','%vehicle_traction%','%traction%');
  TOKENS.push('%presiune_fl%','%presiune_fr%','%presiune_rl%','%presiune_rr%','%temp_roata_fl%','%temp_roata_fr%','%temp_roata_rl%','%temp_roata_rr%','%u_presiune%','%tyre_fl%','%tyre_fr%','%tyre_rl%','%tyre_rr%','%tyre_temp_fl%','%tyre_temp_fr%','%tyre_temp_rl%','%tyre_temp_rr%','%unit_pressure%');
  ['gearbox_temp','acc','acc_speed','acc_distance','electric_range','unit_consumption','speed_avg','electric_consumption','electric_consumption_avg','temp_cutie','acc_stare','acc_mode','acc_mod','acc_viteza','acc_distanta','km_electric','u_consum','viteza_med','consum_el','consum_el_med','song','melodie','artist','album','media_timeelapsed','media_timetotal','media_timeleft','speed_limit'].forEach(function(n){ TOKENS.push('%'+n+'%'); });
  /* Semnal min/max la animatii: numar SAU placeholder in unitati de baza, ex. "%power_max%" (kW), "%torque_max%" (Nm), cu optional *0.8 sau /2 */
  var BNAME={'%putere_max%':'putere_max','%cuplu_max%':'cuplu_max','%cuplu%':'cuplu','%putere%':'putere','%viteza%':'viteza','%turatie%':'turatie','%temp_apa%':'temp_apa','%temp_ext%':'temp_ext','%combustibil%':'combustibil','%km%':'km','%temp_cutie%':'temp_cutie','%acc_viteza%':'acc_viteza','%acc_mod%':'acc_mod','%km_electric%':'km_electric'};
  function bval(sig,v){
    if(typeof v==='number') return v; if(v==null) return 0;
    var m=/^\s*(%\w+%)\s*(?:([*\/])\s*(-?[\d.]+))?\s*$/.exec(String(v));
    if(!m) return num(v,0);
    var nm=BNAME[CANON[m[1]]||m[1]]; if(!nm) return 0;
    var x=signalBase(sig,nm), k=m[3]!=null?parseFloat(m[3]):null;
    if(k!=null && isFinite(k)) x = m[2]==='*' ? x*k : (k? x/k : x);
    return x;
  }
  function rawTokens(sig,s){ s=s||''; for(var i=0;i<TOKENS.length;i++){ if(s.indexOf(TOKENS[i])>=0) s=s.split(TOKENS[i]).join(token(sig,TOKENS[i])); } return s; }
  /* FONTURILE de pe masina n-au diacritice: litera cu semn -> litera simpla (altfel dispare din text) */
  var PLAIN={'\u0103':'a','\u0102':'A','\u00e2':'a','\u00c2':'A','\u00ee':'i','\u00ce':'I','\u0219':'s','\u0218':'S','\u015f':'s','\u015e':'S','\u021b':'t','\u021a':'T','\u0163':'t','\u0162':'T','\u00df':'ss','\u00f8':'o','\u00d8':'O','\u0142':'l','\u0141':'L','\u0111':'d','\u0110':'D','\u2018':"'",'\u2019':"'",'\u201c':'"','\u201d':'"','\u2026':'...','\u2013':'-','\u2014':'-'};
  function plain(s){
    if(!/[^\u0000-\u007f\u00b0]/.test(s)) return s;
    return s.replace(/[^\u0000-\u007f\u00b0]/g, function(ch){
      if(PLAIN[ch]!==undefined) return PLAIN[ch];
      try { var d=ch.normalize('NFD').replace(/[\u0300-\u036f]/g,''); if(/^[\u0020-\u007e]+$/.test(d)) return d; } catch(e){}
      return ch;
    });
  }
  function applyTokens(sig,s){ return plain(rawTokens(sig,s)); }

  /* ---- conditii ---- */
  function condThreshold(sig,c){
    var v=num(c.value,0); var k=c._kind;
    if(!c.unit) return v;
    if(k==='temp') return c.unit==='f'? (v-32)*5/9 : v;
    if(k==='speed') return c.unit==='mph'? v/0.621371 : v;
    if(k==='power') return c.unit==='hp'? v/1.35962 : v;
    if(k==='dist') return c.unit==='mi'? v/0.621371 : v;
    return v;
  }
  function condMatch(sig,c){
    var v=signalBase(sig,c.signal), t=condThreshold(sig,c);
    switch(c.op){ case '>':return v>t; case '>=':return v>=t; case '<':return v<t; case '<=':return v<=t;
      case '==':return Math.abs(v-t)<0.5; case '!=':return Math.abs(v-t)>=0.5; default:return false; }
  }

  var PULS_LOW=0.75;   // pulsare (volan galben / rosu, grupuri SLI): 100% -> 75% -> 100% ...
  /* ---- effective: aplica conditii + bindings ---- */
  /* CALIBRARE PE PUNCTE: b.pts = [[valoare_semnal, valoare_iesire], ...] (ex. [[0,-120],[200,95],[260,120]]): linie franta intre puncte,
     ca acul sa arate exact unde vrei la fiecare valoare (cifre neliniare pe cadran). Fara pts -> liniar inMin..inMax -> outMin..outMax. */
  function ptsMap(pts, x, clamp){
    var p=pts.filter(function(q){ return q&&isFinite(q[0])&&isFinite(q[1]); }).sort(function(a,b){ return a[0]-b[0]; }), n=p.length;
    if(n===0) return 0; if(n===1) return p[0][1];
    var i=1; if(x<=p[0][0]){ if(clamp) return p[0][1]; i=1; } else if(x>=p[n-1][0]){ if(clamp) return p[n-1][1]; i=n-1; } else { while(i<n-1 && x>p[i][0]) i++; }
    var a=p[i-1], b=p[i], s=(b[0]-a[0])||1; return a[1]+(x-a[0])/s*(b[1]-a[1]);
  }
  /* UNITATE MASURA pe text (n.unitSrc: c/f/kmh/mph/hp/kw/km/mi): numerele SCRISE in text sunt in unitatea aleasa si se schimba automat
     in unitatea bordului (din headunit). Ex: text "100" cu unitSrc=c, bord pe Fahrenheit -> "212". OFF (gol) = nu se schimba nimic. */
  function fPress(v,u){ if(typeof v!=='number'||!isFinite(v)) return '--'; return u==='psi'?String(Math.round(v*14.5038)):u==='kpa'?String(Math.round(v*100)):v.toFixed(1); }
  var UKIND={c:'temp',f:'temp',kmh:'speed',mph:'speed',kw:'power',hp:'power',km:'dist',mi:'dist'}, UDEF={temp:'c',speed:'kmh',power:'hp',dist:'km'};
  function uToBase(u,v){ return u==='f'?(v-32)*5/9 : u==='mph'?v/0.621371 : u==='hp'?v/1.35962 : u==='mi'?v/0.621371 : v; }
  function uFromBase(u,v){ return u==='f'?v*9/5+32 : u==='mph'?v*0.621371 : u==='hp'?v*1.35962 : u==='mi'?v*0.621371 : v; }
  function convLiterals(sig,text,src){
    var kind=UKIND[src]; if(!kind) return text;
    var dst=((sig&&sig.units)||{})[kind]||UDEF[kind]; if(dst===src) return text;
    return String(text).replace(/(%[^%]+%)|((?:^|[\s(])-)?(\d+(?:\.\d+)?)/g,function(m,tok,sg,num){
      if(tok) return tok;
      var neg=!!sg, pre=neg?sg.slice(0,-1):'', v=parseFloat(num)*(neg?-1:1), r=uFromBase(dst,uToBase(src,v));
      return pre+((num.indexOf('.')>=0)?String(Math.round(r*10)/10):String(Math.round(r)));
    });
  }
  function effective(sig,layer){
    var e={}; for(var k in layer) e[k]=layer[k];
    if(layer._wh) e.visible=false;
    if(layer.mediaCover && sig.cover_src) e.src=sig.cover_src;   // coperta albumului in locul imaginii stratului
    if(layer._wt!=null) e.text=layer._wt;                                                     // "text notificare widget" = numele widgetului activ
    if(e.unitSrc && e.text) e.text=convLiterals(sig,e.text,e.unitSrc);                       // grup WIDGET inactiv: nu se randeaza deloc
    (layer.conditions||[]).forEach(function(c){
      if(c.cases){   /* SWITCH: un semnal, mai multe cazuri (valoare -> atribute). Primul caz egal castiga; "otherwise" cand niciunul. */
        var sv=signalBase(sig,c.signal), hit=null, ci;
        for(ci=0;ci<c.cases.length;ci++){ if(Math.abs(sv-num(c.cases[ci].value,0))<0.5){ hit=c.cases[ci].then||{}; break; } }
        if(!hit) hit=c.otherwise||null;
        if(hit) for(var k0 in hit) e[k0]=hit[k0];
        return;
      }
      if(condMatch(sig,c)){ var th=c.then||{}; for(var kk in th) e[kk]=th[kk]; } });
    var op=(e.opacity==null?1:e.opacity), rot=e.rotation||0, scale=1, fill=(e.fill==null?1:e.fill), dx=0, dy=0;
    (layer.bindings||[]).forEach(function(b){ var i0=bval(sig,b.inMin), i1=bval(sig,b.inMax); var span=(i1-i0)||1; var t=(signalBase(sig,b.signal)-i0)/span; if(b.clamp)t=clamp01(t);
      var o=(b.pts&&b.pts.length>=2)?ptsMap(b.pts,signalBase(sig,b.signal),b.clamp):b.outMin+t*(b.outMax-b.outMin);
      if(b.prop==='rotation')rot+=o; else if(b.prop==='x')dx+=o; else if(b.prop==='y')dy+=o;
      else if(b.prop==='opacity')op=o; else if(b.prop==='scale')scale=o; else if(b.prop==='fill')fill=o; });
    if(e.type==='mbar' && e.signal==='acc_viteza' && !(sig.acc_viteza>0)) e.visible=false;   // marcajul vitezei setate: nimic cand nu e setata
    e._op=clamp01(op)*(layer._sa==null?1:layer._sa); e._rot=rot; e._scale=scale; e._fill=clamp01(fill); e._cx=(e.cx||0)+dx; e._cy=(e.cy||0)+dy;
    if(e.blink && sig.volan_blink) e._op*=PULS_LOW;   // martorul de volan galben / rosu pulseaza
    if(e.attachTo && _bars[e.attachTo] && _bars[e.attachTo]!==layer){
      var be=effective(sig,_bars[e.attachTo]), bg=mbarGeom(be), ty=mbarTip(sig,be,bg), bst=mbarStyle(be);
      if(bg.horiz){ var sk2=num(be.skew,0), cyb=bg.y0+bg.h/2; e._cy=e.attachX?(cyb+num(e.attachDy,0)):((e.cy||0)+dy+num(e.attachDy,0)); e._cx=ty+num(e.attachDx,0)+sk2*(e._cy-cyb); return e; }
      e._cy=ty+num(e.attachDy,0);
      if(e.attachX){ var ax=edgeX(bg.a,ty), bx=edgeX(bg.b,ty); e._cx=(ax+bx)/2+bst.tdx+num(e.attachDx,0); } else e._cx=(e.cx||0)+dx+num(e.attachDx,0);
    }
    return e;
  }

  /* toate pozitiile posibile ale unui strat atasat de o bara M verticala (pentru stratul GPU) */
  function attachPath(leaf){
    var b=leaf.attachTo&&_bars[leaf.attachTo]; if(!b) return null;
    var be=effective({},b), bg=mbarGeom(be), st=mbarStyle(be); if(bg.horiz) return null;
    var out=[];
    for(var k=0;k<=40;k++){ var ty=bg.top+(bg.bot-bg.top)*k/40;
      out.push([ leaf.attachX ? (edgeX(bg.a,ty)+edgeX(bg.b,ty))/2+st.tdx+num(leaf.attachDx,0) : (leaf.cx||0)+num(leaf.attachDx,0), ty+num(leaf.attachDy,0) ]);
    }
    return out;
  }

  /* ---- fonturi: mapare familii configurator -> familii coapte in kit ---- */
  function fontKey(f){ f=String(f||'').toLowerCase(); var h=f.split(' \u2014 ')[0].trim(); var m={'label':'label','bold':'bold','numeric':'num','gear':'gear','light':'light','bmw m':'bmwm','orbitron':'orbitron','michroma':'michroma','outfit':'outfit','barlow condensed':'barlowcond','dseg7':'dseg7','square 721':'square721','gear-displays m':'gear_m','gear displays m':'gear_m','gear_m':'gear_m'}; return m[h]||m[f]||f; }
  /* fonturile cu putine litere: ce au de fapt. Textul care cere altceva se scrie cu "bold", ca sa nu piarda litere */
  var ONLY={ num:' %+,-./0123456789:CDFHKLMNOPRSTVWabghikmprsx\u00b0', light:' %+,-./0123456789:CDFHKLMNOPRSTVWabghikmprsx\u00b0',
    gear:'-0123456789DMNPRS ', gear_m:' +-.0123456789:DMNPRS', dseg7:' -./0123456789:' };
  function famOf(e, str){
    var fam=famBase(e), set=ONLY[fam]; if(!set) return fam;
    var t=str!=null ? String(str) : plain(String(e.text||'').replace(/%[a-z_0-9]+%/gi,''));
    for(var i=0;i<t.length;i++) if(t.charAt(i)!=='\n' && set.indexOf(t.charAt(i))<0) return 'bold';
    return fam;
  }
  /* TEXT CU O PARTE BOLD: **asa**. Marcajele devin \u0001 inainte de inlocuirea placeholderelor (un titlu de melodie cu ** ramane neschimbat) */
  function richMark(t){ t=String(t||''); return t.indexOf('**')<0 ? t : t.split('\n').map(function(l){ var p=l.split('**'); return p.length%2 ? p.join('\u0001') : l; }).join('\n'); }
  function normFam(f){ return f==='bold' ? 'label' : f; }   // intr-un text cu **: ce e marcat e mereu gros, restul normal
  function plainRich(s){ return String(s).split('\u0001').join(''); }
  function richWidth(cv,line,size,fam){ var p=line.split('\u0001'), w=0; for(var i=0;i<p.length;i++) if(p[i]) w+=cv.textWidth(p[i], size, {font:p.length>1?(i%2?'bold':normFam(fam)):fam, literal:true}); return w; }
  /* ---- TEXT CU CONTUR (outline) SI UMBRA (drop shadow) ----
     Pentru fiecare litera facem o data trei imagini (litera, conturul, umbra) si le refolosim; aceleasi imagini merg si in
     atlasul de pe placa video, deci editorul si masina arata la fel. */
  function txtStyle(e){
    var ow=Math.min(12,Math.max(0,num(e.txtOlW,0))), sa=clamp01(num(e.txtShA,0));
    if(!ow && !sa) return null;
    return { olw:ow, olc:rgba(e.txtOlColor||'#000000'), sha:sa, shx:num(e.txtShX,4), shy:num(e.txtShY,4),
      shb:Math.min(16,Math.max(0,num(e.txtShB,4))), shc:rgba(e.txtShColor||'#000000') };
  }
  function txtExt(st){ return st ? Math.ceil(st.olw + (st.sha ? st.shb + Math.max(Math.abs(st.shx),Math.abs(st.shy)) : 0))+2 : 0; }
  var _sg=Object.create(null), _sgN=0;
  function styledGlyph(f, cp, olF, blF){
    var k=(f.cacheKey||f.family||'')+'|'+f.size+'|'+cp+'|'+olF.toFixed(2)+'|'+blF.toFixed(2), r=_sg[k]; if(r) return r;
    var g=f.glyphs[cp], gw=g[2], gh=g[3], pad=Math.ceil(olF+blF)+1, w=gw+2*pad, h=gh+2*pad, x,y,i;
    var fill=Buffer.alloc(w*h), ol=Buffer.alloc(w*h), sh=Buffer.alloc(w*h);
    for(y=0;y<gh;y++) f.alpha.copy(fill, (y+pad)*w+pad, (g[1]+y)*f.atlasW+g[0], (g[1]+y)*f.atlasW+g[0]+gw);
    if(olF>0){
      var off=[], R0=Math.ceil(olF+0.5);
      for(y=-R0;y<=R0;y++) for(x=-R0;x<=R0;x++){ var wt=Math.min(1, olF+0.5-Math.sqrt(x*x+y*y)); if(wt>0) off.push(x,y,wt); }
      for(y=0;y<h;y++) for(x=0;x<w;x++){ var m=0;
        for(i=0;i<off.length;i+=3){ var xx=x+off[i], yy=y+off[i+1]; if(xx<0||yy<0||xx>=w||yy>=h) continue; var v=fill[yy*w+xx]*off[i+2]; if(v>m){ m=v; if(m>=255) break; } }
        ol[y*w+x]=m; }
    }
    var br=Math.round(blF/2), src=olF>0?ol:fill; src.copy(sh);
    if(br>0){ var tmp=Buffer.alloc(w*h), n=2*br+1;
      for(var pass=0;pass<2;pass++){
        for(y=0;y<h;y++){ var s=0; for(x=-br;x<w+br;x++){ if(x+br<w) s+=sh[y*w+x+br]; if(x-br-1>=0) s-=sh[y*w+x-br-1]; if(x>=0&&x<w) tmp[y*w+x]=s/n; } }
        for(x=0;x<w;x++){ var s2=0; for(y=-br;y<h+br;y++){ if(y+br<h) s2+=tmp[(y+br)*w+x]; if(y-br-1>=0) s2-=tmp[(y-br-1)*w+x]; if(y>=0&&y<h) sh[y*w+x]=s2/n; } }
      }
    }
    if(++_sgN>600){ _sg=Object.create(null); _sgN=1; }
    return (_sg[k]={ w:w, h:h, pad:pad, fill:fill, outline:ol, shadow:sh });
  }
  var _fonts=null;
  function fontsMod(){ if(_fonts===null){ try { _fonts=require('./kit/fonts'); } catch(e){ _fonts=false; } } return _fonts; }
  function richStyled(cv,line,ax,y,size,color,fam,align,st,op){
    var FM=fontsMod(); if(!FM) return false;
    var p=line.split('\u0001'), w=richWidth(cv,line,size,fam), pen=align==='left'?ax:(align==='right'?ax-w:ax-w/2), list=[];
    for(var i=0;i<p.length;i++){ if(!p[i]) continue;
      var f=FM.get(p.length>1?(i%2?'bold':normFam(fam)):fam, size, p[i]); if(!f||!f.alpha) return false;
      var sc=size/f.size;
      for(var j=0;j<p[i].length;j++){ var cp=p[i].codePointAt(j); if(cp>0xffff) j++; if(!f.glyphs[cp]) cp=63; var g=f.glyphs[cp]; if(!g) continue;
        if(g[2]&&g[3]) list.push({ f:f, cp:cp, sc:sc, x:pen+g[4]*sc, y:y+g[5]*sc });
        pen+=g[6]*sc; }
    }
    function pass(plane, col, dx, dy){ list.forEach(function(q){ var s=styledGlyph(q.f, q.cp, st.olw/q.sc, st.sha?st.shb/q.sc:0);
      cv._blit({ alpha:s[plane], atlasW:s.w }, 0, 0, s.w, s.h, q.x-s.pad*q.sc+dx, q.y-s.pad*q.sc+dy, q.sc, col); }); }
    if(st.sha) pass('shadow', [st.shc[0],st.shc[1],st.shc[2],Math.round(255*st.sha*op)], st.shx, st.shy);
    if(st.olw) pass('outline', [st.olc[0],st.olc[1],st.olc[2],Math.round(st.olc[3]*op)], 0, 0);
    pass('fill', color, 0, 0);
    return true;
  }
  function richDraw(cv,line,ax,y,size,color,fam,align){
    if(line.indexOf('\u0001')<0){ cv.text(line, ax, y, size, color, {literal:true, font:fam, align:align}); return; }
    var p=line.split('\u0001'), w=richWidth(cv,line,size,fam), x=align==='left'?ax:(align==='right'?ax-w:ax-w/2);
    for(var i=0;i<p.length;i++) if(p[i]) x+=cv.text(p[i], x, y, size, color, {literal:true, font:i%2?'bold':normFam(fam), align:'left'});
  }
  function famBase(e){
    var f=fontKey(e.font);
    /* fonturi REALE din headunit alese explicit in configurator -> le folosim direct */
    if(f==='label'||f==='bold'||f==='num'||f==='gear'||f==='light'||f==='cjk'
      ||f==='gear_m'||f==='square721'||f==='bmwm'||f==='orbitron'||f==='michroma'||f==='outfit'||f==='barlowcond'||f==='dseg7') return f;
    if(/\bgear\b/.test(f)) return 'gear';
    if(/thin|light|subtire/.test(f)) return 'light';
    /* mapare compatibilitate pentru borduri vechi (nume de fonturi web) */
    if(e.bold){ if(/orbitron|rajdhani|digital|mono|din|number|seven|led|num/.test(f)) return 'num'; return 'bold'; }
    if(/orbitron|rajdhani|digital|mono|din|number|seven|led|num/.test(f)) return 'num';
    return 'label';
  }
  function colAlpha(c,op){ var v=rgba(c||'#ffffff'); return [v[0],v[1],v[2],Math.round((v[3]/255)*clamp01(op)*255)]; }

  /* deseneaza o imagine RGBA scalata RESPECTAND transparenta (alpha blend).
     cv.drawImage din kit forteaza alpha=255 (opac) -> centrul transparent al unui
     cadru PNG devenea NEGRU si acoperea harta. Asta pastreaza gaura transparenta. */
  function blendScaled(cv, src, sw, sh, x, y, w, h, op, cr){
    op = (op==null?1:op);
    /* cr = imagine decupata (dx,dy,dw,dh): sw/sh raman marimea PLINA, iar src tine doar dreptunghiul decupat.
       Coordonatele sursa se calculeaza exact ca pe imaginea plina, apoi se muta in decupaj -> identic la pixel. */
    var cdx=cr?cr.dx:0, cdy=cr?cr.dy:0, cdw=cr?cr.dw:sw, cdh=cr?cr.dh:sh;
    var dw=cv.w, dh=cv.h, d=cv.d;
    var x0=Math.max(cv._cx0||0,Math.round(x)), y0=Math.max(cv._cy0||0,Math.round(y));
    var x1=Math.min(cv._cx1==null?dw:cv._cx1,Math.round(x+w)), y1=Math.min(cv._cy1==null?dh:cv._cy1,Math.round(y+h));
    if(x1<=x0||y1<=y0||w<=0||h<=0) return;
    /* CALE RAPIDA: imagine 1:1 (fara scalare) la pozitie intreaga -> blend direct pe randuri,
       fara calcul de coordonata sursa per pixel. Identic la pixel (sursa = pixelii imaginii). */
    if(sw===w && sh===h && x===(x|0) && y===(y|0)){
      if(cr){ x0=Math.max(x0, x+cdx); x1=Math.min(x1, x+cdx+cdw); y0=Math.max(y0, y+cdy); y1=Math.min(y1, y+cdy+cdh); }
      var w32=!((src.byteOffset|d.byteOffset)&3), s32=w32?new Uint32Array(src.buffer, src.byteOffset, src.length>>2):null, d32=w32?new Uint32Array(d.buffer, d.byteOffset, d.length>>2):null;
      for(var py=y0;py<y1;py++){
        var srow=((py-y-cdy)*cdw + (x0-x-cdx))*4, di=(py*dw+x0)*4;
        for(var px=x0;px<x1;px++,di+=4,srow+=4){
          var sa2=src[srow+3]*op; if(sa2<=0) continue;
          if(sa2===255 && w32){ d32[di>>2]=s32[srow>>2]; continue; }   // opac: copie directa, acelasi rezultat
          var a2=sa2/255, ia2=1-a2;
          d[di]  =(src[srow]  *a2 + d[di]  *ia2)|0;
          d[di+1]=(src[srow+1]*a2 + d[di+1]*ia2)|0;
          d[di+2]=(src[srow+2]*a2 + d[di+2]*ia2)|0;
          var nb=sa2>d[di+3]?sa2:d[di+3]; d[di+3]=nb|0;
        }
      }
      return;
    }
    var fx=sw/w, fy=sh/h;
    var xs=new Int32Array(x1-x0), v32=!((src.byteOffset|d.byteOffset)&3), ss=v32?new Uint32Array(src.buffer, src.byteOffset, src.length>>2):null, dd=v32?new Uint32Array(d.buffer, d.byteOffset, d.length>>2):null;
    for(var k=0;k<xs.length;k++){ var c=Math.min(sw-1, ((x0+k-x+0.5)*fx)|0)-cdx; xs[k]=(c<0||c>=cdw)?-1:c; }   // coloana sursa, o data pe coloana (nu pe pixel)
    for(var py=y0;py<y1;py++){
      var syf=Math.min(sh-1, ((py-y+0.5)*fy)|0)-cdy; if(syf<0||syf>=cdh) continue;
      var syv=syf*cdw, di=(py*dw+x0)*4;
      for(var px=x0;px<x1;px++,di+=4){
        var sxf=xs[px-x0]; if(sxf<0) continue;
        var si=(syv+sxf)*4, sa=src[si+3]*op;
        if(sa<=0) continue;
        if(sa===255 && v32){ dd[di>>2]=ss[si>>2]; continue; }
        var a=sa/255, ia=1-a;
        d[di]  =(src[si]  *a + d[di]  *ia)|0;
        d[di+1]=(src[si+1]*a + d[di+1]*ia)|0;
        d[di+2]=(src[si+2]*a + d[di+2]*ia)|0;
        var na=sa>d[di+3]?sa:d[di+3]; d[di+3]=na|0;
      }
    }
  }

  /* ca blendScaled dar ROTIT cu `deg` in jurul centrului (cx,cy): ca imaginile (ex. un ac
     rotativ, un logo) sa poata fi ANIMATE pe rotatie, nu doar formele vectoriale. */
  function blendScaledRot(cv, src, sw, sh, cx, cy, w, h, op, deg, cr){
    op=(op==null?1:op);
    var cdx=cr?cr.dx:0, cdy=cr?cr.dy:0, cdw=cr?cr.dw:sw, cdh=cr?cr.dh:sh;   // imagine decupata: sw/sh = marimea plina
    var a=deg*Math.PI/180, ca=Math.cos(a), sa=Math.sin(a), hw=w/2, hh=h/2;
    var ex=Math.abs(hw*ca)+Math.abs(hh*sa), ey=Math.abs(hw*sa)+Math.abs(hh*ca);
    var dw=cv.w, dh=cv.h, d=cv.d;
    var x0=Math.max(cv._cx0||0,Math.floor(cx-ex)), x1=Math.min(cv._cx1==null?dw:cv._cx1,Math.ceil(cx+ex));
    var y0=Math.max(cv._cy0||0,Math.floor(cy-ey)), y1=Math.min(cv._cy1==null?dh:cv._cy1,Math.ceil(cy+ey));
    for(var py=y0;py<y1;py++){ var ddy=py+0.5-cy;
      for(var px=x0;px<x1;px++){ var ddx=px+0.5-cx;
        var lx= ddx*ca + ddy*sa, ly=-ddx*sa + ddy*ca;   // rotatie inversa in spatiul imaginii
        var u=(lx+hw)/w; if(u<0||u>=1) continue;
        var v=(ly+hh)/h; if(v<0||v>=1) continue;
        var sx=(u*sw)|0; if(sx>=sw)sx=sw-1; var sy=(v*sh)|0; if(sy>=sh)sy=sh-1;
        sx-=cdx; sy-=cdy; if(sx<0||sy<0||sx>=cdw||sy>=cdh) continue;
        var si=(sy*cdw+sx)*4, s3=src[si+3]*op; if(s3<=0) continue;
        var aa=s3/255, ia=1-aa, di=(py*dw+px)*4;
        d[di]  =(src[si]  *aa + d[di]  *ia)|0;
        d[di+1]=(src[si+1]*aa + d[di+1]*ia)|0;
        d[di+2]=(src[si+2]*aa + d[di+2]*ia)|0;
        var na=s3>d[di+3]?s3:d[di+3]; d[di+3]=na|0;
      }
    }
  }

  /* ---- decodor PNG minimal (8-bit, color 2/6, filtre 0-4) pentru imagini ----
     REZUMABIL: pngDecodeStep(src, deadline, async) face munca pe BUCATI (parsare, inflate, unfilter pe randuri,
     cutia opaca) si se opreste cand trece de `deadline` (Date.now()). Pe MGU (CPU slab) o imagine 1920x720 se
     decoda intr-o singura bucata de ~800ms -> bucla blocata -> watchdog-ul omora aplicatia. Acum bucla respira.
     decodePNG(src) = aceeasi masinarie rulata pana la capat (folosita de configurator si de teste). */
  var imgCache=Object.create(null), decJobs=Object.create(null), ROWCHUNK=8;
  /* poza masinii (0.5.22, extins 0.5.38 la mai multe unghiuri): o sursa '@car', '@car2', '@car3'...
     intr-un strat tip 'image' se rezolva aici la data URL-ul real, pus din afara cu setCarPhotoAs
     (main.js, citit o data din dataDir/<fisier>.png per slot; nimic in motor nu stie de SSH).
     Fara poza pregatita pe acel slot: ramane null -> decodePNG intoarce null -> placeholder. */
  var _carPhotos=Object.create(null);   // cheie '@car'/'@car2'/... -> data URL sau null
  var _carStamps=Object.create(null);   // aceeasi cheie -> amprenta fisierului (ca sa nu-l recitim degeaba)
  /* POZA MASINII - acelasi cod pentru stratul din bord, ecranul aplicatiei de pe unitate si Configurator.
     loadCarPhotoAs(fs, fisier, cheie): citeste fisierul doar cand s-a schimbat; intoarce amprenta ('' = nu exista).
     loadCarPhoto = varianta veche, un singur slot ('@car'), pastrata neschimbata pentru main.js existent. */
  function loadCarPhotoAs(fsm, file, key){
    key = key || '@car';
    var st='';
    try { var s=fsm.statSync(file); st=file+':'+s.size+':'+s.mtime.getTime(); } catch(e){}
    if(st===_carStamps[key]) return st;
    _carStamps[key]=st;
    try { _carPhotos[key] = st ? 'data:image/png;base64,'+fsm.readFileSync(file).toString('base64') : null; }
    catch(e){ _carPhotos[key]=null; _carStamps[key]=null; }
    return st;
  }
  function loadCarPhoto(fsm, file){ return loadCarPhotoAs(fsm, file, '@car'); }
  /* masina desenata (car_placeholder.js), acelasi loc tinut peste tot cat nu exista poza reala */
  var _carDemo;
  /* silueta de rezerva: din cele 4 unghiuri (car_placeholder.js) o alege pe cea cu proportia cea mai apropiata de cutie */
  function demoFor(w, h){
    var L=carDemo(); if(!L) return null; if(typeof L==='string') return decodePNG(L);
    var best=null, bd=1e9, r=w/h, i, d;
    for(i=0;i<L.length;i++){ d=Math.abs(Math.log(r/(L[i].w/L[i].h))); if(d<bd){ bd=d; best=L[i]; } }
    return best ? decodePNG(best.url) : null;
  }
  function carDemo(){ if(_carDemo===undefined){ try { _carDemo=require('./car_placeholder.js'); } catch(e){ _carDemo=null; } } return _carDemo; }
  /* poza (sau masina desenata) incadrata in cutia data: proportii pastrate, centrata, asezata jos.
     key: ce slot de poza arata acest strat ('@car' implicit, pentru straturile vechi fara src propriu) */
  function drawCarPhoto(cv, x, y, w, h, op, key){
    var real=decodePNG(key || '@car'), im=real || demoFor(w, h), ob=im&&im._ob;
    if(ob && !ob.empty){
      var ow=ob.x1-ob.x0, oh=ob.y1-ob.y0, k=Math.min(w/ow, h/oh);
      blendIm(cv, im, x+(w-ow*k)/2-ob.x0*k, y+h-ob.y1*k, im.w*k, im.h*k, op);
      return !!real;
    }
    var a=Math.round(op*255), size=Math.max(10, Math.round(Math.min(w/11, h/4)));
    cv.strokeRoundRect(x, y, w, h, 10, 2, [110,140,190,a]);
    cv.text('POZA MASINII', x+w/2, y+h/2+size*0.34, size, [148,163,190,a], {literal:true, font:'label', align:'center'});
    return false;
  }
  function parsePngJob(dataUrl){
    var i=dataUrl.indexOf('base64,'); if(i<0) return null;
    var buf=Buffer.from(dataUrl.slice(i+7),'base64');
    if(buf[0]!==0x89||buf[1]!==0x50) return null; // doar PNG
    var p=8, w=0,h=0,bd=0,ct=0, idat=[];
    while(p<buf.length){
      var len=buf.readUInt32BE(p); var type=buf.toString('ascii',p+4,p+8); var body=p+8;
      if(type==='IHDR'){ w=buf.readUInt32BE(body); h=buf.readUInt32BE(body+4); bd=buf[body+8]; ct=buf[body+9]; }
      else if(type==='IDAT'){ idat.push(buf.slice(body,body+len)); }
      else if(type==='IEND'){ break; }
      p=body+len+4;
    }
    if(bd!==8 || (ct!==2 && ct!==6) || !w || !h) return null;
    var ch=ct===6?4:3;
    return { stage:0, w:w, h:h, ch:ch, ct:ct, idat:Buffer.concat(idat), raw:null, pos:0, y:0, out:null,
             line:null, prev:null, oy:0, ox0:w, oy0:h, ox1:-1, oy1:-1 };
  }
  /* un rand din imagine: filtrul PNG inversat direct in bufferul RGBA (ch=4) sau prin doua randuri tampon (ch=3) */
  function unfilterRow(j){
    var raw=j.raw, pos=j.pos, ft=raw[pos++], w=j.w, y=j.y, out=j.out, x;
    if(j.ch===4){
      var stride=w*4, o=y*stride, pa=out, po=o-stride, hasP=y>0;
      if(ft===0){ out.set(raw.subarray(pos,pos+stride), o); }
      else if(ft===1){ for(x=0;x<4;x++) out[o+x]=raw[pos+x]; for(x=4;x<stride;x++) out[o+x]=raw[pos+x]+out[o+x-4]; }
      else if(ft===2){ if(hasP){ for(x=0;x<stride;x++) out[o+x]=raw[pos+x]+pa[po+x]; } else out.set(raw.subarray(pos,pos+stride), o); }
      else if(ft===3){
        for(x=0;x<4;x++) out[o+x]=raw[pos+x]+((hasP?pa[po+x]:0)>>1);
        if(hasP){ for(x=4;x<stride;x++) out[o+x]=raw[pos+x]+((out[o+x-4]+pa[po+x])>>1); }
        else { for(x=4;x<stride;x++) out[o+x]=raw[pos+x]+(out[o+x-4]>>1); }
      }
      else if(ft===4){
        for(x=0;x<4;x++) out[o+x]=raw[pos+x]+(hasP?pa[po+x]:0);    // a=c=0 -> paeth = b
        for(x=4;x<stride;x++){
          var a=out[o+x-4], b=hasP?pa[po+x]:0, c=hasP?pa[po+x-4]:0, pp=a+b-c, d1=pp>a?pp-a:a-pp, d2=pp>b?pp-b:b-pp, d3=pp>c?pp-c:c-pp;
          out[o+x]=raw[pos+x]+((d1<=d2&&d1<=d3)?a:(d2<=d3?b:c));
        }
      }
      else out.set(raw.subarray(pos,pos+stride), o);
      j.pos=pos+stride; return;
    }
    // RGB (ch=3): randul se reconstruieste intr-un tampon, apoi se extinde la RGBA (alfa 255)
    var st3=w*3, line=j.line||(j.line=new Uint8Array(st3)), prev=j.prev||(j.prev=new Uint8Array(st3)), hp=y>0;
    for(x=0;x<st3;x++){
      var v=raw[pos+x], a3=x>=3?line[x-3]:0, b3=hp?prev[x]:0, c3=(hp&&x>=3)?prev[x-3]:0, r;
      if(ft===1) r=v+a3; else if(ft===2) r=v+b3; else if(ft===3) r=v+((a3+b3)>>1);
      else if(ft===4){ var q=a3+b3-c3, e1=q>a3?q-a3:a3-q, e2=q>b3?q-b3:b3-q, e3=q>c3?q-c3:c3-q; r=v+((e1<=e2&&e1<=e3)?a3:(e2<=e3?b3:c3)); }
      else r=v;
      line[x]=r;
    }
    for(var xx=0,d=y*w*4,s3=0;xx<w;xx++,d+=4,s3+=3){ out[d]=line[s3]; out[d+1]=line[s3+1]; out[d+2]=line[s3+2]; out[d+3]=255; }
    j.line=prev; j.prev=line;   // randul curent devine "anterior"
    j.pos=pos+st3;
  }
  /* intoarce true cand imaginea e in imgCache (decodata sau esuata -> null); false = continua la urmatorul apel.
     useAsync: inflate in threadpool (zlib.inflate cu callback), deci nici decompresia nu blocheaza bucla. */
  function pngDecodeStep(dataUrl, deadline, useAsync){
    if(imgCache[dataUrl]!==undefined) return true;
    var j=decJobs[dataUrl];
    try{
      if(!j){
        j=parsePngJob(dataUrl);
        if(!j){ imgCache[dataUrl]=null; return true; }
        decJobs[dataUrl]=j;
        if(Date.now()>=deadline) return false;
      }
      if(j.stage===0){
        /* un singur bloc cat toata imaginea: implicit zlib merge in bucati de 16KB, adica sute de drumuri dus-intors
           prin bucla pentru o imagine mare (secunde in plus la incarcare pe un procesor ocupat) + o copie la final. */
        var zo={ chunkSize: j.h*(j.w*4+1)+64 };
        if(useAsync && zlib.inflate){
          startInflate(j);
          if(!j.asyncDone) return false;
          if(j.asyncErr) throw j.asyncErr;
          j.raw=j.asyncRaw; j.asyncRaw=null;
        } else j.raw=zlib.inflateSync(j.idat, zo);
        j.idat=null; j.out=new Uint8Array(j.w*j.h*4); j.stage=1;
        if(Date.now()>=deadline) return false;
      }
      if(j.stage===1){
        while(j.y<j.h){
          var lim=Math.min(j.h, j.y+ROWCHUNK);
          while(j.y<lim){ unfilterRow(j); j.y++; }
          if(j.y<j.h && Date.now()>=deadline) return false;
        }
        j.raw=null; j.line=null; j.prev=null; j.stage=2;
      }
      if(j.stage===2){   // cutia opaca (rand cu rand)
        var d=j.out, w=j.w;
        while(j.oy<j.h){
          var lim2=Math.min(j.h, j.oy+ROWCHUNK*4);
          for(;j.oy<lim2;j.oy++){ var bi=(j.oy*w)*4+3, minx=-1, maxx=-1;
            for(var x=0;x<w;x++,bi+=4){ if(d[bi]!==0){ if(minx<0)minx=x; maxx=x; } }
            if(minx>=0){ if(minx<j.ox0)j.ox0=minx; if(maxx>j.ox1)j.ox1=maxx; if(j.oy<j.oy0)j.oy0=j.oy; if(j.oy>j.oy1)j.oy1=j.oy; } }
          if(j.oy<j.h && Date.now()>=deadline) return false;
        }
        var out={w:j.w,h:j.h,data:j.out};
        finishOpaque(out, j.ox0, j.oy0, j.ox1, j.oy1);   // cutia opaca + raza max (pt. bbox strans la imagini mari/ace)
        cropToOpaque(out);   // MEMORIE: pastram doar pixelii vizibili (un overlay 1920x720 cu un logo mic: 5.3MB -> ~0.2MB)
        j.out=null;
        imgCache[dataUrl]=out; delete decJobs[dataUrl]; return true;
      }
    }catch(e){ imgCache[dataUrl]=null; delete decJobs[dataUrl]; return true; }
    return false;
  }
  function startInflate(j){ if(j.asyncStarted || j.stage!==0) return; j.asyncStarted=true;
    zlib.inflate(j.idat, { chunkSize: j.h*(j.w*4+1)+64 }, function(err,res){ j.asyncErr=err; j.asyncRaw=res; j.asyncDone=true; }); }
  /* cel mult PREFETCH imagini pregatite in avans (fiecare decomprimata tine ~5MB); cel mult una noua pe apel (citirea base64 costa) */
  var PREFETCH=3;
  function prefetch(list){ if(!zlib.inflate) return; var busy=0, k, src, j;
    for(k=0;k<list.length && busy<PREFETCH;k++){ src=list[k]; if(!src || imgCache[src]!==undefined) continue;
      j=decJobs[src]; if(j){ busy++; continue; }
      try { j=parsePngJob(src); if(!j) continue; decJobs[src]=j; startInflate(j); } catch(e){ delete decJobs[src]; }
      return; } }
  function decodePNG(dataUrl){
    if(typeof dataUrl==='string' && dataUrl.indexOf('@car')===0){ dataUrl=_carPhotos[dataUrl]; if(!dataUrl) return null; }
    if(imgCache[dataUrl]!==undefined) return imgCache[dataUrl];
    pngDecodeStep(dataUrl, Infinity, false);
    return imgCache[dataUrl]===undefined ? null : imgCache[dataUrl];
  }
  /* o DATA pe imagine: cutia care contine pixelii ne-transparenti + raza max fata de centru.
     Asa stratul-imagine are un bbox STRANS (un ac 474x474 e de fapt o dunga subtire) -> regiuni
     murdare mult mai mici la randarea incrementala. */
  /* DECUPARE LA PIXELII VIZIBILI (anti-OOM pe MGU): imaginea ramane cu w/h originale (pozitionare, _ob, bbox),
     dar data tine doar dreptunghiul cu alfa > 0: dx,dy,dw,dh. Ce e in afara e transparent oricum, deci desenul e
     identic la pixel. Bordurile cu overlay-uri pe tot ecranul (iDrive 8: 65MB -> ~19MB) nu mai umplu memoria. */
  function putImage(key, data, w, h){ var im={ w:w, h:h, data:data }; finishOpaque(im,0,0,w-1,h-1); im.dx=0; im.dy=0; im.dw=w; im.dh=h; imgCache[key]=im; }
  function hasImage(key){ return !!imgCache[key]; }
  function peekImage(key){ return imgCache[key]||null; }   // doar daca e deja decodata (nu decodeaza)
  function cropToOpaque(im){
    var ob=im._ob, w=im.w, h=im.h;
    if(!ob || ob.empty){ im.data=new Uint8Array(4); im.dx=0; im.dy=0; im.dw=1; im.dh=1; return; }
    var dx=ob.x0, dy=ob.y0, dw=ob.x1-ob.x0, dh=ob.y1-ob.y0;
    if(dw*dh >= w*h*0.85){ im.dx=0; im.dy=0; im.dw=w; im.dh=h; return; }   // aproape plina: nu merita
    var src=im.data, out=new Uint8Array(dw*dh*4);
    for(var y=0;y<dh;y++){ var s=((dy+y)*w+dx)*4; out.set(src.subarray(s, s+dw*4), y*dw*4); }
    im.data=out; im.dx=dx; im.dy=dy; im.dw=dw; im.dh=dh;
  }
  /* imaginea plina (w*h) dintr-una decupata: doar pentru pregatirea pieselor GPU (temporar, una cate una) */
  function fullImage(im){
    if(!im || im.dw==null || (im.dx===0 && im.dy===0 && im.dw===im.w && im.dh===im.h)) return im;
    var out=new Uint8Array(im.w*im.h*4);
    if(!(im._ob && im._ob.empty)) for(var y=0;y<im.dh;y++) out.set(im.data.subarray(y*im.dw*4, (y+1)*im.dw*4), ((im.dy+y)*im.w+im.dx)*4);
    return { w:im.w, h:im.h, data:out, _ob:im._ob, dx:0, dy:0, dw:im.w, dh:im.h };
  }
  /* blendScaled pe o imagine (decupata sau nu): dreptunghiul decupat se pune exact unde era in imaginea plina */
  function blendIm(cv, im, x, y, w, h, op){
    if(im._ob && im._ob.empty && im.dw!=null) return;
    blendScaled(cv, im.data, im.w, im.h, x, y, w, h, op, im.dw!=null?im:null);
  }
  function finishOpaque(im, x0, y0, x1, y1){
    var w=im.w, h=im.h;
    if(x1<0){ im._ob={x0:0,y0:0,x1:0,y1:0,empty:true,rmax:0}; return; }
    var ccx=w/2, ccy=h/2, rr=0;
    // raza max = coltul cel mai departat al cutiei opace fata de centrul imaginii
    var cxs=[x0-ccx, x1+1-ccx], cys=[y0-ccy, y1+1-ccy];
    for(var a=0;a<2;a++) for(var b=0;b<2;b++){ var r=Math.sqrt(cxs[a]*cxs[a]+cys[b]*cys[b]); if(r>rr)rr=r; }
    im._ob={x0:x0, y0:y0, x1:x1+1, y1:y1+1, empty:false, rmax:rr};
  }

  /* ---- helper rotatie in jurul lui (cx,cy) ---- */
  function rot(px,py,deg){ var a=deg*Math.PI/180, s=Math.sin(a), c=Math.cos(a); return [px*c-py*s, px*s+py*c]; }

  /* ---- BARA M (tip 'mbar'): banda in forma de "<" care se umple de jos in sus dupa un semnal.
     a / b = cele doua margini (colturi normalizate in cutia stratului), scale = [[valoare, yNormalizat]].
     Aceeasi formula e in shaderul din gpu_layers.js - se modifica impreuna. ---- */
  function mbarGeom(e){
    var w=(e.width||100)*e._scale, h=(e.height||100)*e._scale, x0=e._cx-w/2, y0=e._cy-h/2;
    if(e.orient==='h') return { a:[], b:[], x0:x0, y0:y0, w:w, h:h, bot:y0+h, top:y0, horiz:true };   // bara ORIZONTALA: umplere de la stanga la dreapta
    function edge(pts){ return (pts&&pts.length?pts:[[0,1],[0,0]]).map(function(p){ return [x0+p[0]*w, y0+p[1]*h]; }).sort(function(p,q){ return q[1]-p[1]; }); }
    var a=edge(e.a), b=edge(e.b);
    return { a:a, b:b, x0:x0, y0:y0, w:w, h:h, bot:Math.max(a[0][1],b[0][1]), top:Math.min(a[a.length-1][1],b[b.length-1][1]) };
  }
  function edgeX(p,y){
    if(y>=p[0][1]) return p[0][0];
    for(var i=0;i<p.length-1;i++){ var q=p[i], r=p[i+1]; if(y>=r[1] && q[1]>r[1]) return q[0]+(r[0]-q[0])*(q[1]-y)/(q[1]-r[1]); }
    return p[p.length-1][0];
  }
  /* y (px pe panou) al varfului pentru valoarea curenta: interpolare intre reperele scalei */
  function mbarTip(sig,e,g){
    g=g||mbarGeom(e);
    var sc=(e.scale&&e.scale.length>1?e.scale:[[0,1],[100,0]]).map(function(q){ return [bval(sig,q[0]),q[1]]; }).sort(function(p,q){ return p[0]-q[0]; });   // valorile scalei pot fi numere sau placeholdere (ex. %power_max%*0.8)
    var v=signalBase(sig,e.signal||'viteza'), i=0, ny;
    if(!isFinite(v)) v=0;
    if(e.signal==='acc_viteza' && sig.units && sig.units.speed==='mph') v*=1.609344;   // viteza setata vine in unitatea masinii, scala e in km/h
    if(e.orient==='h' && !(e.scale&&e.scale.length>1)) sc=[[0,0],[100,1]];
    if(v<=sc[0][0]) ny=sc[0][1];
    else if(v>=sc[sc.length-1][0]) ny=sc[sc.length-1][1];
    else { while(v>sc[i+1][0]) i++; ny=sc[i][1]+(sc[i+1][1]-sc[i][1])*(v-sc[i][0])/((sc[i+1][0]-sc[i][0])||1); }
    if(e.orient==='h') return g.x0+ny*g.w;   // orizontal: varful e o pozitie pe X
    return g.y0+ny*g.h;
  }
  /* limitele pe x ale benzii intre doua inaltimi (pt. dreptunghiuri murdare stranse) */
  function mbarSpan(g,ya,yb){
    var lo=1e9, hi=-1e9;
    [g.a,g.b].forEach(function(p){
      var xs=[edgeX(p,ya), edgeX(p,yb)];
      p.forEach(function(q){ if(q[1]>ya && q[1]<yb) xs.push(q[0]); });
      xs.forEach(function(x){ if(x<lo)lo=x; if(x>hi)hi=x; });
    });
    return [lo,hi];
  }
  function mbarStyle(e){
    function n(v,d){ return num(v,d); }
    return { c1:rgba(e.color||'#1e6bff'), c2:rgba(e.color2||e.color||'#59c8ff'), ct:rgba(e.tipColor||'#ffffff'),
      ab:clamp01(n(e.fillBottom,0.6)), at:clamp01(n(e.fillTop,0.95)), glow:Math.max(0,n(e.glow,40)),
      ts:Math.max(0,n(e.tipSize,6)), te:Math.max(0,n(e.tipExt,0)), tdx:n(e.tipDx,0),
      sha:clamp01(n(e.shadowAlpha,0)), shb:Math.max(1,n(e.shadowBlur,12)), shx:n(e.shadowX,0), shy:n(e.shadowY,6), shc:rgba(e.shadowColor||'#000000'),
      tow:Math.max(0,n(e.tipOutlineW,0)), toc:rgba(e.tipOutlineColor||'#000000'),
      trc:rgba(e.trackColor||'#ffffff'), tra:clamp01(n(e.trackAlpha,0)),
      shd:e.shadeSide==='back'?1:(e.shadeSide==='front'?-1:0), shdw:Math.max(1,n(e.shadeW,22)), shda:clamp01(n(e.shadeAlpha,0.6)), shdc:rgba(e.shadeColor||'#000000'),
      tsa:clamp01(n(e.tipShadowAlpha,0)), tsb:Math.max(1,n(e.tipShadowBlur,6)), tsx:n(e.tipShadowX,0), tsy:n(e.tipShadowY,3), tsc:rgba(e.tipShadowColor||'#000000') };
  }
  /* cat iese desenul barei in afara benzii (linia deplasata/extinsa + umbra) */
  function mbarPad(st){ var px=Math.abs(st.tdx)+st.te+st.tow, py=st.tow;
    if(st.sha>0){ px=Math.max(px, Math.ceil(st.shb+Math.abs(st.shx))+2); py=Math.max(py, Math.ceil(st.shb+Math.abs(st.shy))+2); }
    if(st.tsa>0){ px=Math.max(px, Math.abs(st.tdx)+st.te+st.tow+Math.ceil(st.tsb+Math.abs(st.tsx))+2); py=Math.max(py, Math.ceil(st.tsb+Math.abs(st.tsy)+st.tow)+2); }
    return {x:px, y:py}; }
  function drawMbar(cv,sig,e,op){
    if(e.orient==='h' && !e._vert) return drawMbarH(cv,sig,e,op);
    var g=mbarGeom(e), st=mbarStyle(e), tip=Math.round(mbarTip(sig,e,g));   // px intreg = exact cheia din leafKey
    var d=cv.d, W=cv.w, cx0=cv._cx0||0, cy0=cv._cy0||0, cx1=(cv._cx1==null?cv.w:cv._cx1), cy1=(cv._cy1==null?cv.h:cv._cy1);
    var span=(g.bot-g.top)||1, c1=st.c1, c2=st.c2, ct=st.ct, sha=st.sha, shb=st.shb, shc=st.shc, tdx=st.tdx, te=st.te;
    var tow=st.tow, toc=st.toc, tsa=st.tsa, tsb=st.tsb, tsc=st.tsc;
    function put(x,y,r,gg,b,a){ var i=(y*W+x)*4, ia=1-a;
      d[i]=(r*a+d[i]*ia)|0; d[i+1]=(gg*a+d[i+1]*ia)|0; d[i+2]=(b*a+d[i+2]*ia)|0; var na=a*255+d[i+3]*ia; d[i+3]=na>255?255:na; }
    var half=st.ts/2, pad=mbarPad(st), hasLine=st.ts>0, tra=st.tra, trc=st.trc, shd=st.shd, shdw=st.shdw, shda=st.shda, shdc=st.shdc;
    var yTop=Math.min(tip-half, Math.max(g.top,tip)); if(tra>0) yTop=Math.min(yTop,g.top); if(shd<0) yTop=Math.min(yTop, tip-half-shdw);
    var py0=Math.max(cy0, Math.floor(yTop-1)-pad.y), py1=Math.min(cy1, Math.ceil(Math.max(g.bot, tip+half)+1)+pad.y);
    for(var py=py0;py<py1;py++){
      var yc=py+0.5;
      var vc=clamp01(Math.min(yc+0.5,g.bot)-Math.max(yc-0.5,tip,g.top));
      var lc=hasLine ? clamp01(Math.min(yc+0.5,tip+half)-Math.max(yc-0.5,tip-half)) : 0;
      var lco=(hasLine && tow>0) ? clamp01(Math.min(yc+0.5,tip+half+tow)-Math.max(yc-0.5,tip-half-tow)) : 0;
      var vcs=0, lo2=0, hi2=0, vct=0, lo3=0, hi3=0;
      if(sha>0){ var ys=yc-st.shy; vcs=clamp01((g.bot-ys)/shb+0.5)*clamp01((ys-Math.max(tip,g.top))/shb+0.5);
        if(vcs>0){ var xa2=edgeX(g.a,ys), xb2=edgeX(g.b,ys); lo2=Math.min(xa2,xb2); hi2=Math.max(xa2,xb2); } }
      if(tsa>0 && hasLine){ var yt=yc-st.tsy; vct=clamp01((half+tow-Math.abs(yt-tip))/tsb+0.5);
        if(vct>0){ var xa3=edgeX(g.a,yt), xb3=edgeX(g.b,yt); lo3=Math.min(xa3,xb3); hi3=Math.max(xa3,xb3); } }
      var vt=tra>0 ? clamp01(Math.min(yc+0.5,tip,g.bot)-Math.max(yc-0.5,g.top)) : 0, kk=0;
      if(shd!==0 && yc>g.top && yc<g.bot){ var sd=shd>0 ? yc-(tip+half) : (tip-half)-yc; if(sd>=0 && sd<shdw) kk=shda*(1-sd/shdw); }
      if(vc<=0 && lc<=0 && vcs<=0 && lco<=0 && vct<=0 && vt<=0 && kk<=0) continue;
      var xa=edgeX(g.a,yc), xb=edgeX(g.b,yc), lo=Math.min(xa,xb), hi=Math.max(xa,xb);
      var ty=clamp01((g.bot-yc)/span), fa=op*(st.ab+(st.at-st.ab)*ty);
      var gl=st.glow>0 ? clamp01(1-(yc-tip)/st.glow)*0.6 : 0;
      var lowX=Math.min(lo, lo-te+tdx-tow), hiX=Math.max(hi, hi+te+tdx+tow);
      if(vcs>0){ lowX=Math.min(lowX, lo2+st.shx-shb-1); hiX=Math.max(hiX, hi2+st.shx+shb+1); }
      if(vct>0){ lowX=Math.min(lowX, lo3-te+tdx-tow+st.tsx-tsb-1); hiX=Math.max(hiX, hi3+te+tdx+tow+st.tsx+tsb+1); }
      var x0=Math.max(cx0, Math.floor(lowX)), x1=Math.min(cx1, Math.ceil(hiX));
      for(var px=x0;px<x1;px++){
        if(vcs>0){ var xs=px+0.5-st.shx, hs=clamp01((xs-lo2)/shb+0.5)*clamp01((hi2-xs)/shb+0.5), sa=sha*op*hs*vcs; if(sa>0) put(px,py,shc[0],shc[1],shc[2],sa); }
        if(vt>0){ var hk=clamp01(Math.min(px+1,hi)-Math.max(px,lo)); if(hk>0) put(px,py,trc[0],trc[1],trc[2],op*tra*hk*vt); }
        if(vc>0){
          var hc=clamp01(Math.min(px+1,hi)-Math.max(px,lo));
          if(hc>0){ var u=(xb!==xa)?clamp01((px+0.5-xa)/(xb-xa)):0;
            var r=c1[0]+(c2[0]-c1[0])*u, gg=c1[1]+(c2[1]-c1[1])*u, b=c1[2]+(c2[2]-c1[2])*u;
            put(px,py, r+(ct[0]-r)*gl, gg+(ct[1]-gg)*gl, b+(ct[2]-b)*gl, fa*hc*vc); }
        }
        if(kk>0){ var hq=clamp01(Math.min(px+1,hi)-Math.max(px,lo)); if(hq>0) put(px,py,shdc[0],shdc[1],shdc[2],op*kk*hq); }
        if(vct>0){ var xt=px+0.5-st.tsx, ht=clamp01((xt-(lo3-te+tdx-tow))/tsb+0.5)*clamp01(((hi3+te+tdx+tow)-xt)/tsb+0.5), ta=tsa*op*ht*vct; if(ta>0) put(px,py,tsc[0],tsc[1],tsc[2],ta); }
        if(lco>0){ var ho=clamp01(Math.min(px+1,hi+te+tdx+tow)-Math.max(px,lo-te+tdx-tow)); if(ho>0) put(px,py,toc[0],toc[1],toc[2],op*ho*lco); }
        if(lc>0){ var hl=clamp01(Math.min(px+1,hi+te+tdx)-Math.max(px,lo-te+tdx)); if(hl>0) put(px,py,ct[0],ct[1],ct[2],op*hl*lc); }
      }
    }
  }

  /* BARA ORIZONTALA: o desenam cu algoritmul vertical intr-un canvas temporar ROTIT cu 90 de grade (latimea = inaltimea barii, inaltimea = latimea ei),
     apoi o punem la loc, rotita inapoi si (optional) INCLINATA cu "skew" (paralelogram, ca la barile de pe bordurile BMW). Marginile A/B = marginea de sus / de jos,
     scala = [valoare, pozitie X in 0..1]. Umbrele se rotesc odata cu bara. */
  /* bara ORIZONTALA vazuta ca bara verticala: latimea devine inaltime, punctele si umbra se rotesc cu 90 de grade */
  function mbarVert(e, cx, cy){
    var e2={}, k; for(k in e) e2[k]=e[k];
    e2.orient='v'; e2._vert=true; e2.width=e.height; e2.height=e.width; e2._cx=cx; e2._cy=cy;
    var ea=(e.a&&e.a.length?e.a:[[0,0],[1,0]]), eb=(e.b&&e.b.length?e.b:[[0,1],[1,1]]);
    e2.a=ea.map(function(p){ return [p[1],1-p[0]]; }); e2.b=eb.map(function(p){ return [p[1],1-p[0]]; });
    e2.scale=(e.scale&&e.scale.length>1?e.scale:[[0,0],[100,1]]).map(function(s2){ return [s2[0],1-s2[1]]; });
    e2.shadowX=num(e.shadowY,6); e2.shadowY=-num(e.shadowX,0); e2.tipShadowX=num(e.tipShadowY,3); e2.tipShadowY=-num(e.tipShadowX,0);
    return e2;
  }
  var _tmpH=null;
  function drawMbarH(cv,sig,e,op){
    var w=(e.width||100)*e._scale, h=(e.height||100)*e._scale, cx=e._cx, cy=e._cy, sk=num(e.skew,0);
    var st=mbarStyle(e), pd=mbarPad(st), P=Math.ceil(Math.max(pd.x,pd.y)+st.glow+st.ts+6);
    var tw=Math.ceil(h)+2*P, th=Math.ceil(w)+2*P;
    if(tw<8||th<8||tw>4000||th>4000) return;
    if(!_tmpH||_tmpH.w<tw||_tmpH.h<th) _tmpH=new CanvasMod.Canvas(Math.max(tw,_tmpH?_tmpH.w:0), Math.max(th,_tmpH?_tmpH.h:0));
    var T=_tmpH, TW=T.w, td=T.d;
    for(var zy=0;zy<th;zy++) td.fill(0, zy*TW*4, (zy*TW+tw)*4);
    var Cx=P+Math.ceil(h/2), Cy=P+Math.ceil(w/2), fy=cy-Math.floor(cy);
    var e2=mbarVert(e, Cx+fy, Cy);
    T._cx0=0; T._cy0=0; T._cx1=tw; T._cy1=th;
    drawMbar(T, sig, e2, op);
    T._cx0=null; T._cy0=null; T._cx1=null; T._cy1=null;
    // rotire inapoi (+ shear): pixel destinatie (x,y) <- temp coloana Cx+y-floor(cy), rand (Cy-dxun-0.5), dxun = x+.5-cx - sk*(y+.5-cy)
    var d=cv.d, W=cv.w, c0=cv._cx0||0, r0=cv._cy0||0, c1=(cv._cx1==null?cv.w:cv._cx1), r1=(cv._cy1==null?cv.h:cv._cy1);
    var ext=Math.ceil(w/2+P+Math.abs(sk)*(h/2+P))+2, yA=Math.max(r0,Math.floor(cy-h/2-P)), yB=Math.min(r1,Math.ceil(cy+h/2+P)+1);
    var xA=Math.max(c0,Math.floor(cx-ext)), xB=Math.min(c1,Math.ceil(cx+ext)), fcy=Math.floor(cy);
    for(var y=yA;y<yB;y++){
      var col=Cx+y-fcy; if(col<0||col>=tw) continue;
      for(var x=xA;x<xB;x++){
        var dxun=(x+0.5-cx)-sk*(y+0.5-cy), t=(Cy-dxun)-0.5, j0=Math.floor(t), f=t-j0;
        if(j0<-1||j0>=th) continue;
        var i0=j0>=0&&j0<th?((j0*TW+col)*4):-1, i1=(j0+1>=0&&j0+1<th)?(((j0+1)*TW+col)*4):-1, g0=1-f;
        var a0=i0>=0?td[i0+3]:0, a1=i1>=0?td[i1+3]:0, sa=a0*g0+a1*f; if(sa<=0.5) continue;
        var r=(i0>=0?td[i0]*g0:0)+(i1>=0?td[i1]*f:0), g1=(i0>=0?td[i0+1]*g0:0)+(i1>=0?td[i1+1]*f:0), b=(i0>=0?td[i0+2]*g0:0)+(i1>=0?td[i1+2]*f:0);
        var di=(y*W+x)*4, ia=1-sa/255;
        d[di]=(r+d[di]*ia)|0; d[di+1]=(g1+d[di+1]*ia)|0; d[di+2]=(b+d[di+2]*ia)|0; var na=sa+d[di+3]*ia; d[di+3]=na>255?255:na;
      }
    }
  }

  /* id scurt pentru o sursa de imagine (data-URL mare) ca sa intre ieftin in cheia vizuala */
  var _srcIds=Object.create(null), _srcN=0;
  function srcId(x){ if(!x) return 0; var v=_srcIds[x]; if(!v){ v=++_srcN; _srcIds[x]=v; } return v; }

  /* ---- OVERLAY de culoare (source-atop): culoarea se amesteca DOAR peste pixelii stratului, alfa ramane ---- */
  var _tmpC=null, _ovBusy=false;
  function drawWithOverlay(cv,sig,layer,e){
    var bb=leafBBox(cv,sig,layer); if(!bb) return;
    var W=cv.w, H=cv.h;
    var x0=Math.max(cv._cx0||0, Math.floor(bb.x0)-2), y0=Math.max(cv._cy0||0, Math.floor(bb.y0)-2);
    var x1=Math.min(cv._cx1==null?W:cv._cx1, Math.ceil(bb.x1)+2), y1=Math.min(cv._cy1==null?H:cv._cy1, Math.ceil(bb.y1)+2);
    if(x1<=x0||y1<=y0) return;
    if(!_tmpC||_tmpC.w!==W||_tmpC.h!==H) _tmpC=new CanvasMod.Canvas(W,H);
    zeroRectTmp(_tmpC.d, W, x0, y0, x1, y1); _tmpC.clip(x0, y0, x1, y1);
    _ovBusy=true; try { drawLayer(_tmpC, sig, layer); } finally { _ovBusy=false; }
    _tmpC.unclip();
    var ov=rgba(e.overlayColor), a=clamp01(num(e.overlayAlpha,0)), d=_tmpC.d, ia=1-a, orr=ov[0]*a, og=ov[1]*a, ob=ov[2]*a;
    for(var y=y0;y<y1;y++){ var bi=(y*W+x0)*4;
      for(var x=x0;x<x1;x++,bi+=4){ if(d[bi+3]===0) continue; d[bi]=d[bi]*ia+orr; d[bi+1]=d[bi+1]*ia+og; d[bi+2]=d[bi+2]*ia+ob; } }
    var s0=cv._cx0, s1=cv._cy0, s2=cv._cx1, s3=cv._cy1;
    cv._cx0=x0; cv._cy0=y0; cv._cx1=x1; cv._cy1=y1;
    blendOverClipped(cv, d);
    cv._cx0=s0; cv._cy0=s1; cv._cx1=s2; cv._cy1=s3;
  }

  /* ---- PROGRESS DIN IMAGINI: imaginea de baza (goala) + imaginea "plin" aratata progresiv dupa e._fill (0..1).
     Progresul se masoara pe zona OPACA a imaginii "plin" (nu pe tot cadrul), deci merge si cu PNG-uri cat tot ecranul
     (ex. bara de temperatura 1920x720). Directii: left = de la stanga, right = de la dreapta, up = de jos in sus, down = de sus in jos.
     Imaginea noua are mereu MARIMEA stratului (nu se schimba dimensiunea cand schimbi sursa). ---- */
  /* "Overlay culoare imagine PLINA": copie colorata a imaginii pline (alfa ramane), tinuta pe imaginea ei ca sa nu
     se recalculeze la fiecare cadru; dispare odata cu imaginea din cache. Cel mult 4 culori pe imagine. */
  function tintedImage(im, color, a){
    var key=color+'|'+a, c=im._tints||(im._tints={ n:0, m:Object.create(null) });
    if(c.m[key]) return c.m[key];
    var ov=rgba(color), ia=1-a, or=ov[0]*a, og=ov[1]*a, ob=ov[2]*a, src=im.data, d=new Uint8Array(src.length);
    for(var i=0;i<src.length;i+=4){ d[i]=src[i]*ia+or; d[i+1]=src[i+1]*ia+og; d[i+2]=src[i+2]*ia+ob; d[i+3]=src[i+3]; }
    var out={}; for(var k in im) if(k!=='_tints') out[k]=im[k]; out.data=d;
    if(c.n>=4){ c.n=0; c.m=Object.create(null); }
    c.n++; c.m[key]=out; return out;
  }
  function drawProgress(cv,e,w,h,cx,cy,op){
    var ox=cx-w/2, oy=cy-h/2, f=clamp01(e._fill), dir=e.dir||'left';
    var base=e.src?decodePNG(e.src):null;
    if(base) blendIm(cv, base, ox, oy, w, h, op); else if(e.type==='imagebar') placeholder(cv,ox,oy,w,h);
    if(f<=0) return;
    var fi=e.fillSrc?decodePNG(e.fillSrc):null;
    if(fi && e.fillOverlayColor){ var oa=e.fillOverlayAlpha==null?1:clamp01(num(e.fillOverlayAlpha,1)); if(oa>0) fi=tintedImage(fi, e.fillOverlayColor, oa); }
    var bx0=ox, by0=oy, bx1=ox+w, by1=oy+h;
    if(fi && fi._ob && !fi._ob.empty){ var kx=w/fi.w, ky=h/fi.h; bx0=ox+fi._ob.x0*kx; by0=oy+fi._ob.y0*ky; bx1=ox+fi._ob.x1*kx; by1=oy+fi._ob.y1*ky; }
    var rx0=ox, ry0=oy, rx1=ox+w, ry1=oy+h;
    if(f<1){
      if(dir==='left') rx1=bx0+(bx1-bx0)*f; else if(dir==='right') rx0=bx1-(bx1-bx0)*f;
      else if(dir==='up') ry0=by1-(by1-by0)*f; else ry1=by0+(by1-by0)*f;
    }
    rx0=Math.round(rx0); ry0=Math.round(ry0); rx1=Math.round(rx1); ry1=Math.round(ry1);
    var s0=cv._cx0, s1=cv._cy0, s2=cv._cx1, s3=cv._cy1;
    var nx0=Math.max(s0||0, rx0), ny0=Math.max(s1||0, ry0), nx1=Math.min(s2==null?cv.w:s2, rx1), ny1=Math.min(s3==null?cv.h:s3, ry1);
    if(nx1<=nx0 || ny1<=ny0) return;
    cv._cx0=nx0; cv._cy0=ny0; cv._cx1=nx1; cv._cy1=ny1;
    if(fi) blendIm(cv, fi, ox, oy, w, h, op);
    else cv.fillRect(nx0, ny0, nx1-nx0, ny1-ny0, colAlpha(e.color||'#2cc6ff', op*0.85));
    cv._cx0=s0; cv._cy0=s1; cv._cx1=s2; cv._cy1=s3;
  }

  /* ---- desenul unui layer ---- */
  function drawLayer(cv,sig,layer){
    var e=effective(sig,layer); if(e.visible===false) return;
    var op=e._op; if(op<=0) return;
    var w=(e.width||100)*e._scale, h=(e.height||100)*e._scale;
    var cx=e._cx, cy=e._cy, ang=e._rot||0, t=e.type;
    var col=e.color||'#2cc6ff';
    if(!_ovBusy && e.overlayColor && num(e.overlayAlpha,0)>0 && t!=='text' && t!=='map' && t!=='mbar'){ drawWithOverlay(cv,sig,layer,e); return; }

    if(t==='text'){
      var str=applyTokens(sig,richMark(e.text)); var lines=str.split('\n');
      var size=Math.round((e.fontSize||40)*e._scale), lh=(e.fontSize||40)*1.1*e._scale;
      var fam=famOf(e,plainRich(str)), color=colAlpha(e.color||'#ffffff',op);
      var ax = cx + (e.align==='left'? -w/2 : e.align==='right'? w/2 : 0);
      var sy = -(lines.length-1)*lh/2;
      for(var i=0;i<lines.length;i++){
        var ymid=cy+sy+i*lh, ybase=ymid+size*0.34;
        var ts=txtStyle(e);
        if(!ts || !richStyled(cv, lines[i], ax, ybase, size, color, fam, (e.align||'center'), ts, op)) richDraw(cv, lines[i], ax, ybase, size, color, fam, (e.align||'center'));
      }
      return;
    }
    if(t==='imagebar' || (t==='image' && e.fillSrc)){ drawProgress(cv,e,w,h,cx,cy,op); return; }
    if(t==='image'){
      if(typeof e.src==='string' && e.src.indexOf('@car')===0 && !ang){ drawCarPhoto(cv, cx-w/2, cy-h/2, w, h, op, e.src); return; }
      var im=decodePNG(e.src);
      if(im){ if(ang) blendScaledRot(cv, im.data, im.w, im.h, cx, cy, w, h, op, ang, im.dw!=null?im:null);
        else blendIm(cv, im, cx-w/2, cy-h/2, w, h, op); }
      else placeholder(cv, cx-w/2, cy-h/2, w, h);
      return;
    }
    if(t==='map'){ drawMap(cv,e,sig); return; }
    if(t==='mbar'){ drawMbar(cv,sig,e,op); return; }

    /* ---- forme ---- */
    var sh=e.shape;
    if(sh==='needle'){
      var len=h, bw=w;
      var pts=[[0,-len],[bw/2,0],[0,len*0.12],[-bw/2,0]].map(function(p){ var r=rot(p[0],p[1],ang); return [cx+r[0],cy+r[1]]; });
      cv.convex(pts, colAlpha(col,op));
      cv.circle(cx,cy,bw*0.9, colAlpha('#0c0e12',op));
      cv.arc(cx,cy,bw*0.9-3,bw*0.9,0,360, colAlpha(col,op));
      return;
    }
    if(sh==='block'){ var o=offset(cx,cy,w,h,ang); cv.roundRect(o[0],o[1],w,h,e.radius||12, colAlpha(col,op)); return; }
    if(sh==='dot'){ cv.circle(cx,cy,Math.min(w,h)/2, colAlpha(col,op)); return; }
    if(sh==='bar'){
      var ob=offset(cx,cy,w,h,ang), r=Math.min(h/2,10);
      cv.roundRect(ob[0],ob[1],w,h,r, colAlpha('#ffffff',op*0.08*12.5>1?op*0.08:op*0.08));
      cv.roundRect(ob[0],ob[1],w,h,r, [255,255,255,Math.round(op*20)]);
      var fw2=w*clamp01(e._fill); if(fw2>1) cv.roundRect(ob[0],ob[1],fw2,h,r, colAlpha(col,op));
      return;
    }
    if(sh==='ring'){
      var rad=Math.min(w,h)/2-(e.thickness||20)/2, th=e.thickness||20, r0=rad-th/2, r1=rad+th/2;
      var a0=(e.startAngle||135)+90, sw=(e.sweep||270);           // +90: canvas(est=0) -> kit(nord=0)
      cv.arc(cx,cy,r0,r1,a0,a0+sw, [255,255,255,Math.round(op*20)], {round:true});
      var f2=clamp01(e._fill); if(f2>0.001) cv.arc(cx,cy,r0,r1,a0,a0+sw*f2, colAlpha(col,op), {round:true});
      return;
    }
    if(sh==='tick'){
      var radt=Math.min(w,h)/2, a0t=(e.startAngle||135), swt=(e.sweep||270), n=(e.ticks||9);
      for(var k=0;k<=n;k++){ var a=(a0t+swt*(k/n))*Math.PI/180, rr1=radt, rr2=radt-((k%2)?12:22);
        cv.line(cx+Math.cos(a)*rr1, cy+Math.sin(a)*rr1, cx+Math.cos(a)*rr2, cy+Math.sin(a)*rr2, 3, colAlpha(col,op)); }
      return;
    }
    if(sh==='custom'){
      var pts2=(e.points||[[0,0],[1,0],[1,1],[0,1]]).map(function(p){ var lx=(p[0]-0.5)*w, ly=(p[1]-0.5)*h, r2=rot(lx,ly,ang); return [cx+r2[0],cy+r2[1]]; });
      cv.convex(pts2, colAlpha(col,op)); return;
    }
  }
  function offset(cx,cy,w,h,ang){ if(!ang) return [cx-w/2,cy-h/2]; var r=rot(-w/2,-h/2,ang); return [cx+r[0],cy+r[1]]; }
  function placeholder(cv,ox,oy,w,h){ cv.strokeRoundRect(ox,oy,w,h,6,2,[42,49,64,255]); }

  /* HARTA: forma ei este cea din Configurator (dreptunghi cu colturi rotunjite, margini netede).
     Live -> gaura transparenta de aceeasi forma (cluster-render gazduieste harta telefonului SUB panoul nostru).
     Pana vine harta -> fond negru opac + placeholderul, ca sa NU se vada navigatia originala BMW. */
  /* forma desenata liber (e.points, 0..1 in cutia hartii): acoperirea fiecarui pixel, cu margini netede; tinuta minte */
  var _poly={ key:'', m:null };
  function polyMask(pts, x, y, w, h){
    var x0=Math.floor(x), y0=Math.floor(y), mw=Math.ceil(x+w)-x0, mh=Math.ceil(y+h)-y0;
    var key=[x,y,w,h,pts.join(';')].join('|'); if(_poly.key===key) return _poly.m;
    var a=new Float32Array(mw*mh), P=pts.map(function(p){ return [x+p[0]*w-x0, y+p[1]*h-y0]; }), S=4;
    for(var sy=0;sy<mh*S;sy++){ var yy=(sy+0.5)/S, xs=[];
      for(var i=0,j=P.length-1;i<P.length;j=i++){ var A=P[i], B=P[j]; if((A[1]>yy)!==(B[1]>yy)) xs.push(A[0]+(yy-A[1])*(B[0]-A[0])/(B[1]-A[1])); }
      xs.sort(function(p,q){ return p-q; });
      var row=(sy/S|0)*mw;
      for(var k=0;k+1<xs.length;k+=2){ var l=Math.max(0,xs[k]), r=Math.min(mw,xs[k+1]);
        for(var px=Math.floor(l);px<r;px++) a[row+px]+=(Math.min(r,px+1)-Math.max(l,px))/S; } }
    _poly.key=key; _poly.m={ x0:x0, y0:y0, w:mw, h:mh, a:a };
    return _poly.m;
  }
  /* cat din pixel e in interiorul formei (0..1) */
  function mapShape(e){
    var w=(e.width||100)*e._scale, h=(e.height||100)*e._scale, x=e._cx-w/2, y=e._cy-h/2;
    if(e.points && e.points.length>=3){
      var m=polyMask(e.points, x, y, w, h);
      return { x:x, y:y, w:w, h:h, cov:function(px,py){ var i=px-m.x0, j=py-m.y0; if(i<0||j<0||i>=m.w||j>=m.h) return 0; var c=m.a[j*m.w+i]; return c>1?1:c; } };
    }
    var r=e.radius!=null&&e.radius!==''?+e.radius:12; r=Math.max(0, Math.min(r||0, w/2, h/2));
    return { x:x, y:y, w:w, h:h, r:r, cov:function(px,py){
      var dx=Math.max(x+r-(px+0.5), (px+0.5)-(x+w-r), 0), dy=Math.max(y+r-(py+0.5), (py+0.5)-(y+h-r), 0);
      if(px+0.5<x||px+0.5>x+w||py+0.5<y||py+0.5>y+h) return 0;
      if(!dx||!dy) return 1;
      var c=r+0.5-Math.sqrt(dx*dx+dy*dy); return c<0?0:(c>1?1:c); } };
  }
  function clipBox(cv, x, y, w, h){
    return { x0:Math.max(cv._cx0||0, Math.floor(x)), y0:Math.max(cv._cy0||0, Math.floor(y)),
             x1:Math.min(cv._cx1==null?cv.w:cv._cx1, Math.ceil(x+w)), y1:Math.min(cv._cy1==null?cv.h:cv._cy1, Math.ceil(y+h)) };
  }
  /* pixel peste pixel, alfa "drept" (corect si peste gaura transparenta) */
  function over(d, i, r, g, b, sa){
    if(sa<=0) return;
    var da=d[i+3]/255, oa=sa+da*(1-sa), k=da*(1-sa);
    d[i]=(r*sa+d[i]*k)/oa; d[i+1]=(g*sa+d[i+1]*k)/oa; d[i+2]=(b*sa+d[i+2]*k)/oa; d[i+3]=oa*255;
  }
  /* mask = alfa (RGBA) a stratului de baza cand harta e ea insasi clipping mask peste o forma */
  function drawMap(cv,e,sig,mask){
    var op=(e._op!=null?e._op:1), sh=mapShape(e), bx=clipBox(cv,sh.x,sh.y,sh.w,sh.h), d=cv.d, W=cv.w, x, y, i, c;
    var live=!!(sig && sig._mapLive);
    for(y=bx.y0;y<bx.y1;y++){ for(x=bx.x0;x<bx.x1;x++){
      c=sh.cov(x,y); i=(y*W+x)*4; if(mask) c*=mask[i+3]/255;
      if(c<=0) continue;
      if(live){ d[i+3]=d[i+3]*(1-c); continue; }
      over(d,i,0,(sig&&sig._editorGreen)?177:0,(sig&&sig._editorGreen)?64:0,c*op);   // verde doar in Configurator
    } }
    if(!live) cv.text('Loading maps ..', sh.x+sh.w/2, sh.y+sh.h/2+7, 20, [150,156,166,Math.round(op*255)], {literal:true, align:'center', font:'label'});
    // numele strazii (din nav BMW) peste harta, daca e disponibil
    var nm=(sig&&sig.nume_strada)||''; if(nm && !mask){
      cv.roundRect(sh.x+10,sh.y+sh.h-40,Math.min(sh.w-20, nm.length*12+24),30, [8,12,18,Math.round(op*200)]);
      cv.text(nm, sh.x+22, sh.y+sh.h-18, 20, [233,238,247,Math.round(op*255)], {literal:true, align:'left', font:'label'});
    }
  }

  /* ---- walk arbore (grupuri). clip/izolare simplificate in v1. ---- */
  function renderNodes(cv,sig,nodes){
    (nodes||[]).forEach(function(n){
      if(n.visible===false) return;
      if(n.kind==='group'){ renderNodes(cv,sig,n.children); return; }
      drawLayer(cv,sig,n);
    });
  }

  /* ---- intra in conditii: adnoteaza _kind pt. conversie unitate prag ---- */
  var SIG_KIND={viteza:'speed',turatie:'rpm',temp_apa:'temp',temp_ext:'temp',combustibil:'pct',treapta:'gear',putere:'power',km:'dist',procent_baterie:'pct',kw_baterie:'powerkw',temp_roata_fl:'temp',temp_roata_fr:'temp',temp_roata_rl:'temp',temp_roata_rr:'temp',temp_cutie:'temp',km_electric:'dist',consum:'cons',consum_med:'cons'};
  var _bars=Object.create(null);   // id -> bara M (pentru "ataseaza la linia barei")
  function annotate(design){
    (design.designs||[design]).forEach(function(d){ walk(d.root||[], function(n){ if(n.type==='mbar'&&n.id) _bars[n.id]=n; }); });
    (design.designs||[design]).forEach(function(d){ walk(d.root||[], function(n){ (n.conditions||[]).forEach(function(c){ c._kind=SIG_KIND[c.signal]||''; }); }); });
  }
  /* ---- WIDGETURI: grupuri bifate "ESTE WIDGET" (n.widget, n.widgetOrd = ordinea bifarii). Doar unul e vizibil;
     restul NU se randeaza (effective -> visible=false). Steagurile sunt ne-enumerabile ca sa nu ajunga in designs.json. ---- */
  function wdef(n,k,v){ if(Object.prototype.hasOwnProperty.call(n,k)){ n[k]=v; return; }   // exista deja (ne-enumerabil): scriere simpla, mult mai ieftina
    try { Object.defineProperty(n,k,{value:v,writable:true,configurable:true,enumerable:false}); } catch(e){ n[k]=v; } }
  function widgetGroups(design){ var ws=[]; (function f(nodes){ (nodes||[]).forEach(function(n){ if(n.kind==='group'){ if(n.widget) ws.push(n); else f(n.children); } }); })(design.root||[]);
    return ws.map(function(g,i){ return {g:g,i:i}; }).sort(function(a,b){ return ((a.g.widgetOrd||1e9)-(b.g.widgetOrd||1e9))||(a.i-b.i); }).map(function(x){ return x.g; }); }
  function applyWidgets(design, idx){
    var ws=widgetGroups(design), act=ws.length?((((idx|0)%(ws.length+1))+ws.length+1)%(ws.length+1))-1:-1;   // idx 0 = FARA widget (toate ascunse), 1..n = widgetul k
    walk(design.root||[], function(n){ if(n._wd) wdef(n,'_wd',false); if(n._wh) wdef(n,'_wh',false); });
    ws.forEach(function(g,i){ var hid=(i!==act); wdef(g,'_wd',true); walk(g.children||[], function(n){ wdef(n,'_wd',true); wdef(n,'_wh',hid); }); });
    wdef(design,'_wCount',ws.length); wdef(design,'_wAct',act);
    return ws.length;
  }
  /* WIDGET IMPLICIT: design.widgetDefault = id-ul grupului-widget aratat primul. Cu el, schimbarea trece doar printre widgeturi (1..n), fara 'nimic'.
     Fara el: 0 = fara widget intra in ciclu. Returneaza indexul 1..n al widgetului implicit, sau 0 (fara implicit / id sters). */
  function widgetDefaultIndex(design){ var id=design&&design.widgetDefault; if(!id) return 0; var ws=widgetGroups(design); for(var i=0;i<ws.length;i++) if(ws[i].id===id) return i+1; return 0; }
  function widgetNextIdx(design, cur){ var n=widgetGroups(design).length; if(n<1) return 0; cur=cur|0; if(widgetDefaultIndex(design)) return (cur%n)+1; return (cur+1)%(n+1); }
  /* ---- SHIFT LIGHTS: grupuri bifate "shiftlight" (n.shift, n.shiftOrd, n.shiftRole 'start'|'stop'). Start = primul, stop = ultimul,
     restul se impart egal intre start si stop (sig.shift_start / sig.shift_stop, rpm). Sub start: nimic. Peste stop: clipesc toate. ---- */
  function shiftGroups(design){ var gs=[]; (function f(nodes){ (nodes||[]).forEach(function(n){ if(n.kind==='group'){ if(n.shift) gs.push(n); f(n.children); } }); })(design.root||[]);
    function rank(g){ return g.shiftRole==='start'?0 : g.shiftRole==='stop'?2 : 1; }
    return gs.map(function(g,i){ return {g:g,i:i}; }).sort(function(a,b){ return (rank(a.g)-rank(b.g))||((a.g.shiftOrd||1e9)-(b.g.shiftOrd||1e9))||(a.i-b.i); }).map(function(x){ return x.g; }); }
  function shiftRange(sig){ var a=+(sig&&sig.shift_start)||5000, b=+(sig&&sig.shift_stop)||6000; return { start:a, stop:Math.max(b,a+100) }; }
  function shiftThreshold(sig,i,n){ var r=shiftRange(sig); return n>1 ? r.start+(r.stop-r.start)*i/(n-1) : r.start; }
  /* TREPTELE: un grup cu shiftEach = fiecare strat din el e o treapta (in ordinea din grup); altfel grupul intreg e o treapta.
     shiftMode 'swap' = in grupul acela se vede doar treapta curenta (cadre de animatie); altfel treptele se aduna. */
  function shiftUnits(design){ var u=[]; shiftGroups(design).forEach(function(g){
    if(g.shiftEach && g.children && g.children.length) g.children.forEach(function(c){ u.push({ node:c, g:g, swap:g.shiftMode==='swap' }); });
    else u.push({ node:g, g:g, swap:false }); }); return u; }
  function shiftAlphas(sig,units){
    var n=units.length, r=shiftRange(sig), rpm=(sig&&+sig.turatie)||0, out=[], i;
    var ramp=n>1 ? Math.min(100,(r.stop-r.start)/(n-1)/2) : 100;                  // aprindere lina chiar inainte de prag
    for(i=0;i<n;i++){
      var a=0;
      if(sig&&sig.shift_all) a=1;                                                  // editor: toate vizibile
      else if(rpm>r.stop+50) a=(sig&&sig.shift_blink)?0:1;                         // peste stop: clipesc
      else if(rpm>=r.start){ var t=shiftThreshold(sig,i,n); a= rpm>=t ? 1 : (units[i].swap ? 0 : Math.max(0,(rpm-(t-ramp))/(ramp||1))); }
      out.push(Math.round(a*4)/4);                                                 // 4 trepte: mai putine redesenari pe CPU slab
    }
    if(!(sig&&sig.shift_all)){                                                     // 'swap': ramane doar ultima treapta aprinsa din grup
      var seen=[];
      for(i=n-1;i>=0;i--) if(units[i].swap && out[i]>0){ if(seen.indexOf(units[i].g)>=0) out[i]=0; else seen.push(units[i].g); }
    }
    return out;
  }
  function shiftKey(design,sig){ var u=shiftUnits(design); return u.length ? shiftAlphas(sig,u).join('/') : ''; }
  function applyShift(design,sig){
    var u=shiftUnits(design);
    walk(design.root||[], function(n){ if(n._sa!=null && n._sa!==1) wdef(n,'_sa',1); });
    if(!u.length){ applySli(design,sig); return 0; }
    var al=shiftAlphas(sig,u);
    u.forEach(function(it,i){ var a=al[i];
      wdef(it.g,'_wd',true);
      walk([it.node], function(n){ wdef(n,'_wd',true); if(n.kind==='group') return; if(a<=0) wdef(n,'_wh',true); else if(a<1) wdef(n,'_sa',a); });
    });
    applySli(design,sig);
    return u.length;
  }
  /* ---- SLI: grupurile bifate n.sli pulseaza cat masina e peste limita de viteza (sig.depasire_limita, faza sig.puls) ---- */
  function applySli(design,sig){
    var low=!!(sig&&sig.depasire_limita&&sig.puls);
    (function f(nodes){ (nodes||[]).forEach(function(n){ if(n.kind!=='group') return;
      if(!n.sli){ if(n._sli) walk([n], function(c){ wdef(c,'_sli',false); }); f(n.children); return; }
      walk([n], function(c){ wdef(c,'_sli',true); if(low && c.kind!=='group') wdef(c,'_sa',(c._sa!=null?c._sa:1)*PULS_LOW); });
    }); })(design.root||[]);
  }
  /* ---- NOTIFICARE WIDGET: grupurile bifate n.widgetNotif apar doar cat sig.widget_notif e adevarat (cateva secunde dupa
     schimbarea widgetului); textele bifate n.widgetName arata numele widgetului activ (sig.widget_name). Fara niciun grup
     bifat nu apare nimic. _gh = piesele GPU de sub notificare se ascund cat e pe ecran (stratul GPU sta peste pixeli). ---- */
  function notifLeaves(design){ var out=[], any=false;
    (function f(nodes,inside){ (nodes||[]).forEach(function(n){
      if(n.kind==='group'){ if(n.widgetNotif) any=true; f(n.children, inside||!!n.widgetNotif); }
      else if(inside||n.widgetName) out.push(n); }); })(design.root||[], false);
    return any ? out : [];
  }
  function applyNotif(design,sig){
    var all=[], names=[], any=false;
    (function f(nodes,inside){ (nodes||[]).forEach(function(n){
      if(n._wt!=null) wdef(n,'_wt',null); if(n._gh) wdef(n,'_gh',false);
      if(n.kind==='group'){ if(n.widgetNotif){ any=true; wdef(n,'_wd',true); } f(n.children, inside||!!n.widgetNotif); return; }
      if(inside||n.widgetName) names.push(n); all.push(n); }); })(design.root||[], false);
    if(!names.length) return 0;
    /* fiecare widget poate fi scos din notificare (n.widgetNoNotif); widget_notif=2 = fortat (editorul, ca sa poti edita popup-ul) */
    var aw=widgetGroups(design)[design._wAct], mute=!!(aw&&aw.widgetNoNotif);
    var on=any && !!(sig&&sig.widget_notif) && (!mute || sig.widget_notif===2), first=-1, boxes=[];
    if(design._notifGpu) on=false;        // popup-ul e pe un strat GPU (cu fade): in pixeli nu-l mai desenam
    names.forEach(function(n){
      wdef(n,'_wd',true);
      if(n.widgetName && n.type==='text') wdef(n,'_wt', String((sig&&sig.widget_name)||''));
      if(!on){ wdef(n,'_wh',true); return; }
      if(n.visible===false || n._wh) return;
      var fa=+sig.widget_notif; if(fa>0 && fa<1) wdef(n,'_sa',(n._sa!=null?n._sa:1)*fa);   // fade (previzualizarea din Configurator)
      var i=all.indexOf(n); if(first<0||i<first) first=i;
      var w=+n.width||0, h=+n.height||0; boxes.push([(n.cx||0)-w/2,(n.cy||0)-h/2,(n.cx||0)+w/2,(n.cy||0)+h/2]);
    });
    for(var k=0;k<first;k++){ var p=all[k], pw=+p.width||0, ph=+p.height||0, x0=(p.cx||0)-pw/2, y0=(p.cy||0)-ph/2;
      if(boxes.some(function(b){ return x0<b[2] && x0+pw>b[0] && y0<b[3] && y0+ph>b[1]; })) wdef(p,'_gh',true); }
    return names.length;
  }
  /* widgetul cu indexul idx are notificarea oprita? */
  function widgetMuted(design, idx){ var ws=widgetGroups(design), n=ws.length; if(!n) return false; var act=((((idx|0)%(n+1))+n+1)%(n+1))-1; return !!(ws[act]&&ws[act].widgetNoNotif); }
  function widgetInfo(design){ var ws=widgetGroups(design); return ws.map(function(g){ return g.name||g.id||'?'; }); }
  function walk(nodes,fn){ (nodes||[]).forEach(function(n){ fn(n); if(n.kind==='group')walk(n.children,fn); }); }

  /* un layer e DINAMIC daca se poate schimba de la un cadru la altul (bindings/conditii,
     text cu token %...%, sau harta). Orice altceva e STATIC (fundal, etichete fixe, ace fixe). */
  function nodeDynamic(n){
    if(!n || n.visible===false) return false;
    if(n._wd || n._sli) return true;
    if(n.type==='text' && n.unitSrc) return true;      // textul se schimba cu unitatea bordului                                // stratele din widgeturi nu se coc in fundal (apar/dispar)
    if(n.bindings && n.bindings.length) return true;
    if(n.attachTo) return true;                       // urmareste varful unei bare M
    if(n.conditions && n.conditions.length) return true;
    if(n.kind==='group') return (n.children||[]).some(nodeDynamic);
    if(n.type==='map' || n.type==='mbar' || n.mediaCover) return true;
    if(n.type==='text' && /%[^%]+%/.test(n.text||'')) return true;
    return false;
  }
  /* aplatizeaza arborele in ordinea de desen (grupurile sunt simple containere - renderNodes
     NU aplica transformari de grup -, deci aplatizarea e echivalenta cu renderNodes). */
  function flattenLeaves(nodes, out){
    (nodes||[]).forEach(function(n){
      if(n.visible===false) return;
      if(n.kind==='group'){ flattenLeaves(n.children, out); return; }
      out.push(n);
    });
    return out;
  }

  /* ---- CLIPPING MASK (strat decupat la forma stratului de dedesubt, ca in Photoshop) ----
     Un strat cu clip=true se afiseaza DOAR unde stratul de sub el (baza) are pixeli. Gruparea:
     baza porneste o "unitate", straturile clip consecutive de deasupra se adauga la ea. Desenam
     baza intr-un buffer transparent, apoi fiecare strat clip "source-atop" (doar peste alfa bazei),
     apoi compunem rezultatul peste panou. Grupurile sunt doar containere (fara transformari), deci
     ordinea aplatizata e ordinea reala de desen -> gruparea pe lista aplatizata e corecta. */
  function buildUnits(leaves){
    var units=[];
    for(var i=0;i<leaves.length;i++){
      if(leaves[i].clip===true && units.length) units[units.length-1].push(leaves[i]);
      else units.push([leaves[i]]);
    }
    return units;
  }
  var _tmpA=null, _tmpB=null;
  function ensureTmp(W,H){
    if(!_tmpA||_tmpA.w!==W||_tmpA.h!==H) _tmpA=new CanvasMod.Canvas(W,H);
    if(!_tmpB||_tmpB.w!==W||_tmpB.h!==H) _tmpB=new CanvasMod.Canvas(W,H);
  }
  /* B peste A doar unde A are deja alfa (Porter-Duff "source-atop"); alfa lui A ramane neschimbata. */
  function sourceAtop(A, B){
    for(var i=0;i<A.length;i+=4){
      var da=A[i+3]; if(da===0) continue;
      var sa=B[i+3]; if(sa===0) continue;
      var s=sa/255, is=1-s;
      A[i]=B[i]*s+A[i]*is; A[i+1]=B[i+1]*s+A[i+1]*is; A[i+2]=B[i+2]*s+A[i+2]*is;
    }
  }
  /* A (buffer transparent) peste panoul cv, src-over, DOAR in regiunea de clip curenta a lui cv. */
  function blendOverClipped(cv, A){
    var d=cv.d, W=cv.w, x0=cv._cx0||0, y0=cv._cy0||0, x1=(cv._cx1==null?W:cv._cx1), y1=(cv._cy1==null?cv.h:cv._cy1);
    for(var y=y0;y<y1;y++){ var bi=(y*W+x0)*4;
      for(var x=x0;x<x1;x++){ var sa=A[bi+3];
        if(sa!==0){ var s=sa/255, is=1-s;
          d[bi]=A[bi]*s+d[bi]*is; d[bi+1]=A[bi+1]*s+d[bi+1]*is; d[bi+2]=A[bi+2]*s+d[bi+2]*is;
          var na=sa+d[bi+3]*is; d[bi+3]=na>255?255:na;
        }
        bi+=4;
      }
    }
  }
  function zeroRectTmp(D, W, x0, y0, x1, y1){ for(var y=y0;y<y1;y++){ D.fill(0, (y*W+x0)*4, (y*W+x1)*4); } }
  function sourceAtopRect(A, B, W, x0, y0, x1, y1){
    for(var y=y0;y<y1;y++){ var i=(y*W+x0)*4, e=(y*W+x1)*4;
      for(;i<e;i+=4){ var da=A[i+3]; if(da===0) continue; var sa=B[i+3]; if(sa===0) continue;
        var s=sa/255, is=1-s; A[i]=B[i]*s+A[i]*is; A[i+1]=B[i+1]*s+A[i+1]*is; A[i+2]=B[i+2]*s+A[i+2]*is; } }
  }
  /* Rezultatul unui clip exista DOAR unde baza are pixeli (source-atop pastreaza alfa bazei).
     Deci lucram doar in (bbox-ul bazei) ∩ (clip-ul curent al panoului), nu pe tot ecranul.
     Inainte: 2 x fill(5.5MB) + sourceAtop + blend pe 1.4M pixeli LA FIECARE desen -> cel mai
     mare cost pe borduri cu "highlight" pe cifre. Acum: doar dreptunghiul util. Identic la pixel. */
  function drawClipRun(cv, sig, unit){
    ensureTmp(cv.w, cv.h);
    var bb=leafBBox(cv, sig, unit[0]); if(!bb) return;
    var W=cv.w, H=cv.h;
    var x0=Math.max(cv._cx0||0, Math.floor(bb.x0)-2), y0=Math.max(cv._cy0||0, Math.floor(bb.y0)-2);
    var x1=Math.min(cv._cx1==null?W:cv._cx1, Math.ceil(bb.x1)+2), y1=Math.min(cv._cy1==null?H:cv._cy1, Math.ceil(bb.y1)+2);
    if(x1<=x0||y1<=y0) return;
    zeroRectTmp(_tmpA.d, W, x0, y0, x1, y1); _tmpA.clip(x0, y0, x1, y1);
    drawLayer(_tmpA, sig, unit[0]);                       // baza pe fundal transparent (doar in dreptunghi)
    for(var i=1;i<unit.length;i++){ if(unit[i].visible===false) continue;
      zeroRectTmp(_tmpB.d, W, x0, y0, x1, y1); _tmpB.clip(x0, y0, x1, y1);
      drawLayer(_tmpB, sig, unit[i]);
      sourceAtopRect(_tmpA.d, _tmpB.d, W, x0, y0, x1, y1);   // stratul clip, decupat la alfa bazei
    }
    _tmpA.unclip(); _tmpB.unclip();
    var s0=cv._cx0, s1=cv._cy0, s2=cv._cx1, s3=cv._cy1;   // blend peste panou doar in dreptunghi
    cv._cx0=x0; cv._cy0=y0; cv._cx1=x1; cv._cy1=y1;
    blendOverClipped(cv, _tmpA.d);
    cv._cx0=s0; cv._cy0=s1; cv._cx1=s2; cv._cy1=s3;
  }
  /* clipping care implica harta: cand harta e live baza nu are pixeli (e gaura), deci "source-atop" ar sterge
     straturile de deasupra (umbre, rame). Masca se ia din FORMA bazei, iar straturile se pun direct peste panou. */
  function drawMapRun(cv, sig, unit){
    ensureTmp(cv.w, cv.h);
    var bb=leafBBox(cv, sig, unit[0]); if(!bb) return;
    var bx=clipBox(cv, bb.x0-2, bb.y0-2, bb.x1-bb.x0+4, bb.y1-bb.y0+4); if(bx.x1<=bx.x0||bx.y1<=bx.y0) return;
    var W=cv.w, x, y, i, d=cv.d, M=_tmpA.d, B=_tmpB.d, base=unit[0], sh=null;
    zeroRectTmp(M, W, bx.x0, bx.y0, bx.x1, bx.y1);
    if(base.type==='map'){
      var be=effective(sig, base); sh=mapShape(be);
      for(y=bx.y0;y<bx.y1;y++) for(x=bx.x0;x<bx.x1;x++) M[(y*W+x)*4+3]=sh.cov(x,y)*255;
      drawMap(cv, be, sig);
    } else {
      _tmpA.clip(bx.x0,bx.y0,bx.x1,bx.y1); drawLayer(_tmpA, sig, base); _tmpA.unclip();
      for(y=bx.y0;y<bx.y1;y++) for(x=bx.x0;x<bx.x1;x++){ i=(y*W+x)*4; over(d,i,M[i],M[i+1],M[i+2],M[i+3]/255); }
    }
    for(var n=1;n<unit.length;n++){
      var l=unit[n]; if(l.visible===false) continue;
      var e=effective(sig, l); if(e.visible===false||e._op<=0) continue;
      if(l.type==='map'){ drawMap(cv, e, sig, M); continue; }
      zeroRectTmp(B, W, bx.x0, bx.y0, bx.x1, bx.y1);
      _tmpB.clip(bx.x0,bx.y0,bx.x1,bx.y1); drawLayer(_tmpB, sig, l); _tmpB.unclip();
      for(y=bx.y0;y<bx.y1;y++) for(x=bx.x0;x<bx.x1;x++){ i=(y*W+x)*4; if(B[i+3] && M[i+3]) over(d,i,B[i],B[i+1],B[i+2],(B[i+3]/255)*(M[i+3]/255)); }
    }
  }
  function drawUnit(cv, sig, unit){
    if(unit.length===1) return drawLayer(cv, sig, unit[0]);
    for(var i=0;i<unit.length;i++) if(unit[i].type==='map') return drawMapRun(cv, sig, unit);
    drawClipRun(cv, sig, unit);
  }
  function hasClip(root){ var f=false; walk(root||[], function(n){ if(n && n.clip===true) f=true; }); return f; }
  function unitKey(sig, unit, q){ var s=leafKey(sig, unit[0], q); for(var i=1;i<unit.length;i++) s+='#'+leafKey(sig, unit[i], q); return s; }
  function unitBBox(cv, sig, unit){ var o=null;
    // clip-run: rezultatul e inclus in alfa bazei -> bbox-ul bazei (nu cercul imaginii care se roteste peste ea)
    if(unit.length>1){ var bb=leafBBox(cv, sig, unit[0]); return bb ? {x0:bb.x0-2, y0:bb.y0-2, x1:bb.x1+2, y1:bb.y1+2} : null; }
    for(var i=0;i<unit.length;i++){ var b=leafBBox(cv, sig, unit[i]); if(!b) continue;
      if(!o) o={x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1}; else { if(b.x0<o.x0)o.x0=b.x0; if(b.y0<o.y0)o.y0=b.y0; if(b.x1>o.x1)o.x1=b.x1; if(b.y1>o.y1)o.y1=b.y1; } }
    return o;
  }
  var _scratch=null;

  /* ============================================================================
     RANDARE INCREMENTALA (optimizare globala, pentru masina)
     Nu redesenam tot panoul in fiecare cadru. Tinem cheia vizuala a fiecarui strat;
     cand se schimba doar cateva (ex. acele de viteza/rpm), recompunem DOAR regiunea lor:
     clip pe acel dreptunghi -> fundal -> redesenam straturile care ating regiunea, in
     ordine. Rezultatul in regiune e IDENTIC la pixel cu render() complet (acelasi drawLayer).
     Intoarce { full, rects } ca main.js sa trimita doar regiunile schimbate.
     ============================================================================ */
  function qz(v, step){ return step ? Math.round(v/step) : v; }
  /* q = cuantizare temporala (optional). O schimbare mai mica decat un pas (ex. acul se
     roteste < 0.6°) da ACEEASI cheie -> stratul NU se redeseneaza -> cadrul se poate sari.
     Pasii sunt sub pragul perceptiei, dar taie enorm din redesenarile inutile (ex. jitter rpm
     la ralanti). Cand stratul chiar se redeseneaza, o face la valoarea EXACTA (drawUnit nu
     cuantizeaza), deci nu pierdem precizie vizuala, doar sarim cadrele imperceptibile. */
  /* STABIL: effective() nu depinde de semnale (doar de steagurile _wh / _sa / _wt puse de widgeturi, shift lights si notificare).
     FIX: nici desenul nu depinde de semnale (fara placeholdere, harta, bare). */
  function steadyLeaf(l){ return !(l.bindings&&l.bindings.length) && !(l.conditions&&l.conditions.length) && !l.attachTo && !l.unitSrc && !l.mediaCover && l.type!=='mbar'; }
  function fixedLeaf(l){ return steadyLeaf(l) && l.type!=='map' && !(l.type==='text' && /%[^%]+%/.test(l.text||'')); }
  function flagTag(l){ return l._wh ? 'H' : (l._sa==null?'':l._sa)+'|'+(l._wt==null?'':'w'+l._wt); }
  function unitTag(unit){   // null = stratul trebuie verificat la fiecare cadru
    if(unit._fix===undefined){ var f=true; for(var i=0;i<unit.length;i++) if(!fixedLeaf(unit[i])) f=false; unit._fix=f; }
    if(!unit._fix) return null;
    var s=flagTag(unit[0]); for(var j=1;j<unit.length;j++) s+='#'+flagTag(unit[j]); return s;
  }
  function leafKey(sig, layer, q){
    if(layer._wh && !(layer.conditions&&layer.conditions.length)) return 'H';   // widget inactiv: ascuns, fara alte calcule
    var e=effective(sig, layer);
    if(e.visible===false || e._op<=0) return 'H';
    var rot=e._rot, fill=e._fill, cx=e._cx, cy=e._cy, op=e._op, sc=e._scale;
    if(q){ rot=qz(rot,q.rot); fill=qz(fill,q.fill); cx=qz(cx,q.pos); cy=qz(cy,q.pos); op=qz(op,q.op); sc=qz(sc,q.scale); }
    var p=[layer.type||'', layer.shape||'', op, rot, sc, cx, cy, fill,
           e.color||'', e.width||'', e.height||'', e.radius||'', e.thickness||'',
           e.startAngle||'', e.sweep||'', e.ticks||'', e.dir||'',
           e.overlayColor||'', e.overlayAlpha||0, e.fillOverlayColor||'', e.fillOverlayAlpha==null?'':e.fillOverlayAlpha, srcId(e.src), srcId(e.fillSrc)];   // imaginea / overlay-ul pot veni din conditii
    if(layer.type==='text') p.push(applyTokens(sig, e.text||''), e.fontSize||'', e.font||'', e.align||'', e.txtOlW||0, e.txtOlColor||'', e.txtShA||0, e.txtShX, e.txtShY, e.txtShB, e.txtShColor||'');
    else if(layer.type==='map') p.push(sig&&sig._mapLive?1:0, (sig&&sig.nume_strada)||'', String(e.points||''));
    else if(layer.type==='mbar') p.push(e.trackColor||'', e.trackAlpha||0, e.shadeSide||'', e.shadeW||0, e.shadeAlpha||0, e.shadeColor||'', e.color2||'', e.tipColor||'', e.fillBottom, e.fillTop, e.glow, e.tipSize, e.tipExt, e.tipDx||0, e.shadowAlpha||0, e.shadowBlur||0, e.shadowX||0, e.shadowY||0, e.shadowColor||'', e.tipOutlineW||0, e.tipOutlineColor||'', e.tipShadowAlpha||0, e.tipShadowBlur||0, e.tipShadowX||0, e.tipShadowY||0, e.tipShadowColor||'', e.orient||'', e.skew||0, JSON.stringify([e.a,e.b]),
      'T'+(e.orient==='h' ? Math.round(mbarTip(sig,e)/4)*4 : Math.round(mbarTip(sig,e))));       // varful TREBUIE sa ramana ultimul (vezi mbarStrip)
    return p.join('~');
  }
  /* extinderea verticala REALA a glifelor unei familii, masurata o data la marimea 100 si scalata (relativ la baseline) */
  var _probe=Object.create(null);
  function textProbe(fam){
    if(_probe[fam]!==undefined) return _probe[fam];
    var r=null;
    try{
      var P=100, base=220, pc=new Canvas(1300, 340), W2=pc.w, top=1e9, bot=-1e9;
      pc.text('ÄÅÖÜgjpqy|(){}[]0QWM%°/@$ÁÉ', 6, base, P, [255,255,255,255], {literal:true, font:fam, align:'left'});
      for(var y=0;y<pc.h;y++){ for(var x=0;x<W2;x++){ if(pc.d[(y*W2+x)*4+3]){ if(y<top)top=y; if(y>bot)bot=y; break; } } }
      if(bot>=top) r={ top:(top-base)/P, bot:(bot+1-base)/P };
    }catch(e){ r=null; }
    _probe[fam]=r; return r;
  }
  function leafBBox(cv, sig, layer){
    var e=effective(sig, layer);
    if(e.visible===false || e._op<=0) return null;
    var w=Math.abs((e.width||100)*e._scale), h=Math.abs((e.height||100)*e._scale);
    var cx=e._cx, cy=e._cy, hx, hy;
    if(layer.type==='mbar'){
      var g=mbarGeom(e), st=mbarStyle(e);
      if(g.horiz){ var PH=Math.ceil(Math.max(mbarPad(st).x,mbarPad(st).y)+st.glow+st.ts+6), sx=Math.abs(num(e.skew,0))*(g.h/2+PH);
        return { x0:g.x0-PH-sx-2, y0:g.y0-PH-2, x1:g.x0+g.w+PH+sx+2, y1:g.y0+g.h+PH+2 }; }
      var sp=mbarSpan(g,g.top,g.bot), m=st.ts/2+2, pd=mbarPad(st);
      return { x0:sp[0]-pd.x-2, y0:g.top-m-pd.y, x1:sp[1]+pd.x+2, y1:g.bot+m+st.ts+pd.y };
    }
    if(layer.type==='imagebar' || (layer.type==='image' && e.fillSrc)){
      var pox=cx-w/2, poy=cy-h/2;
      function ibox(im2){ if(im2 && im2._ob && !im2._ob.empty){ var k1=w/im2.w, k2=h/im2.h; return { x0:pox+im2._ob.x0*k1-1, y0:poy+im2._ob.y0*k2-1, x1:pox+im2._ob.x1*k1+1, y1:poy+im2._ob.y1*k2+1 }; }
        return { x0:pox-1, y0:poy-1, x1:pox+w+1, y1:poy+h+1 }; }
      var b1=ibox(e.src?decodePNG(e.src):null), b2=ibox(e.fillSrc?decodePNG(e.fillSrc):null);
      return { x0:Math.min(b1.x0,b2.x0), y0:Math.min(b1.y0,b2.y0), x1:Math.max(b1.x1,b2.x1), y1:Math.max(b1.y1,b2.y1) };
    }
    if(layer.type==='image'){
      if(typeof e.src==='string' && e.src.indexOf('@car')===0 && !e._rot) return { x0:cx-w/2-2, y0:cy-h/2-2, x1:cx+w/2+2, y1:cy+h/2+2 };
      var im=decodePNG(e.src);
      if(im && im._ob && !im._ob.empty){
        var ob=im._ob, sx=w/im.w, sy=h/im.h;
        if(e._rot){ var Rr=ob.rmax*Math.max(sx,sy)+2; return { x0:cx-Rr, y0:cy-Rr, x1:cx+Rr, y1:cy+Rr }; }
        var ccx=im.w/2, ccy=im.h/2;
        return { x0:cx+(ob.x0-ccx)*sx-1, y0:cy+(ob.y0-ccy)*sy-1, x1:cx+(ob.x1-ccx)*sx+1, y1:cy+(ob.y1-ccy)*sy+1 };
      }
      return { x0:cx-w/2-1, y0:cy-h/2-1, x1:cx+w/2+1, y1:cy+h/2+1 };
    }
    if(layer.type==='text'){
      var size=Math.abs((e.fontSize||40)*e._scale)||1;
      var lines=String(applyTokens(sig, richMark(e.text))).split('\n'), tw=0;
      var tf=famOf(e,plainRich(lines.join('\n'))), pr=textProbe(tf), isz=Math.round(size);
      if(pr){   // bbox pe glifele reale: lungimea fiecarei linii + extinderea verticala a familiei (inainte: ~3x mai mare)
        try {
          var lh2=(e.fontSize||40)*1.1*e._scale, sy2=-(lines.length-1)*lh2/2, ax2=cx+(e.align==='left'?-w/2:e.align==='right'?w/2:0), al=e.align||'center';
          var xt=txtExt(txtStyle(e));
          var bx0=1e9, by0=1e9, bx1=-1e9, by1=-1e9, mg=isz*0.2+4+xt, vm=isz*0.04+2+xt;
          for(var li=0; li<lines.length; li++){
            var lw2=richWidth(cv, lines[li], isz, tf);
            var lx0=al==='center'?ax2-lw2/2:(al==='right'?ax2-lw2:ax2), yb=cy+sy2+li*lh2+isz*0.34;
            if(lx0-mg<bx0)bx0=lx0-mg; if(lx0+lw2+mg>bx1)bx1=lx0+lw2+mg;
            if(yb+pr.top*isz-vm<by0)by0=yb+pr.top*isz-vm; if(yb+pr.bot*isz+vm>by1)by1=yb+pr.bot*isz+vm;
          }
          return { x0:bx0, y0:by0, x1:bx1, y1:by1 };
        } catch(_){}
      }
      try { for(var i=0;i<lines.length;i++){ var lw=richWidth(cv, lines[i], Math.round(size), tf); if(lw>tw)tw=lw; } } catch(_){ tw=w; }
      // acopera orice aliniere (stanga/dreapta/centru) fara sa umfle la tot ecranul pt. texte mari:
      // marginea maxima de o parte = max(w/2, tw-w/2, tw/2); + o bordura pt. anti-aliasing.
      hx = Math.max(w/2, tw - w/2, tw/2) + size*0.5 + 12;
      hy = Math.max(h/2, lines.length*size*1.15/2 + size*0.7) + 12;
    } else if(layer.shape==='needle'){
      /* poligonul real al acului rotit + butucul (inainte: patrat de raza h -> dreptunghiuri murdare de 10x mai mari) */
      var na=(e._rot||0)*Math.PI/180, nc=Math.cos(na), ns=Math.sin(na), nx0=1e9, ny0=1e9, nx1=-1e9, ny1=-1e9, nhr=w*0.9+3;
      [[0,-h],[w/2,0],[0,h*0.12],[-w/2,0]].forEach(function(q){ var rx=cx+q[0]*nc-q[1]*ns, ry=cy+q[0]*ns+q[1]*nc;
        if(rx<nx0)nx0=rx; if(rx>nx1)nx1=rx; if(ry<ny0)ny0=ry; if(ry>ny1)ny1=ry; });
      return { x0:Math.min(nx0,cx-nhr)-3, y0:Math.min(ny0,cy-nhr)-3, x1:Math.max(nx1,cx+nhr)+3, y1:Math.max(ny1,cy+nhr)+3 };
    } else {
      /* bbox STRANS pe forma reala (inainte: patrat de raza hypot/2 + 12 pt. orice forma -> un inel de 460px
         murdarea 726x726 si orice schimbare de turatie retrimitea aproape tot ecranul) */
      var sh2=layer.shape, ang2=(e._rot||0)*Math.PI/180, ca=Math.abs(Math.cos(ang2)), sa=Math.abs(Math.sin(ang2));
      if(sh2==='ring'||sh2==='tick'){ hx=hy=Math.min(w,h)/2+4; }
      else if(sh2==='dot'){ hx=hy=Math.min(w,h)/2+3; }
      else if(sh2==='custom'){
        var pp=(e.points||[[0,0],[1,0],[1,1],[0,1]]), c0=Math.cos(ang2), s0=Math.sin(ang2), cx0=1e9, cy0=1e9, cx1=-1e9, cy1=-1e9;
        pp.forEach(function(q){ var lx=(q[0]-0.5)*w, ly=(q[1]-0.5)*h, rx=cx+lx*c0-ly*s0, ry=cy+lx*s0+ly*c0;
          if(rx<cx0)cx0=rx; if(rx>cx1)cx1=rx; if(ry<cy0)cy0=ry; if(ry>cy1)cy1=ry; });
        return { x0:cx0-3, y0:cy0-3, x1:cx1+3, y1:cy1+3 };
      }
      else { hx=(w*ca+h*sa)/2+3; hy=(w*sa+h*ca)/2+3; }          // block / bar (rotite sau nu)
    }
    return { x0:cx-hx, y0:cy-hy, x1:cx+hx, y1:cy+hy };
  }
  function clearRegion(cv, x0, y0, x1, y1, bg){
    var c=rgba(bg), d=cv.d, W=cv.w, r=c[0], g=c[1], b=c[2], a=c[3];
    for(var y=y0;y<y1;y++){ var bi=(y*W+x0)*4; for(var x=x0;x<x1;x++){ d[bi]=r; d[bi+1]=g; d[bi+2]=b; d[bi+3]=a; bi+=4; } }
  }
  // copie rapida a unui dreptunghi dintr-un buffer in altul (fundal static -> panou)
  function copyRegion(dst, src, x0, y0, x1, y1){
    var W=dst.w, dd=dst.d, sd=src.d, rb=(x1-x0)*4;
    for(var y=y0;y<y1;y++){ var o=(y*W+x0)*4; dd.set(sd.subarray(o, o+rb), o); }
  }
  /* straturile din stratul de pixeli: fara cele mutate pe GPU (st.hide, vezi gpu_layers.js) */
  function baseLeaves(root, st){ var l=flattenLeaves(root, []); return st.hide ? l.filter(function(n){ return st.hide.indexOf(n)<0; }) : l; }
  function unitDynamic(unit){ for(var i=0;i<unit.length;i++) if(nodeDynamic(unit[i])) return true; return false; }
  /* TOATE sursele-imagine ale unui strat: src, fillSrc si cele puse de conditii / cazuri switch (ca sa fie
     decodate din timp, sa nu fie eliberate cat sunt inca folosite si sa nu apara decodari in mijlocul unui cadru) */
  function layerSrcs(l, out){
    if(l.src) out.push(l.src); if(l.fillSrc) out.push(l.fillSrc);
    var cs=l.conditions;
    if(cs) for(var i=0;i<cs.length;i++){ var c=cs[i];
      if(c.then){ if(c.then.src) out.push(c.then.src); if(c.then.fillSrc) out.push(c.then.fillSrc); }
      if(c.cases) for(var k=0;k<c.cases.length;k++){ var t=c.cases[k].then; if(t){ if(t.src) out.push(t.src); if(t.fillSrc) out.push(t.fillSrc); } } }
    return out;
  }
  function unitSrcs(unit){ var o=[]; for(var i=0;i<unit.length;i++) layerSrcs(unit[i], o); return o; }
  // elibereaza din cache imaginile folosite DOAR de straturi statice (sunt deja "coapte" in st.bg)
  function freeStaticImages(units, dyn, n){
    var dynSrc=Object.create(null), du, dl, ss;
    for(du=0;du<n;du++){ if(dyn[du]){ ss=unitSrcs(units[du]); for(dl=0;dl<ss.length;dl++) dynSrc[ss[dl]]=1; } }
    for(var su=0;su<n;su++){ if(!dyn[su]){ ss=unitSrcs(units[su]); for(var sl=0;sl<ss.length;sl++){
      if(!dynSrc[ss[sl]] && imgCache[ss[sl]]!==undefined) delete imgCache[ss[sl]];
    } } }
  }
  /* Un strat fix aflat DEASUPRA unuia care se schimba nu poate fi copt in fundal (ar ajunge sub el -> ramasite):
     il tratam ca dinamic. Se cheama pe rand, de jos in sus, DUPA ce imaginile unitatii sunt decodate (nu decodeaza
     nimic in plus). "Intinderea" unui strat dinamic = reuniunea cutiilor lui pe toata plaja semnalelor si in toate
     widgeturile, deci si pozitiile la care ajunge mai tarziu (ace, bare). */
  function sweepExtent(cv, design, sig, unit){
    var w=(design._wCount|0), e=null, k, s, key;
    for(k=0;k<=8+w;k++){
      var f=k<=8 ? k/8 : 0.6;
      s={}; for(key in sig) s[key]=sig[key];
      s.viteza=f*330; s.acc_viteza=f*330; s.turatie=f*8000; s.temp_apa=-20+f*160; s.temp_ext=-30+f*75; s.temp_cutie=f*150; s.combustibil=f*100; s.km=Math.round(f*999);
      s.cuplu=f*(sig.cuplu_max||800); s.putere=f*(sig.putere_max||300); s.treapta=s.treapta_cutie=Math.round(f*8); s.mod_condus=k<=8?k:(sig.mod_condus||0); s.widget=k<=8?(sig.widget||0):k-8;
      applyWidgets(design, s.widget); applyShift(design, s); applyNotif(design, s);
      var b=unitBBox(cv, s, unit); if(!b) continue;
      if(!e) e={x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1}; else { if(b.x0<e.x0)e.x0=b.x0; if(b.y0<e.y0)e.y0=b.y0; if(b.x1>e.x1)e.x1=b.x1; if(b.y1>e.y1)e.y1=b.y1; }
    }
    applyWidgets(design, sig&&sig.widget); applyShift(design, sig); applyNotif(design, sig);
    return e;
  }
  function promoteUnit(cv, design, sig, st, i){
    if(!st.dyn[i]){
      var b=unitBBox(cv, sig, st.units[i]); if(!b) return;
      for(var k=0;k<st._below.length;k++){ var d=st._below[k]; if(b.x1>d.x0 && b.x0<d.x1 && b.y1>d.y0 && b.y0<d.y1){ st.dyn[i]=true; break; } }
      if(!st.dyn[i]) return;
      if(st._dynSrc){ var ss=unitSrcs(st.units[i]); for(var j=0;j<ss.length;j++) st._dynSrc[ss[j]]=1; }
    }
    var e=sweepExtent(cv, design, sig, st.units[i]); if(e) st._below.push(e);
  }
  /* PREGATIRE INCREMENTALA pe BUCATI (anti-blocaj watchdog pe MGU slab).
     Compunerea completa a unui bord cu imagini mari dureaza ~2s intr-un singur apel -> blocheaza
     bucla de evenimente -> watchdog-ul HMI omoara aplicatia (crash la 2-3s). Aceasta functie face
     aceeasi treaba in PASI de `budgetMs` ms: construieste unitatile, apoi fundalul static, apoi
     primul cadru. Se apeleaza repetat pana returneaza true; intre apeluri bucla respira.
     Dupa ce e gata, renderIncremental merge normal (ieftin). Folosita doar cand st.staticCache. */
  function prepareIncremental(cv, design, sig, st, budgetMs){
    applyWidgets(design, sig&&sig.widget); applyShift(design, sig); applyNotif(design, sig);
    var bg=(design&&design.background)||'#000000';
    if(design._annot!==_bars){ annotate(design); wdef(design,'_annot',_bars); }
    var root=design.root||[];
    var q=st.quant||null; budgetMs=budgetMs||120;
    if(!st._prep || st._prepDesign!==design || st.w!==cv.w || st.h!==cv.h){
      st._prepDesign=design; st.design=design; st.w=cv.w; st.h=cv.h;
      st.units=buildUnits(baseLeaves(root, st));
      var n0=st.units.length;
      st.keys=new Array(n0); st.bbox=new Array(n0); st.dyn=new Array(n0);
      // clasificare statica/dinamica (IEFTIN, FARA decodare) + sursele folosite de straturi DINAMICE
      st._dynSrc=Object.create(null);
      for(var c0=0;c0<n0;c0++) st.dyn[c0]=unitDynamic(st.units[c0]);
      st._below=[];
      for(c0=0;c0<n0;c0++){
        if(st.dyn[c0]){ var dss=unitSrcs(st.units[c0]); for(var dl=0;dl<dss.length;dl++) st._dynSrc[dss[dl]]=1; } }
      if(!st._bgbuf||st._bgbuf.w!==cv.w||st._bgbuf.h!==cv.h) st._bgbuf=new CanvasMod.Canvas(cv.w,cv.h);
      st._bgbuf.unclip(); st._bgbuf.clear(bg);
      st._pi=0; st._phase='build'; st._prep=true; st.ready=false; st.bg=null; st._uready=false; st._by=-1; st._ci=0; st._composeInit=false;
    }
    var t=Date.now(), n=st.units.length, deadline=t+budgetMs;
    if(st._phase==='build'){
      /* O unitate pe pas: (1) decodeaza imaginile ei pe bucati (cooperativ), (2) chei + bbox, (3) daca e STATICA o
         coace in fundal pe BENZI de randuri (doar in bbox) si ii ELIBEREAZA imaginea. Intre bucati se verifica
         termenul -> niciun apel nu blocheaza bucla mai mult decat bugetul (+ o bucata mica). Asa nu tinem toate
         imaginile decodate odata (varful de memorie / OOM) si watchdog-ul nu mai omoara aplicatia. */
      while(st._pi<n){
        var i=st._pi, unit=st.units[i];
        if(!st._uready){
          var srcs=unitSrcs(unit), ok=true;
          if(st.asyncDecode){ var soon=srcs.slice(); for(var pf=i+1;pf<n && pf<i+6;pf++) soon=soon.concat(unitSrcs(st.units[pf])); prefetch(soon); }
          for(var k=0;k<srcs.length;k++){ if(!pngDecodeStep(srcs[k], deadline, st.asyncDecode)){ ok=false; break; } }
          if(!ok) return false;
          st.keys[i]=unitKey(sig,unit,q); st.bbox[i]=unitBBox(cv,sig,unit);
          promoteUnit(cv, design, sig, st, i);
          st._uready=true; st._by=-1;
        }
        if(!st.dyn[i]){
          if(!bandStep(st._bgbuf, sig, unit, st.bbox[i], st, deadline)) return false;
          if(st.onStatic) st.onStatic(unit, sig);   // piesele GPU isi iau mastile cat imaginea e inca decodata
          if(st.freeStatic){ var us=unitSrcs(unit); for(var sl=0;sl<us.length;sl++){
            if(!st._dynSrc[us[sl]] && imgCache[us[sl]]!==undefined) delete imgCache[us[sl]];
          } }
        }
        st._pi++; st._uready=false; st._by=-1;
        if(st._pi<n && Date.now()>=deadline) return false;
      }
      maskRegion(st._bgbuf,design,0,0,cv.w,cv.h,true); st.bg=st._bgbuf; _tmpC=null;
      st._phase='compose'; st._ci=0; st._by=-1; st._composeInit=false;
      if(Date.now()>=deadline) return false;
    }
    if(st._phase==='compose'){  // primul cadru = fundal + ace, strat dinamic cu strat dinamic
      if(!st._composeInit){ cv.unclip(); cv.d.set(st.bg.d); st._composeInit=true; }
      while(st._ci<n){
        var c=st._ci;
        if(st.dyn[c]){
          if(st._by<0){ st.keys[c]=unitKey(sig,st.units[c],q); st.bbox[c]=unitBBox(cv,sig,st.units[c]); }   // coerent cu semnalul folosit la desen
          if(!bandStep(cv, sig, st.units[c], st.bbox[c], st, deadline)) return false;
        }
        st._ci++; st._by=-1;
        if(st._ci<n && Date.now()>=deadline) return false;
      }
      maskRegion(cv,design,0,0,cv.w,cv.h);
      st._phase='done'; st.ready=true; st._prep=false; st._firstPush=true;
      return true;
    }
    return false;
  }
  /* deseneaza o unitate pe benzi de randuri (clip pe banda), doar in cutia ei; se opreste la termen si continua la
     apelul urmator (st._by = urmatorul rand). Intoarce true cand unitatea e gata. */
  var BAND=48;
  function bandStep(buf, sig, unit, bb, st, deadline){
    if(!bb) return true;
    if(st._by<0) st._by=Math.max(0, Math.floor(bb.y0)-1);
    var yEnd=Math.min(buf.h, Math.ceil(bb.y1)+1);
    while(st._by<yEnd){
      var y1=Math.min(yEnd, st._by+BAND);
      buf.clip(0, st._by, buf.w, y1); drawUnit(buf, sig, unit); buf.unclip();
      st._by=y1;
      if(st._by<yEnd && Date.now()>=deadline) return false;
    }
    return true;
  }
  /* imbina dreptunghiurile care se suprapun / sunt aproape (gap), apoi, daca sunt prea multe,
     imbina perechile cu aria combinata minima pana raman maxN. Asa doua zone departate
     (ex. ceasul stang si cel drept) raman SEPARATE -> nu recompunem fundalul dintre ele. */
  function mergeRects(rects, maxN, gap){
    gap=gap||0; var ch=true;
    while(ch){ ch=false;
      for(var i=0;i<rects.length;i++){ for(var j=i+1;j<rects.length;j++){ var a=rects[i], b=rects[j];
        if(a.x0<=b.x1+gap && b.x0<=a.x1+gap && a.y0<=b.y1+gap && b.y0<=a.y1+gap){
          a.x0=Math.min(a.x0,b.x0); a.y0=Math.min(a.y0,b.y0); a.x1=Math.max(a.x1,b.x1); a.y1=Math.max(a.y1,b.y1);
          rects.splice(j,1); ch=true; j--; } } } }
    while(rects.length>maxN){ var bi=0,bj=1,bc=1e18;
      for(var p=0;p<rects.length;p++){ for(var q=p+1;q<rects.length;q++){ var A=rects[p],B=rects[q];
        var ux0=Math.min(A.x0,B.x0),uy0=Math.min(A.y0,B.y0),ux1=Math.max(A.x1,B.x1),uy1=Math.max(A.y1,B.y1);
        var cost=(ux1-ux0)*(uy1-uy0); if(cost<bc){bc=cost;bi=p;bj=q;} } }
      var M=rects[bi],Nn=rects[bj]; M.x0=Math.min(M.x0,Nn.x0);M.y0=Math.min(M.y0,Nn.y0);M.x1=Math.max(M.x1,Nn.x1);M.y1=Math.max(M.y1,Nn.y1);
      rects.splice(bj,1); }
    return rects;
  }
  /* bara M la care s-a miscat DOAR varful -> recompunem numai fasia dintre pozitia veche si cea noua */
  function mbarStrip(sig, unit, oldKey, newKey){
    if(unit.length!==1 || unit[0].type!=='mbar' || unit[0].orient==='h') return null;
    var i=oldKey.lastIndexOf('~T'), j=newKey.lastIndexOf('~T');
    if(i<0 || j<0 || oldKey.slice(0,i)!==newKey.slice(0,j)) return null;
    var t0=+oldKey.slice(i+2), t1=+newKey.slice(j+2);
    var e=effective(sig,unit[0]), g=mbarGeom(e), s=mbarStyle(e), m=s.ts/2+2;
    var pd=mbarPad(s), sw=s.shd?s.shdw:0, y0=Math.min(t0,t1)-m-pd.y-sw, y1=Math.max(t0,t1)+m+s.glow+pd.y+sw, sp=mbarSpan(g,y0,y1);
    return { x0:sp[0]-pd.x-2, y0:y0, x1:sp[1]+pd.x+2, y1:y1 };
  }
  /* DOAR CE S-A SCHIMBAT: o zona mare redesenata (ex. la schimbarea widgetului) e de multe ori neschimbata pe portiuni.
     Compara cu pixelii de dinainte (deci cu ce e deja pe bord) si intoarce dreptunghiurile care chiar difera, cel mult maxN
     (peste 16 adunate in client s-ar trimite TOT cadrul). */
  var TRIM_MIN=40000, TRIM_BAND=16, TRIM_CELL=64;
  function keepRegion(cv, st, x0, y0, x1, y1){
    var w=(x1-x0)*4, need=w*(y1-y0);
    if(!st._old || st._old.length<need) st._old=new Uint8Array(Math.max(need, 1048576));
    for(var y=y0;y<y1;y++){ var p=(y*cv.w+x0)*4; st._old.set(cv.d.subarray(p, p+w), (y-y0)*w); }
    return st._old;
  }
  function changedRects(cv, old, x0, y0, x1, y1, maxN){
    var now=new Uint32Array(cv.d.buffer, cv.d.byteOffset, cv.w*cv.h), was=new Uint32Array(old.buffer, old.byteOffset, (x1-x0)*(y1-y0));
    var rw=x1-x0, found=[], open={};
    for(var by=y0;by<y1;by+=TRIM_BAND){
      var be=Math.min(y1, by+TRIM_BAND), runs=[], run=null;
      for(var cx=x0;cx<x1;cx+=TRIM_CELL){
        var ce=Math.min(x1, cx+TRIM_CELL), ch=false;
        for(var y=by;y<be && !ch;y++){ var a=y*cv.w, b=(y-y0)*rw-x0; for(var x=cx;x<ce;x++){ if(now[a+x]!==was[b+x]){ ch=true; break; } } }
        if(!ch){ run=null; continue; }
        if(run) run.x1=ce; else { run={ x0:cx, y0:by, x1:ce, y1:be }; runs.push(run); }
      }
      var next={};
      for(var i=0;i<runs.length;i++){ var r=runs[i], k=r.x0+':'+r.x1, o=open[k];
        if(o){ o.y1=r.y1; next[k]=o; } else { found.push(r); next[k]=r; } }
      open=next;
    }
    if(found.length>1) joinRects(found, maxN);
    return found;
  }
  /* uneste doar cat trebuie: perechea care adauga cei mai putini pixeli degeaba, pana raman maxN (mergeRects unea tot ce
     se atingea intr-o singura cutie mare -> la schimbarea widgetului se trimiteau pixeli neschimbati) */
  function joinRects(rs, maxN){
    var n=rs.length, ar=function(r){ return (r.x1-r.x0)*(r.y1-r.y0); };
    var cost=function(a,b){ return (a.x1>b.x1?a.x1:b.x1)-(a.x0<b.x0?a.x0:b.x0); };
    var extra=function(a,b){ return cost(a,b)*((a.y1>b.y1?a.y1:b.y1)-(a.y0<b.y0?a.y0:b.y0))-ar(a)-ar(b); };
    /* intai, ieftin: fiecare se lipeste de un vecin de dinainte daca nu adauga aproape nimic */
    var out=[];
    for(var k=0;k<n;k++){ var r=rs[k], hit=false;
      for(var h=out.length-1;h>=0 && h>=out.length-6;h--){ var o=out[h]; if(extra(o,r)<=2048){ o.x0=Math.min(o.x0,r.x0); o.y0=Math.min(o.y0,r.y0); o.x1=Math.max(o.x1,r.x1); o.y1=Math.max(o.y1,r.y1); hit=true; break; } }
      if(!hit) out.push(r); }
    /* apoi perechea cu cei mai putini pixeli adaugati; fiecare tine minte cel mai bun partener (nu reia toate perechile) */
    var best=[], val=[];
    var find=function(a){ var bv=1e18, bj=-1; for(var b=0;b<out.length;b++){ if(b===a) continue; var v=extra(out[a],out[b]); if(v<bv){ bv=v; bj=b; } } best[a]=bj; val[a]=bv; };
    for(var a0=0;a0<out.length;a0++) find(a0);
    while(out.length>1){ var p=0; for(var a=1;a<out.length;a++) if(val[a]<val[p]) p=a;
      if(out.length<=maxN && val[p]>4096) break;
      var q=best[p], A=out[p], B=out[q], last=out.length-1;
      A.x0=Math.min(A.x0,B.x0); A.y0=Math.min(A.y0,B.y0); A.x1=Math.max(A.x1,B.x1); A.y1=Math.max(A.y1,B.y1);
      var stale=[]; for(var c=0;c<out.length;c++) if(c!==q && (c===p || best[c]===p || best[c]===q)) stale.push(c===last?q:c);
      if(q!==last){ out[q]=out[last]; best[q]=best[last]; val[q]=val[last]; for(var d=0;d<last;d++) if(best[d]===last) best[d]=q; }
      out.pop(); best.pop(); val.pop();
      var P=p===last?q:p;
      for(var t=0;t<stale.length;t++) if(stale[t]<out.length) find(stale[t]);
      for(var e=0;e<out.length;e++){ if(e===P) continue; var ve=extra(out[e],out[P]); if(ve<val[e]){ val[e]=ve; best[e]=P; } }
    }
    rs.length=0; for(var z=0;z<out.length;z++) rs.push(out[z]); return rs;
  }
  function renderIncremental(cv, design, sig, st){
    applyWidgets(design, sig&&sig.widget); applyShift(design, sig); applyNotif(design, sig);
    var bg=(design&&design.background)||'#000000';
    if(design._annot!==_bars){ annotate(design); wdef(design,'_annot',_bars); }
    var root=design.root||[];
    var q=st.quant||null;
    // pregatit pe bucati de prepareIncremental -> cadrul initial e deja compus in cv, trimite-l intreg
    if(st._firstPush){ st._firstPush=false; return { full:true, rects:null }; }
    if(!st.ready || st.design!==design || st.w!==cv.w || st.h!==cv.h){
      st.design=design; st.w=cv.w; st.h=cv.h;
      st.units=buildUnits(baseLeaves(root, st));   // grupeaza clip-urile cu baza lor
      st.keys=new Array(st.units.length); st.bbox=new Array(st.units.length); st.dyn=new Array(st.units.length);
      cv.unclip(); cv.clear(bg);
      for(var i=0;i<st.units.length;i++){
        st.keys[i]=unitKey(sig, st.units[i], q); st.bbox[i]=unitBBox(cv, sig, st.units[i]);
        st.dyn[i]=unitDynamic(st.units[i]);
        drawUnit(cv, sig, st.units[i]);
      }
      if(st.staticCache){ st._dynSrc=null; st._below=[]; for(var pr=0;pr<st.units.length;pr++) promoteUnit(cv, design, sig, st, pr); }
      maskRegion(cv, design, 0, 0, cv.w, cv.h);
      st.bg=null;   // fundalul static se compune LENES (la primul cadru partial), ca sa nu ingreunam incarcarea bordului
      st.ready=true;
      return { full:true, rects:null };
    }
    var units=st.units, n=units.length, dirties=[];
    for(var j=0;j<n;j++){
      var tag=unitTag(units[j]);
      if(tag!==null){ if(units[j]._tag===tag) continue; units[j]._tag=tag; }   // strat fix, cu aceleasi steaguri: cheia e aceeasi
      var k=unitKey(sig, units[j], q);
      if(k!==st.keys[j]){
        var ob=st.bbox[j], nb=unitBBox(cv, sig, units[j]);
        var dx0=1e9,dy0=1e9,dx1=-1e9,dy1=-1e9;
        if(ob){ dx0=Math.min(dx0,ob.x0); dy0=Math.min(dy0,ob.y0); dx1=Math.max(dx1,ob.x1); dy1=Math.max(dy1,ob.y1); }
        if(nb){ dx0=Math.min(dx0,nb.x0); dy0=Math.min(dy0,nb.y0); dx1=Math.max(dx1,nb.x1); dy1=Math.max(dy1,nb.y1); }
        var strip=mbarStrip(sig, units[j], st.keys[j], k);
        if(strip) dirties.push(strip);
        else if(dx1>dx0 && dy1>dy0) dirties.push({ x0:dx0, y0:dy0, x1:dx1, y1:dy1 });
        st.keys[j]=k; st.bbox[j]=nb;
        var hn=String(units[j][0].name||units[j][0].type).slice(0,22); st.hot=st.hot||{}; st.hot[hn]=(st.hot[hn]||0)+1;   // pentru loguri
      }
    }
    if(st.extra){ dirties.push.apply(dirties, st.extra); st.extra=null; }   // zone de recompus cerute din afara (decupajul de notificare)
    if(!dirties.length) return { full:false, rects:[] };
    mergeRects(dirties, 8, 24);
    // normalizeaza + arie totala
    var out=[], area=0;
    for(var r=0;r<dirties.length;r++){
      var D=dirties[r];
      D.x0=Math.max(0,Math.floor(D.x0)); D.y0=Math.max(0,Math.floor(D.y0));
      D.x1=Math.min(cv.w,Math.ceil(D.x1)); D.y1=Math.min(cv.h,Math.ceil(D.y1));
      if(D.x1>D.x0 && D.y1>D.y0){ out.push(D); area+=(D.x1-D.x0)*(D.y1-D.y0); }
    }
    if(!out.length) return { full:false, rects:[] };
    // daca schimbarea acopera aproape tot panoul, randarea pe regiuni nu ajuta (si ar adauga overhead):
    // fa un cadru complet curat (identic la pixel) si trimite-l intreg.
    if(area >= 0.90*cv.w*cv.h){
      cv.unclip();
      if(st.staticCache && st.bg){ cv.d.set(st.bg.d); for(var fd=0;fd<n;fd++){ if(st.dyn[fd]) drawUnit(cv, sig, units[fd]); } }  // ieftin: fundal + ace (nu reface imaginile statice eliberate)
      else { cv.clear(bg); for(var f=0;f<n;f++) drawUnit(cv, sig, units[f]); }
      maskRegion(cv, design, 0, 0, cv.w, cv.h);
      return { full:true, rects:null };
    }
    // compune fundalul static LENES, o singura data (straturile statice nu depind de semnal)
    if(st.staticCache && !st.bg){
      if(!st._bgbuf || st._bgbuf.w!==cv.w || st._bgbuf.h!==cv.h) st._bgbuf=new CanvasMod.Canvas(cv.w, cv.h);
      st._bgbuf.unclip(); st._bgbuf.clear(bg);
      for(var sb=0;sb<n;sb++){ if(!st.dyn[sb]) drawUnit(st._bgbuf, sig, units[sb]); }
      maskRegion(st._bgbuf, design, 0, 0, cv.w, cv.h, true);
      st.bg=st._bgbuf;
      /* MEMORIE (MGU slab, OOM): imaginile folosite DOAR de straturi STATICE sunt deja "coapte" in
         st.bg -> nu le mai desenam niciodata separat (regiunile se refac din st.bg). Le scoatem din
         cache -> eliberam fundalurile mari 1920x720 (zeci de MB). Daca vreun cadru 90% cere re-desen
         complet, decodePNG le reincarca singur din design (rar). */
      if(st.freeStatic) freeStaticImages(units, st.dyn, n);
    }
    var useBg = st.staticCache && st.bg;
    var rects=[];
    for(var i2=0;i2<out.length;i2++){ var D2=out[i2];
      var old=(D2.x1-D2.x0)*(D2.y1-D2.y0)>=TRIM_MIN ? keepRegion(cv, st, D2.x0, D2.y0, D2.x1, D2.y1) : null;
      cv.clip(D2.x0, D2.y0, D2.x1, D2.y1);
      if(useBg){
        // fundalul static e gata compus -> doar il copiem, apoi desenam DOAR unitatile dinamice
        copyRegion(cv, st.bg, D2.x0, D2.y0, D2.x1, D2.y1);
        for(var m=0;m<n;m++){ if(!st.dyn[m]) continue; var bb=st.bbox[m];
          if(bb && bb.x1>D2.x0 && bb.x0<D2.x1 && bb.y1>D2.y0 && bb.y0<D2.y1) drawUnit(cv, sig, units[m]); }
      } else {
        clearRegion(cv, D2.x0, D2.y0, D2.x1, D2.y1, bg);
        for(var m2=0;m2<n;m2++){ var bb2=st.bbox[m2];
          if(bb2 && bb2.x1>D2.x0 && bb2.x0<D2.x1 && bb2.y1>D2.y0 && bb2.y0<D2.y1) drawUnit(cv, sig, units[m2]); }
      }
      maskRegion(cv, design, D2.x0, D2.y0, D2.x1, D2.y1);   // mastile raman transparente si dupa recompunere
      var parts=old ? changedRects(cv, old, D2.x0, D2.y0, D2.x1, D2.y1, Math.max(1, Math.floor(12/out.length))) : [D2];
      for(var pi=0;pi<parts.length;pi++){ var P=parts[pi]; rects.push({ x:P.x0, y:P.y0, w:P.x1-P.x0, h:P.y1-P.y0 }); }
    }
    cv.unclip();
    return { full:false, rects:rects };
  }

  function render(cv, design, sig, opts){
    applyWidgets(design, sig&&sig.widget); applyShift(design, sig); applyNotif(design, sig);
    var bg=(design&&design.background)||'#000000';
    // adnoteaza o data pe design (idempotent)
    if(design._annot!==_bars){ annotate(design); wdef(design,'_annot',_bars); }
    var root=design.root||[];

    /* ANTI-LAG RANDARE: pe masina (opts.staticCache) nu redesenam straturile statice in
       fiecare cadru. Compunem o DATA "fundalul static" (toate straturile de la inceput pana
       la primul strat dinamic) intr-un buffer cache, apoi in fiecare cadru doar il copiem si
       desenam peste el straturile dinamice. Identic la pixel cu randarea completa, dar mult
       mai ieftin (fundalul + imaginea mare nu se mai reproceseaza la fiecare cadru). */
    if(opts && opts.staticCache && !hasClip(root)){   // clipping mask: nu merge cu split-ul static/dinamic
      var c=design._baseCache;
      if(!c || c.w!==cv.w || c.h!==cv.h){
        var leaves=flattenLeaves(root, []);
        var D=0; while(D<leaves.length && !nodeDynamic(leaves[D])) D++;
        if(!_scratch || _scratch.w!==cv.w || _scratch.h!==cv.h) _scratch=new CanvasMod.Canvas(cv.w,cv.h);
        _scratch.clear(bg);
        for(var i=0;i<D;i++) drawLayer(_scratch, sig, leaves[i]);   // fundalul static -> cache
        var base=new Uint8Array(_scratch.d.length); base.set(_scratch.d);
        c=design._baseCache={ base:base, leaves:leaves, D:D, w:cv.w, h:cv.h };
      }
      cv.d.set(c.base);                                   // fundalul static (copie rapida)
      for(var j=c.D;j<c.leaves.length;j++) drawLayer(cv, sig, c.leaves[j]);  // doar straturile dinamice
      maskRegion(cv, design, 0, 0, cv.w, cv.h);
      return cv;
    }

    cv.clear(bg);
    var units=buildUnits(flattenLeaves(root, []));
    for(var u=0;u<units.length;u++) drawUnit(cv, sig, units[u]);
    maskRegion(cv, design, 0, 0, cv.w, cv.h);
    return cv;
  }

  /* zeroeste (transparent) intersectia dreptunghiului [x0,y0,x1,y1] cu regiunea de clip [cx..] */
  function zeroRect(buf, W, H, x0, y0, x1, y1, cx0, cy0, cx1, cy1){
    x0=Math.max(x0,cx0,0); y0=Math.max(y0,cy0,0); x1=Math.min(x1,cx1,W); y1=Math.min(y1,cy1,H);
    for(var y=y0;y<y1;y++){ var bi=(y*W+x0)*4; for(var x=x0;x<x1;x++){ buf[bi]=0;buf[bi+1]=0;buf[bi+2]=0;buf[bi+3]=0; bi+=4; } }
  }
  /* MASTI (transparent -> clusterul STOCK de pe fundal ramane vizibil acolo), aplicate pe o regiune:
     1) DECUPAJELE marcate de user in configurator (design.cutouts).
     2) BANDA DE JOS a BMW (design._stripTop): pe masini M / G22 BMW deseneaza o "cutie neagra"
        cat timp overlay-ul nostru ii acopera litera de treapta din banda de jos; daca lasam banda
        libera (y>=_stripTop), BMW isi arata singur ceasul/treapta/range acolo si cutia nu mai apare
        (solutia testata pe masina din bimmer-lab: "Leave BMW's bottom strip clear" / keepStrip,
        vezi shared/visible.js + hud.js). Coordonate in pixeli de panou. */
  /* DECUPAJ in forma: r.shape = 'ellipse' | 'round' (colturi rotunjite, r.r) | 'poly' (r.pts = [[x,y],...]); fara shape = dreptunghi.
     Marginile sunt netezite (acoperire pe 4 sub-randuri), deci nu apar zimti. cutCoverRow umple out[] (acoperire 0..1) pentru x0..x1-1 pe randul y. */
  var CUT_SUB=4;
  function cutBounds(r){
    if(r.shape==='poly' && r.pts && r.pts.length>=3){ var x0=1e9,y0=1e9,x1=-1e9,y1=-1e9; r.pts.forEach(function(p){ if(p[0]<x0)x0=p[0]; if(p[0]>x1)x1=p[0]; if(p[1]<y0)y0=p[1]; if(p[1]>y1)y1=p[1]; }); return { x:x0, y:y0, w:x1-x0, h:y1-y0 }; }
    return { x:r.x, y:r.y, w:r.w, h:r.h };
  }
  function cutSpans(r, ys){   // intervalele [a,b] acoperite de forma la inaltimea ys
    var o=[];
    if(r.shape==='ellipse'){ var ex=r.x+r.w/2, ey=r.y+r.h/2, rx=r.w/2, ry=r.h/2; if(rx<=0||ry<=0) return o; var dy=(ys-ey)/ry; if(dy>-1&&dy<1){ var hw=rx*Math.sqrt(1-dy*dy); o.push([ex-hw,ex+hw]); } return o; }
    if(r.shape==='round'){ if(ys<r.y||ys>=r.y+r.h) return o; var rr=Math.max(0,Math.min(r.r==null?12:r.r, r.w/2, r.h/2)), ins=0;
      if(ys<r.y+rr){ var d1=r.y+rr-ys; ins=rr-Math.sqrt(Math.max(0,rr*rr-d1*d1)); } else if(ys>r.y+r.h-rr){ var d2=ys-(r.y+r.h-rr); ins=rr-Math.sqrt(Math.max(0,rr*rr-d2*d2)); }
      o.push([r.x+ins, r.x+r.w-ins]); return o; }
    if(r.shape==='poly' && r.pts && r.pts.length>=3){ var xs=[], P=r.pts, n=P.length;
      for(var i=0;i<n;i++){ var p=P[i], q=P[(i+1)%n]; if((p[1]<=ys && q[1]>ys) || (q[1]<=ys && p[1]>ys)) xs.push(p[0]+(ys-p[1])*(q[0]-p[0])/(q[1]-p[1])); }
      xs.sort(function(a,b){ return a-b; }); for(var k=0;k+1<xs.length;k+=2) o.push([xs[k],xs[k+1]]); return o; }
    return [[r.x, r.x+r.w]];
  }
  function cutCoverRow(r, y, x0, x1, out){
    var n=x1-x0, i; for(i=0;i<n;i++) out[i]=0;
    for(var sub=0;sub<CUT_SUB;sub++){
      var sp=cutSpans(r, y+(sub+0.5)/CUT_SUB);
      for(var t=0;t<sp.length;t++){ var a=sp[t][0], b=sp[t][1]; if(b<=x0||a>=x1) continue;
        var pa=Math.max(x0,Math.floor(a)), pb=Math.min(x1-1,Math.floor(b));
        for(var px=pa;px<=pb;px++){ var ov=Math.min(px+1,b)-Math.max(px,a); if(ov>0) out[px-x0]+=ov/CUT_SUB; } }
    }
    for(i=0;i<n;i++) if(out[i]>1) out[i]=1;
  }
  var _cutRow=null;
  function applyCut(buf, W, H, r, cx0, cy0, cx1, cy1){
    var bd=cutBounds(r), x0=Math.max(Math.floor(bd.x),cx0,0), x1=Math.min(Math.ceil(bd.x+bd.w),cx1,W), y0=Math.max(Math.floor(bd.y),cy0,0), y1=Math.min(Math.ceil(bd.y+bd.h),cy1,H);
    if(x1<=x0||y1<=y0) return;
    if(!_cutRow||_cutRow.length<W) _cutRow=new Float32Array(W);
    for(var y=y0;y<y1;y++){ cutCoverRow(r, y, x0, x1, _cutRow); var bi=(y*W+x0)*4;
      for(var x=x0;x<x1;x++,bi+=4){ var c=_cutRow[x-x0]; if(c<=0) continue;
        if(c>=0.999){ buf[bi]=0;buf[bi+1]=0;buf[bi+2]=0;buf[bi+3]=0; } else buf[bi+3]=Math.round(buf[bi+3]*(1-c)); } }
  }
  function maskRegion(cv, design, cx0, cy0, cx1, cy1, noCc){
    var W=cv.w, H=cv.h, buf=cv.d;
    if(cx0==null){ cx0=0; cy0=0; cx1=W; cy1=H; }
    var cs=design&&design.cutouts;
    if(cs) for(var k=0;k<cs.length;k++){ var r=cs[k]; if(!r||(r.ccOnly&&(noCc||!design._cc))) continue;   // ccOnly: decupat doar cat e o notificare (design._cc), niciodata in fundalul cache
      if(r.shape && r.shape!=='rect'){ applyCut(buf, W, H, r, cx0, cy0, cx1, cy1); continue; }
      var x0=Math.round(r.x), y0=Math.round(r.y);
      zeroRect(buf, W, H, x0, y0, x0+Math.round(r.w), y0+Math.round(r.h), cx0, cy0, cx1, cy1);
    }
    var st=design&&design._stripTop;
    if(st!=null && st<H) zeroRect(buf, W, H, 0, st, W, H, cx0, cy0, cx1, cy1);
  }

  /* dreptunghiul primului layer "map" vizibil (coord. panou) pt. gazduirea hartii */
  function mapRect(design, sig){
    applyWidgets(design, sig&&sig.widget); applyShift(design, sig); applyNotif(design, sig);      // harta dintr-un widget ascuns nu se gazduieste
    var found=null;
    (design.designs||[design]).forEach(function(d){ walk(d.root||[], function(n){
      if(found||n.type!=='map'||n.visible===false) return;
      var e=effective(sig||{}, n); if(e.visible===false||e._op<=0) return;
      var w=(e.width||100)*e._scale, h=(e.height||100)*e._scale;
      found={ x:Math.round(e._cx-w/2), y:Math.round(e._cy-h/2), w:Math.round(w), h:Math.round(h) };
    }); });
    return found;
  }

  function clearImageCache(){ // la schimbarea bordului: elibereaza imaginile bordului vechi (memoria nu creste la nesfarsit)
    for(var k in imgCache) delete imgCache[k];
    for(var k2 in decJobs) delete decJobs[k2];   // si decodarile incepute pentru bordul vechi
    _tmpA=null; _tmpB=null; _tmpC=null;
  }
  // diagnostic memorie: cate imagini sunt decodate acum si cati MB ocupa pixelii lor (4 octeti/pixel)
  function imageMem(){ var n=0, px=0; for(var k in imgCache){ var im=imgCache[k]; if(im&&im.w&&im.data){ n++; px+=im.data.length/4; } } return { n:n, mb:Math.round(px*4/1048576) }; }
  /* MOTORIZARE (variants): un strat sau grup poate fi legat de motorizari ('diesel','petrol','hybrid'). Lista goala/lipsa = apare la toate.
     Filtrul e PRIMUL: ce nu apartine motorizarii alese se scoate din arbore inainte de orice (conditii, incarcare imagini, GPU),
     deci nu mai apare indiferent de conditii si nici nu ocupa memorie. Intoarce aceeasi design daca nu e nimic de scos. */
  var VARIANTS = ['diesel','petrol','hybrid'];
  function inVariant(n, v){ var a=n&&n.variants; return !(a && a.length && a.indexOf(v)<0); }
  function hasVariants(list){ for(var i=0;i<(list||[]).length;i++){ var n=list[i]; if(n.variants&&n.variants.length) return true; if(n.children&&hasVariants(n.children)) return true; } return false; }
  function filterList(list, v){ var out=[]; for(var i=0;i<list.length;i++){ var n=list[i]; if(!inVariant(n,v)) continue;
      if(n.children){ var c=filterList(n.children, v), g={}; for(var k in n) g[k]=n[k]; g.children=c; out.push(g); } else out.push(n); } return out; }
  function filterVariant(design, v){
    if(!design || !v || (!hasVariants(design.root) && !(design.variants && design.variants.length))) return design;
    var d={}; for(var k in design) d[k]=design[k];
    d.root=filterList(design.root, v); d.engine=v; d._variant=v; return d;
  }
  return { filterVariant: filterVariant, inVariant: inVariant, VARIANTS: VARIANTS, steadyLeaf: steadyLeaf, flagTag: flagTag, prefetchImages: prefetch, txtStyle: txtStyle, txtExt: txtExt, styledGlyph: styledGlyph, richMark: richMark, normFam: normFam, putImage: putImage, hasImage: hasImage, peekImage: peekImage, render: render, cutBounds: cutBounds, renderIncremental: renderIncremental, prepareIncremental: prepareIncremental, mapRect: mapRect, applyTokens: applyTokens, famOf: famOf, colAlpha: colAlpha, notifLeaves: notifLeaves, applyNotif: applyNotif, widgetMuted: widgetMuted, drawUnit: drawUnit, applyWidgets: applyWidgets, shiftGroups: shiftGroups, shiftUnits: shiftUnits, shiftKey: shiftKey, shiftThreshold: shiftThreshold, widgetDefaultIndex: widgetDefaultIndex, widgetNextIdx: widgetNextIdx, ptsMap: ptsMap, bval: bval, widgetInfo: widgetInfo, effective: effective, decodePNG: decodePNG, pngDecodeStep: pngDecodeStep, cutCoverRow: cutCoverRow, cutBounds: cutBounds, DRIVE_MODES: DRIVE_MODES, clearImageCache: clearImageCache, imageMem: imageMem,
    drawLeaf: drawLayer, attachPath: attachPath, fullImage: fullImage, mbar: { edgeX: edgeX, geom: mbarGeom, tip: mbarTip, style: mbarStyle, pad: mbarPad, vert: mbarVert }, unitDynamic: unitDynamic, units: function(design){ if(design._annot!==_bars){ annotate(design); wdef(design,'_annot',_bars); } return buildUnits(flattenLeaves(design.root||[], [])); }, dropImage: function(src){ delete imgCache[src]; },
    loadCarPhoto: loadCarPhoto, loadCarPhotoAs: loadCarPhotoAs, drawCarPhoto: drawCarPhoto,
    setCarPhoto: function(dataUrl){ _carPhotos['@car']=dataUrl||null; _carStamps['@car']=null; },
    setCarPhotoAs: function(key, dataUrl){ _carPhotos[key]=dataUrl||null; _carStamps[key]=null; } };
};
