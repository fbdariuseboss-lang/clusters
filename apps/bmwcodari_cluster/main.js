'use strict';
/* ============================================================================
   BMWCodari Cluster - main.js  (MGU ID7/ID8)  -- BAZA REALA DE TEST
   Potrivit pe API-ul REAL bimmer-lab (cluster_themes / kit / cluster_render_client).

   Ce face ACEASTA baza (dovedeste tot lantul pe masina):
     - se conecteaza la cluster-render (socket /dev/shm/cluster-render/render.sock)
     - creeaza UN strat overlay pe panel si scrie pixeli RGBA
     - citeste DATE REALE prin Car: viteza, turatie, temp apa, treapta
       (Car are DEMO MODE -> poti testa pe banc, fara sa conduci)
     - deseneaza viteza (font bitmap propriu), bara de turatie scalata dupa motor,
       bloc de temperatura colorat, treapta. Totul se misca cu datele reale.

   DE CE e minimala: pe cluster NU exista context canvas 2D. Desenezi in buffere
   RGBA. Randarea bogata a design-urilor din Cluster Studio (text/imagini/ace/masti)
   are nevoie de un rasterizer software -> iteratia urmatoare. Vezi README.

   ADAPTER / CONFIRMA: numele exacte din kit pot diferi pe versiunea ta de unitate;
   locurile sensibile sunt marcate.
   ============================================================================ */

var mgu = require('./kit/mgu');                         // kit/runtime/mgu.js la build
var Car = require('./kit/car');                         // kit/runtime/car.js la build
var ClusterRenderMod = require('./cluster_render_client.js'); // shared/, via app.json "shared"
var ClusterRender = ClusterRenderMod.ClusterRender;
var DEFAULT_PATH = ClusterRenderMod.DEFAULT_PATH || '/dev/shm/cluster-render/render.sock';
var data = require('./designs.json');

/* ---- strat overlay (mic fata de pool-ul de 16 MiB al cluster-render) ---- */
var W = 960, H = 540;              // 960*540*8 = ~4.1 MB strat; scriere intreaga 2.07 MB
var OX = Math.round((1920 - W) / 2);
var OY = 720 - H;                  // jos-centrat
var PUSH_MS = 80;                  // ~12 fps (nu inundam socketul)

/* ---- alegerea bordului ---- */
function engineRpmMax(d){ return ({petrol:7000,diesel:6000,hybrid:7000})[(d && d.engine) || 'petrol']; }
function byId(id){ var a = data.designs || []; for (var i=0;i<a.length;i++) if (a[i].id===id) return a[i]; return null; }
function firstPublic(){ var a = data.designs || []; for (var i=0;i<a.length;i++) if (a[i].public) return a[i]; return null; }
function pickDesign(ctx){
  // 1) VIN match (borduri private atribuite unei masini). VIN-ul se confirma pe unitate; inert pana atunci.
  var vin = (typeof curVin === 'string' ? curVin : '').toUpperCase();
  for (var i=0;i<(data.vehicles||[]).length;i++){ var v=data.vehicles[i]; var want=(v.vin||'').toUpperCase();
    if (want && vin && (vin===want || vin.slice(-want.length)===want)){ return v.design==='OFF'?null:(byId(v.design)||null); } }
  // 2) bordul SELECTAT (data.active). Daca nu e selectat nimic -> null.
  if (data.active){ var d=byId(data.active); if(d) return d; }
  // 3) niciun bord selectat -> FABRICA (nu se activeaza nimic la instalare)
  return null;
}
var curVin = '';

/* ---- font bitmap 5x7 (cifre + literele necesare) ---- */
var FONT = {
  '0':[0x0E,0x11,0x13,0x15,0x19,0x11,0x0E], '1':[0x04,0x0C,0x04,0x04,0x04,0x04,0x0E],
  '2':[0x0E,0x11,0x01,0x02,0x04,0x08,0x1F], '3':[0x1F,0x02,0x04,0x02,0x01,0x11,0x0E],
  '4':[0x02,0x06,0x0A,0x12,0x1F,0x02,0x02], '5':[0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E],
  '6':[0x06,0x08,0x10,0x1E,0x11,0x11,0x0E], '7':[0x1F,0x01,0x02,0x04,0x08,0x08,0x08],
  '8':[0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E], '9':[0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C],
  'K':[0x11,0x12,0x14,0x18,0x14,0x12,0x11], 'M':[0x11,0x1B,0x15,0x15,0x11,0x11,0x11],
  'H':[0x11,0x11,0x11,0x1F,0x11,0x11,0x11], 'P':[0x1E,0x11,0x11,0x1E,0x10,0x10,0x10],
  'N':[0x11,0x19,0x15,0x13,0x11,0x11,0x11], 'D':[0x1E,0x11,0x11,0x11,0x11,0x11,0x1E],
  'R':[0x1E,0x11,0x11,0x1E,0x14,0x12,0x11], 'C':[0x0E,0x11,0x10,0x10,0x10,0x11,0x0E],
  'F':[0x1F,0x10,0x10,0x1E,0x10,0x10,0x10], '/':[0x01,0x02,0x02,0x04,0x08,0x08,0x10],
  ' ':[0,0,0,0,0,0,0], '-':[0,0,0,0x1F,0,0,0]
};

/* ---- helpers RGBA ---- */
function putpx(buf,x,y,r,g,b,a){ if(x<0||y<0||x>=W||y>=H)return; var i=(y*W+x)*4; buf[i]=r;buf[i+1]=g;buf[i+2]=b;buf[i+3]=a; }
function rect(buf,x,y,w,h,r,g,b,a){ x=x|0;y=y|0;w=w|0;h=h|0; for(var yy=y;yy<y+h;yy++)for(var xx=x;xx<x+w;xx++)putpx(buf,xx,yy,r,g,b,a); }
function glyph(buf,ch,x,y,s,r,g,b){ var gy=FONT[ch]||FONT[' ']; for(var row=0;row<7;row++){ var bits=gy[row]; for(var col=0;col<5;col++){ if(bits&(1<<(4-col))) rect(buf,x+col*s,y+row*s,s,s,r,g,b,255); } } }
function text(buf,str,x,y,s,r,g,b){ str=(''+str).toUpperCase(); var cw=6*s; for(var i=0;i<str.length;i++) glyph(buf,str[i],x+i*cw,y,s,r,g,b); }
function textW(str,s){ return (''+str).length*6*s; }

/* ---- desen frame ---- */
function gearStr(d){ if(d.stage) return d.stage; var g=d.gear; if(g===-1)return'R'; if(g<=0)return'N'; return 'D'+g; }
function draw(buf, d, design){
  buf.fill(0);                                           // transparent
  var u = design.units || {speed:'kmh',temp:'c'};
  var rpmMax = engineRpmMax(design);

  // viteza mare, centrata
  var spd = (u.speed==='mph') ? d.speed*0.621371 : d.speed;
  var sStr = String(Math.round(Math.max(0,spd||0)));
  text(buf, sStr, (W-textW(sStr,14))/2, 50, 14, 255,255,255);
  var ul = (u.speed==='mph')?'MPH':'KM/H';
  text(buf, ul, (W-textW(ul,3))/2, 170, 3, 150,170,190);

  // bara turatie (scalata dupa motor)
  var f = Math.max(0, Math.min(1, (d.rpm||0)/rpmMax));
  rect(buf, 90, 300, W-180, 36, 26,34,44,255);
  var red = f>0.85; rect(buf, 90, 300, Math.round((W-180)*f), 36, red?255:44, red?70:198, red?70:255, 255);

  // bloc temperatura apa
  var t = (d.coolant==null?90:d.coolant);
  var cc = t<70?[80,140,255]:(t>110?[255,80,60]:[80,220,140]);
  rect(buf, 90, 360, 150, 70, cc[0],cc[1],cc[2],255);
  var tShown = (u.temp==='f') ? Math.round(t*9/5+32) : Math.round(t);
  text(buf, String(tShown), 104, 378, 5, 10,14,18);

  // treapta, dreapta-sus
  var gs = gearStr(d); text(buf, gs, W-170, 60, 12, 255,255,255);

  // bara de identitate BMWCodari (stanga-sus) - tematica noastra
  rect(buf, 40, 40, 10, 120, 44,198,255,255);
}

/* ---- entry ---- */
mgu.run({
  background: function(bg){ /* app ramane viu in fundal */ },
  start: function(ctx){
    var log = ctx.log || { info:function(){}, error:function(){} };
    var design = pickDesign(ctx);
    if (!design){ log.info('BMWCodari: OFF -> bordul din fabrica'); return; }
    log.info('BMWCodari: bord "' + (design.name||design.id) + '" motor=' + (design.engine||'petrol'));

    var buf = Buffer.alloc(W * H * 4, 0);
    var layer = 0, last = 0;
    var cr = new ClusterRender(ctx.spec.id, DEFAULT_PATH);
    cr.on('ready', function(){
      layer = cr.image({ target:'panel', klass:'overlay', z:50, x:OX, y:OY, w:W, h:H, iw:W, ih:H });
      log.info('BMWCodari: layer=' + layer + (layer? '' : ' (REFUZAT - vezi README memorie/klass)'));
    });
    cr.connect();

    // CONFIRMA pe unitate: numele grupurilor Car si campurile din car.data().
    var car = new Car(ctx, ['rpm','speed','temps','gear']);
    car.onSample(function(d){
      var now = Date.now(); if (!layer || !cr.ready || now-last < PUSH_MS) return; last = now;
      draw(buf, d, design);
      cr.pixels(layer, null, buf);                        // scriere strat intreg
    });
  }
});
