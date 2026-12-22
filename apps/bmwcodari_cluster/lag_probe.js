'use strict';
/* CINE face sacada? La fiecare blocaj comparam ce s-a intamplat in fereastra aceea (DOAR CITIRE din /proc si /sys):
   timpul nostru de procesor, cat am asteptat la rand pentru procesor, pagini aduse de pe disc, cat de ocupat e
   sistemul, curatarea de memorie. Fara date personale: doar numere si numele proceselor. */
var fs=require('fs');

module.exports=function(opts){
  opts=opts||{};
  var read=opts.read || function(f){ try { return String(fs.readFileSync(f,'utf8')); } catch(e){ return ''; } };
  var list=opts.list || function(d){ try { return fs.readdirSync(d); } catch(e){ return []; } };
  var now=opts.now || Date.now;
  var cpu=opts.cpu || function(){ try { var c=process.cpuUsage(); return (c.user+c.system)/1000; } catch(e){ return 0; } };
  var cg=opts.cgroup || function(){ return {}; };          // { fail, free, used, limit }
  var P={}, ring=[], ops=[], acc={}, gcMs=0, count={}, total=0, top='', topAt=0, topBusy=false;

  try {   // curatarile de memorie facute de motorul JavaScript (Node 8.5+)
    var hooks=require('perf_hooks');
    new hooks.PerformanceObserver(function(l){ l.getEntries().forEach(function(e){ gcMs+=e.duration; });
      if(hooks.performance.clearGC) hooks.performance.clearGC(); })   // Node 8 le pastreaza pe toate in memorie daca nu le stergem.observe({ entryTypes:['gc'] });
  } catch(e){}

  function snap(){
    var s={ t:now(), cpu:cpu(), gc:gcMs, runq:null, flt:null, busy:null, all:null, iow:null, swap:null, fail:null };
    var a=read('/proc/self/schedstat').split(/\s+/); if(a.length>1) s.runq=Number(a[1])/1e6;
    var st=read('/proc/self/stat'), k=st.lastIndexOf(')'); if(k>0){ var f=st.slice(k+2).split(' '); s.flt=Number(f[9]); }   // majflt
    var c=/^cpu\s+(.*)/m.exec(read('/proc/stat'));
    if(c){ var n=c[1].trim().split(/\s+/).map(Number), all=0, i; for(i=0;i<8 && i<n.length;i++) all+=n[i]; s.all=all; s.iow=n[4]||0; s.busy=all-(n[3]||0)-(n[4]||0); }
    var w=/VmSwap:\s+(\d+)/.exec(read('/proc/self/status')); if(w) s.swap=Math.round(Number(w[1])/1024);
    var m=cg(); if(m.fail!=null) s.fail=m.fail;
    s.acc={}; for(var n in acc) s.acc[n]=acc[n];
    return s;
  }
  P.tick=function(){ ring.push(snap()); if(ring.length>6) ring.shift(); };
  /* o operatie a noastra pe care o cronometram (ex. curatarea fortata) */
  P.op=function(name, ms){ acc[name]=(acc[name]||0)+ms; if(ms<=100 && name!=='curatare fortata') return; ops.push({ t:now(), name:name, ms:ms }); if(ops.length>40) ops.shift(); };

  function delta(a,b,k){ return a[k]==null || b[k]==null ? null : Math.max(0, b[k]-a[k]); }
  /* -> { tip, det } pentru un blocaj de `ms` care tocmai s-a terminat */
  P.explain=function(ms){
    var cur=snap(), base=ring[0]||cur, i;
    for(i=0;i<ring.length;i++) if(ring[i].t<=cur.t-ms) base=ring[i];
    var mine=delta(base,cur,'cpu')||0, gc=delta(base,cur,'gc')||0, runq=delta(base,cur,'runq'), flt=delta(base,cur,'flt'), fail=delta(base,cur,'fail');
    var all=delta(base,cur,'all'), busy=all ? Math.round(100*delta(base,cur,'busy')/all) : null, iow=all ? Math.round(100*delta(base,cur,'iow')/all) : null;
    var forced=0, big=null;
    ops.forEach(function(o){ if(o.t>=cur.t-ms-100){ if(o.name==='curatare fortata') forced+=o.ms; if(!big || o.ms>big.ms) big=o; } });
    var tip;
    if(forced>=ms*0.5) tip='NOI: curatarea fortata de memorie';
    else if(flt!=null && flt>=20) tip='MEMORIE: pagini aduse de pe disc';
    else if(mine>=ms*0.6) tip=(gc+forced>=ms*0.5) ? 'NOI: curatare de memorie' : 'NOI: codul aplicatiei'+(big && big.ms>=ms*0.4?' ('+big.name+')':'');
    else if((runq!=null && runq>=ms*0.4) || (busy!=null && busy>=85)) tip='PROCESOR ocupat de altii';
    else if(iow!=null && iow>=25) tip='DISC lent';
    else if(runq==null && busy==null) tip='NECUNOSCUT (masina nu lasa citirea)';
    else tip='OPRITI DE SISTEM';
    count[tip]=(count[tip]||0)+1; total++;
    var parts=[], ba=base.acc||{}; for(var on in cur.acc){ var dv=cur.acc[on]-(ba[on]||0); if(dv>=20) parts.push([on,dv]); }
    parts.sort(function(a,b){ return b[1]-a[1]; });
    var ale=parts.slice(0,3).map(function(x){ return x[0]+'='+Math.round(x[1]); }).join(' ');
    function v(x,u){ return x==null?'?':Math.round(x)+(u||''); }
    return { tip:tip, det:'noi='+v(mine)+'ms asteptat='+v(runq)+'ms sistem='+v(busy,'%')+' disc='+v(iow,'%')+' pagini='+v(flt)+' curatare='+v(gc+forced)+'ms'+(fail?' refuzuri mem='+fail:'')+(ale?' | ale noastre(ms): '+ale:'') };
  };

  /* cine tine procesorul: doua citiri la 0,5 s distanta, doar dupa o sacada si cel mult o data la 15 s */
  function procs(){
    var o={};
    list('/proc').forEach(function(pid){
      if(!/^\d+$/.test(pid)) return;
      var st=read('/proc/'+pid+'/stat'), a=st.indexOf('('), k=st.lastIndexOf(')'); if(a<0||k<a) return;
      var f=st.slice(k+2).split(' ');
      o[pid]={ name:st.slice(a+1,k).replace(/[^\w.:-]/g,'').slice(0,18), j:Number(f[11])+Number(f[12]) };
    });
    return o;
  }
  P.topSample=function(done){
    if(topBusy || (topAt && now()-topAt<180000)) return;
    topBusy=true; topAt=now();
    var a=procs(), t0=now();
    var t=setTimeout(function(){
      var b=procs(), sec=Math.max(0.1,(now()-t0)/1000), L=[], pid;
      for(pid in b) if(a[pid]) L.push({ name:Number(pid)===process.pid?'NOI':b[pid].name, p:Math.round((b[pid].j-a[pid].j)/sec) });   // 100 tacte/s = % dintr-un nucleu
      L.sort(function(x,y){ return y.p-x.p; });
      var n=Object.keys(b).length;
      top=L.length ? L.slice(0,4).map(function(x){ return x.name+' '+x.p+'%'; }).join(', ')+(n<=3?' (vedem doar procesele noastre)':'') : 'nu avem voie sa vedem procesele';
      topBusy=false; if(done) done(L.slice(0,8));
    }, opts.topMs!=null?opts.topMs:500);
    if(t.unref) t.unref();
  };

  /* cat de ocupat e tot sistemul de la apelul anterior (%), si memoria noastra pe disc (MB) */
  var lastStat=null;
  P.load=function(){
    var s=ring[ring.length-1]||snap(), b=lastStat; lastStat=s;   // citirea facuta deja in secunda asta
    var all=b && s.all!=null && b.all!=null ? s.all-b.all : 0;
    return { sys: all>0 ? Math.round(100*(s.busy-b.busy)/all) : null, swap:s.swap };
  };
  P.lines=function(){
    var k=Object.keys(count).sort(function(a,b){ return count[b]-count[a]; });
    var L=[ total ? 'VINOVAT ('+total+' sacadari): '+k.slice(0,3).map(function(x){ return x+' = '+count[x]; }).join(' ; ') : 'VINOVAT: inca nicio sacadare de la pornire' ];
    var m=cg(), s=ring[ring.length-1]||{};
    L.push('sistem: memorie libera='+(m.free!=null?m.free+'MB':'?')+' | limita aplicatii='+(m.used!=null?m.used+'/'+m.limit+'MB':'?')+' refuzuri='+(m.fail!=null?m.fail:'?')+' | a noastra in swap='+(s.swap!=null?s.swap+'MB':'?'));
    var f=ops.filter(function(o){ return o.name==='curatare fortata'; });
    if(f.length) L.push('curatare fortata: de '+f.length+' ori, medie='+Math.round(f.reduce(function(a,o){ return a+o.ms; },0)/f.length)+'ms max='+Math.round(Math.max.apply(null,f.map(function(o){ return o.ms; })))+'ms');
    if(top) L.push('procese dupa ultima sacada: '+top);
    return L;
  };
  return P;
};
