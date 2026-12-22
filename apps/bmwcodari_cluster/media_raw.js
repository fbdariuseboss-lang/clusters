'use strict';
/* Rezerva pentru timpul melodiei: citirea "bruta" a lui HmiMediaState.trackProgress prin programul hmictl
   (metoda si programul din aplicatia unui prieten, folosite cu acordul lui). Id-urile si forma datelor vin din
   catalogul masinii, decodarea o facem noi. DOAR CITIRE (subscribe + getter). Node 8. */
var fs=require('fs'), spawn=require('child_process').spawn, path=require('path');
var IFACE='de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', FIELD='trackProgress';
var PRIM={ UInt8:1, Int8:1, Bool:1, Boolean:1, UInt16:2, Int16:2, UInt32:4, Int32:4, UInt64:8, Int64:8, Float:4, Double:8 };

/* forma structurii: campuri in ordine, big endian; cele cu bitWidth sunt campuri de biti */
function layout(db, ref){
  var t=db.datatypes[ref], out=[], pos=0;
  if(!t || t.type!=='struct') return null;
  for(var i=0;i<(t.members||[]).length;i++){
    var m=t.members[i], sub=db.datatypes[m.dataRef], bits=m.bitWidth || (sub && sub.type==='enum' && sub.bitWidth) || 0;
    if(!bits){
      var size=PRIM[m.dataRef] || (sub && sub.type!=='struct' && (sub.enumWidth || PRIM[sub.backingType||sub.baseType||sub.dataRef])) || (!sub && !/String|Buffer|\[\]/.test(m.dataRef) ? 1 : 0);
      if(!size) break;   // de aici incolo lungimea nu se mai stie
      bits=size*8;
    }
    out.push({ name:m.name, bit:pos, bits:bits, whole:!m.bitWidth && pos%8===0 }); pos+=bits;
  }
  return out;
}
function decode(lay, hex){
  var b=Buffer.from(hex||'', 'hex'), o={};
  lay.forEach(function(m){
    if(m.bit+m.bits>b.length*8) return;
    var v=0, i;
    if(m.whole && m.bits%8===0){ for(i=0;i<m.bits/8;i++) v=v*256+b[m.bit/8+i]; }
    else for(i=0;i<m.bits;i++){ var p=m.bit+i; if((b[p>>3]>>(p&7))&1) v+=Math.pow(2,i); }
    o[m.name]=v;
  });
  return o;
}
function resolve(db){
  var ifc=db.interfaces && db.interfaces[IFACE], f=ifc && ifc.fields && ifc.fields[FIELD];
  if(!f) return null;
  var n=f.notifier||{}, ids=db.instanceIDs && db.instanceIDs[IFACE], lay=layout(db, f.dataRef);
  if(!lay || !lay.length) return null;
  return { svc:ifc.serviceId, major:(ifc.version||{}).major||1, inst:(ids && ids[Object.keys(ids)[0]])||1,
    event:n.id, group:(n.eventgroups||[])[0], getter:f.getter ? f.getter.id : null, lay:lay };
}
function hx(n){ return '0x'+Number(n).toString(16); }

module.exports=function(opts){
  opts=opts||{};
  var R={}, child=null, started=false, state='nepornit', ev=0, get=0, raw='-', queue=[], busy=null, out='', timers=[];

  function helper(){
    if(opts.bin) return opts.bin;
    var j=JSON.parse(fs.readFileSync(path.join(__dirname,'hmictl.json'),'utf8')), file=(opts.dir||'/tmp')+'/bmwcodari_hmictl';
    fs.writeFileSync(file+'.new', Buffer.from(j.b64,'base64')); fs.chmodSync(file+'.new', 493 /* 0755 */); fs.renameSync(file+'.new', file);
    return file;
  }
  function pump(){ if(busy || !child || !queue.length) return; busy=queue.shift(); busy.at=Date.now(); child.stdin.write(busy.line+'\n'); }
  function send(line, cb){ if(queue.length<20){ queue.push({ line:line, cb:cb }); pump(); } }
  function done(answer){ var b=busy; busy=null; if(b && b.cb) b.cb(answer); pump(); }
  R.stop=function(){
    timers.forEach(clearInterval); timers=[]; var c=child; child=null; if(!c) return;
    try{ c.stdin.end(); c.kill(); }catch(e){}
  };
  function run(db, onValue){
    var r=resolve(db); if(!r){ state='trackProgress lipseste din catalog'; return; }
    var file=helper(), js=/\.js$/.test(file);
    var env=Object.assign({}, process.env, { VSOMEIP_APPLICATION_NAME:(process.env.VSOMEIP_APPLICATION_NAME||'bmwcodari-'+process.pid)+'-media' });
    child=spawn(js?process.execPath:file, js?[file,'serve']:['serve'], { stdio:['pipe','pipe','ignore'], env:env });
    state='pornit';
    child.on('error', function(e){ state='nu porneste: '+(e.code||e.message); R.stop(); });
    child.stdin.on('error', function(){});
    child.on('close', function(c){ if(child){ state='s-a oprit ('+c+')'; child=null; R.stop(); } });
    function got(hex){ raw=String(hex).slice(0,40); try{ onValue(decode(r.lay, hex)); }catch(e){ state='decodare: '+String(e.message||e).slice(0,60); } }
    child.stdout.on('data', function(d){
      out+=d;
      for(var n; (n=out.indexOf('\n'))>=0; out=out.slice(n+1)){
        var l=out.slice(0,n).replace(/\r$/,''), w=l.split(' ');
        if(w[0]==='ev'){ if(parseInt(w[1],16)===r.svc && parseInt(w[2],16)===r.event){ ev++; got(w[3]||''); } }
        else if(/^(ok|error)\b/.test(l)) done(l);
      }
    });
    if(r.event!==undefined && r.group!==undefined)
      send('sub '+hx(r.svc)+' '+r.inst+' '+r.major+' '+r.group+' '+hx(r.event), function(a){ if(a.indexOf('ok')!==0) state='sub: '+a.slice(0,60); });
    var pending=false;
    function read(){ if(r.getter===null || pending) return; pending=true; send('call '+hx(r.svc)+' '+r.inst+' '+r.getter+' '+r.major, function(a){
      pending=false; if(a.indexOf('ok ')===0){ get++; got(a.slice(3).trim()); } else state='citire: '+a.slice(0,60); }); }
    read();
    timers.push(setInterval(read, 5000));
    timers.push(setInterval(function(){ if(busy && Date.now()-busy.at>6000) done('error timeout'); }, 1000));
    timers.forEach(function(t){ if(t.unref) t.unref(); });
  }
  /* o singura data pe pornire; onValue primeste { elapsed, total, hasProgress, ... } */
  R.start=function(onValue){
    if(started) return; started=true; state='citesc catalogul';
    fs.readFile(opts.catalog||'/etc/oap/someip/someip-interfaces.json', 'utf8', function(e, txt){
      if(e){ state='catalog: '+e.code; return; }
      try{ run(JSON.parse(txt), onValue); }catch(err){ state='eroare: '+String(err.message||err).slice(0,80); }
    });
  };
  R.line=function(){ return 'hmictl='+state+(started?' ev='+ev+' get='+get+' hex='+raw:''); };
  process.on('exit', R.stop);
  return R;
};
