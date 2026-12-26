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
  var seen={ meta:0, main:0, chunk:0, file:0, time:0, prog:0, ptime:0 }, why='-', hmiRaw='nu a venit', ptimeRaw='nu a venit';
  var prog=null, gaps=[];   // prog = { el, min, tot, at, moved } in secunde; gaps = la cate secunde se schimba timpul
  /* doar numere si da/nu, pentru raport */
  function shape(v){ try { return JSON.stringify(v).replace(/"[^"]{24,}"/g,'".."').slice(0,140); } catch(e){ return typeof v; } }
  function num(x){ if(x && typeof x==='object' && typeof x.low==='number' && typeof x.high==='number') return x.high*4294967296+(x.low>>>0);   // intreg pe 64 de biti
    return (x===null || x===undefined || x==='' || typeof x==='boolean') ? NaN : Number(x); }

  function secs(x,total){ return total>20000 ? x/1000 : x; }   // milisecunde sau secunde
  function onTime(el,tot){
    el=num(el); tot=num(tot); if(!isFinite(el) || !isFinite(tot)) return false;
    seen.time++;
    var e=secs(el,tot), t=secs(tot,tot);
    if(!(t>0 && t<36000 && e>=0 && e<=t+1)){ prog=null; return false; }
    var now=Date.now(), old=(prog && prog.tot===t) ? prog : null;
    if(old && e===old.raw) return true;   // aceeasi valoare recitita (pauza): numaratoarea NU porneste din nou
    var min=0;
    if(old && e>old.raw){
      var gap=(now-old.at)/1000, shown=elapsed();
      if(gap<=6 && e-old.raw<=gap+2){ gaps.push(gap); if(gaps.length>3) gaps.shift(); }
      if(shown>e && shown-e<=7) min=shown;   // nu dam inapoi pentru cateva secunde in plus (salt real inapoi = e < raw)
    }
    prog={ el:Math.min(e,t), raw:e, min:min, tot:t, at:now, moved:!!old }; return true;
  }
  function onProgress(v){
    seen.prog++; hmiRaw=shape(v);
    var tot=pick(v,'total'); if(tot===undefined) return;
    var sink=pick(v,'sink'); if(sink!==undefined && sink!==0 && sink!=='FRONT') return;   // alt ecran (spate)
    var has=pick(v,'hasProgress');
    // fara progres de la iDrive: lasam playerul sa dea timpul
    if(has===false || has===0){ if(seen.hmiTime) prog=null; seen.hmiTime=false; return; }
    if(onTime(pick(v,'elapsed'), tot)) seen.hmiTime=true;
  }
  /* intre doua citiri timpul merge mai departe doar putin peste ritmul in care vin schimbarile: pe pauza nu vine nimic
     nou, deci se opreste in cel mult cateva secunde si ramane acolo */
  function elapsed(){
    var step=gaps.length ? Math.max.apply(null,gaps) : 5;
    var run=prog.moved ? Math.min(Math.max(1,Math.min(5,step))+0.5, (Date.now()-prog.at)/1000) : 0;
    return Math.min(prog.tot, Math.max(prog.min, prog.el+run));
  }

  /* cand nu ruleaza nimic, iDrive trimite propriul text de meniu (ex. 'Media/Radio', 'Nu e nicio melodie'): nu e o melodie, il ignoram */
  var NOTHING=/^(media\s*\/\s*radio|media|radio|no (title|song|track|media|music|artist)|nu e nicio melodie|nicio melodie|nu exista nicio melodie|unknown|necunoscut|-+)$/i;
  function real(s){ s=String(s||''); return NOTHING.test(s.trim()) ? '' : s; }
  function song(){ return real(hmi.title) || real(main.title); }
  function artist(){ return real(hmi.artist) || real(main.artist); }

  /* Coperta e recitita din 5 in 5 secunde. Aceeasi imagine NU se mai decodeaza (JPEG in JavaScript = zeci de ms pe PC,
     spre o secunda pe masina) si nu se mai redeseneaza / retrimite la ceasuri. */
  var cache=[], pend=null, decodedAt=0;
  function keep(c){ var i=cache.indexOf(c); if(i>=0) cache.splice(i,1); cache.push(c); while(cache.length>2){ var old=cache.shift(); if(old!==cover) deps.R.dropImage(old.key); } }
  function setCover(buf){
    try {
      var sum=require('crypto').createHash('md5').update(buf).digest('hex');
      if(cover && cover.sum===sum){ pend=null; return; }
      for(var i=0;i<cache.length;i++) if(cache[i].sum===sum){ cover=cache[i]; keep(cover); pend=null; return; }
      if(!pend || pend.sum!==sum) pend={ buf:buf, sum:sum, at:Date.now() };
      decodePending();
    } catch(e){ why='coperta: '+String(e&&e.message||e).slice(0,80); }
  }
  /* decodam abia cand un strat cu coperta chiar e pe ecran (alt widget = nu) si cel mult o data la 3 s */
  function decodePending(){
    if(!pend || (deps.wanted && !deps.wanted()) || Date.now()-decodedAt<3000) return;
    var p=pend; pend=null; decode(p.buf, p.sum);
  }
  function decode(buf, sum){
    try {
      var img=null, t0=decodedAt=Date.now();
      if(buf[0]===0xFF && buf[1]===0xD8){
        var j=require('./jpeg.js')(buf, { useTArray:true, formatAsRGBA:true, maxResolutionInMP:9, maxMemoryUsageInMB:64, tolerantDecoding:true, targetSide:SIDE*0.9 });
        img=shrink(j.data, j.width, j.height);
      } else if(buf[0]===0x89 && buf[1]===0x50){
        var url='data:image/png;base64,'+buf.toString('base64'), R=deps.R;
        if(buf.readUInt32BE(16)*buf.readUInt32BE(20) > 4e6){ why='PNG prea mare'; return; }
        var d=R.decodePNG(url); if(d){ d=R.fullImage(d); img=shrink(d.data,d.w,d.h); } R.dropImage(url);
      }
      if(!img){ why='format necunoscut '+buf.slice(0,4).toString('hex'); return; }
      cover={ key:'cover:'+(++coverN), img:img, sum:sum }; keep(cover); why='ok '+img.w+'x'+img.h;
      if(deps.op) deps.op('coperta', Date.now()-t0);
    } catch(e){ why='decodare: '+String(e&&e.message||e).slice(0,80); }
  }
  function dropCover(){ cover=null; }   // ramane in cache: aceeasi imagine (acelasi album) nu se mai decodeaza

  /* piesa noua: coperta veche nu mai e valabila */
  function changed(){
    var s=song()+'|'+artist(); if(s===lastSong) return;
    lastSong=s; dropCover(); if(pend && Date.now()-pend.at>2000) pend=null; filePath=null; prog=null; fromPlayer();   // timpul vechi nu mai e al piesei noi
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

  /* daca iDrive arata o piesa de 20 s si timpul tot n-a venit pe calea obisnuita, incercam citirea bruta (hmictl) */
  var RAW=require('./media_raw.js')(deps.raw), since=0;
  function onRaw(v){ var has=v.hasProgress; if(has===0 || has===false) return; if(onTime(v.elapsed, v.total)) seen.hmiTime=true; }
  M.tick=function(){
    if(!song() || seen.time){ since=0; return; }
    if(!since) since=Date.now(); else if(Date.now()-since>=20000) RAW.start(onRaw);
  };
  M.start=function(){
    var tm=setInterval(M.tick, 5000); if(tm.unref) tm.unref();
    deps.watch(HMS, '1', { trackProgress:onProgress, playerMetadata:onMeta, mainMenuMetadata:onMain, coverArt:onChunk }, 5000);
    PLAYERS.forEach(function(n){ deps.watch(MPL, n, { currentItemMetadata:function(v){ onPlayer(n,v); },
      currentItemTime:function(v){ seen.ptime++; ptimeRaw=shape(v); var p=players[n]; if(!seen.hmiTime && p && same(song(),p.title)) onTime(pick(v,'elapsed'), pick(v,'total')); } }, 5000); });
  };
  M.fill=function(o){
    function cut(s){ return s.length>40 ? s.slice(0,38).trim()+'...' : s; }
    decodePending();
    o.melodie=cut(song()); o.artist=cut(artist()); o.album=cut(hmi.album); o.cover_src=null;
    var el=prog?elapsed():0; o.media_trecut=prog?Math.floor(el):NaN; o.media_total=prog?Math.floor(prog.tot):NaN;
    o.media_ramas=prog?o.media_total-o.media_trecut:NaN; o.media_progres=prog?el/prog.tot*100:0;
    if(cover){ if(!deps.R.hasImage(cover.key)) deps.R.putImage(cover.key, cover.img.data, cover.img.w, cover.img.h); o.cover_src=cover.key; }
    return o;
  };
  M.line=function(){
    var t=song(), a=artist();
    return 'NOU MEDIA: titlu='+(t?'da('+t.length+')':'nu')+' artist='+(a?'da('+a.length+')':'nu')+' | linii='+seen.meta+'/'+seen.main+' | coperta bucati='+seen.chunk+' fisiere='+seen.file+' playeri='+Object.keys(players).length+' timp='+seen.time+' | idrive='+seen.prog+' '+hmiRaw+' | player='+seen.ptime+' '+ptimeRaw+' | '+RAW.line()+' | '+why;
  };
  return M;
};
