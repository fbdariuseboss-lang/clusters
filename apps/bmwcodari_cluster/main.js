'use strict';
/* ============================================================================
   bmwcodari.ro Clusters - main.js  (MGU ID7/ID8)
   Randeaza bordul facut in configurator 1:1 pe cluster, cu DATE REALE.

   Lant: Car (semnale reale, cu DEMO MODE) -> construieste `sig` (viteza,
   turatie, temp, treapta, mod condus, temp exterioara, combustibil, ora...)
   -> render_design.js deseneaza designul pe un Canvas 1920x720
   -> cluster-render primeste pixelii (socket).

   Bordul se alege: 1) dupa VIN (borduri private), 2) bordul "activ" selectat
   in aplicatie, 3) altfel FABRICA (nimic). designs.json vine prin UPDATE din
   configurator si contine layerele (root).
   ============================================================================ */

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

/* ---- alegerea bordului ---- */
function byId(id){ var a=data.designs||[]; for(var i=0;i<a.length;i++) if(a[i].id===id) return a[i]; return null; }
var curVin = '';
function pickDesign(){
  var vin=(curVin||'').toUpperCase();
  for(var i=0;i<(data.vehicles||[]).length;i++){ var v=data.vehicles[i], want=(v.vin||'').toUpperCase();
    if(want&&vin&&(vin===want||vin.slice(-want.length)===want)) return v.design==='OFF'?null:(byId(v.design)||null); }
  if(data.active){ var d=byId(data.active); if(d) return d; }
  return null;  // fabrica
}

/* ---- mod de condus BMW (wire) -> index in lista noastra ---- */
var DM = { 1:5, 4:0, 7:2 };  // 1 Sport->SPORT(5), 4 Comfort->COMFORT(0), 7 Eco Pro->ECO PRO(2)
function gearNum(d){ if(typeof d.gear==='number') return d.gear; if(d.stage==='R')return -1; return 0; }

mgu.run({
  background: function(bg){},
  start: function(ctx){
    var log = ctx.log || { info:function(){}, warn:function(){}, error:function(){} };
    var design = pickDesign();
    log.info(design ? ('bmwcodari: bord "'+(design.name||design.id)+'" cu '+((design.root||[]).length)+' straturi') : 'bmwcodari: OFF -> bord din fabrica');

    /* ---- ecran central (status) - ca sa nu fie gol cand deschizi aplicatia ---- */
    try {
      var sc = ctx.canvas(1600, 520);
      ctx.loop('MAIN', 2, function(){
        sc.clear('#0a0e14');
        sc.roundRect(40,40,1520,440,22,[18,24,34,255]);
        sc.text('bmwcodari.ro Clusters', 80, 128, 46, [255,255,255,255], {font:'bold',literal:true});
        if(design){
          sc.text('Bord activ: '+(design.name||design.id), 80, 214, 30, [57,217,138,255], {font:'label',literal:true});
          sc.text('Bordul se afiseaza pe ceasuri. Aceasta pagina e doar status.', 80, 272, 24, [160,170,185,255], {font:'label',literal:true});
        } else {
          sc.text('Niciun bord activ - cluster din fabrica', 80, 214, 30, [255,180,70,255], {font:'label',literal:true});
          sc.text('In Configurator: "Activeaza pe masini" apoi UPDATE,', 80, 272, 24, [200,208,220,255], {font:'label',literal:true});
          sc.text('apoi pe masina: Store -> actualizeaza bmwcodari.ro Clusters.', 80, 312, 24, [200,208,220,255], {font:'label',literal:true});
        }
        ctx.ui.image('MAIN_GFX', sc);
      });
    } catch(e){ log.warn('status: '+(e&&e.message||e)); }

    if(!design) return;  // fara bord activ: doar ecranul de status, nimic pe cluster

    var R = makeRenderer(CanvasMod);
    var cv = new CanvasMod.Canvas(W, H);

    /* semnale extra (temp exterioara, combustibil, mod condus, unitati) */
    var ext = { ambient:null, fuelL:null, rangeKm:null, drive:null, tempUnit:1 };
    // interfete SOME/IP confirmate pe bench (run-app.js):
    var extra = {
      'de.bmw.infrastructure.EnvironmentalInformation': { 'ExteriorTemperature': function(v){ if(v&&v.temperatureExterior!=null) ext.ambient=v.temperatureExterior*0.5-40; }, '$pollMs':5000 },
      'de.bmw.infotainment.KombiIF': { 'statusRangeTankStatus': function(v){ if(v){ if(v.fluidLevelFuelTank!=null)ext.fuelL=v.fluidLevelFuelTank; if(v.range!=null)ext.rangeKm=v.range; } }, '$pollMs':5000 },
      'de.bmw.infotainment.drivingexcitement.FES': { 'statusFESVehicleDynamicSwitchHMI': function(v){ if(v&&v.actualValueModeDrivingExperience!=null)ext.drive=v.actualValueModeDrivingExperience; } },
      'de.bmw.infotainment.vehicle.Vehicle': { 'statusNewCurrentUnitsStatusExt': function(v){ if(v&&v.unitOfMeasurementTemperature!=null)ext.tempUnit=v.unitOfMeasurementTemperature; }, '$pollMs':10000 }
    };

    var car = new Car(ctx, ['rpm','speed','temps','gear','torque'], extra);
    car.setRedline(({petrol:7000,diesel:6000,hybrid:7000})[design.engine||'petrol']);

    function buildSig(d){
      var now=new Date();
      var torque=(typeof d.torque==='number')?d.torque:0, rpm=d.rpm||0;
      var kw = Math.max(0, torque*rpm/9549);         // putere aproximativa kW
      var fuelPct = (ext.fuelL!=null)? Math.max(0,Math.min(100, ext.fuelL)) : (d.demo? 60 : 0);
      var driveIdx = (ext.drive!=null && DM[ext.drive]!=null)? DM[ext.drive] : 0;
      // treapta manual (program): index in ['D','S','N','R','M']
      var prog = 0;
      if(d.stage==='R') prog=3; else if(d.stage==='N'||d.stage==='P') prog=2;
      else if(d.program==='M') prog=4; else if(d.program==='S') prog=1; else prog=0;
      // treapta cutie: index in ['1'..'8','R','ELECTRIC']
      var gn=gearNum(d), cutie=0;
      if(d.stage==='R') cutie=8; else if(gn>=1&&gn<=8) cutie=gn-1; else cutie=0;
      return {
        viteza: d.speed||0,
        turatie: rpm,
        temp_apa: (d.coolant==null? (d.demo?90:0) : d.coolant),
        temp_ext: (ext.ambient!=null? ext.ambient : (d.demo?12:0)),
        combustibil: fuelPct,
        treapta: gearNum(d),
        treapta_manual: prog,
        treapta_cutie: cutie,
        putere: kw,
        km: (ext.rangeKm!=null? ext.rangeKm : 0),
        procent_baterie: 0,          // necesita UDS (hibrid) - de legat separat
        kw_baterie: 0,
        consum: 0,                   // necesita interfata de consum - de legat separat
        consum_med: 0,
        consum_tip: 0,
        mod_condus: driveIdx,
        nume_strada: '',             // necesita ghidarea nav - de legat separat
        units: { speed:'kmh', temp:(ext.tempUnit===0?'f':'c'), power:'hp', dist:'km' },
        ora: { h: now.getHours(), m: now.getMinutes() }
      };
    }

    /* ---- harta Waze on Cluster: daca bordul are un layer "map", lasam o
       fereastra (gaura transparenta in render_design) si cerem cluster-render
       sa gazduiasca harta "map" in acel dreptunghi (sub panoul nostru). ---- */
    var mapRect = null, waze = null;
    try { mapRect = R.mapRect(design, buildSig({ demo:false })); } catch(e){ log.warn('mapRect: '+(e&&e.message||e)); }
    if(mapRect && Waze){
      try {
        waze = new Waze({ dataDir: ctx.dataDir }, log, function(){ /* randam oricum la fiecare sample */ });
        waze.start(); waze.want(true);
        log.info('bmwcodari: harta Waze -> fereastra '+mapRect.x+','+mapRect.y+' '+mapRect.w+'x'+mapRect.h);
      } catch(e){ log.warn('waze init: '+(e&&e.message||e)); waze=null; }
    }

    var layer=0, last=0;
    var cr = new ClusterRender(ctx.spec.id, DEFAULT_PATH);
    cr.on('ready', function(){
      layer = cr.image({ target:'panel', klass:'overlay', z:50, x:0, y:0, w:W, h:H, iw:W, ih:H });
      log.info('bmwcodari: layer='+layer+(layer?'':' (REFUZAT - vezi klass/pool in README)'));
      if(waze && mapRect){
        try {
          waze.hosting(cr.hostLayers===true);
          if(cr.hostLayers) cr.host('panel', { target:'map', x:mapRect.x, y:mapRect.y, w:mapRect.w, h:mapRect.h });
        } catch(e){ log.warn('waze host: '+(e&&e.message||e)); }
      }
    });
    cr.on('hosting', function(target, ev){ if(waze && target==='map') waze.hostState(ev&&ev.state, ev&&ev.reason); });
    cr.connect();

    car.onSample(function(d){
      var now=Date.now(); if(!layer||!cr.ready||now-last<PUSH_MS) return; last=now;
      try {
        R.render(cv, design, buildSig(d));
        var buf = Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length);
        cr.pixels(layer, null, buf);
      } catch(e){ log.warn('render: '+(e&&e.message||e)); }
    });
  }
});
