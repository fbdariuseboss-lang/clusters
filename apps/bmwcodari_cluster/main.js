'use strict';
/* ============================================================================
   bmwcodari.ro Clusters - main.js  (MGU ID7/ID8)

   STRUCTURA ca la bimmer-lab/apps/cluster_themes (referinta care merge):
   - MOTORUL (randare pe cluster) e pornit de background() la autostart si
     RETURNAT -> procesul ramane viu si deseneaza bordul chiar cu ecranul inchis
     (asa cum stau aplicatiile OAP in fundal). start() refoloseste acelasi motor.
   - Ecranul central = LAUNCHER de borduri (lista; apesi -> se pune pe ceasuri),
     tema bmwcodari.ro.

   Bordul: 1) VIN, 2) selectia de pe masina (dataDir/selected.json),
   3) "active" din designs.json, 4) OFF (fabrica).
   ============================================================================ */

var fs = require('fs');
/* memoria e impartita intre toate aplicatiile (limita ~1000MB): motorul JavaScript tine heap-ul strans si il da inapoi (simulator: cu 20-40MB mai putin, fara incetinire) */
try { require('v8').setFlagsFromString('--optimize_for_size'); } catch(e){}
/* buffer circular de diagnostic: tine ultimele linii (DBG + evenimente) ca sa le pot
   trimite prin butonul "Trimite loguri" (ntfy). */
/* ---- SCAN HEADUNIT (doar citire): cauta resursele de desen ale masinii (scene .ramses/.ramres, imagini, scripturi) ca sa stim de unde
   le putem lua. Porneste o singura data, doar cand setarea "scan_hu" = pornit; ruleaza pe bucati de ~12 ms ca sa nu blocheze bordul. ---- */
var SCAN = { state:'oprit', roots:[], dirs:0, files:0, ext:{}, hits:[], t0:0, ms:0, err:'', big:[], tops:[], apps:[], par:[], catN:0 };
function scanHeadunit(done){
  var ROOTS=['/var/opt/public','/usr/lib/oap-mainapp','/usr/share','/opt','/etc','/var/opt','/usr/lib','/usr/bin','/home','/data','/srv','/mnt','/media'], SKIP=/^\/(proc|sys|dev|run|tmp)(\/|$)/;
  var MAXF=200000, MAXD=10, MAXMS=240000, NAME=/car|vehicle|fahrzeug|exterior|body|top.?view|silhouet|bmw|x4|g02|model|ramses|scene|skin|theme|consum|verbrauch|fuel|energy|range|reichweite|trip|odometer|signal|param|config|someip|diag|did|ecu|coding|rhmi|hmi/i;
  var EXT_OF=/\.([a-z0-9]{1,8})$/i, KEEP={ramses:1,ramres:1,png:1,svg:1,jpg:1,jpeg:1,webp:1,qml:1,tgz:1,pack:1,json:1,xml:1,js:1,conf:1,cfg:1,ini:1,yaml:1,yml:1,lua:1,sh:1,rhmi:1,bin:1,zip:1,so:0};
  var queue=[], q0=0, cur=null, entries=null, ei=0;
  SCAN.state='ruleaza'; SCAN.t0=Date.now(); SCAN.roots=[]; SCAN.dirs=0; SCAN.files=0; SCAN.ext={}; SCAN.hits=[]; SCAN.big=[]; SCAN.tops=[]; SCAN.apps=[];
  ROOTS.forEach(function(r){ try { if(fs.existsSync(r)){ queue.push([r,0]); SCAN.roots.push(r); try { var lt=fs.readdirSync(r).slice(0,40); SCAN.tops.push(r+': '+lt.join(' ')); } catch(e){} } } catch(e){} });
  ['/var/opt/public/oap','/usr/lib/oap-mainapp/preinstalled_apps','/var/opt/oap','/opt/oap'].forEach(function(r){ try { if(fs.existsSync(r)) SCAN.apps.push(r+': '+fs.readdirSync(r).slice(0,80).join(' ')); } catch(e){} });
  function finish(why){ SCAN.state='gata ('+why+')'; SCAN.ms=Date.now()-SCAN.t0;
    try { var out=['# scan headunit '+new Date().toISOString(), '# radacini: '+SCAN.roots.join(' '), '# dir='+SCAN.dirs+' fisiere='+SCAN.files, '# extensii: '+JSON.stringify(SCAN.ext)].concat(SCAN.tops.map(function(t){ return '# TOP '+t; }), SCAN.apps.map(function(t){ return '# APPS '+t; }), ['# --- potriviri ---']);
      SCAN.hits.forEach(function(h){ out.push(h.size+'\t'+h.p); }); out.push('# --- cele mai mari fisiere de tip resursa ---'); SCAN.big.forEach(function(h){ out.push(h.size+'\t'+h.p); });
      fs.writeFileSync('/tmp/bmwcodari_scan.txt', out.join('\n')+'\n'); } catch(e){ SCAN.err='scriere: '+(e&&e.message||e); }
    try { diagAdd('SCAN gata: '+SCAN.dirs+' dir, '+SCAN.files+' fisiere, '+SCAN.hits.length+' potriviri, '+SCAN.ms+'ms'); } catch(e){}
    if(done) done(); }
  function tick(){
    var end=Date.now()+12;
    try {
      while(Date.now()<end){
        if(SCAN.files>=MAXF) return finish('limita fisiere');
        if(Date.now()-SCAN.t0>MAXMS) return finish('limita timp');
        if(!cur){ if(q0>=queue.length) return finish('complet'); cur=queue[q0++]; entries=null; ei=0;
          try { entries=fs.readdirSync(cur[0]); SCAN.dirs++; } catch(e){ entries=[]; } }
        if(ei>=entries.length){ cur=null; continue; }
        var name=entries[ei++], p=cur[0]+(cur[0]==='/'?'':'/')+name, st=null;
        try { st=fs.lstatSync(p); } catch(e){ continue; }
        if(st.isSymbolicLink()) continue;
        if(st.isDirectory()){ if(cur[1]<MAXD && !SKIP.test(p)) queue.push([p,cur[1]+1]); continue; }
        if(!st.isFile()) continue;
        SCAN.files++;
        var m=EXT_OF.exec(name), x=m?m[1].toLowerCase():'(fara)';
        SCAN.ext[x]=(SCAN.ext[x]||0)+1;
        if(KEEP[x]){
          if(NAME.test(p) && SCAN.hits.length<900) SCAN.hits.push({p:p,size:st.size});
          if(SCAN.big.length<60 || st.size>SCAN.big[SCAN.big.length-1].size){ SCAN.big.push({p:p,size:st.size}); SCAN.big.sort(function(a,b){ return b.size-a.size; }); if(SCAN.big.length>60) SCAN.big.length=60; }
        }
      }
    } catch(e){ SCAN.err='scan: '+(e&&e.message||e); return finish('eroare'); }
    setTimeout(tick, 15);
  }
  setTimeout(tick, 0);
}

var DIAG_LINES = [];
/* ultimele evenimente scrise pe disc: platforma omoara aplicatia fara avertisment, iar DIAG_LINES (in memorie) se pierde */
var EVF='/tmp/bmwcodari_ev.txt', EV=[], PREVEV=[], evSec=0, evN=0;
try { PREVEV=String(require('fs').readFileSync(EVF,'utf8')).split('\n').filter(function(x){ return x; }).slice(-8); } catch(e){}
function evAdd(m){ try { var sec=(Date.now()/1000)|0; if(sec!==evSec){ evSec=sec; evN=0; } if(++evN>10) return;
  EV.push(new Date().toISOString().slice(11,23)+' '+String(m).slice(0,110)); if(EV.length>8) EV.shift(); require('fs').writeFileSync(EVF, EV.join('\n')); } catch(e){} }
/* Node 8 elibereaza tarziu buffer-ele de pixeli: memoria urca pana la limita platformei. Cerem gc explicit (si kit-ul o face). */
var GC=null; try { if(typeof global.gc==='function') GC=global.gc; else { require('v8').setFlagsFromString('--expose-gc'); GC=require('vm').runInNewContext('gc'); } } catch(e){}
function diagAdd(m){ evAdd(m); try { DIAG_LINES.push(new Date().toISOString().slice(11,19) + ' ' + m); if(DIAG_LINES.length>220) DIAG_LINES.splice(0, DIAG_LINES.length-220); } catch(e){} }
/* urme de pornire. logger -> ajunge in jurnalul tau (journalctl, descarcarea ta);
   plus /tmp si console. De scos dupa ce prinde cauza. */
var dbgSec=0, dbgN=0, dbgQ=[], dbgT=null;
/* un singur `logger` pentru mai multe mesaje: un proces pornit la fiecare mesaj insemna 5-6 procese chiar in timpul schimbarii de widget */
function dbgFlush(){ dbgT=null; if(!dbgQ.length) return; var t=dbgQ.join(' | '); dbgQ=[];
  try { var cp = require('child_process').execFile('logger', ['-t', 'BWCDBG', t], function(){}); if(cp && cp.on) cp.on('error', function(){}); } catch(e){} }
function DBG(m){
  diagAdd(m);
  var sec=(Date.now()/1000)|0; if(sec!==dbgSec){ dbgSec=sec; dbgN=0; } if(++dbgN>5) return;   // `logger` porneste un proces per mesaj
  try { fs.appendFileSync('/tmp/bmwcodari_boot.log', new Date().toISOString() + ' ' + m + '\n'); } catch(e){}
  dbgQ.push(String(m).slice(0,300)); if(!dbgT){ dbgT=setTimeout(dbgFlush, 2000); if(dbgT.unref) dbgT.unref(); }
  try { console.error('BWCDBG ' + m); } catch(e){}
}
/* SINCRON (blocheaza pana scrie) - pentru handlerele de crash, ca stiva sa
   ajunga in jurnal INAINTE ca procesul sa moara. */
function DBGSYNC(m){
  dbgFlush();
  try { fs.appendFileSync('/tmp/bmwcodari_boot.log', new Date().toISOString() + ' ' + m + '\n'); } catch(e){}
  try { require('child_process').execFileSync('logger', ['-t', 'BWCDBG', String(m)]); } catch(e){}
}
DBG('main.js incarcat');
/* PRINDE cauza crash-ului (kit-ul crapa in app.start() inainte sa ajunga la noi) */
process.on('unhandledRejection', function(e){ DBGSYNC('REJECT ' + (e && (e.stack || e.message) || e)); });
process.on('uncaughtException', function(e){ DBGSYNC('UNCAUGHT ' + (e && (e.stack || e.message) || e)); });

var mgu = require('./kit/mgu');
var Car = require('./kit/car');
var CanvasMod = require('./kit/canvas');
var ClusterRenderMod = require('./cluster_render_client.js');
var ClusterRender = ClusterRenderMod.ClusterRender;
var DEFAULT_PATH = ClusterRenderMod.DEFAULT_PATH || '/dev/shm/cluster-render/render.sock';
var makeRenderer = require('./render_design.js');
var FadeMod = require('./fade.js');
/* plasa: daca build-ul nu a inclus designs.json, deschidem GOL (nu crapam) */
var data; try { data = require('./designs.json'); } catch(e){ data = { designs:[], vehicles:[], active:null }; DBG('designs.json LIPSESTE din pachet: ' + (e&&e.message||e)); }
/* MEMORIE: require() tine obiectul in cache pe viata procesului; cand bordurile se inlocuiesc (GitHub/cache), copia veche (~8MB heap) ramanea degeaba */
try { delete require.cache[require.resolve('./designs.json')]; } catch(e){}
var FontsMod = null; try { FontsMod = require('./kit/fonts'); } catch(e){ DBG('kit/fonts: '+(e&&e.message||e)); }
var GpuLayers = null; try { GpuLayers = require('./gpu_layers.js'); } catch(e){ DBG('gpu_layers lipseste: '+(e&&e.message||e)); }
var Flight = null; try { Flight = require('./flight.js'); Flight.hook(); } catch(e){ DBG('flight: '+(e&&e.message||e)); }
var Trip = null; try { Trip = require('./trip.js'); } catch(e){ DBG('trip: '+(e&&e.message||e)); }
var LagProbe = null; try { LagProbe = require('./lag_probe.js'); } catch(e){ DBG('lag_probe: '+(e&&e.message||e)); }
/* instantele cu care a fost construita aplicatia pe masina (scrise de kit/tools/build.py) si ce a scos instalatorul */
function kitJson(n){ try { return JSON.parse(require('fs').readFileSync(require('path').join(__dirname,'kit',n),'utf8'))||{}; } catch(e){ return {}; } }
var INST=kitJson('instances.json'), MISSING=kitJson('missing-interfaces.json');
function instFor(iface){ var x=INST[iface]; if(Array.isArray(x)) x=x[0]; return x && x!=='*' ? String(x) : (/HmiMediaState$/.test(iface) ? 'HMI_CID' : '1'); }
var CarProbe = null; try { CarProbe = require('./car_probe.js'); } catch(e){ DBG('car_probe: '+(e&&e.message||e)); }
var VER = (kitJson('app-spec.json')||{}).version || '?';
function installLine(){ var k=Object.keys(MISSING); return 'NOU INSTALARE: ' + (k.length ? 'scoase de masina: '+k.map(function(s){ return s.replace(/de\.bmw\.[a-z.]*\./g,''); }).join(' | ') : 'nimic scos') + ' | media pe instanta ' + instFor('de.bmw.infotainment.hmi.hmimediastate.HmiMediaState'); }
var Waze = null; try { Waze = require('./waze.js'); } catch(e){ /* waze optional */ }
DBG('module-uri cerute OK (borduri: ' + ((data.designs||[]).length) + ')');

var W = 1920, H = 720;

/* ---- tema bmwcodari.ro ---- */
var BG='#141414', PANEL=[30,30,30,255], PANEL_ACT=[38,22,20,255],
    LINE=[60,60,64,255], INK=[244,246,247,255], MUT=[150,155,160,255],
    RED=[214,45,20,255], BLUE=[120,140,170,255];

function byId(id){ var a=data.designs||[]; for(var i=0;i<a.length;i++) if(a[i].id===id) return a[i]; return null; }
/* ---- MOD DE CONDUS ----
   Vechiul DM={1:5,4:0,7:2} prindea doar 3 valori -> orice alt mod cadea pe Comfort.
   Acum: catalogul FES complet (nume SAU numar), plus M Drive pentru masini M (pe M, FES
   ramane blocat pe Comfort - issue #8 bimmer-lab - si modul real vine din M Setup).
   DRIVE_MODES (configurator): 0 COMFORT,1 COMFORT+,2 ECO PRO,3 ECO PRO INDIVIDUAL,
   4 ECO PRO PLUS,5 SPORT,6 SPORT+,7 SPORT INDIVIDUAL,8 HYBRID,9 XTRABOOST,10 ELECTRIC,11 ADAPTIVE */
var FES_WIRE = {1:'SPORT',2:'SPORT_PLUS',3:'SPORT_INDIVIDUAL',4:'COMFORT',5:'COMFORT_PLUS',6:'COMFORT_INDIVIDUAL',
  7:'ECO_PRO',8:'ECO_PRO_PLUS',9:'ECO_PRO_INDIVIDUAL',10:'ADAPTIVE',15:'SPORT',16:'SPORT_INDIVIDUAL',
  17:'HYBRID',18:'HYBRID',19:'HYBRID',20:'ELECTRIC',21:'ELECTRIC',22:'BATTERYCONTROL',23:'SPORT_PLUS',28:'BOOST'};
var NAME2IDX = {COMFORT:0,COMFORT_PLUS:1,COMFORT_INDIVIDUAL:0,ECO_PRO:2,ECO_PRO_EFFICIENT:2,ECO_PRO_INDIVIDUAL:3,
  ECO_PRO_PLUS:4,SPORT:5,SPORT_DYNAMIC:5,SPORT_PLUS:6,SPORT_EXPERT:6,SPORT_INDIVIDUAL:7,ADAPTIVE:11,BOOST:9,
  HYBRID:8,ELECTRIC:10,BATTERYCONTROL:8,
  /* nume de plug-in (PHEV_... din catalogul unitatii, fara prefix) */
  HYBRID_STANDARD:8,HYBRID_COMFORT:8,HYBRID_ECO:8,HYBRID_INDIVIDUAL:8,ELECTRIC_STANDARD:10,ELECTRIC_INDIVIDUAL:10,SPORT_STANDARD:5,BATTERY_CONTROL:8};
function driveIdxOf(raw){
  if(raw==null) return null;
  var v=(typeof raw==='string' && /^\d+$/.test(raw.trim())) ? Number(raw.trim()) : raw;
  var name=(typeof v==='number') ? FES_WIRE[v] : (typeof v==='string'? v.trim().toUpperCase().replace(/^PHEV_/,'') : null);
  if(!name) return null;
  return (NAME2IDX[name]!=null) ? NAME2IDX[name] : null;
}
function mDriveIdxOf(v){   // M Setup engine mode: 1 KOMFORT, 2 SPORT, 3 SPORT_PLUS
  var n=(v && typeof v==='object') ? v.controlDisplayEngineMode : v;
  if(typeof n==='string') n=/^\d+$/.test(n.trim())?Number(n.trim()):({KOMFORT:1,SPORT:2,SPORT_PLUS:3})[n.trim().toUpperCase()];
  return n===1?0 : n===2?5 : n===3?6 : null;
}
function gearNum(d){ if(typeof d.gear==='number') return d.gear; if(d.stage==='R')return -1; return 0; }
function redlineFor(dz){ return ({petrol:7000,diesel:6000,hybrid:7000})[(dz&&dz.engine)||'petrol']; }
/* valori demo pentru PREVIEW (thumbnail in launcher) - ca bordul sa arate "plin", ca in configurator */
var THUMB_SIG = { viteza:120, turatie:3500, temp_apa:92, temp_ext:14, combustibil:62, treapta:5, treapta_manual:1, treapta_cutie:4,
  putere:180, km:430, procent_baterie:70, kw_baterie:18, consum:8.4, consum_med:7.6, consum_tip:0, mod_condus:1, nume_strada:'bmwcodari.ro',
  units:{ speed:'kmh', temp:'c', power:'hp', dist:'km' }, ora:{ h:14, m:30 } };

/* ============================================================================
   MOTORUL: Car -> buildSig -> render_design -> cluster-render. Pornit o data
   (background sau start). Tine procesul viu. Returneaza API-ul de selectie.
   ctx aici poate fi "bg" (fara ui/canvas/loop) - motorul NU le foloseste.
   ============================================================================ */
function startEngine(ctx){
  var log = ctx.log || { info:function(){}, warn:function(){}, error:function(){} };
  // capteaza valoarea BRUTA a selectorului de treapta (statusGearSelectionDrive) din car.js, ca sa
  // vedem in raport exact ce trimite masina in Drive (pt. %gear_number%). Si ducem info-urile in DIAG.
  var lastGearSel = '-';
  (function(){ var oi = (log.info || function(){}).bind(log);
    log.info = function(m){ var s=String(m);
      if(s.indexOf('gear selection')>=0){ lastGearSel = s.replace(/^.*gear selection:\s*/,''); }
      try { if(s.indexOf('signal ')!==0) diagAdd(s); } catch(e){}
      try { oi(m); } catch(e){}
    };
  })();
  DBG('startEngine()');
  var R = makeRenderer(CanvasMod);
  var cv = new CanvasMod.Canvas(W, H);
  var curVin = '';
  var SEL = (ctx.dataDir || '.') + '/selected.json';

  /* poza masinii (0.5.22): daca cineva a pus car.png in datele aplicatiei (vezi scripts/extract-car-image.sh,
     rulat o data manual, cu SSH, de pe laptop) o citim de-aici, simpla citire de fisier, fara SSH, fara root.
     Fara fisier: straturile '@car' si ecranul aplicatiei arata locul tinut "POZA MASINII" (render_design.drawCarPhoto). */
  var CARPHOTO_F = (ctx.dataDir || '.') + '/car.png';
  /* 4 unghiuri (extract-car-image / 'Poza masinii'): car.png = '@car', car2.png = '@car2', car3.png = '@car3', car4.png = '@car4'.
     Fiecare se citeste doar cand fisierul s-a schimbat (amprenta); lipsa = placeholder. Intoarce amprenta lui car.png (ecranul principal). */
  var CARPHOTO_SLOTS = [['@car','car.png'],['@car2','car2.png'],['@car3','car3.png'],['@car4','car4.png']];
  function loadCarPhoto(){
    var fsm=require('fs'), first='';
    CARPHOTO_SLOTS.forEach(function(x, i){ var st=''; try { st=R.loadCarPhotoAs(fsm, (ctx.dataDir || '.') + '/' + x[1], x[0]); } catch(e){}
      if(i===0) first=st; else if(st && st!==(loadCarPhoto.seen[x[0]]||'')){ loadCarPhoto.seen[x[0]]=st; if(typeof engine!=='undefined' && engine && engine.resetFrame) engine.resetFrame(); } });   // la pornire engine nu exista inca
    return first;
  }
  loadCarPhoto.seen = {};
  loadCarPhoto();

  var engine = { loadCarPhoto:loadCarPhoto, drawCarPhoto:function(cv,x,y,w,h){ return R.drawCarPhoto(cv,x,y,w,h,1); }, widgetIdx:0, curDesign:null, selectedId:null, boards: (data.designs||[]) };
  /* PRIMA CONFIGURARE: pana nu e salvata, nu se poate alege un bord. Valorile stau in setarile aplicatiei, aici doar faptul ca s-a facut. */
  var SETUPF = (ctx.dataDir || '.') + '/setup.json';
  engine.setupOk={}; engine.setupRev=0; engine.setupDone=false;
  try { engine.setupDone = !!JSON.parse(require('fs').readFileSync(SETUPF,'utf8')).done; } catch(e){}
  engine.finishSetup=function(){ engine.setupDone=true; engine.setupRev++; try { require('fs').writeFileSync(SETUPF, JSON.stringify({ done:true })); } catch(e){ log.warn('setup: '+(e&&e.message||e)); } };
  try { engine.selectedId = (JSON.parse(fs.readFileSync(SEL,'utf8'))||{}).id || null; } catch(e){}
  /* PROTECTIE LA CRASH-LOOP: cand alegi un bord scriem un marcaj; il stergem dupa 45 s de mers stabil sau la o oprire curata.
     Daca la pornire marcajul inca exista, aplicatia s-a oprit cu acel bord -> il punem MEREU la loc.
     Prima data la fel ca inainte (poate doar a adormit masina); a 2-a si a 3-a la rand intr-un mod mai sigur;
     a 4-a la rand pornim pe OFF doar pentru acea pornire: alegerea ramane salvata si revine singura. */
  var ARM=SEL+'.arm', CRASHNOTE='', safeStart=false;
  /* MOD SIGUR in trepte, tinut minte PE BORD: 0 = normal; 1 = fara placa video (totul pe CPU); 2 = fara GPU + 5 FPS.
     Se urca o treapta dupa fiecare cadere. Se reseteaza la versiune noua. n = caderi la rand (se sterge dupa 45 s stabile). */
  var SAFEF=SEL+'.safe', APPVER='?', SAFE;
  try { APPVER=JSON.parse(fs.readFileSync(require('path').join(__dirname,'app.json'),'utf8')).version; } catch(e){}
  SAFE={ v:APPVER, b:{}, n:{} };
  try { var sj=JSON.parse(fs.readFileSync(SAFEF,'utf8')); if(sj && sj.v===APPVER && sj.b){ SAFE=sj; if(!SAFE.n) SAFE.n={}; } } catch(e){}
  function saveSafe(){ try { fs.writeFileSync(SAFEF, JSON.stringify(SAFE)); } catch(e){} }
  function safeLvl(){ return (engine.selectedId && SAFE.b[engine.selectedId]) || 0; }
  var armT=null;
  function disarm(){ try { fs.unlinkSync(ARM); } catch(e){} }
  function armSel(id){ if(armT){ clearTimeout(armT); armT=null; } if(!id){ disarm(); return; }
    try { fs.writeFileSync(ARM, JSON.stringify({ id:id })); } catch(e){}
    armT=setTimeout(function(){ armT=null; disarm(); if(SAFE.n[id]){ delete SAFE.n[id]; saveSafe(); } }, 45000); if(armT.unref) armT.unref(); }
  /* CUTIE NEAGRA: in fiecare secunda scriem memoria / blocajul / ce facea aplicatia (ultimele 15 s). Platforma omoara
     aplicatia fara sa ne mai dea voie sa scriem ceva, deci la urmatoarea pornire citim ce a ramas -> raportul arata de ce a cazut. */
  var BBF='/tmp/bmwcodari_bb.txt', BB=[], PREVBB=[];
  try { PREVBB=String(fs.readFileSync(BBF,'utf8')).split('\n').filter(function(x){ return x; }).slice(-15); } catch(e){}
  /* ce umplea memoria (detaliu pe procese/categorii), citit doar din cand in cand: prea greu ca sa-l luam in fiecare secunda */
  var CGF='/tmp/bmwcodari_cg.txt', PREVCG=[];
  try { PREVCG=JSON.parse(fs.readFileSync(CGF,'utf8')); } catch(e){ PREVCG=[]; }
  try { if(fs.existsSync(ARM)){ var am=JSON.parse(fs.readFileSync(ARM,'utf8'))||{}; disarm();
      var lv=SAFE.b[am.id]||0, nr=(SAFE.n[am.id]||0)+1;
      if(nr>=4){ safeStart=true; delete SAFE.n[am.id]; CRASHNOTE='CADERE de 4 ori la rand cu bordul "'+am.id+'" -> OFF doar la pornirea asta; revine la urmatoarea'; }
      else { SAFE.n[am.id]=nr; if(nr>=2) SAFE.b[am.id]=Math.min(2,lv+1); var nl=SAFE.b[am.id]||0;
        CRASHNOTE='CADERE cu bordul "'+am.id+'" in modul '+lv+' ('+nr+' la rand) -> il pun la loc'+(nl?' in modul sigur '+nl+(nl>1?' (fara GPU, 5 FPS)':' (fara GPU)'):''); }
      saveSafe(); } } catch(e){ disarm(); }
  if(engine.selectedId && !safeStart) armSel(engine.selectedId);
  /* PREVIEW: randeaza fiecare bord o data (cu valori demo) si tine imaginea in cache */
  /* Inainte: toate miniaturile se randau sincron (blocaj ~2s fiecare), 5.5MB fiecare, iar imaginile tuturor
     bordurilor ramaneau decodate in memorie. Acum: renderer separat, pe bucati, 480x180, apoi eliberate. */
  var TW=480, TH=180, thumbR=null, job=null;
  engine.thumbs = {}; engine.thumbsVer=0;
  engine.thumbOf = function(b){ return (b && b.id && engine.thumbs[b.id]) || null; };
  /* MINIATURILE se pastreaza pe disc (dupa continutul bordului). Generarea cere sa decodam imaginile unui bord intreg
     (+40..60 MB), iar limita de memorie a headunit-ului e aproape plina: niciodata in mers sau cat se incarca alt bord. */
  var thumbKeys=new WeakMap();
  function thumbFile(b){ var k=thumbKeys.get(b); if(!k){ k=require('crypto').createHash('md5').update(JSON.stringify(b)).digest('hex').slice(0,16); thumbKeys.set(b,k); } return (ctx.dataDir||'/tmp')+'/thumb_'+k+'.bin'; }
  function thumbMayBuild(){
    if(engine.curDesign && (!engine.sentFull || Date.now()-selAt<10000)) return false;
    var cd=car?car.data():null; return !(cd && !cd.demo && cd.speed>3);
  }
  engine.thumbStep = function(){
    if(!job){
      var list=(engine.boards||[]), b=null;
      for(var i=0;i<list.length;i++) if(engine.thumbs[list[i].id]===undefined){ b=list[i]; break; }
      if(!b){ if(thumbR){ thumbR=null; } return; }
      try { var saved=require('zlib').inflateSync(fs.readFileSync(thumbFile(b))); if(saved.length===TW*TH*4){ engine.thumbs[b.id]=new Uint8Array(saved); engine.thumbsVer++; return; } } catch(e){}
      if(!thumbMayBuild()) return;
      thumbR=thumbR||makeRenderer(CanvasMod);
      job={ b:b, cv:new CanvasMod.Canvas(W,H), st:{ staticCache:true, freeStatic:true, asyncDecode:true } };
    }
    try {
      if(!thumbMayBuild()) return;
      if(!thumbR.prepareIncremental(job.cv, job.b, Object.assign({}, THUMB_SIG, { widget:0, shift_all:true }), job.st, 25)) return;
      var out=new Uint8Array(TW*TH*4), s=job.cv.d, f=W/TW;
      for(var y=0;y<TH;y++) for(var x=0;x<TW;x++){ var o=(y*TW+x)*4, i0=((y*f)*W+x*f)*4, i1=i0+2*4, i2=i0+2*W*4, i3=i2+2*4;
        for(var k=0;k<3;k++) out[o+k]=(s[i0+k]+s[i1+k]+s[i2+k]+s[i3+k])>>2; out[o+3]=255; }
      engine.thumbs[job.b.id]=out;
      try { fs.writeFileSync(thumbFile(job.b), require('zlib').deflateSync(Buffer.from(out.buffer), { level:3 })); } catch(e){ DBG('miniatura nesalvata: '+(e&&e.message||e)); }
    } catch(e){ engine.thumbs[job.b.id]=null; DBG('miniatura: '+(e&&e.message||e)); }
    job=null; engine.thumbsVer++; try { thumbR.clearImageCache(); } catch(e){}
    if(GC) try { GC(); } catch(e){}
  };
  function persistSel(){ try { fs.writeFileSync(SEL, JSON.stringify({ id: engine.selectedId })); } catch(e){ log.warn('selected: '+(e&&e.message||e)); } }
  function pickDesign(){
    if(safeStart) return null;
    var vin=(curVin||'').toUpperCase();
    for(var i=0;i<(data.vehicles||[]).length;i++){ var v=data.vehicles[i], want=(v.vin||'').toUpperCase();
      if(want&&vin&&(vin===want||vin.slice(-want.length)===want)) return v.design==='OFF'?null:(byId(v.design)||null); }
    if(engine.selectedId){ var s=byId(engine.selectedId); if(s) return s; }
    return null;   // la instalare NU punem nimic automat (ignoram "active" din designs.json); userul alege din launcher
  }
  /* Incarcarea bordului (decodare imagini + coacerea fundalului) se face acum INCREMENTAL in
     renderNow prin R.prepareIncremental: o unitate pe pas, iar imaginile statice sunt eliberate
     imediat dupa ce sunt coapte in fundal. Asa NU mai tinem toate imaginile decodate in acelasi
     timp (varful de ~46MB care ducea la OOM/crash la pornire) si niciun pas nu blocheaza bucla >~0.5s. */
  engine.warming = false;
  engine.curDesign = pickDesign();
  log.info('bmwcodari: bord ' + (engine.curDesign?('"'+(engine.curDesign.name||engine.curDesign.id)+'"'):'OFF'));

  /* S / M: car.js cauta doar cateva nume de campuri si pe unele masini nu gaseste nimic -> ramanea mereu D.
     Ascultam separat TOATE campurile cutiei, le scriem in raport (GEAR campuri) si cautam S/M in orice camp. */
  var gbRaw = { gb:'-', pt:'-' }, gbSeen = {}, gbProg = null, gbProgFrom = '';
  function gbScan(o, tag){
    var found = null, from = '';
    Object.keys(o||{}).forEach(function(k){
      var v=o[k]; if(v!==null && typeof v==='object') return;
      var x=String(v).toUpperCase();
      if(k==='statusActualGearDrive' || /StageDrive/.test(k) || /SelectionDrive/.test(k)) return;
      if(/NOT|INACTIVE|INVALID|SIGNAL|UNKNOWN|OFF|NO_|^NULL$|^FALSE$|^0$/.test(x)) return;
      var on = (v===true || v===1 || v==='1');
      if(/manu|tip|paddle|shift/i.test(k) && (on || /MANU|TIPP|^M$|^M_|_M$|ACTIVE|ON/.test(x))) { found='M'; from=tag+'.'+k+'='+v; return; }
      if(/sport/i.test(k) && (on || /SPORT|ACTIVE|ON|^S$/.test(x))) { if(found!=='M'){ found='S'; from=tag+'.'+k+'='+v; } return; }
      if(/program|mode|range|select|lever|position|drivelogic|dsp|gearboxmode/i.test(k)){
        if(/MANU|TIPP|^M$|^M_|_M$|^M\d/.test(x)) { found='M'; from=tag+'.'+k+'='+v; }
        else if(/SPORT|^S$|_S$|^DS$|^S\d/.test(x) && found!=='M') { found='S'; from=tag+'.'+k+'='+v; }
      }
    });
    return found ? { p:found, from:from } : null;
  }
  function gbOnData(tag, v){
    try {
      var js=JSON.stringify(v); gbRaw[tag]=js.length>300?js.slice(0,300)+'...':js;
      if(!gbSeen[tag+js]){ gbSeen[tag+js]=1; if(Object.keys(gbSeen).length<=60) diagAdd('cutie '+tag+': '+gbRaw[tag]); }
      var r=gbScan(v, tag);
      if(tag==='gb'){ gbProg=r?r.p:null; gbProgFrom=r?r.from:''; }
      else if(!gbProg && r){ gbProg=r.p; gbProgFrom=r.from; }
    } catch(e){}
  }
  function progOf(raw){
    if(raw==null) return undefined;
    if(typeof raw==='number') return raw===1?'S' : raw===2?'M' : raw===0?'D' : undefined;
    var x=String(raw).trim().toUpperCase();
    if(/^\d+$/.test(x)) return x==='1'?'S' : x==='2'?'M' : x==='0'?'D' : undefined;
    if(/^S($|_|-)/.test(x) || /SPORT/.test(x)) return 'S';
    if(/^M($|_|-)/.test(x) || /MANU|TIPT/.test(x)) return 'M';
    if(/^D($|_|-)/.test(x) || /DRIVE|AUTO/.test(x)) return 'D';
    return undefined;
  }
  var ext = { mProg:null, mProgRaw:'-', mProgAt:0, ambient:null, fuelL:null, rangeKm:null, driveFes:null, driveM:null, fesWorks:false, tempUnit:1, uTemp:'c', uSpeed:'kmh', uDist:'km', uPower:'hp', unitsRaw:'' };
  /* UNITATI din headunit (Vehicle.statusNewCurrentUnitsStatusExt): 1 = metric/C, 2 = F / mph / mile (ca in hud.js: TEMP_UNITS {1:C,2:F}); si nume text (FAHRENHEIT, MILES...) */
  function parseUnits(v){
    if(!v||typeof v!=='object') return;
    try { ext.unitsRaw=JSON.stringify(v).slice(0,300); } catch(e){}
    Object.keys(v).forEach(function(k){
      var x=v[k], s=String(x).toUpperCase(), imp=(x===2||x==='2'||/FAHR|MILE|MPH|IMPERIAL|^F$|_F$|^MI$/.test(s)), kw=/^KW$|KILOWATT/.test(s), ps=/^PS$|^HP$|HORSE|^CV$/.test(s);
      if(/Temperature/i.test(k)) ext.uTemp = imp ? 'f' : 'c';
      else if(/Speed|Velocity/i.test(k)) ext.uSpeed = imp ? 'mph' : 'kmh';
      else if(/Distance|Length|Range/i.test(k)) ext.uDist = imp ? 'mi' : 'km';
      else if(/Power/i.test(k)) { if(kw) ext.uPower='kw'; else if(ps) ext.uPower='hp'; }
      else if(/Pressure/i.test(k)) { if(/PSI/.test(s)) ext.uPress='psi'; else if(/KPA/.test(s)) ext.uPress='kpa'; else if(/BAR/.test(s)) ext.uPress='bar'; }
    });
  }
  /* 4/5 benzina, 6/7 diesel, 8 electric, 9 hibrid (ordinea din enum; valoarea bruta apare in log ca sa o confirmam).
     Modurile de condus de plug-in castiga: un PHEV se poate declara "benzina". Se tine minte intre porniri. */
  var MOTOR_T={ 4:'petrol',5:'petrol',6:'diesel',7:'diesel',8:'electric',9:'hybrid', BENZIN_DIREKTEINSPRITZUNG:'petrol', BENZIN_KONVENTIONELL:'petrol',
    DIESEL_DIREKTEINSPRITZUNG:'diesel', DIESEL_KONVENTIONELL:'diesel', ELEKTROMOTOR:'electric', HYBRIDMOTOR:'hybrid' };
  var MOTOR_F=(ctx.dataDir||'/tmp')+'/motor.json', motorRaw='-', motorPhev=false;
  engine.motor=null; try { var mf=JSON.parse(fs.readFileSync(MOTOR_F,'utf8')); engine.motor=mf.type||null; motorPhev=!!mf.phev; } catch(e){}
  function motorFeed(raw, forced){
    if(raw!==null && raw!==undefined) motorRaw=String(raw);
    if(forced==='hybrid') motorPhev=true;
    var t=motorPhev ? 'hybrid' : (MOTOR_T[raw]||null);
    if(!t || t===engine.motor) return;
    engine.motor=t; diagAdd('motor: '+t+' (brut '+motorRaw+')');
    try { fs.writeFileSync(MOTOR_F, JSON.stringify({ type:t, phev:motorPhev })); } catch(e){}
  }
  engine.motorText=function(){ return 'motor: '+({ petrol:'BENZINA', diesel:'DIESEL', hybrid:'HIBRID', electric:'ELECTRIC' }[engine.motor]||'necunoscut')+' (brut '+motorRaw+(motorPhev?', moduri plug-in':'')+')'; };
  var TQ={ nm:null, raw:null, changes:[], maxNm:0, maxRaw:0, maxRpm:0, maxHp:0, sportP:0, sportT:0, first:false };
  function tqFeed(v){
    if(!v) return;
    var raw=v.actualValueTorqueCrankshaft;
    if(!TQ.first){ TQ.first=true; try { diagAdd('cuplu, primul mesaj: '+JSON.stringify(v).slice(0,100)); } catch(e){} }
    if(typeof raw!=='number' || raw>=4095) return;
    var now=Date.now(); if(raw!==TQ.raw){ TQ.changes.push(now); TQ.raw=raw; } while(TQ.changes.length && now-TQ.changes[0]>10000) TQ.changes.shift();
    TQ.nm=Math.max(0, raw*0.5-1023.5);
    var cd=car?car.data():null, rpm=(cd && !cd.demo && cd.rpm)||0, hp=TQ.nm*rpm/9549*1.35962;
    if(TQ.nm>TQ.maxNm){ TQ.maxNm=TQ.nm; TQ.maxRaw=raw; TQ.maxRpm=rpm; }
    if(hp>TQ.maxHp) TQ.maxHp=hp;
  }
  engine.torqueLines=function(){
    if(ext.sportP!=null && ext.sportP<255) TQ.sportP=Math.max(TQ.sportP, ext.sportP);
    if(ext.sportT!=null && ext.sportT<255) TQ.sportT=Math.max(TQ.sportT, ext.sportT);
    return [ 'CUPLU acum: brut='+(TQ.raw==null?'-':TQ.raw)+' = '+(TQ.nm==null?'-':Math.round(TQ.nm))+'Nm | schimbari in 10s='+TQ.changes.length,
      'CUPLU varf: '+Math.round(TQ.maxNm)+'Nm (brut '+TQ.maxRaw+', la '+Math.round(TQ.maxRpm)+'rpm) | putere varf '+Math.round(TQ.maxHp)+'hp | BMW sport varf: '+TQ.sportP+'% / '+TQ.sportT+'%' ];
  };
  /* BATERIA de inalta tensiune (plug-in hibrid): UDS 22 DDBC de la modulul bateriei (SME, 0x07), 0.1 %. DOAR CITIRE (kit/readonly-diag
     refuza orice altceva). Aceeasi citire ca in shared/hud.js (MIT). Pe o masina care nu raspunde se intreaba de cel mult 3 ori. */
  var BAT={ soc:null, at:0, miss:0, why:'inca nu am intrebat', rd:null, busy:false, next:Date.now()+30000 };
  var HV_SOC={ ecu:0x07, did:'DDBC', bytes:2, at:0, factor:0.1, offset:0, min:0, max:100, timeoutMs:1000 };
  var diagP=null;
  function diagReader(){
    if(!diagP){ var Link=require('./kit/readonly-diag').ReadOnlyDiag, Reader=require('./kit/dids').DidReader, link=new Link(ctx.signals, log), rd=new Reader(link, { ecu:0x07 });
      diagP=Promise.resolve(link.init()).then(function(){ BAT.rd=rd; return rd; }, function(e){ diagP=null; throw e; }); }
    return diagP;
  }
  function diagRead(spec){ return diagReader().then(function(rd){ return rd.read(spec); }); }
  var sigW=null;
  var X=require('./extra_signals.js')({
    watch:function(iface, handlers, pollMs){ if(sigW && sigW.watch) sigW.watch(iface,instFor(iface),handlers,log, pollMs?{ pollMs:pollMs }:undefined); },
    op:function(name, ms){ if(probe) probe.op(name, ms); },
    coverWanted:function(){ var d=engine.curDesign; if(!d) return false;
      return (function f(a){ return (a||[]).some(function(n){ return n.visible!==false && ((n.mediaCover && !n._wh) || f(n.children)); }); })(d.root); },
    watchPrivate:function(iface, inst, handlers, pollMs){ if(ctx.signals && ctx.signals.watch) ctx.signals.watch(iface, /HmiMediaState$/.test(iface)?instFor(iface):inst, handlers, log, { pollMs:pollMs }); },   // fara inregistrare: titlurile nu ajung in loguri
    R:R, diagRead:diagRead, note:function(t){ diagAdd(t); }, next:function(){ engine.nextWidget('BC'); },
    installLine:installLine, carData:function(){ return car?car.data():null; }, units:function(){ return unitsNow(); }, isDiesel:function(){ return engine.motor==='diesel'; }
  });
  var needFor=null;
  engine.batteryTick=function(force){
    var now=Date.now();
    if(BAT.busy || (!force && now<BAT.next)) return null;
    var hib=engine.motor==='hybrid' || !!(engine.curDesign && engine.curDesign.engine==='hybrid');
    if(!hib && BAT.soc==null && BAT.miss>=3) return null;
    var cd=car?car.data():null; if(cd && cd.demo && !force) return null;
    BAT.busy=true; BAT.next=now+60000;
    function fail(why){ BAT.busy=false; BAT.miss++; BAT.why=why; if(BAT.miss===1) diagAdd('baterie: fara raspuns ('+why+')'); }
    try {
      return diagRead(HV_SOC).then(function(v){
        if(typeof v!=='number') return fail((BAT.rd.raws[BAT.rd.key(HV_SOC)]||{}).why||'?');
        if(BAT.soc==null) diagAdd('baterie HV: '+v.toFixed(1)+'% (SME DDBC)');
        BAT.busy=false; BAT.soc=v; BAT.at=Date.now(); BAT.miss=0; BAT.next=Date.now()+5000;
      }, function(e){ fail(String(e&&e.message||e)); });
    } catch(e){ fail(String(e&&e.message||e)); }
    return null;
  };
  var batT=setInterval(function(){ engine.batteryTick(false); }, 1000); if(batT.unref) batT.unref();
  function batteryNow(){ return (BAT.soc!=null && Date.now()-BAT.at<90000) ? BAT.soc : null; }
  engine.batteryText=function(){ var v=batteryNow(); return 'BATERIE HV: '+(v!=null ? v.toFixed(1)+'% (acum '+Math.round((Date.now()-BAT.at)/1000)+'s)' : '- ('+BAT.why+')')+' | autonomie electrica: inca necunoscuta'; };
  /* ROTI (TPMS), doar citire. Valoarea bruta = 0.1 x unitatea din masina (presiune), grade + 40 (temperatura); 65532+ = nimic.
     Conversia ca in shared/hud.js (MIT). Masina nu anunta schimbarile, asa ca se citeste la 10 s. Intern: bar si °C. */
  var TY={ p:{}, t:{}, rawP:'nu a venit', rawT:'nu a venit', psi:false };
  function tyreBar(raw){ if(typeof raw!=='number'||raw<0||raw>=65532) return null; var v=raw/10, u=ext.uPress;
    if(u==='psi') return v/14.5038; if(u==='kpa') return v/100; if(u==='bar') return v;
    if(v>=0.5&&v<=6) return v; if(v>=7&&v<60){ TY.psi=true; return v/14.5038; } if(v>=60&&v<=600) return v/100; return v; }
  function tyreC(raw){ if(typeof raw!=='number'||raw<0||raw>=65535) return null; var v=raw-40, f=ext.uTemp==='f'||TY.psi; return f?(v-32)*5/9:v; }
  function tyreFeed(kind,v){ if(!v) return; var key=kind==='p'?'actualValuePressureTyre':'actualValueTemperatureTyre';
    try { TY[kind==='p'?'rawP':'rawT']=JSON.stringify(v).slice(0,200); } catch(e){}
    ['FL','FR','RL','RR'].forEach(function(k){ TY[kind][k.toLowerCase()]=(kind==='p'?tyreBar:tyreC)(v[key+k+'H']); }); }
  function tyreSig(o){ ['fl','fr','rl','rr'].forEach(function(k){ o['presiune_'+k]=typeof TY.p[k]==='number'?TY.p[k]:NaN; o['temp_roata_'+k]=typeof TY.t[k]==='number'?TY.t[k]:NaN; }); return o; }
  engine.tyreLines=function(){ function f(o,d){ return ['fl','fr','rl','rr'].map(function(k){ return typeof o[k]==='number'?o[k].toFixed(d):'--'; }).join(' / '); }
    return [ 'ROTI (FS / FD / SS / SD): '+f(TY.p,2)+' bar | '+f(TY.t,0)+' C | unitate masina: '+(ext.uPress||'?'), 'ROTI brut: '+TY.rawP+' | '+TY.rawT ]; };
  var extra = {
    'de.bmw.infotainment.vehicle.TPMS': { 'statusTyrePressure': function(v){ tyreFeed('p',v); }, 'statusTyreTemperature': function(v){ tyreFeed('t',v); }, '$pollMs':10000 },
    'de.bmw.infrastructure.EnvironmentalInformation': { 'ExteriorTemperature': function(v){ if(v&&v.temperatureExterior!=null) ext.ambient=v.temperatureExterior*0.5-40; }, '$pollMs':5000 },
    'de.bmw.infotainment.KombiIF': { 'statusRangeTankStatus': function(v){ if(v){ try { ext.rawRange=JSON.stringify(v).slice(0,420); } catch(e){} if(v.fluidLevelFuelTank!=null)ext.fuelL=v.fluidLevelFuelTank; if(v.range!=null)ext.rangeKm=v.range; } }, '$pollMs':5000 },
    'de.bmw.infotainment.drivingexcitement.FES': { 'statusVehicleDynamicEngine': function(v){   // ce arata afisajul sport BMW (% din maxim; 255 = nimic) - doar pentru comparatie in loguri
      if(!v) return; ext.sportP=v.displaySportEnginePower; ext.sportT=v.displaySportEngineTorque;
      X.feedSport(v);
    }, 'statusVehicleDynamicEngineScaling': function(v){ X.feedScaling(v);
    }, 'statusFESVehicleDynamicSwitchHMI': function(v){
      if(!v) return; var m=v.actualValueModeDrivingExperience;
      if(ext.fesRaw!==String(m)){ ext.fesRaw=String(m); diagAdd('mod condus brut: '+ext.fesRaw); }
      if((typeof m==='number' && m>=17 && m<=22) || (typeof m==='string' && /^PHEV_|HYBRID|ELECTRIC/i.test(m))) motorFeed(null, 'hybrid');   // moduri de plug-in
      var idx=driveIdxOf(m); if(idx==null) return;
      ext.driveFes=idx; if(idx!==0) ext.fesWorks=true;   // FES chiar raporteaza (nu e masina M blocata pe Comfort)
    },
    /* CUPLUL: inlocuieste citirea din kit (acelasi semnal si aceeasi scalare) si tinem varfurile pentru log. Masina il trimite singura
       (~30 schimbari/s in loguri), deci nu-l mai cerem de 4 ori/s: o data pe secunda, ca rezerva (cererile trec prin vsomeipd) */
    'statusActualValueTorque2': function(v){ tqFeed(v); },
    '$pollMs':1000 },
    'de.bmw.infotainment.misc.MDrive': { 'controlDisplayMSystems': function(v){   // masini M: modul din M Setup
      var idx=mDriveIdxOf(v); if(idx!=null) ext.driveM=idx;
    },
    /* PROGRAMUL CUTIEI (S / M / D) exact cum il arata bordul BMW: MDrive.dataDisplayGearbox.displayProgramGearbox
       (aceeasi sursa ca in bimmer-lab hud.js). Valori: S_MINUS_PROGRAMM, M_MINUS_PROGRAMM, D... sau 0/1/2. */
    'dataDisplayGearbox': function(v){
      var raw=(v && typeof v==='object') ? v.displayProgramGearbox : v;
      var p=progOf(raw);
      var js; try { js=JSON.stringify(v); } catch(e){ js=String(v); }
      ext.mProgRaw=(js&&js.length>140)?js.slice(0,140):js; ext.mProgAt=Date.now();
      /* semnalul e exact ce arata bordul BMW: orice valoare care nu e S sau M inseamna D (altfel ramanea S dupa intoarcerea in D) */
      if(p===undefined){ if(gbSeen['mp'+js]===undefined){ gbSeen['mp'+js]=1; diagAdd('cutie program NECUNOSCUT (luat ca D): '+ext.mProgRaw); } p='D'; }
      if(ext.mProg!==p){ diagAdd('cutie program: '+(ext.mProg||'-')+' -> '+p+' (raw '+JSON.stringify(raw)+')'); ext.mProg=p; }
    } },
    /* MOTORIZAREA masinii (VehicleTypes.TypeEngine) - pentru "RECOMANDAT!" pe bordurile facute pentru ea */
    'de.bmw.infotainment.vehicle.Vehicle2': { 'statusVehiclePartType': function(v){ if(v) motorFeed(v.typeEngine); }, 'statusDisplayedCCMessage': ccFeed, '$pollMs':2000 },
    'de.bmw.infotainment.vehicle.Vehicle': { 'statusNewCurrentUnitsStatusExt': function(v){ parseUnits(v); }, '$pollMs':10000 }
  };

  function tzOffsetH(){ var h=parseFloat((ctx.settings&&ctx.settings.get&&ctx.settings.get('fus_orar'))); return isFinite(h)?h:2; }
  // citeste o setare numerica (rezervor / HP / NM). Daca lipseste sau e invalida -> default.
  function numSet(key, def){ try { var v=parseFloat(ctx.settings&&ctx.settings.get&&ctx.settings.get(key)); return (isFinite(v)&&v>0)?v:def; } catch(e){ return def; } }
  /* starea widgetului e valabila doar pentru bordul pe care s-a apasat; alt bord -> fara widget (0) */
  /* bord nou: widgetul implicit al bordului (daca are), altfel fara widget */
  function widgetName(){ try { return String(R.widgetInfo(engine.curDesign)[widgetState()-1]||''); } catch(e){ return ''; } }
  function widgetSync(){ var d=engine.curDesign; if(d && engine.widgetFor!==d.id){ engine.widgetFor=d.id; try { engine.widgetIdx=R.widgetDefaultIndex(d); } catch(e){ engine.widgetIdx=0; } } }
  function widgetState(){ if(!engine.curDesign) return 0; widgetSync(); return engine.widgetIdx|0; }
  function driveIdxNow(){ return (ext.fesWorks && ext.driveFes!=null) ? ext.driveFes : (ext.driveM!=null) ? ext.driveM : (ext.driveFes!=null ? ext.driveFes : 0); }
  /* fiecare unitate: "auto" = din masina, altfel forțata din setarile aplicatiei */
  function unitsNow(){
    function ov(key, allowed, auto){ var v='auto'; try { v=(ctx.settings&&ctx.settings.get&&ctx.settings.get(key))||'auto'; } catch(e){} return allowed.indexOf(v)>=0 ? v : auto; }
    return { speed:ov('unit_speed',['kmh','mph'],ext.uSpeed), temp:ov('unit_temp',['c','f'],ext.uTemp), power:ov('unit_power',['hp','kw'],ext.uPower), dist:ov('unit_dist',['km','mi'],ext.uDist), press:ext.uPress||'bar' };
  }
  /* dupa schimbarea widgetului: cadrul nou a plecat cu `ms` de transfer in fata -> atunci apar textele si notificarea */
  function widgetShown(ms){ if(engine.trip && engine.widgetPending) engine.trip.widget(widgetName()||('widget '+(engine.widgetIdx||0)), Date.now()-engine.widgetPending+ms); engine.widgetPending=0; engine.notifFrom=Date.now()+ms; engine.notifUntil=engine.widgetIdx ? engine.notifFrom+2200 : 0; }
  function widgetHold(){ if(engine.widgetPending && !SW.busy() && Date.now()-engine.widgetPending>2500) widgetShown(0); return engine.widgetPending || Date.now()<(engine.notifFrom||0) ? 1 : 0; }
  /* RITM DE ACTUALIZARE A TEXTULUI DE VITEZA (setarea speed_rate): Stock 2/s, Fast 5/s, Instant 10/s. Doar textul %speed%; acul, barele si conditiile raman pe viteza reala. */
  var SPD={ v:0, t:0 };
  function speedRateMs(){ var r=2; try { r=parseInt(ctx.settings.get('speed_rate'),10); } catch(e){} return r>=10 ? 100 : r>=5 ? 200 : 500; }
  function speedTxt(v){ var now=Date.now(); if(!SPD.t || now-SPD.t>=speedRateMs()){ SPD.v=v; SPD.t=now; } return SPD.v; }
  function buildSig(d){
    // ceasul BMW merge pe UTC -> aplicam offset-ul ales in Setari (Date.now() e mereu epoch UTC)
    var now=new Date(Date.now() + tzOffsetH()*3600000);
    var torque=(!d.demo && TQ.nm!=null) ? TQ.nm : ((typeof d.torque==='number')?d.torque:0), rpm=d.rpm||0;
    if(!d.demo) engine.torqueLines();   // tine minte si varfurile afisajului sport BMW
    var kw = Math.max(0, torque*rpm/9549);
    var sport = d.demo ? null : X.sport();   // cifrele de pe afisajul Sport BMW, cand masina le da
    if(sport){ kw=sport.kw; torque=sport.nm; }
    if(engine.curDesign && needFor!==engine.curDesign){ needFor=engine.curDesign; X.need(engine.curDesign, engine.widgetCount()>0); }
    // FUEL: fluidLevelFuelTank e in LITRI -> procent = litri / capacitate * 100. Capacitatea din Setari (default 60L).
    var tankL = numSet('rezervor', 60);
    var fuelPct = (ext.fuelL!=null)? Math.max(0,Math.min(100, ext.fuelL/tankL*100)) : (d.demo? 60 : 0);
    var hpMax = numSet('hp', 400), nmMax = numSet('nm', 800);   // max-uri per masina (Setari)
    // prioritate: FES daca chiar raporteaza; altfel M Drive (masini M); altfel FES (Comfort); altfel 0
    var driveIdx = (ext.fesWorks && ext.driveFes!=null) ? ext.driveFes
                 : (ext.driveM!=null) ? ext.driveM
                 : (ext.driveFes!=null ? ext.driveFes : 0);
    // %gear_mode%: litera selectorului P/R/N/D/S/M (cod GEAR_MODE: D0 S1 N2 R3 M4 P5)
    var stg=d.stage, prog, pr=ext.mProg ? ext.mProg : ((d.program==='M'||d.program==='S')?d.program:(gbProg||'D'));   // MDrive, cand vine, are ultimul cuvant
    if(stg==='P') prog=5; else if(stg==='R') prog=3; else if(stg==='N') prog=2;
    else if(pr==='M') prog=4; else if(pr==='S') prog=1;
    else prog=0;   // D sau mers inainte
    var gn=gearNum(d);
    // %gear_number%: treapta efectiva 1..8 DOAR cand mergi inainte; gol (0) in P / R / N
    var cutie = (stg==='P'||stg==='R'||stg==='N') ? 0 : ((gn>=1&&gn<=8)? gn : 0);
    return X.fill(tyreSig({
      viteza: d.speed||0, viteza_txt: speedTxt(d.speed||0), viteza_lipsa: !d.demo && typeof d.speed!=='number', turatie: rpm,
      temp_apa: (d.coolant==null? (d.demo?90:0) : d.coolant),
      temp_ext: (ext.ambient!=null? ext.ambient : (d.demo?12:0)),
      widget: widgetState(), widget_notif: (Date.now()>=(engine.notifFrom||0) && Date.now()<(engine.notifUntil||0)) ? 1 : 0, widget_hold: widgetHold(), widget_name: widgetName(), combustibil: fuelPct, treapta: gn, treapta_manual: prog, treapta_cutie: cutie,
      putere: kw, putere_max: hpMax/1.35962, cuplu: torque, cuplu_max: nmMax,
      km: (ext.rangeKm!=null? ext.rangeKm : 0),
      procent_baterie: batteryNow()||0, baterie_lipsa: !d.demo && batteryNow()==null, km_lipsa: !d.demo && ext.rangeKm==null, kw_baterie: 0, consum: 0, consum_med: 0, consum_tip: 0,
      mod_condus: driveIdx, nume_strada: '', vehicle_traction: (function(){ try { return ctx.settings.get('vehicle_traction')==='4WD' ? '4' : '2'; } catch(x){ return '2'; } })(),
      _mapLive: !!(mapHosted && waze && waze.up),   // gaura in panou DOAR cand harta chiar se vede; pana atunci placeholder (nu navigatia BMW)
      units: unitsNow(),
      shift_start: (function(){ try { return +ctx.settings.get('shift_start')||5000; } catch(x){ return 5000; } })(),
      shift_stop: (function(){ try { return +ctx.settings.get('shift_stop')||6000; } catch(x){ return 6000; } })(),
      shift_blink: (Date.now()/125|0)&1,   // faza de clipire peste stop
      ora: { h: now.getUTCHours(), m: now.getUTCMinutes() }   // getUTC* fiindca `now` e deja UTC+offset
    }));
  }

  var car=null, cr=null, waze=null, layer=0, mapHosted=false, lastHostKey='', renderTimer=null, curFps=0;
  /* schimbarea de widget: vechiul ramane pe ecran pana ajunge cel nou (widget_swap.js) */
  var SW=require('./widget_swap.js')({ log:function(t){ DBG(t); },
    freeze:function(on){ if(gpu) gpu.frozen=on; },
    pending:function(){ return cr && cr.sock ? cr.sock.bufferSize : null; }, blocked:function(){ return !!(cr && cr.blocked); },
    mark:function(){ var k=cr && cr.sock; return k && !cr.blocked && typeof k.bytesWritten==='number' ? k.bytesWritten : null; },   // tot ce e scris pana acum
    left:function(mark){ var k=cr && cr.sock; return k ? Math.max(0, mark-(k.bytesWritten-k.bufferSize)) : null; },                // cat a mai ramas din el de plecat
    onFlip:function(){ lastKey=''; sigAt=0; releaseGpu(); if(engine.widgetPending) widgetShown(0); widgetMap(); } });
  /* textele si acele widgetului nou pleaca imediat, inaintea notificarii (desenarea ei poate tine cateva sute de ms) */
  function releaseGpu(){
    if(!gpu || !gpu.live) return;
    var p=engine.widgetPending; engine.widgetPending=0; sigAt=0;
    try { gpu.tick(); } finally { engine.widgetPending=p; sigAt=0; }
  }
  /* cele doua moduri de schimbare a widgetului (setarea widget_mode) */
  var CURTAIN=require('./widget_curtain.js')({ log:function(t){ DBG('widget: '+t); }, connect:function(){ return new ClusterRender(ctx.spec.id+'_3', DEFAULT_PATH); } });
  function hiddenMode(){ try { return (ctx.settings && ctx.settings.get && ctx.settings.get('widget_mode'))!=='optimizat'; } catch(e){ return true; } }
  /* schimbare de widget cu strat ascuns: in loc de cadrul intreg urcam intai stratul; cadrul pleaca dupa ce stratul apare */
  function hideSwap(src, rects, rate){
    if(SW.stage()!=='render' || !hiddenMode() || !rects || !rects.length || !(gpu&&gpu.live)) return false;
    var h=CURTAIN.prepare(src, rects, W, H);
    if(!h) return false;
    SW.sent(h.bytes, rate, { pending:h.pending, drop:h.drop, show:function(){
      h.show(); releaseGpu(); if(engine.widgetPending) widgetShown(0); sigAt=0; lastKey='';
      var pk=packRects(src, rects); cr.pixels(layer, rects, pk); ST.parts++; ST.bytes+=pk.length;
      SW.base(pk.length, rate); nextAllowed=Date.now()+Math.round(pk.length/rate);
      widgetMap();
    } });
    ST.bytes+=h.bytes;
    return true;
  }

  /* CUTIA NEAGRA (patratul negru care apare pe borduri custom, pe masini M / G22):
     BMW deseneaza cutia neagra (pozitia veche masurata: x1406..1597, y342..419, chiar DOUA pe M/G22)
     cat timp overlay-ul nostru ii acopera LITERA DE TREAPTA din BANDA DE JOS. Solutia testata pe
     masina la bimmer-lab (shared/visible.js + hud.js, "Leave BMW's bottom strip clear" / keepStrip):
     lasam BANDA DE JOS libera (y >= STRIP_TOP, transparent), ca BMW sa-si arate singur ceasul /
     treapta / range / temperatura acolo -> cutia nu mai apare. Masca se aplica in motor (render_design:
     design._stripTop). Vechea varianta (fereastra doar peste cutie) NU ajuta pe M/G22 - de aceea revenea. */
  var STRIP_TOP = 660;   // banda de jos a BMW incepe la ~y660 (bimmer-lab: backdrop-ul temei se termina la 660)
  function keepStripOn(){ try { return (ctx.settings && ctx.settings.get && ctx.settings.get('banda_jos')) === 'on'; } catch(e){ return false; } }
  var stripTopCur = keepStripOn() ? STRIP_TOP : null;

  /* Cand suntem pe OFF ascundem COMPLET layer-ul nostru (nu doar pixeli transparenti), ca
     masina sa predea tot panoul fabricii: altfel masina crede ca inca detinem panoul si poate
     ramane patratul negru al treptei SAU butonul BC / meniurile nu mai raspund. */
  var layerShown = true;
  function showLayer(on){ if(layerShown===on || !cr || !layer) return; layerShown=on; try { cr.set(layer, { visible: on }); } catch(e){} }

  /* ANTI-LAG. Vechea bucla redesena TOT bordul (1920x720) si impingea TOT cadrul
     (5.5 MB) la cluster, la fiecare tic de FPS - chiar si cand nimic nu se schimba.
     Pe MGU (CPU slab) + socket asta = lag ("se misca oribil"). Acum:
       1) daca semnalele + bordul sunt identice cu cadrul anterior -> NU redesenam si
          NU trimitem nimic (masina parcata nu mai e inundata cu 15 cadre/s inutile);
       2) cand chiar se schimba ceva, trimitem DOAR dreptunghiul care s-a schimbat
          (cr.pixels suporta rects), nu tot ecranul -> de cateva ori mai putini bytes. */
  /* CUANTIZARE TEMPORALA: o schimbare sub prag (acul se roteste < ~0.6°) NU redeseneaza stratul
     -> la ralanti/croaziera (rpm aproape fix) se sar 60-70% din cadre, imperceptibil. Cand acul
     chiar se misca, se redeseneaza la valoarea exacta. Setarea 'netezire'=exact dezactiveaza. */
  var QUANT_FLUID={ rot:0.6, fill:0.004, pos:1, op:0.02, scale:0.004 };
  function quantOn(){ try { return (ctx.settings && ctx.settings.get && ctx.settings.get('netezire'))!=='exact'; } catch(e){ return true; } }
  var curQuant = quantOn() ? QUANT_FLUID : null;
  // "fluid" = cuantizare + fundal static cache (castig mare pe borduri cu imagini, ~0.2% diferenta pe varful acului);
  // "exact" = nimic din astea -> identic la pixel cu randarea completa, dar mai lent.
  /* NOTIFICARE CHECK CONTROL (Vehicle2 statusNumberCheckControlMessageDisplay > 0): decupajele bifate "doar la
     notificare" (cutout.ccOnly) devin transparente cat timp e mesajul, apoi bordul revine. Fara recompunere: se
     recompun si se trimit doar pixelii zonei (plus doi uniformi pe straturile GPU). */
  var CC={ on:false, n:0, at:0, log:[], raw:null, t:null, shown:'', d:null, rects:null, gpu:null };
  function ccHoles(){ var d=engine.curDesign, c=d&&d.cutouts; return c ? c.filter(function(r){ return r&&r.ccOnly; }) : []; }
  function ccApply(){
    var d=engine.curDesign, holes=CC.on ? ccHoles() : [], want=holes.length ? d.id : '';
    if(want!==CC.shown || (want && CC.d!==d)){
      Object.defineProperty(d, '_cc', { value:!!want, writable:true, configurable:true, enumerable:false });   // neenumerabil: nu schimba amprenta bordului
      var boxes=ccHoles().map(function(r){ var b=R.cutBounds(r); return { x0:b.x, y0:b.y, x1:b.x+b.w, y1:b.y+b.h }; });
      incrState.extra=boxes; lastKey='';
      CC.rects=want ? boxes.map(function(b){ return { x:b.x0, y:b.y0, w:b.x1-b.x0, h:b.y1-b.y0 }; }) : null;
      CC.shown=want; CC.d=d; CC.gpu=null;
    }
    if(gpu && gpu.live && CC.gpu!==gpu){ gpu.ccHole(CC.rects); CC.gpu=gpu; }
  }
  function ccLog(m){ CC.log.push(new Date().toISOString().slice(11,19)+' '+m); if(CC.log.length>60) CC.log.splice(0,CC.log.length-60); }
  /* id-ul mesajului: numarul statusNumberCheckControlMessageDisplay din structura statusDisplayedCCMessage (0 = nimic; 65534/65535 = fara valoare) */
  function ccNum(v){ if(v==null) return NaN; if(typeof v!=='object') return Number(v);
    if(typeof v.statusNumberCheckControlMessageDisplay==='number') return v.statusNumberCheckControlMessageDisplay;
    var ks=Object.keys(v); for(var i=0;i<ks.length;i++){ var x=v[ks[i]]; if(typeof x==='number') return x; if(x && typeof x==='object' && !Array.isArray(x)){ var r=ccNum(x); if(!isNaN(r)) return r; } }
    return NaN; }
  function ccFeed(v){
    CC.n++; CC.at=Date.now();
    var raw=''; try { raw=JSON.stringify(v); } catch(e){ raw=String(v); }
    if(raw!==CC.raw){ CC.raw=raw; var rm='CC? brut='+String(raw).slice(0,100); diagAdd(rm); ccLog(rm); }   // valoarea bruta primita (diagnostic: ce trimite masina)
    var n=ccNum(v);
    var on=n>0 && n<65534;
    if(CC.t){ clearTimeout(CC.t); CC.t=null; }
    function set(x){ if(CC.on===x) return; CC.on=x; var cm='check control: '+(x?'mesaj '+n:'inchis'); diagAdd(cm); ccLog(cm); renderNow(); }
    if(on) set(true); else CC.t=setTimeout(function(){ CC.t=null; set(false); }, 300);   // intre doua mesaje nu clipim
  }
  function newIncr(){ var s={ asyncDecode:true }; if(curQuant){ s.quant=curQuant; s.staticCache=true; s.freeStatic=true; } return s; }   // freeStatic: elibereaza fundalurile mari din memorie dupa ce sunt coapte (anti-OOM)
  var incrState=newIncr(), lastKey='', fullIn=0;
  // telemetrie lag: separa timpul de RANDARE (CPU) de cel de TRIMITERE (socket spre cluster) ca sa
  // stim daca lag-ul e din desen sau din retea. bytes = cati octeti am impins (banda).
  var ST={ frames:0, skips:0, sumMs:0, maxMs:0, pushMs:0, pushMax:0, fulls:0, parts:0, dirtySum:0, bytes:0, rectSum:0, since:Date.now() };
  engine.stats=ST;
  function sigKey(s){
    return engine.curDesign.id+'|'+[
      s.viteza|0, s.viteza_txt|0, s.turatie|0, Math.round(s.temp_apa), Math.round(s.temp_ext),
      s.combustibil|0, s.treapta, s.treapta_manual, s.treapta_cutie, Math.round(s.putere), Math.round(s.cuplu),
      R.shiftKey(engine.curDesign, s), X.key(s), s.widget|0, s.widget_notif|0, s.widget_name||'', s.km|0, s.procent_baterie|0, Math.round(s.kw_baterie), Math.round(s.consum*10),
      Math.round(s.consum_med*10), s.consum_tip_lipsa?-1:s.consum_tip, s.mod_condus, s._mapLive?1:0,
      [s.presiune_fl,s.presiune_fr,s.presiune_rl,s.presiune_rr].map(function(x){ return Math.round(x*100); }).join('/'), [s.temp_roata_fl,s.temp_roata_fr,s.temp_roata_rl,s.temp_roata_rr].map(Math.round).join('/'), (s.units&&s.units.press)||'bar',
      (s.units&&s.units.temp)||'c', (s.units&&s.units.speed)||'kmh', (s.units&&s.units.dist)||'km', (s.units&&s.units.power)||'hp', s.ora.h, s.ora.m
    ].join(',');
  }
  /* dreptunghiul care difera intre doua cadre (null = identice). Compara pe 32 biti/pixel. */
  function dirtyRect(curU8, prevU8){
    if((curU8.byteOffset & 3) || (prevU8.byteOffset & 3)) return { x:0, y:0, w:W, h:H }; // nealiniat -> full
    var a=new Uint32Array(curU8.buffer, curU8.byteOffset, W*H);
    var b=new Uint32Array(prevU8.buffer, prevU8.byteOffset, W*H);
    var minX=W, minY=H, maxX=-1, maxY=-1;
    for(var y=0;y<H;y++){ var base=y*W, rx0=W, rx1=-1;
      for(var x=0;x<W;x++){ if(a[base+x]!==b[base+x]){ if(x<rx0)rx0=x; if(x>rx1)rx1=x; } }
      if(rx1>=0){ if(y<minY)minY=y; if(y>maxY)maxY=y; if(rx0<minX)minX=rx0; if(rx1>maxX)maxX=rx1; }
    }
    if(maxY<0) return null;
    return { x:minX, y:minY, w:maxX-minX+1, h:maxY-minY+1 };
  }
  /* bytes doar din dreptunghi, randurile unul dupa altul (formatul cerut de cr.pixels) */
  function packRect(srcBuf, r){
    var out=Buffer.allocUnsafe(r.w*r.h*4), o=0, rowBytes=r.w*4;
    for(var y=0;y<r.h;y++){ var s=((r.y+y)*W + r.x)*4; srcBuf.copy(out, o, s, s+rowBytes); o+=rowBytes; }
    return out;
  }
  /* mai multe dreptunghiuri: randurile fiecaruia, unul dupa altul (cr.pixels cu lista de rects) */
  function packRects(srcBuf, rects){
    var total=0, i; for(i=0;i<rects.length;i++) total+=rects[i].w*rects[i].h*4;
    var out=Buffer.allocUnsafe(total), o=0;
    for(i=0;i<rects.length;i++){ var r=rects[i], rowBytes=r.w*4;
      for(var y=0;y<r.h;y++){ var s=((r.y+y)*W + r.x)*4; srcBuf.copy(out, o, s, s+rowBytes); o+=rowBytes; } }
    return out;
  }
  /* ---- GPU: acele/highlight-urile rotitoare pe straturi effect (gpu_layers.js). gpu=null cand nu se poate. ---- */
  var gpu=null, gpuTried=false, gpuOff='', gpuWaitShown=0, gpuRetries=0, gpuRetryT=null, gpuLastWhy='';
  /* RECUPERARE AUTOMATA: daca placa video cade (strat refuzat / nearatat) bordul ramane pe calea veche fara highlight-uri si ace
     pana reselectezi bordul. Reselectarea = gpuOff='' + resetFrame; o facem noi, de max 2 ori per selectie (4 s, apoi 20 s). */
  function gpuRetryLater(why){
    gpuLastWhy=String(why||'');
    if(gpuRetryT){ clearTimeout(gpuRetryT); gpuRetryT=null; }
    if(gpuRetries>=2) return;
    var sel=engine.selectedId, delay=gpuRetries===0?4000:20000;
    gpuRetryT=setTimeout(function(){ gpuRetryT=null;
      if(sel!==engine.selectedId || !engine.curDesign || (ctx.settings&&ctx.settings.get&&ctx.settings.get('gpu'))==='off') return;
      gpuRetries++; DBG('GPU reincercare automata '+gpuRetries+'/2 dupa: '+gpuLastWhy);
      gpuOff=''; engine.resetFrame(); }, delay);
    if(gpuRetryT.unref) gpuRetryT.unref();
  }
  var REFUSED=[], LAYER_EV=[], baseState='-', baseShownAt=0;
  /* REGULATOR DE RITM (general, pentru orice bord): platforma isi coboara singura bugetul de banda cand trimitem
     prea mult ("buget banda: 2000/5500 KB/s ... slow flush"). Daca il depasim, bucla se blocheaza si apare crash-ul.
     Dupa fiecare cadru asteptam cat ar dura sa-l trimitem la ~55% din buget si cel putin cat a durat desenul
     (max ~50% din timp ocupat). Saltul peste randare e sigur: cadrul urmator compara cu ultimul DESENAT. */
  var budgetCap=3000, nextAllowed=0, PACE={ paced:0, blocked:0, waitMs:0 }, OPMAX={}, LASTLONG=null;
  function opTime(name, ms){ if(!(OPMAX[name]>=ms)) OPMAX[name]=ms; if(engine.probeOp) engine.probeOp(name, ms); if(ms>400) LASTLONG={ name:name, ms:ms, at:Date.now() }; if(ms>300 && engine.lagEvent) engine.lagEvent('operatie lunga: '+name, ms); }
  var cr2=null, gpuTextOff='';
  /* fade-in la pornirea unui bord (fade.js) */
  var fade=FadeMod.create(function(m){ DBG(m); }), fadedFor=null;
  /* a doua conexiune la cluster-render: 8 straturi in plus, pentru texte pe GPU (aceeasi idee ca hud.js "conn") */
  function getClient2(){
    if(cr2) return cr2;
    try {
      cr2=new ClusterRender(ctx.spec.id+'_2', DEFAULT_PATH);
      fade.attach(cr2);
      cr2.on('error', function(e){ DBG('conexiunea 2 eroare: '+(e&&e.message||e)); });
      cr2.on('layer', function(ref, state, reason){ var s='c2:'+ref+':'+state+(reason?'('+reason+')':''); LAYER_EV.push(s); if(LAYER_EV.length>8) LAYER_EV.shift(); if(state!=='shown') DBG('strat '+s); if(gpu) gpu.event(ref, state, reason, 1); });
      cr2.on('refused', function(op, ref, reason){ var s='c2 '+op+' '+ref+': '+reason; REFUSED.push(s); if(REFUSED.length>4) REFUSED.shift(); DBG('REFUZAT '+s); if(gpu) gpu.refused(ref, reason, 1); });
      cr2.on('disconnected', function(){ DBG('conexiunea 2 deconectata'); });
      cr2.connect();
    } catch(e){ DBG('conexiunea 2: '+(e&&e.message||e)); cr2=null; }
    return cr2;
  }
  function gpuTextWanted(){ try { return !safeLvl() && !gpuTextOff && !!FontsMod && (ctx.settings && ctx.settings.get && ctx.settings.get('gpu_text'))!=='off'; } catch(e){ return false; } }
  function gpuWanted(){ try { return !safeLvl() && !!GpuLayers && !!curQuant && !gpuOff && (ctx.settings && ctx.settings.get && ctx.settings.get('gpu'))!=='off'; } catch(e){ return false; } }
  function gpuReset(){ if(gpu){ try { gpu.drop(); } catch(e){} } gpu=null; gpuTried=false; }
  /* semnalele pregatite o data si refolosite de bucla principala si de placa video (inainte: de ~50 ori pe secunda) */
  var sigC=null, sigAt=0;
  function liveSig(){ var now=Date.now(); if(!sigC || now-sigAt>=45){ sigC=buildSig(car ? car.data() : { demo:false }); sigAt=now; } return sigC; }
  engine.resetFrame = function(){ SW.abort('bord reincarcat'); sigAt=0; gpuReset(); incrState=newIncr(); lastKey=''; fullIn=0; engine.sentFull=false; engine.prepAt=Date.now(); };  // forteaza cadru complet urmator

  /* O SINGURA randare: ia ultimele date (live sau demo) si le deseneaza pe cluster. */
  function renderNow(){
    if(!layer || !cr || !cr.ready) return;
    try {
      if(!engine.curDesign){
        fadedFor=null;
        showLayer(false);   // OFF: layer ascuns -> cluster din fabrica 100% (BC, meniuri, treapta)
        engine.resetFrame();
        return;
      }
      if(engine.warming){ ST.skips++; return; }   // imaginile inca se decodeaza (asincron) -> nu blocam bucla
      if(fadedFor!==engine.curDesign.id){ fadedFor=engine.curDesign.id; fade.arm(); }   // bord nou: ASCUNS cat se incarca, mereu (setarea "Opening animation" decide doar fade sau instant)
      else if(fade.waiting() && incrState.ready && !incrState._firstPush && engine.sentFull && baseShownAt && !engine.widgetPending && !SW.busy()
              && (!gpu || gpu.failed || (gpu.live && gpu.shownCount()>=gpu.pieces.length))) fade.go(!!(ctx.settings && ctx.settings.get && ctx.settings.get('opening_anim')==='off'));   // afisam abia cand TOT e incarcat si confirmat de renderer
      showLayer(true);
      engine.curDesign._stripTop = stripTopCur;   // banda de jos BMW libera (ascunde cutia neagra pe M/G22)
      ccApply();
      var sig=liveSig();
      // PREGATIRE PE BUCATI (anti-crash watchdog): compunerea completa a bordului (~2s) ar bloca bucla.
      // O facem in pasi de ~90ms; pana e gata nu trimitem nimic (bucla respira -> watchdog multumit).
      if(incrState.staticCache && !incrState.ready){
        if(!gpuTried && cr.ready){ gpuTried=true;
          if(gpuWanted()){
            try { gpu=GpuLayers.create(R, engine.curDesign, { cv:cv, log:function(m){ DBG(m); },
                    onFail:function(why){ gpuOff=why; gpu=null; engine.resetFrame(); gpuRetryLater(why); },
                    text:gpuTextWanted(), fonts:FontsMod, getClient:function(i){ return i===1 ? getClient2() : cr; },
                    onPopFail:function(why){ DBG('popup fara fade: '+why); lastKey=''; },
                    onShiftFail:function(why){ DBG('shift lights GPU oprit, raman pe CPU: '+why); gpu=null; engine.resetFrame(); },
                    onTextFail:function(why){ gpuTextOff=why; DBG('text GPU oprit, textele revin pe CPU: '+why); gpu=null; engine.resetFrame(); } }); }
            catch(e){ DBG('gpu create: '+(e&&e.message||e)); gpu=null; gpuOff='creare: '+(e&&e.message||e); gpuRetryLater(gpuOff); }
            if(gpu){ incrState.hide=gpu.hide; incrState.onStatic=gpu.onStatic; DBG('gpu: '+gpu.pieces.length+' piese pe GPU'); }
          }
        }
        if(gpu && !gpu.step(Date.now()+25)){ ST.skips++; return; }   // sursele pieselor, cate una pe pas
        var pdone=false;
        var tPrep=Date.now();
        try { pdone = R.prepareIncremental(cv, engine.curDesign, sig, incrState, 25); }
        catch(e){ DBG('prep: '+(e&&e.message||e)); gpuReset(); gpuTried=true; incrState=newIncr(); incrState.staticCache=false; incrState._firstPush=false; }
        opTime('pregatire', Date.now()-tPrep);
        if(!pdone){ ST.skips++; return; }   // inca se pregateste
        // gata: cadrul initial e in cv, cade mai jos in renderIncremental (_firstPush) si se trimite
      }
      if(SW.busy()){ SW.tick(cr.blocked); if(SW.stage()==='load'){ ST.skips++; return; } }   // cat e widgetul nou pe drum nu mai trimitem altceva
      var key=sigKey(sig);
      if(key===lastKey && incrState.ready && !incrState._firstPush){ ST.skips++; return; }   // sig (cuantizat) neschimbat -> nimic de facut
      var t0=Date.now();
      if(!incrState._firstPush){
        if(cr.blocked){ PACE.blocked++; ST.skips++; return; }                 // socketul e plin -> nu adunam coada
        if(t0<nextAllowed && !engine.widgetPending){ PACE.paced++; ST.skips++; return; }   // inca platim cadrul anterior (schimbarea de widget nu asteapta)
      }
      // RANDARE INCREMENTALA: recompune DOAR regiunile straturilor schimbate. Pe borduri cu
      // imagini statice mari (fundaluri 1930x724) castigul e urias: nu le mai redesenam integral
      // la fiecare cadru, doar in zona acelor/numerelor care se misca. cv.d ramane compozit corect.
      // Cutia neagra: motorul lasa banda de jos a BMW libera (design._stripTop) -> fara patrat pe M/G22.
      var res;
      try { res = R.renderIncremental(cv, engine.curDesign, sig, incrState); }
      catch(e){ DBG('incr: '+(e&&e.message||e)); try{ R.render(cv, engine.curDesign, sig); }catch(_){}; res={ full:true, rects:null }; gpuReset(); incrState=newIncr(); }
      var tRender=Date.now()-t0;                     // timp RANDARE (CPU)
      opTime('randare', tRender);
      if(tRender>800){ DBG('RANDARE LENTA '+tRender+'ms (full='+(!!res.full)+' bg='+(incrState.bg?'DA':'nu')+')'); }   // ca sa vedem ce cadru blocheaza
      var src=Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
      var tp=Date.now(), nbytes=0;
      var rate=Math.max(500, budgetCap)*1024*0.55/1000;                       // octeti/ms permisi
      if(!res.full && hideSwap(src, res.rects, rate)){ lastKey=key; ST.frames++; ST.sumMs+=tRender; return; }
      if(res.full){                                 // primul cadru / bord nou -> trimite tot
        cr.pixels(layer, null, src); fullIn=900; ST.fulls++; engine.sentFull=true; nbytes=src.length;
      } else if(!(gpu&&gpu.live) && --fullIn<=0){    // resync periodic rar (doar calea veche; un cadru de 5.5MB = sacadare)
        cr.pixels(layer, null, src); fullIn=900; ST.fulls++; engine.sentFull=true; nbytes=src.length;
      } else if(res.rects && res.rects.length){     // doar regiunile schimbate
        var pk=packRects(src, res.rects); cr.pixels(layer, res.rects, pk); ST.parts++;
        nbytes=pk.length; ST.rectSum+=res.rects.length;
        for(var ri=0; ri<res.rects.length; ri++) ST.dirtySum += res.rects[ri].w*res.rects[ri].h;
      } else { ST.skips++; }                         // schimbare de sig dar niciun strat vizibil afectat
      var tPush=Date.now()-tp;
      opTime('trimitere', tPush);
      // baza (fara ace) a plecat -> urcam piesele GPU deasupra ei
      if(gpu && !gpu.live && !gpu.failed && res.full){
        var tUp=Date.now();
        try { gpu.upload(cr, liveSig); }
        catch(e){ if(gpu) gpu.fail('upload: '+(e&&e.message||e)); }   // altfel s-ar reincerca la nesfarsit
        opTime('urcare_gpu', Date.now()-tUp);
        if(hiddenMode() && engine.widgetCount()) CURTAIN.warm();
      }
      lastKey=key;
      SW.sent(nbytes, rate);                        // nimic daca nu e in curs o schimbare de widget
      var wait=Math.max(nbytes/rate, (tRender+tPush));
      nextAllowed=Date.now()+wait; PACE.waitMs+=wait;
      if(engine.widgetPending && !SW.busy()) widgetShown(nbytes>100000 ? Math.min(3000, Math.round(nbytes/rate)+150) : 0);
      ST.frames++; ST.sumMs+=tRender; if(tRender>ST.maxMs) ST.maxMs=tRender;
      ST.pushMs+=tPush; if(tPush>ST.pushMax) ST.pushMax=tPush; ST.bytes+=nbytes;
    } catch(e){ engine.renderErr={ msg:String(e&&e.message||e), at:Date.now() }; DBG('render: '+engine.renderErr.msg); log.warn('render: '+engine.renderErr.msg); engine.resetFrame(); }
  }
  /* FPS din setari (5/10/15/20/25). Masina PARCATA nu trimite sample-uri noi, deci
     fara un timer propriu bordul ar ingheta pe primul cadru. Timer-ul il tine viu,
     exact ca bucla din configurator. */
  function fpsVal(){
    var n = parseInt((ctx.settings && ctx.settings.get('fps')) || '15', 10);
    if(!(n>=1 && n<=60)) n = 15;
    if(safeLvl()>=2) n = Math.min(n, 5);
    return n;
  }
  /* BUCLA AUTO-RITMATA (nu setInterval): asteptam `interval` DUPA ce randarea s-a terminat, nu la
     fiecare `interval` fix. Pe MGU o randare poate dura 100-700ms; cu setInterval apelurile se
     ingramadeau (pile-up) si saturau bucla de evenimente -> "0 FPS" / blocaje / crash. Asa, dupa
     fiecare cadru lasam o pauza garantata in care bucla respira (date masina, retea, GC). */
  function applyFps(){
    var f = fpsVal();
    if(f===curFps && renderTimer) return;
    curFps = f;
    if(renderTimer){ clearTimeout(renderTimer); renderTimer=null; }
    var interval = Math.max(1, Math.round(1000/f));
    (function loop(){
      try { renderNow(); } catch(e){ try{ log.warn('loop: '+(e&&e.message||e)); }catch(_){}; }
      /* cat se incarca un bord: pauza foarte scurta intre bucati (bucla respira, dar incarcarea nu mai e legata de FPS) */
      var wait = (gpu && gpu.live && !engine.widgetPending) ? Math.max(interval, 100) : interval;
      renderTimer = setTimeout(loop, (engine.preparing && engine.preparing()) ? 2 : wait);
    })();
    DBG('FPS = ' + f + ' (bucla auto-ritmata)');
  }
  /* ---- WIDGETURI ----  grupurile bifate "ESTE WIDGET" in Configurator se schimba pe rand. Schimbarea = doar un numar
     (engine.widgetIdx) -> motorul ascunde grupul vechi si il arata pe cel nou; ce e ascuns nu se randeaza. */
  engine.widgetCount = function(){ try { return engine.curDesign ? R.widgetInfo(engine.curDesign).length : 0; } catch(e){ return 0; } };
  engine.nextWidget = function(why){
    widgetSync();
    var n=engine.widgetCount(); if(n<1){ DBG('widget: bordul curent nu are widgeturi'); return false; }
    if(SW.busy() || (layer && !engine.sentFull)){ SW.refusedPress(why); return false; }   // unul se incarca deja
    engine.widgetIdx=R.widgetNextIdx(engine.curDesign, engine.widgetIdx);   // 0 = fara widget, apoi 1..n, apoi iar fara
    engine.widgetChanged=Date.now(); engine.widgetPresses=(engine.widgetPresses||0)+1;
    sigAt=0; engine.notifUntil=0; engine.notifFrom=0; engine.widgetPending=Date.now();   // notificarea porneste abia dupa ce widgetul a plecat spre ecran
    DBG('widget -> '+(engine.widgetIdx?engine.widgetIdx+'/'+n:'fara widget')+' ('+(why||'?')+')');
    if(hiddenMode()) CURTAIN.warm();
    if(layer && cr && cr.ready) SW.start(engine.widgetIdx?engine.widgetIdx+'/'+n:'fara widget', why); else widgetMap();
    return true;
  };
  /* harta Waze dintr-un widget: se gazduieste doar cat widgetul e vizibil. Reasertam si dupa 2s/6s daca harta nu a aparut. */
  function widgetMap(){
    try { rehostMap(); } catch(e){}
    [2000,6000].forEach(function(ms){ var tt=setTimeout(function(){ try { if(waze && !waze.up) rehostMap(true); } catch(e){} }, ms); if(tt.unref) tt.unref(); });
  }
  var wTimer=null;
  function applyWidgetAuto(){
    try { if(wTimer){ clearInterval(wTimer); wTimer=null; } } catch(e){}
    var s=parseInt((ctx.settings&&ctx.settings.get&&ctx.settings.get('widget_auto'))||'0',10)||0;
    if(s>0){ wTimer=setInterval(function(){ engine.nextWidget('auto '+s+'s'); }, s*1000); if(wTimer.unref) wTimer.unref(); }
  }
  applyWidgetAuto();
  /* butonul BC de pe maneta: cautam in catalogul SOME/IP al unitatii semnale cu nume de buton si le scriem in raport,
     ca sa-l putem lega (engine.onBcButton). Nimic nu se citeste de acolo in afara de nume. */
  /* DIAGNOSTIC CATALOG SOME/IP (doar cand setarea "Scaneaza headunit" e pornita). Citirea JSON + parcurgerea pe bucati de ~6 ms: inainte
     parcurgerea facea o singura bucata de 3,3 s (blocaj "din afara randarii") -> platforma omora aplicatia la fiecare pornire. */
  engine.bcCandidates=[]; engine.gearCandidates=[]; engine.hibCandidates=[]; engine.catInfo='catalog: oprit (porneste "Scaneaza headunit" ca sa-l citesti)';
  var CATF='/etc/oap/someip/someip-interfaces.json';
  function catalogDiag(done){
    if(!fs.existsSync(CATF)){ engine.catInfo='catalog SOME/IP negasit'; SCAN.par.push('catalog negasit'); return done&&done(); }
    var cat=JSON.parse(fs.readFileSync(CATF,'utf8'));
    var reBC=/steer|lenkrad|wheel|\bmfl\b|multifunc|stalk|indicator|blink|hebel|lever|bordcomp|\bobc\b|\bbc[A-Z_]|trip|kombi|cluster|scroll|taste|button|paddle/i,
        reG=/gearbox|getriebe|transmission|gearshift|shiftprog|sportprog|manualmode|manuell|tipptronic|tiptronic|driveprog|gearselect|gearlever|wahlhebel|schalt|gearprogram|gearmode/i,
        noise=/DtcEnum|ErrorMemory|Roof|Window|Seat|Mirror|Harman|harman|datatypes\.com\./,
        reH=/hybrid|\bhv[A-Z_ ]|hvbatt|batt|stateofcharge|\bsoc\b|chargelevel|chargestate|charging|ladezustand|ladung|ladestand|elektr|electric|\bev[A-Z_]|ereichweite|reichweite|rangeelec|phev|akku|traction|ecopro|ebox|kwh/i,
        rePar=/consum|verbrauch|fuel|kraftstoff|range|reichweite|trip|energy|energie|odometer|kilometer|mileage|average|durchschnitt|tire|reifen|pressure|door|tuer|lamp|light|licht|outsidetemp|oil|speed|rpm|torque|power|batt|charge|climate|park|lane|cruise|navigation|route|\beta\b|exterior|vehiclestate|statusnew/i;
    var seenH={}, seenB={}, seenG={}, seenP={}, flat=[], par=[], n=0, top=Object.keys(cat);
    engine.catInfo='catalog: chei de sus='+top.slice(0,8).join(',')+' ('+top.length+')';
    function sh(p){ return p.length>105?'..'+p.slice(-103):p; }
    var stack=[{ o:cat, keys:Object.keys(cat), i:0, path:'', d:0 }];
    function finish(){
      SCAN.catN=n; SCAN.par=par.slice(0,400);
      try { fs.writeFileSync('/tmp/bmwcodari_catalog.txt', flat.join('\n')+'\n'); } catch(e){ SCAN.err='scriere catalog: '+(e&&e.message||e); }
      DBG('catalog SOME/IP: '+engine.bcCandidates.length+' BC / '+engine.gearCandidates.length+' cutie');
      engine.bcCandidates.forEach(function(c){ diagAdd('BC candidat: '+c); }); engine.gearCandidates.forEach(function(c){ diagAdd('CUTIE candidat: '+c); }); engine.hibCandidates.forEach(function(c){ diagAdd('HIB candidat: '+c); });
      diagAdd('CATALOG: '+n+' noduri, '+par.length+' parametri cu nume utile');
      if(done) done();
    }
    function step(){
      var end=Date.now()+6;
      try {
        while(Date.now()<end){
          var fr=stack[stack.length-1]; if(!fr) return finish();
          if(fr.i>=fr.keys.length){ stack.pop(); continue; }
          var k=fr.keys[fr.i++], v=fr.o[k], p2=fr.path?fr.path+'.'+k:k, s3=p2.split('.').slice(-3).join('.'); n++;
          if(fr.d<=6 && !noise.test(p2)){
            if(reH.test(k) && !seenH[s3] && engine.hibCandidates.length<45){ seenH[s3]=1; engine.hibCandidates.push(sh(p2)); }
            if(reG.test(k) && !seenG[s3] && engine.gearCandidates.length<40){ seenG[s3]=1; engine.gearCandidates.push(sh(p2)); }
            else if(reBC.test(k) && !seenB[s3] && engine.bcCandidates.length<40){ seenB[s3]=1; engine.bcCandidates.push(sh(p2)); }
          }
          if(fr.d>=2 && rePar.test(k) && !seenP[s3]){ seenP[s3]=1; par.push(s3); }
          if(v && typeof v==='object'){ if(fr.d>=2 && flat.length<70000) flat.push(p2); if(fr.d<7 && n<70000) stack.push({ o:v, keys:Object.keys(v), i:0, path:p2, d:fr.d+1 }); }
          else if(flat.length<70000) flat.push(p2+'='+String(v).slice(0,60));
          if(n>=70000){ stack.length=0; }
        }
      } catch(e){ engine.catInfo='catalog eroare: '+(e&&e.message||e); return done&&done(); }
      setTimeout(step, 8);
    }
    setTimeout(step, 0);
  }
  var HUF='/tmp/bmwcodari_hu.json';   // rezultatele raman si dupa o repornire a aplicatiei
  function huSave(){ try { fs.writeFileSync(HUF, JSON.stringify({ state:SCAN.state, dirs:SCAN.dirs, files:SCAN.files, ms:SCAN.ms, ext:SCAN.ext, hits:SCAN.hits.slice(0,300), big:SCAN.big, tops:SCAN.tops, apps:SCAN.apps, par:SCAN.par, catInfo:engine.catInfo, bc:engine.bcCandidates, gear:engine.gearCandidates, hib:engine.hibCandidates })); engine.huSavedAt=Date.now(); } catch(e){ diagAdd('scan salvare: '+(e&&e.message||e)); } }
  try { var old=JSON.parse(fs.readFileSync(HUF,'utf8'));
    ['state','dirs','files','ms','ext','hits','big','tops','apps','par'].forEach(function(k){ if(old[k]!=null) SCAN[k]=old[k]; });
    engine.catInfo=old.catInfo||engine.catInfo; engine.bcCandidates=old.bc||[]; engine.gearCandidates=old.gear||[]; engine.hibCandidates=old.hib||[]; } catch(e){}
  engine.startScan=function(){
    if(SCAN.state==='ruleaza') return false;
    SCAN.state='ruleaza'; SCAN.err=''; SCAN.dirs=0; SCAN.files=0; SCAN.par=[]; SCAN.hits=[]; SCAN.big=[]; SCAN.tops=[]; SCAN.apps=[];
    engine.bcCandidates=[]; engine.gearCandidates=[]; engine.hibCandidates=[]; engine.huPage=0;
    var go=function(){ try { scanHeadunit(huSave); } catch(e){ SCAN.state='eroare'; SCAN.err='scan: '+(e&&e.message||e); } };
    setTimeout(function(){ try { catalogDiag(go); } catch(e){ SCAN.err='catalog: '+(e&&e.message||e); go(); } }, 300);   // intai apare "ruleaza" pe ecran
    return true;
  };
  /* datele din headunit, pe sectiuni, pentru ecranul HEADUNIT. Un rand = text sau [stanga, dreapta] */
  engine.huLines=function(sec){
    var L=[], cut=function(p){ return p.length>100?'..'+p.slice(-98):p; };
    var size=function(n){ return n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB'; };
    var wrap=function(t){ var w=String(t).split(' '), cur='   '; w.forEach(function(x){ if(cur.length+x.length>100 && cur.trim()){ L.push(cur); cur='   '; } cur+=x+' '; }); if(cur.trim()) L.push(cur); };
    if(SCAN.state==='oprit') return ['Nu s-a scanat inca.','Apasa SCANEAZA. Dureaza cateva minute si doar citeste, nu modifica nimic.','Pune bordul pe OFF cat scaneaza.'];
    var all=SCAN.hits.concat(SCAN.big), seen={}, files=all.filter(function(h){ if(seen[h.p]) return false; seen[h.p]=1; return true; }).sort(function(a,b){ return b.size-a.size; });
    var scenes=files.filter(function(h){ return /\.(ramses|ramres)$/i.test(h.p); }), imgs=files.filter(function(h){ return /\.(png|svg|jpe?g|webp)$/i.test(h.p); });
    if(sec==='rez'){
      L.push('=== SCANARE: '+SCAN.state+(SCAN.ms&&SCAN.state!=='ruleaza'?'  in '+Math.round(SCAN.ms/1000)+'s':''));
      L.push(['dosare citite', String(SCAN.dirs)], ['fisiere gasite', String(SCAN.files)], ['scene 3D (masina, ceasuri)', String(scenes.length)], ['imagini interesante', String(imgs.length)], ['parametri utili in catalog', String(goodPar().length)]);
      L.push('=== TIPURI DE FISIERE');
      Object.keys(SCAN.ext).sort(function(a,b){ return SCAN.ext[b]-SCAN.ext[a]; }).slice(0,12).forEach(function(k){ L.push(['.'+k, String(SCAN.ext[k])]); });
      L.push('=== CATALOG SEMNALE'); wrap(engine.catInfo||'-');
      if(SCAN.err) L.push('!!! '+SCAN.err);
    } else if(sec==='gfx'){
      L.push('=== SCENE 3D  ('+scenes.length+')'); scenes.slice(0,60).forEach(function(h){ L.push(size(h.size)+'   '+cut(h.p)); });
      L.push('=== IMAGINI  ('+imgs.length+')'); imgs.slice(0,90).forEach(function(h){ L.push(size(h.size)+'   '+cut(h.p)); });
    } else if(sec==='apps'){
      SCAN.apps.forEach(function(t){ var i=t.indexOf(': '); L.push('=== APLICATII in '+t.slice(0,i)); wrap(t.slice(i+2)); });
      SCAN.tops.forEach(function(t){ var i=t.indexOf(': '); L.push('=== DOSAR '+t.slice(0,i)); wrap(t.slice(i+2)); });
    } else if(sec==='par'){
      var gp=goodPar(); L.push('=== PARAMETRI UTILI ('+gp.length+')');
      for(var i=0;i<gp.length;i+=2) L.push([gp[i].slice(-70), (gp[i+1]||'').slice(-70)]);
    } else {
      [['CUTIE DE VITEZE',engine.gearCandidates],['BUTOANE / BC',engine.bcCandidates],['HIBRID / BATERIE',engine.hibCandidates]].forEach(function(g){ L.push('=== '+g[0]+' ('+(g[1]||[]).length+')'); (g[1]||[]).forEach(function(x){ L.push(cut(x)); }); });
    }
    if(Flight) L=L.map(function(l){ return typeof l==='string'?Flight.mask(l):[Flight.mask(l[0]),Flight.mask(l[1])]; });
    return L;
  };
  engine.huState=function(){ return SCAN.state+(SCAN.state==='ruleaza'?'  ('+SCAN.dirs+' dosare, '+SCAN.files+' fisiere)':''); };
  setTimeout(function(){ try { if(SCAN.state==='oprit' && ctx.settings && ctx.settings.get && ctx.settings.get('scan_hu')==='on') engine.startScan(); } catch(e){ diagAdd('scan: '+(e&&e.message||e)); } }, 60000);
  try { if(ctx.settings && ctx.settings.onChange) ctx.settings.onChange(function(k){
    if(/^unit_(speed|temp|power|dist)$/.test(k)) engine.resetFrame();
    if(k==='widget_next') engine.nextWidget('setari');
    if(k==='scan_hu' && ctx.settings.get('scan_hu')==='on') engine.startScan();
    if(k==='widget_auto') applyWidgetAuto();
    if(k==='waze_fps'){ wazeHeld=0; try { rehostMap(); } catch(e){} }
    if(k==='fps') applyFps();
    if(k==='speed_rate'){ SPD.t=0; engine.resetFrame(); }
    if(k==='banda_jos'){ stripTopCur = keepStripOn() ? STRIP_TOP : null; engine.resetFrame(); }
    if(k==='netezire'){ curQuant = quantOn() ? QUANT_FLUID : null; engine.resetFrame(); }
    if(k==='gpu'){ gpuOff=''; engine.resetFrame(); }
    if(k==='shift_start'||k==='shift_stop') shiftClamp(k);
    if(k==='rezervor'||k==='hp'||k==='nm'||k==='vehicle_traction'){ engine.resetFrame(); }   // max-uri schimbate -> redeseneaza
  }); } catch(e){}
  /* stop trebuie sa fie peste start: cand muti unul peste celalalt, il impingem pe celalalt */
  function shiftClamp(k){ try { var st=ctx.settings, a=+st.get('shift_start')||5000, b=+st.get('shift_stop')||6000; if(b>=a+100) return;
    if(k==='shift_start'){ if(a>6900) st.set('shift_start',6900); else st.set('shift_stop',a+100); } else { if(b<1100) st.set('shift_stop',1100); else st.set('shift_start',b-100); } } catch(e){} }
  engine.renderNow = renderNow;   // pentru teste/diagnostic
  engine.resetPace = function(){ nextAllowed=0; };   // teste: cadru imediat dupa altul
  engine.preparing = function(){ return !!(engine.curDesign && incrState.staticCache && !incrState.ready); };
  engine.gpuState = function(){ return { gpu:gpu, off:gpuOff }; };

  /* MASURATORI: intarzierea buclei de evenimente (cat de blocat e procesul) si cat de des vin datele din masina */
  var LAG={ max:0, sum:0, n:0 }, CARRATE={ rpm:0, spd:0, lastRpm:null, lastSpd:null, since:Date.now() };
  var lagAt=Date.now(), bbN=0, memC=null, memAt=0;
  function memNow(){ var now=Date.now(); if(!memC || now-memAt>=900){ memC=Flight?Flight.memInfo():{}; memAt=now; } return memC; }
  /* ISTORIC pe secunda (ultimele 45 s): ce facea masina (rpm, viteza) si ce a facut aplicatia (cadre, KB, blocaj) in acelasi timp
     -> se vede direct daca lagul apare la accelerare si ce il produce */
  var HIST=[], HS={ at:Date.now(), lagMax:0, fr:0, kb:0, rms:0, rn:0, pz:0, bl:0, gm:0, prev:null }, BLK=[];
  var CRASHF=SEL+'.crash', CRASHPAGE=null, selAt=Date.now(), rssPeak=0;
  try { CRASHPAGE=JSON.parse(fs.readFileSync(CRASHF,'utf8')); } catch(e){}
  var PM=null; try { PM=Flight?Flight.postmortem(PREVBB, PREVEV, CRASHNOTE, PREVCG):null; } catch(e){ DBG('postmortem: '+(e&&e.message||e)); }
  if(PM){
    CRASHPAGE={ at:new Date().toISOString().slice(0,19), lines:PM };
    var saveCrash=function(){ try { fs.writeFileSync(CRASHF, JSON.stringify(CRASHPAGE)); } catch(e){} };
    saveCrash();
    var jt=setTimeout(function(){ Flight.journal(function(j){ CRASHPAGE.lines=CRASHPAGE.lines.concat(j); saveCrash(); engine.crashVer=(engine.crashVer||0)+1; }); }, 4000); if(jt.unref) jt.unref();
  }
  engine.logMode=CRASHNOTE?'crash':'live';   // moduri: live / lag / crash / data (+ report)
  /* INREGISTRARE BUTOANE: START CITIRE -> apesi functia in masina -> STOP CITIRE. Trece prin recFeed fiecare semnal citit de
     aplicatie; raman doar campurile care s-au schimbat (cele rare, adica butoanele, primele). VIN-ul si diagnoza nu intra. */
  var REC={ on:false, at:0, stop:0, last:{}, base:{}, ch:{} };
  engine.recVer=0;
  function flat(v,pre,out){ if(v===null||typeof v!=='object'){ out[pre]=String(v).slice(0,24); return out; }
    Object.keys(v).slice(0,40).forEach(function(k){ flat(v[k], pre+'.'+k, out); }); return out; }
  function recFeed(key,v){
    REC.last[key]=v; if(!REC.on) return;
    var now=flat(v,key,{});
    Object.keys(now).forEach(function(k){
      var x=now[k], c=REC.ch[k], prev=c?c.now:REC.base[k];
      if(prev===undefined){ REC.base[k]=x; return; }
      if(prev!==x){ if(!c) c=REC.ch[k]={ first:prev, now:x, n:0, vals:[prev] }; c.now=x; c.n++; if(c.vals.length<6 && c.vals.indexOf(x)<0) c.vals.push(x); }
    });
  }
  engine.recTap=function(sig){
    if(!sig||!sig.watch) return sig;
    var t={}; for(var k in sig) t[k]=sig[k];
    t.watch=function(iface,inst,handlers,lg,opts){
      var h={}, short=String(iface).split('.').pop();
      if(short==='VIN'||short==='InternalTasu') return sig.watch(iface,inst,handlers,lg,opts);
      Object.keys(handlers||{}).forEach(function(f){ h[f]=function(v){ try { recFeed(short+'.'+f, v); } catch(e){} return handlers[f].apply(this, arguments); }; });
      return sig.watch(iface,inst,h,lg,opts);
    };
    return t;
  };
  engine.recording=function(){ return REC.on; };
  engine.recStart=function(){ REC.on=true; REC.at=Date.now(); REC.stop=0; REC.ch={}; REC.base={}; Object.keys(REC.last).forEach(function(k){ flat(REC.last[k],k,REC.base); }); engine.recVer++; };
  engine.recStop=function(){ REC.on=false; REC.stop=Date.now(); engine.recVer++; };
  engine.recLines=function(){
    if(!REC.at) return [];
    var keys=Object.keys(REC.ch).sort(function(a,b){ return REC.ch[a].n-REC.ch[b].n; });
    var sec=Math.round(((REC.on?Date.now():REC.stop)-REC.at)/1000);
    var L=['=== '+(REC.on?'CITESC ACUM':'ULTIMA CITIRE')+': '+sec+'s, '+keys.length+' campuri schimbate, '+Object.keys(REC.last).length+' semnale ascultate'];
    if(!keys.length) L.push(REC.on?'apasa acum functia in masina, apoi STOP CITIRE':'NIMIC nu s-a schimbat: functia nu trece prin semnalele pe care le citim');
    keys.forEach(function(k){ var c=REC.ch[k]; L.push((c.n>20?'(continuu) ':'>> ')+k+': '+c.first+' -> '+c.now+'  ('+c.n+'x) valori: '+c.vals.join(', ')); });
    return L;
  };
  /* CERCETAREA UNITATII (car_probe: cauta prin mii de foldere pana la 90 s, citeste procese, lista de semnale, test de viteza) rula
     singura la fiecare pornire, pe un procesor deja la 100%. Acum porneste doar cand deschizi CITIRE DATE (o data). */
  var probed=false;
  function probeCar(){ if(probed || !CarProbe) return; probed=true; try { CarProbe.run({ renderer: cr && cr.backend ? { backend:cr.backend, targets:cr.targets } : null, carPhoto: CARPHOTO_F }); } catch(e){ DBG('car_probe: '+(e&&e.message||e)); } }
  engine.dataLines=function(){
    var d=engine.curDesign, L=['=== CHECK CONTROL (notificari)'];
    L.push('stare: '+(CC.on?'MESAJ ACTIV':'fara mesaj')+' | citiri primite: '+CC.n+(CC.at?' (ultima acum '+Math.round((Date.now()-CC.at)/1000)+'s)':' (niciuna: semnalul nu a venit)')+' | brut: '+(CC.raw==null?'-':String(CC.raw).slice(0,60)));
    L.push('bord: '+(d?(d.name||d.id):'OFF')+' | decupaje "doar la notificare": '+ccHoles().length+' | decupaj aplicat acum: '+(CC.shown?'da':'nu'));
    if(!CC.log.length) L.push('niciun eveniment inca (apare cand vine un mesaj Check Control)');
    CC.log.forEach(function(x){ L.push(x); });
    return L;
  };
  engine.crashLines=function(){ return CRASHPAGE ? ['=== ULTIMA OPRIRE CU BORD ACTIV (vazuta la '+CRASHPAGE.at.slice(11)+')'].concat(CRASHPAGE.lines) : ['=== Nu am inregistrat nicio cadere pana acum.']; };
  engine.liveLines=function(){
    var now=Date.now(), mu=process.memoryUsage(), d=null; try { d=car?car.data():null; } catch(e){}
    var rss=Math.round(mu.rss/1048576); if(rss>rssPeak) rssPeak=rss;
    var last=HIST.slice(-30), lagMax=0; last.forEach(function(h){ if(h.lag>lagMax) lagMax=h.lag; }); var h=HIST[HIST.length-1]||{};
    var L=['=== LIVE '+new Date(now).toISOString().slice(11,19)+'  v'+VER+(engine.liveFrozen?'  (INGHETAT)':'')];
    L.push('bord='+(engine.curDesign?(engine.curDesign.name||engine.curDesign.id)+' de '+Math.round((now-selAt)/1000)+'s':'OFF')+' | mod sigur='+safeLvl()+' | GPU='+(gpu?(gpu.live?'live '+gpu.shownCount()+'/'+gpu.pieces.length:'pregatire'):'oprit'+(gpuOff?' ('+String(gpuOff).slice(0,40)+')':'')));
    L.push('memorie: '+rss+'MB (varf '+rssPeak+') pixeli='+Math.round((mu.external||0)/1048576)+'MB heap='+Math.round(mu.heapUsed/1048576)+'MB gc='+(GC?'da':'NU'));
    if(Flight){ L.push(Flight.memText()); try { L=L.concat(Flight.cgDetail()); } catch(e){} }
    engine.torqueLines().forEach(function(x){ L.push(x); });
    var tq=(d&&!d.demo&&TQ.nm!=null)?TQ.nm:((d&&typeof d.torque==='number')?d.torque:null), pkw=tq==null?null:Math.max(0,tq*(d.rpm||0)/9549);
    L.push('putere: cuplu la arbore='+(tq==null?'-':Math.round(tq))+'Nm -> '+(pkw==null?'-':Math.round(pkw*1.35962)+'hp / '+Math.round(pkw)+'kw')+' | afisaj sport BMW: putere='+(ext.sportP==null?'-':ext.sportP)+'% cuplu='+(ext.sportT==null?'-':ext.sportT)+'%');
    L.push(engine.motorText());
    L.push(engine.batteryText());
    engine.tyreLines().forEach(function(l){ L.push(l); });
    L.push('masina: rpm='+(d?Math.round(d.rpm||0):'-')+' viteza='+(d?Math.round(d.speed||0):'-')+' mod='+driveIdxNow()+' treapta='+(d?(d.stage||'')+(d.gear||''):'-')+' | lag='+(h.lag||0)+'ms (max 30s '+lagMax+') cpu='+(h.cpu||0)+'%');
    BB.slice(-3).forEach(function(x){ L.push(x); });
    EV.slice(-3).forEach(function(x){ L.push('ev '+x); });
    return L;
  };
  var gcAt=0, gcRss=0, pressAt=0;
  function histTick(now){
    if(probe) probe.tick();
    var cu=null; try { cu=process.cpuUsage(); } catch(e){}
    var cur={ fr:ST.fulls+ST.parts, by:ST.bytes, rs:ST.sumMs, rf:ST.frames, pz:PACE.paced, bl:PACE.blocked, gm:gpu?gpu.sent:0, tu:gpu?gpu.tickUs:0, tn:gpu?gpu.ticks:0, cp:cu?(cu.user+cu.system):0, at:now }, p=HS.prev||cur;
    function dl(k){ return cur[k]>=p[k]?cur[k]-p[k]:cur[k]; }
    var d=null; try { d=car?car.data():null; } catch(e){}
    HIST.push({ t:now, rpm:d?d.rpm:null, spd:d?d.speed:null, fr:dl('fr'), kb:Math.round(dl('by')/1024), rms:dl('rf')?Math.round(dl('rs')/dl('rf')):0, lag:HS.lagMax, cpu:(p.at&&cur.at>p.at&&cur.cp>=p.cp)?Math.round((cur.cp-p.cp)/1000/(cur.at-p.at)*100):0, tk:dl('tn')?Math.round(dl('tu')/dl('tn')):0, tn:dl('tn'), pz:dl('pz'), bl:dl('bl'), gm:dl('gm') });
    if(HIST.length>45) HIST.shift();
    try { tripTick(HIST[HIST.length-1], d); } catch(e){ DBG('drum: '+(e&&e.message||e)); }
    try { var mu=process.memoryUsage(), hh=HIST[HIST.length-1]||{};
      /* fara curatare fortata in mers: pe masina dura 0,2-1,3 s si era cauza principala a sacadelor. Doar cu masina oprita,
         daca memoria a crescut mult (cel mult o data la 2 minute), sau daca trece de 320 MB. */
      var rssMb=mu.rss/1048576, sta=!d || !(d.speed>1);
      if(GC && engine.curDesign && ((sta && now-gcAt>120000 && rssMb>gcRss+40) || (rssMb>320 && now-gcAt>60000))){ var g0=Date.now(); GC(); gcAt=now; if(probe) probe.op('curatare fortata', Date.now()-g0); if(trip) trip.cleanup(Date.now()-g0); mu=process.memoryUsage(); gcRss=mu.rss/1048576; }
      else if(!gcRss) gcRss=rssMb;
      BB.push(new Date(now).toISOString().slice(11,19)+' rss='+Math.round(mu.rss/1048576)+'MB heap='+Math.round(mu.heapUsed/1048576)+' ext='+Math.round((mu.external||0)/1048576)+'MB lag='+(hh.lag||0)+'ms cpu='+(hh.cpu||0)+'% bord='+(engine.curDesign?engine.curDesign.id:'OFF')+((engine.preparing&&engine.preparing())?' INCARCA':'')+(gpu?(gpu.live?' gpu=live '+gpu.shownCount()+'/'+gpu.pieces.length:' gpu=pregatire'):' gpu=nu')+' sigur='+safeLvl()+(GC?'':' FARA-GC')
        +(d?' rpm='+Math.round(d.rpm||0)+' v='+Math.round(d.speed||0):'')+' mod='+driveIdxNow()
        +(Flight?(function(){ var m=memNow(); return (m.limit!=null?' cg='+m.used+'/'+m.limit:'')+(m.free!=null?' liber='+m.free:''); })():''));
      if(BB.length>15) BB.shift(); if(++bbN%3===0 || (hh.lag||0)>250) fs.writeFileSync(BBF, BB.join('\n'));
      /* detaliu de memorie (ce proces/categorie umple cgroup-ul): din 30 in 30 s, sau din 15 in 15 daca e aproape plina. Citeste
         toate procesele si scrie un fisier cu memoria plina, deci costa; e cronometrat ("memorie detaliu" in pagina LAG). */
      var mNow=memNow();
      /* PRESIUNE: limita de memorie e comuna cu toate aplicatiile iDrive. La 998/1000MB platforma ne-a inchis ("shutdown requested by MainApp").
         Peste 94% cerem o curatare (maxim la 20 s; durata e cronometrata in pagina LAG), ca sa returnam ce se poate inainte sa fim inchisi. */
      if(GC && mNow.limit && mNow.used>=mNow.limit*0.94 && now-pressAt>20000){ pressAt=now; var gp=Date.now(); try { GC(); } catch(e){}
        mu=process.memoryUsage(); gcRss=mu.rss/1048576; evAdd('presiune memorie '+mNow.used+'/'+mNow.limit+' -> curatare, rss='+Math.round(gcRss)+'MB'); if(probe) probe.op('curatare presiune', Date.now()-gp); }
      if(Flight && bbN%((mNow.limit!=null && mNow.used!=null && mNow.used>=mNow.limit*0.85)?15:30)===0){
        var tCg=Date.now();
        try { fs.writeFileSync(CGF, JSON.stringify({ at:new Date(now).toISOString().slice(11,19), limit:mNow.used+'/'+mNow.limit, lines:Flight.cgDetail() })); } catch(e){}
        if(probe) probe.op('memorie detaliu', Date.now()-tCg); }
      } catch(e){}
    HS.prev=cur; HS.lagMax=0; HS.at=now;
  }
  /* STATUS: ce se intampla ACUM cu ceasurile (ecranul principal). level: off / busy / ok / warn / err */
  engine.status=function(){
    var now=Date.now(), age=now-selAt, d=engine.curDesign, nm=d?(d.name||d.id):'';
    function r(level,title,detail,pct){ return { level:level, title:title, detail:detail||'', pct:pct }; }
    if(!d) return CRASHNOTE ? r('warn','Ultima data aplicatia s-a oprit','Apasa aici pentru detalii') : r('off','Cluster din fabrica', engine.setupDone ? 'Alege un bord ca sa apara pe ceasuri' : 'Fa intai setarile de mai jos');
    if(engine.renderErr && now-engine.renderErr.at<15000) return r('err','Eroare la desenarea bordului', engine.renderErr.msg.slice(0,70));
    if(!cr || !cr.ready) return age>8000 ? r('err','Nu am legatura cu ceasurile','serviciul cluster-render nu raspunde') : r('busy','Ma conectez la ceasuri','');
    if(!layer) return r('err','Ceasurile au refuzat bordul', REFUSED[REFUSED.length-1]||'strat refuzat');
    var prep=engine.warming || engine.preparing() || !engine.sentFull, pAge=now-Math.max(engine.prepAt||0, selAt);
    if(prep){
      var n=(incrState.units&&incrState.units.length)||0, pct=n?Math.min(95,Math.round(90*(incrState._pi||0)/n)):5;
      return pAge>45000 ? r('err','Incarcarea dureaza prea mult', nm+' - blocat la '+pct+'%') : r('busy','Se incarca bordul '+pct+'%', nm, pct);
    }
    if(baseState!=='-' && baseState!=='shown' && !/^shown/.test(baseState) && age>8000) return r('err','Ceasurile nu afiseaza bordul','stare: '+baseState+(REFUSED.length?' | '+REFUSED[REFUSED.length-1]:''));
    if(safeLvl()) return r('warn','Pe ceasuri, in mod sigur '+safeLvl(), nm+' - dupa o oprire neasteptata');
    if(gpuOff) return r('warn','Pe ceasuri, fara placa video', String(gpuOff).slice(0,70));
    if(gpu && !gpu.live) return r('busy','Pornesc placa video', nm, 97);
    var mi=memNow();
    if(mi.limit && mi.used && mi.used>mi.limit*0.95) return r('warn','Pe ceasuri, dar memoria e plina','aplicatiile folosesc '+mi.used+' din '+mi.limit+' MB - scoate aplicatiile nefolosite');
    return r('ok','Bordul este pe ceasuri', nm);
  };
  /* pagina de eroare (de fotografiat) */
  engine.errorLines=function(){
    var s=engine.status(), L=['=== '+s.title, s.detail, 'v'+VER+'  '+new Date().toISOString().slice(11,19)+'  bord='+(engine.curDesign?(engine.curDesign.name||engine.curDesign.id):'OFF')+'  mod sigur='+safeLvl()];
    if(Flight) L.push(Flight.memText());
    if(CRASHNOTE) L.push(CRASHNOTE);
    if(REFUSED.length) L.push('refuzat: '+REFUSED.slice(-2).join(' ; '));
    L.push('=== ULTIMELE EVENIMENTE'); EV.slice(-7).forEach(function(x){ L.push(x); });
    return Flight?L.map(Flight.mask):L;
  };
  /* LAG: fiecare sacadare (bucla >250 ms sau o operatie >300 ms) cu ce se intampla atunci; raman salvate si dupa o oprire */
  var LAGF=(ctx.dataDir||'/tmp')+'/lag.json', LAGEV=[], lagSavedAt=0;
  try { LAGEV=(JSON.parse(fs.readFileSync(LAGF,'utf8'))||[]).slice(-14); LAGEV.forEach(function(x){ x.old=true; }); } catch(e){}
  engine.lagVer=0;
  var probe=LagProbe ? LagProbe({ cgroup:function(){ return memNow(); } }) : null;
  /* RAPORT DE DRUM (trip.js): aduna cat conduci; pozele se fac la final */
  var trip = Trip ? Trip((ctx.dataDir||'.')+'/trip.json') : null, stallWait=null, drawPrev={}, failPrev=null;
  engine.trip=trip;
  function onTop(L){ if(trip && L && L.length) trip.processes(L); engine.lagVer++; }
  function stallFlush(){
    var e=stallWait; stallWait=null; if(!e || !trip) return;
    trip.stall({ ms:e.ms, cause:e.why||e.what, speed:e.v, where:e.bord });
  }
  function tripTick(h, d){
    if(!trip) return;
    if(stallWait && Date.now()-stallWait.at>=1000) stallFlush();
    var draw={}, hot=incrState.hot||{}, k;
    for(k in hot) draw[k]=hot[k]>=(drawPrev[k]||0) ? hot[k]-(drawPrev[k]||0) : hot[k];
    drawPrev={}; for(k in hot) drawPrev[k]=hot[k];
    var mi=memNow(), load=probe?probe.load():{}, mu=process.memoryUsage(), fails=0;
    if(mi.fail!=null){ if(failPrev!=null && mi.fail>=failPrev) fails=mi.fail-failPrev; failPrev=mi.fail; }
    var fps=null; try { fps=ctx.settings.get('fps'); } catch(e){}
    if(!engine.curDesign) return;                        // fara bord ales nu are ce masura
    trip.sample({ speed:d?d.speed||0:0, cpu:h.cpu, lag:h.lag, kb:h.kb, frames:h.fr, renderMs:h.rms, paced:h.pz, blocked:h.bl, uni:h.gm, draw:draw,
      rss:mu.rss/1048576, heap:mu.heapUsed/1048576, sys:load.sys, swap:load.swap||0, free:mi.free, cgUsed:mi.used||0, cgLimit:mi.limit||0, fails:fails, fps:fps,
      pieces:gpu&&gpu.live ? gpu.pieces.length+': '+gpu.pieces.map(function(p){ return p.name; }).join(', ') : '' });
    if(probe) probe.topSample(onTop);
  }
  function lagEvent(what, ms){
    var now=Date.now(), last=LAGEV[LAGEV.length-1];
    if(last && !last.old && now-last.at<1000){ if(ms>last.ms){ last.ms=ms; last.what=what; if(probe){ var w2=probe.explain(ms); last.why=w2.tip; last.det=w2.det; } engine.lagVer++; } return; }
    var d=null; try { d=car?car.data():null; } catch(e){}
    var h=HIST[HIST.length-1]||{};
    LAGEV.push({ at:now, t:new Date(now).toISOString().slice(11,19), ms:ms, what:what, rpm:d?Math.round(d.rpm||0):0, v:d?Math.round(d.speed||0):0,
      bord:engine.curDesign?String(engine.curDesign.name||engine.curDesign.id).slice(0,22):'OFF', varsta:engine.curDesign?Math.round((now-selAt)/1000):0, mb:Math.round(process.memoryUsage().rss/1048576), cpu:h.cpu||0 });
    if(probe){ var w=probe.explain(ms), ev=LAGEV[LAGEV.length-1]; ev.why=w.tip; ev.det=w.det; probe.topSample(onTop); }
    stallFlush(); stallWait=LAGEV[LAGEV.length-1];
    if(LAGEV.length>14) LAGEV.shift(); engine.lagVer++;
    if(now-lagSavedAt>5000){ lagSavedAt=now; try { fs.writeFileSync(LAGF, JSON.stringify(LAGEV)); } catch(e){} }
  }
  engine.lagEvent=lagEvent;
  /* ce straturi deseneaza procesorul (cele de pe placa video nu apar aici) */
  var hotAt=Date.now(), hotPrev='';
  engine.hotLine=function(){
    var h=incrState.hot||{}, sec=Math.max(1,(Date.now()-hotAt)/1000);
    var k=Object.keys(h).sort(function(a,b){ return h[b]-h[a]; }).slice(0,5);
    var txt=k.length ? k.map(function(n){ return n+' '+(h[n]/sec).toFixed(1)+'/s'; }).join(', ') : (hotPrev||'nimic');
    if(sec>30){ incrState.hot={}; hotAt=Date.now(); hotPrev=txt; }
    return 'procesorul deseneaza: '+txt+' | pe placa video: '+(gpu&&gpu.live?gpu.pieces.length+' piese':'nimic');
  };
  engine.probeOp=function(n,ms){ if(probe) probe.op(n,ms); };
  engine.lagLines=function(){
    var L=['=== LAG: ultimele sacadari (ora UTC). Cea mai noua e sus.'];
    var last=HIST.slice(-30), mx=0; last.forEach(function(h){ if(h.lag>mx) mx=h.lag; }); var h=HIST[HIST.length-1]||{};
    L.push('acum: lag='+(h.lag||0)+'ms (max 30s '+mx+') cpu='+(h.cpu||0)+'% memorie='+Math.round(process.memoryUsage().rss/1048576)+'MB');
    if(probe) L=L.concat(probe.lines());
    L.push(engine.hotLine());
    if(!LAGEV.length) L.push('niciun lag inregistrat pana acum');
    LAGEV.slice().reverse().forEach(function(x){
      var cine=x.why ? x.why+(/^operatie/.test(x.what)?' ['+x.what+']':'') : x.what;
      L.push(x.t+(x.old?' (anterior)':'')+'  '+x.ms+'ms  '+cine+' | rpm '+x.rpm+' v '+x.v+' | '+x.bord+' '+x.varsta+'s');
      if(x.det) L.push('      '+x.det+' | aplicatie '+x.mb+'MB');
    });
    return L;
  };
  var lagT=setInterval(function(){
    var now=Date.now(), l=Math.max(0, now-lagAt-100); lagAt=now;
    LAG.n++; LAG.sum+=l; if(l>LAG.max) LAG.max=l;
    if(l>HS.lagMax) HS.lagMax=l;
    if(l>250){ lagEvent('blocaj: '+((LASTLONG&&now-LASTLONG.at<l+3000)?LASTLONG.name:'din afara randarii'), l); } if(l>250){ BLK.push({ t:now, ms:l, op:(LASTLONG&&now-LASTLONG.at<l+3000)?LASTLONG.name+' '+LASTLONG.ms:'-' }); if(BLK.length>12) BLK.shift(); }
    if(now-HS.at>=1000) histTick(now);
    try { var d=car?car.data():null; if(d){ if(d.rpm!==CARRATE.lastRpm){ CARRATE.rpm++; CARRATE.lastRpm=d.rpm; } if(d.speed!==CARRATE.lastSpd){ CARRATE.spd++; CARRATE.lastSpd=d.speed; } } } catch(e){}
    // baza e vizibila dar piesele GPU nu apar nici dupa 25s -> nu lasam bordul fara ace. Numaram de cand se VEDE baza:
    // pe masina baza poate sta zeci de secunde in "stalled/waiting", iar piesele urca dupa ea (verificarea de 6s de la
    // upload oprea GPU-ul pe nedrept si bordul cadea pe calea veche -> 1 fps + crash)
    if(gpu && gpu.live && baseShownAt && gpu.shownCount()<gpu.pieces.length && now-Math.max(baseShownAt, gpu.uploadedAt)>(gpu.unshown().every(function(p){ return p.text; })?10000:25000)){
      var un=gpu.unshown(), allText=un.every(function(p){ return p.text; });
      var why='straturi nearatate: '+gpu.shownCount()+'/'+gpu.pieces.length+' la 25s dupa baza';
      if(allText) gpu.failText(why); else gpu.fail(why);
    }
    if(l>1500) DBG('BLOCAJ bucla '+l+'ms'+(LASTLONG&&now-LASTLONG.at<l+3000?' (ultima operatie lunga: '+LASTLONG.name+' '+LASTLONG.ms+'ms)':' (nicio operatie masurata -> din afara randarii)'));
  }, 100);
  if(lagT.unref) lagT.unref();

  /* WAZE mai rar: cat scena noastra e pe "panel", cluster-render tine video-urile celorlalti (harta Waze) la others_fps cadre/s
     (0.8.0+; waze-on-cluster 0.12.0+ le si FACE in ritmul asta). Harta ascunsa -> 15 (mai jos nu coboara; de oprit nu se poate
     din afara lui Waze), harta in widget -> 20. */
  var wazeHeld=0, mapHidden=false;
  function wazeHold(shown){
    if(!cr || !cr.ready || !cr.othersFps || !layer) return;
    var fps=15; if(shown){ try { fps=parseInt(ctx.settings.get('waze_fps'),10)||20; } catch(e){ fps=20; } }
    if(fps===wazeHeld) return;
    try { cr.set(layer, { others_fps:fps }); wazeHeld=fps; DBG('waze: cel mult '+fps+' cadre/s ('+(shown?'harta in widget':'harta nu e in widget')+')'); }
    catch(e){ log.warn('others_fps: '+(e&&e.message||e)); }
  }
  function rehostMap(force){
    if(SW.busy()) return;   // harta se muta odata cu widgetul, nu inainte
    if(!waze || !cr) return;
    var mr=null; try { if(engine.curDesign) mr=R.mapRect(engine.curDesign, buildSig({demo:false})); } catch(e){}
    try { waze.want(!!mr); } catch(e){}
    wazeHold(!!mr);
    if(cr.ready && cr.hostLayers){
      try {
        /* NU retrimitem aceeasi cerere de gazduire: fiecare 'host' nou face ca Waze sa-si mute harta (strat nou) -> dupa mai multe la rand
           memoria de pixeli a serviciului se umplea ("layer refused: pixel memory is full"). Fara 'unhost' fortat, doar retrimitem. */
        var hk=mr ? mr.x+','+mr.y+','+mr.w+','+mr.h : 'hide';
        if(mr){ if(force || hk!==lastHostKey){ cr.host('panel', { target:'map', x:mr.x, y:mr.y, w:mr.w, h:mr.h }); lastHostKey=hk; } mapHosted=true; mapHidden=false; }
        /* harta nu e in widget: o "gazduim ascunsa" -> Waze nu mai deseneaza nimic (cam 1 cadru/s), in loc sa o deseneze sub bordul nostru */
        else if(cr.hostHide){ if(hk!==lastHostKey){ cr.host('panel', { target:'map', x:600, y:120, w:720, h:480, shown:false, hide:true }); lastHostKey=hk; } mapHosted=false; if(!mapHidden){ mapHidden=true; DBG('waze: harta ascunsa (Waze face cam 1 cadru/s)'); } }
        else if(mapHosted){ if(cr.unhost) cr.unhost('map'); mapHosted=false; lastHostKey=''; }
      } catch(e){ log.warn('host: '+(e&&e.message||e)); }
    }
  }

  // apelat din launcher (start) la tap pe un bord
  engine.setSelected = function(id){
    if(id && !engine.setupDone){ if(engine.ui) engine.ui.tab='boards'; engine.setupRev++; return; }
    engine.selectedId = (id && id===engine.selectedId && !safeStart) ? null : (id||null);   // null sau re-tap pe activ = OFF
    safeStart=false; selAt=Date.now(); rssPeak=0; persistSel(); armSel(engine.selectedId); DBG('ales bord '+engine.selectedId+' mod sigur '+safeLvl());
    engine.curDesign = engine.selectedId ? byId(engine.selectedId) : null;
    try { R.clearImageCache(); } catch(e){}   // bord schimbat -> elibereaza imaginile bordului vechi
    loadCarPhoto();   // relua poza masinii (poate fi mai noua decat cea citita la pornire)
    gpuOff=''; gpuRetries=0; if(gpuRetryT){ clearTimeout(gpuRetryT); gpuRetryT=null; }
    engine.resetFrame();   // bord schimbat -> urmatorul cadru trebuie trimis integral
    job=null; if(GC) try { GC(); } catch(e){}
    try { applyFps(); } catch(e){}
    if(engine.curDesign && car){ try { car.setRedline(redlineFor(engine.curDesign)); } catch(e){} }
    try { rehostMap(); } catch(e){ log.warn('rehost: '+(e&&e.message||e)); }
    log.info('bmwcodari: selectat ' + (engine.curDesign?('"'+(engine.curDesign.name||engine.curDesign.id)+'"'):'OFF'));
  };

  /* REFRESH CLUSTER (butonul de pe ecranul principal): goleste ce tinem in memorie, reface legaturile cu ceasurile
     (clientul isi retrimite singur straturile), reciteste poza masinii si bordurile. Aplicatia nu se inchide. */
  engine.refreshAll = function(){
    var now=Date.now(); if(now-(engine.refreshAt||0)<4000) return;
    engine.refreshAt=now; selAt=now; DBG('refresh cluster');
    engine.renderErr=null; gpuOff=''; gpuTextOff=''; gpuRetries=0; REFUSED.length=0;
    try { R.clearImageCache(); } catch(e){}
    job=null; thumbR=null;   // miniaturile raman: depind doar de continutul bordului
    engine.resetFrame();
    [cr, cr2].forEach(function(x){ if(x){ try { x.close(); x.connect(); } catch(e){ DBG('refresh: '+(e&&e.message||e)); } } });
    loadCarPhoto();
    try { applyFps(); } catch(e){}
    fetchBoards();
    if(GC) try { GC(); } catch(e){}
  };

  /* ---- BORDURI LIVE ----
     Masina are internet, deci luam designs.json direct din GitHub: bordurile noi apar
     FARA reinstalare (push din Configurator -> apar pe masina in cateva minute).
     Plasa: la net picat / JSON invalid ramanem pe ce aveam (pachet sau ultima copie buna).
     Cererea NU trimite date personale (doar GET, User-Agent generic). */
  var BOARDS_URL='https://raw.githubusercontent.com/fbdariuseboss-lang/clusters/main/apps/bmwcodari_cluster/designs.json';
  var LIVE_PATH=(ctx.dataDir||'.')+'/designs_live.json';
  var fps0={}, lastBody='', etag='', nReload=0;
  /* MEMORIE: tinem doar amprente (md5), nu textele intregi - inainte doua copii ale tuturor bordurilor (~15MB) */
  function digest(s){ return require('crypto').createHash('md5').update(s).digest('hex'); }
  function fpOf(list){ var o={}; (list||[]).forEach(function(d){ o[d.id]=digest(JSON.stringify(d, function(k,v){ return (k==='_annot'||k==='_stripTop'||k==='_kind'||k==='_baseCache')?undefined:v; })); }); return o; }
  /* aceeasi imagine folosita in mai multe straturi / borduri: JSON.parse face cate o copie pentru fiecare, pastram una */
  function shareImages(list){ var seen=Object.create(null); (function f(o){ Object.keys(o).forEach(function(k){ var v=o[k];
    if(typeof v==='string'){ if(v.length>2000){ if(seen[v]!==undefined) o[k]=seen[v]; else seen[v]=v; } } else if(v && typeof v==='object') f(v); }); })(list||[]); }
  shareImages(data.designs);
  fps0=fpOf(data.designs);
  function applyBoards(nd, srcLabel){
    if(!nd || !Array.isArray(nd.designs) || !nd.designs.length) return false;
    shareImages(nd.designs);
    var nf=fpOf(nd.designs), same=Object.keys(nf).length===Object.keys(fps0).length && Object.keys(nf).every(function(k){ return nf[k]===fps0[k]; });
    var vehSame=!Array.isArray(nd.vehicles) || JSON.stringify(nd.vehicles)===JSON.stringify(data.vehicles||[]);
    if(same && vehSame) return true;                       // nimic nou
    var curId=engine.curDesign?engine.curDesign.id:null, oldCur=engine.curDesign, curSame=curId!=null && nf[curId]===fps0[curId];
    if(curSame){ for(var ci=0;ci<nd.designs.length;ci++) if(nd.designs[ci].id===curId) nd.designs[ci]=oldCur; }   // pastram obiectul activ
    fps0=nf;
    data.designs = nd.designs;
    if(Array.isArray(nd.vehicles)) data.vehicles = nd.vehicles;
    engine.boards = data.designs;
    engine.thumbs = {}; engine.thumbsVer++;              // re-genereaza thumbnail-urile launcher-ului
    if(engine.selectedId && !byId(engine.selectedId)){ engine.selectedId=null; persistSel(); }  // bordul ales a disparut din repo
    engine.curDesign = pickDesign();
    engine.boardsVer=(engine.boardsVer||0)+1;
    if(engine.curDesign!==oldCur){                        // doar daca bordul de pe ceas chiar s-a schimbat
      try { R.clearImageCache(); } catch(e){}
      engine.resetFrame(); nReload++;
      try { rehostMap(); } catch(e){}
    }
    DBG('borduri '+srcLabel+': '+data.designs.length+' (activ: '+(engine.curDesign?engine.curDesign.id:'OFF')+')');
    return true;
  }
  function fetchBoards(auto){
    try {
      /* cererea periodica (nu cea manuala / de la pornire) nu ruleaza in mers, la incarcare de bord sau cu memoria aproape plina */
      if(auto===true){ var cd0=null; try { cd0=car?car.data():null; } catch(e){}
        var m0=memNow(); if((cd0 && !cd0.demo && cd0.speed>1) || (engine.preparing && engine.preparing()) || (m0.limit && m0.used>=m0.limit*0.85)) return; }
      var https=require('https');
      var hd={'User-Agent':'bmwcodari-cluster'}; if(etag) hd['If-None-Match']=etag;
      var ro=require('url').parse(BOARDS_URL); ro.headers=hd;      // Node 8: https.get(url, optiuni, cb) nu exista -> o singura forma de optiuni
      var req=https.get(ro, function(res){
        if(res.statusCode===304){ res.resume(); return; }        // neschimbat -> nimic de descarcat
        if(res.statusCode!==200){ res.resume(); DBG('fetch borduri HTTP '+res.statusCode); return; }
        /* MEMORIE: bucati Buffer + hash incremental (inainte: string de 7MB lipit din bucati + copie la digest + copie la parse) */
        var chunks=[], got=0, hs=require('crypto').createHash('md5'), tooBig=false;
        res.on('data', function(c){ if(tooBig) return; got+=c.length; if(got>12*1024*1024){ tooBig=true; chunks=[]; try{req.destroy();}catch(e){} return; } chunks.push(c); hs.update(c); });
        res.on('end', function(){
          if(tooBig) return;
          var h=hs.digest('hex'); if(h===lastBody){ chunks=null; etag=res.headers.etag||etag; return; }
          var buf=Buffer.concat(chunks, got); chunks=null;
          var nd=null; try { nd=JSON.parse(buf.toString('utf8')); } catch(e){ DBG('fetch borduri JSON invalid'); return; }
          if(applyBoards(nd, 'GitHub')){ lastBody=h; etag=res.headers.etag||''; try { fs.writeFileSync(LIVE_PATH, buf); } catch(e){} }
          buf=null; nd=null;
          if(GC && !engine.curDesign) try { GC(); } catch(e){}
        });
      });
      req.setTimeout(8000, function(){ try{ req.destroy(); }catch(e){} });
      req.on('error', function(e){ DBG('fetch borduri eroare: '+(e&&e.message||e)); });
    } catch(e){ DBG('fetch borduri exc: '+(e&&e.message||e)); }
  }
  function startBoardSync(){
    try { if(fs.existsSync(LIVE_PATH)){ var cached=fs.readFileSync(LIVE_PATH,'utf8'); if(applyBoards(JSON.parse(cached), 'cache')) lastBody=digest(cached); } } catch(e){}
    fetchBoards();                                        // reimprospatare acum
    try { var t=setInterval(function(){ fetchBoards(true); }, 600000); if(t.unref) t.unref(); } catch(e){}  // + la 10 min (inainte 3 min: fiecare verificare = zeci de MB trecatori)
  }
  engine.fetchBoards = fetchBoards;   // pt diagnostic / refresh manual

  /* ---- LOGURI / DIAGNOSTIC (ecranul "Loguri" + butonul "Trimite logurile") ----
     Trimite un raport compact (versiune, telemetrie fps, stare semnale, ultimele linii de log)
     la ntfy sub un COD de 6 caractere. Userul imi spune codul, eu citesc ntfy.sh/bmwcodari-<COD>.
     Nu trimite date personale (fara VIN, fara email). */
  engine.ui = engine.ui || { tab:'boards' };
  engine.logState = engine.logState || { sending:false, code:null, status:'', at:0 };
  function genCode(){ var s='ABCDEFGHJKLMNPQRSTUVWXYZ23456789', c=''; for(var i=0;i<6;i++) c+=s.charAt(Math.floor(Math.random()*s.length)); return c; }
  function fmt(n,d){ return (typeof n==='number' && isFinite(n)) ? n.toFixed(d==null?0:d) : '?'; }
  /* parametri din catalog fara zgomot (coduri de eroare, pini, enumuri DTC...) si cu cei utili primii */
  function goodPar(){
    var bad=/Dtc|PortPin|ErrorCode|IdEnv|DriveState|InputParams|Backlight|\.items\.|Wrapper|Softkey|Seat|Mirror|Window|Roof/i,
        top=/consum|verbrauch|fuel|kraftstoff|range|reichweite|energy|energie|odometer|mileage|average|durchschnitt|tire|reifen|pressure|outsidetemp|oil|torque|batt|charge|soc|trip/i;
    var all=(SCAN.par||[]).filter(function(p){ return !bad.test(p); });
    return all.filter(function(p){ return top.test(p); }).concat(all.filter(function(p){ return !top.test(p); }));
  }
  /* RAPORTUL SCURT (cel de pe ecran, ~3-4 pagini): doar ce conteaza. Varianta completa (tot ce era inainte) pleaca atasata la "Trimite" si ramane in engine.logFull */
  var KEEP=/^(NOU |ROTI|motor:|CUPLU|BATERIE|bmwcodari loguri|bord=|>>> (FPS|RANDARE|GPU|blocaj)|semnale:|mod condus:|GEAR campuri|CUTIE MDrive|INCARCARE GPU|memorie:|UNITATI|PUTERE|FUEL|temp apa|HIB semnale|HIB KombiIF|HIB mod|!!!|RETEA|SCAN headunit|CATALOG:|=== SETARI|proces:|renderer:|PARAMETRI utili|  (TOP|APPS|SC|ext:) )/;
  function buildReport(code){
    var full=buildFullReport(code); engine.logFull=full;
    var src=full.split('\n'), out=[], i, n=0;
    for(i=0;i<src.length;i++){ var ln=src[i]; if(ln.indexOf('=== ULTIMELE EVENIMENTE')===0) break;   // jurnalul intern il tratam separat mai jos
      if(KEEP.test(ln)){ if(/^  P /.test(ln)) continue; out.push(ln); } }
    var gp=[]; try { gp=goodPar(); } catch(e){}
    gp.slice(0,12).forEach(function(p){ out.push('  P '+p); });
    // cele mai grele 3 secunde din istoric (lagul la accelerari)
    var worst=HIST.slice().filter(function(h){ return h.lag>100; }).sort(function(a,b){ return b.lag-a.lag; }).slice(0,3);
    if(worst.length){ out.push('=== LAG: cele mai grele secunde (acum-Xs): ');
      worst.forEach(function(h){ out.push(' acum '+(((Date.now()-h.t)/1000)|0)+'s: lag='+h.lag+'ms rpm='+(h.rpm==null?'-':Math.round(h.rpm))+' v='+(h.spd==null?'-':Math.round(h.spd))+' cpu='+h.cpu+'% cadre='+h.fr); }); }
    if(BLK.length){ out.push('=== BLOCAJE >250ms:'); BLK.slice(-3).forEach(function(b){ out.push(' acum '+(((Date.now()-b.t)/1000)|0)+'s: '+b.ms+'ms op='+b.op); }); }
    else out.push('BLOCAJE >250ms: niciunul');
    try { engine.lagLines().slice(0,16).forEach(function(x){ out.push(String(x).slice(0,160)); }); } catch(e){}
    out.push('=== ULTIMELE EVENIMENTE');
    DIAG_LINES.slice(-6).forEach(function(x){ out.push(String(x).slice(0,120)); });
    out.push('(raport scurt)');
    return out.join('\n');
  }
  function buildFullReport(code){
    var S=ST, el=Math.max(0.001,(Date.now()-S.since)/1000);
    var sig=null; try { sig=buildSig(car?car.data():{demo:false}); } catch(e){}
    var d=engine.curDesign, D='?';
    try { if(incrState && incrState.units){ D=incrState.units.length; } } catch(e){}
    var get=function(k){ try { return (ctx.settings&&ctx.settings.get)?ctx.settings.get(k):'?'; } catch(e){ return '?'; } };
    var tot=S.frames+S.skips;                              // toate tic-urile timerului
    var pushed=S.fulls+S.parts;                            // cadre chiar trimise la cluster
    var fpsReal=pushed/el;                                 // cate cadre/s ajung pe cluster
    var fpsTick=tot/el;                                    // cate tic-uri de timer/s (~setarea FPS)
    var skipPct=tot?Math.round(100*S.skips/tot):0;
    var dAvg=S.parts?Math.round(S.dirtySum/S.parts):0;
    var dPct=Math.round(100*dAvg/(W*H));
    var kbps=(S.bytes/1024)/el;
    var L=[];
    L.push('bmwcodari loguri '+code+'  v'+VER);
    L.push('fereastra='+fmt(el)+'s  node '+process.version+' '+process.platform);
    L.push('setari: fps='+get('fps')+' netezire='+get('netezire')+' banda_jos='+get('banda_jos')+' demo='+get('demo'));
    L.push('>>> FPS real(trimise)='+fmt(fpsReal,1)+'  tic timer='+fmt(fpsTick,1)+'  sarite='+skipPct+'%');
    L.push('>>> RANDARE(CPU) med='+fmt(S.frames?S.sumMs/S.frames:0,1)+'ms max='+fmt(S.maxMs)+'ms');
    L.push('>>> TRIMITERE(socket) med='+fmt(pushed?S.pushMs/pushed:0,1)+'ms max='+fmt(S.pushMax)+'ms  banda='+fmt(kbps,0)+' KB/s');
    // GPU + fluiditate
    var gl='GPU: ';
    if(gpu){ gl+=(gpu.live?'LIVE ':'pregatire ')+gpu.pieces.length+' piese, aratate='+gpu.shownCount()+' msg/s='+fmt(gpu.sent/el,0)+' asset='+fmt(gpu.assetBytes/1048576,2)+'MB treapta='+gpu.level+' prep='+gpu.prepMs+'ms'; }
    else gl+='OPRIT'+(gpuOff?' motiv: '+gpuOff:'')+' setare='+get('gpu');
    if(gpuRetries||gpuLastWhy) gl+=' | reincercari auto='+gpuRetries+'/2'+(gpuLastWhy?' ultimul motiv: '+gpuLastWhy.slice(0,60):'');
    L.push('>>> '+gl);
    var rs=Math.max(0.001,(Date.now()-CARRATE.since)/1000);
    L.push('>>> RITM: buget_platforma='+budgetCap+'KB/s noi_ne_tinem_sub='+fmt(Math.max(500,budgetCap)*0.55,0)+'KB/s pauze='+PACE.paced+' socket_plin='+PACE.blocked+' | op max(ms): '+Object.keys(OPMAX).map(function(k){ return k+'='+Math.round(OPMAX[k]); }).join(' '));
    L.push('>>> blocaj bucla med='+fmt(LAG.n?LAG.sum/LAG.n:0,0)+'ms max='+LAG.max+'ms | date masina/s rpm='+fmt(CARRATE.rpm/rs,1)+' viteza='+fmt(CARRATE.spd/rs,1));
    L.push('renderer: '+(cr?(cr.backend||'?'):'?')+' baza='+baseState+(baseShownAt?'('+Math.round((Date.now()-baseShownAt)/1000)+'s)':'')+' ev='+LAYER_EV.slice(-4).join(' '));
    if(gpu&&gpu.pieces.length) L.push('piese GPU stari: '+gpu.pieces.map(function(p){ return gpu.stateOf(p)||'?'; }).join(','));
    if(gpu) gpu.pieces.forEach(function(p){ if(p.info) L.push(' - '+p.info+' '+(gpu.stateOf(p)||'?')); });
    if(REFUSED.length) L.push('refuzate: '+REFUSED.join(' | '));
    L.push('reincarcari borduri='+nReload+' socket_plin='+(gpu?gpu.blocked:0));
    if(gpu){ gpu.sent=0; gpu.blocked=0; } PACE.paced=0; PACE.blocked=0; PACE.waitMs=0; OPMAX={}; LAG.max=0; LAG.sum=0; LAG.n=0; CARRATE.rpm=0; CARRATE.spd=0; CARRATE.since=Date.now();
    L.push('cadre: tic='+tot+' desenate='+S.frames+' sarite='+S.skips+' complete='+S.fulls+' partiale='+S.parts);
    var nDyn=0,nStat=0; try { if(incrState&&incrState.dyn){ for(var di=0;di<incrState.dyn.length;di++){ if(incrState.dyn[di])nDyn++; else nStat++; } } } catch(e){}
    L.push('regiuni: dreptunghi_med='+dAvg+'px ('+dPct+'% din ecran)  rects/cadru='+fmt(S.parts?S.rectSum/S.parts:0,1));
    L.push('optimizari: netezire='+(curQuant?'FLUID':'exact')+' fundal_static='+(incrState&&incrState.staticCache?'DA':'nu')+' unitati: statice='+nStat+' dinamice='+nDyn);
    L.push(d?('bord="'+(d.name||d.id)+'" straturi='+((d.root||[]).length)+' unitati='+D+' map='+(mapHosted&&waze&&waze.up?'live':'placeholder/none')):'bord=OFF');
    var rawD=null; try { rawD=car?car.data():null; } catch(e){}
    if(sig){ L.push('semnale: viteza='+sig.viteza+' rpm='+sig.turatie+' treapta='+sig.treapta+' ora='+sig.ora.h+':'+('0'+sig.ora.m).slice(-2));
      L.push(engine.motorText());
      L.push(engine.batteryText());
      engine.tyreLines().forEach(function(l){ L.push(l); });
      engine.torqueLines().forEach(function(x){ L.push(x); });
      L.push('mod condus: idx='+sig.mod_condus+' driveFes='+ext.driveFes+' driveM='+ext.driveM+' fesWorks='+ext.fesWorks);
      // GEAR brut din masina (sa vedem de ce %gear_mode% nu se schimba): stage/program/gear exact cum vin
      try { L.push('waze limita: '+(cr&&cr.othersFps ? (wazeHeld||'-')+' cadre/s cerute' : 'cluster-render nu stie others_fps')+' | harta ascunsa (1 cadru/s): '+(cr&&cr.hostHide ? (mapHidden?'da':'nu, e in widget') : 'cluster-render de pe masina nu stie host_hide')); } catch(e){}
      try { var wi=waze&&waze.info?waze.info():null; L.push('waze: hosted='+mapHosted+' up='+(waze?waze.up:'-')+' stare='+(waze&&waze.st?waze.st.state+'/'+waze.st.target:'-')+' host='+(waze&&waze.host?waze.host.state+(waze.host.reason?'('+waze.host.reason+')':''):'-')+(wi?' | '+wi.text:'')); } catch(e){}
      L.push.apply(L, SW.lines());
      L.push('widgeturi: '+engine.widgetCount()+' grupuri, stare='+(engine.widgetIdx?engine.widgetIdx+'/'+engine.widgetCount():'fara widget')+', apasari='+(engine.widgetPresses||0)+(engine.curDesign&&engine.widgetCount()?' ['+R.widgetInfo(engine.curDesign).join(' | ')+']':'')+' | BC candidati: '+(engine.bcCandidates||[]).length);
      L.push(engine.catInfo||'catalog: inca necitit (20s dupa pornire)');
      (engine.gearCandidates||[]).forEach(function(c){ L.push('  CUTIE? '+c); });
      (engine.bcCandidates||[]).forEach(function(c){ L.push('  BC? '+c); });
      L.push('GEAR campuri: gb='+gbRaw.gb+' | pt='+gbRaw.pt+' | S/M gasit='+(gbProg?gbProg+' ('+gbProgFrom+')':'nimic'));
      L.push('SCAN headunit: '+SCAN.state+(SCAN.state!=='oprit'?' | dir='+SCAN.dirs+' fisiere='+SCAN.files+' potriviri='+SCAN.hits.length+(SCAN.err?' | '+SCAN.err:''):' (setarea "Scaneaza headunit" e oprita)'));
      if(SCAN.state.indexOf('gata')===0){ L.push('  ext: '+Object.keys(SCAN.ext).sort(function(a,b){ return SCAN.ext[b]-SCAN.ext[a]; }).slice(0,12).map(function(k){ return k+'='+SCAN.ext[k]; }).join(' '));
        SCAN.hits.filter(function(h){ return /\.(ramses|ramres)$/i.test(h.p); }).concat(SCAN.hits.filter(function(h){ return !/\.(ramses|ramres)$/i.test(h.p); })).slice(0,14).forEach(function(h){ L.push('  SC '+h.size+' '+h.p); });
        SCAN.tops.slice(0,14).forEach(function(t){ L.push('  TOP '+t.slice(0,150)); });
        SCAN.apps.slice(0,6).forEach(function(t){ L.push('  APPS '+t.slice(0,170)); });
        L.push('  lista completa: /tmp/bmwcodari_scan.txt'); }
      if(SCAN.par.length){ var gp=goodPar(); L.push('PARAMETRI utili catalog ('+gp.length+' din '+SCAN.par.length+'; lista completa in fisierul trimis):'); for(var pi=0;pi<gp.length&&pi<40;pi++) L.push('  P '+gp[pi]); }
      try { if(gpu && gpu.stepMax!=null) L.push('INCARCARE GPU: pas maxim='+gpu.stepMax+'ms ('+(gpu.stepWho||'?')+') | total pregatire='+Math.round(gpu.prepMs||0)+'ms'); } catch(e){}
      L.push('CUTIE MDrive.dataDisplayGearbox: program='+(ext.mProg||'nu a venit')+' | brut='+ext.mProgRaw+(ext.mProgAt?' | acum '+Math.round((Date.now()-ext.mProgAt)/1000)+'s':''));
      L=L.concat(X.lines());
      if(CarProbe) L=L.concat(CarProbe.lines());
      if(rawD) L.push('GEAR brut: stage='+(rawD.stage==null?'-':rawD.stage)+' program='+(rawD.program==null?'-':rawD.program)+' gear='+(rawD.gear==null?'-':rawD.gear)+(rawD.gearGuessed?'(ghicit)':'')+' selBruta='+lastGearSel+' -> mode='+['D','S','N','R','M','P'][sig.treapta_manual]+' nr='+(sig.treapta_cutie||'-'));
      L.push('PUTERE: kW='+fmt(sig.putere,1)+' = '+fmt(sig.putere*1.35962,0)+'CP | cuplu='+fmt(sig.cuplu,0)+'Nm la rpm='+sig.turatie+' | max '+fmt(sig.putere_max*1.35962,0)+'CP / '+fmt(sig.cuplu_max,0)+'Nm (Setari hp/nm)');
      L.push('FUEL: litri_brut='+(ext.fuelL==null?'-':fmt(ext.fuelL,1))+' rezervor='+get('rezervor')+'L -> '+fmt(sig.combustibil)+'%  | HP_max='+get('hp')+' NM_max='+get('nm')+' cuplu_acum='+fmt(sig.cuplu)+'Nm');
      L.push('temp apa='+fmt(sig.temp_apa)+' ext='+fmt(sig.temp_ext)+' unit='+ext.uTemp.toUpperCase()); }
    // MEMORIE: daca RSS creste mereu -> scurgere/OOM = cauza crash-urilor
    var imStat=null; try { imStat=R.imageMem(); } catch(e){}
    try { var mu=process.memoryUsage(); L.push('memorie: RSS='+Math.round(mu.rss/1048576)+'MB heap='+Math.round(mu.heapUsed/1048576)+'/'+Math.round(mu.heapTotal/1048576)+'MB ext='+Math.round((mu.external||0)/1048576)+'MB'+(imStat?(' imagini='+imStat.n+'(~'+imStat.mb+'MB)'):'')+(engine.warming?' INCARC...':'')); } catch(e){}
    L.push('(masoara de la ultimul raport; apasa iar dupa un drum pt. fereastra noua)');
    // ---- extins (paginile urmatoare) ----
    L.push('=== ISTORIC/secunda (jos=nou): cadre, kb, rand ms, lag ms, pauze, plin, msg GPU');
    HIST.slice(-30).forEach(function(h){ L.push((((Date.now()-h.t)/1000)|0)+'s in urma: rpm='+(h.rpm==null?'-':Math.round(h.rpm))+' v='+(h.spd==null?'-':Math.round(h.spd))+' | cadre='+h.fr+' kb='+h.kb+' rand='+h.rms+'ms cpu='+h.cpu+'% tick='+h.tk+'us x'+h.tn+' lag='+h.lag+'ms pauze='+h.pz+' plin='+h.bl+' gpu_msg='+h.gm); });
    L.push('=== BLOCAJE bucla >250ms (ultimele): '+(BLK.length?'':'niciunul'));
    BLK.forEach(function(b){ L.push(' '+(((Date.now()-b.t)/1000)|0)+'s in urma: '+b.ms+'ms  ultima operatie lunga: '+b.op); });
    L.push('=== ACE / PIESE GPU (unghi tinta, unghi trimis, cadru)');
    if(gpu) gpu.pieces.forEach(function(p){ L.push(' '+p.name+' '+(p.bar?'BARA':(p.text?'TEXT':'imagine'))+' stare='+(gpu.stateOf(p)||'?')+(p.quad?' zona='+p.quad.x+','+p.quad.y+' '+p.quad.w+'x'+p.quad.h:'')+(p.rect?' rect='+p.rect.map(function(v){return Math.round(v);}).join(','):'')+(p.pivot?' pivot='+p.pivot.map(function(v){return Math.round(v);}).join(','):'')+' indreptat='+Math.round((p.off||0)*57.3)+'grd tinta='+(p.tgt==null?'-':fmt(p.tgt,1))+' trimis='+(p.sentAng==null?'-':fmt(p.sentAng,1))+(p.text?' text="'+(p.lastStr==null?'-':p.lastStr)+'" actualizari='+(p.nsent||0):'')); });
    else L.push(' (GPU oprit)');
    /* HIBRID (se scrie in albastru pe ecran): ce vedem despre baterie / range electric; prietenul cu 330e trimite aceste linii */
    var un=unitsNow(); L.push('UNITATI folosite: temp='+un.temp+' viteza='+un.speed+' dist='+un.dist+' putere='+un.power+' | din masina: '+ext.uTemp+'/'+ext.uSpeed+'/'+ext.uDist+'/'+ext.uPower+' | brut: '+(ext.unitsRaw||'(nu a venit)'));
    L.push('=== HIBRID: baterie si range electric (trimite-mi aceste linii albastre)');
    try { L.push('HIB semnale: baterie%='+(sig?fmt(sig.procent_baterie,0):'-')+' kW_baterie='+(sig?fmt(sig.kw_baterie,0):'-')+' (0 = nu se citeste inca) | range='+(ext.rangeKm==null?'-':ext.rangeKm)+'km'); } catch(e){}
    L.push('HIB KombiIF.statusRangeTankStatus brut: '+(ext.rawRange||'(nu a venit)'));
    L.push('HIB mod condus: brut='+(ext.fesRaw||'nu a venit')+' idx='+driveIdxNow()+' driveFes='+ext.driveFes+' driveM='+ext.driveM);
    L.push('HIB candidati din catalog: '+(engine.hibCandidates||[]).length+(engine.catInfo&&!(engine.hibCandidates||[]).length?' ('+engine.catInfo+')':''));
    (engine.hibCandidates||[]).forEach(function(c){ L.push('HIB? '+c); });
    if(CRASHNOTE){ L.push('!!! '+CRASHNOTE); PREVBB.slice(-6).forEach(function(x){ L.push('!!! inainte de cadere: '+x); }); PREVEV.forEach(function(x){ L.push('!!! eveniment: '+x); }); }
    if(safeLvl()) L.push('!!! MOD SIGUR '+safeLvl()+' activ pe bordul ales');
    if(engine.netInfo) L.push('RETEA: '+engine.netInfo);
    try { var bl=fs.readFileSync('/tmp/bmwcodari_boot.log','utf8').split('\n').filter(function(x){ return /UNCAUGHT|REJECT|FATAL/.test(x); }).slice(-3); bl.forEach(function(x){ L.push('!!! '+x.slice(0,150)); }); } catch(e){}
    L.push('=== SETARI: '+['fps','netezire','banda_jos','demo','gpu','rezervor','hp','nm','vehicle_traction','shift_start','shift_stop'].map(function(k){ return k+'='+get(k); }).join(' '));
    try { L.push('proces: uptime='+Math.round(process.uptime())+'s cpu_user='+Math.round(process.cpuUsage().user/1000)+'ms cpu_sys='+Math.round(process.cpuUsage().system/1000)+'ms'); } catch(e){}
    L.push('=== ULTIMELE EVENIMENTE (jurnal intern)');
    var out=L.concat(DIAG_LINES.slice(-45)).concat(engine.crashLines()).join('\n');
    // reset fereastra: urmatorul raport masoara DOAR ce s-a intamplat intre timp (ex. un drum scurt)
    ST.frames=0; ST.skips=0; ST.sumMs=0; ST.maxMs=0; ST.pushMs=0; ST.pushMax=0; ST.fulls=0; ST.parts=0; ST.dirtySum=0; ST.bytes=0; ST.rectSum=0; ST.since=Date.now();
    return out;
  }
  /* Arata raportul PE ECRAN (fara retea) ca userul sa-l fotografieze. Merge mereu,
     chiar daca reteaua masinii nu rezolva ntfy.sh (whitelist DNS). */
  engine.showLogs = function(){
    var code=genCode();
    engine.logReport = buildReport(code);
    engine.logState = { sending:false, code:code, status:'Fotografiaza ecranul si trimite-mi poza:', at:Date.now() };
    engine.logPage = 0;
  };
  /* TRIMITERE LOGURI (refacuta): inainte era o singura cerere cu raportul taiat la 3800 caractere, fara retry, iar daca
     reteaua nu raspundea ramanea "Se trimite..." sau arata o eroare fara cauza. Acum:
       - proba de retea (DNS) -> se vede in raport si pe ecran DE CE nu merge (DNS / timeout / HTTP / certificat)
       - mesaj scurt (primele linii) + raportul COMPLET ca fisier atasat + scan/catalog/jurnal de boot comprimate (gzip)
       - fiecare cerere are timer TOTAL (nu doar idle), 3 incercari cu pauza, si nu poate bloca bucla (totul asincron)
       - nimic nu contine VIN sau date personale (raportul e acelasi ca cel de pe ecran) */
  var NTFY_HOST='ntfy.sh';
  function errTxt(e){ var c=e&&e.code?String(e.code)+' ':''; return c+String((e&&e.message)||e).slice(0,60); }
  function ntfyPost(path, buf, headers, cb){
    var done=false, req=null, timer=null;
    function fin(err){ if(done) return; done=true; try{ clearTimeout(timer); }catch(e){} if(err){ try{ if(req) req.abort(); }catch(e){} } cb(err||null); }
    try {
      var mod=global.__NTFY_MOD||require('https'), h={ 'User-Agent':'bmwcodari-cluster', 'Content-Length':buf.length }, k;
      for(k in headers) h[k]=headers[k];
      var opt={ hostname:global.__NTFY_HOST||NTFY_HOST, path:path, method:'POST', headers:h };
      if(global.__NTFY_PORT) opt.port=global.__NTFY_PORT;
      if(global.__NTFY_INSECURE) opt.rejectUnauthorized=false;
      req=mod.request(opt, function(res){
        var ch=[]; res.on('data', function(d){ if(ch.length<4) ch.push(d); });
        res.on('end', function(){ if(res.statusCode>=200 && res.statusCode<300) fin(null); else fin(new Error('HTTP '+res.statusCode+' '+Buffer.concat(ch).toString('utf8').replace(/\s+/g,' ').slice(0,60))); });
        res.on('error', function(e){ fin(e); }); });
      req.on('error', function(e){ fin(e); });
      timer=setTimeout(function(){ fin(new Error('timeout (>'+(buf.length>20000?30:15)+'s)')); }, buf.length>20000?30000:15000);
      req.write(buf); req.end();
    } catch(e){ fin(e); }
  }
  function ntfyRetry(path, buf, headers, tries, cb){
    ntfyPost(path, buf, headers, function(err){ if(!err || tries<=1) return cb(err); var t=setTimeout(function(){ ntfyRetry(path, buf, headers, tries-1, cb); }, 1500); if(t.unref) t.unref(); }); }
  function netProbe(cb){
    var dns=require('dns'), hosts=[global.__NTFY_HOST||NTFY_HOST, 'raw.githubusercontent.com'], out=[], left=hosts.length;
    hosts.forEach(function(h){ var done=false;
      function end(txt){ if(done) return; done=true; out.push(h+': '+txt); if(--left===0) cb(out.join(' | ')); }
      var t=setTimeout(function(){ end('DNS timeout'); }, 4000); if(t.unref) t.unref();
      try { dns.lookup(h, function(err){ clearTimeout(t); end(err?('DNS '+(err.code||'eroare')):'DNS ok'); }); } catch(e){ clearTimeout(t); end('DNS exceptie'); } }); }
  engine.sendLogs = function(){
    if(engine.logState.sending) return;
    var code=genCode();
    engine.logState={ sending:true, code:null, status:'Verific reteaua...', at:Date.now() };
    DBG('trimit loguri -> cod '+code);
    function st(txt, sending, c){ engine.logState={ sending:!!sending, code:c||null, status:txt, at:Date.now() }; }
    if(global.__NO_LIVE){ engine.logReport=buildReport(code); st('(test) netrimis', false, code); return; }
    netProbe(function(info){
      engine.netInfo=info;
      var body=buildReport(code); engine.logReport=body;   // mereu si pe ecran, pentru poza
      var path='/bmwcodari-'+code, zlib=require('zlib'), jobs=[], okN=0, errs=[];
      var head=String(body).split('\n'); var sum='', i=0; while(i<head.length && (sum+head[i]+'\n').length<3400){ sum+=head[i]+'\n'; i++; }
      jobs.push({ name:'mesaj', buf:Buffer.from(sum,'utf8'), h:{ 'Content-Type':'text/plain; charset=utf-8', 'Title':'bmwcodari loguri '+code } });
      jobs.push({ name:'raport complet', buf:Buffer.from(String(engine.logFull||body),'utf8'), h:{ 'Content-Type':'text/plain; charset=utf-8', 'Filename':'raport-'+code+'.txt', 'Title':'raport complet '+code } });
      var pending=['/tmp/bmwcodari_scan.txt','/tmp/bmwcodari_catalog.txt','/tmp/bmwcodari_boot.log'], extra=0;
      function addFiles(next){
        if(!pending.length) return next();
        var p=pending.shift(), base=p.split('/').pop();
        fs.readFile(p, function(err, d){ if(err || !d || !d.length) return addFiles(next);
          if(d.length>4000000) d=d.slice(d.length-4000000);
          zlib.gzip(d, function(e2, z){ if(!e2 && z){ jobs.push({ name:base, buf:z, h:{ 'Content-Type':'application/gzip', 'Filename':base+'.gz', 'Title':base+' '+code } }); extra++; } addFiles(next); }); }); }
      function run(k){
        if(k>=jobs.length){
          if(okN>0) st('Trimis '+okN+'/'+jobs.length+(errs.length?' (esuat: '+errs.join('; ')+')':'')+'. Spune-i codul.', false, code);
          else st('NU s-a trimis: '+(errs[0]||'?')+' | Fotografiaza ecranul si trimite-mi poza:', false, null);
          return; }
        st('Se trimite '+(k+1)+'/'+jobs.length+' ('+jobs[k].name+')...', true);
        ntfyRetry(path, jobs[k].buf, jobs[k].h, 3, function(err){ if(err) errs.push(jobs[k].name+': '+errTxt(err)); else okN++;
          if(err && k===0){ errs=[errTxt(err)+' ['+info+']']; return run(jobs.length); }   // nici mesajul scurt nu a plecat -> reteaua nu merge, nu mai insistam
          run(k+1); }); }
      addFiles(function(){ run(0); });
    });
  };

  try {
    var sigTap=engine.recTap(ctx.signals), cctx={}; for(var ck in ctx) cctx[ck]=ctx[ck]; cctx.signals=sigTap; sigW=sigTap; needFor=null;
    car = new Car(cctx, ['rpm','speed','temps','gear'], extra);
    try { car.setRedline(redlineFor(engine.curDesign)); } catch(e){}
    try { if(ctx.signals && ctx.signals.watch){ sigTap.watch('de.bmw.infrastructure.VehicleInformation','1',{ statusGearboxDrive:function(v){ gbOnData('gb',v); }, DataPowerTrain2:function(v){ gbOnData('pt',v); } }, log).then(function(s){ DBG('cutie: watcher propriu '+(s&&s.error?'eroare '+s.error:'ok')); }, function(e){ DBG('cutie watcher: '+(e&&e.message||e)); }); } } catch(e){ DBG('cutie watcher exc: '+(e&&e.message||e)); }
    if(Waze){ try { waze = new Waze({ dataDir: ctx.dataDir }, log, function(){}); waze.start(); } catch(e){ log.warn('waze init: '+(e&&e.message||e)); waze=null; } }

    cr = new ClusterRender(ctx.spec.id, DEFAULT_PATH);
    fade.attach(cr);
    cr.on('error', function(e){ log.warn('cluster-render error: '+(e&&e.message||e)); });   // fara asta o eroare de socket ar ucide app-ul
    cr.on('ready', function(){
      try {
        // o SINGURA data: la reconectare clientul isi reface singur straturile (altfel +11MB la fiecare reconectare)
        if(!layer) layer = cr.image({ target:'panel', klass:'overlay', z:49, x:0, y:0, w:W, h:H, iw:W, ih:H, backing:Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length) });
        wazeHeld=0; mapHidden=false; lastHostKey='';   // renderer nou: hostul trebuie trimis din nou
        engine.resetFrame();   // (re)conectat -> primul cadru trimis integral
        log.info('bmwcodari: layer='+layer+(layer?'':' (REFUZAT - klass/pool)'));
        if(waze){ waze.hosting(cr.hostLayers===true); rehostMap(); }
      } catch(e){ log.warn('ready: '+(e&&e.message||e)); }
    });
    cr.on('layer', function(ref, state, reason){
      var s=ref+':'+state+(reason?'('+reason+')':'');
      LAYER_EV.push(s); if(LAYER_EV.length>8) LAYER_EV.shift();
      if(ref===layer){ baseState=state; baseShownAt=(state==='shown')?Date.now():0; }
      if(state!=='shown') DBG('strat '+s);
      if(gpu) gpu.event(ref, state, reason, 0);
    });
    cr.on('refused', function(op, ref, reason){
      var s=op+' '+ref+': '+reason; REFUSED.push(s); if(REFUSED.length>4) REFUSED.shift(); DBG('REFUZAT '+s);
      if(gpu) gpu.refused(ref, reason, 0);
    });
    cr.on('budget', function(cap, max, reason){ if(cap>0) budgetCap=cap; DBG('buget banda: '+cap+'/'+max+' KB/s '+(reason||'')); });
    cr.on('disconnected', function(){ DBG('cluster-render deconectat'); });
    cr.on('hosting', function(target, ev){ try { if(target==='map' && !(ev && (ev.state==='live' || ev.state==='waiting'))) lastHostKey=''; if(waze && target==='map') waze.hostState(ev&&ev.state, ev&&ev.reason); } catch(e){} });   // serviciul a inchis hostul -> urmatorul rehost se trimite
    cr.connect();

    // randare la FPS ales: timer-ul e SINGURUL care deseneaza, la rata aleasa in Setari
    // (ia de fiecare data ultimele date prin car.data()), deci FPS-ul chiar controleaza updatul
    applyFps();
    if(!global.__NO_LIVE){ try { startBoardSync(); } catch(e){ DBG('boardsync: '+(e&&e.message||e)); } }  // borduri live din GitHub

    try { process.on('exit', function(){ try { if(renderTimer) clearInterval(renderTimer); } catch(e){} try { if(waze) waze.stop(); } catch(e){} }); } catch(e){}
    DBG('motor pornit (cluster-render)');
  } catch(e){ log.warn('engine setup: '+(e&&e.message||e)); DBG('engine EROARE: '+(e&&e.message||e)); }

  return engine;
}

/* ============================================================================
   LAUNCHER (ecran central) - desenat in start(), peste motor.
   ============================================================================ */
function tw(c,s,sz){ try { return c.textWidth(s,sz,{font:'bold',literal:true}); } catch(e){ return s.length*sz*0.55; } }

/* IMAGINI pe ecranul masinii: ctx.canvas e un Recorder (kit/runtime/record.js), NU un canvas.js. Nu are drawImage, iar blit primeste
   doar straturi; o imagine se inregistreaza cu setImage(id) si se deseneaza cu c.image(id). Pixelii sunt opaci. */
var Rec=require('./kit/record.js'), IMGSEEN={};
function picture(c, id, buf, iw, ih, x, y, w, h){ if(IMGSEEN[id]!==buf){ Rec.setImage(id, iw, ih, buf); IMGSEEN[id]=buf; } c.image(id, x, y, w, h); }
/* sigla (logo.js: RGBA comprimat), pusa peste culoarea de fundal (BG = #141414, adica 20) */
var LOGO=null;
function logo(){ if(LOGO!==null) return LOGO; LOGO=false; try { var l=require('./logo.js'), d=require('zlib').inflateSync(Buffer.from(l.data,'base64')), o=new Uint8Array(l.w*l.h*4);
    for(var p=0;p<o.length;p+=4){ var a=d[p+3]/255; for(var k=0;k<3;k++) o[p+k]=Math.round(d[p+k]*a+20*(1-a)); o[p+3]=255; }
    LOGO={ w:l.w, h:l.h, d:o }; } catch(e){ DBG('logo: '+(e&&e.message||e)); } return LOGO; }
/* daca un ecran da eroare, o aratam (de fotografiat) in loc sa ramana negru */
function drawCrash(c, e){
  if(c.reset) c.reset();
  c.clear([18,18,20,255]);
  c.text('Eroare la desenarea ecranului - fa o poza', 40, 60, 30, [240,80,70,255], {font:'bold',literal:true});
  String(e&&e.stack||e).split('\n').slice(0,10).forEach(function(ln,i){ c.text(ln.slice(0,140), 40, 110+i*34, 20, [235,235,235,255], {font:'label',literal:true}); });
}
var LEVEL_COL={ off:[140,140,150,255], busy:[255,190,60,255], ok:[70,210,110,255], warn:[255,150,50,255], err:[240,60,50,255] };
function clipText(c,s,sz,w,font){ s=String(s); var f=font||'label'; if(c.textWidth(s,sz,{font:f,literal:true})<=w) return s; while(s.length>1 && c.textWidth(s+'...',sz,{font:f,literal:true})>w) s=s.slice(0,-1); return s+'...'; }
function mid(c,s,cx,y,sz,col,font){ var f=font||'bold', w=c.textWidth(s,sz,{font:f,literal:true}); c.text(s, Math.round(cx-w/2), y, sz, col, {font:f,literal:true}); }

/* antetul comun: sigla, DESIGNS / SETTINGS / LOGS, STATUS */
function drawTop(c, engine){
  c.clear(BG);
  var lg=logo(); if(lg) picture(c, 7001, lg.d, lg.w, lg.h, 22, 6, lg.w, lg.h);
  var cur=engine.ui.tab;
  [['boards','CLUSTERS'],['set','SETTINGS'],['logs','LOGS']].forEach(function(t,i){
    var x=146+i*214, on=cur===t[0];
    if(on) c.roundRect(x,30,200,50,10,RED); else c.strokeRoundRect(x,30,200,50,10,2,RED);
    mid(c,t[1],x+100,63,23,INK);
    c.target(x,30,200,50, function(){ engine.ui.tab=t[0]; if(t[0]==='logs') engine.logMode='live'; }, 'top:'+t[0], 10);
  });
  var s=engine.status(), col=LEVEL_COL[s.level], x0=810, w=760;
  c.roundRect(x0,14,w,86,12,PANEL); c.strokeRoundRect(x0,14,w,86,12,s.level==='err'?3:1,s.level==='err'?col:LINE);
  c.circle(x0+28,45,9,col);
  c.text('STATUS', x0+48, 36, 15, MUT, {font:'bold',literal:true});
  c.text(clipText(c,s.title,25,w-80,'bold'), x0+48, 63, 25, s.level==='err'?col:INK, {font:'bold',literal:true});
  c.text(clipText(c,s.detail,17,w-80), x0+48, 87, 17, MUT, {font:'label',literal:true});
  if(s.level==='busy' && s.pct!=null){ c.fillRect(x0+48,93,w-80,4,LINE); c.fillRect(x0+48,93,Math.round((w-80)*s.pct/100),4,col); }
  if(s.level==='err' || s.level==='warn'){ mid(c,'DETALII >',x0+w-70,36,15,col); c.target(x0,14,w,86, function(){ engine.ui.tab='err'; }, 'top:err', 12); }
}
function madeBy(c){ var t='Made by bmwcodari.ro'; c.text(t, 1570-c.textWidth(t,17,{font:'bold',literal:true}), 510, 17, MUT, {font:'bold',literal:true}); }
function pager(c, engine, pg, pages, key){
  if(pages<2) return;
  function b(x,label,on,to,k){ c.strokeRoundRect(x,488,64,30,8,1,on?RED:LINE); mid(c,label,x+32,510,20,on?INK:MUT); if(on) c.target(x,484,64,36, function(){ engine[key]=to; }, k, 8); }
  b(690,'<',pg>0,pg-1,'page:prev'); mid(c,(pg+1)+' / '+pages,800,510,20,INK); b(846,'>',pg<pages-1,pg+1,'page:next');
}

/* prima pornire: clientul confirma fiecare setare (atinge valoarea sau o schimba), apoi Salveaza */
var SETUP_ITEMS=[['rezervor','Capacitate rezervor'],['vehicle_traction','Tractiune'],['hp','Putere maxima'],['nm','Cuplu maxim'],['shift_start','Start shift lights'],['shift_stop','Stop shift lights']];
function drawSetup(c, engine){
  var st=engine.settingsObj, ok=engine.setupOk, left=0;
  if(!st){ c.text('Setarile nu sunt disponibile aici.', 40, 200, 20, MUT, {font:'label',literal:true}); return; }
  c.text('Prima configurare: alege sau confirma fiecare valoare (atingi valoarea daca e deja buna). Se salveaza o singura data.', 30, 132, 20, [255,200,90,255], {font:'bold',literal:true});
  function done(k){ ok[k]=true; engine.setupRev++; }
  function step(s, dir){
    var v=s.type==='choice'?(s.options||[]).map(function(o){ return o[0]; }):(s.steps||[]); if(!v.length) return;
    var i=v.indexOf(st.get(s.key)), j=(i<0?0:i+dir);
    j = s.type==='number' ? Math.max(0,Math.min(v.length-1,j)) : (j+v.length)%v.length;
    st.set(s.key, v[j]); done(s.key);
  }
  SETUP_ITEMS.forEach(function(it,i){
    var s=(st.schema||[]).filter(function(q){ return q.key===it[0]; })[0]; if(!s) return;
    if(!ok[s.key]) left++;
    var x=30+(i%2)*780, y=148+((i/2)|0)*92, w=760;
    c.roundRect(x,y,w,82,8,PANEL);
    if(ok[s.key]) c.strokeRoundRect(x,y,w,82,8,2,LEVEL_COL.ok);
    c.text(it[1], x+18, y+36, 22, INK, {font:'bold',literal:true});
    c.text(ok[s.key]?'confirmat':'de confirmat', x+18, y+64, 17, ok[s.key]?LEVEL_COL.ok:MUT, {font:'label',literal:true});
    function box(bx,bw,label,on,run,key){ if(on) c.roundRect(bx,y+16,bw,50,8,RED); else c.strokeRoundRect(bx,y+16,bw,50,8,1,RED); mid(c,label,bx+bw/2,y+49,22,INK); c.target(bx,y+8,bw,66,run,key,8); }
    if(s.key==='vehicle_traction'){
      [['2WD','RWD / 2WD'],['4WD','AWD / 4WD']].forEach(function(o,n){ box(x+w-420+n*206, 196, o[1], !!ok[s.key] && st.get(s.key)===o[0], function(){ st.set(s.key,o[0]); done(s.key); }, 'setup:'+o[0]); });
      return;
    }
    box(x+w-420, 70, '-', false, function(){ step(s,-1); }, 'setup-:'+s.key);
    var val=s.type==='number' ? st.get(s.key)+' rpm' : String(st.display(s.key)).split(' (')[0];
    box(x+w-340, 250, clipText(c,val,22,230,'bold'), false, function(){ done(s.key); }, 'setup=:'+s.key);
    box(x+w-80, 70, '+', false, function(){ step(s,1); }, 'setup+:'+s.key);
  });
  if(left){ c.strokeRoundRect(500,436,600,50,8,1,LINE); mid(c,'Mai ai '+left+' de confirmat',800,469,22,MUT); }
  else { c.roundRect(500,436,600,50,8,RED); mid(c,'SALVEAZA SI ALEGE BORDUL',800,469,24,[255,255,255,255]); c.target(500,428,600,66, function(){ engine.finishSetup(); }, 'setup:save', 8); }
}

function drawLauncher(c, engine){
  if(!engine.setupDone){ drawTop(c, engine); drawSetup(c, engine); return; }
  drawHome(c, engine);   // ui_home.js (isi sterge singur ecranul)
}
var drawHome=require('./ui_home.js')({ Canvas:CanvasMod.Canvas, picture:picture, clip:clipText, levelColors:LEVEL_COL, log:function(t){ DBG(t); } });

/* SETTINGS: setarile aplicatiei, cu - si + */
var SETNAMES={ demo:'Date demo', fps:'FPS', scan_hu:'Scanare headunit la pornire', banda_jos:'Acopera banda de jos BMW', gpu_text:'Texte pe placa video', gpu:'Ace pe placa video', netezire:'Netezire', rezervor:'Rezervor', hp:'Putere maxima', nm:'Cuplu maxim', unit_temp:'Temperatura', unit_speed:'Viteza', unit_dist:'Distanta', unit_power:'Putere', widget_next:'Urmatorul widget', widget_auto:'Widget automat', waze_fps:'Harta Waze (cadre/s)', fus_orar:'Fus orar', shift_start:'Start shift lights', shift_stop:'Stop shift lights', vehicle_traction:'Tractiune (2WD/4WD)' };
function drawSettings(c, engine){
  drawTop(c, engine);
  var st=engine.settingsObj, all=(st&&st.schema)||[], PER=14, list=all.filter(function(s){ return s.key!=='shift_start' && s.key!=='shift_stop'; }), hasShift=list.length<all.length;
  if(hasShift) list.unshift({ key:'__shift', type:'shift' });
  list.unshift({ key:'__refresh', type:'refresh' });
  var npg=Math.max(1,Math.ceil(list.length/PER)), pages=npg+(hasShift?1:0), pg=Math.max(0,Math.min(pages-1, engine.setPage||0));
  engine.setPage=pg;
  if(!list.length) c.text('Setarile nu sunt disponibile aici.', 40, 200, 20, MUT, {font:'label',literal:true});
  function step(s, dir){
    if(s.type==='bool'){ st.set(s.key, !st.get(s.key)); return; }
    var v=s.type==='choice'?(s.options||[]).map(function(o){ return o[0]; }):(s.steps||[]); if(!v.length) return;
    var i=v.indexOf(st.get(s.key)); st.set(s.key, v[((i<0?0:i+dir)+v.length)%v.length]);
  }
  if(hasShift && pg===npg){ drawShiftSliders(c, st); pager(c, engine, pg, pages, 'setPage'); madeBy(c); return; }
  list.slice(pg*PER,pg*PER+PER).forEach(function(s,i){
    var x=30+(i>=7?780:0), y=116+(i%7)*52, w=760;
    c.roundRect(x,y,w,46,8,PANEL);
    if(s.type==='refresh'){
      var busy=Date.now()-(engine.refreshAt||0)<2500;
      c.text('Refresh clusters', x+16, y+30, 20, INK, {font:'label',literal:true});
      if(busy) c.roundRect(x+w-334,y+4,328,38,8,RED); else c.strokeRoundRect(x+w-334,y+4,328,38,8,2,RED);
      mid(c,busy?'REFRESHING...':'REFRESH',x+w-170,y+30,20,INK);
      c.target(x,y,w,46, function(){ engine.refreshAll(); }, 'set:refresh', 8); return;
    }
    if(s.type==='shift'){
      c.text('Shift lights', x+16, y+30, 20, INK, {font:'label',literal:true});
      c.text(st.get('shift_start')+' - '+st.get('shift_stop')+' rpm', x+w-600, y+30, 20, [110,190,255,255], {font:'label',literal:true});
      c.strokeRoundRect(x+w-334,y+4,328,38,8,2,RED); mid(c,'REGLEAZA',x+w-170,y+30,20,INK);
      c.target(x,y,w,46, function(){ engine.setPage=npg; }, 'set:shift', 8); return;
    }
    c.text(SETNAMES[s.key]||clipText(c,s.label,20,380), x+16, y+30, 20, INK, {font:'label',literal:true});
    if(s.key==='widget_next'){
      c.strokeRoundRect(x+w-334,y+4,328,38,8,2,RED); mid(c,'SCHIMBA',x+w-170,y+30,20,INK);
      c.target(x+w-334,y,328,46, function(){ engine.nextWidget('ecran setari'); }, 'set:'+s.key, 8); return;
    }
    function b(bx,label,dir){ c.strokeRoundRect(bx,y+4,56,38,8,1,RED); mid(c,label,bx+28,y+31,24,INK); c.target(bx,y,56,46, function(){ step(s,dir); }, 'set'+(dir<0?'-':'+')+':'+s.key, 8); }
    b(x+w-334,'-',-1); b(x+w-62,'+',1);
    var val=String(st.display(s.key)).split(' (')[0];
    mid(c, clipText(c,val,20,200,'bold'), x+w-170, y+30, 20, [110,190,255,255]);
  });
  pager(c, engine, pg, pages, 'setPage');
  madeBy(c);
}

/* doua slidere (start / stop), din 100 in 100 rpm: atingi bara pe valoarea dorita sau folosesti - / + */
function drawShiftSliders(c, st){
  var MIN=1000, MAX=7000, N=(MAX-MIN)/100+1, X=130, W=1340, cell=W/N;
  [['shift_start','START SHIFT LIGHTS',130,[255,170,40,255]],['shift_stop','STOP SHIFT LIGHTS',290,RED]].forEach(function(r){
    var key=r[0], y=r[2], v=+st.get(key)||5000, lo=key==='shift_stop' ? (+st.get('shift_start')||5000)+100 : MIN, hi=key==='shift_start' ? MAX-100 : MAX;
    function put(n){ st.set(key, Math.max(lo, Math.min(hi, n))); }
    c.roundRect(30,y,1540,130,8,PANEL);
    c.text(r[1], 46, y+32, 22, INK, {font:'bold',literal:true}); mid(c, v+' rpm', 800, y+34, 28, [110,190,255,255]);
    for(var i=0;i<N;i++){ (function(n){
      var x=X+i*cell, sel=n===v;
      c.fillRect(Math.round(x), y+(sel?46:54), Math.max(2,Math.floor(cell)-3), sel?48:32, (n<lo||n>hi)?[40,40,44,255]:(n<=v?r[3]:[70,70,78,255]));
      if(n>=lo && n<=hi) c.target(Math.round(x), y+44, Math.ceil(cell), 56, function(){ put(n); }, 'sl:'+key+':'+n, 2);
    })(MIN+i*100); }
    for(var k=1;k<=7;k++) mid(c, String(k*1000), X+((k*1000-MIN)/100+0.5)*cell, y+118, 16, MUT);
    [[46,'-',-100],[1494,'+',100]].forEach(function(b){ c.strokeRoundRect(b[0],y+50,60,42,8,1,RED); mid(c,b[1],b[0]+30,y+80,26,INK); c.target(b[0],y+46,60,52, function(){ put((+st.get(key)||5000)+b[2]); }, 'sl'+b[1]+':'+key, 8); });
  });
  c.text('Intre start si stop luminile se aprind pe rand. Peste stop clipesc toate. Sub start nu se deseneaza.', 30, 448, 18, MUT, {font:'label',literal:true});
}

/* detaliile unei erori: o singura poza */
function drawError(c, engine){
  drawTop(c, engine);
  c.fillRect(30,112,1540,370,[12,12,14,255]); c.strokeRoundRect(30,112,1540,370,4,1,LINE);
  var lines=engine.errorLines();
  for(var i=0;i<lines.length && i<15;i++){ var ln=lines[i], h=ln.indexOf('===')===0; c.text(clipText(c,h?ln.slice(4):ln,19,1500), 46, 138+i*24, 19, h?[255,200,90,255]:INK, {font:h?'bold':'label',literal:true}); }
  c.text('Fotografiaza ecranul asta si trimite-mi poza.', 30, 510, 18, MUT, {font:'label',literal:true});
  madeBy(c);
}

/* ecranul LOGURI / DIAGNOSTIC: buton mare de trimis + codul rezultat */
function drawLogs(c, engine){
  c.clear(BG);
  c.fillRect(0,0,1600,56,[26,26,26,255]); c.fillRect(0,56,1600,3,RED);
  c.text('Logs / Dev', 30, 40, 30, INK, {font:'bold',literal:true});
  c.roundRect(1230, 8, 180, 42, 10, PANEL); c.strokeRoundRect(1230,8,180,42,10,1,RED);
  c.text('Headunit', 1268, 39, 22, INK, {font:'bold',literal:true});
  c.target(1230,8,180,42, function(){ engine.ui.tab='hu'; }, 'open:hu', 10);
  // buton Inapoi
  c.roundRect(1430, 8, 140, 42, 10, PANEL); c.strokeRoundRect(1430,8,140,42,10,1,LINE);
  c.text('< Inapoi', 1448, 39, 22, INK, {font:'bold',literal:true});
  c.target(1430,8,140,42, function(){ engine.ui.tab='boards'; }, 'logs:back', 10);
  var st=engine.logState||{}, busy=!!st.sending;
  var mode=engine.logMode||'live', by=68, bh=48, bx=30, gap=10, x=bx;
  function btn(label, w, on, key, cb){
    c.roundRect(x,by,w,bh,12, on?RED:PANEL_ACT); if(!on) c.strokeRoundRect(x,by,w,bh,12,2,cb?RED:LINE);
    c.text(label, x+w/2-tw(c,label,24)/2, by+32, 24, INK, {font:'bold',literal:true});
    if(cb) c.target(x,by,w,bh, cb, key, 10);
    x+=w+gap;
  }
  var isData=mode==='data'||mode==='report';
  btn('DRUM', 150, mode==='drum', 'logs:drum', function(){ engine.logMode='drum'; engine.logPage=0; });
  btn('LIVE', 150, mode==='live', 'logs:live', function(){ engine.logMode='live'; engine.liveFrozen=false; });
  btn('LAG', 150, mode==='lag', 'logs:lag', function(){ engine.logMode='lag'; engine.logPage=0; });
  btn('CRASH', 150, mode==='crash', 'logs:crash', function(){ engine.logMode='crash'; engine.logPage=0; });
  btn('CITIRE DATE', 230, isData, 'logs:data', function(){ engine.logMode='data'; engine.logPage=0; });
  if(isData){
    var on=engine.recording&&engine.recording();
    btn(on?'STOP CITIRE':'START CITIRE', 260, !!on, 'logs:rec', function(){ if(engine.recording()) engine.recStop(); else engine.recStart(); engine.logMode='data'; engine.logPage=0; });
    btn('RAPORT', 160, mode==='report', 'logs:show', function(){ engine.logMode='report'; engine.logPage=0; engine.showLogs(); });
  }
  // paginare: 15 randuri pe pagina, text mare ca sa se citeasca din poza
  var PER=15, lines=[], src=[];
  if(mode==='drum'){
    src=engine.trip ? engine.trip.lines().map(function(x){ return x.slice(0,118); }) : ['raportul de drum nu e disponibil'];
    btn('DRUM NOU', 220, false, 'logs:dnew', function(){ if(engine.trip) engine.trip.reset(); engine.logPage=0; });
  } else if(mode==='lag') src=engine.lagLines();
  else if(mode==='data') src=engine.dataLines();
  else if(mode==='live'){
    if(!engine.liveFrozen || !engine.liveCache) engine.liveCache=engine.liveLines();
    src=engine.liveCache;
    btn(engine.liveFrozen?'PORNESTE':'INGHEATA', 250, !!engine.liveFrozen, 'logs:freeze', function(){ engine.liveFrozen=!engine.liveFrozen; });
  } else if(mode==='crash') src=engine.crashLines();
  else if(engine.logReport) src=String(engine.logReport).split('\n');
  src.forEach(function(s){ while(s.length>118){ lines.push(s.slice(0,118)); s='   '+s.slice(118); } lines.push(s); });
  var pages=Math.max(1,Math.ceil(lines.length/PER)), pg=mode==='live'?0:Math.max(0,Math.min(pages-1, engine.logPage||0));
  if(mode!=='live') engine.logPage=pg;
  if(mode!=='live' && pages>1){
    x=1330;   // sagetile au mereu loc fix pe ecran (inainte ieseau in afara si nu se ajungea la ele)
    btn('<', 80, false, 'logs:prev', pg>0?function(){ engine.logPage=pg-1; }:null);
    btn('>', 80, false, 'logs:next', pg<pages-1?function(){ engine.logPage=pg+1; }:null);
    c.text((pg+1)+'/'+pages, x+4, by+32, 22, MUT, {font:'bold',literal:true});
  }
  var ry=by+bh+22;
  var hint=mode==='drum'?'Conduci 10-15 minute, apoi faci poza la fiecare pagina (sageti). Raportul ramane salvat.':mode==='live'?'Se actualizeaza singur. INGHEATA opreste imaginea ca sa faci poza.':mode==='lag'?'Dupa un lag, fa o poza aici.':mode==='crash'?'Dupa o cadere, fa o poza aici.':mode==='data'?(engine.recording()?'Citesc... apasa functia in masina, apoi STOP CITIRE.':'START CITIRE, apasa functia in masina, STOP CITIRE, apoi fa poza si spune-mi ce ai apasat.'):'Fotografiaza paginile.';
  c.text(st.status||hint, bx, ry, 18, MUT, {font:'label',literal:true});
  var yy=ry+10, lh=23, top=yy;
  c.fillRect(20, top, 1560, PER*lh+10, [12,12,14,255]); c.strokeRoundRect(20,top,1560,PER*lh+10,2,1,LINE);
  for(var i=0;i<PER;i++){ var ln=lines[pg*PER+i]; if(ln==null) break;
    var hdr=/^(===|>>> )/.test(ln), hib=/^(=== HIBRID|HIB )/.test(ln), bad=/^(VERDICT|!!!|CADERE|jurnal:)/.test(ln);
    c.text(ln, 32, top+19+i*lh, 20, bad?RED:(hib?[110,190,255,255]:(hdr?[255,200,90,255]:INK)), {font:'label',literal:true}); }
}

/* ecranul HEADUNIT: doar ce am citit din masina, pe sectiuni */
function drawHeadunit(c, engine){
  c.clear(BG);
  c.fillRect(0,0,1600,56,[26,26,26,255]); c.fillRect(0,56,1600,3,RED);
  c.text('Headunit', 30, 40, 30, INK, {font:'bold',literal:true});
  function btn(x,y,w,h,label,on,key,cb){
    c.roundRect(x,y,w,h,10, on?RED:PANEL_ACT); if(!on) c.strokeRoundRect(x,y,w,h,10,2,cb?RED:LINE);
    c.text(label, x+w/2-tw(c,label,22)/2, y+h/2+8, 22, cb||on?INK:MUT, {font:'bold',literal:true});
    if(cb) c.target(x,y,w,h, cb, key, 10);
  }
  var state=engine.huState(), run=state.indexOf('ruleaza')===0;
  btn(200,8,260,42, run?'SCANEAZA...':'SCANEAZA', true, 'hu:scan', run?null:function(){ engine.startScan(); });
  btn(1430,8,140,42,'< Inapoi',false,'hu:back', function(){ engine.ui.tab='logs'; });
  var sec=engine.huSec||'rez';
  [['rez','REZUMAT'],['gfx','GRAFICA'],['apps','APLICATII'],['par','PARAMETRI'],['sig','SEMNALE']].forEach(function(s,i){
    btn(30+i*232,68,222,46, s[1], sec===s[0], 'hu:'+s[0], function(){ engine.huSec=s[0]; engine.huPage=0; }); });
  var PER=14, lines=engine.huLines(sec), pages=Math.max(1,Math.ceil(lines.length/PER)), pg=Math.max(0,Math.min(pages-1, engine.huPage||0));
  engine.huPage=pg;
  btn(1200,68,130,46,'< PREC',false,'hu:prev', pg>0?function(){ engine.huPage=pg-1; }:null);
  btn(1340,68,130,46,'URM >',false,'hu:next', pg<pages-1?function(){ engine.huPage=pg+1; }:null);
  c.text((pg+1)+'/'+pages, 1490, 99, 22, MUT, {font:'bold',literal:true});
  c.text('stare: '+state, 30, 137, 19, MUT, {font:'label',literal:true});
  var top=148, lh=25;
  c.fillRect(20, top, 1560, PER*lh+12, [12,12,14,255]); c.strokeRoundRect(20,top,1560,PER*lh+12,2,1,LINE);
  for(var i=0;i<PER;i++){ var ln=lines[pg*PER+i]; if(ln==null) break; var y=top+22+i*lh;
    if(typeof ln!=='string'){ c.text(ln[0], 44, y, 20, INK, {font:'label',literal:true}); c.text(ln[1], 800, y, 20, sec==='par'?INK:[110,190,255,255], {font:'label',literal:true}); continue; }
    var hdr=ln.indexOf('===')===0, bad=ln.indexOf('!!!')===0;
    if(hdr) c.fillRect(22, y-19, 1556, lh, [40,40,46,255]);
    c.text(hdr?ln.slice(4):ln, hdr?32:44, y, 20, bad?RED:(hdr?[255,200,90,255]:INK), {font:hdr?'bold':'label',literal:true}); }
}

DBG('inainte de mgu.run');
mgu.run({
  // autostart: porneste motorul si il tine viu; returnat -> ctx.background in start()
  background: function(bg){ DBG('background()'); return startEngine(bg); },
  start: function(ctx){
    DBG('start() reason=' + (ctx && ctx.app && ctx.app.startReason));
    var log = ctx.log || { info:function(){}, warn:function(){}, error:function(){} };
    var engine = ctx.background || startEngine(ctx);   // refoloseste motorul (sau il porneste daca s-a deschis primul)
    engine.settingsObj = ctx.settings;
    try {
      var drawnKey='', drawnAt=0, tickAt=0;
      if(ctx.onLayout) ctx.onLayout(function(){ drawnKey=''; });   // alta asezare (inaltime) -> redesenam imediat
      ctx.loop('MAIN', 4, function(){
        var st=engine.gpuState?engine.gpuState():null, busy=engine.preparing&&engine.preparing();
        if(engine.ui.tab==='boards' && !busy && engine.thumbStep) engine.thumbStep();   // o bucata de miniatura, nu in timp ce pregatim ceasul
        var now=Date.now(), L=engine.logState||{};
        var key=[engine.ui.tab, engine.selectedId, engine.thumbsVer, engine.boardsVer||0, L.at, L.status, L.sending, (engine.logReport||'').length, engine.logPage||0, engine.logMode, engine.liveFrozen, engine.crashVer||0, engine.huSec, engine.huPage||0, engine.ui.tab==='hu'?engine.huState():0, engine.huSavedAt||0, engine.boardPage||0, engine.motor||'', engine.setPage||0, engine.setupRev||0, engine.setupDone?1:0, Date.now()-(engine.refreshAt||0)<2500?1:0, engine.lagVer||0, engine.ui.tab==='boards'?engine.loadCarPhoto():0, engine.recVer||0, JSON.stringify(engine.status()), engine.settingsObj?JSON.stringify(engine.settingsObj.values):0,
          (engine.ui.tab==='logs' && ((engine.logMode==='live' && !engine.liveFrozen) || engine.logMode==='lag' || engine.logMode==='drum' || (engine.logMode==='data' && engine.recording()))) ? (now/1000)|0 : 0].join('|');   // LIVE: o data pe secunda
        var reopened=now-tickAt>1000; tickAt=now;
        if(key===drawnKey && !reopened && now-drawnAt<(engine.ui.tab==='boards'?15000:3000)) return;   // ecranul cu fundal foto costa mai mult de desenat
        drawnKey=key; drawnAt=now;
        var c=ctx.canvas(1600,520);
        try { var tab=engine.ui.tab; if(tab==='logs') drawLogs(c, engine); else if(tab==='hu') drawHeadunit(c, engine); else if(tab==='set') drawSettings(c, engine); else if(tab==='err') drawError(c, engine); else drawLauncher(c, engine); } catch(e){ DBG('ecran: '+(e&&e.message||e)); log.warn('ecran: '+(e&&e.stack||e)); drawCrash(c, e); }
        ctx.ui.image('MAIN_GFX', c); });
      DBG('launcher pornit');
    } catch(e){ log.warn('launcher: '+(e&&e.message||e)); DBG('launcher EROARE: '+(e&&e.message||e)); }
    DBG('start() terminat');
  }
});
DBG('mgu.run apelat (gata sincron)');
