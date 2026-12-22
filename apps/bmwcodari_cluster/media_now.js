'use strict';
/* Ce se asculta acum: melodie, artist, album si coperta. DOAR CITIRE, pornit numai cand bordul le foloseste.
   Textele vin din liniile pe care le afiseaza chiar iDrive (HmiMediaState); coperta vine fie in bucati tot de acolo,
   fie ca fisier indicat de player (MediaPlayer COVER_FILE). NECONFIRMAT pe masina: liniile "NOU MEDIA" din loguri
   arata ce vine. In loguri NU se scriu numele melodiilor, doar daca au venit. */
var fs=require('fs');

var HMS='de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', MPL='de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
var PLAYERS=['CarPlayMedia','AndroidAutoProjected','ExternalDeviceBtA','ExternalDeviceBtB','ExternalDeviceUsbFrontA','ExternalDeviceUsbFrontB','OnlineEntertainmentComponent_1','MusicCollectionInstanceFront'];
var COVER_DIRS=/^\/(tmp|run|var\/cache|mnt\/share\/ent|mnt\/quota\/mm)\//;
var MAX_BYTES=2<<20, SIDE=256;
var TYPE={ 1:'artist', 2:'album', 3:'title', ARTIST:'artist', ALBUM:'album', TITLE:'title' };

function clean(s){ return String(s==null?'':s).replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120); }
function pick(v,name){ return (v && v[name]!==undefined) ? v[name] : (v && typeof v==='object' && Object.keys(v).length===1) ? (v[Object.keys(v)[0]]||{})[name] : undefined; }
function bytes(x){ if(!x) return null; if(Buffer.isBuffer(x)) return x; if(Array.isArray(x)||x.BYTES_PER_ELEMENT) return Buffer.from(x); return null; }

/* micsorare prin medie pe blocuri -> cel mult SIDE x SIDE, opac */
function shrink(rgba,w,h){
  var k=Math.min(1, SIDE/Math.max(w,h)), W=Math.max(1,Math.round(w*k)), H=Math.max(1,Math.round(h*k)), out=new Uint8Array(W*H*4);
  for(var y=0;y<H;y++){ var y0=(y*h/H)|0, y1=Math.max(y0+1,((y+1)*h/H)|0);
    for(var x=0;x<W;x++){ var x0=(x*w/W)|0, x1=Math.max(x0+1,((x+1)*w/W)|0), r=0,g=0,b=0,n=0;
      for(var j=y0;j<y1;j++) for(var i=x0;i<x1;i++){ var p=(j*w+i)*4; r+=rgba[p]; g+=rgba[p+1]; b+=rgba[p+2]; n++; }
      var q=(y*W+x)*4; out[q]=r/n; out[q+1]=g/n; out[q+2]=b/n; out[q+3]=255; } }
  return { w:W, h:H, data:out };
}

module.exports=function(deps){
  var M={}, hmi={ title:'', artist:'', album:'' }, main={ title:'', artist:'' }, players={};
  var cover=null, coverN=0, asm=null, filePath=null, lastSong='';
  var seen={ meta:0, main:0, chunk:0, file:0, time:0 }, why='-';
  var prog=null, progRaw='nu a venit';   // { el, tot } in secunde

  function secs(x,total){ return total>20000 ? x/1000 : x; }   // milisecunde sau secunde
  function onTime(el,tot){
    if(typeof el!=='number' || typeof tot!=='number') return;
    seen.time++; progRaw=el+'/'+tot;
    var e=secs(el,tot), t=secs(tot,tot);
    prog=(t>0 && t<36000 && e>=0 && e<=t+1) ? { el:Math.min(e,t), tot:t } : null;
  }
  function onProgress(v){ var tot=pick(v,'total'); if(tot===undefined) return; seen.hmiTime=true; if(pick(v,'hasProgress')===false || pick(v,'hasProgress')===0){ prog=null; return; } onTime(pick(v,'elapsed'), tot); }

  function song(){ return hmi.title || main.title; }
  function artist(){ return hmi.artist || main.artist; }

  function setCover(buf){
    try {
      var img=null;
      if(buf[0]===0xFF && buf[1]===0xD8){
        var j=require('./jpeg.js')(buf, { useTArray:true, formatAsRGBA:true, maxResolutionInMP:9, maxMemoryUsageInMB:64, tolerantDecoding:true });
        img=shrink(j.data, j.width, j.height);
      } else if(buf[0]===0x89 && buf[1]===0x50){
        var url='data:image/png;base64,'+buf.toString('base64'), R=deps.R;
        if(buf.readUInt32BE(16)*buf.readUInt32BE(20) > 4e6){ why='PNG prea mare'; return; }
        var d=R.decodePNG(url); if(d){ d=R.fullImage(d); img=shrink(d.data,d.w,d.h); } R.dropImage(url);
      }
      if(!img){ why='format necunoscut '+buf.slice(0,4).toString('hex'); return; }
      if(cover) deps.R.dropImage(cover.key);
      cover={ key:'cover:'+(++coverN), img:img }; why='ok '+img.w+'x'+img.h;
    } catch(e){ why='decodare: '+String(e&&e.message||e).slice(0,80); }
  }
  function dropCover(){ if(cover){ deps.R.dropImage(cover.key); cover=null; } }

  /* piesa noua: coperta veche nu mai e valabila */
  function changed(){
    var s=song()+'|'+artist(); if(s===lastSong) return;
    lastSong=s; dropCover(); filePath=null; prog=null; fromPlayer();   // timpul vechi nu mai e al piesei noi
  }

  function onMeta(v){
    var t1=pick(v,'firstLineText'); if(t1===undefined) return; seen.meta++;
    var h={ title:'', artist:'', album:'' };
    [[t1,pick(v,'firstLineType')],[pick(v,'secondLineText'),pick(v,'secondLineType')]].forEach(function(l){ var k=TYPE[l[1]], s=clean(l[0]); if(k && s && !h[k]) h[k]=s; });
    hmi=h; changed();
  }
  function onMain(v){
    var t1=pick(v,'firstLineText'); if(t1===undefined) return; seen.main++;
    main={ title:clean(t1), artist:clean(pick(v,'secondLineText')) }; changed();
  }
  function onChunk(v){
    var b=bytes(pick(v,'coverArt')), size=pick(v,'totalSize'), off=pick(v,'offset')|0, id=pick(v,'coverArtId');
    if(!b || !b.length || !(size>0)) return; seen.chunk++;
    if(size>MAX_BYTES || off<0 || off+b.length>size){ why='coperta prea mare: '+size; return; }
    if(!asm || asm.id!==id || asm.size!==size) asm={ id:id, size:size, buf:Buffer.alloc(size), parts:{}, n:0 };
    if(!(off in asm.parts)){ asm.parts[off]=1; asm.n+=b.length; }
    b.copy(asm.buf, off);
    if(asm.n>=size){ var a=asm; asm=null; setCover(a.buf); }
  }

  /* coperta ca fisier: o luam doar de la playerul a carui melodie e chiar cea afisata de iDrive */
  function onPlayer(name, v){
    var list=Array.isArray(v) ? v : pick(v,'currentItemMetadata'); if(!Array.isArray(list)) return;
    var get=function(k,n){ for(var i=0;i<list.length;i++) if(list[i].key===k||list[i].key===n){ var x=list[i].value; return typeof x==='string'?x:(x&&x.stringValue)||''; } return ''; };
    players[name]={ title:clean(get('TITLE',1)), cover:get('COVER_FILE',17) };
    fromPlayer();
  }
  function same(a,b){ a=a.toLowerCase().replace(/\s*(\.\.\.|\u2026)$/,''); b=b.toLowerCase(); return !!a && (a===b || (a.length>7 && b.indexOf(a)===0)); }
  function fromPlayer(){
    if(seen.chunk) return;   // masina trimite coperta direct
    var t=song(); if(!t) return;
    for(var n in players){ var p=players[n];
      if(!p.cover || !same(t,p.title) || p.cover===filePath) continue;
      if(!COVER_DIRS.test(p.cover) || p.cover.indexOf('..')>=0){ why='coperta in alt folder'; continue; }
      load(p.cover); return; }
  }
  function load(p){
    filePath=p; seen.file++;
    fs.stat(p, function(e,st){
      if(e || !st.isFile() || st.size>MAX_BYTES){ why='fisier coperta: '+(e?e.code:'prea mare'); return; }
      fs.readFile(p, function(e2,buf){ if(e2){ why='fisier coperta: '+e2.code; return; } if(filePath===p) setCover(buf); });
    });
  }

  M.start=function(){
    deps.watch(HMS, '1', { trackProgress:onProgress, playerMetadata:onMeta, mainMenuMetadata:onMain, coverArt:onChunk }, 5000);
    PLAYERS.forEach(function(n){ deps.watch(MPL, n, { currentItemMetadata:function(v){ onPlayer(n,v); },
      currentItemTime:function(v){ var p=players[n]; if(!seen.hmiTime && p && same(song(),p.title)) onTime(pick(v,'elapsed'), pick(v,'total')); } }, 10000); });
  };
  M.fill=function(o){
    function cut(s){ return s.length>40 ? s.slice(0,38).trim()+'...' : s; }
    o.melodie=cut(song()); o.artist=cut(artist()); o.album=cut(hmi.album); o.cover_src=null;
    o.media_trecut=prog?Math.floor(prog.el):NaN; o.media_total=prog?Math.floor(prog.tot):NaN;
    o.media_ramas=prog?o.media_total-o.media_trecut:NaN; o.media_progres=prog?prog.el/prog.tot*100:0;
    if(cover){ if(!deps.R.hasImage(cover.key)) deps.R.putImage(cover.key, cover.img.data, cover.img.w, cover.img.h); o.cover_src=cover.key; }
    return o;
  };
  M.line=function(){
    var t=song(), a=artist();
    return 'NOU MEDIA: titlu='+(t?'da('+t.length+')':'nu')+' artist='+(a?'da('+a.length+')':'nu')+' | linii='+seen.meta+'/'+seen.main+' | coperta bucati='+seen.chunk+' fisiere='+seen.file+' playeri='+Object.keys(players).length+' timp='+seen.time+' ('+progRaw+') | '+why;
  };
  return M;
};
