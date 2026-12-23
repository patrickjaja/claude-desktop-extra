// Computer Use: the executable ids of an app, as upstream's own Linux executor
// would report them. Injected by fix_computer_use_linux.nim (Patch 1) before both
// executors at app ready, Linux only. Plain script: no import/export.
//
// Upstream's app ids on Linux are paths: the real file behind a .desktop file's
// Exec, `<installation>/exports/bin/<app id>` for a flatpak, `/snap/bin/<name>` for
// a snap. Its lists of apps Computer Use must not touch (Anthropic's built-in and
// server-sent ones, the user's and the organization's denied apps) name programs and
// are compared with the file name of that path. Our executors report desktop ids
// ("com.valvesoftware.Steam"), which are stored in the user's grants, so the ids stay
// and those checks ask here for the paths (sub-patches 6d and 6e). Nothing else may
// ask: upstream's access levels (browser, terminal, trading) and the card's warnings
// go by the id alone.
//
// __cdbCuExecIds(id) -> paths, [] when nothing is known. A path, or anything that
// is not a string, gives []: upstream handles a path itself.
// __cdbCuExecIds.seen(id, pid): a window of `id` belongs to that process; its
// executable counts from then on (apps without a .desktop file, AppImages).
//
// The checks run synchronously in the main process, for every installed app in one go
// when a session lists them. So an id is looked up only when asked for, and all calls
// together get BUDGET_MS per second. An id the budget does not cover is answered with
// what is known and finished in the background, in short slices between other work, so
// the next call has it: approved apps are checked again at every tool call (by upstream
// where it runs the session, else by js/cu_consent.js). The apps of an access request go
// first: __cdbCuExecIds.first(ids) looks them up at once, on a small budget of their own.
//
// Only used to refuse, never to grant: when two entries claim a window's name, the
// paths of both count.
(function(){
  var _fs=require("fs"),_path=require("path"),_os=require("os");
  var TTL_MS=30000,MAX_IDS=500,MAX_PATHS=8,MAX_ANSWERS=20000;
  var BUDGET_MS=25,WINDOW_MS=1000,SLICE_MS=5,FIRST_MS=10;
  // The largest real .desktop files are around 35 KB; [Desktop Entry] comes first.
  var DESKTOP_BYTES=262144,SCRIPT_BYTES=65536;
  var seen=new Map();
  // Started through one of these, the program says nothing about the app.
  var RUNNERS=/^(?:env|nice|ionice|setsid|nohup|stdbuf|dbus-launch|dbus-run-session|pkexec|sh|bash|dash|zsh|gio|gtk-launch|systemd-run|flatpak|snap|gapplication|xdg-open|electron\d*|python[\d.]*m?|pypy[\d.]*|java|mono|wine(?:64)?(?:-preloader)?|node|nodejs|bun|deno|perl[\d.]*|ruby[\d.]*|gjs|gjs-console|lua[\d.]*|php[\d.]*|tclsh|wish|dotnet|bwrap|apprun|flatpak-spawn|qemu-.*|ld-linux.*)$/i;
  var FLATPAK_VALUED=/^--(?:command|branch|arch|runtime|runtime-version|cwd)$/;
  function key(s){return typeof s==="string"?s.trim().replace(/\.desktop$/i,"").toLowerCase():""}
  // Upstream's interpreters: such a script is the app itself, it starts nothing.
  var INTERPRETERS=/^(?:python[0-9.]*|ruby[0-9.]*|perl|node|gjs|gjs-console|lua[0-9.]*|php[0-9.]*|tclsh|wish)$/;
  function now(){return performance.now()}
  // The start of a regular file, or null. Never blocks on a named pipe or a device.
  function head(p,max){
    var fd;
    try{
      if(!_fs.statSync(p).isFile())return null;
      fd=_fs.openSync(p,_fs.constants.O_RDONLY|_fs.constants.O_NONBLOCK);
      var st=_fs.fstatSync(fd);if(!st.isFile())return null;
      var b=Buffer.alloc(Math.min(st.size,max));
      return b.subarray(0,_fs.readSync(fd,b,0,b.length,0));
    }catch(e){return null}finally{if(fd!==void 0)try{_fs.closeSync(fd)}catch(e){}}
  }
  function real(p){try{return _fs.realpathSync(p)}catch(e){return p}}
  function dirs(){
    var h=_os.homedir(),env=process.env,out=[];
    function add(d){if(!d||d.charAt(0)!=="/")return;var a=_path.join(_path.resolve(d),"applications");if(out.indexOf(a)<0)out.push(a)}
    var dh=env.XDG_DATA_HOME;add(dh&&dh.charAt(0)==="/"?dh:_path.join(h,".local/share"));
    (env.XDG_DATA_DIRS||"/usr/local/share:/usr/share").split(":").forEach(add);
    add(_path.join(h,".local/share/flatpak/exports/share"));add("/var/lib/flatpak/exports/share");
    add("/var/lib/snapd/desktop");add("/run/current-system/sw/share");
    var u=env.USER||env.LOGNAME||"";if(/^[\w.-]+$/.test(u))add("/etc/profiles/per-user/"+u+"/share");
    add(_path.join(h,".nix-profile/share"));
    return out;
  }
  // Exec value -> argv: quotes, backslashes, field codes (%f, %U ...) dropped.
  function split(v){
    var s=v.replace(/\\\\/g,"\\"),out=[],cur="",has=false,q="";
    for(var i=0;i<s.length;i++){
      var c=s.charAt(i);
      if(q){if(c===q)q="";else if(c==="\\"&&q==='"'&&i+1<s.length)cur+=s.charAt(++i);else cur+=c}
      else if(c==='"'||c==="'"){q=c;has=true}
      else if(c===" "||c==="\t"){if(has||cur)out.push(cur);cur="";has=false}
      else if(c==="\\"&&i+1<s.length)cur+=s.charAt(++i);
      else cur+=c;
    }
    if(has||cur)out.push(cur);
    return out.filter(function(a){return !/^%[a-zA-Z]$/.test(a)});
  }
  function which(b){
    if(b.indexOf("/")>=0)return b.charAt(0)==="/"?b:null;
    var ds=(process.env.PATH||"").split(":").concat(["/usr/bin","/usr/local/bin","/bin","/usr/games"]);
    for(var i=0;i<ds.length;i++){
      if(ds[i].charAt(0)!=="/")continue;
      var c=_path.join(ds[i],b);
      try{_fs.accessSync(c,_fs.constants.X_OK);if(!_fs.statSync(c).isDirectory())return c}catch(e){}
    }
    // Not found: the name alone still names the app.
    return "/usr/bin/"+b;
  }
  function isProgram(p){
    try{var st=_fs.statSync(p);if(!st.isFile()||!(st.mode&73))return false}catch(e){return false}
    var h=head(p,2);return!!h&&h.toString("latin1")!=="#!";
  }
  // What a launcher script starts, by the rule of upstream's own Linux scan
  // (v19.56994.1): the targets of the lines that begin with `exec`, in order, and of
  // those the first that is an executable file, not itself a script and not a runner
  // (/usr/bin/foo -> /usr/lib/foo/foo, LibreOffice's oosplash -> soffice.bin). Later
  // lines are fallbacks. Upstream also wants script and target owned by root, as it
  // lists no other app; ours are listed, so theirs count too.
  function scriptTarget(p){
    var h=head(p,2);if(!h||h.toString("latin1")!=="#!")return[];
    h=head(p,SCRIPT_BYTES);if(!h)return[];
    var t=h.toString("latin1"),sb=t.slice(2).split("\n")[0].trim().split(/\s+/);
    if(INTERPRETERS.test(_path.basename(_path.basename(sb[0]||"")==="env"?sb[1]||"":sb[0]||"")))return[];
    var c=[],d=_path.dirname(p);
    t.split("\n").forEach(function(l){
      var m=/^\s*(?:[A-Z_]+=\S+\s+)*exec\s+(.*)$/.exec(l);if(!m)return;
      var w=m[1].split(/\s+/);
      for(var i=0;i<w.length;i++){
        var a=w[i].replace(/^["']|["']$/g,"");
        if(!a||a.charAt(0)==="-"||/^\$\{?[A-Za-z0-9_@*]*\}?$/.test(a))continue;
        var v=/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?\/([A-Za-z0-9._-]+)$/.exec(a);
        if(a.charAt(0)==="/")c.push(a);else if(v)c.push(_path.join(d,v[1]),_path.join(_path.dirname(d),v[1]));
        break;
      }
    });
    for(var i=0;i<c.length;i++){
      var x=c[i];
      if(_path.basename(x)==="oosplash")x=_path.join(_path.dirname(x),"soffice.bin");
      if(x.indexOf("/snap/bin/")===0){try{_fs.lstatSync(x);return[x]}catch(e){return[]}}
      var y=real(x);
      if(!RUNNERS.test(_path.basename(x))&&!RUNNERS.test(_path.basename(y))&&isProgram(y))return[x,y];
    }
    return[];
  }
  // Foo-1.2.3-x86_64.AppImage is the app "foo".
  function appImage(p){
    var b=_path.basename(p);if(!/\.appimage$/i.test(b))return[];
    b=b.replace(/\.appimage$/i,"").replace(/[-_.](?:x86_64|x64|amd64|aarch64|arm64|armhf|i[36]86|linux)(?=$|[-_.])/gi,"").replace(/[-_.]v?\d+(?:\.\d+)*(?:[-_.].*)?$/i,"");
    return b?[_path.join(_path.dirname(p),b)]:[];
  }
  function program(p){
    if(!p||RUNNERS.test(_path.basename(p)))return[];
    // /snap/bin/<name> is a link to snap itself, an exported flatpak a script of flatpak's.
    if(p.indexOf("/snap/bin/")===0||p.indexOf("/exports/bin/")>=0)return[p];
    var r=real(p),out=RUNNERS.test(_path.basename(r))?[p]:[p,r];
    return out.concat(scriptTarget(r),appImage(p),appImage(r));
  }
  function pathsOf(e){
    var a=e.argv,i=0,b;
    // env and its VAR=value tokens and options, then runners without a value.
    while(i<a.length&&(b=_path.basename(a[i]))==="env"){
      for(i++;i<a.length;i++){if(a[i]==="-u"||a[i]==="-C"||a[i]==="--unset"||a[i]==="--chdir")i++;else if(!/^[A-Za-z_][A-Za-z0-9_]*=/.test(a[i])&&a[i].charAt(0)!=="-")break}
    }
    if(i>=a.length)return[];
    b=_path.basename(a[i]);
    if(b==="flatpak"){
      for(var k=i+1,run=false;k<a.length;k++){
        if(a[k].charAt(0)==="-"){if(FLATPAK_VALUED.test(a[k]))k++;continue}
        if(!run){if(a[k]!=="run")return[];run=true;continue}
        var root=_path.dirname(_path.dirname(_path.dirname(e.file)));
        return[_path.join(_path.basename(root)==="exports"?root:"/var/lib/flatpak/exports","bin",a[k].split("/")[0])];
      }
      return[];
    }
    if(b==="snap"){
      for(var j=i+1,r2=false;j<a.length;j++){if(a[j].charAt(0)==="-")continue;if(!r2){if(a[j]!=="run")return[];r2=true;continue}return["/snap/bin/"+a[j]]}
      return[];
    }
    // An interpreter's app is the file it runs.
    if(RUNNERS.test(b)){for(var x=i+1;x<a.length;x++)if(a[x].charAt(0)==="/")return program(a[x]);return[]}
    return program(which(a[i]));
  }
  // A .desktop file -> {file, argv, claims: the names its windows may go by}.
  function read(file){
    var g={},on=false,t=head(file,DESKTOP_BYTES);
    if(!t)return null;
    var ls=t.toString("utf8").split("\n");
    for(var i=0;i<ls.length;i++){
      var l=ls[i].trim();
      if(l.charAt(0)==="["){if(on)break;on=l==="[Desktop Entry]";continue}
      var m=on&&/^(Type|Exec|StartupWMClass)\s*=\s*(.*)$/.exec(l);
      if(m&&g[m[1]]===void 0)g[m[1]]=m[2];
    }
    if(g.Type&&g.Type!=="Application")return null;
    var e={file:file,argv:split(g.Exec||""),claims:[key(g.StartupWMClass)],paths:null};
    for(var j=0;j<e.argv.length;j++){
      var b=_path.basename(e.argv[j]);
      if(j&&(!/^[^=-]/.test(e.argv[j])||/=/.test(e.argv[j])))continue;
      if(!RUNNERS.test(b)&&b!=="run"){e.claims.push(key(b));break}
    }
    return e;
  }
  // The names in the applications folders (no file is read here).
  var files=null,filesAt=0,entries=new Map(),names=new Map(),pending=[],answers=new Map();
  function list(){
    files=new Map();filesAt=now();
    dirs().forEach(function(d){
      var fs;try{fs=_fs.readdirSync(d)}catch(e){return}
      fs.forEach(function(f){
        f=String(f);if(!/\.desktop$/.test(f))return;
        var k=key(f),l=files.get(k);if(l)l.push(_path.join(d,f));else files.set(k,[_path.join(d,f)]);
      });
    });
    entries.forEach(function(e,k){if(!files.has(k))entries.delete(k)});
    pending=Array.from(files.keys());
  }
  // The entry of a desktop id: the first readable one in folder order.
  function entry(k){
    var c=entries.get(k);if(c&&now()-c.at<TTL_MS)return c.e;
    var e=null,l=files.get(k)||[];
    for(var i=0;i<l.length&&!e;i++)e=read(l[i]);
    entries.set(k,{e:e,at:now()});
    if(e)e.claims.forEach(function(n){if(!n)return;var s=names.get(n);if(!s)names.set(n,s=new Set());s.add(k)});
    return e;
  }
  // The paths behind a key into out; false when time ran out (what was read is kept,
  // so asking again gets further).
  function resolve(k,until,out){
    var es=[];
    if(files.has(k))es.push(entry(k));
    if(!es[0]){
      // A window's name: any entry may claim it.
      while(pending.length){entry(pending.pop());if(now()>=until&&pending.length)return false}
      es=Array.from(names.get(k)||[]).map(entry).filter(function(e){return e&&e.claims.indexOf(k)>=0});
    }
    for(var i=0;i<es.length;i++){
      if(!es[i])continue;
      if(!es[i].paths){if(i&&now()>=until)return false;es[i].paths=pathsOf(es[i])}
      out.push.apply(out,es[i].paths);
    }
    return true;
  }
  function answer(k,paths){if(answers.size>=MAX_ANSWERS)answers.clear();answers.set(k,{paths:paths,at:now()})}
  // Background: ids the budget did not cover.
  // urgent: those of an access request, before all others.
  var want=new Set(),urgent=new Set(),busy=false;
  function later(k,q){(q||want).add(k);if(!busy){busy=true;setImmediate(step)}}
  function step(){
    var until=now()+SLICE_MS;
    do{
      var q=urgent.size?urgent:want,k=q.values().next().value,out=[],done=true;
      try{if(now()-filesAt>=TTL_MS)list();done=resolve(k,until,out);if(done)answer(k,out)}catch(e){}
      if(done){want.delete(k);urgent.delete(k)}
    }while(want.size+urgent.size&&now()<until);
    if(want.size+urgent.size)setImmediate(step);else busy=false;
  }
  var windowAt=-Infinity,spent=0;
  function lookup(k){
    var t=now(),a=answers.get(k);
    if(a&&t-a.at<TTL_MS)return a.paths;
    if(t-windowAt>=WINDOW_MS){windowAt=t;spent=0}
    var until=t+BUDGET_MS-spent,out=[];
    if(t<until){
      try{
        if(!files||t-filesAt>=TTL_MS)list();
        if(resolve(k,until,out)){answer(k,out);return out}
      }finally{spent+=now()-t}
    }
    later(k);
    return a?a.paths.concat(out):out;
  }
  function isId(id){return typeof id==="string"&&!!id.trim()&&!/[\\/]/.test(id)}
  function execIds(id){
    if(!isId(id))return[];
    var out=[],k=key(id);
    function add(p){if(typeof p==="string"&&p.charAt(0)==="/"&&out.indexOf(p)<0)out.push(p)}
    try{lookup(k).forEach(add)}catch(e){}
    (seen.get(k)||[]).forEach(add);
    return out;
  }
  execIds.first=function(ids){
    var until=now()+FIRST_MS;
    ids.filter(isId).map(key).forEach(function(k){
      var a=answers.get(k),out=[];
      if(a&&now()-a.at<TTL_MS)return;
      try{
        if(now()<until){
          if(!files||now()-filesAt>=TTL_MS)list();
          if(resolve(k,until,out)){answer(k,out);return}
        }
      }catch(e){}
      later(k,urgent);
    });
  };
  execIds.seen=function(id,pid){
    if(typeof pid!=="number"||!(pid>1)||pid===process.pid)return;
    var k=key(id);if(!k)return;
    var exe;try{exe=String(_fs.readlinkSync("/proc/"+pid+"/exe")).replace(/ \(deleted\)$/,"")}catch(e){return}
    if(exe.charAt(0)!=="/"||RUNNERS.test(_path.basename(exe)))return;
    var l=seen.get(k);
    if(!l){if(seen.size>=MAX_IDS)seen.delete(seen.keys().next().value);seen.set(k,l=[])}
    if(l.indexOf(exe)<0){if(l.length>=MAX_PATHS)l.shift();l.push(exe)}
  };
  globalThis.__cdbCuExecIds=execIds;
})();
