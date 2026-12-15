'use strict';
/* ============================================================================
   bmwcodari.ro Clusters - main.js  (MGU ID7/ID8)

   Ecran central = LAUNCHER de borduri (ca "Bordurile mele" din configurator):
   lista bordurilor, apesi pe unul -> se pune pe ceasuri. Tema de culori
   bmwcodari.ro (fundal inchis, accent rosu).

   Lant cluster: Car (semnale reale) -> buildSig -> render_design.js deseneaza
   bordul 1:1 pe un Canvas 1920x720 -> cluster-render primeste pixelii.

   Alegerea bordului: 1) VIN (borduri private), 2) selectia de pe masina
   (persistata in dataDir/selected.json), 3) "active" din designs.json, 4) OFF.
   ============================================================================ */

var fs = require('fs');
/* ---- DIAGNOSTIC: urme de pornire vizibile fara logul propriu al app-ului.
   console.error -> ajunge in jurnalul oapcontroller (journalctl). In plus
   scriem in /tmp/bmwcodari_boot.log (usor de citit pe ENET). Scoatem dupa ce
   gasim cauza blocajului la "se incarca". ---- */
function DBG(m){
  try { console.error('BWCDBG ' + m); } catch(e){}
  try { fs.appendFileSync('/tmp/bmwcodari_boot.log', new Date().toISOString() + ' ' + m + '\n'); } catch(e){}
}
DBG('main.js incarcat (v0.4.11)');
var mgu = require('./kit/mgu');
var Car = require('./kit/car');
var CanvasMod = require('./kit/canvas');
var ClusterRenderMod = require('./cluster_render_client.js');
var ClusterRender = ClusterRenderMod.ClusterRender;
var DEFAULT_PATH = ClusterRenderMod.DEFAULT_PATH || '/dev/shm/cluster-render/render.sock';
var makeRenderer = require('./render_design.js');
var data = require('./designs.json');
var Waze = null; try { Waze = require('./waze.js'); } catch(e){ /* waze optional */ }

var W = 1920, H = 720, PUSH_MS = 90;   // panou complet; ~11 fps

/* ---- tema bmwcodari.ro ---- */
var BG='#141414', PANEL=[30,30,30,255], PANEL_ACT=[38,22,20,255],
    LINE=[60,60,64,255], INK=[244,246,247,255], MUT=[150,155,160,255],
    RED=[214,45,20,255], BLUE=[120,140,170,255];

function byId(id){ var a=data.designs||[]; for(var i=0;i<a.length;i++) if(a[i].id===id) return a[i]; return null; }

/* ---- mod de condus BMW (wire) -> index in lista noastra ---- */
var DM = { 1:5, 4:0, 7:2 };  // 1 Sport->SPORT(5), 4 Comfort->COMFORT(0), 7 Eco Pro->ECO PRO(2)
function gearNum(d){ if(typeof d.gear==='number') return d.gear; if(d.stage==='R')return -1; return 0; }
function redlineFor(dz){ return ({petrol:7000,diesel:6000,hybrid:7000})[(dz&&dz.engine)||'petrol']; }

mgu.run({
  background: function(bg){ DBG('background() apelat (autostart)'); },
  start: function(ctx){
    DBG('start() apelat, startReason=' + (ctx && ctx.app && ctx.app.startReason));
    var log = ctx.log || { info:function(){}, warn:function(){}, error:function(){} };
    var R = makeRenderer(CanvasMod);
    var cv = new CanvasMod.Canvas(W, H);
    var curVin = '';

    /* ---- selectia de pe masina (persistata) ---- */
    var SEL = (ctx.dataDir || '.') + '/selected.json';
    var selectedId = null;
    try { selectedId = (JSON.parse(fs.readFileSync(SEL,'utf8'))||{}).id || null; } catch(e){}
    function persistSel(){ try { fs.writeFileSync(SEL, JSON.stringify({ id: selectedId })); } catch(e){ log.warn('selected: '+(e&&e.message||e)); } }

    function pickDesign(){
      var vin=(curVin||'').toUpperCase();
      for(var i=0;i<(data.vehicles||[]).length;i++){ var v=data.vehicles[i], want=(v.vin||'').toUpperCase();
        if(want&&vin&&(vin===want||vin.slice(-want.length)===want)) return v.design==='OFF'?null:(byId(v.design)||null); }
      if(selectedId){ var s=byId(selectedId); if(s) return s; }
      if(data.active){ var d=byId(data.active); if(d) return d; }
      return null;
    }

    var curDesign = pickDesign();
    log.info(curDesign ? ('bmwcodari: bord "'+(curDesign.name||curDesign.id)+'"') : 'bmwcodari: OFF');

    /* ================= ECRAN CENTRAL: LAUNCHER DE BORDURI ================= */
    function onPick(id){
      selectedId = (id===selectedId) ? null : id;   // re-apasarea bordului activ = OFF
      persistSel();
      curDesign = selectedId ? byId(selectedId) : null;
      if(curDesign){ try { car.setRedline(redlineFor(curDesign)); } catch(e){} }
      try { rehostMap(); } catch(e){ log.warn('rehost: '+(e&&e.message||e)); }
      log.info('bmwcodari: selectat '+(curDesign?('"'+(curDesign.name||curDesign.id)+'"'):'OFF'));
    }

    function tw(c,s,sz){ try { return c.textWidth(s,sz,{font:'bold',literal:true}); } catch(e){ return s.length*sz*0.55; } }

    function drawLauncher(c){
      c.clear(BG);
      // antet
      c.fillRect(0,0,1600,104,[26,26,26,255]);
      c.fillRect(0,104,1600,3,RED);
      c.text('bmwcodari', 40, 64, 40, RED, {font:'bold',literal:true});
      c.text('.ro', 40+tw(c,'bmwcodari',40), 64, 40, INK, {font:'bold',literal:true});
      c.text('Alege bordul - apasa pentru a-l pune pe ceasuri', 40, 92, 20, MUT, {font:'label',literal:true});

      var boards = data.designs || [];
      if(!boards.length){ c.text('Niciun bord. Trimite din Configurator (buton UPDATE).', 40, 210, 26, [255,180,70,255], {font:'label',literal:true}); return; }

      var n=Math.min(boards.length,9), cols=3, rows=Math.ceil(n/cols);
      var x0=40,y0=132,gap=22, areaW=1520, areaH=520-y0-18;
      var cw=(areaW-gap*(cols-1))/cols, ch=(areaH-gap*(rows-1))/rows, big=ch>150;
      for(var i=0;i<n;i++){
        var b=boards[i], col=i%cols, row=(i/cols)|0;
        var x=x0+col*(cw+gap), y=y0+row*(ch+gap), active=(b.id===selectedId);
        c.roundRect(x,y,cw,ch,16, active?PANEL_ACT:PANEL);
        if(active) c.strokeRoundRect(x,y,cw,ch,16,3,RED); else c.strokeRoundRect(x,y,cw,ch,16,1,LINE);
        var nm=(b.name||b.id); if(nm.length>22) nm=nm.slice(0,21)+'…';
        c.text(nm, x+22, y+(big?60:44), big?30:25, INK, {font:'bold',literal:true});
        c.text(((b.root||[]).length)+' straturi', x+22, y+(big?100:72), 18, MUT, {font:'label',literal:true});
        if(active){
          c.roundRect(x+cw-128, y+16, 112, 34, 8, RED);
          c.text('✓ ACTIV', x+cw-114, y+40, 20, INK, {font:'bold',literal:true});
        } else {
          c.text('apasa pentru a activa', x+22, y+ch-18, 17, BLUE, {font:'label',literal:true});
        }
        (function(id){ c.target(x,y,cw,ch, function(){ onPick(id); }, 'board:'+id, 14); })(b.id);
      }
      // subsol: status OFF
      if(!selectedId && !data.active) c.text('Niciun bord activ -> cluster din fabrica', 40, 512, 18, MUT, {font:'label',literal:true});
    }

    try { ctx.loop('MAIN', 4, function(){ var c=ctx.canvas(1600,520); drawLauncher(c); ctx.ui.image('MAIN_GFX', c); }); DBG('bucla launcher pornita'); }
    catch(e){ log.warn('launcher: '+(e&&e.message||e)); DBG('launcher EROARE: '+(e&&e.message||e)); }

    /* ===== SEMNALE + RANDARE PE CLUSTER (IZOLAT) =====
       Tot subsistemul cluster-render/car/waze e invelit in try/catch si are
       handler de 'error', ca sa nu poata arunca niciodata o exceptie
       neprinsa (kit-ul face uncaughtException -> exit(1), adica app ucis
       inainte sa se incarce ecranul). Daca pica aici, ecranul-launcher ramane. */
    var car=null, buildSig=null, cr=null, waze=null, layer=0, last=0, mapHosted=false;
    function rehostMap(){
      if(!waze || !cr || !buildSig) return;
      var mr=null; try { if(curDesign) mr=R.mapRect(curDesign, buildSig({demo:false})); } catch(e){}
      try { waze.want(!!mr); } catch(e){}
      if(cr.ready && cr.hostLayers){
        try {
          if(mr){ cr.host('panel', { target:'map', x:mr.x, y:mr.y, w:mr.w, h:mr.h }); mapHosted=true; }
          else if(mapHosted){ if(cr.unhost) cr.unhost('map'); mapHosted=false; }
        } catch(e){ log.warn('host: '+(e&&e.message||e)); }
      }
    }
    try {
      var ext = { ambient:null, fuelL:null, rangeKm:null, drive:null, tempUnit:1 };
      var extra = {
        'de.bmw.infrastructure.EnvironmentalInformation': { 'ExteriorTemperature': function(v){ if(v&&v.temperatureExterior!=null) ext.ambient=v.temperatureExterior*0.5-40; }, '$pollMs':5000 },
        'de.bmw.infotainment.KombiIF': { 'statusRangeTankStatus': function(v){ if(v){ if(v.fluidLevelFuelTank!=null)ext.fuelL=v.fluidLevelFuelTank; if(v.range!=null)ext.rangeKm=v.range; } }, '$pollMs':5000 },
        'de.bmw.infotainment.drivingexcitement.FES': { 'statusFESVehicleDynamicSwitchHMI': function(v){ if(v&&v.actualValueModeDrivingExperience!=null)ext.drive=v.actualValueModeDrivingExperience; } },
        'de.bmw.infotainment.vehicle.Vehicle': { 'statusNewCurrentUnitsStatusExt': function(v){ if(v&&v.unitOfMeasurementTemperature!=null)ext.tempUnit=v.unitOfMeasurementTemperature; }, '$pollMs':10000 }
      };

      buildSig = function(d){
        var now=new Date();
        var torque=(typeof d.torque==='number')?d.torque:0, rpm=d.rpm||0;
        var kw = Math.max(0, torque*rpm/9549);
        var fuelPct = (ext.fuelL!=null)? Math.max(0,Math.min(100, ext.fuelL)) : (d.demo? 60 : 0);
        var driveIdx = (ext.drive!=null && DM[ext.drive]!=null)? DM[ext.drive] : 0;
        var prog = 0;
        if(d.stage==='R') prog=3; else if(d.stage==='N'||d.stage==='P') prog=2;
        else if(d.program==='M') prog=4; else if(d.program==='S') prog=1; else prog=0;
        var gn=gearNum(d), cutie=0;
        if(d.stage==='R') cutie=8; else if(gn>=1&&gn<=8) cutie=gn-1; else cutie=0;
        return {
          viteza: d.speed||0, turatie: rpm,
          temp_apa: (d.coolant==null? (d.demo?90:0) : d.coolant),
          temp_ext: (ext.ambient!=null? ext.ambient : (d.demo?12:0)),
          combustibil: fuelPct, treapta: gearNum(d), treapta_manual: prog, treapta_cutie: cutie,
          putere: kw, km: (ext.rangeKm!=null? ext.rangeKm : 0),
          procent_baterie: 0, kw_baterie: 0, consum: 0, consum_med: 0, consum_tip: 0,
          mod_condus: driveIdx, nume_strada: '',
          units: { speed:'kmh', temp:(ext.tempUnit===0?'f':'c'), power:'hp', dist:'km' },
          ora: { h: now.getHours(), m: now.getMinutes() }
        };
      };

      car = new Car(ctx, ['rpm','speed','temps','gear','torque'], extra);
      try { car.setRedline(redlineFor(curDesign)); } catch(e){}
      if(car.on) car.on('error', function(e){ log.warn('car error: '+(e&&e.message||e)); });

      if(Waze){ try { waze = new Waze({ dataDir: ctx.dataDir }, log, function(){}); waze.start(); } catch(e){ log.warn('waze init: '+(e&&e.message||e)); waze=null; } }

      cr = new ClusterRender(ctx.spec.id, DEFAULT_PATH);
      // ESENTIAL: fara handler de 'error', o eroare de socket arunca si ucide app-ul
      cr.on('error', function(e){ log.warn('cluster-render error: '+(e&&e.message||e)); });
      cr.on('ready', function(){
        try {
          layer = cr.image({ target:'panel', klass:'overlay', z:50, x:0, y:0, w:W, h:H, iw:W, ih:H });
          log.info('bmwcodari: layer='+layer+(layer?'':' (REFUZAT - klass/pool)'));
          if(waze){ waze.hosting(cr.hostLayers===true); rehostMap(); }
        } catch(e){ log.warn('ready: '+(e&&e.message||e)); }
      });
      cr.on('hosting', function(target, ev){ try { if(waze && target==='map') waze.hostState(ev&&ev.state, ev&&ev.reason); } catch(e){} });
      cr.connect();

      car.onSample(function(d){
        var now=Date.now(); if(!layer||!cr.ready||now-last<PUSH_MS) return; last=now;
        try {
          if(curDesign) R.render(cv, curDesign, buildSig(d));
          else cv.d.fill(0);                 // OFF: panou transparent -> cluster din fabrica
          cr.pixels(layer, null, Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length));
        } catch(e){ log.warn('render: '+(e&&e.message||e)); }
      });
      DBG('cluster-render setup gata');
    } catch(e){ log.warn('cluster setup: '+(e&&e.message||e)); DBG('cluster setup EROARE: '+(e&&e.message||e)); }
    DBG('start() terminat normal');
  }
});
