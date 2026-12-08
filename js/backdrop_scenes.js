/*
 * backdrop_scenes.js - registry of animated SVG backdrop scenes and frosted-glass
 * specs for Claude Desktop on Linux.
 *
 * Includes:
 *   - All 20 animated SVG scenes from Anthropic's Apache-2.0 theme-examples plugin
 *     (honu-lagoon, koi-mosaic, halftone-dawn, halftone-dusk, plotter-tide,
 *     plotter-tide-night, dither-dunes, dither-dunes-night, paper-garden,
 *     paper-garden-kraft, night-reef, snow-pines, braille-stars, teletext-clouds,
 *     vector-range, departure-board, blueprint, deep-water, aurora, ember).
 *   - 15 minimal animated SVG scenes for the Linux distro collection
 *     (arch-linux, cachyos, ubuntu, linux-mint, fedora, debian, nixos, opensuse,
 *     pop-os, manjaro, endeavouros, kali-linux, gentoo, zorin-os, linux-from-scratch).
 *   - 13 bespoke dual-mode animated SVG scenes for the Gaming theme collection
 *     (mario, playstation, gameboy, final-fantasy, zelda, warcraft, dragonball,
 *     gta-i, gta-ii, gta-iii, gta-iv, gta-v, gta-vi).
 *
 * Exposes globalThis.__cdbBackdropScenes = {
 *   list(): Array<{id, title, blurb, window, twin, category, glass}>,
 *   get(id): {id, title, blurb, window, twin, category, glass, svg, lightSvg, darkSvg} | null,
 *   buildSpec(raw): {id, title, svg, lightSvg, darkSvg, glass} | null
 * }
 *
 * SVGs are generated lazily on first request and cached in memory so startup pays
 * zero SVG construction cost for scenes that are not active.
 */
;(function(){
"use strict";
var __cdb_upMod={exports:{}};
(function(module,exports){
var{defineProperty:Dt,getOwnPropertyNames:wo,getOwnPropertyDescriptor:Mo}=Object,Lo=Object.prototype.hasOwnProperty;function So(t){return this[t]}var To=(t)=>{var e=(Ne??=new WeakMap).get(t),n;if(e)return e;if(e=Dt({},"__esModule",{value:!0}),t&&typeof t==="object"||typeof t==="function"){for(var o of wo(t))if(!Lo.call(e,o))Dt(e,o,{get:So.bind(t,o),enumerable:!(n=Mo(t,o))||n.enumerable})}return Ne.set(t,e),e},Ne;var Eo=(t)=>t;function Co(t,e){this[t]=Eo.bind(null,e)}var Oo=(t,e)=>{for(var n in e)Dt(t,n,{get:e[n],enumerable:!0,configurable:!0,set:Co.bind(e,n)})};var mi={};Oo(mi,{THEMES:()=>ui,sceneFault:()=>di,sceneOf:()=>ko});module.exports=To(mi);function Gt(t,e){return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${t} @media (prefers-reduced-motion: reduce) { * { animation: none !important } }</style><defs>${e}</defs>`}function v(t,e,n){return`<radialGradient id="${t}"><stop offset="0" stop-color="${e}" stop-opacity="${n}"/><stop offset="1" stop-color="${e}" stop-opacity="0"/></radialGradient>`}var Ft='<radialGradient id="calm" cx="0.5" cy="0.55" r="0.6"><stop offset="0" stop-color="#000" stop-opacity="0.12"/><stop offset="0.6" stop-color="#000" stop-opacity="0.05"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>',Ut='<rect width="1600" height="1000" fill="url(#calm)"/>';function Pe(){return`${Gt(`.shaft{transform-origin:50% 0;animation:sway 38s ease-in-out infinite alternate}
   .shaft.b{animation-duration:52s;animation-direction:alternate-reverse}
   .band{animation:drift 70s ease-in-out infinite alternate}
   .band.b{animation-duration:95s;animation-direction:alternate-reverse}
   .bubble{animation:rise 46s linear infinite}
   .honu{animation:glide 80s ease-in-out infinite alternate}
   @keyframes sway{from{transform:skewX(-5deg)}to{transform:skewX(6deg)}}
   @keyframes drift{from{transform:translateX(-90px)}to{transform:translateX(90px)}}
   @keyframes rise{from{transform:translateY(0);opacity:0}12%{opacity:1}85%{opacity:1}to{transform:translateY(-1150px);opacity:0}}
   @keyframes glide{from{transform:translate(0,0) rotate(-4deg)}to{transform:translate(-70px,-26px) rotate(3deg)}}`,`<linearGradient id="deep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f6f86"/><stop offset="0.45" stop-color="#0a4660"/><stop offset="1" stop-color="#041c30"/></linearGradient>
   <linearGradient id="ray" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#bff3ff" stop-opacity="0"/><stop offset="0.5" stop-color="#bff3ff" stop-opacity="0.3"/><stop offset="1" stop-color="#bff3ff" stop-opacity="0"/></linearGradient>
   <linearGradient id="down" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="0.92" stop-color="#000"/></linearGradient>
   <mask id="fade" maskUnits="userSpaceOnUse" x="-400" y="-40" width="2400" height="900"><rect x="-400" y="-40" width="2400" height="900" fill="url(#down)"/></mask>
   ${v("caustic","#9fe9f5",0.2)}
   ${v("orb","#c9f6ff",0.22)}${v("glint","#e8fdff",0.3)}${Ft}`)}
<rect width="1600" height="1000" fill="url(#deep)"/>
<g mask="url(#fade)">
<g transform="translate(-60 0) skewX(-14)"><rect class="shaft" x="0" y="-40" width="460" height="900" fill="url(#ray)"/></g>
<g transform="translate(1180 0) skewX(11)"><rect class="shaft b" x="0" y="-40" width="520" height="900" fill="url(#ray)"/></g>
<g transform="translate(250 0) skewX(-20)"><rect class="shaft b" x="0" y="-40" width="420" height="900" fill="url(#ray)" opacity="0.55"/></g>
</g>
<g class="band"><ellipse cx="380" cy="130" rx="620" ry="70" fill="url(#caustic)"/><ellipse cx="1280" cy="170" rx="540" ry="56" fill="url(#caustic)"/></g>
<g class="band b"><ellipse cx="300" cy="900" rx="700" ry="80" fill="url(#caustic)"/><ellipse cx="1350" cy="880" rx="560" ry="64" fill="url(#caustic)"/></g>
<g class="bubble" style="animation-delay:-4s"><circle cx="70" cy="1060" r="46" fill="url(#orb)"/></g>
<g class="bubble" style="animation-delay:-21s"><circle cx="1535" cy="1080" r="62" fill="url(#orb)"/><circle cx="1518" cy="1060" r="15" fill="url(#glint)"/></g>
<g class="bubble" style="animation-delay:-33s"><circle cx="1470" cy="1050" r="30" fill="url(#orb)"/></g>
<g class="bubble" style="animation-delay:-14s"><circle cx="150" cy="1070" r="26" fill="url(#orb)"/></g>
<g transform="translate(1300 800)"><g class="honu" opacity="0.5"><g fill="#0b3a4d">
  <ellipse cx="0" cy="0" rx="92" ry="62"/>
  <ellipse cx="108" cy="-10" rx="30" ry="20"/>
  <path d="M40 -52 q60 -64 104 -40 q-44 10 -78 62z"/><path d="M36 52 q58 60 96 34 q-40 -6 -70 -54z"/>
  <path d="M-58 -44 q-52 -30 -70 -6 q38 0 56 34z"/><path d="M-58 44 q-50 30 -66 8 q36 -2 54 -34z"/>
  <path d="M-92 0 l-30 6 l28 6z"/></g>
  <ellipse cx="0" cy="0" rx="70" ry="44" fill="#124d63"/></g></g>
${Ut}</svg>`}function Ae(){return`${Gt(`.ribbon{transform-origin:50% 0;animation:wave 44s ease-in-out infinite alternate}
   .ribbon.b{animation-duration:63s;animation-direction:alternate-reverse}
   .ribbon.c{transform-origin:50% 50%;animation-duration:90s}
   .haze{animation:breathe 30s ease-in-out infinite alternate}
   @keyframes wave{from{transform:translateX(-70px) skewX(-7deg) scaleY(0.94)}to{transform:translateX(70px) skewX(7deg) scaleY(1.08)}}
   @keyframes breathe{from{opacity:0.55}to{opacity:1}}`,`<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1136"/><stop offset="0.55" stop-color="#090b22"/><stop offset="1" stop-color="#05060f"/></linearGradient>
   ${v("green","#5dffb5",0.3)}${v("violet","#9f7bff",0.26)}${v("glow","#3affc0",0.2)}${v("dusk","#7a5cff",0.18)}${Ft}`)}
<rect width="1600" height="1000" fill="url(#night)"/>
<ellipse class="haze" cx="260" cy="80" rx="520" ry="260" fill="url(#glow)"/>
<ellipse class="haze" cx="1400" cy="60" rx="480" ry="240" fill="url(#dusk)" style="animation-delay:-12s"/>
<g class="ribbon"><ellipse cx="-40" cy="230" rx="330" ry="150" fill="url(#green)"/><ellipse cx="260" cy="170" rx="360" ry="170" fill="url(#green)"/><ellipse cx="600" cy="230" rx="340" ry="140" fill="url(#green)"/><ellipse cx="930" cy="160" rx="360" ry="150" fill="url(#green)"/><ellipse cx="1270" cy="110" rx="340" ry="140" fill="url(#green)"/><ellipse cx="1600" cy="170" rx="330" ry="150" fill="url(#green)"/></g>
<g class="ribbon b"><ellipse cx="80" cy="110" rx="340" ry="130" fill="url(#violet)"/><ellipse cx="460" cy="80" rx="360" ry="140" fill="url(#violet)"/><ellipse cx="860" cy="290" rx="330" ry="120" fill="url(#violet)"/><ellipse cx="1220" cy="270" rx="350" ry="130" fill="url(#violet)"/><ellipse cx="1560" cy="80" rx="340" ry="140" fill="url(#violet)"/></g>
<g class="ribbon c"><ellipse cx="90" cy="430" rx="300" ry="260" fill="url(#green)"/><ellipse cx="150" cy="700" rx="260" ry="220" fill="url(#violet)"/><ellipse cx="1510" cy="460" rx="300" ry="270" fill="url(#violet)"/><ellipse cx="1470" cy="720" rx="260" ry="220" fill="url(#green)"/><ellipse cx="800" cy="330" rx="520" ry="150" fill="url(#green)" opacity="0.5"/></g>
<path d="M0 1000 L0 930 L180 880 L330 925 L520 868 L700 930 L900 892 L1080 938 L1260 876 L1430 926 L1600 884 L1600 1000Z" fill="#03040b"/>
${Ut}</svg>`}function De(){return`${Gt(`.embers{animation:pulse 9s ease-in-out infinite alternate}
   .embers.b{animation-duration:13s;animation-direction:alternate-reverse}
   .ember{animation:lift 34s linear infinite}
   @keyframes pulse{from{opacity:0.6;transform:scale(0.97)}to{opacity:1;transform:scale(1.04)}}
   @keyframes lift{from{transform:translate(0,0);opacity:0}10%{opacity:0.9}70%{opacity:0.5}to{transform:translate(60px,-1100px);opacity:0}}`,`<linearGradient id="dusk2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0709"/><stop offset="0.6" stop-color="#1c0b0e"/><stop offset="1" stop-color="#3a1210"/></linearGradient>
   ${v("fire","#ff7a2a",0.5)}${v("coal","#ff3d1a",0.34)}${v("mote","#ffc27a",0.75)}${v("dim","#ffc27a",0.22)}${Ft}`)}
<rect width="1600" height="1000" fill="url(#dusk2)"/>
<ellipse class="embers b" cx="1380" cy="40" rx="620" ry="300" fill="url(#coal)" opacity="0.28"/>
<g style="transform-origin:120px 1000px" class="embers"><ellipse cx="120" cy="1010" rx="640" ry="520" fill="url(#fire)"/></g>
<g style="transform-origin:1500px 1000px" class="embers b"><ellipse cx="1500" cy="1020" rx="680" ry="560" fill="url(#coal)"/></g>
<ellipse cx="800" cy="1060" rx="900" ry="160" fill="url(#coal)" opacity="0.5"/>
<circle class="ember" cx="470" cy="1040" r="14" fill="url(#mote)" style="animation-delay:-3s"/>
<circle class="ember" cx="560" cy="1060" r="10" fill="url(#mote)" style="animation-delay:-17s"/>
<circle class="ember" cx="1380" cy="1050" r="18" fill="url(#mote)" style="animation-delay:-9s"/>
<circle class="ember" cx="1500" cy="1040" r="12" fill="url(#mote)" style="animation-delay:-25s"/>
<circle class="ember" cx="1250" cy="1070" r="9" fill="url(#mote)" style="animation-delay:-30s"/>
<circle class="ember" cx="120" cy="1080" r="18" fill="url(#dim)" style="animation-delay:-22s"/>
${Ut}</svg>`}var Io=[[-40,-40,720,520],[1660,-60,640,460],[1700,1080,600,480],[-80,1080,560,420]];function w(t){return Math.round(t*10)/10}function Bt(t){let e=Math.sin(t*127.1+311.7)*43758.5453;return e-Math.floor(e)}function Xt(t,e,n,o){let r=o*Math.PI/180;return[w(t+n*Math.cos(r)),w(e+n*Math.sin(r))]}function gt(t,e,n,o){return Xt(t,e,n,o).join(" ")}function Ge(t,e,n,o,r){let s=r>o?1:0;return`M${gt(t,e,n,o)}A${n} ${n} 0 0 ${s} ${gt(t,e,n,r)}`}function Ho(t,e,n){return`M${t-n} ${e}a${n} ${n} 0 1 0 ${n*2} 0a${n} ${n} 0 1 0 ${-n*2} 0`}function Ro(t,e,n,o,r,s,i,a,l){let c="";for(let p=a;p<=l;p+=s){let f=p/s%i===0?o:n;c+=`M${gt(t,e,f,p)}L${gt(t,e,r,p)}`}return c}function U(t,e){let r=Math.sqrt(19800),s=Math.cos(225*Math.PI/180),i=Math.sin(225*Math.PI/180),a=Math.cos(315*Math.PI/180),l=Math.sin(315*Math.PI/180),c=t*Math.PI/180,p=117+183*Math.cos(c)*e,f=r*Math.sin(c)*e;return[1440+p*s+f*a,830+p*i+f*l]}function _o(){let t="";for(let e=0;e<360;e+=4){let[n,o]=U(e,1);t+=`${t===""?"M":"L"}${w(n)} ${w(o)}`}return`${t}z`}function it(t){let o=2*Math.PI*t,r=o;for(let s=0;s<10;s+=1)r-=(r-0.639344262295082*Math.sin(r)-o)/(1-0.639344262295082*Math.cos(r));return r*180/Math.PI+180}function Wo(t){let e="";for(let n=0;n<t;n+=1){let o=it(n/t),[r,s]=U(o,0.965),[i,a]=U(o,1.035);e+=`M${w(r)} ${w(s)}L${w(i)} ${w(a)}`}return e}function Ue(){let t=[0],[e,n]=U(180,1);for(let r=1;r<=360;r+=1){let[s,i]=U(180+r,1);t.push((t[r-1]??0)+Math.hypot(s-e,i-n)),e=s,n=i}let o=t[360]??1;return t.map((r)=>r/o)}function Be(t,e){let n=e-180,o=Math.min(359,Math.floor(n)),r=t[o]??0,s=t[o+1]??1;return r+(s-r)*(n-o)}function vo(){let t="";for(let e=180;e<=900;e+=4){let[n,o]=U(e,1);t+=`${t===""?"M":"L"}${w(n)} ${w(o)}`}return t}function No(t){let e="",n="",o="",r="",s=0,i=Ue();for(let a=0;a<=t;a+=1){let[l,c]=U(it(a/t),1),p=Math.hypot(l-1440,c-830),f=Math.atan2(c-830,l-1440)*180/Math.PI;while(f<s-180)f+=360;while(f>s+180)f-=360;s=f;let u=w(a/t*100),d=(0.72+58/p).toFixed(2);e+=`${u}%{transform:rotate(${w(f)}deg) translateX(${w(p)}px) scale(${d})}`,n+=`${u}%{transform:rotate(${w(f)}deg) scaleX(${w(p)})}`,o+=`${u}%{transform:rotate(${w(f)}deg)}`;let m=a===t?1:Be(i,it(a/t));r+=`${u}%{stroke-dashoffset:${(-0.8200000000000001-m).toFixed(4)}}`}return`@keyframes cometRun{${e}}@keyframes radiusRun{${n}}@keyframes bearingRun{${o}}@keyframes trailRun{${r}}`}function Po(t,e,n,o){let r=w(-((360-o)/360)*n);return`<g class="orbit" style="animation-duration:${n}s;animation-delay:${r}s"><circle cx="${1440+t}" cy="830" r="${e}" fill="#dce8f7"/></g>`}function Ao(){let t=Io.map((n)=>`<ellipse cx="${n[0]}" cy="${n[1]}" rx="${n[2]}" ry="${n[3]}" fill="url(#washDeep)"/>`).join(""),e='<rect width="1600" height="1000" fill="url(#minorGrid)" mask="url(#notInColumn)"/><rect width="1600" height="1000" fill="url(#oddMajorGrid)" mask="url(#notInColumn)"/><rect width="1600" height="1000" fill="url(#evenMajorGrid)" mask="url(#fainterInColumn)"/>';return`<rect width="1600" height="1000" fill="#22508e"/>${t}<rect width="1600" height="1000" fill="url(#tooth)"/><rect width="1600" height="1000" fill="url(#minorGrid)" mask="url(#notInColumn)"/><rect width="1600" height="1000" fill="url(#oddMajorGrid)" mask="url(#notInColumn)"/><rect width="1600" height="1000" fill="url(#evenMajorGrid)" mask="url(#fainterInColumn)"/>`}function Do(){let t="";for(let e=0;e<46;e+=1){let n=w(Bt(e+3)*160),o=w(Bt(e+71)*160),r=Bt(e+131)>0.45;t+=`<rect x="${n}" y="${o}" width="${r?1.2:1.6}" height="1.2" fill="${r?"#dce8f7":"#0b2347"}" opacity="${r?0.07:0.1}"/>`}return t}function Go(){let n=`${Ge(1440,830,318,160,290)}${Ge(1440,830,330,160,290)}${Ro(1440,830,322,313,330,5,3,160,290)}`,o="M1094 830H1536M1440 484V926",r='<circle cx="1440" cy="830" r="11" fill="none" stroke="#cfe0f5" stroke-width="1.5" opacity=".7"/><circle cx="1440" cy="830" r="4" fill="#dce8f7" opacity=".9"/>',s=`<g opacity=".85">${Po(66,4.5,120,250)}</g>`,i=`<path fill="none" stroke="#cfe0f5" stroke-width="1.4" opacity=".5" d="${_o()}"/><path class="fine" d="${Wo(12)}"/>`;return`<path class="fine chain" d="M1094 830H1536M1440 484V926"/><path class="medium" d="${Ho(1440,830,66)}"/><path fill="none" stroke="url(#scaleFade)" stroke-width="1.4" opacity=".46" d="${n}"/>${i}<circle cx="1440" cy="830" r="11" fill="none" stroke="#cfe0f5" stroke-width="1.5" opacity=".7"/><circle cx="1440" cy="830" r="4" fill="#dce8f7" opacity=".9"/>${s}`}function Yt(t,e,n,o,r,s){return`<path class="trailRun" pathLength="2" style="${o};stroke-dasharray:0 ${(0.18-t).toFixed(2)} ${t} 3;stroke-dashoffset:${(-0.8200000000000001-r).toFixed(3)}" d="${s}" fill="none" stroke="#f2c14e" stroke-width="${e}" opacity="${n}"/>`}function Fo(){let t=`animation-duration:180s;animation-delay:-${Math.round(64.8)}s`,[e,n]=U(it(0.42),1),o=w(Math.hypot(e-1440,n-830)),r=w(Math.atan2(n-830,e-1440)*180/Math.PI),s=`<path class="radiusRun" style="${t};transform:rotate(${r}deg) scaleX(${o})" d="M1440 830h1" fill="none" stroke="#cfe0f5" stroke-width="1" opacity=".16"/>`,i=`<g class="cometRun" style="${t};transform:rotate(${r}deg) translateX(${o}px)"><path d="M1442 826.6L1498 830L1442 833.4z" fill="url(#tailFade)"/><circle cx="1440" cy="830" r="5" fill="#ffe08a"/></g>`,a=vo(),l=Be(Ue(),it(0.42)),c=`${Yt(0.18,1.6,0.2,t,l,a)}${Yt(0.11,2,0.25,t,l,a)}${Yt(0.05,2.6,0.35,t,l,a)}`,p=`<path class="bearingRun" style="${t};transform:rotate(${r}deg)" d="M1751 830h16" fill="none" stroke="#f2c14e" stroke-width="2" opacity=".75"/>`;return`${c}${s}${p}${i}`}function Fe(t){return`<stop offset="0" stop-color="#fff"/><stop offset=".1" stop-color="#fff"/><stop offset=".32" stop-color="#fff" stop-opacity="${t}"/><stop offset=".7" stop-color="#fff" stop-opacity="${t}"/><stop offset=".92" stop-color="#fff"/><stop offset="1" stop-color="#fff"/>`}function Ye(){let t=`
.medium{fill:none;stroke:#cfe0f5;stroke-width:1.1;opacity:.26}
.fine{fill:none;stroke:#cfe0f5;stroke-width:.8;opacity:.2}
.chain{stroke-dasharray:26 5 4 5}
.orbit,.cometRun,.radiusRun,.bearingRun{transform-origin:1440px 830px}
.orbit{animation:orbit 600s linear infinite}
.cometRun{animation:cometRun 180s linear infinite}
.radiusRun{animation:radiusRun 180s linear infinite}
.bearingRun{animation:bearingRun 180s linear infinite}
.trailRun{animation:trailRun 180s linear infinite}
@keyframes orbit{to{transform:rotate(-360deg)}}
${No(120)}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,[e,n]=Xt(1440,830,324,160),[o,r]=Xt(1440,830,324,290),s=`
<radialGradient id="washDeep"><stop offset="0" stop-color="#0e2c58" stop-opacity=".78"/><stop offset=".4" stop-color="#0e2c58" stop-opacity=".46"/><stop offset=".72" stop-color="#0e2c58" stop-opacity=".15"/><stop offset="1" stop-color="#0e2c58" stop-opacity="0"/></radialGradient>
<linearGradient id="scaleFade" gradientUnits="userSpaceOnUse" x1="${e}" y1="${n}" x2="${o}" y2="${r}"><stop offset="0" stop-color="#cfe0f5" stop-opacity="0"/><stop offset=".16" stop-color="#cfe0f5"/><stop offset=".84" stop-color="#cfe0f5"/><stop offset="1" stop-color="#cfe0f5" stop-opacity="0"/></linearGradient>
<linearGradient id="tailFade"><stop offset="0" stop-color="#f2c14e" stop-opacity=".95"/><stop offset=".5" stop-color="#f2c14e" stop-opacity=".45"/><stop offset="1" stop-color="#f2c14e" stop-opacity="0"/></linearGradient>
<pattern id="tooth" width="160" height="160" patternUnits="userSpaceOnUse">${Do()}</pattern>
<pattern id="minorGrid" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M20.5 0v100M40.5 0v100M60.5 0v100M80.5 0v100M0 20.5h100M0 40.5h100M0 60.5h100M0 80.5h100" stroke="#cfe0f5" stroke-opacity=".07" fill="none"/></pattern>
<pattern id="oddMajorGrid" width="200" height="200" patternUnits="userSpaceOnUse"><path d="M100.5 0v200M0 100.5h200" stroke="#cfe0f5" stroke-opacity=".14" fill="none"/></pattern>
<pattern id="evenMajorGrid" width="200" height="200" patternUnits="userSpaceOnUse"><path d="M.5 0v200M0 .5h200" stroke="#cfe0f5" stroke-opacity=".14" fill="none"/></pattern>
<linearGradient id="notInColumnRamp">${Fe(0)}</linearGradient>
<linearGradient id="fainterInColumnRamp">${Fe(0.35)}</linearGradient>
<mask id="notInColumn" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#notInColumnRamp)"/></mask>
<mask id="fainterInColumn" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#fainterInColumnRamp)"/></mask>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${t}</style><defs>${s}</defs>
${Ao()}
${Go()}
${Fo()}
</svg>`}function T(t,e,n){let o=Math.imul(t|0,374761393)+Math.imul(e|0,668265263)+Math.imul(n|0,2147483647)|0;return o=Math.imul(o^o>>>15,2246822507),o=Math.imul(o^o>>>13,3266489909),o=o^o>>>16,(o>>>0)/4294967296}function E(t,e,n){let o=Math.min(1,Math.max(0,(n-t)/(e-t)));return o*o*(3-2*o)}function $t(t,e,n,o){let r=Math.floor(t/n),s=Math.floor(e/n),i=E(0,1,t/n-r),a=E(0,1,e/n-s),l=T(r,s,o)*(1-i)+T(r+1,s,o)*i,c=T(r,s+1,o)*(1-i)+T(r+1,s+1,o)*i;return l*(1-a)+c*a}function tt(t,e){return t*19+3+e*7}function at(t,e){return t*33+3+e*7}var Uo=[2,5,0,7,3,4,1,6];function Kt(t,e,n,o){let r=T(t,e,40+o*2)<0.5,s=T(t,e,41+o*2)<0.5,i=[];for(let a=0;a<n;a+=1){let l=Uo[a]??0,c=r?1-l%2:l%2,p=s?3-(l>>1):l>>1;i.push({x:tt(t,c),y:at(e,p)})}return i}function H(t,e,n,o){let r=t.get(e);if(r===void 0)t.set(e,[{x:n,y:o}]);else r.push({x:n,y:o})}function Xe(t,e){return t.some((n)=>n.x===e.x&&n.y===e.y)}var Bo={dust:{colour:"#4c62b4",opacity:0.7,width:2.8},haze:{colour:"#8ea6ff",opacity:0.8,width:3.5},cloud:{colour:"#b4c2ff",opacity:0.95,width:4.1},star:{colour:"#dde4ff",opacity:0.95,width:4.7},warm:{colour:"#ffdcae",opacity:0.95,width:4.6},orchid:{colour:"#c890d6",opacity:0.85,width:4},amber:{colour:"#e9d3ad",opacity:1,width:4.4},figure:{colour:"#fff1d0",opacity:0.88,width:4.4},ridgeCrest:{colour:"#4a5ca6",opacity:0.7,width:4}},jt="#0d1536",Yo="#070b1f";function Zt(t,e,n){let o="#";for(let r=0;r<3;r+=1){let s=parseInt(t.slice(1+r*2,3+r*2),16),i=parseInt(n.slice(1+r*2,3+r*2),16);o+=Math.round(s*e+i*(1-e)).toString(16).padStart(2,"0")}return o}function D(t){let e="";for(let[n,o]of t){let r=Bo[n];o.sort((a,l)=>a.y-l.y||a.x-l.x);let s="",i=null;for(let a of o)s+=i!==null&&i.y===a.y?`m${a.x-i.x} 0h0`:`M${a.x} ${a.y}h0`,i=a;e+=`<path d="${s}" stroke="${Zt(r.colour,r.opacity,n==="ridgeCrest"?Yo:jt)}" stroke-width="${r.width}"/>`}return e}function Xo(){let t=[];for(let e=0;e<=60;e+=1){let n=e/60,o=(1-n)*(1-n)*1830+2*(1-n)*n*1430+n*n*1010,r=(1-n)*(1-n)*-60+2*(1-n)*n*470+n*n*1040;t.push({x:o,y:r,t:n})}return t.map((e,n)=>{let o=t[Math.max(0,n-1)]??e,r=t[Math.min(t.length-1,n+1)]??e,s=Math.hypot(r.x-o.x,r.y-o.y);return{x:e.x,y:e.y,t:e.t,tangentX:(r.x-o.x)/s,tangentY:(r.y-o.y)/s}})}function je(t,e,n){let o=void 0,r=1/0;for(let h of n){let y=(h.x-t)*(h.x-t)+(h.y-e)*(h.y-e);if(y<r)r=y,o=h}if(o===void 0)return{brightness:0,along:0,across:0,underCards:1};let s=(t-o.x)*o.tangentY-(e-o.y)*o.tangentX,i=(66+80*E(0.15,0.85,o.t))*(0.7+0.6*$t(o.t*900,0,130,19)),a=Math.exp(-(s*s)/(i*i)),l=(0.62+0.38*E(0.1,0.7,o.t))*(1-E(0.86,0.98,o.t)),c=4+38*Math.sin(o.t*8)+16*Math.sin(o.t*19+1),p=22+12*o.t,f=1-0.93*Math.exp(-((s-c)*(s-c))/(p*p)),u=0.3+2*$t(t,e,105,11)*$t(t,e,41,12),d=1-E(1150,1230,t)*(1-E(230,310,e));return{brightness:Math.min(1,(0.3*Math.pow(a,0.8)+0.86*Math.pow(a,1.2)*u)*l*f)*(0.25+0.75*d),along:o.t,across:s,underCards:d}}function zt(t,e){let n=E(330,470,t)*(1-E(1070,1260,t)),o=E(30,110,e)*(1-E(860,940,e));return 1-0.8*n*o}var Ko=["dust","haze","cloud","star"];function Ke(t,e,n,o,r){if(e&&o<3)return"warm";if(n&&o<2)return"orchid";let s=(o===0&&r>=3?1:0)-(o>=r-1&&r>=2?1:0)-(o>=r-2&&r>=4?1:0);return Ko[Math.min(3,Math.max(0,t+s))]??"dust"}function zo(t){let e=new Map,n=[];for(let s=0;s<8;s+=1)n.push({first:new Map,second:new Map});let o=[new Map,new Map,new Map,new Map];for(let s=Math.floor(-3.0303030303030303);s*33<1000;s+=1)for(let i=Math.floor(47.36842105263158);i*19<1730;i+=1){let a=i*19+9.5,l=s*33+16.5,c=je(a,l,t),p=c.brightness*Math.pow(zt(a,l),1.6),f=Math.min(6,Math.floor(p*7+T(i,s,1)*1.3-0.25));if(f<=0)continue;let u=Math.min(7,Math.max(1,f+(T(i,s,2)<0.5?-1:1))),d=(i+s)%2===0,m=d&&p>0.5&&T(i,s,4)<0.5,h=!m&&d&&p>0.22&&p<0.6&&T(i,s,21)<0.2,y=p<0.25||c.underCards<0.5?0:p<0.45?1:p<0.72?2:3;if(p>0.22&&T(i,s,19)<0.11){let C=o[Math.min(3,Math.floor(E(0.12,0.88,c.along)*4))];if(C===void 0)continue;let S=Kt(i,s,Math.min(6,f+1),0);for(let[I,ve]of S.entries())H(C,I<2?m?"warm":"star":"cloud",ve.x,ve.y);continue}let g=n[Math.floor(c.along*0.999*8)];if(g===void 0)continue;let x=Kt(i,s,f,0),b=Kt(i,s,u,1);for(let[C,S]of x.entries())H(Xe(b,S)?e:g.first,Ke(y,m,h,C,f),S.x,S.y);for(let[C,S]of b.entries())if(!Xe(x,S))H(g.second,Ke(y,m,h,C,u),S.x,S.y)}let r=D(e);for(let[s,i]of n.entries()){let a=(s*40/8).toFixed(1);r+=`<g class="first" style="animation-delay:-${a}s">${D(i.first)}</g><g class="second" style="animation-delay:-${a}s">${D(i.second)}</g>`}for(let[s,i]of o.entries())r+=`<g class="pulse p${s}">${D(i)}</g>`;return r}function jo(t,e){if(t<450)return e<330?0:e<640?1:2;if(t>1150)return e<480?3:4;return e<500?5:t<800?2:4}function Zo(t){let e=new Map,n=[];for(let r=0;r<6;r+=1)n.push({small:new Map,medium:new Map,large:new Map});for(let r=Math.floor(-3.0303030303030303);r*33<1000;r+=1)for(let s=Math.floor(-5.7894736842105265);s*19<1730;s+=1){let i=s*19+9.5,a=r*33+16.5,l=0.085*zt(i,a)*(0.5+$t(i,a,240,21));if(T(s,r,5)>=l)continue;if(je(i,a,t).brightness>0.2)continue;let c=T(s,r,6)<0.5?0:1,p=1+Math.floor(T(s,r,7)*2),f=tt(s,c),u=at(r,p),d=tt(s,1-c),m=T(s,r,8),h=zt(i,a)<0.6,y=m<0.86?"star":m<0.96?"warm":"amber";if(h||T(s,r,9)>=0.36){if(H(e,h?"dust":m<0.5?"haze":m<0.85?"cloud":y,f,u),!h&&m>0.8)H(e,"haze",d,u);continue}let g=n[jo(i,a)];if(g===void 0)continue;H(g.small,"cloud",f,u),H(g.medium,y,f,u),H(g.medium,"haze",d,u),H(g.large,y,f,u),H(g.large,"cloud",d,u),H(g.large,"cloud",f,u-7),H(g.large,"haze",f,u+7)}let o=D(e);for(let[r,s]of n.entries())o+=`<g class="tw t${r}"><g class="small">${D(s.small)}</g><g class="medium">${D(s.medium)}</g><g class="large">${D(s.large)}</g></g>`;return o}var Vo=[{stars:[[1192,276,2],[1213,305,3],[1198,335,2],[1246,324,2],[1278,348,4],[1304,382,2],[1312,417,3],[1336,439,2]],joins:[[0,1],[1,2],[1,3],[3,4],[4,5],[5,6],[6,7]]}];function qo(){let t=[new Map,new Map,new Map,new Map],e="";for(let n of Vo){let o=[];for(let[r,s]of n.stars.entries()){let i=Math.floor(s[0]/19),a=Math.floor(s[1]/33),l=s[2]>=4?3:s[2]>=3?2:1,c=s[2]>=2?2:1,p=t[r%4];if(p===void 0)continue;for(let f=0;f<l;f+=1)for(let u=0;u<c;u+=1)H(p,"figure",tt(i,u),at(a,1+f));o.push({x:tt(i,0)+(c-1)*7/2,y:at(a,1)+(l-1)*7/2,reach:8+l*4})}for(let r of n.joins){let s=o[r[0]],i=o[r[1]];if(s===void 0||i===void 0)continue;let a=Math.hypot(i.x-s.x,i.y-s.y),l=(i.x-s.x)/a,c=(i.y-s.y)/a;e+=`M${(s.x+l*s.reach).toFixed(1)} ${(s.y+c*s.reach).toFixed(1)}L${(i.x-l*i.reach).toFixed(1)} ${(i.y-c*i.reach).toFixed(1)}`}}return`<path d="${e}" stroke="${Zt("#8ea6ff",0.24,jt)}" stroke-width="2.2" stroke-dasharray="0 8"/>`+t.map((n,o)=>`<g class="wink p${o}">${D(n)}</g>`).join("")}function Ze(t){return 990-140*E(1000,1640,t)-180*(1-E(-60,500,t))-10*Math.sin(t/173+0.6)-6*Math.sin(t/61+2.1)}function Jo(t){return 968-110*E(1120,1520,t)+50*E(1500,1720,t)-110*(1-E(60,640,t))-12*Math.sin(t/227+2.4)-6*Math.sin(t/83+0.3)}function ze(t){let e="M-30 1010";for(let n=-30;n<=1630;n+=10)e+=`L${n} ${t(n).toFixed(1)}`;return`${e}L1630 1010z`}function Qo(){let t=new Map;for(let e=-1;e*19<1610;e+=1)for(let n=Math.floor(21.818181818181817);n*33<1010;n+=1)for(let o=0;o<8;o+=1){let r=tt(e,o%2),s=at(n,o>>1),i=s-Ze(r)-4;if(i>=0&&i<8&&T(r,s,13)<0.94)H(t,"ridgeCrest",r,s)}return D(t)}var tr=[[14,300,110,"glowBlue"],[32,330,150,"glowCore"],[47,280,130,"glowBlue"]];function er(t){let e="";for(let[n,o]of tr.entries()){let r=t[o[0]];if(r===void 0)continue;let s=Math.atan2(r.tangentY,r.tangentX)*180/Math.PI;e+=`<ellipse class="breath b${n}" cx="${r.x.toFixed(0)}" cy="${r.y.toFixed(0)}" rx="${o[1]}" ry="${o[2]}" fill="url(#${o[3]})" transform="rotate(${s.toFixed(1)} ${r.x.toFixed(0)} ${r.y.toFixed(0)})"/>`}return e}function nr(){let t="";for(let e=0;e<20;e+=1){let n=Number(Math.pow(0.84,e).toFixed(2));t+=`<path d="M${(1215-e*9.6).toFixed(1)} ${(470-e*6).toFixed(1)}h0" stroke="${Zt(e<3?"#fff6d0":"#e6ebff",n,jt)}" stroke-width="${e===0?5.4:e<4?4.2:3.4}"/>`}return`<g class="shoot">${t}</g>`}function Ve(){let t=Xo(),e=`
path{fill:none;stroke-linecap:round}
.sky{transform-origin:-120px -140px;animation:turn 280s steps(560) -140s infinite alternate}
.second{stroke-opacity:0}
.first{animation:first 40s steps(1) infinite}.second{animation:second 40s steps(1) infinite}
.breath{animation:breath 74s steps(12) infinite alternate}.b1{animation-delay:-25s}.b2{animation-delay:-50s}
.pulse{animation:pulse 9s steps(1) infinite}.wink{animation:wink 9s steps(1) infinite}.p1{animation-duration:11s;animation-delay:-3s}.p2{animation-duration:13s;animation-delay:-8s}.p3{animation-duration:14s;animation-delay:-5s}
.tw .medium,.tw .large{stroke-opacity:0}
.tw .small{animation:small 11s steps(1) infinite}.tw .medium{animation:medium 11s steps(1) infinite}.tw .large{animation:large 11s steps(1) infinite}
.tw.t1 g{animation-duration:13s;animation-delay:-4s}.tw.t2 g{animation-duration:17s;animation-delay:-11s}
.tw.t3 g{animation-duration:9s;animation-delay:-6s}.tw.t4 g{animation-duration:19s;animation-delay:-2s}.tw.t5 g{animation-duration:14s;animation-delay:-8.5s}
.shoot{stroke-opacity:0;animation:shoot 46s linear -37.9s infinite}
@keyframes turn{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}
@keyframes first{0%{stroke-opacity:1}40%{stroke-opacity:.66}43%{stroke-opacity:.33}46%{stroke-opacity:0}90%{stroke-opacity:.33}93%{stroke-opacity:.66}96%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes second{0%{stroke-opacity:0}40%{stroke-opacity:.33}43%{stroke-opacity:.66}46%{stroke-opacity:1}90%{stroke-opacity:.66}93%{stroke-opacity:.33}96%{stroke-opacity:0}100%{stroke-opacity:0}}
@keyframes breath{from{fill-opacity:.7}to{fill-opacity:1}}
@keyframes pulse{0%{stroke-opacity:1}30%{stroke-opacity:.8}36%{stroke-opacity:.65}42%{stroke-opacity:.5}48%{stroke-opacity:.35}70%{stroke-opacity:.5}76%{stroke-opacity:.6}82%{stroke-opacity:.8}88%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes wink{0%{stroke-opacity:1}40%{stroke-opacity:.8}46%{stroke-opacity:.62}52%{stroke-opacity:.45}70%{stroke-opacity:.62}76%{stroke-opacity:.8}82%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes small{0%{stroke-opacity:1}30%{stroke-opacity:.6}36%{stroke-opacity:.25}42%{stroke-opacity:0}92%{stroke-opacity:.3}96%{stroke-opacity:.7}100%{stroke-opacity:1}}
@keyframes medium{0%{stroke-opacity:0}30%{stroke-opacity:.4}36%{stroke-opacity:.75}42%{stroke-opacity:1}58%{stroke-opacity:.6}62%{stroke-opacity:.25}66%{stroke-opacity:0}80%{stroke-opacity:.4}84%{stroke-opacity:1}92%{stroke-opacity:.6}96%{stroke-opacity:.25}100%{stroke-opacity:0}}
@keyframes large{0%{stroke-opacity:0}58%{stroke-opacity:.4}62%{stroke-opacity:.75}66%{stroke-opacity:1}80%{stroke-opacity:.6}84%{stroke-opacity:0}100%{stroke-opacity:0}}
@keyframes shoot{0%,95%{stroke-opacity:0;transform:translate(0,0)}95.5%{stroke-opacity:1}99.2%{stroke-opacity:.9}100%{stroke-opacity:0;transform:translate(260px,162px)}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,n=`
<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d26"/><stop offset="0.4" stop-color="#0b1230"/><stop offset="0.75" stop-color="#0f183e"/><stop offset="1" stop-color="#121c48"/></linearGradient>
<radialGradient id="glowBlue"><stop offset="0" stop-color="#2b3676" stop-opacity="0.32"/><stop offset="0.35" stop-color="#2b3676" stop-opacity="0.2"/><stop offset="0.7" stop-color="#2b3676" stop-opacity="0.07"/><stop offset="1" stop-color="#2b3676" stop-opacity="0"/></radialGradient>
<radialGradient id="glowCore"><stop offset="0" stop-color="#3d3a7c" stop-opacity="0.42"/><stop offset="0.4" stop-color="#30367a" stop-opacity="0.22"/><stop offset="0.72" stop-color="#2b3676" stop-opacity="0.07"/><stop offset="1" stop-color="#2b3676" stop-opacity="0"/></radialGradient>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>
path{fill:none;stroke-linecap:round}
.sky{transform-origin:-120px -140px;animation:turn 280s steps(560) -140s infinite alternate}
.second{stroke-opacity:0}
.first{animation:first 40s steps(1) infinite}.second{animation:second 40s steps(1) infinite}
.breath{animation:breath 74s steps(12) infinite alternate}.b1{animation-delay:-25s}.b2{animation-delay:-50s}
.pulse{animation:pulse 9s steps(1) infinite}.wink{animation:wink 9s steps(1) infinite}.p1{animation-duration:11s;animation-delay:-3s}.p2{animation-duration:13s;animation-delay:-8s}.p3{animation-duration:14s;animation-delay:-5s}
.tw .medium,.tw .large{stroke-opacity:0}
.tw .small{animation:small 11s steps(1) infinite}.tw .medium{animation:medium 11s steps(1) infinite}.tw .large{animation:large 11s steps(1) infinite}
.tw.t1 g{animation-duration:13s;animation-delay:-4s}.tw.t2 g{animation-duration:17s;animation-delay:-11s}
.tw.t3 g{animation-duration:9s;animation-delay:-6s}.tw.t4 g{animation-duration:19s;animation-delay:-2s}.tw.t5 g{animation-duration:14s;animation-delay:-8.5s}
.shoot{stroke-opacity:0;animation:shoot 46s linear -37.9s infinite}
@keyframes turn{from{transform:rotate(-3deg)}to{transform:rotate(3deg)}}
@keyframes first{0%{stroke-opacity:1}40%{stroke-opacity:.66}43%{stroke-opacity:.33}46%{stroke-opacity:0}90%{stroke-opacity:.33}93%{stroke-opacity:.66}96%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes second{0%{stroke-opacity:0}40%{stroke-opacity:.33}43%{stroke-opacity:.66}46%{stroke-opacity:1}90%{stroke-opacity:.66}93%{stroke-opacity:.33}96%{stroke-opacity:0}100%{stroke-opacity:0}}
@keyframes breath{from{fill-opacity:.7}to{fill-opacity:1}}
@keyframes pulse{0%{stroke-opacity:1}30%{stroke-opacity:.8}36%{stroke-opacity:.65}42%{stroke-opacity:.5}48%{stroke-opacity:.35}70%{stroke-opacity:.5}76%{stroke-opacity:.6}82%{stroke-opacity:.8}88%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes wink{0%{stroke-opacity:1}40%{stroke-opacity:.8}46%{stroke-opacity:.62}52%{stroke-opacity:.45}70%{stroke-opacity:.62}76%{stroke-opacity:.8}82%{stroke-opacity:1}100%{stroke-opacity:1}}
@keyframes small{0%{stroke-opacity:1}30%{stroke-opacity:.6}36%{stroke-opacity:.25}42%{stroke-opacity:0}92%{stroke-opacity:.3}96%{stroke-opacity:.7}100%{stroke-opacity:1}}
@keyframes medium{0%{stroke-opacity:0}30%{stroke-opacity:.4}36%{stroke-opacity:.75}42%{stroke-opacity:1}58%{stroke-opacity:.6}62%{stroke-opacity:.25}66%{stroke-opacity:0}80%{stroke-opacity:.4}84%{stroke-opacity:1}92%{stroke-opacity:.6}96%{stroke-opacity:.25}100%{stroke-opacity:0}}
@keyframes large{0%{stroke-opacity:0}58%{stroke-opacity:.4}62%{stroke-opacity:.75}66%{stroke-opacity:1}80%{stroke-opacity:.6}84%{stroke-opacity:0}100%{stroke-opacity:0}}
@keyframes shoot{0%,95%{stroke-opacity:0;transform:translate(0,0)}95.5%{stroke-opacity:1}99.2%{stroke-opacity:.9}100%{stroke-opacity:0;transform:translate(260px,162px)}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}</style><defs>
<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080d26"/><stop offset="0.4" stop-color="#0b1230"/><stop offset="0.75" stop-color="#0f183e"/><stop offset="1" stop-color="#121c48"/></linearGradient>
<radialGradient id="glowBlue"><stop offset="0" stop-color="#2b3676" stop-opacity="0.32"/><stop offset="0.35" stop-color="#2b3676" stop-opacity="0.2"/><stop offset="0.7" stop-color="#2b3676" stop-opacity="0.07"/><stop offset="1" stop-color="#2b3676" stop-opacity="0"/></radialGradient>
<radialGradient id="glowCore"><stop offset="0" stop-color="#3d3a7c" stop-opacity="0.42"/><stop offset="0.4" stop-color="#30367a" stop-opacity="0.22"/><stop offset="0.72" stop-color="#2b3676" stop-opacity="0.07"/><stop offset="1" stop-color="#2b3676" stop-opacity="0"/></radialGradient></defs>
<rect width="1600" height="1000" fill="url(#night)"/>
<g class="sky">
${er(t)}
${zo(t)}
${Zo(t)}
${qo()}
</g>
${nr()}
<path d="${ze(Jo)}" style="fill:#0a1030"/><path d="${ze(Ze)}" style="fill:#070b1f"/>
${Qo()}
</svg>`}function Jt(t,e){return`-${((t%e+e)%e).toFixed(2)}s`}function G(t){let e=t*2654435761%4294967296;return e=(e^e>>>13)>>>0,e=e*1274126177%4294967296,((e^e>>>16)>>>0)/4294967296}function qe(t,e,n){let o=(e-t+1)*10;return`M${t*10} ${n*10}h${o}v10h-${o}z`}function Qe(t){let e=new Map;for(let o of t){let r=e.get(o.row)??[];r.push(o.column),e.set(o.row,r)}let n="";for(let[o,r]of e){let s=[...r].sort((c,p)=>c-p),i=!1,a=0,l=0;for(let c of s){if(i&&c===l+1){l=c;continue}if(i)n+=qe(a,l,o);i=!0,a=c,l=c}if(i)n+=qe(a,l,o)}return n}function or(){let t=[],e=new Set,n=1;while(t.length<28){n+=1;let o=1+Math.floor(G(n*3)*3),r=1+Math.floor(G(n*5)*4),s=G(n*7)>0.5?1:-1;if(o===1&&s<0||o===3&&s>0)continue;let i=G(n*11)>0.5?0:6,a=2+Math.floor(G(n*13)*3),l=[];for(let f=0;f<7;f+=1)if(f!==r+1)l.push({column:o,row:f});for(let f=1;f<=3;f+=1){let u=o+s*f,d=i===0?f-1:7-f;if(u>=0&&u<=4)l.push({column:u,row:d})}let c=s>0?o-2:o+2;if(c>=0&&c+1<=4&&c-1!==o&&c+2!==o)l.push({column:c,row:a},{column:c+1,row:a});else l.push({column:s>0?0:4,row:a});l.push({column:s>0?4:0,row:i===0?6:0});let p=l.map((f)=>`${f.column},${f.row}`).sort().join(" ");if(e.has(p))continue;e.add(p),t.push(l)}return t}function rr(t,e,n,o){let r=Math.floor(G(n)*28),s=(r+1+Math.floor(G(n+101)*27))%28,i=`x="${t}" y="${e}" style="animation-delay:${Jt(160-o,320)}"`;return`<use href="#letter${r}" class="was" ${i}/><use href="#letter${s}" class="next" ${i}/>`}function qt(t){let e=t===2?0.6:t===8?0.55:1;return(0.55+0.45*G(700+t))*e}function sr(t,e,n){let o=(qt(t)*0.74).toFixed(3),r=(qt(t)*0.98).toFixed(3),s="animation-timing-function:steps(24)";return`@keyframes fresh${t}{0%{fill-opacity:${r};animation-timing-function:steps(24)}${n.toFixed(2)}%{fill-opacity:${o}}${(50-2*e).toFixed(2)}%{fill-opacity:${o}}50%{fill-opacity:${r};animation-timing-function:steps(24)}${(50+n).toFixed(2)}%{fill-opacity:${o}}${(100-2*e).toFixed(2)}%{fill-opacity:${o}}100%{fill-opacity:${r}}}`}function ir(){let e="",n="";for(let o=2;o<=8;o+=1){let r=12+o*10,i=13+(o*3+1)%10*16,a=Jt(160-i-1,320),l="";for(let f=0;f<7;f+=1){let u=f>=2?1:0;if(G(900+o*17+f)<0.24)continue;l+=rr(1180+(f*7+u)*10,r*10,500+o*13+f,i+f*0.4)}let c=[2,3,4].map((f)=>({column:116,row:r+f})),p=(qt(o)*0.74).toFixed(3);if(e+=`<g style="fill-opacity:${p};animation:fresh${o} 320s linear ${a} infinite">${l}</g><path class="lamp" style="animation-delay:${a}" d="${Qe(c)}" fill="url(#dotTeal)"/>`,o>2)n+=`M1150 ${(r-1)*10}h520v10h-520z`}return`<path d="${n}" fill="url(#rule)"/><g fill="url(#dotAmber)">${e}</g>`}function ar(t,e,n,o){let r="";for(let s=0;s<1000;s+=50){let i=Math.max(n,t-s/2),a=Math.min(o,t+e-s/2);if(a>i)r+=`M${i.toFixed(0)} ${s}H${a.toFixed(0)}v50H${i.toFixed(0)}z`}return r}function lr(){let t="",e=150,n=[{from:0,to:290,level:1},{from:290,to:360,level:0.6},{from:360,to:420,level:0.25}];for(let o=0;o<16;o+=1){let r=o*e,s=Jt(30-o*120/16,120);for(let i of n){let a=ar(r,e,i.from,i.to);if(a!=="")t+=`<path class="swell" style="--peak:${i.level};animation-delay:${s}" d="${a}"/>`}}return`<g fill="url(#swellDot)">${t}</g>`}function Je(t,e,n,o){return`<radialGradient id="${t}Halo"><stop offset="0" stop-color="${e}" stop-opacity="0.5"/><stop offset="0.5" stop-color="${e}" stop-opacity="0.18"/><stop offset="1" stop-color="${e}" stop-opacity="0"/></radialGradient><pattern id="${t}" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="url(#${t}Halo)"/><circle cx="5" cy="5" r="2.5" fill="${n}"/><circle cx="5" cy="5" r="1.05" fill="${o}"/></pattern>`}function Vt(t,e,n){return`<pattern id="${t}" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="${e}" fill="${n}"/></pattern>`}function cr(t){let e=Math.max(0,Math.min(1,t));return e*e*(3-2*e)}function fr(t){return 0.55+0.45*cr((0.34-Math.min(t,1-t))/0.2)}function pr(){let t="";for(let e=0;e<=24;e+=1)t+=`<stop offset="${(e/24).toFixed(3)}" stop-color="#1f1710" stop-opacity="${(1-fr(e/24)).toFixed(3)}"/>`;return`<linearGradient id="middleVeil" x1="0" y1="0" x2="1" y2="0">${t}</linearGradient>`}function tn(){let t=or(),e=0.375,n=6.25,o=[];for(let i=2;i<=8;i+=1)o.push(i);let r=`
.was{animation:was 320s linear infinite}
.next{opacity:0;animation:next 320s linear infinite}
@keyframes was{0%{opacity:1}${49.625 .toFixed(2)}%{opacity:1}50%{opacity:0}${99.625 .toFixed(2)}%{opacity:0}100%{opacity:1}}
@keyframes next{0%{opacity:0}${49.625 .toFixed(2)}%{opacity:0}50%{opacity:1}${99.625 .toFixed(2)}%{opacity:1}100%{opacity:0}}
${o.map((i)=>sr(i,0.375,6.25)).join(`
`)}
@keyframes lamp{0%{fill-opacity:.9;animation-timing-function:steps(24)}${6.25 .toFixed(2)}%{fill-opacity:0}${49.25 .toFixed(2)}%{fill-opacity:0}50%{fill-opacity:.9;animation-timing-function:steps(24)}${56.25 .toFixed(2)}%{fill-opacity:0}${99.25 .toFixed(2)}%{fill-opacity:0}100%{fill-opacity:.9}}
.lamp{fill-opacity:0;animation:lamp 320s linear infinite}
.swell{fill-opacity:0;animation:swell 120s steps(20) infinite}
@keyframes swell{0%{fill-opacity:0}16%{fill-opacity:var(--peak)}32%{fill-opacity:0}100%{fill-opacity:0}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,s=`
${Vt("unlit",1.5,"#3a2b1d")}
${Vt("rule",1.6,"#523c1e")}
${Vt("swellDot",1.9,"#7a5526")}
${Je("dotAmber","#ee8f1c","#f2a53a","#ffe0aa")}
${Je("dotTeal","#2fb89c","#5fd0b8","#d8fff5")}
${pr()}
${t.map((i,a)=>`<path id="letter${a}" d="${Qe(i)}"/>`).join("")}`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${r}</style><defs>${s}</defs>
<rect width="1600" height="1000" fill="#1f1710"/>
<rect width="1600" height="1000" fill="url(#unlit)"/>
${lr()}
<rect width="1600" height="1000" fill="url(#middleVeil)"/>
${ir()}
</svg>`}var te=nn(8),ur={paper:"#ece2cd",haze:"#e3d8c2",lee:"#d3c5a8",soft:"#bfad8b",strong:"#6f5d49",sun:"#c8573a",sands:["#e8ddc7","#e4d8c0","#e0d3ba","#dccfb4"]},dr={paper:"#231d17",haze:"#2a231c",lee:"#40362a",soft:"#6b5c47",strong:"#988462",sun:"#c8573a",sands:["#27211a","#2b241c","#2f271f","#332b21"]},Qt=[{crest:[[0,566],[250,532,1],[560,592],[900,604],[1200,574],[1430,524,1],[1600,552]],tone:0.34,reach:150,seconds:104,driftUnits:40,driftSeconds:200,glint:null},{crest:[[0,676],[330,640,1],[700,724],[1000,734],[1290,644,1],[1600,706]],tone:0.42,reach:190,seconds:88,driftUnits:-60,driftSeconds:150,glint:null},{crest:[[0,806],[200,764,1],[520,864],[820,904],[1100,844],[1390,724,1],[1600,794]],tone:0.48,reach:220,seconds:96,driftUnits:80,driftSeconds:120,glint:[1230,1600]},{crest:[[0,934],[300,904],[640,962],[900,972],[1250,930,1],[1600,902]],tone:0.5,reach:160,seconds:80,driftUnits:-100,driftSeconds:100,glint:null}],en={x:0,y:0,seconds:0,phase:0};function nn(t){if(t===1)return[[0]];let e=nn(t/2),n=[];for(let o=0;o<t;o+=1){let r=[];for(let s=0;s<t;s+=1){let i=o<t/2,a=s<t/2,l=i?a?0:2:a?3:1;r.push(4*(e[o%(t/2)]?.[s%(t/2)]??0)+l)}n.push(r)}return n}function on(t,e){return((te[e/5%8]?.[t/5%8]??0)+0.5)/64}function B(t,e,n){let o=Math.min(1,Math.max(0,(n-t)/(e-t)));return o*o*(3-2*o)}function ee(t,e){let n=0;for(let o=0;o<t.length;o+=1){let r=t[o];if(r===void 0)continue;if(n=r[1],e>r[0])continue;let s=o===0?void 0:t[o-1];if(s===void 0)return r[1];let i=(e-s[0])/(r[0]-s[0]),a=(1-Math.cos(Math.PI*i))/2;if(r[2]===1&&s[2]!==1)a=Math.pow(i,1.7);if(s[2]===1&&r[2]!==1)a=1-Math.pow(1-i,1.7);return s[1]+(r[1]-s[1])*a}return n}function xt(t,e){return Math.round(ee(t.crest,e+2.5)/5)*5}function rn(t){let e=t/1600;return Math.max(1-B(0.06,0.24,e),B(0.76,0.93,e))}function mr(t,e,n,o){let r=Math.max(0,o-ee(t.crest,n)),s=0.86+0.14*Math.sin(n/120+e*2.3);return t.tone*s*Math.pow(Math.max(0,1-r/t.reach),1.4)}function yr(t,e,n){if(t.kind==="haze"){let s=Math.max(1-B(0.08,0.27,e/1600),B(0.73,0.92,e/1600));return 0.2*B(0,620,n+50*Math.sin(e/210))*s}if(t.kind==="sun"){let s=Math.hypot(e-1376,n-446);if(s<=34)return 1;if(s<=49.3)return 0.5;return s<=64.6?0.25:0}let o=t.dune;if(o===null||n-ee(o.crest,e)<=-120)return 0;let r=mr(o,t.index,e,n);if(t.kind==="soft")return Math.min(0.34,r*rn(e));return Math.min(0.28,1.4*Math.max(0,r*B(0.82,0.97,e/1600)-0.1))}function hr(t,e,n,o){let r=0,s=0;for(let c=0;c<8;c+=1)for(let p=0;p<8;p+=1)if(te[c]?.[p]===t)r=p,s=c;let i=(t+0.5)/64,a=new Map,l="";for(let c=0;c<=25;c+=1){let p=new Set,f=-1;for(let u=e;u<=n&&c<25;u+=1){let d=u<n&&yr(o,u*40+(r+0.5)*5,c*40+(s+0.5)*5)>i;if(d&&f<0)f=u;if(!d&&f>=0){let m=`${f} ${u-f}`;if(p.add(m),!a.has(m))a.set(m,c);f=-1}}for(let[u,d]of[...a]){if(p.has(u))continue;let[m,h]=u.split(" ").map(Number);l+=`M${m??0} ${d}h${h??0}v${c-d}h${-(h??0)}z`,a.delete(u)}}return l}function lt(t,e,n,o,r){let s="";for(let i=0;i<64;i+=1){let a=hr(i,e,n,o);if(a==="")continue;let l="";if(r.seconds!==0){let c=((r.phase+i*2.9)%r.seconds).toFixed(1);l=` class="creep" style="--x:${r.x*3}px;--y:${r.y*3}px;animation-duration:${r.seconds}s;animation-delay:-${c}s"`}s+=`<path${l} d="${a}" fill="url(#${t}${i})"/>`}return s}function gr(t){let n="M-120 1000",o=-1;for(let r=-120;r<1720;r+=5){let s=xt(t,r);if(s!==o)n+=o<0?`V${s}`:`H${r}V${s}`,o=s}return`${n}H1720V1000z`}function $r(t,e){if(t.glint===null)return"";let[n,o]=t.glint,r="";for(let s=n;s<o;s+=5){let i=Math.min(B(n,n+120,s),1-B(o-60,o+60,s));for(let a=0;a<6;a+=1){let l=xt(t,s)+a*5;if((a<2?0.9:0.55*Math.pow(1-(a-2)/4,1.5))*i>on(s,l))r+=`M${s} ${l}h5v5h-5z`}}return`<path d="${r}" fill="${e.sun}"/>`}function br(t,e){let n="";for(let o=240;o<1360;o+=5){let r=1-rn(o);for(let s=0;s<2;s+=1){let i=xt(t,o)+s*5;if((s===0?0.5:0.25)*r>on(o,i))n+=`M${o} ${i}h5v5h-5z`}}return`<path d="${n}" fill="${e.lee}"/>`}function xr(t,e,n){let o=gr(t),r={kind:"soft",dune:t,index:e},s={kind:"strong",dune:t,index:e},i=lt("soft",0,20,r,{x:-1,y:1,seconds:t.seconds*1.3,phase:e*19}),a=lt("soft",20,40,r,{x:1,y:1,seconds:t.seconds*1.3,phase:e*23}),l=lt("strong",20,40,s,{x:1,y:1,seconds:t.seconds,phase:e*29}),c=`style="--d:${t.driftUnits}px;animation-duration:${t.driftSeconds}s;animation-delay:-${e*31%t.driftSeconds}s;animation-timing-function:steps(${Math.abs(t.driftUnits)/5})"`,p=n.sands[e]??n.paper;return`<clipPath id="c${e}"><path d="${o}"/></clipPath><g class="drift" ${c}><path d="${o}" fill="${p}"/><g clip-path="url(#c${e})"><g class="undrift" ${c}><g transform="scale(40)">${i}${a}${l}</g></g></g>${br(t,n)}${$r(t,n)}</g>`}function kr(){return`<g transform="scale(40)">${lt("haze",0,40,{kind:"haze",dune:null,index:0},en)}</g>`}function wr(){return`<g class="rise"><g class="veer"><g transform="scale(40)">${lt("sun",0,40,{kind:"sun",dune:null,index:0},en)}</g></g></g>`}function Mr(t){let e="";for(let n=0;n<22;n+=1){let o=n%3!==0,r=o?1260+n*29%120:40+n*31%120,s=o?Qt[2]:Qt[1];if(s===void 0)continue;let i=xt(s,r+110)-5*(2+n*37%5),a=34+n*13%25;e+=`<rect class="grain" style="animation-duration:${a}s;animation-delay:-${(n*6.1).toFixed(1)}s" x="${r-r%5}" y="${i}" width="5" height="5" fill="${t.soft}"/>`}return e}function bt(t,e,n){let o="";for(let r=0;r<8;r+=1)for(let s=0;s<8;s+=1){let i=te[r]?.[s]??0;if(i<n)o+=`<pattern id="${t}${i}" width="1" height="1" patternUnits="userSpaceOnUse"><rect x="${s/8}" y="${r/8}" width="0.125" height="0.125" fill="${e}"/></pattern>`}return o}function sn(t){let n=Math.ceil(21.76),o=bt("haze",t.haze,n)+bt("soft",t.soft,n)+bt("strong",t.strong,n)+bt("sun",t.sun,64),r=Qt.map((s,i)=>xr(s,i,t)).join("");return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>
.creep{animation:creep 90s steps(3) infinite alternate}
.rise{animation:rise 200s steps(38) infinite alternate}
.veer{animation:veer 200s steps(19) infinite alternate}
.drift{animation:drift 120s steps(12) infinite alternate}
.undrift{animation:undrift 120s steps(12) infinite alternate}
.grain{animation:grain 50s steps(44) infinite}
@keyframes creep{from{transform:translate(0,0)}to{transform:translate(var(--x),var(--y))}}
@keyframes rise{from{transform:translate(0,0)}to{transform:translate(0,-190px)}}
@keyframes veer{from{transform:translate(0,0)}to{transform:translate(-95px,0)}}
@keyframes drift{from{transform:translate(0,0)}to{transform:translate(var(--d),0)}}
@keyframes undrift{from{transform:translate(0,0)}to{transform:translate(calc(var(--d) * -1),0)}}
@keyframes grain{0%{transform:translate(0,0);opacity:0}8%{opacity:1}80%{opacity:1}100%{transform:translate(220px,0);opacity:0}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}.grain{opacity:0}}</style><defs>${o}</defs>
<rect width="1600" height="1000" fill="${t.paper}"/>
${kr()}${wr()}${r}${Mr(t)}
</svg>`}function an(){return sn(ur)}function ln(){return sn(dr)}var Y={x:1408,y:786,radius:220},kt={seconds:24,length:132,rest:0.8,peak:1.32,sharp:1.4,name:"breathe"},wt={seconds:40,length:560,rest:1.03,peak:0.7,sharp:1.5,name:"mist"};var Lr={paperTop:"#f6ecdc",paperFoot:"#f2dcc6",coral:"#d45c3d",coralOpacity:1,blue:"#6283b6",blueOpacity:1,blend:"multiply"},Sr={paperTop:"#1b1f30",paperFoot:"#272a3f",coral:"#d9603a",coralOpacity:0.86,blue:"#7f90ba",blueOpacity:0.7,blend:"normal"};function X(t,e,n){let o=Math.min(1,Math.max(0,(n-t)/(e-t)));return o*o*(3-2*o)}function Mt(t,e,n,o){let r=(t-e)/n;return o*Math.exp(-r*r)}function pn(t){return Math.max(1-X(300,520,t),X(1080,1260,t))}function ne(t){return 968-34*pn(t)-Mt(t,150,250,205)-Mt(t,1600,330,135)-13*Math.sin(t/150+1)-5*Math.sin(t/53)}function oe(t){return 1014-Mt(t,-50,270,190)-Mt(t,1340,250,100)-7*Math.sin(t/90+2)}function Tr(t,e){let n=0.42*X(0,36,e-oe(t))-0.12*X(36,150,e-oe(t)),o=0.21*X(0,36,e-ne(t))-0.06*X(36,160,e-ne(t));return Math.max(n,o,0)*(0.3+0.7*pn(t))}function Er(t,e){let n=Math.hypot(t-Y.x,e-Y.y),o=1-X(2,38,e-Math.min(ne(t),oe(t))),r=n<Y.radius?0.37*(1-Math.pow(n/Y.radius,4)):0,s=0.06*Math.pow(1-X(0,150,n-Y.radius*0.9),1.3);return Math.max(r,s)*o}function Cr(t,e){return Math.hypot(t-Y.x,e-Y.y)/12}function Or(t){return Math.abs(Y.x-t)/12}function cn(t,e,n,o){let r=15*Math.PI/180,s=Math.cos(r),i=Math.sin(r),a=Math.ceil(181.8181818181818),l=o?0.5:0,c=new Map;for(let f=-a;f<=a;f+=1)for(let u=-a;u<=a;u+=1){let d=800+((f+l)*s-(u+l)*i)*11,m=500+((f+l)*i+(u+l)*s)*11;if(d<-6||d>1606||m<-6||m>1006)continue;let h=22*Math.sqrt(t(d,m)/Math.PI);if(h<2.3)continue;let y=Math.floor(e(d,m)),g=Math.round(h*2)/2,x=`${y}|${g}`,b=c.get(x)??{band:y,width:g,d:""};b.d+=`M${d.toFixed(1)} ${m.toFixed(1)}h0`,c.set(x,b)}let p="";for(let f of c.values()){let d=((f.band+0.5)*12/n.length%1*n.seconds-n.seconds).toFixed(2);p+=`<path style="--w:${f.width}px;animation-delay:${d}s" d="${f.d}"/>`}return p}function fn(t){let e="";for(let n=0;n<=12;n+=1){let o=Math.pow((1+Math.cos(n/12*2*Math.PI))/2,t.sharp),r=t.rest+(t.peak-t.rest)*o;e+=`${(n*100/12).toFixed(2)}%{stroke-width:calc(var(--w)*${r.toFixed(3)})}`}return`@keyframes ${t.name}{${e}}`}function un(t){let e=cn(Er,Cr,kt,!1),n=cn(Tr,Or,wt,!0);return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${`
.ink{mix-blend-mode:${t.blend}}
.ink path{fill:none;stroke-linecap:round;stroke-width:var(--w);animation:${kt.name} ${kt.seconds}s steps(4) infinite}
.blue path{animation-name:${wt.name};animation-duration:${wt.seconds}s}
${fn(kt)}
${fn(wt)}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`}</style><defs>
<linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${t.paperTop}"/><stop offset="1" stop-color="${t.paperFoot}"/></linearGradient></defs>
<rect width="1600" height="1000" fill="url(#paper)"/>
<g class="ink" stroke="${t.coral}" stroke-opacity="${t.coralOpacity}">${e}</g>
<g class="ink blue" stroke="${t.blue}" stroke-opacity="${t.blueOpacity}">${n}</g>
</svg>`}function dn(){return un(Lr)}function mn(){return un(Sr)}var _=Math.ceil(106.66666666666667),re=Math.ceil(66.66666666666667);var Ir={q:{tile:"#ef7f8e",glyph:"#fbc4cb",opacity:1},p:{tile:"#e2486c",glyph:"#f6a0b2",opacity:1},r:{tile:"#d93a63",glyph:"#f28a9f",opacity:1},R:{tile:"#c22a52",glyph:"#ee7790",opacity:1},o:{tile:"#e8873a",glyph:"#fbd3a4",opacity:1},k:{tile:"#9c1f3d",glyph:"#de6c86",opacity:1},a:{tile:"#f2cf3a",glyph:"#b58f1c",opacity:1},b:{tile:"#f2d54e",glyph:"#bb9a2c",opacity:1},c:{tile:"#f3df7a",glyph:"#c2a646",opacity:0.95},d:{tile:"#f3e6a0",glyph:"#c8b878",opacity:0.9},g:{tile:"#8f9a52",glyph:"#c3cc8c",opacity:1},w:{tile:"#b8a85a",glyph:"#8a7c3c",opacity:1},l:{tile:"#e9d28a",glyph:"#b79d52",opacity:1},m:{tile:"#d9bd6a",glyph:"#a58a3c",opacity:1},n:{tile:"#a8923c",glyph:"#75642a",opacity:1},v:{tile:"#a8964c",glyph:"#75682e",opacity:1},f:{tile:"#f5efcf",glyph:"#c9c09a",opacity:0.6},u:{tile:"#e9d9a0",glyph:"#a98f4a",opacity:0.75}};function N(t,e){let n=t*374761393+e*668265263>>>0;return n=(n^n>>>13)*1274126177>>>0,((n^n>>>16)>>>0)/4294967296}function yn(t,e,n,o,r,s){let i=r-n,a=s-o,l=Math.max(0,Math.min(1,((t-n)*i+(e-o)*a)/(i*i+a*a)));return{distance:Math.hypot(t-n-l*i,e-o-l*a),along:l}}function hn(t,e,n,o){let[r,s]=t,i=s,a=-r,l=Math.ceil(19*e),c=[],p=(90-n)*Math.PI/180;for(let f=-l;f<=l;f+=1)for(let u=-l;u<=l;u+=1){let d=(u*r+f*s)/e-o,m=(u*i+f*a)/e,h=(d/5.6)**2+(m/4.4)**2;if(h<=1){let g=N(u+91,f+17),x=Math.abs(m)<=1.3&&Math.abs(d)<=4.2;if(h>0.82&&g<0.1)continue;let b=x?Math.round(d)%2===0?"k":"R":h<0.5?g<0.14?"o":g<0.6?"r":"R":h<0.85?g<0.7?"r":"p":g<0.3?"q":"p";c.push({x:u,y:f,kind:b,body:!0});continue}if(d>5.2&&d<=7.6&&Math.abs(m)<=1.1){c.push({x:u,y:f,kind:"a",body:!0});continue}if(Math.hypot(d+6.2,m)<=0.7){c.push({x:u,y:f,kind:"c"});continue}let y;for(let g of[1,-1]){let x=yn(d,m,3.3,g*4.3,3.3-4.5*Math.cos(p),g*(4.3+4.5*Math.sin(p)));if(x.distance<=1.05)y=x.along;let b=yn(d,m,-4.3,g*3.3,-4.3-1.6*Math.cos(0.8),g*(3.3+1.6*Math.sin(0.8)));if(b.distance<=0.75)y=0.3+b.along*0.5}if(y!==void 0)c.push({x:u,y:f,kind:y<0.55?"a":y<0.85?"b":"c"})}return c}function gn(){let t=[];for(let e=-5;e<=5;e+=1)for(let n=-5;n<=6;n+=1){let o=(n/3.1)**2+((e-0.3)/2.6)**2,r=n>=3&&n<=4&&Math.abs(e)<=1,s=(n===-1||n===0)&&(e===-3||e===3||e===4);if(o>1&&!r&&!s)continue;let i=N(n+33,e+71),a=r?"p":o<0.2?"R":o<0.6?i<0.5?"r":"p":i<0.55?"p":"q";t.push({x:n,y:e,kind:a,body:!0})}return t}var Hr=[[_-30,4,7,3],[_-13,5,19,9],[_-4,5,11,5]];function $n(t,e,n,o,r){if(n<0||o<0||n>=_||e.has(`${n},${o}`))return;e.add(`${n},${o}`),t.push({x:n,y:o,kind:r})}function bn(){let t=[],e=new Set,n=_-15;for(let o=0;o<7;o+=1)for(let r=_-36;r<_;r+=1){let s=4.4+Math.sin(r/2.7)*1.2+(N(r,400)-0.5)*1.6-Math.max(0,_-30-r)*0.5;if(o>s)continue;let i=N(r+5,o+900),l=Math.hypot((r-n)/7,(o-1.5)/2.2)<1&&i<0.22?i<0.08?"g":i<0.15?"w":"v":o>=s-0.9?r<_-29?"f":"d":o===0?i<0.5?"n":"m":i<0.45?"a":i<0.8?"l":"m";$n(t,e,r,o,l)}for(let[o,r,s,i]of Hr){let a=o;for(let l=0;l<s;l+=1){let c=l/s,p=c<0.4?"a":c<0.75?"b":"c",f=3+Math.floor(N(o+l,31)*2),u=N(o,l+9)<0.4?1:0;for(let d=0;d<Math.max(1,f);d+=1)$n(t,e,a+d-u,r+l,p);a-=l===i?2:l%3===2?0:1}}return t}function xn(){let t=[];for(let e=re-7;e<re;e+=1)for(let n=_-45;n<_-1;n+=1){let o=3.6+Math.sin(n/3.1)*1.4+(N(n,77)-0.5)*2-Math.max(0,_-38-n)*0.35;if(re-e<=o)t.push({x:n,y:e-2,kind:"u"})}return t}function Rr(t,e){return"$%tSX:;t$%S"[Math.floor(N(t+7,e+3)*11)]??"$"}function St(t){let e=new Map;for(let o of t){let r=e.get(o.kind)??[];r.push(o),e.set(o.kind,r)}let n="";for(let[o,r]of e){let s=Ir[o];if(s===void 0)continue;let a=`<path d="${r.map((c)=>`M${c.x*15+1} ${c.y*15+1}h13v13h-13z`).join("")}" fill="${s.tile}" stroke="#fff" stroke-opacity="0.24"/>`,l=new Map;for(let c of r){let p=l.get(c.y)??[];p.push(c),l.set(c.y,p)}for(let[c,p]of l)a+=`<text x="${p.map((f)=>f.x*15+7.5).join(" ")}" y="${c*15+11}" fill="${s.glyph}">${p.map((f)=>Rr(f.x,c)).join("")}</text>`;n+=s.opacity===1?a:`<g opacity="${s.opacity}">${a}</g>`}return n}function kn(t,e,n,o){let r=new Set;for(let i of t)for(let a=-e;a<=e;a+=1)for(let l=-e;l<=e;l+=1)if(Math.abs(l)+Math.abs(a)<=e)r.add(`${(i.x+l)*15} ${(i.y+a)*15}`);return`<path d="${[...r].map((i)=>`M${i}h15v15h-15z`).join("")}" fill="${n}" opacity="${o}"/>`}function Mn(t,e,n){let o=t.filter((r)=>r.body===!0);return`<g transform="translate(${15*n} ${15*n})">${kn(t,0,"#0a6aa6",e)}</g><g transform="translate(0 2)">${kn(o,0,"#7a1230",0.5)}</g>`}var _r=[[-45,0],[20,1],[85,1],[20,0]];function Wr(t,e,n,o,r){let s=_r.map(([i,a],l)=>`<g class="pose" style="animation-duration:${r}s;animation-delay:-${r*(4-l)/4}s">${Mn(hn(n,o,i,a),0.38,3)}${St(hn(n,o,i,a))}</g>`);return`<g class="${t}"><g class="${e}">${s.join("")}</g></g>`}var vr=[[84,8,20,9],[82,22,26,12],[86,44,22,14],[80,56,28,9],[92,32,16,9]];function Nr(){let t="";for(let[e,n,o,r]of vr)for(let s=0;s<r;s+=1){let i=Math.round(Math.abs(s-r/2)*0.9+(N(e+s,n)-0.5)*3),a=Math.max(2,o-i*2)*15;t+=`M${(e+i)*15} ${(n+s)*15}h${a}v15h-${a}z`}return`<path d="${t}" fill="#0f7fb8" opacity="0.075"/>`}function wn(t){let e="";for(let n of t){let o=N(n.x+61,n.y+13);if(o>0.055)continue;e+=`<rect class="dim" style="animation-duration:${9+Math.floor(o*90)}s;animation-delay:-${Math.floor(N(n.x,n.y+5)*12)}s" x="${n.x*15+1}" y="${n.y*15+1}" width="13" height="13" fill="#8fdbe6"/>`}return e}function F(t,e,n,o,r){return`<circle class="star" style="animation-delay:-${o}s;animation-duration:${r}s" cx="${t}" cy="${e}" r="${n}" fill="#fff"/>`}function Lt(t,e,n,o,r,s,i){return`<g class="glints" style="animation-duration:${s+9}s;animation-delay:-${i}s"><ellipse cx="${e}" cy="${n}" rx="${o}" ry="${r}" fill="url(#dots)" mask="url(#${t})"/></g>`}function Ln(){let e=`
<linearGradient id="water" x1="0" y1="0" x2="1" y2="0.03"><stop offset="0" stop-color="#5cc7d6"/><stop offset="0.05" stop-color="#6bcedb"/><stop offset="0.1" stop-color="#79d4e0"/><stop offset="0.16" stop-color="#86d9e4"/><stop offset="0.24" stop-color="#93dde8"/><stop offset="0.36" stop-color="#9fe0ea"/><stop offset="0.54" stop-color="#84d6e5"/><stop offset="0.7" stop-color="#4fbbdc"/><stop offset="0.86" stop-color="#22a0cf"/><stop offset="1" stop-color="#1493c9"/></linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#d2f8fa" stop-opacity="0.28"/><stop offset="0.35" stop-color="#d2f8fa" stop-opacity="0.18"/><stop offset="0.7" stop-color="#d2f8fa" stop-opacity="0.06"/><stop offset="1" stop-color="#d2f8fa" stop-opacity="0"/></radialGradient>
<radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffe9a0" stop-opacity="0.8"/><stop offset="0.2" stop-color="#ffe9a0" stop-opacity="0.58"/><stop offset="0.4" stop-color="#ffe9a0" stop-opacity="0.36"/><stop offset="0.6" stop-color="#ffe9a0" stop-opacity="0.18"/><stop offset="0.8" stop-color="#ffe9a0" stop-opacity="0.06"/><stop offset="1" stop-color="#ffe9a0" stop-opacity="0"/></radialGradient>
<radialGradient id="soft" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff"/><stop offset="0.3" stop-color="#fff" stop-opacity="0.7"/><stop offset="0.65" stop-color="#fff" stop-opacity="0.22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<pattern id="dots" width="15" height="15" patternUnits="userSpaceOnUse"><rect x="5" y="6.5" width="5" height="2" rx="1" fill="#eaffff" fill-opacity="0.75"/></pattern>
<pattern id="grid" width="15" height="15" patternUnits="userSpaceOnUse"><path d="M0 0.5h15M0.5 0v15" stroke="#dff7ff" stroke-opacity="0.08" fill="none"/></pattern>
<linearGradient id="east" x1="0" y1="0" x2="1" y2="0"><stop offset="0.64" stop-color="#fff" stop-opacity="0"/><stop offset="0.82" stop-color="#fff" stop-opacity="1"/></linearGradient>
<mask id="eastward" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#east)"/></mask>
${["m1","m2","m3","m4"].map((o)=>`<mask id="${o}" maskContentUnits="objectBoundingBox"><rect width="1" height="1" fill="url(#soft)"/></mask>`).join("")}`,n=[Math.sin(0.26),Math.cos(0.26)];return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>
text{font:800 11px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-anchor:middle}
.pose{opacity:0;animation:turn 22s linear infinite}
.star{animation:twinkle 9s ease-in-out infinite}
.dim{opacity:0;animation:dim 11s ease-in-out infinite alternate}
.glints{animation:breathe 20s ease-in-out infinite alternate}
.field{animation:drift 52s ease-in-out infinite alternate}
.honuX{animation:honuX 170s infinite}.honuY{animation:honuY 170s infinite}
.coralY{animation:coralY 90s infinite}
@keyframes turn{0%{opacity:0}1.8%{opacity:1}25%{opacity:1}26.8%{opacity:0}100%{opacity:0}}
@keyframes twinkle{0%,100%{opacity:0}50%{opacity:.8}}
@keyframes breathe{from{opacity:.3}to{opacity:1}}
@keyframes dim{from{opacity:0}to{opacity:.3}}
@keyframes drift{from{transform:translate(-40px,-12px)}to{transform:translate(40px,12px)}}
@keyframes honuX{0%{transform:translateX(1365px);animation-timing-function:ease-in-out}45%{transform:translateX(1425px);animation-timing-function:ease-in-out}100%{transform:translateX(1365px)}}
@keyframes honuY{0%{transform:translateY(480px);animation-timing-function:ease-in-out}45%{transform:translateY(660px);animation-timing-function:ease-in-out}100%{transform:translateY(480px)}}
@keyframes coralY{0%{transform:translate(150px,450px);animation-timing-function:ease-in-out}50%{transform:translate(360px,450px);animation-timing-function:ease-in-out}100%{transform:translate(150px,450px)}}
.honuX{transform:translateX(1365px)}.honuY{transform:translateY(480px)}.coralY{transform:translate(150px,450px)}.pose:first-child{opacity:1}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}</style><defs>${e}</defs>
<rect width="1600" height="1000" fill="url(#water)"/>
<ellipse cx="576" cy="400" rx="448" ry="420" fill="url(#glow)"/>
${Nr()}
<ellipse cx="1600" cy="0" rx="560" ry="460" fill="url(#sun)"/>
<rect width="1600" height="1000" fill="url(#grid)" mask="url(#eastward)"/>
<g class="field">${Lt("m1",1400,330,170,110,9,0)}${Lt("m2",180,150,170,80,11,3)}${Lt("m3",1330,800,200,130,10,5)}${Lt("m4",230,800,200,90,13,2)}</g>
${St(bn())}${St(xn())}${wn(bn())}${wn(xn())}
<g class="coralY">${Mn(gn(),0.2,2)}${St(gn())}</g>
${Wr("honuX","honuY",n,1.1,22)}
${F(1470,840,2.4,2.2,8)}${F(240,470,2,3.6,9)}${F(1560,520,2,6.1,11)}${F(1290,300,1.8,0.7,7)}${F(1140,900,2,4.9,10)}${F(110,150,1.8,7.5,9)}${F(330,880,2.2,1.9,8)}${F(1330,960,1.8,5.5,11)}${F(60,640,2,8.3,7)}
</svg>`}function K(t,e,n){let o=Math.imul(t+11,374761393)^Math.imul(e+7,668265263)^Math.imul(n+3,1274126177);return o=Math.imul(o^o>>>13,1274126177),o=o^o>>>16,(o>>>0)/4294967296}function Pr(t,e){return`M${t*20+1} ${e*20+1}h18v18h-18z`}function ue(t,e){let n=new Map;for(let r of t){let s=r.split(",").map(Number),i=s[0]??0,a=s[1]??0,l=n.get(a)??[];l.push(i),n.set(a,l)}let o="";for(let[r,s]of n){s.sort((a,l)=>a-l);let i=s[0]??0;for(let a=1;a<=s.length;a+=1){let l=s[a-1]??0,c=s[a];if(c===l+1)continue;let p=(l-i+1)*e;o+=`M${i*e} ${r*e}h${p}v${e}h-${p}z`,i=c??0}}return o}var Ar={a:{tile:"#2f8552",glyph:"#8fd09f",glyphOpacity:0.5,glyphs:"o:o;"},b:{tile:"#57b56f",glyph:"#1f6b45",glyphOpacity:0.3,glyphs:":;o"},c:{tile:"#267a50",glyph:"#8fd09f",glyphOpacity:0.25,glyphs:":;"},p:{tile:"#edb4cc",glyph:"#ffffff",glyphOpacity:0.7,glyphs:"o"},q:{tile:"#eec25a",glyph:"#d9a93a",glyphOpacity:0.8,glyphs:"*"},s:{tile:"#c9bf9a",glyph:"#6f8378",glyphOpacity:0,glyphs:":.;."},t:{tile:"#8ea398",glyph:"#64796e",glyphOpacity:0.4,glyphs:".:;"},u:{tile:"#d9cfa8",glyph:"#7d9085",glyphOpacity:0,glyphs:".;:."},v:{tile:"#7d968c",glyph:"#b9c8bd",glyphOpacity:0.35,glyphs:":."}},Dr={O:["#ec7c3c","#e06c2e","#d55f25"],W:["#f5f1e6","#ece7d9","#f8f5ec"],C:["#d14a3a","#c03d2e","#d85544"],K:["#48545b","#3b464c","#55626b"],E:["#26343c","#26343c","#26343c"],f:["#f5f1e6","#ece7d9","#f8f5ec"],t:["#f5f1e6","#ece7d9","#f8f5ec"],T:["#f5f1e6","#ece7d9","#f8f5ec"]},Sn={f:0.85,t:0.74,T:0.95},Gr=[{className:"kg",kinds:"OCK"},{className:"kw",kinds:"WT"}],Fr=`
....ff..............
...fff..............
..WOOO..............
.EOOOOOWWW..........
WOOOOOOWWWOOOWW.....
WWOOOOOWWOOOOOW.....
WOOOOOWWWWOOOWW.....
.EWOOOOWWW..........
..WWWO..............
...fff..............
....ff..............
`,Ur=`
....ff..............
...fff..............
..WWWW..............
.EWWWWKKWW..........
WWCWWWKKKWWWWWW.....
WCCCWWWKWWWKKWW.....
WWCWWWWWWWKKWWW.....
.EWWWWWWWW..........
..WWWW..............
...fff..............
....ff..............
`,Br=`
....................
..................Tt
................TTTt
................TTT.
...............TTTT.
...............TTTTt
...............TTT..
....................
....................
....................
....................
`,Yr=`
....................
....................
....................
....................
...............TTT..
...............TTTTt
...............TTTT.
................TTT.
................TTTt
..................Tt
....................
`,Xr=[[70,-6],[69,14],[69,30],[64,56]],Kr=[[9,56],[11,36],[10,18],[12,-6]],zr=[[40,5],[82,-4]],jr=[[[0,0],[2,0.16],[6,0.12],[12,0.06],[18,0]],[[0,0],[9,0.15],[15,0.11],[21,0.06],[27,0]],[[0,0],[18,0.13],[24,0.09],[30,0.05],[36,0]],[[0,0],[27,0.11],[33,0.08],[39,0.04],[45,0]]];function Zr(t){return t.split(`
`).filter((e)=>e.length>0)}function se(t){let e=Zr(t),n=(e.length-1)/2,o=[],r=(e[0]??"").length;for(let s=0;s<r;s+=1){let i=[];for(let a=0;a<e.length;a+=1){let l=(e[a]??"")[s];if(l!==void 0&&l!==".")i.push({across:a-n,kind:l})}o.push(i)}return o}function Tn(t){let e=[];for(let n=0;n+1<t.length;n+=1){let o=t[n],r=t[n+1];if(o===void 0||r===void 0)continue;let s=Math.abs(r[1]-o[1]);for(let i=0;i<s;i+=1){let a=o[1]+Math.sign(r[1]-o[1])*i,l=1.9*Math.sin((a-8)*2*Math.PI/21);e.push({x:Math.round(o[0]+(r[0]-o[0])*i/s+l),y:a})}}return e}function pe(t,e){let n=(e%t.length+t.length)%t.length,o=t[n]??{x:0,y:0};return{x:o.x*20+10,y:o.y*20+10}}function Vr(t,e){let n=`@keyframes ${t}{`;for(let o=0;o<=e.length;o+=1){let r=pe(e,o),s=pe(e,o+1),i=o<e.length&&Math.abs(s.x-r.x)+Math.abs(s.y-r.y)>40,a=o===e.length?"100":(o*100/e.length).toFixed(3).replace(/\.?0+$/,"");n+=`${a}%{transform:translate(${r.x}px,${r.y}px)${i?";animation-timing-function:step-end":""}}`}return`${n}}`}function qr(t,e){let n=new Map;for(let r of t){let s=r.kind+Math.floor(K(e,r.across+9,61)*3);n.set(s,(n.get(s)??"")+`M${r.across*20-9} -9h18v18h-18z`)}let o="";for(let[r,s]of n)o+=`<path class="k${r}" d="${s}"/>`;for(let r of Gr){let s=t.filter((a)=>r.kinds.includes(a.kind));if(s.length===0)continue;let i=s.map((a)=>"S%t:$;tS"[Math.floor(K(e,a.across+9,62)*8)]??"").join("");o+=`<text class="${r.className}" x="${s.map((a)=>a.across*20).join(" ")}" y="4.5">${i}</text>`}return o}function Jr(t){let e=t.map((r)=>r.across).sort((r,s)=>r-s),n="",o=e[0]??0;for(let r=1;r<=e.length;r+=1){let s=e[r-1]??0,i=e[r];if(i===s+1)continue;n+=`M${o*20-10} -10h${(s-o+1)*20}v20h-${(s-o+1)*20}z`,o=i??0}return`<path d="${n}"/>`}function ie(t,e,n){if(t.length===0)return"";return n?Jr(t):qr(t,e)}function En(t,e,n,o,r){let s=se(t),i=se(Br),a=se(Yr),l=n/e.length,c="";for(let p=s.length-1;p>=0;p-=1){let f=pe(e,o-p),u=i[p]??[],d=a[p]??[],m=ie(s[p]??[],p,r);if(u.length>0||d.length>0)m+=`<g class="poseA">${ie(u,p,r)}</g><g class="poseB">${ie(d,p,r)}</g>`;c+=`<g class="swim" transform="translate(${f.x} ${f.y})" style="animation-delay:-${((o-p)*l).toFixed(2)}s">${m}</g>`}return c}function ae(t,e,n,o,r,s){let i=r!=="fish";return`<g class="${r}"${s}>${En(Fr,t,e,n,i)}${En(Ur,t,e,o,i)}</g>`}function In(t){let e=new Map;for(let o of t){let r=e.get(o.kind)??[];r.push(o),e.set(o.kind,r)}let n="";for(let[o,r]of e){let s=Ar[o];if(s===void 0)continue;n+=`<path d="${r.map((a)=>Pr(a.x,a.y)).join("")}" fill="${s.tile}" stroke="#fff" stroke-opacity="0.22"/>`;let i=new Map;for(let a of r){let l=i.get(a.y)??[];l.push(a),i.set(a.y,l)}for(let[a,l]of i){let c=l.map((f)=>f.x*20+10).join(" "),p=l.map((f)=>s.glyphs[Math.floor(K(f.x,f.y,5)*s.glyphs.length)]??"").join("");n+=`<text x="${c}" y="${a*20+14.5}" fill="${s.glyph}" opacity="${s.glyphOpacity}">${p}</text>`}}return n}function Hn(t,e,n,o,r){let s=new Set;for(let i of t)for(let a=-e;a<=e;a+=1)for(let l=-e;l<=e;l+=1){if(Math.abs(a)+Math.abs(l)>e+(e>1?1:0))continue;s.add(`${i.x+a+n},${i.y+l+o}`)}return`<path d="${ue(s,20)}" fill="#0d5a66" opacity="${r}"/>`}function le(t,e,n,o,r){let s=[],i=o*Math.PI/180,a=Math.ceil(n);for(let l=-a;l<=a;l+=1)for(let c=-a;c<=a;c+=1){let p=Math.hypot(c,l);if(p>n)continue;let f=Math.atan2(l,c)-i;while(f>Math.PI)f-=2*Math.PI;while(f<-Math.PI)f+=2*Math.PI;if(p>0.6&&Math.abs(f)<0.24+0.28/Math.max(p,1))continue;let u=t+c,d=e+l,m="a";if(p>n-0.85)m="c";else if(n>3&&Math.abs(p-n*0.5)<0.5)m="b";s.push({x:u,y:d,kind:m})}if(r!==null)for(let l of s){let c=l.x-(t+r[0]),p=l.y-(e+r[1]);if(c===0&&p===0)l.kind="q";else if(Math.abs(c)<=1&&Math.abs(p)<=1)l.kind="p"}return s}function Qr(){let t=[];for(let n=0;n<40;n+=1)t.push({x:62+K(n,1,31)*20,y:34+K(n,2,32)*18,tone:"su"[Math.floor(K(n,3,33)*2)]??"s"});let e=[];for(let n=30;n<50;n+=1)for(let o=60;o<80;o+=1){let r=Math.hypot((o+0.5-80)/1.3,n+0.5-50)+(K(Math.floor(o/2),Math.floor(n/2),34)-0.5)*0.9;if(r<4.4||r>6.9)continue;let s="s",i=1/0;for(let a of t){let l=Math.hypot(a.x-o,a.y-n);if(l<i)i=l,s=a.tone}e.push({x:o,y:n,kind:K(o,n,35)<0.06?"c":s})}return e}function ce(t,e,n,o,r,s){let i=new Set;for(let a=0;a<50;a+=1)for(let l=0;l<80;l+=1){let c=Math.hypot(l+0.5-t,(a+0.5-e)*o),p=Math.sin(l*0.45+e)*1.2+Math.sin(a*0.6+t)*1.2,f=(l+a)%2===0?1.1:-1.1;if(c<n+p+f)i.add(`${l},${a}`)}return`<path d="${ue(i,20)}" fill="${s}" opacity="${r}"/>`}function ts(t,e,n){let o=new Set,r=Math.ceil(n)+1;for(let s=-r;s<=r;s+=1)for(let i=-r;i<=r;i+=1)if(Math.abs(Math.hypot(i,s)-n)<0.62)o.add(`${t+i},${e+s}`);return ue(o,20)}function ct(t,e,n,o,r){return[1.8,3.6,5.3,7].map((s,i)=>`<path class="ring ${r}${i}" style="animation-duration:${n}s;animation-delay:-${o.toFixed(2)}s" d="${ts(t,e,s)}"/>`).join("")}function Cn(t,e){return jr.map((n,o)=>`@keyframes ${t}${o}{${n.map(([r,s])=>`${(r*e).toFixed(2).replace(/\.?0+$/,"")}%{opacity:${s}}`).join("")}100%{opacity:0}}.${t}${o}{animation-name:${t}${o}}`).join("")}function On(t,e,n,o,r){let s=e/t.length,i=((o-n)%t.length+t.length)%t.length*s,a=t[n]??{x:0,y:0};return ct(a.x+r,a.y,e,i,"turn")}function fe(t,e,n,o){return`<g class="${e}" style="animation-duration:${n}s;animation-delay:-${o}s">${Hn(t,0,1,1,0.3)}${In(t)}</g>`}function Rn(){let t=[...Tn(Xr),...Tn(Kr)],e=Math.round(t.length*2.2),n=34,o=83,r=le(73,20,3.6,150,[0,-1]),s=le(75,37,2.6,300,null),i=le(7,30,3.6,60,null),a=Qr(),l=`
text{font:700 12px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-anchor:middle}
${Object.entries(Dr).map(([p,f])=>f.map((u,d)=>`.k${p}${d}{fill:${u}${Sn[p]===void 0?"":`;opacity:${Sn[p]}`}}`).join("")).join("")}
.fish path{stroke:#0d5a66;stroke-opacity:.3}.kg{fill:#fff1dc;opacity:.5}.kw{fill:#b7c3bd;opacity:.8}
.swim{animation:swim ${e}s linear infinite}
.poseA{animation:flipA 3.2s linear infinite}.poseB{animation:flipB 3.2s linear infinite}
.rockX{animation:rockX 37s ease-in-out infinite}.rockY{animation:rockY 41s ease-in-out infinite}
.glint{opacity:.02;animation:glint 13s ease-in-out infinite}
.swell{animation:swell 52s ease-in-out infinite alternate}.swell.b{animation-duration:67s;animation-direction:alternate-reverse}
.band{animation:sweep 71s linear infinite}.band.b{animation-duration:97s;animation-delay:-40s}
.ring{fill:#f2fffb;opacity:0;animation-timing-function:linear;animation-iteration-count:infinite}
${Cn("slow",1)}${Cn("turn",50/e)}
@keyframes flipA{0%,37.5%{opacity:1}50%,87.5%{opacity:0}100%{opacity:1}}
@keyframes flipB{0%,37.5%{opacity:0}50%,87.5%{opacity:1}100%{opacity:0}}
@keyframes rockX{0%{transform:translate(0,0)}30%{transform:translate(20px,0)}55%{transform:translate(20px,20px)}80%{transform:translate(0,20px)}100%{transform:translate(0,0)}}
@keyframes rockY{0%{transform:translate(0,0)}35%{transform:translate(0,20px)}60%{transform:translate(-20px,20px)}85%{transform:translate(-20px,0)}100%{transform:translate(0,0)}}
@keyframes glint{0%,100%{opacity:.02}50%{opacity:.13}}
@keyframes swell{from{transform:translate(-50px,-16px)}to{transform:translate(60px,22px)}}
@keyframes sweep{from{transform:translate(-600px,0)}to{transform:translate(2300px,0)}}
${Vr("swim",t)}
@media (prefers-reduced-motion: reduce){*{animation:none!important}.poseB,.ring{opacity:0}}`,c=`
<linearGradient id="water" x1="0" y1="0" x2="1" y2="0.62"><stop offset="0" stop-color="#6fc3bb"/><stop offset="0.2" stop-color="#90d5ca"/><stop offset="0.52" stop-color="#93d6cb"/><stop offset="0.74" stop-color="#4fb1b1"/><stop offset="1" stop-color="#17697d"/></linearGradient>
<radialGradient id="shallow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#e6f7ee" stop-opacity="0.6"/><stop offset="1" stop-color="#e6f7ee" stop-opacity="0"/></radialGradient>
<radialGradient id="deep" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#17838c" stop-opacity="0.5"/><stop offset="1" stop-color="#17838c" stop-opacity="0"/></radialGradient>
<linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f2fffb" stop-opacity="0"/><stop offset="0.5" stop-color="#f2fffb" stop-opacity="0.08"/><stop offset="1" stop-color="#f2fffb" stop-opacity="0"/></linearGradient>
<pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0.5h20M0.5 0v20" stroke="#f1fbf5" stroke-opacity="0.16" fill="none"/></pattern>
<linearGradient id="sides" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.24" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.76" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.97" stop-color="#fff" stop-opacity="1"/></linearGradient>
<mask id="outward" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#sides)"/></mask>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${l}</style><defs>
<linearGradient id="water" x1="0" y1="0" x2="1" y2="0.62"><stop offset="0" stop-color="#6fc3bb"/><stop offset="0.2" stop-color="#90d5ca"/><stop offset="0.52" stop-color="#93d6cb"/><stop offset="0.74" stop-color="#4fb1b1"/><stop offset="1" stop-color="#17697d"/></linearGradient>
<radialGradient id="shallow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#e6f7ee" stop-opacity="0.6"/><stop offset="1" stop-color="#e6f7ee" stop-opacity="0"/></radialGradient>
<radialGradient id="deep" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#17838c" stop-opacity="0.5"/><stop offset="1" stop-color="#17838c" stop-opacity="0"/></radialGradient>
<linearGradient id="beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f2fffb" stop-opacity="0"/><stop offset="0.5" stop-color="#f2fffb" stop-opacity="0.08"/><stop offset="1" stop-color="#f2fffb" stop-opacity="0"/></linearGradient>
<pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0.5h20M0.5 0v20" stroke="#f1fbf5" stroke-opacity="0.16" fill="none"/></pattern>
<linearGradient id="sides" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.24" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.76" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.97" stop-color="#fff" stop-opacity="1"/></linearGradient>
<mask id="outward" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#sides)"/></mask></defs>
<rect width="1600" height="1000" fill="url(#water)"/>
<g class="swell b"><ellipse cx="1440" cy="820" rx="560" ry="460" fill="url(#deep)"/><ellipse cx="40" cy="60" rx="440" ry="360" fill="url(#deep)" opacity="0.7"/></g>
${[28,24,20,16,12].map((p)=>ce(86,56,p,1.1,0.045,"#0f6a73")).join("")}${[27,23,19,15,11].map((p)=>ce(-4,-4,p,1.3,0.04,"#0f6a73")).join("")}${ce(84,-6,18,1.2,0.05,"#12767f")}
<rect width="1600" height="1000" fill="url(#grid)" mask="url(#outward)"/>
${zr.map(([p,f])=>On(t,e,p,34,f)+On(t,e,p,83,f)).join("")}
${ct(73,29,29,4,"slow")}${ct(11,14,37,20,"slow")}${ct(72,46,43,31,"slow")}${ct(11,43,31,9,"slow")}
${ae(t,e,34,83,"shade",' transform="translate(40 40)" fill="#0d5a66" opacity="0.07"')}${ae(t,e,34,83,"shade",' transform="translate(20 20)" fill="#0d5a66" opacity="0.16"')}
${ae(t,e,34,83,"fish","")}
${Hn(a,1,0,0,0.22)}${In(a)}
${fe(r,"rockX",37,5)}${fe(s,"rockY",53,21)}${fe(i,"rockY",47,30)}
</svg>`}var es={h:{tile:"#1d7f80",glyph:"#2a9a98"},H:{tile:"#27958f",glyph:"#38b0a6"},f:{tile:"#176a70",glyph:"#22838a"},s:{tile:"#124a56",glyph:"#1b6270"},p:{tile:"#4338b0",glyph:"#5247c4"},q:{tile:"#5a4de0",glyph:"#6b5ff0"},a:{tile:"#a87645",glyph:"#bd8852"},r:{tile:"#3a3099",glyph:"#483eae"},k:{tile:"#2c2580",glyph:"#3a3296"},t:{tile:"#176a70",glyph:"#22838a"},m:{tile:"#1d6672",glyph:"#247482"},M:{tile:"#258291",glyph:"#2f96a4"},u:{tile:"#176a70",glyph:"#22838a",opacity:0.7},v:{tile:"#176a70",glyph:"#22838a",opacity:0.45},w:{tile:"#176a70",glyph:"#22838a",opacity:0.25},x:{tile:"#16305c",glyph:"#1e3c6c"},y:{tile:"#1c4468",glyph:"#255478"}};var _n=[`
,
,
,
,
,
,
...fff
fffff
ff
,
,
,
.....f
.....ff
`,`
,
,
,
,
,
,
....ff
..fff
ffff
ff
,
,
.....f
.....ff
`,`
,
,
,
,
,
,
.....f
...ff
..ff
.ff
ff
f
.....f
.....ff
`],ns=[`
......m......
.....mmm.....
...mmmMmmm...
.mmmmMMMmmmm.
mmmmmMMMmmmmm
mmm.mmMmm.mmm
m....mmm....m
......m......
......t......
......t......
.....u.......
.....u.......
....v........
....w........
`,`
......m......
.....mmm.....
..mmmmMmmmm..
mmmmmMMMmmmmm
mmmmmMMMmmmmm
.mm.mmMmm.mm.
.....mmm.....
......m......
......t......
.....t.......
.....u.......
....u........
....v........
...w.........
`];function L(t,e){let n=Math.imul(t|0,374761393)+Math.imul(e|0,668265263)>>>0;return n=Math.imul(n^n>>>13,1274126177)>>>0,((n^n>>>16)>>>0)/4294967296}function ft(t){let e=[];return t.split(`
`).filter((o)=>o.length>0).map((o)=>o===","?"":o).forEach((o,r)=>{for(let s=0;s<o.length;s+=1){let i=o[s]??".";if(i!==".")e.push({x:s,y:r,kind:i})}}),e}function me(t,e,n){return t.map((o)=>{if(e==="down")return{x:o.x,y:n-1-o.y,kind:o.kind};if(e==="left")return{x:o.y,y:o.x,kind:o.kind};if(e==="right")return{x:n-1-o.y,y:o.x,kind:o.kind};return o})}function os(t,e){return"$%tSX:;t$%S"[(t*7+e*13+t*e%3+22)%11]??""}function Wn(t){return t.map((e)=>`M${e.x*20+1} ${e.y*20+1}h18v18h-18z`).join("")}function vn(t,e){let n=new Map;for(let r of t){let s=n.get(r.y)??[];s.push(r),n.set(r.y,s)}let o="";for(let[r,s]of n){let i=s.map((l)=>l.x*20+10).join(" "),a=s.map((l)=>os(l.x,r)).join("");o+=`<text x="${i}" y="${r*20+15}" fill="${e}">${a}</text>`}return o}function Z(t){let e=new Map;for(let o of t){let r=e.get(o.kind)??[];r.push(o),e.set(o.kind,r)}let n="";for(let[o,r]of e){let s=es[o];if(s===void 0)continue;let i=s.opacity===void 0?"":` opacity="${s.opacity}"`;n+=`<g${i}><path d="${Wn(r)}" fill="${s.tile}" stroke="#aab8ff" stroke-opacity="0.06"/>${vn(r,s.glyph)}</g>`}return n}function rs(t){let e=new Set(t.map((n)=>`${n.x},${n.y}`));return t.filter((n)=>!e.has(`${n.x+1},${n.y}`)||!e.has(`${n.x-1},${n.y}`)||!e.has(`${n.x},${n.y+1}`)||!e.has(`${n.x},${n.y-1}`))}function et(t,e,n,o,r,s){if(t.length===0)return"";return`<g class="${e}" style="animation-duration:${r}s;animation-delay:-${s.toFixed(1)}s"><path d="${Wn(t)}" fill="${n}"/>${vn(t,o)}</g>`}function Nn(t,e,n,o,r){let s=[];for(let i=0;i<r;i+=1)s.push([]);for(let i of t){let a=L(Math.floor(i.x/2)+o,Math.floor(i.y/2)*3)*0.7+L(i.x+o,i.y)*0.3;if(a<e)s[Math.floor(a/e*r)]?.push(i)}return s.map((i,a)=>et(i,"rim","#4fe6cf","#35c4ae",n,a*n/r)).join("")}function ss(t,e,n){let o=t.filter((a)=>a.kind==="q"),r=o.filter((a)=>Math.abs(a.x-e)+Math.abs(a.y-n)<=1),s=o.filter((a)=>Math.abs(a.x-e)+Math.abs(a.y-n)>1),i=t.filter((a)=>a.kind==="a");return et(r,"ember","#7a6cff","#9488ff",17,0)+et(s,"ember","#7a6cff","#9488ff",23,9)+et(i,"ember","#e0a060","#c98a4c",19,3)}function Pn(t,e,n,o,r){let s=["","",""],i=t*20/2,a=n*6;for(let c=0;c<a;c+=1){let p=Math.pow(L(r,c),1.4),f=(0.2+p*0.4)*t*20,u=Math.round(i+(L(r+1,c)-0.5)*f),d=Math.round(e*20-30+p*n*20),m=L(r+2,c)<0.3?3:2,h=o==="left"?d:u,y=o==="down"?e*20-d:o==="left"?u:d,g=Math.min(2,Math.floor(p*3));s[g]=(s[g]??"")+`M${h} ${y}h${m}v${m}h-${m}z`}let l=[0.85,0.55,0.3];return s.map((c,p)=>`<path class="speck" style="animation-duration:${7+p*2}s;animation-delay:-${p*2.7}s" d="${c}" fill="#4fe6cf" fill-opacity="${l[p]??0}"/>`).join("")}function An(t,e){let n=t.length===3?["pose3a","pose3b","pose3c"]:["pose2a","pose2b"];return t.map((o,r)=>`<g class="${n[r]??""}" style="animation-duration:${e}s">${o}</g>`).join("")}function de(t,e){let n=ft(_n[t]??""),o=ft(_n[e]??"").map((r)=>({x:18-r.x,y:r.y,kind:r.kind}));return n.concat(o)}function Dn(t,e,n,o){let r="";for(let s=0;s<n;s+=1){let i=Math.round((-90+L(o,s)*(t+180))/20)*20+6,a=Math.round((-70+L(o+1,s)*(e+140))/20)*20+9;r+=`M${i} ${a}h8v2h-8z`}return`<path class="speck" style="animation-duration:11s" d="${r}" fill="#5fd0c8" fill-opacity="0.4"/>`}function Tt(t,e){let o=me(ft(`
........hHh........
........HHH........
........hHh........
.........h.........
........sss........
.......sspss.......
......sspppss......
.....sspqpapss.....
.....spprkrpps.....
.....spqkqkqps.....
.....spprkrpps.....
.....sspapqpss.....
......sspppss......
.......sspss.......
........sss........
`),t,15),r=[de(0,2),de(1,1),de(2,0)].map((i)=>me(i,t,15));if(!e)return`<g transform="translate(40 -40)">${Z(r[1]??[])}${Z(o)}</g>`;let s=o.filter((i)=>i.kind==="s");return`${Pn(19,15,11,t,500)}${An(r.map(Z),7)}${Z(o)}${ss(o,9,9)}${Nn(s,0.7,12,0,6)}`}function is(){return`<ellipse class="halo" cx="190" cy="160" rx="300" ry="300" fill="url(#tealglow)"/><ellipse class="halo" style="animation-delay:-4s" cx="190" cy="150" rx="170" ry="180" fill="url(#violetglow)"/>${Dn(380,300,16,801)}<g class="legdown">${Tt("down",!0)}</g><g class="legleft">${Tt("left",!1)}</g><g class="legup">${Tt("up",!0)}</g><g class="legright">${Tt("right",!1)}</g>`}function as(t){return"mM".includes(t.kind)}function Et(t,e){let o=ns.map((s)=>me(ft(s),t,14));if(!e)return`<g transform="translate(-10 10)">${Z(o[0]??[])}</g>`;let r=o.map((s)=>Z(s)+Nn(rs(s).filter(as),0.9,14,70,2));return`${Pn(13,14,6,t,600)}${An(r,9)}`}function ls(){return`<ellipse class="halo" style="animation-delay:-5s" cx="130" cy="110" rx="280" ry="240" fill="url(#tealglow)"/>${Dn(260,180,12,811)}<g class="legdown">${Et("up",!0)}</g><g class="legleft">${Et("right",!1)}</g><g class="legup">${Et("down",!0)}</g><g class="legright">${Et("left",!1)}</g>`}function cs(t,e){let n=ft(`
....................yy......
.....yy............yyyy..y..
....yyyy....y.....yyxyyyyyy.
.y.yyxyy...yyy..yyyxxyyxxyy.
yyyyxxyyy.yyxyy.yxyxxyxxxyyy
yxyxxxxyyyyxxxyyyxxxxxxxxxyx
xxxxxxxxxxxxxxxxxxxxxxxxxxxx
`).map((i)=>({x:i.x+t,y:i.y+e,kind:i.kind})),o=new Set(n.map((i)=>`${i.x},${i.y}`)),r=n.filter((i)=>i.y>e+2&&L(i.x*3+9,i.y*11)<0.08),s=n.filter((i)=>!o.has(`${i.x},${i.y-1}`)&&i.x%6===2).slice(0,4);return Z(n)+et(r,"rim","#4fe6cf","#35c4ae",12,2)+et(s,"ember","#e0a060","#c98a4c",19,5)}function Ct(t,e,n,o,r,s,i,a,l){let c=["","",""],p="",f="",u="";for(let y=0;y<r;y+=1){let g=L(s,y*2)*Math.PI*2,x=Math.pow(L(s,y*2+1),0.8),b=Math.round(t+Math.cos(g)*n*x),C=Math.round(e+Math.sin(g)*o*x),S=L(s+7,y);if(S<0.1)f+=`<circle cx="${b+2}" cy="${C+2}" r="11" fill="url(#speckhalo)"/>`,u+=`M${b} ${C}h4v4h-4z`;else if(S<0.36)p+=`M${b} ${C}h3v3h-3z`;else{let I=S<0.6?3:S<0.85?2:1.5;c[y%3]=(c[y%3]??"")+`M${b} ${C}h${I}v${I}h-${I}z`}}let d=c.map((y,g)=>`<path class="speck" style="animation-duration:${7+g*2}s;animation-delay:-${(L(s,90+g)*9).toFixed(1)}s" d="${y}" fill="#4fe6cf"/>`).join(""),m=`<path class="speck" style="animation-duration:10s;animation-delay:-${(L(s,95)*9).toFixed(1)}s" d="${p}" fill="#8b7bff"/>`,h=`<g class="speck" style="animation-duration:11s;animation-delay:-${(L(s,99)*11).toFixed(1)}s">${f}<path d="${u}" fill="#b8fff0"/></g>`;return`<g class="drift" style="animation-duration:${i}s;animation-delay:-${(L(s,77)*i).toFixed(0)}s;--dx:${a}px;--dy:${l}px">${d}${m}${h}</g>`}function fs(){let t="";for(let e=0;e<18;e+=1)t+=`M${Math.round(470+L(51,e)*700)} ${Math.round(60+L(52,e)*860)}h1.5v1.5h-1.5z`;return`<path class="speck" style="animation-duration:13s" d="${t}" fill="#4fe6cf" fill-opacity="0.3"/>`}function ps(){let t="",e="";for(let n=0;n<150;n+=1){let o=Math.floor(L(11,n)*48)*2,r=Math.floor(L(12,n)*48)*2;if(n%2===0)t+=`M${o} ${r}h2v2h-2z`;else e+=`M${o} ${r}h2v2h-2z`}return`<pattern id="grain" width="96" height="96" patternUnits="userSpaceOnUse"><path d="${t}" fill="#9db4ff" fill-opacity="0.022"/><path d="${e}" fill="#000" fill-opacity="0.09"/></pattern>`}function Gn(){return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>
text{font:700 13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-anchor:middle}
.rim{opacity:.5;animation:rim 12s ease-in-out infinite}
.ember{opacity:.7;animation:ember 17s ease-in-out infinite}
.halo{animation:halo 9s ease-in-out infinite}
.speck{opacity:.6;animation:speck 9s ease-in-out infinite}
.drift{animation:drift 55s ease-in-out infinite alternate}
.caustic{animation:caustic 110s ease-in-out infinite alternate}
.turtleway{animation:turtleway 128s linear infinite;animation-delay:-78s}
.legdown{animation:legdown 128s linear infinite;animation-delay:-78s}.legleft{animation:legleft 128s linear infinite;animation-delay:-78s}.legup{animation:legup 128s linear infinite;animation-delay:-78s}.legright{animation:legright 128s linear infinite;animation-delay:-78s}
.rayway{animation:rayway 128s linear infinite;animation-delay:-30s}.raylegs g{animation-delay:-30s}
.pose3a{animation:pose3a 8s linear infinite}.pose3b{animation:pose3b 8s linear infinite}.pose3c{animation:pose3c 8s linear infinite}
.pose2a{animation:pose2a 6s linear infinite}.pose2b{animation:pose2b 6s linear infinite}
@keyframes pose3a{0%{opacity:1}20%{opacity:1}25%{opacity:0}95%{opacity:0}100%{opacity:1}}
@keyframes pose3b{0%{opacity:0}20%{opacity:0}25%{opacity:1}45%{opacity:1}50%{opacity:0}70%{opacity:0}75%{opacity:1}95%{opacity:1}100%{opacity:0}}
@keyframes pose3c{0%{opacity:0}45%{opacity:0}50%{opacity:1}70%{opacity:1}75%{opacity:0}100%{opacity:0}}
@keyframes pose2a{0%{opacity:1}45%{opacity:1}50%{opacity:0}95%{opacity:0}100%{opacity:1}}
@keyframes pose2b{0%{opacity:0}45%{opacity:0}50%{opacity:1}95%{opacity:1}100%{opacity:0}}
@keyframes rim{0%,100%{opacity:.14}50%{opacity:.95}}
@keyframes ember{0%,100%{opacity:.35}50%{opacity:.9}}
@keyframes halo{0%,100%{opacity:.5}50%{opacity:1}}
@keyframes speck{0%,100%{opacity:.28}50%{opacity:1}}
@keyframes drift{from{transform:translate(0,0)}to{transform:translate(var(--dx),var(--dy))}}
@keyframes caustic{from{transform:translate(-90px,0)}to{transform:translate(90px,0)}}
@keyframes turtleway{0%{transform:translate(0,290px)}43.75%{transform:translate(0,570px)}50%{transform:translate(-40px,570px)}93.75%{transform:translate(-40px,290px)}100%{transform:translate(0,290px)}}
@keyframes rayway{0%{transform:translate(0,700px)}43.75%{transform:translate(0,420px)}50%{transform:translate(40px,420px)}93.75%{transform:translate(40px,700px)}100%{transform:translate(0,700px)}}
@keyframes legdown{0%{opacity:1}43.59%{opacity:1}43.91%{opacity:0}99.7%{opacity:0}100%{opacity:1}}
@keyframes legleft{0%{opacity:0}43.59%{opacity:0}43.91%{opacity:1}49.84%{opacity:1}50.16%{opacity:0}100%{opacity:0}}
@keyframes legup{0%{opacity:0}49.84%{opacity:0}50.16%{opacity:1}93.59%{opacity:1}93.91%{opacity:0}100%{opacity:0}}
@keyframes legright{0%{opacity:0}93.59%{opacity:0}93.91%{opacity:1}99.7%{opacity:1}100%{opacity:0}}
.pose3a,.pose3c,.pose2b,.legleft,.legdown,.legright{opacity:0}.turtleway{transform:translate(-40px,440px)}.rayway{transform:translate(40px,520px)}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}</style><defs>${`
<radialGradient id="water" gradientUnits="userSpaceOnUse" cx="720" cy="420" r="1050"><stop offset="0" stop-color="#1b2d5a"/><stop offset="0.3" stop-color="#13224a"/><stop offset="0.6" stop-color="#0a1430"/><stop offset="0.85" stop-color="#060c1f"/><stop offset="1" stop-color="#040816"/></radialGradient>
<linearGradient id="caustic" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6f8fd6" stop-opacity="0"/><stop offset="0.5" stop-color="#6f8fd6" stop-opacity="0.085"/><stop offset="1" stop-color="#6f8fd6" stop-opacity="0"/></linearGradient>
<radialGradient id="deep" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#0d3a56" stop-opacity="0.6"/><stop offset="0.35" stop-color="#0d3a56" stop-opacity="0.34"/><stop offset="0.7" stop-color="#0d3a56" stop-opacity="0.1"/><stop offset="1" stop-color="#0d3a56" stop-opacity="0"/></radialGradient>
<pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0.5h20M0.5 0v20" stroke="#9db4ff" stroke-opacity="0.045" fill="none"/></pattern>
<linearGradient id="edgeward" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.24" stop-color="#fff" stop-opacity="0"/><stop offset="0.74" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>
<mask id="edges" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#edgeward)"/></mask>

<radialGradient id="tealglow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#4fe6cf" stop-opacity="0.24"/><stop offset="0.25" stop-color="#4fe6cf" stop-opacity="0.15"/><stop offset="0.5" stop-color="#4fe6cf" stop-opacity="0.07"/><stop offset="0.75" stop-color="#4fe6cf" stop-opacity="0.02"/><stop offset="1" stop-color="#4fe6cf" stop-opacity="0"/></radialGradient>
<radialGradient id="violetglow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#7a6cff" stop-opacity="0.2"/><stop offset="0.3" stop-color="#7a6cff" stop-opacity="0.11"/><stop offset="0.6" stop-color="#7a6cff" stop-opacity="0.04"/><stop offset="1" stop-color="#7a6cff" stop-opacity="0"/></radialGradient>
<radialGradient id="speckhalo" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#4fe6cf" stop-opacity="0.5"/><stop offset="0.4" stop-color="#4fe6cf" stop-opacity="0.14"/><stop offset="1" stop-color="#4fe6cf" stop-opacity="0"/></radialGradient>
${ps()}`}</defs>
<rect width="1600" height="1000" fill="url(#water)"/>
<g transform="skewX(-28)"><rect class="caustic" x="170" y="-20" width="280" height="1040" fill="url(#caustic)"/><rect class="caustic" style="animation-duration:95s;animation-delay:-20s;animation-direction:alternate-reverse" x="1420" y="-20" width="320" height="1040" fill="url(#caustic)"/></g>
<ellipse cx="1640" cy="1040" rx="900" ry="640" fill="url(#deep)"/>
<rect width="1600" height="1000" fill="url(#grid)" opacity="0.35"/><rect width="1600" height="1000" fill="url(#grid)" mask="url(#edges)"/>
<rect width="1600" height="1000" fill="url(#grain)"/>
${Ct(1330,700,190,120,48,1,61,-70,30)}${Ct(1480,880,110,90,36,2,47,60,-40)}${Ct(1180,950,150,40,30,6,67,80,-14)}${Ct(210,880,210,90,46,5,53,76,-30)}${fs()}
${cs(64,44)}
<g class="rayway"><g class="raylegs" transform="translate(60 0)">${ls()}</g></g>
<g class="turtleway"><g transform="translate(1240 0)">${is()}</g></g>
</svg>`}var us={ground:["#efe8d8","#24211d"],page:["#f8f3e9","#2e2b26"],fleck:["#8f7c50","#b8ad8c"],shadow:["#5c4a26","#000000"],lip:["#ffffff","#f3ecd9"],pale:["#d3dbc1","#39432f"],sage:["#b4c29f","#4b5f45"],mid:["#8ba274","#5d7455"],fern:["#7f9b6c","#62795a"],olive:["#6f8a5c","#6f8566"],coral:["#dc6549","#c9604a"],coralLight:["#e58267","#e4846a"],coralDark:["#c65a42","#b5503a"],seed:["#8a3a2c","#6e2c21"]},ds=[".far{opacity:.05}.near{opacity:.11}.edge{opacity:.38}",".far{opacity:.2}.near{opacity:.35}.edge{opacity:.14}"],ms={name:"",lifting:!1,seconds:0,delay:0,noLip:!1};function R(t,e){let n=Math.round(t)*374761393+Math.round(e)*668265263>>>0;return n=(n^n>>>13)*1274126177>>>0,((n^n>>>16)>>>0)/4294967296}function ot(t,e,n){return 1+(R(t,e)-0.5)*2*n}function ut(t,e,n){let o=Math.max(0,-t[1]/e);return[t[0]+n*e*o*o,t[1]+Math.abs(n)*e*o*o*0.18]}function he(t,e,n){return t.map((o)=>ut(o,e,n))}function ys(t,e,n,o,r){let s=1-r;return[s*s*s*t[0]+3*s*s*r*e[0]+3*s*r*r*n[0]+r*r*r*o[0],s*s*s*t[1]+3*s*s*r*e[1]+3*s*r*r*n[1]+r*r*r*o[1]]}function pt(t,e){return t[e]??[0,0]}function dt(t){return"M"+t.map((e)=>`${Math.round(e[0])} ${Math.round(e[1])}`).join("L")+"Z"}function Ht(t,e,n){let o=[pt(t,0)];for(let r=1;r+2<t.length;r+=3){let s=pt(t,r-1),i=pt(t,r),a=pt(t,r+1),l=pt(t,r+2),c=Math.hypot(l[0]-s[0],l[1]-s[1])+Math.hypot(i[0]-s[0],i[1]-s[1])*0.5,p=Math.max(1,Math.round(c/e));for(let f=1;f<=p;f+=1){let u=ys(s,i,a,l,f/p),d=f<p?(R(n+r,f)-0.5)*e*0.07:0;o.push([u[0]+d,u[1]-d])}}return dt(o)}function Fn(t,e,n,o,r){let s=ot(o,1,0.1),i=[[-4,0],[-4,0],[-4,-t*0.1],[-3,-t*0.16],[-e*1.02*s,-t*0.24],[-e*0.74,-t*0.8],[0,-t],[e*0.7,-t*0.78],[e*1.06/s,-t*0.3],[3,-t*0.16],[4,-t*0.1],[4,0],[4,0]],a=Ht(he(i,t,n),t/9,o);for(let l=0;l<r;l+=1)for(let c of[-1,1]){let p=-t*(0.3+0.5*(l+(c>0?0.5:0))/r),f=e*(0.56-0.24*(l/r))*ot(o,l*2+c+5,0.1),u=t*0.12,d=5+e*0.03,m=[[c*9,p],[c*(9+f*0.4),p-u*0.2-d],[c*(9+f*0.8),p-u*0.7-d],[c*(9+f),p-u],[c*(9+f*0.85),p-u*0.6+d],[c*(9+f*0.4),p-u*0.1+d],[c*9,p]];a+=Ht(he(m,t,n),f/2.5,o+l)}return a}function Un(t,e,n,o){let r=[[-e*0.25,0],[-e*0.7,-t*0.2],[-e*0.6,-t*0.7],[0,-t],[e*0.5,-t*0.66],[e*0.75,-t*0.22],[e*0.25,0],[e*0.25,0],[-e*0.25,0],[-e*0.25,0]];return Ht(he(r,t,n),t/7,o)}function hs(t,e,n){let o=[[0,e*0.3],[t*0.3,e*0.35],[t*0.96,e*1.5],[t,0],[t*1.02,-e*1.35],[t*0.34,-e*0.45],[0,-e*0.3],[0,-e*0.3],[0,e*0.3],[0,e*0.3]];return Ht(o,t/8,n)}function gs(t,e){let o=[[0,2],[t*0.35,2]];for(let r=1;r<22;r+=1){let s=Math.PI-r/22*Math.PI*2,i=t*ot(e,r,0.035);o.push([t*1.3+Math.cos(s)*i,-Math.sin(s)*i*0.92])}return o.push([t*0.35,-2],[0,-2]),dt(o)}function $s(t,e,n){let o=[],r=30;for(let s=0;s<=30;s+=1){let i=(R(n,s)-0.5)*7+Math.sin(s*0.45+n)*6;o.push([t+i,-40+1080*s/30])}for(let s=30;s>=0;s-=1){let i=(R(n+5,s)-0.5)*6+Math.sin(s*0.4+n)*5;o.push([e+i,-40+1080*s/30])}return dt(o)}function ye(t,e,n){let o=e*4,r=[];for(let s=0;s<o;s+=1){let i=s/o*Math.PI*2,a=t*(1+0.09*Math.cos(i*e+n))*ot(n,s,0.035);r.push([Math.cos(i)*a,Math.sin(i)*a])}return dt(r)}function P(t){return Number(t.toFixed(1))}function Ot(t,e,n){let o=n*Math.PI/180;return[P(t*Math.cos(o)-e*Math.sin(o)),P(t*Math.sin(o)+e*Math.cos(o))]}function It(t,e,n,o){return`<use href="#${t}" transform="translate(${e[0]} ${e[1]})" class="${n}${o?` ${o}`:""}"/>`}function nt(t,e,n,o,r,s){let i=Ot(r*1.9,r*2.4,-n),a=Ot(r*0.9,r*1.15,-n),l=Ot(-1.2,-1.2,-n),c=It(t,i,"shadow","far")+It(t,a,"shadow","near");if(s.lifting){let u=Ot(r*1.3,r*1.6,-n),d=s.seconds?`animation-duration:${s.seconds}s;`:"";c=`<g class="lift" style="--lx:${u[0]}px;--ly:${u[1]}px;${d}animation-delay:-${s.delay}s">${c}</g>`}let p=c+(s.noLip?"":It(t,l,"lip","edge"))+It(t,[0,0],o,""),f=s.name?`<g class="${s.name}" style="animation-duration:${s.seconds}s;animation-delay:-${s.delay}s">${p}</g>`:p;return`<g transform="${e}">${f}</g>`}function bs(t,e,n){let o=[],r=[];for(let s=0;s<=3;s+=1){let i=e+(n-e)*s/3,a=t.thick*(1-0.8*i)+1;o.push(ut([-a,-i*t.length],t.length,t.bend)),r.unshift(ut([a,-i*t.length],t.length,t.bend))}return dt(o.concat(r))}function xs(t,e){let n=t.pairs*2,o=[];for(let a=0;a<t.segments;a+=1)o.push("");for(let a=0;a<=n;a+=1){let l=a===n,c=a%2===0?-1:1,p=l?0.985:t.bare+(1-t.bare)*((a+0.6)/(n+1.4)),f=ut([0,-p*t.length],t.length,t.bend),u=Math.atan(2*t.bend*p)*(180/Math.PI),d=(t.spread-14*p)*ot(t.seed,a,0.1),m=l?u-90:u-90+c*d,h=l?0.8:0.62+0.38*Math.sin(Math.PI*(0.12+0.7*(a/n))),y=P(h*ot(t.seed,a+30,t.leaflet==="coin"?0.22:0.08)),g=`translate(${Math.round(f[0])} ${Math.round(f[1])}) rotate(${P(m)}) scale(${y})`,x={name:"stir",lifting:!0,seconds:7+2*Math.round(R(t.seed,a+50)*3),delay:P(a*1.3+R(t.seed,a+70)*3),noLip:!1},b=Math.min(t.segments-1,Math.floor(p*t.segments));o[b]=(o[b]??"")+nt(t.leaflet,g,t.turn+m,t.fill,t.lift/y,x)}let r=[],s="";for(let a=t.segments-1;a>=0;a-=1){let l=a/t.segments,c=(a+1)/t.segments,p=`${t.id}Stem${a}`;r.unshift([p,bs(t,l,Math.min(1,c+0.01))]);let f=ut([0,-l*t.length],t.length,t.bend),u=nt(p,"",t.turn,t.fill,t.lift*0.6,ms)+(o[a]??"")+s;s=a===0?u:`<g class="flex" style="transform-origin:${Math.round(f[0])}px ${Math.round(f[1])}px;animation-duration:${11+a*6}s;animation-delay:-${P(R(t.seed,a)*20)}s">${u}</g>`}return{markup:`<g class="${t.sway}" style="transform-origin:${t.x}px ${t.y}px;animation-duration:${t.seconds}s;animation-delay:-${P(R(e,7)*t.seconds)}s"><g transform="translate(${t.x} ${t.y}) rotate(${t.turn})">${s}</g></g>`,shapes:r}}function ks(t,e){let n={name:"",lifting:t.lifting,seconds:0,delay:P(R(e,3)*14),noLip:t.fill==="pale"},o=nt(t.shape,`translate(${t.x} ${t.y}) rotate(${t.turn})`,t.turn,t.fill,t.lift,n);if(!t.seconds)return o;return`<g class="${t.sway}" style="transform-origin:${t.x}px ${t.y}px;animation-duration:${t.seconds}s;animation-delay:-${P(R(e,7)*t.seconds)}s">${o}</g>`}function ws(){return'<g class="swayWide" style="transform-origin:1570px 1100px;animation-duration:23s;animation-delay:-4s"><path d="M1564 1100L1530 1000L1484 900L1438 832L1443 832L1492 896L1540 996L1576 1100Z" transform="translate(4 5)" class="shadow near"/><path d="M1564 1100L1530 1000L1484 900L1438 832L1443 832L1492 896L1540 996L1576 1100Z" class="olive"/><g transform="translate(1440 832)"><g class="nod"><g transform="scale(0.9)">'+nt("discBack","translate(-5 4) rotate(8)",8,"coralDark",4,{name:"openBack",lifting:!1,seconds:19,delay:3,noLip:!1})+nt("discMiddle","translate(4 -3) rotate(-14)",-14,"coral",4,{name:"open",lifting:!1,seconds:19,delay:3,noLip:!1})+nt("discFront","translate(-2 2) rotate(20)",20,"coralLight",3,{name:"open",lifting:!1,seconds:19,delay:1,noLip:!1})+'<circle r="13" class="coralDark"/><circle r="6" class="seed"/></g></g></g></g>'}function Ms(t,e){if(t.kind==="bloom")return{markup:ws(),shapes:[]};if(t.kind==="sprig")return xs(t,e);return{markup:ks(t,e),shapes:[]}}function Ls(){return[["leafGreat",Fn(660,150,0.16,5,4)],["leafMid",Fn(440,108,-0.2,8,3)],["bladeLong",Un(430,30,0.2,4)],["bladeShort",Un(300,24,-0.26,6)],["paddle",hs(150,30,12)],["coin",gs(31,21)],["page",$s(422,1196,7)],["discBack",ye(58,5,2)],["discMiddle",ye(45,6,5)],["discFront",ye(30,5,9)]]}var Ss=[{kind:"single",shape:"page",x:0,y:0,turn:0,fill:"page",lift:3,seconds:0,sway:"sway",lifting:!1},{kind:"single",shape:"leafGreat",x:20,y:1190,turn:14,fill:"pale",lift:4,seconds:61,sway:"sway",lifting:!0},{kind:"sprig",id:"fern",leaflet:"paddle",length:520,bend:0.1,thick:6,pairs:4,bare:0.26,spread:56,segments:3,seed:11,x:190,y:1130,turn:-10,fill:"sage",lift:5,seconds:38,sway:"sway"},{kind:"single",shape:"leafMid",x:1720,y:330,turn:244,fill:"pale",lift:4,seconds:23,sway:"swayBack",lifting:!0},{kind:"sprig",id:"under",leaflet:"coin",length:300,bend:0.14,thick:4,pairs:2,bare:0.34,spread:60,segments:2,seed:53,x:1680,y:318,turn:222,fill:"sage",lift:4,seconds:19,sway:"swayWide"},{kind:"sprig",id:"vine",leaflet:"coin",length:390,bend:-0.1,thick:4,pairs:2,bare:0.3,spread:64,segments:3,seed:29,x:1672,y:282,turn:203,fill:"fern",lift:6,seconds:14,sway:"swayWide"},{kind:"single",shape:"leafMid",x:1600,y:1150,turn:-12,fill:"pale",lift:4,seconds:29,sway:"swayBack",lifting:!0},{kind:"single",shape:"bladeShort",x:1630,y:1060,turn:-26,fill:"fern",lift:7,seconds:11,sway:"swayWide",lifting:!0},{kind:"single",shape:"bladeLong",x:1680,y:1090,turn:-44,fill:"mid",lift:6,seconds:17,sway:"swayWide",lifting:!0},{kind:"bloom"}];function Ts(){let t="";for(let e=0;e<26;e+=1){let n=Math.round(R(e,1)*168),o=Math.round(R(e,2)*206),r=R(e,3)*Math.PI,s=2+R(e,4)*3;t+=`M${n} ${o}l${P(Math.cos(r)*s)} ${P(Math.sin(r)*s)}l1 1z`}return t}function Es(t){return Object.entries(us).map(([e,n])=>`.${e}{fill:${n[t]}}`).join("")}function Bn(t){let e=Es(t)+ds[t]+".sway{animation:sway 40s ease-in-out infinite alternate}.swayWide{animation:swayWide 20s ease-in-out infinite alternate}.stir{animation:stir 12s ease-in-out infinite alternate}.lift{animation:lift 14s ease-in-out infinite alternate}.open{animation:open 19s ease-in-out infinite alternate}.openBack{animation:openBack 19s ease-in-out infinite alternate}.nod{animation:nod 11s ease-in-out infinite alternate}.swayBack{animation:swayBack 23s ease-in-out infinite alternate}.flex{animation:flex 17s ease-in-out infinite alternate}@keyframes sway{from{transform:rotate(-2.4deg)}to{transform:rotate(2.8deg)}}@keyframes swayWide{from{transform:rotate(-4deg)}to{transform:rotate(4.5deg)}}@keyframes stir{from{transform:rotate(-7deg)}to{transform:rotate(8deg)}}@keyframes lift{from{transform:translate(0,0)}to{transform:translate(var(--lx),var(--ly))}}@keyframes open{from{transform:scale(0.95) rotate(-4deg)}to{transform:scale(1.05) rotate(5deg)}}@keyframes openBack{from{transform:scale(0.98) rotate(3deg)}to{transform:scale(1.03) rotate(-3deg)}}@keyframes swayBack{from{transform:translate(-5px,3px) rotate(1.6deg)}to{transform:translate(4px,-4px) rotate(-1.8deg)}}@keyframes flex{from{transform:rotate(-3deg)}to{transform:rotate(3.6deg)}}@keyframes nod{from{transform:rotate(-9deg)}to{transform:rotate(7deg)}}@media (prefers-reduced-motion: reduce){*{animation:none!important}}",n=Ss.map(Ms),r=Ls().concat(n.flatMap((s)=>s.shapes)).map(([s,i])=>`<path id="${s}" d="${i}" fill-rule="evenodd"/>`).join("")+`<pattern id="flecks" width="173" height="211" patternUnits="userSpaceOnUse"><path class="fleck" opacity="0.09" d="${Ts()}"/></pattern>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${e}</style><defs>${r}</defs><rect width="1600" height="1000" class="ground"/><rect width="1600" height="1000" fill="url(#flecks)"/>`+n.map((s)=>s.markup).join("")+"</svg>"}function Yn(){return Bn(0)}function Xn(){return Bn(1)}var Cs={paper:"#f3eee3",land:"#e8d6bd",ink:"#1f2a48",rust:"#c4552d"},Os={paper:"#141a27",land:"#1c2333",ink:"#aab6d0",rust:"#e98a5e"},Rt={seed:1,isIslet:!1,centreX:1650,centreY:1050,landRadius:300,bayDepth:62,lineCount:14,firstGap:11,gapGrowth:1.062,fullUntil:0.5,keepToward:0.7,angleFrom:Math.PI*0.95,angleTo:Math.PI*1.55,hatchLean:1},_t={seed:2,isIslet:!1,centreX:-50,centreY:1070,landRadius:300,bayDepth:56,lineCount:17,firstGap:11,gapGrowth:1.058,fullUntil:0.5,keepToward:0.3,angleFrom:-Math.PI*0.58,angleTo:Math.PI*0.05,hatchLean:1},ge={seed:5,isIslet:!0,centreX:1436,centreY:334,landRadius:26,bayDepth:7,lineCount:5,firstGap:7.5,gapGrowth:1.2,fullUntil:1,keepToward:0.5,angleFrom:0,angleTo:Math.PI*2,hatchLean:1};function be(t){let e=Math.sin(t*127.1+311.7)*43758.5453;return e-Math.floor(e)}function M(t){return Math.round(t*10)/10}function Kn(t,e,n){let o=t/e.landRadius,r=e.isIslet?Math.sin(o*2+e.seed):Math.sin(t/97+e.seed*1.7),s=(e.isIslet?Math.sin(o*3+e.seed*2):Math.sin(t/41+e.seed*3.1))*(1-n),i=(e.isIslet?Math.sin(o*5+e.seed*3):Math.sin(t/17+e.seed*5.3))*(1-n)*(1-n);return(r+0.55*s+0.25*i)/1.8}function vt(t,e,n){let o=t*n.landRadius,r=n.landRadius+n.bayDepth*Kn(o,n,0),s=n.firstGap;for(let i=1;i<=e;i+=1){let a=Math.min(1,i/(n.lineCount*0.8));r+=s*(1-0.36*Kn(o,n,a)),s*=n.gapGrowth}return r}function xe(t,e,n){let o=vt(t,e,n);return{x:n.centreX+o*Math.cos(t),y:n.centreY+o*Math.sin(t)}}function Zn(t){return t.x>-30&&t.x<1630&&t.y>-30&&t.y<1030}function Is(t,e,n){let o=80*be(e*17+n.seed*7);return t.x<432-o||t.x>1200+o}function Hs(t,e){let n=t.x-e.centreX,o=t.y-e.centreY,r=Math.atan2(o,n);if(!e.isIslet&&r<e.angleFrom-0.5)r+=Math.PI*2;return Math.hypot(n,o)<vt(r,0,e)-5}function mt(t,e){return`${M((t.x+e.x)/2)} ${M((t.y+e.y)/2)}`}function Rs(t){let e=t[0],n=t[1],o=t[2],r=t[t.length-1];if(t.length<4||!e||!n||!o||!r)return"";let s=`M${M(e.x)} ${M(e.y)}Q${M(n.x)} ${M(n.y)} ${mt(n,o)}`;for(let i=2;i<t.length-1;i+=1){let a=t[i],l=t[i+1];if(a&&l)s+=`T${mt(a,l)}`}return`${s}T${M(r.x)} ${M(r.y)}`}function _s(t){let e=t.length,n=t[e-1],o="";for(let r=0;r<e;r+=1){let s=t[r],i=t[(r+1)%e];if(!s||!i||!n)continue;if(r===0)o=`M${mt(n,s)}Q${M(s.x)} ${M(s.y)} ${mt(s,i)}`;else o+=`T${mt(s,i)}`}return`${o}Z`}function Ws(t){let e=[],n=[];for(let o of t)if(o.inked)n.push(o.point);else{if(n.length>e.length)e=n;n=[]}return n.length>e.length?n:e}function Wt(t){let e=[];for(let n=0;n<=t.lineCount;n+=1){let o=16/vt((t.angleFrom+t.angleTo)/2,n,t),r=[];for(let d=t.angleFrom;d<=t.angleTo;d+=o){let m=xe(d,n,t);r.push({point:m,inked:Zn(m)&&Is(m,n,t)})}let s=Ws(r),i=n/t.lineCount,a=Math.max(0,(i-t.fullUntil)/(1-t.fullUntil)),l=Math.max(4,Math.floor(s.length*(1-a*(0.35+0.3*be(n+t.seed*31))))),c=Math.max(s.length-l,0),p=Math.min(Math.max(Math.floor(c*(t.keepToward+(be(n*11+t.seed)-0.5)*0.4)),0),c),f=s.slice(p,p+l);if(n%2===1)f.reverse();let u=Rs(f);if(u)e.push(u)}return e}function zn(t){let e=[];for(let n=0;n<=t.lineCount;n+=1){let o=Math.max(12,Math.round(vt(0,n,t)*6.3/14)),r=[];for(let s=0;s<o;s+=1)r.push(xe(s/o*Math.PI*2+n*0.9,n,t));e.push(_s(r))}return e}function $e(t,e){let n="";for(let o=t.angleFrom;o<=t.angleTo;o+=0.04){let r=xe(o,0,t);n+=`${n?"L":"M"}${M(r.x)} ${M(r.y)}`}if(!t.isIslet)n+=`L${t.centreX} ${t.centreY}`;return`<path d="${n}Z" style="fill:${e}" fill-opacity="0.6"/>`}function jn(t){let e=[],n=15,o=0;for(let r=-1000;r<2600;r+=15){let s=null,i=null;for(let c=0;c<1060;c+=4){let p={x:r-c*t.hatchLean,y:c};if(Zn(p)&&Hs(p,t)){if(!s)s=p;i=p}else if(s)break}if(!s||!i||Math.hypot(i.x-s.x,i.y-s.y)<14)continue;let a=o%2===0?s:i,l=o%2===0?i:s;e.push(`M${M(a.x)} ${M(a.y)}L${M(l.x)} ${M(l.y)}`),o+=1}return e}function rt(t,e){let n="",o="",r="",s="",i="",a=e.cycleSeconds/t.length,l=e.drawShare>0?e.drawShare:M(100/t.length),c=100-e.absentShare-l;for(let d=0;d<t.length;d+=1){let m=`${e.name}${d}`,h=((e.cycleStart-d*a)%e.cycleSeconds+e.cycleSeconds)%e.cycleSeconds,y=`style="animation-delay:${M(-h)}s"`,g=M((e.opacity-e.opacityFade*(d/t.length))*100)/100;n+=`<path id="${m}" pathLength="1" d="${t[d]??""}"/>`;let x=d===0&&e.coastWidth>0?` stroke-width="${e.coastWidth}" stroke-opacity="0.9"`:` stroke-opacity="${g}"`,b=e.farFrom>0&&d>=e.farFrom;if(b)r+=`<use href="#${m}" class="ink"${x} ${y}/>`;else o+=`<use href="#${m}" class="ink"${x} ${y}/>`;if(!e.hidePen&&b)i+=`<use href="#${m}" class="pen" ${y}/>`;else if(!e.hidePen)s+=`<use href="#${m}" class="pen" ${y}/>`}let p=`
.${e.name} .ink{animation:ink-${e.name} ${e.cycleSeconds}s linear infinite}.${e.name} .pen{animation:pen-${e.name} ${e.cycleSeconds}s linear infinite}
@keyframes ink-${e.name}{0%{stroke-dashoffset:1.01;opacity:1}${l}%{stroke-dashoffset:0;opacity:1}${M(l*2.5)}%{stroke-dashoffset:0;opacity:.74}${c}%{stroke-dashoffset:0;opacity:.74}${c+l}%{stroke-dashoffset:-1.01}100%{stroke-dashoffset:-1.01;opacity:.74}}
@keyframes pen-${e.name}{0%{stroke-dashoffset:0;opacity:1}${l}%{stroke-dashoffset:-1;opacity:1}${l+0.01}%{stroke-dashoffset:-1;opacity:0}100%{stroke-dashoffset:-1;opacity:0}}`,f=`<g class="${e.name}" stroke="${e.ink}" stroke-width="${e.width}">${o}${s}</g>`,u=`<g class="${e.name}" stroke="${e.ink}" stroke-width="${e.width}">${r}${i}</g>`;return{shapes:n,keyframes:p,strokes:f,farStrokes:u}}function Vn(t){let e=rt(Wt(Rt).slice(1),{name:"e",ink:t.ink,width:1.15,opacity:1,opacityFade:0.4,cycleSeconds:136,cycleStart:30,absentShare:20,drawShare:0,farFrom:7,coastWidth:0,hidePen:!1}),n=rt(Wt(_t).slice(1),{name:"w",ink:t.ink,width:1.15,opacity:1,opacityFade:0.4,cycleSeconds:126,cycleStart:75,absentShare:20,drawShare:0,farFrom:8,coastWidth:0,hidePen:!1}),o=rt(zn(ge).slice(1),{name:"i",ink:t.ink,width:1.1,opacity:0.8,opacityFade:0.3,cycleSeconds:150,cycleStart:40,absentShare:14,drawShare:5,farFrom:0,coastWidth:0,hidePen:!0}),r=rt(Wt(Rt).slice(0,1).concat(jn(Rt)),{name:"f",ink:t.rust,width:1,opacity:0.8,opacityFade:0,cycleSeconds:118,cycleStart:60,absentShare:4,drawShare:0,farFrom:0,coastWidth:1.3,hidePen:!1}),s=rt(Wt(_t).slice(0,1).concat(jn(_t)),{name:"g",ink:t.rust,width:1,opacity:0.8,opacityFade:0,cycleSeconds:104,cycleStart:20,absentShare:4,drawShare:0,farFrom:0,coastWidth:1.3,hidePen:!1}),i=rt(zn(ge).slice(0,1),{name:"j",ink:t.rust,width:1,opacity:0.8,opacityFade:0,cycleSeconds:140,cycleStart:9,absentShare:6,drawShare:6,farFrom:0,coastWidth:1.3,hidePen:!0}),a=[e,n,o,r,s,i];return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${`
path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.ink{stroke-dasharray:1 2}
.pen{stroke-dasharray:.0001 3;stroke-width:8;opacity:0}
.tide{animation:tide 70s ease-in-out infinite alternate}${a.map((c)=>c.keyframes).join("")}
@keyframes tide{from{transform:translate(0,0)}to{transform:var(--move)}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`}</style><defs>${a.map((c)=>c.shapes).join("")}</defs>
<rect width="1600" height="1000" fill="${t.paper}"/>
${$e(Rt,t.land)}${$e(_t,t.land)}${$e(ge,t.land)}
<g class="tide" style="--move:translate(-5px,-5px)">${e.strokes}</g><g class="tide" style="--move:translate(-17px,-15px)">${e.farStrokes}</g>
<g class="tide" style="--move:translate(5px,-5px);animation-delay:-35s">${n.strokes}</g><g class="tide" style="--move:translate(16px,-16px);animation-delay:-35s">${n.farStrokes}</g>
<g class="tide" style="--move:translate(-3px,3px);animation-delay:-36s">${o.strokes}</g>
${r.strokes}${s.strokes}${i.strokes}
</svg>`}function qn(){return Vn(Cs)}function Jn(){return Vn(Os)}var q={cellWidth:9,cellHeight:11,fontSize:10,weight:700,rimChance:0.5,tile:{shadow:"#33336a",mid:"#3e4079",lit:"#4c5090",rim:"#6c70a6",cap:"#8a8ebe"},glyph:{shadow:"#565a96",mid:"#6a70a8",lit:"#8e94c8",rim:"#bcc1e6",cap:"#d6daf4"}},W={cellWidth:13,cellHeight:16,fontSize:15,weight:700,rimChance:0.65,tile:{shadow:"#142d44",mid:"#1b4358",lit:"#275e68",rim:"#5a7396",cap:"#869fbe"},glyph:{shadow:"#44708a",mid:"#5a98a6",lit:"#78b6b0",rim:"#ccd6f2",cap:"#e8eeff"}},vs={cellWidth:18,cellHeight:22,fontSize:21,weight:700,rimChance:0.75,tile:{shadow:"#0c2832",mid:"#134048",lit:"#1a5456",rim:"#5a7396",cap:"#869fbe"},glyph:{shadow:"#3a7480",mid:"#4f9a96",lit:"#6cb4a6",rim:"#d0d9f2",cap:"#eef2ff"}},Ns=["shadow","mid","lit"];function O(t,e,n){let o=t*374761393+e*668265263+n*2147483647|0;return o=(o^o>>>13)*1274126177,o=o^o>>>16,(o>>>0)%1e5/1e5}function Qn(t,e){if(t===0)return 0;let n=(t-1)%e;return Math.max(1,Math.round(t*0.25+n*0.55))}function Ps(t,e,n,o,r,s,i){let a=o-(o>12?2:1),l=(e+0.5)*i.cellWidth<800?1:-1;for(let c=0;c<o;c+=1){let p=n-o+1+c,f=c>=a,u=f?0:Qn(c,r),d=c===0?-1:Qn(c-1,r);for(let m=-u;m<=u;m+=1){let h=e+m,y=O(h,p,s),g=!f&&Math.abs(m)>d,x=m*l,b=m<0||m===0&&c%2===0?"/":"\\",C=c===0?"^":f?"|":b;if(!g&&m!==0&&Math.abs(m)<u&&O(h,p,s+2)<0.1)C=":";let S=(c-1)%r,I="mid";if(S===0&&c>1)I="shadow";if(u>=2&&x<=-u+(u>4?1:0))I="shadow";if(x>0&&x>=u-1&&S>0)I="lit";if(I==="shadow"&&O(h,p,s+1)<0.15)I="mid";if(f)I="shadow";if(g&&y<i.rimChance)I=y<0.08||c===0?"cap":"rim";t.set(`${h},${p}`,{x:h,y:p,glyph:C,tone:I})}}}function As(t){return t==="<"?"&lt;":t==="&"?"&amp;":t}function z(t,e,n,o){if(t.length===0)return"";let r=[...t].sort((c,p)=>c.y-p.y||c.x-p.x),s=r.map((c)=>c.x*e.cellWidth+e.cellWidth/2).join(" "),i=r.map((c)=>c.y*e.cellHeight+Math.round(e.cellHeight*0.8)).join(" "),a=r.map((c)=>As(c.glyph)).join(""),l=o<1?` fill-opacity="${o}"`:"";return`<text x="${s}" y="${i}" fill="${n}"${l} style="font-size:${e.fontSize}px;font-weight:${e.weight}">${a}</text>`}function V(t,e,n,o){let r=new Map;for(let a of t){let l=r.get(a.y);if(l)l.push(a.x);else r.set(a.y,[a.x])}let s="";for(let[a,l]of r){l.sort((f,u)=>f-u);let c=l[0]??0,p=c;for(let f=1;f<=l.length;f+=1){let u=l[f];if(u!==void 0&&u===p+1){p=u;continue}let d=(p-c+1)*e.cellWidth;if(s+=`M${c*e.cellWidth} ${a*e.cellHeight}h${d}v${e.cellHeight}h-${d}z`,u===void 0)break;c=u,p=u}}let i=o<1?` fill-opacity="${o}"`:"";return`<path d="${s}" fill="${n}"${i}/>`}function st(t,e){return t.filter((n)=>n.tone===e)}function to(t,e){return Math.floor(O(t.x,t.y,e+5)*4)}function Te(t,e,n,o){let r=new Map;for(let[p,f,u]of t)Ps(r,p,f,u,n,o,e);let s=[...r.values()],i=st(s,"rim"),a=st(s,"cap"),l="";for(let p=0;p<4;p+=1){let f=i.filter((d)=>to(d,o)===p),u=a.filter((d)=>to(d,o)===p);l+=`<g class="settle" style="animation-delay:-${p*14}s">${V(f,e,e.tile.rim,1)}${V(u,e,e.tile.cap,1)}${z(f,e,e.glyph.rim,1)}${z(u,e,e.glyph.cap,1)}</g>`}let c=st(s,"shadow").concat(i,a);return V(c,e,e.tile.shadow,0.78)+V(st(s,"mid"),e,e.tile.mid,0.78)+V(st(s,"lit"),e,e.tile.lit,0.78)+Ns.map((p)=>z(st(s,p),e,e.glyph[p],1)).join("")+z(i.concat(a),e,e.glyph.mid,1)+l}function Ee(t){let e=Math.abs(t-816)/800;return Math.min(1,Math.max(0,(e-0.4)/0.5))}function Le(t,e,n){let o=(n-t)/(n-e),r=(t-(1600-n+30))/(n-e);return Math.min(1,Math.max(0,o,r))}function Ce(t){return(t-800)*0.03}function Se(t){return 716-Ee(t)*52+Math.sin(t*0.0061+0.4)*9+Ce(t)}function Nt(t){return 790-Ee(t)*30+Math.sin(t*0.0043+2.2)*13+Ce(t)}function eo(t){return 880-Ee(t)*20+Math.sin(t*0.0035+4.6)*12+Ce(t)}var Ds=[{from:-2,to:52,tallest:11,chance:0.4},{from:58,to:74,tallest:5,chance:0.34},{from:131,to:141,tallest:6,chance:0.4},{from:147,to:180,tallest:8,chance:0.4}];function Gs(){let t=[];for(let e of Ds)for(let n=e.from;n<=e.to;n+=1){if(O(n,3,11)>e.chance)continue;let o=n*q.cellWidth,r=(e.from+e.to)/2,s=1-Math.abs(n-r)/((e.to-e.from)/2+1)*0.5,i=3+Math.floor(O(n,5,11)*(e.tallest-3)*s);t.push([n,Math.round(Se(o)/q.cellHeight)+Math.floor(O(n,7,11)*2),i])}return Te(t,q,3,17)}var Fs=[[3,13],[12,16],[20,11],[121,14],[113,10],[98,13]],Us=[[1,25],[9,19],[-4,15],[87,21],[82,14]];function Bs(){let t=Fs.map(([e,n],o)=>{let r=e*W.cellWidth;return[e,Math.round((Nt(r)+34)/W.cellHeight)+Math.floor(O(o,2,23)*2),n]});return Te(t,W,3,29)}function Ys(){let t=Us.map(([e,n],o)=>[e,47+Math.floor(O(o,9,31)*2),n]);return Te(t,vs,4,37)}var Xs="_-_~_-",Ks="..-,_'";function ke(t,e,n,o,r){let s=[],i=Math.ceil(1600/q.cellWidth);for(let a=0;a<i;a+=1){let l=(a+0.5)*q.cellWidth,c=Math.ceil(t(l)/q.cellHeight),p=Le(l,300,520),f=0.12+0.6*p;for(let u=0;u<o;u+=1){let d=O(a,u,r),m=(u===0?0.8:0.5-u*(0.4/o))*f;if(d>m||u>0&&p===0)continue;let h=Math.floor(O(a,u,r+1)*6),y=(u===0?Xs[h]:Ks[h])??".";s.push({x:a,y:c+u,glyph:y})}}return z(s,q,e,n)}function we(t,e,n){let o=`M0 1000V${t(0).toFixed(1)}`;for(let r=20;r<=1600;r+=20)o+=`L${r} ${t(r).toFixed(1)}`;return`<path d="${o}V1000z" fill="${e}" fill-opacity="${n}"/>`}function zs(){return we(Se,"url(#field)",1)+we(Nt,"#433f76",0.5)+we(eo,"#3b386e",0.5)+ke(Se,"#c6caee",0.4,3,41)+ke(Nt,"#a9aedc",0.36,4,43)+ke(eo,"#8388c0",0.36,5,47)}function Me(t){let e=Math.ceil(1600/t.cellWidth)+3,n=t.seconds.length,o=t.rows*t.cellHeight,r=t.seconds.map(()=>[]);for(let s=0;s<t.rows;s+=1)for(let i=-2;i<e;i+=1){let a=i*t.cellWidth,l=t.everywhere?t.density:t.density*Le(a,t.full,t.none);if(O(i,s,t.seed)>=l)continue;let p=O(i,s,t.seed+3)>=Le(a,240,470)?".":t.glyphs[Math.floor(O(i,s,t.seed+1)*t.glyphs.length)]??".",f=t.everywhere?Math.floor(O(i,0,t.seed+2)*n):a<800?0:1,u=r[f],d=s*t.cellHeight+Math.round(t.cellHeight*0.8);if(u)u.push({x:a+t.cellWidth/2,y:d-o,glyph:p},{x:a+t.cellWidth/2,y:d,glyph:p})}return r.map((s,i)=>{let a=t.seconds[i]??60,l=s.map((u)=>u.x).join(" "),c=s.map((u)=>u.y).join(" "),p=s.map((u)=>u.glyph).join(""),f=(a*(0.23+i*0.31)).toFixed(2);return`<text class="${t.id}" x="${l}" y="${c}" style="animation:fall${t.id} ${a}s linear -${f}s infinite,sway ${t.swaySeconds}s ease-in-out -${i*7+t.seed%10}s infinite alternate">${p}</text>`}).join("")}var oo={id:"a",seed:51,cellWidth:14,cellHeight:20,rows:52,seconds:[61],swaySeconds:19,density:0.011,everywhere:!0,full:0,none:0,glyphs:"*.*'.+",fontSize:17,colour:"#b4bcec",opacity:0.34},ro={id:"b",seed:61,cellWidth:16,cellHeight:20,rows:52,seconds:[43,53],swaySeconds:14.5,density:0.06,everywhere:!1,full:0,none:600,glyphs:".*.*.+'*",fontSize:17,colour:"#c3cbf2",opacity:0.5},so={id:"c",seed:71,cellWidth:22,cellHeight:26,rows:40,seconds:[31,38],swaySeconds:11.5,density:0.06,everywhere:!1,full:0,none:470,glyphs:"*.*+",fontSize:22,colour:"#d3daf8",opacity:0.55},no=[oo,ro,so],js=[" /^\\ ","/___\\","|[] |"];function Zs(){let e=Math.round((Nt(103*W.cellWidth)+8)/W.cellHeight),n=[],o=[],r=[];js.forEach((a,l)=>{for(let c=0;c<a.length;c+=1){let p=a[c]??" ";if(p===" "&&l<2)continue;let f={x:103+c,y:e-2+l,glyph:p};if(l<2)n.push(f);else if(p==="["||p==="]")r.push(f);else o.push(f)}});let s=103*W.cellWidth,i=e*W.cellHeight;return`<ellipse class="glow" cx="${s+26}" cy="${i+20}" rx="44" ry="12" fill="url(#lamp)"/>`+V(o.concat(r),W,"#1c1c46",1)+V(n,W,"#5a5c94",1)+z(n,W,"#d0d4f2",0.9)+z(o.filter((a)=>a.glyph!==" "),W,"#3c3f74",1)+`<g class="glow">${z(r,W,"#f0a040",1)}</g>`}function io(){let t=no.map((r)=>`@keyframes fall${r.id}{from{transform:translateY(0)}to{transform:translateY(${r.rows*r.cellHeight}px)}}`).join(""),n=`
text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;text-anchor:middle}
${no.map((r)=>`.${r.id}{fill:${r.colour};fill-opacity:${r.opacity};font-size:${r.fontSize}px}`).join("")}
.glow{animation:glow 7s ease-in-out infinite alternate}
.settle{animation:settle 160s linear infinite}
.dusk{animation:dusk 170s ease-in-out infinite alternate}
${t}
@keyframes sway{from{translate:-28px 0}to{translate:14px 0}}
@keyframes glow{from{fill-opacity:.7}to{fill-opacity:1}}
@keyframes settle{0%{fill-opacity:.1}12%{fill-opacity:.4}56%{fill-opacity:1}86%{fill-opacity:1}100%{fill-opacity:.1}}
@keyframes dusk{from{transform:translateX(-420px);fill-opacity:.5}to{transform:translateX(300px);fill-opacity:1}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,o=`
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#181a46"/><stop offset="0.22" stop-color="#1c1d4d"/><stop offset="0.4" stop-color="#242253"/><stop offset="0.52" stop-color="#30295b"/><stop offset="0.6" stop-color="#3c3162"/><stop offset="0.67" stop-color="#483967"/><stop offset="0.74" stop-color="#52406b"/></linearGradient>
<linearGradient id="field" x1="0" y1="0" x2="0" y2="1"><stop offset="0.66" stop-color="#4b4679"/><stop offset="0.82" stop-color="#403c72"/><stop offset="1" stop-color="#37346a"/></linearGradient>
<radialGradient id="rose" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#a8607a" stop-opacity="0.32"/><stop offset="0.2" stop-color="#a45e7a" stop-opacity="0.27"/><stop offset="0.4" stop-color="#9e5c7a" stop-opacity="0.2"/><stop offset="0.6" stop-color="#985a7a" stop-opacity="0.12"/><stop offset="0.8" stop-color="#92587a" stop-opacity="0.05"/><stop offset="1" stop-color="#8c567a" stop-opacity="0"/></radialGradient>
<radialGradient id="lamp" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffb65c" stop-opacity="0.16"/><stop offset="1" stop-color="#ffb65c" stop-opacity="0"/></radialGradient>
<radialGradient id="hush" cx="0.5" cy="0.5" r="0.5"><stop offset="0.55" stop-color="#1b1c4b" stop-opacity="0.85"/><stop offset="1" stop-color="#1b1c4b" stop-opacity="0"/></radialGradient>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${n}</style><defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#181a46"/><stop offset="0.22" stop-color="#1c1d4d"/><stop offset="0.4" stop-color="#242253"/><stop offset="0.52" stop-color="#30295b"/><stop offset="0.6" stop-color="#3c3162"/><stop offset="0.67" stop-color="#483967"/><stop offset="0.74" stop-color="#52406b"/></linearGradient>
<linearGradient id="field" x1="0" y1="0" x2="0" y2="1"><stop offset="0.66" stop-color="#4b4679"/><stop offset="0.82" stop-color="#403c72"/><stop offset="1" stop-color="#37346a"/></linearGradient>
<radialGradient id="rose" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#a8607a" stop-opacity="0.32"/><stop offset="0.2" stop-color="#a45e7a" stop-opacity="0.27"/><stop offset="0.4" stop-color="#9e5c7a" stop-opacity="0.2"/><stop offset="0.6" stop-color="#985a7a" stop-opacity="0.12"/><stop offset="0.8" stop-color="#92587a" stop-opacity="0.05"/><stop offset="1" stop-color="#8c567a" stop-opacity="0"/></radialGradient>
<radialGradient id="lamp" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ffb65c" stop-opacity="0.16"/><stop offset="1" stop-color="#ffb65c" stop-opacity="0"/></radialGradient>
<radialGradient id="hush" cx="0.5" cy="0.5" r="0.5"><stop offset="0.55" stop-color="#1b1c4b" stop-opacity="0.85"/><stop offset="1" stop-color="#1b1c4b" stop-opacity="0"/></radialGradient></defs>
<rect width="1600" height="1000" fill="url(#sky)"/>
<g class="dusk"><ellipse cx="1040" cy="760" rx="760" ry="240" fill="url(#rose)"/></g>
${Gs()}
${zs()}
${Zs()}
${Me(oo)}
${Bs()}
${Me(ro)}
${Ys()}
${Me(so)}
<ellipse cx="1370" cy="150" rx="260" ry="170" fill="url(#hush)"/>
</svg>`}var Q={belly:"#1a2788",body:"#2636b4",bodyLight:"#2c3fc6",bodyHigh:"#3346dc",top:"#4cc4d8",topLit:"#9af0f8",rose:"#a84e80",deck:"#182568",land:"#111a4c",landTop:"#27367e",sun:"#f0cf52",sunShade:"#d2b040",star:"#cfd8ff"},Vs=[{x:-430,y:-22,rx:430,ry:40},{x:-350,y:-68,rx:96,ry:60},{x:-236,y:-42,rx:60,ry:36},{x:-150,y:-54,rx:72,ry:50},{x:-86,y:-36,rx:40,ry:34},{x:-24,y:-10,rx:30,ry:12}],qs=[7,11,13,17,19];function J(t,e,n){let o=t*374761393+e*668265263+n*2147483647|0;return o=Math.imul(o^o>>>13,1274126177),o=o^o>>>16,(o>>>0)/4294967296}function j(t,e){return`${t},${e}`}function Js(t){let e=t.split(",");return{column:Number(e[0]??0),row:Number(e[1]??0)}}function Oe(t){return[...t].map(Js)}function yt(t){return t.map((o)=>`M${o.column*20+1} ${o.row*16+1}h19.5v15.5h-19.5z`).join("")}function Ie(t){let e="";for(let[n,o]of t)if(o.length>0)e+=`<path d="${yt(o)}" fill="${Q[n]}"/>`;return e}function Qs(t,e,n,o,r,s){for(let i of Vs){let a=(t-(n+i.x*r*s))/(i.rx*r),l=(e-(o+i.y*r))/(i.ry*r);if(a*a+l*l<=1)return!0}return!1}function Pt(t,e,n,o){let r=e*16,s=new Set;for(let i=0;i<e;i+=1)for(let a=-34;a<114;a+=1){if(i===e-1&&J(Math.floor(a/2),1,e)<0.35)continue;let l=a*20+10,c=i*16+8;if(Qs(l,c,t,r,n,o))s.add(j(a,i))}for(let i of Oe(s)){let a=i.row===e-1?2:i.row===e-2?1:0;if(a===0)continue;if(!s.has(j(i.column-a,i.row-a))||!s.has(j(i.column+a,i.row-a)))s.delete(j(i.column,i.row))}return s}function ao(t,e,n){let o=[],r=[],s=[],i=[],a=[],l=[],c=[[],[],[],[],[]],p="";for(let u of Oe(t)){let d=!t.has(j(u.column,u.row-1)),m=!t.has(j(u.column,u.row+1)),h=J(Math.floor(u.column/2),Math.floor(u.row/3),e);if(d){if(l.push(u),c[Math.floor(u.column/3+400)%5]?.push(u),J(u.column,u.row,e+1)<0.08){let y=[{column:u.column,row:u.row-1}];p+=`<g class="puff" style="animation-duration:${16+u.column%5*3}s;animation-delay:-${u.column*7%23}s"><path d="${yt([u])}" fill="${Q.body}"/><path d="${yt(y)}" fill="${Q.top}"/></g>`}}else if(m)(n?r:o).push(u);else if(!t.has(j(u.column,u.row-2)))a.push(u);else if(!t.has(j(u.column,u.row-4))||h<0.15)i.push(u);else s.push(u)}let f=c.map((u,d)=>u.length===0?"":`<path class="travel" style="animation-delay:-${(d*1.4+e%5).toFixed(1)}s" d="${yt(u)}" fill="${Q.topLit}"/>`).join("");return Ie([["belly",o],["rose",r],["body",s],["bodyLight",i],["bodyHigh",a],["top",l]])+p+f}function lo(t,e,n,o,r){let s=e*20,i=e*2;return{keyframes:`@keyframes ${t}{from{transform:translateX(-${s}px)}to{transform:translateX(${s}px)}}`,svg:`<g style="animation:${t} ${i*n}s steps(${i}) -${o}s infinite alternate">${r}</g>`}}function ti(){let t="";for(let e=0;e<26;e+=1){let n=Math.floor(J(e,2,71)*17)+(e%2===0?1:62),o=Math.floor(J(e,3,71)*26),r=n*20,s=o*16,i=`M${r+5} ${s+4}h10v8h-10z`,a=e%5===2?Q.sun:Q.star;t+=`<path class="star" style="animation-duration:${qs[e%5]??7}s;animation-delay:-${(J(e,5,71)*19).toFixed(1)}s" d="${i}" fill="${a}" opacity="${(e%2===0?0.3:0.5+J(e,4,71)*0.4).toFixed(2)}"/>`}return t}function ei(t,e){let n=[],o=[];return t.forEach((r,s)=>{for(let i=0;i<4;i+=1)for(let a=63-r;a<63;a+=1)(a===63-r?o:n).push({column:e+s*4+i,row:a})}),Ie([["land",n],["landTop",o]])}function ni(){let t=[],e=[];for(let n=8;n<32;n+=1)for(let o=56;o<80;o+=1){let r=o*20+10-1350,s=n*16+8-312,i=Math.sqrt(r*r+s*s),a=Math.sqrt((r+44)*(r+44)+(s+34)*(s+34))<=56;if(i<=60&&!a)(s>30?e:t).push({column:o,row:n})}return Ie([["sun",t],["sunShade",e]])}function co(){let t=[lo("driftA",7,8,112,ao(Pt(300,44,1.25,1),5,!1)),lo("driftB",7,8,112,ao(Pt(1340,56,1.9,-1),11,!0))],e=new Set([...Pt(1500,47,1.6,1),...Pt(100,47,1.6,-1)]),n=`<g style="animation:driftDeck 360s steps(24) -90s infinite alternate"><path d="${yt(Oe(e))}" fill="${Q.deck}"/></g>`,o=`
.travel{opacity:0;animation:travel 7s ease-in-out infinite}
.puff{animation:puff 16s steps(1) infinite}
.star{animation:star 9s steps(2) infinite}
@keyframes travel{0%,30%,100%{opacity:0}12%{opacity:1}}
@keyframes puff{0%,55%{opacity:1}56%,100%{opacity:0}}
@keyframes star{0%,100%{opacity:1}50%{opacity:.5}}
${t.map((s)=>s.keyframes).join(`
`)}
@keyframes driftDeck{from{transform:translateX(-240px)}to{transform:translateX(240px)}}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,r=`<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1238"/><stop offset="0.6" stop-color="#14225c"/><stop offset="1" stop-color="#1b2b6e"/></linearGradient>
<linearGradient id="edges" x1="0" y1="0" x2="1" y2="0"><stop offset="0.16" stop-color="#fff"/><stop offset="0.255" stop-color="#fff" stop-opacity="0"/><stop offset="0.76" stop-color="#fff" stop-opacity="0"/><stop offset="0.83" stop-color="#fff"/></linearGradient>
<mask id="fade" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#edges)"/></mask>`;return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${o}</style><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1238"/><stop offset="0.6" stop-color="#14225c"/><stop offset="1" stop-color="#1b2b6e"/></linearGradient>
<linearGradient id="edges" x1="0" y1="0" x2="1" y2="0"><stop offset="0.16" stop-color="#fff"/><stop offset="0.255" stop-color="#fff" stop-opacity="0"/><stop offset="0.76" stop-color="#fff" stop-opacity="0"/><stop offset="0.83" stop-color="#fff"/></linearGradient>
<mask id="fade" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="1000"><rect width="1600" height="1000" fill="url(#edges)"/></mask></defs>
<rect width="1600" height="1000" fill="url(#sky)"/>
${ti()}
${ni()}
${n}
<g mask="url(#fade)">${t.map((s)=>s.svg).join(`
`)}</g>
${ei([9,8,6,5,3,2],-4)}
</svg>`}function A(t,e){let n=Math.imul(t,374761393)+Math.imul(e,668265263)|0;return n=Math.imul(n^n>>>13,1274126177),n^=n>>>16,(n>>>0)/4294967296}function k(t){return Math.round(t*10)/10}function fo(t,e,n){let o=Math.abs(t-e)/n;if(o>=1)return 0;let r=1-o*o;return r*r}function Re(t,e,n,o){return`<path d="${t}" stroke="${e}" stroke-width="${k(n*8)}" stroke-opacity="${Math.round(o*7)/100}"/><path d="${t}" stroke="${e}" stroke-width="${k(n*3.2)}" stroke-opacity="${Math.round(o*20)/100}"/><path d="${t}" stroke="${e}" stroke-width="${n}" stroke-opacity="${o}"/>`}var mo=0.42,_e=[{name:"tailLong",length:mo,width:1.8,opacity:0.4,colour:"#9ff0dc"},{name:"tailMiddle",length:0.24,width:2,opacity:0.6,colour:"#9ff0dc"},{name:"tailShort",length:0.12,width:2.2,opacity:0.85,colour:"#d6f2b0"},{name:"halo",length:0.07,width:10,opacity:0.2,colour:"#ffb454"},{name:"head",length:0.07,width:2.6,opacity:1,colour:"#ffb454"}],yo=1+mo,oi=0.62,ri=120;function si(t,e,n,o){return _e.map((r)=>`<path d="${t}" pathLength="1" class="trace ${r.name}" stroke="${r.colour}" stroke-linecap="round" stroke-width="${r.width}" stroke-opacity="${r.opacity}" stroke-dasharray="${r.length} 3" stroke-dashoffset="${Math.round((r.length-(o?oi:yo))*1000)/1000}" style="animation-duration:${e}s;animation-delay:-${n}s"/>`).join("")}function ii(){return _e.map((t)=>{let e=t.length,n=k((t.length-yo)*1000)/1000;return`@keyframes ${t.name}{0%{stroke-dashoffset:${e}}25%,100%{stroke-dashoffset:${n}}}`}).join("")}function po(t){let e=[],n=0;for(let f=-260;f<=1860;f+=t.step){let u=f+(A(n,t.salt)-0.5)*t.step*0.5,d=fo(u,t.leftCentre,t.leftHalfWidth)*t.leftScale+fo(u,t.rightCentre,t.rightHalfWidth),m=n%2===1?0.6:1,h=0.55+0.45*A(n,t.salt+7),y=d*t.maximumHeight*m*h;e.push({x:k(u),height:k(y<6?0:y),summit:n%2===0}),n+=1}let o=e.map((f)=>`${f.x} ${k(745-f.height)}`),r=`M${o.join("L")}L2000 745L-400 745Z`,s="",i=!1;e.forEach((f,u)=>{let d=e[u+1],m=f.height===0&&(!d||d.height===0);if(m&&!i)return;s+=`${i?"L":"M"}${o[u]??""}`,i=!m});let a="";i=!1,e.forEach((f,u)=>{let d=e[u+1],m=f.height===0&&(!d||d.height===0);if(f.x<-90||f.x>1690||m&&!i){i=!1;return}a+=`${i?"L":"M"}${o[u]??""}`,i=!m});let l="",c="",p="";return e.forEach((f,u)=>{if(!f.summit||f.height<t.fallLineAbove)return;let m=(A(u,t.salt+13)<0.5?-1:1)*(0.55+0.4*A(u,t.salt+19))*t.step,h=k(f.x+m*0.5),y=k(745-f.height*(0.38+0.2*A(u,t.salt+17))),g=k(f.x+m*1.25),x=o[u]??"";l+=`M${x}L${h} ${y}L${g} 745`,c+=`M${x}h0`;let b=e[u+1];if(b){let C=Math.min(g,b.x);p+=`M${x}L${o[u+1]??""}L${C} 745L${Math.min(h,b.x)} ${y}Z`}}),`<g class="sway" style="animation-duration:${t.seconds}s;animation-delay:-${t.delay}s;--reach:${t.reach}px"><path class="cover" d="${r}"/><path class="lit" d="${p}"/><path d="${l}" stroke="#237a68" stroke-width="1" stroke-opacity="${t.fallLineOpacity}"/>`+Re(s,t.colour,t.width,t.opacity)+(t.dots?`<path d="${c}" stroke="#9ff0dc" stroke-width="2.6" stroke-linecap="round" stroke-opacity="0.6"/>`:"")+a.split("M").filter((f)=>f.length>0).map((f,u)=>si(`M${f}`,ri,t.traceDelays[u]??0,u===t.restBeamSide)).join("")+"</g>"}var At=78,ho=21,He=At*ho;function ai(){let t="";for(let n=0;n*At<=1600+He+200;n+=1){let o=n%ho,r=k(-100+n*At+(A(o,3)-0.5)*At*0.4),s=k((o%2===1?8:20)+A(o,5)*20);t+=`${n===0?"M":"L"}${r} ${745-s}`}return`<g class="drift"><path class="cover" d="${`${t}L${1600+He+300} 745L-100 745Z`}"/><path d="${t}" stroke="#237a68" stroke-width="1.1" stroke-opacity="0.4"/></g>`}var We=1.5,ht=11,go=12;function $o(t){return k(745+255*We/t)}function li(){let t=[],e=ht+1;for(let n=0;n<=e*4;n+=1){let o=n/4,r=We+ht-o;if(!(r<5)&&n%4!==0)continue;t.push(`${k(o/e*100)}%{transform:translateY(${$o(r)}px)}`)}return`@keyframes creep{${t.join("")}}`}function ci(){let t="";for(let n=-2200;n<=3400;n+=400)t+=`M1230 745L${k(1230+n*1.2)} ${k(1051)}`;let e="";for(let n=0;n<=ht;n+=1){let o=$o(We+n),r=(ht-n)*go;e+=`<path class="cross" transform="translate(0 ${o})" style="animation-delay:-${r}s" d="M-100 0H1700"/>`}return`<g stroke="url(#floorStroke)" stroke-width="1.2"><path d="${t}" stroke-opacity="0.85"/>`+e+'</g><rect x="0" y="745" width="1600" height="170" fill="url(#haze)"/>'}function fi(t,e,n){let o=k(t-n*0.5),r=k(e-n*0.866),s=k(t+n*0.866),i=k(e+n*0.5),a=k(n*1.55),l=`M${o} ${r}A${n} ${n} 0 0 1 ${s} ${i}A${a} ${a} 0 0 0 ${o} ${r}Z`;return Re(l,"#ffb454",1.25,0.5)}function pi(){let t="",e="",n="",o="";for(let r=0;r<64;r+=1){let s=r%2===0,i=k(s?20+A(r,101)*400:1205+A(r,101)*375),a=k(16+A(r,103)*470);if(Math.hypot(i-1268,a-306)<90)continue;if(r%4===1)o+=`<path class="breathe" style="animation-duration:${7+r%5*3}s;animation-delay:-${k(A(r,113)*9)}s" d="M${i} ${a}h0"/>`;else if(r%3===0)e+=`M${i} ${a}h0`;else if(r%3===2)n+=`M${i} ${a}h0`;else t+=`M${i} ${a}h0`}return`<g stroke="#3fb89a" stroke-linecap="round"><path d="${t}" stroke-width="1.9" stroke-opacity="0.45"/><path d="${n}" stroke-width="2.4" stroke-opacity="0.6"/><path d="${e}" stroke-width="3" stroke-opacity="0.75"/><g stroke-width="3.2">${o}</g></g>`}function uo(t,e,n){let o=k((1+n)/2);return`<linearGradient id="${t}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1600" y2="0"><stop offset="0" stop-color="${e}"/><stop offset="0.12" stop-color="${e}"/><stop offset="0.24" stop-color="${e}" stop-opacity="${o}"/><stop offset="0.36" stop-color="${e}" stop-opacity="${n}"/><stop offset="0.64" stop-color="${e}" stop-opacity="${n}"/><stop offset="0.76" stop-color="${e}" stop-opacity="${o}"/><stop offset="0.88" stop-color="${e}"/><stop offset="1" stop-color="${e}"/></linearGradient>`}function bo(){let t=`
path{fill:none;stroke-linejoin:round}
.cover{fill:url(#sky);stroke:none}
.lit{fill:#9fe8cf;fill-opacity:.055;stroke:none}
.sway{animation:sway 120s ease-in-out infinite alternate}
.drift{animation:drift 520s linear infinite}
.cross{animation:creep ${(ht+1)*go}s linear infinite}
.trace{animation-timing-function:cubic-bezier(.3,.1,.7,.9);animation-iteration-count:infinite}
${_e.map((s)=>`.${s.name}{animation-name:${s.name}}`).join("")}
.breathe{stroke-opacity:.55;animation:breathe 9s ease-in-out infinite}
@keyframes sway{from{transform:translateX(calc(var(--reach) * -1))}to{transform:translateX(var(--reach))}}
@keyframes drift{from{transform:translateX(0)}to{transform:translateX(-${He}px)}}
${ii()}
@keyframes breathe{0%,100%{stroke-opacity:.12}50%{stroke-opacity:1}}
${li()}
@media (prefers-reduced-motion: reduce){*{animation:none!important}}`,e=`
<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="745"><stop offset="0" stop-color="#030a08"/><stop offset="1" stop-color="#071a15"/></linearGradient>
<linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#051210"/><stop offset="1" stop-color="#030a08"/></linearGradient>
<linearGradient id="afterglow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16473a" stop-opacity="0"/><stop offset="0.35" stop-color="#16473a" stop-opacity="0.06"/><stop offset="0.65" stop-color="#16473a" stop-opacity="0.2"/><stop offset="0.85" stop-color="#16473a" stop-opacity="0.36"/><stop offset="1" stop-color="#16473a" stop-opacity="0.5"/></linearGradient>
<linearGradient id="haze" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#051210"/><stop offset="0.25" stop-color="#051210" stop-opacity="0.95"/><stop offset="0.6" stop-color="#051210" stop-opacity="0.5"/><stop offset="1" stop-color="#051210" stop-opacity="0"/></linearGradient>
<radialGradient id="tube" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#1f5547" stop-opacity="0.34"/><stop offset="0.4" stop-color="#1f5547" stop-opacity="0.28"/><stop offset="0.75" stop-color="#1f5547" stop-opacity="0.16"/><stop offset="1" stop-color="#1f5547" stop-opacity="0"/></radialGradient>
${uo("floorStroke","#2f9a82",0.13)}${uo("horizonStroke","#3fb89a",0.12)}`,n=po({salt:11,step:62,maximumHeight:345,leftCentre:350,leftHalfWidth:200,leftScale:0.4,rightCentre:1420,rightHalfWidth:330,fallLineAbove:60,fallLineOpacity:0.7,colour:"#3fb89a",width:1.2,opacity:0.36,dots:!1,traceDelays:[42,102],restBeamSide:-1,seconds:120,delay:70,reach:15}),o=po({salt:29,step:50,maximumHeight:200,leftCentre:60,leftHalfWidth:340,leftScale:0.6,rightCentre:1590,rightHalfWidth:310,fallLineAbove:40,fallLineOpacity:0.6,colour:"#9ff0dc",width:1.3,opacity:0.5,dots:!0,traceDelays:[72,12],restBeamSide:1,seconds:120,delay:5,reach:40}),r=Re("M-100 745H1700","url(#horizonStroke)",1,0.28);return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace" color="#888"><style>${t}</style><defs>${e}</defs>
<rect width="1600" height="745" fill="url(#sky)"/>
<rect y="745" width="1600" height="255" fill="url(#ground)"/>
${pi()}
${fi(1268,306,30)}
<rect y="475" width="1600" height="270" fill="url(#afterglow)"/>
${ci()}
${ai()}
${r}
${n}
${o}
<ellipse cx="800" cy="480" rx="1180" ry="760" fill="url(#tube)"/>
</svg>`}var ui=[{id:"honu-lagoon",title:"Honu Lagoon",blurb:"A live ASCII lagoon from above: a tile turtle swims by a sand island",window:"light",glass:{blur:7,tint:"#e6fbff",opacity:0.42},scene:Ln},{id:"koi-mosaic",title:"Koi Mosaic",blurb:"A tiled koi pond from above: two koi, lily pads, slow ripples.",window:"light",glass:{blur:12,tint:"#eef8f1",opacity:0.36},scene:Rn},{id:"halftone-dawn",title:"Halftone Dawn",blurb:"A two-ink riso sunrise: halftone dots that breathe outward.",window:"light",twin:"halftone-dusk",glass:{blur:14,tint:"#f6ead9",opacity:0.55},scene:dn},{id:"halftone-dusk",title:"Halftone Dusk",blurb:"The riso sunrise on night-blue stock: an ember sun in breathing dots.",window:"dark",twin:"halftone-dawn",glass:{blur:14,tint:"#1f2336",opacity:0.5},scene:mn},{id:"plotter-tide",title:"Plotter Tide",blurb:"Pen-plotter tide lines drawing themselves on warm paper.",window:"light",twin:"plotter-tide-night",glass:{blur:0,tint:"#f4efe4",opacity:0.32},scene:qn},{id:"plotter-tide-night",title:"Plotter Tide, Night",blurb:"The plotter's tide chart in pale ink on blue-black night paper.",window:"dark",twin:"plotter-tide",glass:{blur:0,tint:"#141a27",opacity:0.32},scene:Jn},{id:"dither-dunes",title:"Dither Dunes",blurb:"One-bit dunes on sand paper, shaded in dots, under a terracotta sun",window:"light",twin:"dither-dunes-night",glass:{blur:18,tint:"#f1e8d6",opacity:0.34},scene:an},{id:"dither-dunes-night",title:"Dither Dunes Night",blurb:"The same dunes after dark: pale dots on umber, an ember sun",window:"dark",twin:"dither-dunes",glass:{blur:18,tint:"#1c1712",opacity:0.4},scene:ln},{id:"paper-garden",title:"Paper Garden",blurb:"Cut-paper leaves at the edges of a warm white sheet, one coral bloom.",window:"light",twin:"paper-garden-kraft",glass:{blur:16,tint:"#fbf6ec",opacity:0.5},scene:Yn},{id:"paper-garden-kraft",title:"Paper Garden, Kraft",blurb:"Cut-paper leaves at the edges of dark kraft paper, one coral bloom.",window:"dark",twin:"paper-garden",glass:{blur:16,tint:"#35312a",opacity:0.5},scene:Xn},{id:"night-reef",title:"Night Reef",blurb:"The lagoon after dark: a turtle and a ray that glow as they swim",window:"dark",glass:{blur:14,tint:"#0a1430",opacity:0.4},scene:Gn},{id:"snow-pines",title:"Snow Pines",blurb:"An ASCII pine forest at dusk, snow drifting down through the trees.",window:"dark",glass:{blur:16,tint:"#14143a",opacity:0.5},scene:io},{id:"braille-stars",title:"Braille Stars",blurb:"A slow night sky drawn dot by dot on a braille grid.",window:"dark",glass:{blur:20,tint:"#0a1430",opacity:0.3},scene:Ve},{id:"teletext-clouds",title:"Block Clouds",blurb:"Night clouds built from blocks on a teletext grid, drifting in",window:"dark",glass:{blur:12,tint:"#0d173f",opacity:0.34},scene:co},{id:"vector-range",title:"Vector Range",blurb:"Phosphor mountains on black; an amber beam keeps retracing them.",window:"dark",glass:{blur:22,tint:"#0e2f27",opacity:0.42},scene:bo},{id:"departure-board",title:"Departure Board",blurb:"An amber LED board re-lettering itself, row by row.",window:"dark",glass:{blur:14,tint:"#1a120b",opacity:0.34},scene:tn},{id:"blueprint",title:"Blueprint",blurb:"A cyanotype sheet; a comet goes round its plotted orbit in the corner.",window:"dark",glass:{blur:14,tint:"#0c2444",opacity:0.42},scene:Ye},{id:"deep-water",title:"Deep Water",blurb:"Light falling through deep water, and one quiet turtle",window:"dark",glass:{blur:14,tint:"#062c3a",opacity:0.34},scene:Pe},{id:"aurora",title:"Aurora",blurb:"Northern lights swaying over a dark ridge",window:"dark",glass:{blur:18,tint:"#14123a",opacity:0.3},scene:Ae},{id:"ember",title:"Ember",blurb:"A warm glow in the corners and a few embers rising",window:"dark",glass:{blur:12,tint:"#2a0d12",opacity:0.3},scene:De}],xo=new Map;function ko(t){let e=xo.get(t.id);if(e!==void 0)return e;let n=t.scene();return xo.set(t.id,n),n}function di(t){try{ko(t);return}catch(e){return e instanceof Error?e.message:String(e)}}
})(__cdb_upMod,__cdb_upMod.exports);
var __cdb_UPSTREAM_THEMES=(__cdb_upMod.exports&&__cdb_upMod.exports.THEMES)||[];

var STILL = "@media (prefers-reduced-motion: reduce) { * { animation: none !important } }";
var FLANK_CSS =
  ".cdb-flank-l{transform-origin:0px 1000px;transform:translateX(var(--cdb-flank-lx,0px)) scale(var(--cdb-flank-scale,1))}" +
  ".cdb-flank-r{transform-origin:1600px 1000px;transform:translateX(var(--cdb-flank-rx,0px)) scale(var(--cdb-flank-scale,1))}" +
  ".cdb-flank-lt{transform-origin:0px 0px;transform:translate(var(--cdb-flank-lx,0px),var(--cdb-hud-top,0px)) scale(var(--cdb-flank-scale,1))}" +
  ".cdb-flank-rt{transform-origin:1600px 0px;transform:translate(var(--cdb-flank-rx,0px),var(--cdb-hud-top,0px)) scale(var(--cdb-flank-scale,1))}" +
  ".cdb-pane-c{transform-origin:800px 1000px;transform:translateX(var(--cdb-pane-cx,0px)) scale(var(--cdb-flank-scale,1))}";
function openSvg(style, defs) {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="monospace"><style>' + FLANK_CSS + " " + style + " " + STILL + "</style><defs>" + defs + "</defs>";
}
function radGrad(id, color, peak) {
  return '<radialGradient id="' + id + '"><stop offset="0" stop-color="' + color + '" stop-opacity="' + peak + '"/><stop offset="1" stop-color="' + color + '" stop-opacity="0"/></radialGradient>';
}
var CALM_DARK = '<radialGradient id="calmD" cx="0.5" cy="0.52" r="0.62"><stop offset="0" stop-color="#000" stop-opacity="0.24"/><stop offset="0.68" stop-color="#000" stop-opacity="0.10"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>';
var CALM_LIGHT = '<radialGradient id="calmL" cx="0.5" cy="0.52" r="0.62"><stop offset="0" stop-color="#fff" stop-opacity="0.30"/><stop offset="0.68" stop-color="#fff" stop-opacity="0.12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>';

var PX_FONT = {
  "$": ["00100","01111","11000","01110","00011","11110","00100"],
  "0": ["01110","11011","11011","11011","11011","11011","01110"],
  "1": ["00110","01110","00110","00110","00110","00110","01111"],
  "2": ["01110","11011","00011","00110","01100","11000","11111"],
  "3": ["11110","00011","00011","01110","00011","00011","11110"],
  "4": ["11011","11011","11011","11111","00011","00011","00011"],
  "5": ["11111","11000","11110","00011","00011","11011","01110"],
  "6": ["01110","11000","11000","11110","11011","11011","01110"],
  "7": ["11111","00011","00110","00110","01100","01100","01100"],
  "8": ["01110","11011","11011","01110","11011","11011","01110"],
  "9": ["01110","11011","11011","01111","00011","00011","01110"],
  ",": ["000","000","000","000","011","011","110"],
  ":": ["00","00","11","00","11","00","00"],
  "-": ["0000","0000","0000","1111","0000","0000","0000"],
  "x": ["0000","0000","1001","0110","0110","1001","0000"],
  "*": ["00000","00100","10101","01110","10101","00100","00000"],
  " ": ["000"],
  "A": ["01110","10001","11111","10001","10001"],
  "B": ["11110","10001","11110","10001","11110"],
  "C": ["01111","10000","10000","10000","01111"],
  "D": ["11110","10001","10001","10001","11110"],
  "E": ["11111","10000","11110","10000","11111"],
  "F": ["11111","10000","11110","10000","10000"],
  "G": ["01111","10000","10011","10001","01111"],
  "H": ["10001","10001","11111","10001","10001"],
  "I": ["111","010","010","010","111"],
  "K": ["10001","10010","11100","10010","10001"],
  "L": ["10000","10000","10000","10000","11111"],
  "M": ["10001","11011","10101","10001","10001"],
  "N": ["10001","11001","10101","10011","10001"],
  "O": ["01110","10001","10001","10001","01110"],
  "P": ["11110","10001","11110","10000","10000"],
  "R": ["11110","10001","11110","10100","10010"],
  "S": ["01111","10000","01110","00001","11110"],
  "T": ["11111","00100","00100","00100","00100"],
  "U": ["10001","10001","10001","10001","01110"],
  "V": ["10001","10001","10001","01010","00100"],
  "W": ["10001","10001","10101","11011","10001"],
  "X": ["10001","01010","00100","01010","10001"],
  "Y": ["10001","01010","00100","00100","00100"],
  "Z": ["11111","00010","00100","01000","11111"],
  "¥": ["10001","01010","11111","00100","11111","00100","00100"]
};
function pxStr(str, x, y, px, fill, shadow, highlight) {
  var dShad = "", dMain = "", dHi = "", cx = x, sOff = Math.max(1, Math.round(px * 0.5));
  for (var i = 0; i < str.length; i++) {
    var g = PX_FONT[str.charAt(i)];
    if (!g) { cx += px * 3; continue; }
    var w = g[0].length;
    for (var r = 0; r < g.length; r++) {
      var row = g[r];
      for (var c = 0; c < w; c++) {
        if (row.charAt(c) !== "1") continue;
        var rx = cx + c * px, ry = y + r * px;
        if (shadow) dShad += "M" + (rx + sOff) + " " + (ry + sOff) + "h" + px + "v" + px + "h-" + px + "z";
        dMain += "M" + rx + " " + ry + "h" + px + "v" + px + "h-" + px + "z";
        if (highlight && r < 2) dHi += "M" + rx + " " + ry + "h" + px + "v" + Math.max(1, Math.round(px * 0.5)) + "h-" + px + "z";
      }
    }
    cx += (w + 1) * px;
  }
  return '<g shape-rendering="crispEdges">' +
    (dShad ? '<path d="' + dShad + '" fill="' + shadow + '"/>' : "") +
    (dMain ? '<path d="' + dMain + '" fill="' + fill + '"/>' : "") +
    (dHi ? '<path d="' + dHi + '" fill="' + highlight + '"/>' : "") +
    '</g>';
}
function gtaCopHeads(count, x, y, step) {
  var out = "", gap = step || 24;
  for (var i = 0; i < count; i++) {
    var hx = x + i * gap;
    out += '<g transform="translate(' + hx + ' ' + y + ')">' +
      '<rect x="2" y="0" width="16" height="9" fill="#05070a"/>' +
      '<rect x="4" y="1" width="12" height="5" fill="#1e3a8a"/>' +
      '<rect x="8" y="2" width="4" height="4" fill="#fbbf24"/>' +
      '<rect x="0" y="7" width="20" height="3" fill="#090d16"/>' +
      '<rect x="3" y="10" width="14" height="12" fill="#e9aa78"/>' +
      '<rect x="3" y="19" width="14" height="3" fill="#c68352"/>' +
      '<rect x="1" y="12" width="2" height="6" fill="#090d16"/>' +
      '<rect x="17" y="12" width="2" height="6" fill="#090d16"/>' +
      '<rect x="5" y="13" width="3" height="2" fill="#090d16"/>' +
      '<rect x="12" y="13" width="3" height="2" fill="#090d16"/>' +
      '<rect x="7" y="18" width="6" height="2" fill="#7c2d12"/>' +
    '</g>';
  }
  return out;
}
function gtaPixelHearts(count, x, y, step) {
  var out = "", gap = step || 22;
  for (var i = 0; i < count; i++) {
    var hx = x + i * gap;
    out += '<g transform="translate(' + hx + ' ' + y + ')">' +
      '<path d="M2 0h5v2h2V0h5v2h2v6h-2v2h-2v2h-2v2H6v-2H4v-2H2V8H0V2h2z" fill="#05070a"/>' +
      '<path d="M2 2h5v2h2V2h5v5h-2v2h-2v2H6V9H4V7H2z" fill="#ef4444"/>' +
      '<rect x="3" y="3" width="2" height="2" fill="#fca5a5"/>' +
    '</g>';
  }
  return out;
}
function gtaTopDownCar(kind, heading, isDark) {
  var body = "", roof = "", lights = "";
  if (kind === "cop") {
    body = '<rect x="3" y="3" width="28" height="58" rx="3" fill="#1d4ed8"/>' +
      '<rect x="5" y="5" width="24" height="14" fill="#2563eb"/>' +
      '<rect x="10" y="6" width="14" height="10" fill="#3b82f6"/>' +
      '<rect x="3" y="21" width="28" height="22" fill="#f8fafc"/>' +
      '<rect x="5" y="22" width="24" height="20" fill="#e2e8f0"/>' +
      '<rect x="6" y="45" width="22" height="14" fill="#1e3a8a"/>' +
      '<rect x="5" y="15" width="24" height="8" fill="#0f172a"/><rect x="7" y="16" width="10" height="3" fill="#38bdf8"/>' +
      '<rect x="6" y="41" width="22" height="5" fill="#0f172a"/>' +
      '<rect x="5" y="28" width="24" height="7" fill="#1e293b"/>' +
      '<rect class="sirenR" x="6" y="29" width="10" height="5" fill="#ef4444"/>' +
      '<rect x="16" y="29" width="2" height="5" fill="#ffffff"/>' +
      '<rect class="sirenB" x="18" y="29" width="10" height="5" fill="#3b82f6"/>';
    if (isDark) {
      roof = '<circle class="sirenR" cx="9" cy="31" r="46" fill="url(#gta1SirenR)"/>' +
        '<circle class="sirenB" cx="25" cy="31" r="46" fill="url(#gta1SirenB)"/>';
    }
  } else if (kind === "taxi") {
    body = '<rect x="3" y="3" width="28" height="58" rx="3" fill="#d97706"/>' +
      '<rect x="5" y="5" width="24" height="54" fill="#f59e0b"/>' +
      '<rect x="8" y="6" width="18" height="50" fill="#facc15"/>' +
      '<rect x="5" y="15" width="24" height="8" fill="#0f172a"/><rect x="7" y="16" width="10" height="3" fill="#7dd3fc"/>' +
      '<rect x="6" y="41" width="22" height="5" fill="#0f172a"/>' +
      '<rect x="5" y="29" width="24" height="7" fill="#111827"/>' +
      '<rect x="6" y="30" width="4" height="3" fill="#ffffff"/><rect x="14" y="30" width="4" height="3" fill="#ffffff"/><rect x="22" y="30" width="4" height="3" fill="#ffffff"/>' +
      '<rect x="10" y="33" width="4" height="2" fill="#ffffff"/><rect x="18" y="33" width="4" height="2" fill="#ffffff"/>';
  } else if (kind === "blue") {
    body = '<rect x="3" y="3" width="28" height="58" rx="3" fill="#1e3a8a"/>' +
      '<rect x="5" y="5" width="24" height="54" fill="#2563eb"/>' +
      '<rect x="12" y="5" width="4" height="54" fill="#f8fafc"/><rect x="18" y="5" width="4" height="54" fill="#f8fafc"/>' +
      '<rect x="5" y="16" width="24" height="8" fill="#0f172a"/><rect x="7" y="17" width="8" height="3" fill="#60a5fa"/>' +
      '<rect x="6" y="40" width="22" height="6" fill="#0f172a"/>' +
      '<rect x="4" y="55" width="26" height="4" fill="#172554"/>';
  } else {
    body = '<rect x="3" y="3" width="28" height="58" rx="3" fill="#9a3412"/>' +
      '<rect x="5" y="5" width="24" height="54" fill="#ea580c"/>' +
      '<rect x="10" y="7" width="14" height="14" fill="#fb923c"/>' +
      '<rect x="5" y="17" width="24" height="8" fill="#0f172a"/><rect x="7" y="18" width="9" height="3" fill="#38bdf8"/>' +
      '<rect x="6" y="41" width="22" height="5" fill="#0f172a"/>' +
      '<rect x="8" y="47" width="18" height="2" fill="#431407"/><rect x="8" y="51" width="18" height="2" fill="#431407"/>';
  }
  lights = (isDark ? '<polygon points="5,3 -14,-72 48,-72 29,3" fill="#fef08a" opacity="0.20"/>' : "") +
    '<rect x="5" y="2" width="6" height="3" fill="#fef08a"/><rect x="23" y="2" width="6" height="3" fill="#fef08a"/>' +
    '<rect x="5" y="59" width="6" height="3" fill="#ef4444"/><rect x="23" y="59" width="6" height="3" fill="#ef4444"/>';
  var inner = roof +
    '<rect x="6" y="6" width="32" height="62" rx="4" fill="#000000" opacity="0.30"/>' +
    '<rect x="0" y="10" width="4" height="10" fill="#090d16"/><rect x="30" y="10" width="4" height="10" fill="#090d16"/>' +
    '<rect x="0" y="44" width="4" height="10" fill="#090d16"/><rect x="30" y="44" width="4" height="10" fill="#090d16"/>' +
    '<rect x="2" y="2" width="30" height="60" rx="4" fill="#090d16"/>' +
    body + lights;
  return heading === "down" ? '<g transform="rotate(180 17 32)">' + inner + '</g>' : inner;
}
function gtaStarRow(lit, total, x, y, step, litFill, dimFill, strokeFill) {
  var out = "", gap = step || 24;
  for (var i = 0; i < total; i++) {
    var fill = i < lit ? litFill : dimFill;
    out += '<polygon transform="translate(' + (x + i * gap) + ' ' + y + ')" points="10,0 13,7 20,7 14,11 16,18 10,14 4,18 6,11 0,7 7,7" fill="' + fill + '" stroke="' + (strokeFill || "none") + '" stroke-width="1.2"/>';
  }
  return out;
}

function marioLightSvg() {
  return openSvg(
    ".cloud{animation:mDrift 64s ease-in-out infinite alternate}" +
    ".cloud.b{animation-duration:84s;animation-direction:alternate-reverse}" +
    ".bush{animation:mBush 4.2s ease-in-out infinite alternate}" +
    ".piranha{animation:mPiranha 11s ease-in-out infinite}" +
    ".jaw{animation:mJaw 0.45s steps(2,jump-none) infinite}" +
    ".qblock{animation:mBob 3.2s ease-in-out infinite}" +
    ".qblock.b{animation-delay:-1.6s}" +
    ".qface{animation:mQFlash 1.6s steps(3,jump-none) infinite}" +
    ".coin{animation:mCoin 2.4s ease-out infinite}" +
    ".mush{animation:mMush 9s linear infinite}" +
    ".starman{animation:mStarArc 14s linear infinite}" +
    ".lakitu{animation:mLakitu 26s ease-in-out infinite alternate}" +
    ".wing{animation:mWing 0.55s ease-in-out infinite alternate}" +
    "@keyframes mDrift{from{transform:translateX(-55px)}to{transform:translateX(65px)}}" +
    "@keyframes mBush{from{transform:scaleY(0.97)}to{transform:scaleY(1.04)}}" +
    "@keyframes mPiranha{0%,18%,82%,100%{transform:translateY(76px)}36%,64%{transform:translateY(0)}}" +
    "@keyframes mJaw{from{transform:rotate(0deg)}to{transform:rotate(14deg)}}" +
    "@keyframes mBob{0%,70%,100%{transform:translateY(0)}82%{transform:translateY(-14px)}90%{transform:translateY(2px)}}" +
    "@keyframes mQFlash{0%{fill:#f8b800}33%{fill:#ffd93d}66%{fill:#d88000}}" +
    "@keyframes mCoin{0%,74%{transform:translateY(0) scaleX(1);opacity:0}78%{opacity:1}90%{transform:translateY(-54px) scaleX(0.2);opacity:1}100%{transform:translateY(-28px) scaleX(1);opacity:0}}" +
    "@keyframes mMush{0%,18%{transform:translate(0,18px);opacity:0}26%{transform:translate(0,0);opacity:1}65%{transform:translate(52px,0);opacity:1}82%{transform:translate(76px,95px);opacity:0}100%{transform:translate(0,18px);opacity:0}}" +
    "@keyframes mStarArc{0%{transform:translate(-60px,40px) rotate(0deg);opacity:0}8%{opacity:0.92}25%{transform:translate(45px,-45px) rotate(180deg)}42%{transform:translate(135px,35px) rotate(360deg)}58%{transform:translate(215px,-38px) rotate(540deg);opacity:0.92}74%,100%{transform:translate(290px,45px) rotate(720deg);opacity:0}}" +
    "@keyframes mLakitu{from{transform:translate(-35px,-8px)}to{transform:translate(48px,10px)}}" +
    "@keyframes mWing{from{transform:rotate(-18deg)}to{transform:rotate(16deg)}}",
    '<linearGradient id="mSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5c94fc"/><stop offset="0.64" stop-color="#8cb9ff"/><stop offset="1" stop-color="#d4e8ff"/></linearGradient>' +
    '<linearGradient id="mHill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#00b800"/><stop offset="1" stop-color="#006800"/></linearGradient>' +
    '<linearGradient id="mHillFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58d854"/><stop offset="1" stop-color="#009400"/></linearGradient>' +
    '<linearGradient id="mPipe" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#00a800"/><stop offset="0.28" stop-color="#80d010"/><stop offset="0.62" stop-color="#00a800"/><stop offset="1" stop-color="#005000"/></linearGradient>' +
    '<clipPath id="mPipeClipL"><rect x="40" y="690" width="140" height="132"/></clipPath>' +
    radGrad("mSun", "#fff5b8", 0.52) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#mSky)"/>' +
  '<g class="cdb-flank-rt">' +
    '<circle cx="1440" cy="140" r="270" fill="url(#mSun)"/>' +
    '<g transform="translate(1320 68)">' +
      pxStr("WORLD", 0, 0, 3, "#ffffff", "#1e3a8a") +
      pxStr("1-1", 12, 20, 3, "#ffffff", "#1e3a8a") +
      pxStr("TIME", 118, 0, 3, "#ffffff", "#1e3a8a") +
      pxStr("365", 118, 20, 3, "#ffffff", "#1e3a8a") +
    '</g>' +
    '<g class="cloud" opacity="0.82">' +
      '<g transform="translate(1305 164)">' +
        '<rect x="0" y="18" width="164" height="38" rx="19" fill="#ffffff" stroke="#2038ec" stroke-width="2.5"/>' +
        '<rect x="30" y="0" width="104" height="36" rx="18" fill="#ffffff"/>' +
        '<rect x="66" y="17" width="4" height="12" rx="2" fill="#182048"/><rect x="84" y="17" width="4" height="12" rx="2" fill="#182048"/>' +
      '</g>' +
    '</g>' +
    '<g class="cloud b" opacity="0.65">' +
      '<g transform="translate(1180 120)">' +
        '<rect x="0" y="14" width="132" height="32" rx="16" fill="#ffffff"/><rect x="24" y="0" width="84" height="28" rx="14" fill="#ffffff"/>' +
      '</g>' +
    '</g>' +
    // Lakitu / Paratroopa gliding in top-right sky (nested so transform attribute stays safe)
    '<g transform="translate(1375 268)">' +
      '<g class="lakitu" opacity="0.86">' +
        '<g class="wing" style="transform-origin:12px 14px"><path d="M12 14 C-6 -6 -18 4 -8 20 Z" fill="#ffffff" stroke="#984800" stroke-width="2"/></g>' +
        '<ellipse cx="26" cy="24" rx="16" ry="12" fill="#e40058" stroke="#780028" stroke-width="2"/>' +
        '<circle cx="14" cy="18" r="8" fill="#ffd878"/>' +
        '<rect x="6" y="30" width="42" height="20" rx="10" fill="#ffffff" stroke="#6898fc" stroke-width="2"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-lt">' +
    '<g transform="translate(32 68)">' +
      pxStr("MARIO", 0, 0, 3, "#ffffff", "#1e3a8a") +
      pxStr("024800", 0, 20, 3, "#ffffff", "#1e3a8a") +
      '<ellipse cx="132" cy="29" rx="6" ry="9" fill="#ffd93d" stroke="#984800" stroke-width="1.5"/>' +
      pxStr("x12", 142, 20, 3, "#ffffff", "#1e3a8a") +
    '</g>' +
    '<g class="cloud" opacity="0.82">' +
      '<g transform="translate(46 130)">' +
        '<rect x="0" y="18" width="148" height="36" rx="18" fill="#ffffff" stroke="#2038ec" stroke-width="2.5"/>' +
        '<rect x="26" y="0" width="96" height="34" rx="17" fill="#ffffff"/>' +
        '<rect x="56" y="16" width="4" height="12" rx="2" fill="#182048"/><rect x="74" y="16" width="4" height="12" rx="2" fill="#182048"/>' +
      '</g>' +
    '</g>' +
    '<g class="cloud b" opacity="0.65">' +
      '<g transform="translate(185 210)">' +
        '<rect x="0" y="14" width="120" height="30" rx="15" fill="#ffffff"/><rect x="22" y="0" width="76" height="26" rx="13" fill="#ffffff"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  // Left flank: SMB hills, bush, Piranha pipe, brick+qblock+mush, bouncing Starman
  '<g class="cdb-flank-l">' +
    '<path d="M90 1000 Q245 780 400 1000 Z" fill="url(#mHillFar)" opacity="0.48"/>' +
    '<path d="M-240 1000 Q60 725 320 1000 Z" fill="url(#mHill)" opacity="0.68" stroke="#004400" stroke-width="3"/>' +
    '<g class="bush" style="transform-origin:240px 995px" fill="#58d854" opacity="0.72">' +
      '<circle cx="215" cy="984" r="22"/><circle cx="242" cy="976" r="28"/><circle cx="270" cy="984" r="22"/>' +
    '</g>' +
    '<g clip-path="url(#mPipeClipL)">' +
      '<g class="piranha" opacity="0.88">' +
        '<rect x="106" y="766" width="16" height="58" fill="#00a800" stroke="#004800" stroke-width="2.5"/>' +
        '<path d="M84 786 Q106 772 106 792 Z" fill="#58d854"/><path d="M144 786 Q122 772 122 792 Z" fill="#58d854"/>' +
        '<g class="jaw" style="transform-origin:114px 752px">' +
          '<circle cx="114" cy="744" r="26" fill="#d82800" stroke="#680800" stroke-width="2.5"/>' +
          '<circle cx="101" cy="735" r="5" fill="#ffffff"/><circle cx="125" cy="738" r="6" fill="#ffffff"/><circle cx="112" cy="754" r="4.5" fill="#ffffff"/>' +
          '<polygon points="94,724 114,744 134,724" fill="#5c94fc"/>' +
          '<polyline points="94,724 101,732 108,725 114,733 120,725 127,732 134,724" fill="none" stroke="#ffffff" stroke-width="3"/>' +
        '</g>' +
      '</g>' +
    '</g>' +
    '<g opacity="0.86">' +
      '<rect x="72" y="850" width="84" height="150" fill="url(#mPipe)" stroke="#003800" stroke-width="3"/>' +
      '<rect x="62" y="820" width="104" height="32" rx="4" fill="url(#mPipe)" stroke="#003800" stroke-width="3"/>' +
    '</g>' +
    '<g transform="translate(64 388)">' +
      '<g class="mush" opacity="0.9">' +
        '<path d="M4 22 C4 4 40 4 40 22 Z" fill="#e40058" stroke="#680018" stroke-width="2.5"/>' +
        '<circle cx="14" cy="13" r="5" fill="#ffffff"/><circle cx="30" cy="13" r="5" fill="#ffffff"/>' +
        '<rect x="11" y="21" width="22" height="13" rx="4" fill="#ffd8a8" stroke="#680018" stroke-width="2"/>' +
        '<rect x="17" y="24" width="2.5" height="6" fill="#181818"/><rect x="25" y="24" width="2.5" height="6" fill="#181818"/>' +
      '</g>' +
    '</g>' +
    '<g transform="translate(58 420)" opacity="0.86">' +
      '<rect x="0" y="0" width="48" height="48" rx="4" fill="#c84c0c" stroke="#501800" stroke-width="3"/>' +
      '<path d="M0 16 H48 M0 32 H48 M24 0 V16 M12 16 V32 M36 16 V32 M24 32 V48" stroke="#501800" stroke-width="2.5"/>' +
      '<g transform="translate(48 0)">' +
        '<g class="qblock">' +
          '<rect class="qface" width="48" height="48" rx="5" fill="#f8b800" stroke="#883800" stroke-width="3"/>' +
          '<circle cx="7" cy="7" r="2.2" fill="#883800"/><circle cx="41" cy="7" r="2.2" fill="#883800"/>' +
          '<circle cx="7" cy="41" r="2.2" fill="#883800"/><circle cx="41" cy="41" r="2.2" fill="#883800"/>' +
          '<text x="24" y="35" text-anchor="middle" font-size="30" font-weight="bold" fill="#fff8d8">?</text>' +
        '</g>' +
      '</g>' +
      '<rect x="96" y="0" width="48" height="48" rx="4" fill="#c84c0c" stroke="#501800" stroke-width="3"/>' +
      '<path d="M96 16 H144 M96 32 H144 M120 0 V16 M108 16 V32 M132 16 V32 M120 32 V48" stroke="#501800" stroke-width="2.5"/>' +
    '</g>' +
    '<g transform="translate(80 650)">' +
      '<g class="starman" style="transform-origin:0px 0px">' +
        '<polygon points="0,-22 6,-7 22,-6 10,5 14,20 0,11 -14,20 -10,5 -22,-6 -6,-7" fill="#ffd93d" stroke="#984800" stroke-width="2.2"/>' +
        '<rect x="-5" y="-5" width="3" height="7" fill="#181818"/><rect x="2" y="-5" width="3" height="7" fill="#181818"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  // Right flank: SMB hills, Warp Pipe, question block + coin pop
  '<g class="cdb-flank-r">' +
    '<path d="M1190 1000 Q1350 760 1510 1000 Z" fill="url(#mHillFar)" opacity="0.48"/>' +
    '<path d="M1280 1000 Q1540 715 1840 1000 Z" fill="url(#mHill)" opacity="0.68" stroke="#004400" stroke-width="3"/>' +
    '<g opacity="0.86">' +
      '<rect x="1444" y="866" width="84" height="134" fill="url(#mPipe)" stroke="#003800" stroke-width="3"/>' +
      '<rect x="1434" y="836" width="104" height="32" rx="4" fill="url(#mPipe)" stroke="#003800" stroke-width="3"/>' +
    '</g>' +
    '<g class="coin" style="transform-origin:1460px 390px">' +
      '<ellipse cx="1460" cy="390" rx="13" ry="19" fill="#ffd93d" stroke="#984800" stroke-width="2.5"/>' +
      '<rect x="1457" y="379" width="6" height="22" fill="#fff8c0"/>' +
    '</g>' +
    '<g transform="translate(1436 390)">' +
      '<g class="qblock b" opacity="0.86">' +
        '<rect class="qface" width="48" height="48" rx="5" fill="#f8b800" stroke="#883800" stroke-width="3"/>' +
        '<circle cx="7" cy="7" r="2.2" fill="#883800"/><circle cx="41" cy="7" r="2.2" fill="#883800"/>' +
        '<circle cx="7" cy="41" r="2.2" fill="#883800"/><circle cx="41" cy="41" r="2.2" fill="#883800"/>' +
        '<text x="24" y="35" text-anchor="middle" font-size="30" font-weight="bold" fill="#fff8d8">?</text>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function marioDarkSvg() {
  return openSvg(
    ".lava{animation:mLava 7s ease-in-out infinite alternate}" +
    ".lavaWave{animation:mLavaShift 14s linear infinite}" +
    ".firebar{animation:mSpinBar 9s linear infinite}" +
    ".firebar.rev{animation-direction:reverse;animation-duration:11s}" +
    ".podoboo{animation:mPodoboo 7.5s ease-in-out infinite}" +
    ".podoboo.b{animation-delay:-3.8s;animation-duration:8.5s}" +
    ".boo{animation:mBoo 12s ease-in-out infinite alternate}" +
    ".boo.b{animation-delay:-6s;animation-duration:15s}" +
    ".spark{animation:mRise 24s linear infinite}" +
    "@keyframes mLava{from{opacity:0.62;transform:scaleY(0.94)}to{opacity:0.98;transform:scaleY(1.08)}}" +
    "@keyframes mLavaShift{from{transform:translateX(0)}to{transform:translateX(-160px)}}" +
    "@keyframes mSpinBar{to{transform:rotate(360deg)}}" +
    "@keyframes mPodoboo{0%,22%{transform:translateY(90px) scaleY(1);opacity:0}28%{opacity:1}50%{transform:translateY(-210px) scaleY(1);opacity:1}52%{transform:translateY(-210px) scaleY(-1);opacity:1}76%{transform:translateY(90px) scaleY(-1);opacity:1}82%,100%{transform:translateY(90px) scaleY(-1);opacity:0}}" +
    "@keyframes mBoo{0%{transform:translate(-18px,-10px);opacity:0.28}45%{opacity:0.82}100%{transform:translate(22px,14px);opacity:0.35}}" +
    "@keyframes mRise{from{transform:translateY(0);opacity:0}15%{opacity:0.9}80%{opacity:0.4}to{transform:translateY(-950px);opacity:0}}",
    '<linearGradient id="mNight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0914"/><stop offset="0.58" stop-color="#1c110d"/><stop offset="1" stop-color="#3a160a"/></linearGradient>' +
    '<radialGradient id="mFireOrb"><stop offset="0" stop-color="#fff8b0"/><stop offset="0.45" stop-color="#ff9800"/><stop offset="0.8" stop-color="#e82800"/><stop offset="1" stop-color="#e82800" stop-opacity="0"/></radialGradient>' +
    radGrad("mLavaGlow", "#ff4d12", 0.5) +
    radGrad("mGoldGlow", "#ffd03b", 0.7) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#mNight)"/>' +
  '<g class="cdb-flank-lt">' +
    '<g transform="translate(32 68)">' +
      pxStr("MARIO", 0, 0, 3, "#ffffff", "#0d0914") +
      pxStr("084000", 0, 20, 3, "#ffffff", "#0d0914") +
      '<ellipse cx="132" cy="29" rx="6" ry="9" fill="#ffd93d" stroke="#984800" stroke-width="1.5"/>' +
      pxStr("x24", 142, 20, 3, "#ffffff", "#0d0914") +
    '</g>' +
    // Underground brick brackets positioned safely below NES Castle HUD
    '<g fill="#42322d" stroke="#18100d" stroke-width="2" opacity="0.72">' +
      '<rect x="24" y="122" width="180" height="28" rx="3"/><rect x="24" y="150" width="104" height="26" rx="3"/>' +
    '</g>' +
    '<g transform="translate(120 226)">' +
      '<g class="boo">' +
        '<path d="M0 -28 C18 -28 28 -14 28 4 C28 18 36 24 22 26 C14 27 8 20 0 26 C-14 26 -26 14 -26 -2 C-26 -18 -14 -28 0 -28 Z" fill="#f0f4ff"/>' +
        '<circle cx="-8" cy="-4" r="3" fill="#141828"/><circle cx="4" cy="-4" r="3" fill="#141828"/>' +
        '<path d="M-9 6 Q-2 16 6 6 Z" fill="#e40058"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<g transform="translate(1320 68)">' +
      pxStr("WORLD", 0, 0, 3, "#ffffff", "#0d0914") +
      pxStr("8-4", 12, 20, 3, "#ffffff", "#0d0914") +
      pxStr("TIME", 118, 0, 3, "#ffffff", "#0d0914") +
      pxStr("240", 118, 20, 3, "#ff9800", "#0d0914") +
    '</g>' +
    '<g fill="#42322d" stroke="#18100d" stroke-width="2" opacity="0.72">' +
      '<rect x="1396" y="122" width="180" height="28" rx="3"/><rect x="1472" y="150" width="104" height="26" rx="3"/>' +
    '</g>' +
    '<g transform="translate(1475 236) scale(-1,1)">' +
      '<g class="boo b">' +
        '<path d="M0 -28 C18 -28 28 -14 28 4 C28 18 36 24 22 26 C14 27 8 20 0 26 C-14 26 -26 14 -26 -2 C-26 -18 -14 -28 0 -28 Z" fill="#f0f4ff"/>' +
        '<circle cx="-8" cy="-4" r="3" fill="#141828"/><circle cx="4" cy="-4" r="3" fill="#141828"/>' +
        '<path d="M-9 6 Q-2 16 6 6 Z" fill="#e40058"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" y="948" width="3200" height="60" fill="#120a07" opacity="0.9"/>' +
  '<g class="lavaWave" opacity="0.78"><path d="' +
    (function () {
      var d = "M-800 955 Q-760 938 -720 955";
      for (var wx = -640; wx <= 2560; wx += 80) d += " T" + wx + " 955";
      return d + " L2560 1000 L-800 1000 Z";
    })() +
  '" fill="#ff5500"/></g>' +
  // Left flank: Firebar, Podoboo, magma glow, battlement & sparks
  '<g class="cdb-flank-l">' +
    '<g transform="translate(135 540)" opacity="0.88">' +
      '<rect x="-22" y="-22" width="44" height="44" rx="4" fill="#544844" stroke="#221a18" stroke-width="3"/>' +
      '<g class="firebar">' +
        '<circle cx="0" cy="0" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-26" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-52" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-78" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-104" r="13" fill="url(#mFireOrb)"/>' +
      '</g>' +
    '</g>' +
    '<g transform="translate(230 920)">' +
      '<g class="podoboo">' +
        '<path d="M0 -24 C14 -12 16 8 0 20 C-16 8 -14 -12 0 -24 Z" fill="url(#mFireOrb)"/>' +
        '<circle cx="-4" cy="-4" r="2" fill="#fff"/><circle cx="4" cy="-4" r="2" fill="#fff"/>' +
      '</g>' +
    '</g>' +
    '<g class="lava" style="transform-origin:160px 1000px"><ellipse cx="160" cy="990" rx="540" ry="340" fill="url(#mLavaGlow)"/></g>' +
    '<path d="M-200 1000 L-200 885 L0 885 L0 912 L40 912 L40 885 L80 885 L80 912 L120 912 L120 885 L160 885 L160 912 L200 912 L200 1000 Z" fill="#120a07" opacity="0.9"/>' +
    '<circle class="spark" cx="110" cy="980" r="10" fill="url(#mGoldGlow)" style="animation-delay:-2s"/>' +
    '<circle class="spark" cx="220" cy="990" r="14" fill="url(#mGoldGlow)" style="animation-delay:-11s"/>' +
  '</g>' +
  // Right flank: Reverse Firebar, Podoboo, magma glow, battlement & sparks
  '<g class="cdb-flank-r">' +
    '<g transform="translate(1465 490)" opacity="0.88">' +
      '<rect x="-22" y="-22" width="44" height="44" rx="4" fill="#544844" stroke="#221a18" stroke-width="3"/>' +
      '<g class="firebar rev">' +
        '<circle cx="0" cy="0" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-26" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-52" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-78" r="13" fill="url(#mFireOrb)"/>' +
        '<circle cx="0" cy="-104" r="13" fill="url(#mFireOrb)"/>' +
      '</g>' +
    '</g>' +
    '<g transform="translate(1370 920)">' +
      '<g class="podoboo b">' +
        '<path d="M0 -24 C14 -12 16 8 0 20 C-16 8 -14 -12 0 -24 Z" fill="url(#mFireOrb)"/>' +
        '<circle cx="-4" cy="-4" r="2" fill="#fff"/><circle cx="4" cy="-4" r="2" fill="#fff"/>' +
      '</g>' +
    '</g>' +
    '<g class="lava" style="transform-origin:1440px 1000px;animation-delay:-3.5s"><ellipse cx="1440" cy="990" rx="540" ry="340" fill="url(#mLavaGlow)"/></g>' +
    '<path d="M1400 1000 L1400 885 L1440 885 L1440 912 L1480 912 L1480 885 L1520 885 L1520 912 L1560 912 L1560 885 L1800 885 L1800 1000 Z" fill="#120a07" opacity="0.9"/>' +
    '<circle class="spark" cx="1390" cy="985" r="12" fill="url(#mGoldGlow)" style="animation-delay:-7s"/>' +
    '<circle class="spark" cx="1510" cy="975" r="15" fill="url(#mGoldGlow)" style="animation-delay:-19s"/>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function playstationLightSvg() {
  return openSvg(
    ".psWave{animation:psSway 36s ease-in-out infinite alternate}" +
    ".psRibbon{animation:psRib 28s ease-in-out infinite alternate}" +
    ".psSym{animation:psFloat 16s ease-in-out infinite alternate}" +
    ".psSym.b{animation-duration:22s;animation-direction:alternate-reverse}" +
    ".psOrbit{animation:psSpin 24s linear infinite}" +
    "@keyframes psSway{from{transform:translateX(-50px) scaleY(0.94)}to{transform:translateX(50px) scaleY(1.06)}}" +
    "@keyframes psRib{from{transform:translateY(-18px) skewY(-2deg)}to{transform:translateY(18px) skewY(2deg)}}" +
    "@keyframes psFloat{from{transform:translateY(-16px) rotate(-10deg)}to{transform:translateY(16px) rotate(10deg)}}" +
    "@keyframes psSpin{to{transform:rotate(360deg)}}",
    '<linearGradient id="psBgL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2f4f8"/><stop offset="0.5" stop-color="#e5e8f0"/><stop offset="1" stop-color="#d7dceb"/></linearGradient>' +
    radGrad("psBlueL", "#2a5bc8", 0.22) + radGrad("psTealL", "#2fd0b4", 0.22) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#psBgL)"/>' +
  '<ellipse class="psWave" cx="240" cy="160" rx="520" ry="220" fill="url(#psBlueL)"/>' +
  '<ellipse class="psWave" cx="1380" cy="840" rx="540" ry="240" fill="url(#psTealL)" style="animation-delay:-15s"/>' +
  '<g class="psRibbon" fill="none" stroke="#2a5bc8" stroke-width="2" opacity="0.22">' +
    '<path d="M-820 720 C-100 620 1240 840 2420 700"/>' +
    '<path d="M-820 760 C-80 660 1220 880 2420 740"/>' +
    '<path d="M-820 800 C-60 700 1200 920 2420 780"/>' +
  '</g>' +
  '<g class="cdb-flank-lt">' +
    '<circle cx="120" cy="240" r="40" fill="#2fd0b4" opacity="0.14"/>' +
    '<circle cx="120" cy="240" r="40" fill="none" stroke="#2fd0b4" stroke-width="1.6" opacity="0.35"/>' +
    '<g class="psSym" style="transform-origin:120px 240px" fill="none" stroke="#2fd0b4" stroke-width="6" opacity="0.82"><polygon points="120,210 148,260 92,260"/></g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<circle cx="130" cy="760" r="40" fill="#6d93e8" opacity="0.14"/>' +
    '<circle cx="130" cy="760" r="40" fill="none" stroke="#6d93e8" stroke-width="1.6" opacity="0.35"/>' +
    '<g class="psSym b" style="transform-origin:130px 760px" fill="none" stroke="#6d93e8" stroke-width="6" stroke-linecap="round" opacity="0.82"><path d="M108,738 L152,782 M152,738 L108,782"/></g>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<g class="psOrbit" style="transform-origin:1460px 250px" fill="none" stroke="#2a5bc8" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.35"><circle cx="1460" cy="250" r="76"/></g>' +
    '<circle cx="1460" cy="250" r="40" fill="#ee7b52" opacity="0.14"/>' +
    '<g class="psSym b" style="transform-origin:1460px 250px" fill="none" stroke="#ee7b52" stroke-width="6" opacity="0.82"><circle cx="1460" cy="250" r="24"/></g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle cx="1460" cy="740" r="40" fill="#e77cb8" opacity="0.14"/>' +
    '<circle cx="1460" cy="740" r="40" fill="none" stroke="#e77cb8" stroke-width="1.6" opacity="0.35"/>' +
    '<g class="psSym" style="transform-origin:1460px 740px" fill="none" stroke="#e77cb8" stroke-width="6" opacity="0.82"><rect x="1438" y="718" width="44" height="44" rx="4"/></g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function playstationDarkSvg() {
  return openSvg(
    ".psWave{animation:psSway 40s ease-in-out infinite alternate}" +
    ".psRibbon{animation:psRib 26s ease-in-out infinite alternate}" +
    ".psSym{animation:psFloat 18s ease-in-out infinite alternate}" +
    ".psSym.b{animation-duration:24s;animation-direction:alternate-reverse}" +
    ".psOrbs{animation:psSpin 16s linear infinite}" +
    "@keyframes psSway{from{transform:translateX(-60px) skewX(-5deg)}to{transform:translateX(60px) skewX(5deg)}}" +
    "@keyframes psRib{from{transform:translateY(-20px) skewY(-2deg)}to{transform:translateY(20px) skewY(2deg)}}" +
    "@keyframes psFloat{from{transform:translateY(-16px) rotate(-12deg)}to{transform:translateY(16px) rotate(12deg)}}" +
    "@keyframes psSpin{to{transform:rotate(360deg)}}",
    '<linearGradient id="psBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080b14"/><stop offset="0.55" stop-color="#11172a"/><stop offset="1" stop-color="#070a12"/></linearGradient>' +
    '<linearGradient id="psTower" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b7bec" stop-opacity="0.42"/><stop offset="1" stop-color="#14224a" stop-opacity="0.06"/></linearGradient>' +
    radGrad("psSapphire", "#4b7bec", 0.36) + radGrad("psCyan", "#2fd0b4", 0.28) + radGrad("psOrbGlow", "#7ef9ff", 0.85) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#psBgD)"/>' +
  '<ellipse class="psWave" cx="220" cy="180" rx="560" ry="260" fill="url(#psSapphire)"/>' +
  '<ellipse class="psWave" cx="1400" cy="820" rx="560" ry="260" fill="url(#psCyan)" style="animation-delay:-18s"/>' +
  '<g class="psRibbon" fill="none" stroke="#5b8cff" stroke-width="1.8" opacity="0.28">' +
    '<path d="M-820 680 C-100 560 1220 820 2420 660"/>' +
    '<path d="M-820 715 C-80 595 1200 855 2420 695"/>' +
    '<path d="M-820 750 C-60 630 1180 890 2420 730"/>' +
  '</g>' +
  '<g class="cdb-flank-lt">' +
    '<circle cx="125" cy="180" r="40" fill="#2fd0b4" opacity="0.16"/>' +
    '<g class="psSym" style="transform-origin:125px 180px" fill="none" stroke="#2fd0b4" stroke-width="5.5" opacity="0.88"><polygon points="125,152 153,202 97,202"/></g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g fill="url(#psTower)" stroke="#7ef9ff" stroke-opacity="0.32">' +
      '<rect x="34" y="610" width="38" height="390" rx="3"/><rect x="34" y="610" width="38" height="7" rx="2" fill="#7ef9ff" opacity="0.48"/>' +
      '<rect x="82" y="530" width="46" height="470" rx="3"/><rect x="82" y="530" width="46" height="8" rx="2" fill="#7ef9ff" opacity="0.55"/>' +
      '<rect x="138" y="650" width="40" height="350" rx="3"/><rect x="138" y="650" width="40" height="7" rx="2" fill="#7ef9ff" opacity="0.45"/>' +
      '<rect x="188" y="720" width="36" height="280" rx="3"/><rect x="188" y="720" width="36" height="6" rx="2" fill="#7ef9ff" opacity="0.42"/>' +
    '</g>' +
    '<g class="psOrbs" style="transform-origin:130px 350px">' +
      '<circle cx="130" cy="306" r="14" fill="url(#psOrbGlow)"/>' +
      '<circle cx="168" cy="328" r="12" fill="url(#psOrbGlow)"/>' +
      '<circle cx="168" cy="372" r="13" fill="url(#psOrbGlow)"/>' +
      '<circle cx="130" cy="394" r="12" fill="url(#psOrbGlow)"/>' +
      '<circle cx="92" cy="372" r="14" fill="url(#psOrbGlow)"/>' +
      '<circle cx="92" cy="328" r="12" fill="url(#psOrbGlow)"/>' +
      '<circle cx="130" cy="350" r="16" fill="#ffffff" opacity="0.7"/>' +
    '</g>' +
    '<circle cx="135" cy="490" r="38" fill="#6d93e8" opacity="0.16"/>' +
    '<g class="psSym b" style="transform-origin:135px 490px" fill="none" stroke="#6d93e8" stroke-width="5.5" stroke-linecap="round" opacity="0.88"><path d="M113,468 L157,512 M157,468 L113,512"/></g>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<circle cx="1475" cy="210" r="40" fill="#ee7b52" opacity="0.16"/>' +
    '<g class="psSym b" style="transform-origin:1475px 210px" fill="none" stroke="#ee7b52" stroke-width="5.5" opacity="0.88"><circle cx="1475" cy="210" r="26"/></g>' +
    '<circle cx="1465" cy="410" r="38" fill="#e77cb8" opacity="0.16"/>' +
    '<g class="psSym" style="transform-origin:1465px 410px" fill="none" stroke="#e77cb8" stroke-width="5.5" opacity="0.88"><rect x="1441" y="386" width="48" height="48" rx="4"/></g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g fill="url(#psTower)" stroke="#7ef9ff" stroke-opacity="0.32">' +
      '<rect x="1408" y="630" width="42" height="370" rx="3"/><rect x="1408" y="630" width="42" height="7" rx="2" fill="#7ef9ff" opacity="0.45"/>' +
      '<rect x="1460" y="550" width="46" height="450" rx="3"/><rect x="1460" y="550" width="46" height="8" rx="2" fill="#7ef9ff" opacity="0.52"/>' +
      '<rect x="1516" y="470" width="52" height="530" rx="3"/><rect x="1516" y="470" width="52" height="8" rx="2" fill="#7ef9ff" opacity="0.58"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function gbTetrisHud(bg, border, ink, accent) {
  return '<g transform="translate(1364 92)" shape-rendering="crispEdges">' +
    '<rect x="0" y="0" width="196" height="66" rx="4" fill="' + bg + '" stroke="' + border + '" stroke-width="4"/>' +
    pxStr("SCORE", 16, 12, 3, accent) +
    pxStr("028400", 16, 36, 3, ink) +
    '<rect x="0" y="78" width="196" height="58" rx="4" fill="' + bg + '" stroke="' + border + '" stroke-width="4"/>' +
    pxStr("LEVEL", 16, 88, 3, accent) +
    pxStr("09", 132, 88, 3, ink) +
    pxStr("LINES", 16, 110, 3, accent) +
    pxStr("042", 118, 110, 3, ink) +
    '<rect x="34" y="148" width="128" height="92" rx="4" fill="' + bg + '" stroke="' + border + '" stroke-width="4"/>' +
    pxStr("NEXT", 62, 158, 3, accent) +
    '<g fill="' + ink + '" stroke="' + border + '" stroke-width="1.5">' +
      '<rect x="70" y="186" width="18" height="18"/><rect x="88" y="186" width="18" height="18"/><rect x="106" y="186" width="18" height="18"/><rect x="88" y="204" width="18" height="18"/>' +
    '</g>' +
  '</g>';
}

function gameboyLightSvg() {
  return openSvg(
    ".tet{animation:gbFall 22s steps(22,jump-none) infinite}" +
    ".tet.b{animation-duration:26s}" +
    ".tet.c{animation-duration:24s}" +
    ".tet.d{animation-duration:25s}" +
    ".tet.e{animation-duration:28s}" +
    ".lineClr{animation:gbClear 6s steps(2,jump-none) infinite}" +
    ".led{animation:gbLed 3.2s ease-in-out infinite alternate}" +
    "@keyframes gbFall{0%{transform:translateY(0);opacity:1}42%{transform:translateY(420px);opacity:1}45%{transform:translateY(420px);opacity:0}47%{transform:translateY(-220px);opacity:0}52%{opacity:1}100%{transform:translateY(0);opacity:1}}" +
    "@keyframes gbClear{0%,82%,100%{opacity:0.45}86%,94%{opacity:0.95;fill:#a3215c}}" +
    "@keyframes gbLed{from{opacity:0.45}to{opacity:1}}",
    '<linearGradient id="gbShell" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6e2d6"/><stop offset="1" stop-color="#cecab8"/></linearGradient>' +
    '<pattern id="gbDotsL" width="24" height="24" patternUnits="userSpaceOnUse"><rect x="10" y="10" width="3" height="3" fill="#8b8676" opacity="0.32"/></pattern>' +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gbShell)"/>' +
  '<g class="cdb-flank-lt">' +
    '<circle class="led" cx="42" cy="96" r="8" fill="#d92438"/>' +
    pxStr("BATTERY", 58, 90, 2, "#4f525c") +
    '<path d="M24 62 H260" stroke="#8a1c52" stroke-width="3" opacity="0.55"/>' +
    '<path d="M24 70 H260" stroke="#283578" stroke-width="3" opacity="0.55"/>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<path d="M1340 62 H1576" stroke="#8a1c52" stroke-width="3" opacity="0.55"/>' +
    '<path d="M1340 70 H1576" stroke="#283578" stroke-width="3" opacity="0.55"/>' +
    gbTetrisHud("#dcd8c8", "#5b5a63", "#2d3048", "#8a1c52") +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<rect x="0" y="0" width="280" height="1000" fill="url(#gbDotsL)"/>' +
    '<g class="tet" fill="#a3215c" opacity="0.65">' +
      '<rect x="80" y="170" width="26" height="26" rx="2"/><rect x="108" y="170" width="26" height="26" rx="2"/><rect x="136" y="170" width="26" height="26" rx="2"/><rect x="108" y="198" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet b" fill="#3d3a78" opacity="0.6">' +
      '<rect x="148" y="340" width="26" height="26" rx="2"/><rect x="176" y="340" width="26" height="26" rx="2"/><rect x="176" y="368" width="26" height="26" rx="2"/><rect x="204" y="368" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet c" fill="#4f5b48" opacity="0.58">' +
      '<rect x="52" y="510" width="26" height="26" rx="2"/><rect x="52" y="538" width="26" height="26" rx="2"/><rect x="52" y="566" width="26" height="26" rx="2"/><rect x="52" y="594" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="lineClr" fill="#3d3a78">' +
      '<rect x="52" y="940" width="26" height="26" rx="2"/><rect x="80" y="940" width="26" height="26" rx="2"/><rect x="108" y="940" width="26" height="26" rx="2"/><rect x="136" y="940" width="26" height="26" rx="2"/><rect x="164" y="940" width="26" height="26" rx="2"/><rect x="192" y="940" width="26" height="26" rx="2"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<rect x="1320" y="0" width="280" height="1000" fill="url(#gbDotsL)"/>' +
    '<g class="tet d" fill="#a3215c" opacity="0.65">' +
      '<rect x="1430" y="390" width="26" height="26" rx="2"/><rect x="1430" y="418" width="26" height="26" rx="2"/><rect x="1430" y="446" width="26" height="26" rx="2"/><rect x="1458" y="446" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet e" fill="#3d3a78" opacity="0.6">' +
      '<rect x="1380" y="570" width="26" height="26" rx="2"/><rect x="1408" y="570" width="26" height="26" rx="2"/><rect x="1380" y="598" width="26" height="26" rx="2"/><rect x="1408" y="598" width="26" height="26" rx="2"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gameboyDarkSvg() {
  return openSvg(
    ".tet{animation:gbFall 22s steps(22,jump-none) infinite}" +
    ".tet.b{animation-duration:26s}" +
    ".tet.c{animation-duration:24s}" +
    ".tet.d{animation-duration:25s}" +
    ".tet.e{animation-duration:28s}" +
    ".lineClr{animation:gbClearD 6s steps(2,jump-none) infinite}" +
    ".pulse{animation:gbPulse 6s ease-in-out infinite alternate}" +
    "@keyframes gbFall{0%{transform:translateY(0);opacity:1}42%{transform:translateY(420px);opacity:1}45%{transform:translateY(420px);opacity:0}47%{transform:translateY(-220px);opacity:0}52%{opacity:1}100%{transform:translateY(0);opacity:1}}" +
    "@keyframes gbClearD{0%,82%,100%{opacity:0.42}86%,94%{opacity:0.95;fill:#d0f040}}" +
    "@keyframes gbPulse{from{opacity:0.35}to{opacity:0.8}}",
    '<linearGradient id="gbLcd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#071c07"/><stop offset="0.5" stop-color="#0b280b"/><stop offset="1" stop-color="#051405"/></linearGradient>' +
    '<pattern id="gbDotsD" width="24" height="24" patternUnits="userSpaceOnUse"><rect x="10" y="10" width="3" height="3" fill="#9bbc0f" opacity="0.2"/></pattern>' +
    radGrad("gbGlow", "#9bbc0f", 0.28) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gbLcd)"/>' +
  '<g class="cdb-flank-lt">' +
    '<circle cx="42" cy="96" r="7" fill="#d92438" opacity="0.85"/>' +
    pxStr("BATTERY", 58, 90, 2, "#8bac0f") +
    '<path d="M24 62 H260" stroke="#306230" stroke-width="3" opacity="0.75"/>' +
    '<path d="M24 70 H260" stroke="#8bac0f" stroke-width="2" opacity="0.45"/>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<path d="M1340 62 H1576" stroke="#306230" stroke-width="3" opacity="0.75"/>' +
    gbTetrisHud("#0a230a", "#306230", "#9bbc0f", "#8bac0f") +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<rect x="0" y="0" width="300" height="1000" fill="url(#gbDotsD)"/>' +
    '<ellipse class="pulse" cx="150" cy="200" rx="260" ry="200" fill="url(#gbGlow)"/>' +
    '<g class="tet" fill="#9bbc0f" opacity="0.68">' +
      '<rect x="76" y="170" width="26" height="26" rx="2"/><rect x="104" y="170" width="26" height="26" rx="2"/><rect x="132" y="170" width="26" height="26" rx="2"/><rect x="104" y="198" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet b" fill="#8bac0f" opacity="0.54">' +
      '<rect x="148" y="340" width="26" height="26" rx="2"/><rect x="176" y="340" width="26" height="26" rx="2"/><rect x="176" y="368" width="26" height="26" rx="2"/><rect x="204" y="368" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet c" fill="#9bbc0f" opacity="0.5">' +
      '<rect x="48" y="510" width="26" height="26" rx="2"/><rect x="48" y="538" width="26" height="26" rx="2"/><rect x="48" y="566" width="26" height="26" rx="2"/><rect x="48" y="594" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="lineClr" fill="#8bac0f">' +
      '<rect x="48" y="940" width="26" height="26" rx="2"/><rect x="76" y="940" width="26" height="26" rx="2"/><rect x="104" y="940" width="26" height="26" rx="2"/><rect x="132" y="940" width="26" height="26" rx="2"/><rect x="160" y="940" width="26" height="26" rx="2"/><rect x="188" y="940" width="26" height="26" rx="2"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<rect x="1300" y="0" width="300" height="1000" fill="url(#gbDotsD)"/>' +
    '<ellipse class="pulse" cx="1450" cy="800" rx="260" ry="200" fill="url(#gbGlow)" style="animation-delay:-3s"/>' +
    '<g class="tet d" fill="#9bbc0f" opacity="0.68">' +
      '<rect x="1430" y="390" width="26" height="26" rx="2"/><rect x="1430" y="418" width="26" height="26" rx="2"/><rect x="1430" y="446" width="26" height="26" rx="2"/><rect x="1458" y="446" width="26" height="26" rx="2"/>' +
    '</g>' +
    '<g class="tet e" fill="#8bac0f" opacity="0.54">' +
      '<rect x="1380" y="570" width="26" height="26" rx="2"/><rect x="1408" y="570" width="26" height="26" rx="2"/><rect x="1380" y="598" width="26" height="26" rx="2"/><rect x="1408" y="598" width="26" height="26" rx="2"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function ffBlueWindow(isDark) {
  return '<g transform="translate(32 72)" opacity="' + (isDark ? "0.90" : "0.78") + '">' +
    '<rect x="0" y="0" width="218" height="106" rx="7" fill="url(#ffWinBlue)" stroke="#f8fafc" stroke-width="3"/>' +
    '<rect x="4" y="4" width="210" height="98" rx="4" fill="none" stroke="#93c5fd" stroke-width="1.2" opacity="0.65"/>' +
    '<g class="ffHand">' +
      '<path d="M12 21 H26 L30 18 H34 V24 L26 27 H14 Z" fill="#ffffff" stroke="#09133a" stroke-width="1.4"/>' +
    '</g>' +
    pxStr("MAGIC", 42, 16, 2.5, "#ffffff", "#060c24") +
    pxStr("HP 9999", 18, 42, 2.5, "#4ade80", "#060c24") +
    pxStr("MP 999", 18, 62, 2.5, "#38bdf8", "#060c24") +
    pxStr("ATB", 18, 82, 2, "#fde047", "#060c24") +
    '<rect x="64" y="82" width="132" height="10" rx="3" fill="#060c24" stroke="#93c5fd" stroke-width="1.5"/>' +
    '<rect x="66" y="84" width="104" height="6" rx="2" fill="#facc15"/>' +
  '</g>';
}

function finalFantasyLightSvg() {
  return openSvg(
    ".crystal{animation:ffHover 7s ease-in-out infinite alternate}" +
    ".ring{animation:ffSpin 75s linear infinite}" +
    ".ring.rev{animation-direction:reverse;animation-duration:55s}" +
    ".mote{animation:ffRise 24s linear infinite}" +
    ".ffHand{animation:ffBob 1.1s steps(2,jump-none) infinite alternate}" +
    "@keyframes ffHover{from{transform:translateY(-14px)}to{transform:translateY(14px)}}" +
    "@keyframes ffSpin{to{transform:rotate(360deg)}}" +
    "@keyframes ffBob{from{transform:translateX(0)}to{transform:translateX(5px)}}" +
    "@keyframes ffRise{from{transform:translateY(0);opacity:0}20%{opacity:0.85}80%{opacity:0.45}to{transform:translateY(-900px);opacity:0}}",
    '<linearGradient id="ffParch" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f8f2e2"/><stop offset="0.6" stop-color="#f1e7cf"/><stop offset="1" stop-color="#e5d7b7"/></linearGradient>' +
    '<linearGradient id="ffWinBlue" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2244b8"/><stop offset="1" stop-color="#07113b"/></linearGradient>' +
    '<linearGradient id="ffCryL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#62d2ff"/><stop offset="0.5" stop-color="#2155b8"/><stop offset="1" stop-color="#192e7a"/></linearGradient>' +
    radGrad("ffAetherL", "#2155b8", 0.22) + radGrad("ffGoldL", "#d49b27", 0.28) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#ffParch)"/>' +
  '<g class="cdb-flank-lt">' +
    '<ellipse cx="180" cy="240" rx="340" ry="260" fill="url(#ffGoldL)"/>' +
    ffBlueWindow(false) +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<g class="ring" style="transform-origin:1440px 265px" fill="none" stroke="#b88a28" stroke-width="1.6" stroke-dasharray="10 6" opacity="0.5"><circle cx="1440" cy="265" r="134"/></g>' +
    '<g class="ring rev" style="transform-origin:1440px 265px" fill="none" stroke="#2155b8" stroke-width="1.4" stroke-dasharray="6 8" opacity="0.42"><circle cx="1440" cy="265" r="102"/><polygon points="1440,163 1528,316 1352,316"/></g>' +
    '<g class="crystal" style="transform-origin:1440px 265px" opacity="0.8">' +
      '<polygon points="1440,165 1482,265 1440,365 1398,265" fill="url(#ffCryL)"/>' +
      '<polygon points="1440,165 1482,265 1440,265" fill="#a8eaff" opacity="0.6"/>' +
      '<polygon points="1440,365 1482,265 1440,265" fill="#143278" opacity="0.45"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g class="crystal" style="transform-origin:140px 720px;animation-delay:-3.5s" opacity="0.72">' +
      '<polygon points="140,640 174,720 140,800 106,720" fill="url(#ffCryL)"/>' +
      '<polygon points="140,640 174,720 140,720" fill="#a8eaff" opacity="0.6"/>' +
    '</g>' +
    '<circle class="mote" cx="110" cy="940" r="6" fill="#2155b8" style="animation-delay:-3s"/>' +
    '<circle class="mote" cx="170" cy="960" r="5" fill="#d49b27" style="animation-delay:-11s"/>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<ellipse cx="1440" cy="720" rx="360" ry="280" fill="url(#ffAetherL)"/>' +
    '<circle class="mote" cx="1420" cy="950" r="7" fill="#d49b27" style="animation-delay:-7s"/>' +
    '<circle class="mote" cx="1490" cy="930" r="6" fill="#2155b8" style="animation-delay:-18s"/>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function finalFantasyDarkSvg() {
  return openSvg(
    ".crystal{animation:ffHover 7s ease-in-out infinite alternate}" +
    ".ring{animation:ffSpin 70s linear infinite}" +
    ".ring.rev{animation-direction:reverse;animation-duration:50s}" +
    ".stream{animation:ffWave 32s ease-in-out infinite alternate}" +
    ".mote{animation:ffRise 24s linear infinite}" +
    ".ffHand{animation:ffBob 1.1s steps(2,jump-none) infinite alternate}" +
    "@keyframes ffHover{from{transform:translateY(-16px)}to{transform:translateY(16px)}}" +
    "@keyframes ffSpin{to{transform:rotate(360deg)}}" +
    "@keyframes ffBob{from{transform:translateX(0)}to{transform:translateX(5px)}}" +
    "@keyframes ffWave{from{transform:translateX(-55px) skewX(-6deg)}to{transform:translateX(55px) skewX(6deg)}}" +
    "@keyframes ffRise{from{transform:translateY(0);opacity:0}15%{opacity:0.95}80%{opacity:0.45}to{transform:translateY(-940px);opacity:0}}",
    '<linearGradient id="ffWin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b153c"/><stop offset="0.55" stop-color="#08102b"/><stop offset="1" stop-color="#040817"/></linearGradient>' +
    '<linearGradient id="ffWinBlue" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e40af"/><stop offset="1" stop-color="#071036"/></linearGradient>' +
    '<linearGradient id="ffCryD" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b8f4ff"/><stop offset="0.5" stop-color="#46bdf5"/><stop offset="1" stop-color="#1b56a8"/></linearGradient>' +
    radGrad("ffLife", "#46f5c8", 0.34) + radGrad("ffCrystalGlow", "#46bdf5", 0.4) + radGrad("ffGoldD", "#f0c460", 0.6) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#ffWin)"/>' +
  '<g class="cdb-flank-lt">' + ffBlueWindow(true) + '</g>' +
  '<g class="stream">' +
    '<ellipse cx="220" cy="880" rx="520" ry="180" fill="url(#ffLife)"/>' +
    '<ellipse cx="1380" cy="900" rx="540" ry="190" fill="url(#ffCrystalGlow)"/>' +
    '<path d="M-820 910 C-100 820 1280 980 2420 870" fill="none" stroke="#46f5c8" stroke-width="2.5" opacity="0.35"/>' +
    '<path d="M-820 945 C-80 855 1240 1010 2420 905" fill="none" stroke="#7ee8ff" stroke-width="2" opacity="0.28"/>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<ellipse cx="1440" cy="280" rx="250" ry="250" fill="url(#ffCrystalGlow)"/>' +
    '<g class="ring" style="transform-origin:1440px 280px" fill="none" stroke="#f0c460" stroke-width="1.5" stroke-dasharray="10 6" opacity="0.45"><circle cx="1440" cy="280" r="138"/></g>' +
    '<g class="ring rev" style="transform-origin:1440px 280px" fill="none" stroke="#46f5c8" stroke-width="1.4" stroke-dasharray="6 8" opacity="0.4"><circle cx="1440" cy="280" r="106"/></g>' +
    '<g class="crystal" style="transform-origin:1440px 280px" opacity="0.88">' +
      '<polygon points="1440,170 1484,280 1440,390 1396,280" fill="url(#ffCryD)"/>' +
      '<polygon points="1440,170 1484,280 1440,280" fill="#ffffff" opacity="0.5"/>' +
      '<polygon points="1440,390 1484,280 1440,280" fill="#0d2b68" opacity="0.5"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g class="crystal" style="transform-origin:135px 700px;animation-delay:-3.5s" opacity="0.78">' +
      '<polygon points="135,615 170,700 135,785 100,700" fill="url(#ffCryD)"/>' +
      '<polygon points="135,615 170,700 135,700" fill="#ffffff" opacity="0.5"/>' +
    '</g>' +
    '<circle class="mote" cx="95" cy="960" r="10" fill="url(#ffGoldD)" style="animation-delay:-2s"/>' +
    '<circle class="mote" cx="155" cy="980" r="9" fill="url(#ffLife)" style="animation-delay:-9s"/>' +
    '<circle class="mote" cx="215" cy="970" r="8" fill="url(#ffGoldD)" style="animation-delay:-16s"/>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle class="mote" cx="1395" cy="970" r="11" fill="url(#ffGoldD)" style="animation-delay:-6s"/>' +
    '<circle class="mote" cx="1465" cy="950" r="9" fill="url(#ffLife)" style="animation-delay:-13s"/>' +
    '<circle class="mote" cx="1525" cy="965" r="10" fill="url(#ffLife)" style="animation-delay:-20s"/>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function zeldaHeartsHud(isDark) {
  var rim = isDark ? "#ffffff" : "#253b2c";
  var hearts = "", hx;
  for (var i = 0; i < 6; i++) {
    hx = i * 26;
    if (i < 5) {
      hearts += '<g transform="translate(' + hx + ' 0)">' +
        '<path d="M11 5 C8 0 0 2 0 8 C0 14 11 21 11 21 C11 21 22 14 22 8 C22 2 14 0 11 5 Z" fill="#e11d48" stroke="' + rim + '" stroke-width="1.6"/>' +
        '<rect x="4" y="5" width="3" height="3" fill="#fda4af"/>' +
      '</g>';
    } else {
      hearts += '<g transform="translate(' + hx + ' 0)">' +
        '<path d="M11 5 C8 0 0 2 0 8 C0 14 11 21 11 21 C11 21 22 14 22 8 C22 2 14 0 11 5 Z" fill="#1e293b" stroke="' + rim + '" stroke-width="1.6"/>' +
        '<path d="M11 5 C8 0 0 2 0 8 C0 14 11 21 11 21 Z" fill="#e11d48"/>' +
        '<rect x="4" y="5" width="3" height="3" fill="#fda4af"/>' +
      '</g>';
    }
  }
  return '<g transform="translate(32 68)" opacity="' + (isDark ? "0.92" : "0.78") + '">' +
    hearts +
    '<rect x="0" y="32" width="124" height="14" rx="4" fill="#0f1f14" stroke="' + rim + '" stroke-width="2"/>' +
    '<rect x="3" y="35" width="96" height="8" rx="2" fill="#22c55e"/><rect x="3" y="36" width="96" height="2.5" fill="#86efac"/>' +
    '<g transform="translate(0 54)">' +
      '<polygon points="9,0 17,6 17,18 9,24 1,18 1,6" fill="#10b981" stroke="' + rim + '" stroke-width="1.6"/>' +
      '<polygon points="9,3 14,7 14,17 9,21 5,17 5,7" fill="#6ee7b7" opacity="0.65"/>' +
      pxStr("099", 24, 5, 2.5, isDark ? "#f2f7e7" : "#18281c", isDark ? "#08110b" : "") +
    '</g>' +
  '</g>';
}

function zeldaLightSvg() {
  return openSvg(
    ".tri{animation:zPulse 6s ease-in-out infinite alternate}" +
    ".rays{animation:zSpin 95s linear infinite}" +
    ".fairy{animation:zFairy 14s ease-in-out infinite alternate}" +
    ".fairy.b{animation-duration:19s;animation-direction:alternate-reverse}" +
    ".fwing{animation:zWing 0.35s ease-in-out infinite alternate}" +
    "@keyframes zPulse{from{opacity:0.65;transform:scale(0.96)}to{opacity:0.96;transform:scale(1.05)}}" +
    "@keyframes zSpin{to{transform:rotate(360deg)}}" +
    "@keyframes zFairy{from{transform:translate(-28px,-20px)}to{transform:translate(32px,22px)}}" +
    "@keyframes zWing{from{transform:scaleX(0.75)}to{transform:scaleX(1.18)}}",
    '<linearGradient id="zMeadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f7e7"/><stop offset="0.65" stop-color="#e3edd2"/><stop offset="1" stop-color="#cedfb6"/></linearGradient>' +
    radGrad("zSun", "#f2c231", 0.38) + radGrad("zNaviL", "#2898d8", 0.55) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#zMeadow)"/>' +
  '<g class="cdb-flank-lt">' + zeldaHeartsHud(false) + '</g>' +
  '<g class="cdb-flank-rt">' +
    '<ellipse cx="1440" cy="205" rx="360" ry="260" fill="url(#zSun)"/>' +
    '<g class="rays" style="transform-origin:1440px 205px" stroke="#d4a017" stroke-width="1.5" stroke-dasharray="8 8" fill="none" opacity="0.38"><circle cx="1440" cy="205" r="108"/></g>' +
    '<g class="tri" style="transform-origin:1440px 205px" opacity="0.84">' +
      '<polygon points="1440,132 1478,198 1402,198" fill="#e6b422" stroke="#986c08" stroke-width="2"/>' +
      '<polygon points="1402,198 1440,264 1364,264" fill="#e6b422" stroke="#986c08" stroke-width="2"/>' +
      '<polygon points="1478,198 1516,264 1440,264" fill="#e6b422" stroke="#986c08" stroke-width="2"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<path d="M-240 1000 L-240 860 Q40 800 280 1000 Z" fill="#2d7a3e" opacity="0.4"/>' +
    '<g transform="translate(150 360)">' +
      '<g class="fairy">' +
        '<g class="fwing"><ellipse cx="-14" cy="-8" rx="14" ry="7" transform="rotate(-28 -14 -8)" fill="#ffffff" opacity="0.75"/><ellipse cx="14" cy="-8" rx="14" ry="7" transform="rotate(28 14 -8)" fill="#ffffff" opacity="0.75"/></g>' +
        '<circle cx="0" cy="0" r="28" fill="url(#zNaviL)"/><circle cx="0" cy="0" r="8" fill="#ffffff"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<path d="M1320 1000 Q1560 800 1840 860 L1840 1000 Z" fill="#2d7a3e" opacity="0.4"/>' +
    '<g transform="translate(1430 680)">' +
      '<g class="fairy b">' +
        '<g class="fwing"><ellipse cx="-14" cy="-8" rx="14" ry="7" transform="rotate(-28 -14 -8)" fill="#ffffff" opacity="0.75"/><ellipse cx="14" cy="-8" rx="14" ry="7" transform="rotate(28 14 -8)" fill="#ffffff" opacity="0.75"/></g>' +
        '<circle cx="0" cy="0" r="28" fill="url(#zNaviL)"/><circle cx="0" cy="0" r="8" fill="#ffffff"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function zeldaDarkSvg() {
  return openSvg(
    ".tri{animation:zPulse 6s ease-in-out infinite alternate}" +
    ".rays{animation:zSpin 90s linear infinite}" +
    ".fairy{animation:zFairy 15s ease-in-out infinite alternate}" +
    ".fairy.b{animation-duration:21s;animation-direction:alternate-reverse}" +
    ".fairy.c{animation-duration:18s;animation-delay:-7s}" +
    ".fwing{animation:zWing 0.35s ease-in-out infinite alternate}" +
    ".glint{animation:zGlint 5.5s ease-in-out infinite}" +
    "@keyframes zPulse{from{opacity:0.62;transform:scale(0.95)}to{opacity:0.98;transform:scale(1.05)}}" +
    "@keyframes zSpin{to{transform:rotate(360deg)}}" +
    "@keyframes zFairy{from{transform:translate(-32px,-22px)}to{transform:translate(34px,24px)}}" +
    "@keyframes zWing{from{transform:scaleX(0.72)}to{transform:scaleX(1.2)}}" +
    "@keyframes zGlint{0%,65%,100%{transform:translateY(0);opacity:0}75%{opacity:0.95}90%{transform:translateY(130px);opacity:0}}",
    '<linearGradient id="zGrove" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b160f"/><stop offset="0.6" stop-color="#132419"/><stop offset="1" stop-color="#08110b"/></linearGradient>' +
    radGrad("zTriGlow", "#f0c419", 0.42) + radGrad("zNaviD", "#56d8ff", 0.72) + radGrad("zTatl", "#ffe066", 0.65) + radGrad("zTael", "#c878ff", 0.6) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#zGrove)"/>' +
  '<g class="cdb-flank-lt">' + zeldaHeartsHud(true) + '</g>' +
  '<g class="cdb-flank-rt">' +
    '<ellipse cx="1440" cy="210" rx="320" ry="240" fill="url(#zTriGlow)"/>' +
    '<g class="rays" style="transform-origin:1440px 210px" stroke="#f0c419" stroke-width="1.5" stroke-dasharray="10 7" fill="none" opacity="0.42"><circle cx="1440" cy="210" r="112"/></g>' +
    '<g class="tri" style="transform-origin:1440px 210px" fill="#f0c419" opacity="0.88">' +
      '<polygon points="1440,136 1478,202 1402,202"/>' +
      '<polygon points="1402,202 1440,268 1364,268"/>' +
      '<polygon points="1478,202 1516,268 1440,268"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g opacity="0.72" transform="translate(135 785)">' +
      '<polygon points="-48,160 48,160 72,215 -72,215" fill="#253b2c" stroke="#3f624a" stroke-width="2"/>' +
      '<rect x="-6" y="10" width="12" height="150" fill="#a8c8de"/>' +
      '<rect class="glint" x="-6" y="10" width="12" height="22" fill="#ffffff"/>' +
      '<polygon points="-32,8 32,8 20,24 -20,24" fill="#5268c8" stroke="#f0c419" stroke-width="1.5"/>' +
      '<polygon points="0,10 5,18 0,26 -5,18" fill="#f0c419"/>' +
      '<rect x="-4" y="-36" width="8" height="44" fill="#3b5998"/>' +
      '<circle cx="0" cy="-42" r="8" fill="#f0c419"/>' +
    '</g>' +
    '<g transform="translate(170 310)">' +
      '<g class="fairy">' +
        '<g class="fwing"><ellipse cx="-14" cy="-8" rx="14" ry="7" transform="rotate(-28 -14 -8)" fill="#d8f8ff" opacity="0.7"/><ellipse cx="14" cy="-8" rx="14" ry="7" transform="rotate(28 14 -8)" fill="#d8f8ff" opacity="0.7"/></g>' +
        '<circle cx="0" cy="0" r="34" fill="url(#zNaviD)"/><circle cx="0" cy="0" r="8" fill="#ffffff"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g transform="translate(1450 690)">' +
      '<g class="fairy b">' +
        '<g class="fwing"><ellipse cx="-14" cy="-8" rx="14" ry="7" transform="rotate(-28 -14 -8)" fill="#fff8d0" opacity="0.7"/><ellipse cx="14" cy="-8" rx="14" ry="7" transform="rotate(28 14 -8)" fill="#fff8d0" opacity="0.7"/></g>' +
        '<circle cx="0" cy="0" r="32" fill="url(#zTatl)"/><circle cx="0" cy="0" r="7" fill="#fffbe0"/>' +
      '</g>' +
    '</g>' +
    '<g transform="translate(1360 540)">' +
      '<g class="fairy c">' +
        '<circle cx="0" cy="0" r="26" fill="url(#zTael)"/><circle cx="0" cy="0" r="6" fill="#f6e6ff"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function warcraftUnitFrame(crestBg, isDark) {
  return '<g transform="translate(28 68)" opacity="' + (isDark ? "0.90" : "0.78") + '">' +
    '<rect x="44" y="12" width="160" height="44" rx="8" fill="' + (isDark ? "#140e09" : "#2c2217") + '" stroke="#d49b27" stroke-width="2.5"/>' +
    '<rect x="64" y="18" width="132" height="14" rx="4" fill="#09150b" stroke="#644a14" stroke-width="1.2"/>' +
    '<rect x="66" y="20" width="114" height="10" rx="3" fill="#22c55e"/><rect x="66" y="21" width="114" height="3" fill="#86efac" opacity="0.7"/>' +
    '<rect x="64" y="36" width="132" height="14" rx="4" fill="#081224" stroke="#644a14" stroke-width="1.2"/>' +
    '<rect x="66" y="38" width="102" height="10" rx="3" fill="#3b82f6"/><rect x="66" y="39" width="102" height="3" fill="#93c5fd" opacity="0.7"/>' +
    '<circle cx="34" cy="34" r="30" fill="#8a5a18" stroke="#f0c460" stroke-width="3"/>' +
    '<circle cx="34" cy="34" r="24" fill="' + crestBg + '"/>' +
    '<polygon points="34,15 44,34 34,53 24,34" fill="#f0c460" opacity="0.9"/>' +
    '<path d="M6 18 C-4 28 -4 40 6 50" fill="none" stroke="#f0c460" stroke-width="3" stroke-linecap="round"/>' +
  '</g>';
}
function hearthstoneGem(x, y, isDark) {
  return '<g transform="translate(' + x + ' ' + y + ')" opacity="' + (isDark ? "0.86" : "0.76") + '">' +
    '<ellipse cx="0" cy="0" rx="24" ry="30" fill="#4b5563" stroke="#1f2937" stroke-width="2.5"/>' +
    '<ellipse cx="-3" cy="-3" rx="18" ry="23" fill="#6b7280"/>' +
    '<path d="M0 -13 C10 -13 13 -3 7 3 C2 8 -6 6 -6 -1 C-6 -6 -1 -8 2 -6" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>' +
    '<path d="M0 -13 C10 -13 13 -3 7 3 C2 8 -6 6 -6 -1 C-6 -6 -1 -8 2 -6" fill="none" stroke="#e0f2fe" stroke-width="1.6" stroke-linecap="round"/>' +
  '</g>';
}

function warcraftLightSvg() {
  return openSvg(
    ".rune{animation:wcSpin 85s linear infinite}" +
    ".rune.rev{animation-direction:reverse;animation-duration:60s}" +
    ".glow{animation:wcPulse 7s ease-in-out infinite alternate}" +
    "@keyframes wcSpin{to{transform:rotate(360deg)}}" +
    "@keyframes wcPulse{from{opacity:0.48;transform:scale(0.96)}to{opacity:0.9;transform:scale(1.04)}}",
    '<linearGradient id="wcMap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4ecda"/><stop offset="0.6" stop-color="#eadcc2"/><stop offset="1" stop-color="#dcc8a4"/></linearGradient>' +
    radGrad("wcAlliance", "#1f4aa0", 0.26) + radGrad("wcGold", "#d49b27", 0.32) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#wcMap)"/>' +
  '<g class="cdb-flank-lt">' +
    warcraftUnitFrame("#1f4aa0", false) +
    '<ellipse class="glow" style="transform-origin:160px 305px" cx="160" cy="305" rx="340" ry="240" fill="url(#wcAlliance)"/>' +
    '<g class="rune" style="transform-origin:160px 305px" fill="none" stroke="#1f4aa0" stroke-width="2" opacity="0.48">' +
      '<circle cx="160" cy="305" r="112"/><circle cx="160" cy="305" r="84" stroke-dasharray="12 8"/>' +
      '<polygon points="160,198 194,305 160,412 126,305"/>' +
    '</g>' +
    '<g class="rune rev" style="transform-origin:160px 305px" fill="none" stroke="#d49b27" stroke-width="1.8" opacity="0.45">' +
      '<polygon points="160,225 229,345 91,345"/><polygon points="160,385 229,265 91,265"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' + hearthstoneGem(132, 740, false) + '</g>' +
  '<g class="cdb-flank-r">' +
    '<ellipse class="glow" style="transform-origin:1440px 760px" cx="1440" cy="760" rx="360" ry="280" fill="url(#wcGold)"/>' +
    '<g class="rune rev" style="transform-origin:1440px 760px" fill="none" stroke="#8a5a18" stroke-width="2" opacity="0.48">' +
      '<circle cx="1440" cy="760" r="120"/><circle cx="1440" cy="760" r="90" stroke-dasharray="10 6"/>' +
      '<polygon points="1440,648 1472,760 1440,872 1408,760"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function warcraftDarkSvg() {
  return openSvg(
    ".rune{animation:wcSpin 75s linear infinite}" +
    ".rune.rev{animation-direction:reverse;animation-duration:52s}" +
    ".ember{animation:wcLift 26s linear infinite}" +
    ".hearth{animation:wcPulse 7s ease-in-out infinite alternate}" +
    "@keyframes wcSpin{to{transform:rotate(360deg)}}" +
    "@keyframes wcLift{from{transform:translateY(0);opacity:0}15%{opacity:0.9}80%{opacity:0.45}to{transform:translateY(-950px);opacity:0}}" +
    "@keyframes wcPulse{from{opacity:0.58;transform:scale(0.95)}to{opacity:0.98;transform:scale(1.05)}}",
    '<linearGradient id="wcDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#110c08"/><stop offset="0.6" stop-color="#1c140d"/><stop offset="1" stop-color="#2b1c10"/></linearGradient>' +
    radGrad("wcFel", "#5aa832", 0.36) + radGrad("wcArcane", "#e8b93f", 0.42) + radGrad("wcSpark", "#ffbd4a", 0.78) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#wcDark)"/>' +
  '<g class="cdb-flank-lt">' + warcraftUnitFrame("#991b1b", true) + '</g>' +
  '<g class="cdb-flank-rt">' +
    '<g class="hearth" style="transform-origin:1450px 235px;animation-delay:-3.5s"><ellipse cx="1450" cy="235" rx="420" ry="260" fill="url(#wcFel)"/></g>' +
    '<g class="rune" style="transform-origin:1450px 235px" fill="none" stroke="#5aa832" stroke-width="2" opacity="0.58">' +
      '<circle cx="1450" cy="235" r="118"/><circle cx="1450" cy="235" r="88" stroke-dasharray="14 7"/>' +
      '<polygon points="1450,125 1486,235 1450,345 1414,235"/>' +
    '</g>' +
    '<g class="rune rev" style="transform-origin:1450px 235px" fill="none" stroke="#9be858" stroke-width="1.6" opacity="0.45">' +
      '<polygon points="1450,157 1518,274 1382,274"/><polygon points="1450,313 1518,196 1382,196"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    hearthstoneGem(150, 565, true) +
    '<g class="hearth" style="transform-origin:150px 880px"><ellipse cx="150" cy="880" rx="440" ry="280" fill="url(#wcArcane)"/></g>' +
    '<g class="rune rev" style="transform-origin:150px 780px" fill="none" stroke="#e8b93f" stroke-width="2" opacity="0.58">' +
      '<circle cx="150" cy="780" r="118"/><circle cx="150" cy="780" r="88" stroke-dasharray="14 7"/>' +
      '<path d="M150 740 C180 740 190 780 150 780 C120 780 125 810 150 810" stroke-width="3.5"/>' +
    '</g>' +
    '<circle class="ember" cx="110" cy="960" r="11" fill="url(#wcSpark)" style="animation-delay:-3s"/>' +
    '<circle class="ember" cx="195" cy="980" r="9" fill="url(#wcSpark)" style="animation-delay:-14s"/>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle class="ember" cx="1410" cy="965" r="10" fill="url(#wcFel)" style="animation-delay:-8s"/>' +
    '<circle class="ember" cx="1495" cy="955" r="11" fill="url(#wcFel)" style="animation-delay:-19s"/>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

function dragonballLightSvg() {
  return openSvg(
    ".nimbus{animation:dbFly 26s ease-in-out infinite alternate}" +
    ".ring{animation:dbOrbit 48s linear infinite}" +
    ".orb{animation:dbBob 4.5s ease-in-out infinite alternate}" +
    ".orb.b{animation-delay:-2.2s}" +
    ".radarBlip{animation:dbBlip 1.4s steps(2,end) infinite}" +
    "@keyframes dbFly{from{transform:translateX(-45px) translateY(-8px)}to{transform:translateX(85px) translateY(8px)}}" +
    "@keyframes dbOrbit{to{transform:rotate(360deg)}}" +
    "@keyframes dbBob{from{transform:translateY(-12px)}to{transform:translateY(12px)}}" +
    "@keyframes dbBlip{0%,100%{opacity:1}50%{opacity:0.25}}",
    '<linearGradient id="dbSkyL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e3f0ff"/><stop offset="0.6" stop-color="#f2f8ff"/><stop offset="1" stop-color="#fff4e0"/></linearGradient>' +
    '<radialGradient id="dbBall" cx="0.38" cy="0.35" r="0.65"><stop offset="0" stop-color="#ffe58f"/><stop offset="0.55" stop-color="#f57d0d"/><stop offset="1" stop-color="#b84200"/></radialGradient>' +
    radGrad("dbAuraL", "#ff9d2e", 0.34) + CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#dbSkyL)"/>' +
  '<g class="cdb-flank-lt">' +
    '<g transform="translate(24 62)" opacity="0.56">' +
      '<rect x="0" y="0" width="214" height="44" rx="8" fill="#ffffff" fill-opacity="0.82" stroke="#d97706" stroke-width="2"/>' +
      pxStr("HP", 10, 8, 2, "#15803d", "") +
      '<rect x="44" y="8" width="156" height="10" rx="3" fill="#dcfce7" stroke="#16a34a" stroke-width="1"/>' +
      '<rect x="46" y="10" width="136" height="6" rx="2" fill="#22c55e"/>' +
      pxStr("KI", 10, 25, 2, "#b45309", "") +
      '<rect x="44" y="25" width="156" height="10" rx="3" fill="#fef3c7" stroke="#d97706" stroke-width="1"/>' +
      '<rect x="46" y="27" width="124" height="6" rx="2" fill="#f59e0b"/>' +
    '</g>' +
    '<g transform="translate(0 46)"><g class="nimbus" opacity="0.84">' +
      '<path d="M-20 176 L70 170 L70 184 Z" fill="#ffd93d" opacity="0.65"/>' +
      '<path d="M55 190 L195 190 C220 190 230 154 202 148 C196 122 158 122 148 143 C128 126 96 143 96 166 L55 174 Z" fill="#ffd93d" stroke="#d48800" stroke-width="2"/>' +
    '</g></g>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<ellipse cx="1440" cy="260" rx="340" ry="240" fill="url(#dbAuraL)"/>' +
    '<g class="ring" style="transform-origin:1440px 260px" opacity="0.72">' +
      '<circle cx="1440" cy="162" r="14" fill="url(#dbBall)"/><circle cx="1516" cy="198" r="14" fill="url(#dbBall)"/>' +
      '<circle cx="1535" cy="282" r="14" fill="url(#dbBall)"/><circle cx="1482" cy="348" r="14" fill="url(#dbBall)"/>' +
      '<circle cx="1398" cy="348" r="14" fill="url(#dbBall)"/><circle cx="1345" cy="282" r="14" fill="url(#dbBall)"/>' +
      '<circle cx="1364" cy="198" r="14" fill="url(#dbBall)"/>' +
    '</g>' +
    '<g transform="translate(1440 260)">' +
      '<g class="orb" opacity="0.92">' +
        '<circle cx="0" cy="0" r="38" fill="url(#dbBall)"/>' +
        '<polygon points="-10,-12 -7,-4 1,-4 -5,1 -3,9 -10,4 -17,9 -15,1 -21,-4 -13,-4" fill="#e3242b"/>' +
        '<polygon points="12,-12 15,-4 23,-4 17,1 19,9 12,4 5,9 7,1 1,-4 9,-4" fill="#e3242b"/>' +
        '<polygon points="-10,12 -7,20 1,20 -5,25 -3,33 -10,28 -17,33 -15,25 -21,20 -13,20" fill="#e3242b"/>' +
        '<polygon points="12,12 15,20 23,20 17,25 19,33 12,28 5,33 7,25 1,20 9,20" fill="#e3242b"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g transform="translate(130 740)">' +
      '<g class="orb b" opacity="0.86">' +
        '<circle cx="0" cy="0" r="30" fill="url(#dbBall)"/>' +
        '<polygon points="0,-10 3,-2 11,-2 5,3 7,11 0,6 -7,11 -5,3 -11,-2 -3,-2" fill="#e3242b"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g transform="translate(1458 790)" opacity="0.54">' +
      '<rect x="-14" y="-84" width="28" height="16" rx="4" fill="#94a3b8" stroke="#475569" stroke-width="2"/>' +
      '<rect x="-8" y="-92" width="16" height="10" rx="2" fill="#cbd5e1" stroke="#475569" stroke-width="1.5"/>' +
      '<circle cx="0" cy="0" r="70" fill="#e2e8f0" stroke="#475569" stroke-width="3"/>' +
      '<circle cx="0" cy="0" r="56" fill="#0d4a2e" stroke="#1e293b" stroke-width="2.5"/>' +
      '<path d="M-54 0 H54 M0 -54 V54 M-44 -28 H44 M-44 28 H44 M-28 -44 V44 M28 -44 V44" stroke="#16a34a" stroke-width="1" opacity="0.55"/>' +
      '<polygon points="0,-8 6,6 -6,6" fill="#ffffff"/>' +
      '<circle class="radarBlip" cx="-22" cy="-18" r="4.5" fill="#fbbf24"/>' +
      '<circle class="radarBlip" cx="26" cy="20" r="4.5" fill="#fbbf24" style="animation-delay:-0.5s"/>' +
      '<circle class="radarBlip" cx="18" cy="-30" r="4" fill="#fbbf24" style="animation-delay:-0.9s"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function dragonballDarkSvg() {
  return openSvg(
    ".ki{animation:dbKi 5s ease-in-out infinite alternate}" +
    ".ring{animation:dbOrbit 42s linear infinite}" +
    ".orb{animation:dbBob 5s ease-in-out infinite alternate}" +
    ".orb.b{animation-delay:-2.5s}" +
    ".bolt{animation:dbBolt 2.8s steps(2,jump-none) infinite}" +
    ".spark{animation:dbRise 20s linear infinite}" +
    ".radarBlip{animation:dbBlipD 1.4s steps(2,end) infinite}" +
    "@keyframes dbKi{from{opacity:0.58;transform:scale(0.94)}to{opacity:0.98;transform:scale(1.07)}}" +
    "@keyframes dbOrbit{to{transform:rotate(360deg)}}" +
    "@keyframes dbBob{from{transform:translateY(-14px)}to{transform:translateY(14px)}}" +
    "@keyframes dbBolt{0%,72%,100%{opacity:0}76%,88%{opacity:0.85}}" +
    "@keyframes dbRise{from{transform:translateY(0);opacity:0}15%{opacity:0.95}80%{opacity:0.45}to{transform:translateY(-940px);opacity:0}}" +
    "@keyframes dbBlipD{0%,100%{opacity:1}50%{opacity:0.25}}",
    '<linearGradient id="dbCosmos" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0e18"/><stop offset="0.6" stop-color="#141929"/><stop offset="1" stop-color="#221712"/></linearGradient>' +
    '<radialGradient id="dbBallD" cx="0.38" cy="0.35" r="0.65"><stop offset="0" stop-color="#ffe58f"/><stop offset="0.55" stop-color="#ff8c1a"/><stop offset="1" stop-color="#b84200"/></radialGradient>' +
    radGrad("dbAuraD", "#ff8c1a", 0.46) + radGrad("dbGoldD", "#ffd166", 0.72) + CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#dbCosmos)"/>' +
  '<g class="cdb-flank-lt">' +
    '<g transform="translate(24 62)" opacity="0.88">' +
      '<rect x="0" y="0" width="214" height="44" rx="8" fill="#0d1220" stroke="#ffd166" stroke-width="2"/>' +
      pxStr("HP", 10, 8, 2, "#4ade80", "#05070a") +
      '<rect x="44" y="8" width="156" height="10" rx="3" fill="#0a2618" stroke="#22c55e" stroke-width="1"/>' +
      '<rect x="46" y="10" width="138" height="6" rx="2" fill="#4ade80"/>' +
      pxStr("KI", 10, 25, 2, "#7ef9ff", "#05070a") +
      '<rect x="44" y="25" width="156" height="10" rx="3" fill="#0d2238" stroke="#38bdf8" stroke-width="1"/>' +
      '<rect x="46" y="27" width="144" height="6" rx="2" fill="#ffd166"/>' +
    '</g>' +
    '<g transform="translate(135 280)">' +
      '<g class="orb b" opacity="0.88">' +
        '<circle cx="0" cy="0" r="46" fill="url(#dbAuraD)"/>' +
        '<circle cx="0" cy="0" r="28" fill="url(#dbBallD)"/>' +
        '<polygon points="0,-9 3,-2 10,-2 4,3 6,10 0,5 -6,10 -4,3 -10,-2 -3,-2" fill="#e3242b"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<g class="ring" style="transform-origin:1445px 265px" opacity="0.78">' +
      '<circle cx="1445" cy="163" r="15" fill="url(#dbBallD)"/><circle cx="1524" cy="201" r="15" fill="url(#dbBallD)"/>' +
      '<circle cx="1544" cy="287" r="15" fill="url(#dbBallD)"/><circle cx="1489" cy="357" r="15" fill="url(#dbBallD)"/>' +
      '<circle cx="1401" cy="357" r="15" fill="url(#dbBallD)"/><circle cx="1346" cy="287" r="15" fill="url(#dbBallD)"/>' +
      '<circle cx="1366" cy="201" r="15" fill="url(#dbBallD)"/>' +
    '</g>' +
    '<g transform="translate(1445 265)">' +
      '<g class="orb" opacity="0.94">' +
        '<circle cx="0" cy="0" r="58" fill="url(#dbAuraD)"/>' +
        '<circle cx="0" cy="0" r="38" fill="url(#dbBallD)"/>' +
        '<polygon points="-10,-12 -7,-4 1,-4 -5,1 -3,9 -10,4 -17,9 -15,1 -21,-4 -13,-4" fill="#e3242b"/>' +
        '<polygon points="12,-12 15,-4 23,-4 17,1 19,9 12,4 5,9 7,1 1,-4 9,-4" fill="#e3242b"/>' +
        '<polygon points="-10,12 -7,20 1,20 -5,25 -3,33 -10,28 -17,33 -15,25 -21,20 -13,20" fill="#e3242b"/>' +
        '<polygon points="12,12 15,20 23,20 17,25 19,33 12,28 5,33 7,25 1,20 9,20" fill="#e3242b"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<g class="ki" style="transform-origin:150px 920px"><ellipse cx="150" cy="920" rx="480" ry="320" fill="url(#dbAuraD)"/></g>' +
    '<polyline class="bolt" points="95,860 118,815 102,795 132,740 118,715 145,670" fill="none" stroke="#7ef9ff" stroke-width="2.5"/>' +
    '<circle class="spark" cx="110" cy="960" r="10" fill="url(#dbGoldD)" style="animation-delay:-4s"/>' +
    '<circle class="spark" cx="185" cy="975" r="9" fill="url(#dbGoldD)" style="animation-delay:-11s"/>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g class="ki" style="transform-origin:1450px 920px;animation-delay:-2.5s"><ellipse cx="1450" cy="920" rx="480" ry="320" fill="url(#dbAuraD)"/></g>' +
    '<polyline class="bolt" style="animation-delay:-1.4s" points="1365,850 1340,805 1356,785 1328,735 1344,710 1315,665" fill="none" stroke="#ffd166" stroke-width="2.5"/>' +
    '<circle class="spark" cx="1420" cy="965" r="11" fill="url(#dbGoldD)" style="animation-delay:-7s"/>' +
    '<circle class="spark" cx="1490" cy="970" r="12" fill="url(#dbGoldD)" style="animation-delay:-15s"/>' +
    '<g transform="translate(1458 765)" opacity="0.86">' +
      '<rect x="-14" y="-82" width="28" height="16" rx="4" fill="#94a3b8" stroke="#334155" stroke-width="2"/>' +
      '<rect x="-8" y="-90" width="16" height="10" rx="2" fill="#e2e8f0" stroke="#334155" stroke-width="1.5"/>' +
      '<circle cx="0" cy="0" r="68" fill="#cbd5e1" stroke="#334155" stroke-width="3"/>' +
      '<circle cx="0" cy="0" r="54" fill="#073b22" stroke="#0f172a" stroke-width="2.5"/>' +
      '<path d="M-52 0 H52 M0 -52 V52 M-42 -26 H42 M-42 26 H42 M-26 -42 V42 M26 -42 V42" stroke="#22c55e" stroke-width="1" opacity="0.55"/>' +
      '<polygon points="0,-8 6,6 -6,6" fill="#ffffff"/>' +
      '<circle class="radarBlip" cx="-22" cy="-18" r="4.5" fill="#ffd166"/>' +
      '<circle class="radarBlip" cx="26" cy="20" r="4.5" fill="#ffd166" style="animation-delay:-0.5s"/>' +
      '<circle class="radarBlip" cx="18" cy="-28" r="4" fill="#ffd166" style="animation-delay:-0.9s"/>' +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 8. GTA I - 1997 DMA Design Top-Down 2D Pixel City (Light + Dark)
// =============================================================================
function gtaILightSvg() {
  var cash = pxStr("$34240", 108, 0, 4, "#16a34a", "#05070a", "#86efac") +
    pxStr("x1", 108, 34, 2.5, "#ef4444", "#05070a") +
    pxStr("*5", 138, 34, 2.5, "#22c55e", "#05070a") +
    gtaPixelHearts(4, 174, 36, 20);
  return openSvg(
    '.chaseUp{animation:gta1LoopUp 14s linear infinite}' +
    '.chaseUp.b{animation-duration:18s;animation-delay:-4s}' +
    '.chaseDown{animation:gta1LoopDown 16s linear infinite}' +
    '.chaseDown.b{animation-duration:20s;animation-delay:-7s}' +
    '.sirenR{animation:gta1Blink 0.45s steps(2,end) infinite}' +
    '.sirenB{animation:gta1Blink 0.45s steps(2,end) infinite reverse}' +
    '.wanted{animation:gta1Wanted 1.8s steps(2,end) infinite}' +
    '@keyframes gta1LoopUp{0%{transform:translateY(0);opacity:1}44%{transform:translateY(-640px);opacity:1}46%{transform:translateY(-640px);opacity:0}47%{transform:translateY(680px);opacity:0}51%{transform:translateY(640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta1LoopDown{0%{transform:translateY(0);opacity:1}44%{transform:translateY(640px);opacity:1}46%{transform:translateY(640px);opacity:0}47%{transform:translateY(-680px);opacity:0}51%{transform:translateY(-640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta1Blink{from{opacity:1}to{opacity:0.15}}' +
    '@keyframes gta1Wanted{0%,100%{opacity:1}50%{opacity:0.55}}',
    '<linearGradient id="gta1GroundL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#e8e0cf"/><stop offset="1" stop-color="#d6ccb6"/>' +
    '</linearGradient>' +
    '<pattern id="gta1TileL" width="16" height="16" patternUnits="userSpaceOnUse">' +
      '<rect width="16" height="16" fill="#dfd5c2"/><path d="M16 0H0V16" fill="none" stroke="#c0b49c" stroke-width="1"/>' +
    '</pattern>' +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta1GroundL)"/>' +
  '<g class="cdb-flank-l" shape-rendering="crispEdges" opacity="0.54">' +
    '<rect x="136" y="-450" width="144" height="1550" fill="url(#gta1TileL)"/>' +
    '<rect x="150" y="-450" width="4" height="1550" fill="#ca8a04"/>' +
    '<rect x="262" y="-450" width="4" height="1550" fill="#ca8a04"/>' +
    '<rect x="154" y="-450" width="108" height="1550" fill="#5b6370"/>' +
    '<line x1="208" y1="-420" x2="208" y2="1080" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="22 20"/>' +
    '<rect x="20" y="138" width="116" height="176" fill="#a8957c"/><rect x="28" y="146" width="100" height="160" fill="#bfa98e"/>' +
    '<rect x="42" y="162" width="24" height="24" fill="#8f7b62"/><rect x="86" y="242" width="28" height="28" fill="#8f7b62"/>' +
    '<rect x="20" y="346" width="116" height="222" fill="#929cae"/><rect x="28" y="354" width="100" height="206" fill="#adb7c8"/>' +
    '<rect x="44" y="378" width="68" height="38" fill="#7c8799"/><rect x="44" y="458" width="68" height="38" fill="#7c8799"/>' +
    '<rect x="20" y="606" width="116" height="260" fill="#b48870"/><rect x="28" y="614" width="100" height="244" fill="#c89e86"/>' +
    '<rect x="48" y="650" width="60" height="60" fill="#9c7058"/>' +
    '<g transform="translate(162 290)"><g class="chaseDown">' + gtaTopDownCar("taxi", "down", false) + '</g></g>' +
    '<g transform="translate(216 630)"><g class="chaseUp b">' + gtaTopDownCar("orange", "up", false) + '</g></g>' +
  '</g>' +
  '<g class="cdb-flank-r" shape-rendering="crispEdges" opacity="0.54">' +
    '<rect x="1320" y="-450" width="144" height="1550" fill="url(#gta1TileL)"/>' +
    '<rect x="1334" y="-450" width="4" height="1550" fill="#ca8a04"/>' +
    '<rect x="1446" y="-450" width="4" height="1550" fill="#ca8a04"/>' +
    '<rect x="1338" y="-450" width="108" height="1550" fill="#5b6370"/>' +
    '<line x1="1392" y1="-420" x2="1392" y2="1080" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="22 20"/>' +
    '<rect x="1464" y="138" width="116" height="216" fill="#96a094"/><rect x="1472" y="146" width="100" height="200" fill="#aeb8ac"/>' +
    '<rect x="1488" y="170" width="28" height="28" fill="#798477"/><rect x="1528" y="264" width="28" height="28" fill="#798477"/>' +
    '<rect x="1464" y="388" width="116" height="212" fill="#b09c84"/><rect x="1472" y="396" width="100" height="196" fill="#c6b299"/>' +
    '<rect x="1494" y="424" width="56" height="44" fill="#96826c"/>' +
    '<rect x="1464" y="636" width="116" height="260" fill="#b4aa92"/>' +
    '<rect x="1472" y="644" width="100" height="244" fill="#588550"/>' +
    '<rect x="1480" y="652" width="38" height="54" fill="#6b995e"/><rect x="1526" y="756" width="38" height="64" fill="#467040"/>' +
    '<rect x="1508" y="644" width="18" height="244" fill="#d6ccb6"/>' +
    '<rect x="1484" y="726" width="20" height="20" rx="4" fill="#3a5e34"/><rect x="1532" y="832" width="22" height="22" rx="4" fill="#3a5e34"/>' +
    '<polygon points="1412,718 1424,740 1416,740 1416,756 1408,756 1408,740 1400,740" fill="#a855f7" stroke="#1e1b4b" stroke-width="2"/>' +
    '<g transform="translate(1346 240)"><g class="chaseDown b">' + gtaTopDownCar("blue", "down", false) + '</g></g>' +
    '<g transform="translate(1398 370)"><g class="chaseUp">' + gtaTopDownCar("taxi", "up", false) + '</g></g>' +
    '<g transform="translate(1398 475)"><g class="chaseUp">' + gtaTopDownCar("cop", "up", false) + '</g></g>' +
  '</g>' +
  '<g class="cdb-flank-lt" shape-rendering="crispEdges" opacity="0.72">' +
    '<g transform="translate(28 64)">' +
      '<rect x="0" y="0" width="116" height="50" rx="4" fill="#854d0e"/>' +
      '<rect x="3" y="3" width="110" height="44" rx="3" fill="#facc15"/>' +
      '<rect x="9" y="8" width="98" height="34" fill="#1a2e1f"/>' +
      pxStr("GTA", 22, 16, 3, "#4ade80", "") +
      '<circle class="sirenR" cx="98" cy="14" r="3" fill="#ef4444"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt" shape-rendering="crispEdges" opacity="0.78">' +
    '<g transform="translate(1322 64)">' +
      '<g class="wanted">' + gtaCopHeads(4, 0, 2, 24) + '</g>' +
      cash +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaIDarkSvg() {
  var cash = pxStr("$34240", 108, 0, 4, "#22c55e", "#05070a", "#86efac") +
    pxStr("x1", 108, 34, 2.5, "#ef4444", "#05070a") +
    pxStr("*5", 138, 34, 2.5, "#4ade80", "#05070a") +
    gtaPixelHearts(4, 174, 36, 20);
  return openSvg(
    '.chaseUp{animation:gta1LoopUpD 13s linear infinite}' +
    '.chaseUp.b{animation-duration:17s;animation-delay:-4s}' +
    '.chaseDown{animation:gta1LoopDownD 15s linear infinite}' +
    '.chaseDown.b{animation-duration:19s;animation-delay:-7s}' +
    '.sirenR{animation:gta1BlinkD 0.42s steps(2,end) infinite}' +
    '.sirenB{animation:gta1BlinkD 0.42s steps(2,end) infinite reverse}' +
    '.wanted{animation:gta1WantedD 1.6s steps(2,end) infinite}' +
    '@keyframes gta1LoopUpD{0%{transform:translateY(0);opacity:1}44%{transform:translateY(-640px);opacity:1}46%{transform:translateY(-640px);opacity:0}47%{transform:translateY(680px);opacity:0}51%{transform:translateY(640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta1LoopDownD{0%{transform:translateY(0);opacity:1}44%{transform:translateY(640px);opacity:1}46%{transform:translateY(640px);opacity:0}47%{transform:translateY(-680px);opacity:0}51%{transform:translateY(-640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta1BlinkD{from{opacity:1}to{opacity:0.12}}' +
    '@keyframes gta1WantedD{0%,100%{opacity:1}50%{opacity:0.55}}',
    '<linearGradient id="gta1GroundD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#0d1015"/><stop offset="1" stop-color="#07090c"/>' +
    '</linearGradient>' +
    '<pattern id="gta1TileD" width="16" height="16" patternUnits="userSpaceOnUse">' +
      '<rect width="16" height="16" fill="#232834"/><path d="M16 0H0V16" fill="none" stroke="#181c26" stroke-width="1"/>' +
    '</pattern>' +
    radGrad("gta1SirenR", "#ef4444", 0.36) +
    radGrad("gta1SirenB", "#3b82f6", 0.36) +
    radGrad("gta1Lamp", "#ffab00", 0.22) +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta1GroundD)"/>' +
  '<g class="cdb-flank-l">' +
    '<g shape-rendering="crispEdges" opacity="0.82">' +
      '<rect x="136" y="-450" width="144" height="1550" fill="url(#gta1TileD)"/>' +
      '<rect x="150" y="-450" width="4" height="1550" fill="#a16207"/>' +
      '<rect x="262" y="-450" width="4" height="1550" fill="#a16207"/>' +
      '<rect x="154" y="-450" width="108" height="1550" fill="#161b24"/>' +
      '<line x1="208" y1="-420" x2="208" y2="1080" stroke="#94a3b8" stroke-width="4" stroke-dasharray="22 20" opacity="0.65"/>' +
      '<rect x="20" y="138" width="116" height="176" fill="#171d28"/><rect x="28" y="146" width="100" height="160" fill="#1f2735"/>' +
      '<rect x="40" y="158" width="12" height="12" fill="#ffab00"/><rect x="64" y="158" width="12" height="12" fill="#38bdf8"/><rect x="104" y="250" width="12" height="12" fill="#ffab00"/>' +
      '<rect x="20" y="346" width="116" height="222" fill="#141922"/><rect x="28" y="354" width="100" height="206" fill="#1b222e"/>' +
      '<rect x="44" y="372" width="12" height="12" fill="#ffab00"/><rect x="96" y="424" width="12" height="12" fill="#ffab00"/><rect x="52" y="502" width="12" height="12" fill="#38bdf8"/>' +
      '<rect x="20" y="606" width="116" height="260" fill="#181c24"/><rect x="28" y="614" width="100" height="244" fill="#212732"/>' +
      '<rect x="48" y="636" width="12" height="12" fill="#ffab00"/><rect x="88" y="742" width="12" height="12" fill="#ffab00"/>' +
      '<g transform="translate(162 290)"><g class="chaseDown">' + gtaTopDownCar("taxi", "down", true) + '</g></g>' +
      '<g transform="translate(216 630)"><g class="chaseUp b">' + gtaTopDownCar("orange", "up", true) + '</g></g>' +
    '</g>' +
    '<circle cx="152" cy="220" r="64" fill="url(#gta1Lamp)"/><circle cx="152" cy="540" r="64" fill="url(#gta1Lamp)"/><circle cx="152" cy="840" r="64" fill="url(#gta1Lamp)"/>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g shape-rendering="crispEdges" opacity="0.82">' +
      '<rect x="1320" y="-450" width="144" height="1550" fill="url(#gta1TileD)"/>' +
      '<rect x="1334" y="-450" width="4" height="1550" fill="#a16207"/>' +
      '<rect x="1446" y="-450" width="4" height="1550" fill="#a16207"/>' +
      '<rect x="1338" y="-450" width="108" height="1550" fill="#161b24"/>' +
      '<line x1="1392" y1="-420" x2="1392" y2="1080" stroke="#94a3b8" stroke-width="4" stroke-dasharray="22 20" opacity="0.65"/>' +
      '<rect x="1464" y="138" width="116" height="216" fill="#161b24"/><rect x="1472" y="146" width="100" height="200" fill="#1e2532"/>' +
      '<rect x="1484" y="164" width="12" height="12" fill="#ffab00"/><rect x="1532" y="220" width="12" height="12" fill="#38bdf8"/>' +
      '<rect x="1464" y="388" width="116" height="212" fill="#171c26"/><rect x="1472" y="396" width="100" height="196" fill="#202734"/>' +
      '<rect x="1484" y="422" width="12" height="12" fill="#ffab00"/><rect x="1524" y="512" width="12" height="12" fill="#ffab00"/>' +
      '<rect x="1464" y="636" width="116" height="260" fill="#272c38"/>' +
      '<rect x="1472" y="644" width="100" height="244" fill="#1e3c26"/>' +
      '<rect x="1480" y="652" width="38" height="54" fill="#274e31"/><rect x="1526" y="756" width="38" height="64" fill="#162e1c"/>' +
      '<rect x="1508" y="644" width="18" height="244" fill="#2d3340"/>' +
      '<rect x="1484" y="726" width="20" height="20" rx="4" fill="#152b1b"/><rect x="1532" y="832" width="22" height="22" rx="4" fill="#152b1b"/>' +
      '<polygon points="1412,718 1424,740 1416,740 1416,756 1408,756 1408,740 1400,740" fill="#c084fc" stroke="#090d16" stroke-width="2"/>' +
      '<g transform="translate(1346 240)"><g class="chaseDown b">' + gtaTopDownCar("blue", "down", true) + '</g></g>' +
      '<g transform="translate(1398 370)"><g class="chaseUp">' + gtaTopDownCar("taxi", "up", true) + '</g></g>' +
      '<g transform="translate(1398 475)"><g class="chaseUp">' + gtaTopDownCar("cop", "up", true) + '</g></g>' +
    '</g>' +
    '<circle cx="1448" cy="260" r="64" fill="url(#gta1Lamp)"/><circle cx="1448" cy="580" r="64" fill="url(#gta1Lamp)"/><circle cx="1448" cy="860" r="64" fill="url(#gta1Lamp)"/>' +
  '</g>' +
  '<g class="cdb-flank-lt" shape-rendering="crispEdges" opacity="0.96">' +
    '<g transform="translate(28 64)">' +
      '<rect x="0" y="0" width="116" height="50" rx="4" fill="#854d0e"/>' +
      '<rect x="3" y="3" width="110" height="44" rx="3" fill="#eab308"/>' +
      '<rect x="9" y="8" width="98" height="34" fill="#182a1e"/>' +
      pxStr("GTA", 22, 16, 3, "#4ade80", "") +
      '<circle class="sirenR" cx="98" cy="14" r="3" fill="#ef4444"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt" shape-rendering="crispEdges" opacity="0.96">' +
    '<g transform="translate(1322 64)">' +
      '<g class="wanted">' + gtaCopHeads(4, 0, 2, 24) + '</g>' +
      cash +
    '</g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 9. GTA II - 1999 Anywhere City / Respect Is Everything (Light + Dark)
// =============================================================================
function gta2RespectHud(isDark) {
  var bg = isDark ? "#06080d" : "#475569";
  var empty = isDark ? "#131926" : "#cbd5e1";
  return '<g transform="translate(28 64)">' +
    '<rect x="0" y="0" width="204" height="82" rx="4" fill="' + bg + '"/>' +
    '<rect x="6" y="6" width="22" height="22" rx="2" fill="#1e3a8a"/>' +
    pxStr("¥", 10, 8, 2.5, "#67e8f9", "#05070a") +
    '<rect x="34" y="9" width="162" height="16" fill="' + empty + '"/>' +
    '<rect class="meter" x="36" y="11" width="136" height="12" fill="#2563eb"/>' +
    '<rect x="6" y="31" width="22" height="22" rx="2" fill="#1e293b"/>' +
    pxStr("Z", 10, 34, 2.5, "#facc15", "#05070a") +
    '<rect x="34" y="34" width="162" height="16" fill="' + empty + '"/>' +
    '<rect class="meter" x="36" y="36" width="110" height="12" fill="#94a3b8"/>' +
    '<rect x="6" y="56" width="22" height="22" rx="2" fill="#15803d"/>' +
    '<rect x="9" y="59" width="16" height="16" rx="4" fill="#fef08a"/>' +
    '<rect x="13" y="63" width="2" height="3" fill="#05070a"/><rect x="19" y="63" width="2" height="3" fill="#05070a"/>' +
    '<rect x="13" y="69" width="8" height="2" fill="#05070a"/>' +
    '<rect x="34" y="59" width="162" height="16" fill="' + empty + '"/>' +
    '<rect class="meter" x="36" y="61" width="124" height="12" fill="#22c55e"/>' +
  '</g>';
}

function gta2TopRightHud(isDark) {
  var cash = isDark ? "#22c55e" : "#16a34a";
  return '<g transform="translate(1322 64)">' +
    gtaCopHeads(3, 24, 2, 24) +
    pxStr("$58420", 108, 0, 4, cash, "#05070a", "#86efac") +
    pxStr("x2", 108, 34, 2.5, "#f5b82e", "#05070a") +
    gtaPixelHearts(4, 148, 36, 20) +
    '<rect x="234" y="34" width="14" height="16" rx="3" fill="#38bdf8" stroke="#05070a" stroke-width="2"/>' +
  '</g>';
}

function gtaIILightSvg() {
  return openSvg(
    '.ztype{animation:gta2LoopUp 15s linear infinite}' +
    '.cop2{animation:gta2LoopDown 17s linear infinite}' +
    '.sirenR{animation:gta2Blink 0.45s steps(2,end) infinite}' +
    '.sirenB{animation:gta2Blink 0.45s steps(2,end) infinite reverse}' +
    '.ring{animation:gta2Ring 2.4s steps(4,end) infinite}' +
    '.meter{animation:gta2Meter 4s steps(4,end) infinite alternate}' +
    '@keyframes gta2LoopUp{0%{transform:translateY(0);opacity:1}44%{transform:translateY(-640px);opacity:1}46%{transform:translateY(-640px);opacity:0}47%{transform:translateY(680px);opacity:0}51%{transform:translateY(640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta2LoopDown{0%{transform:translateY(0);opacity:1}44%{transform:translateY(640px);opacity:1}46%{transform:translateY(640px);opacity:0}47%{transform:translateY(-680px);opacity:0}51%{transform:translateY(-640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta2Blink{from{opacity:1}to{opacity:0.15}}' +
    '@keyframes gta2Ring{0%{opacity:0.9;transform:scale(0.8)}100%{opacity:0;transform:scale(1.8)}}' +
    '@keyframes gta2Meter{from{opacity:0.75}to{opacity:1}}',
    '<linearGradient id="gta2SkyL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#eaedf4"/><stop offset="1" stop-color="#d5dbe8"/>' +
    '</linearGradient>' +
    '<pattern id="gta2ScanL" width="8" height="8" patternUnits="userSpaceOnUse">' +
      '<rect width="8" height="2" fill="#1e293b" opacity="0.04"/>' +
    '</pattern>' +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta2SkyL)"/>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta2ScanL)"/>' +
  '<g class="cdb-flank-l" shape-rendering="crispEdges" opacity="0.46">' +
    '<rect x="164" y="-450" width="96" height="1550" fill="#64748b" opacity="0.65"/>' +
    '<line x1="212" y1="-420" x2="212" y2="1080" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="20 20"/>' +
    '<rect x="24" y="180" width="124" height="240" fill="#94a3b8"/><rect x="32" y="188" width="108" height="224" fill="#cbd5e1"/>' +
    '<rect x="24" y="460" width="124" height="260" fill="#94a3b8"/><rect x="32" y="468" width="108" height="244" fill="#bac4d4"/>' +
    '<g transform="translate(148 780)">' +
      '<rect x="-8" y="-8" width="16" height="16" fill="#16a34a"/>' +
      '<rect class="ring" x="-18" y="-18" width="36" height="36" fill="none" stroke="#16a34a" stroke-width="3" style="transform-origin:0 0"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r" shape-rendering="crispEdges" opacity="0.46">' +
    '<rect x="1340" y="-450" width="96" height="1550" fill="#64748b" opacity="0.65"/>' +
    '<line x1="1388" y1="-420" x2="1388" y2="1080" stroke="#e2e8f0" stroke-width="4" stroke-dasharray="20 20"/>' +
    '<rect x="1452" y="160" width="124" height="250" fill="#94a3b8"/><rect x="1460" y="168" width="108" height="234" fill="#cbd5e1"/>' +
    '<rect x="1452" y="450" width="124" height="270" fill="#94a3b8"/><rect x="1460" y="458" width="108" height="254" fill="#bac4d4"/>' +
    '<g transform="translate(1396 460)"><g class="ztype">' +
      '<rect x="0" y="0" width="30" height="58" rx="3" fill="#334155"/><rect x="2" y="4" width="26" height="50" fill="#475569"/>' +
      '<rect x="9" y="24" width="12" height="12" fill="#f5b82e"/><rect x="4" y="14" width="22" height="8" fill="#38bdf8"/>' +
    '</g></g>' +
    '<g transform="translate(1346 310)"><g class="cop2">' + gtaTopDownCar("cop", "down", false) + '</g></g>' +
  '</g>' +
  '<g class="cdb-flank-lt" shape-rendering="crispEdges" opacity="0.72">' + gta2RespectHud(false) + '</g>' +
  '<g class="cdb-flank-rt" shape-rendering="crispEdges" opacity="0.72">' + gta2TopRightHud(false) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaIIDarkSvg() {
  return openSvg(
    '.ztype{animation:gta2LoopUpD 15s linear infinite}' +
    '.cop2{animation:gta2LoopDownD 17s linear infinite}' +
    '.sirenR{animation:gta2BlinkD 0.45s steps(2,end) infinite}' +
    '.sirenB{animation:gta2BlinkD 0.45s steps(2,end) infinite reverse}' +
    '.ring{animation:gta2RingD 2.2s steps(4,end) infinite}' +
    '.meter{animation:gta2MeterD 3.6s steps(4,end) infinite alternate}' +
    '@keyframes gta2LoopUpD{0%{transform:translateY(0);opacity:1}44%{transform:translateY(-640px);opacity:1}46%{transform:translateY(-640px);opacity:0}47%{transform:translateY(680px);opacity:0}51%{transform:translateY(640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta2LoopDownD{0%{transform:translateY(0);opacity:1}44%{transform:translateY(640px);opacity:1}46%{transform:translateY(640px);opacity:0}47%{transform:translateY(-680px);opacity:0}51%{transform:translateY(-640px);opacity:1}100%{transform:translateY(0);opacity:1}}' +
    '@keyframes gta2BlinkD{from{opacity:1}to{opacity:0.12}}' +
    '@keyframes gta2RingD{0%{opacity:1;transform:scale(0.8)}100%{opacity:0;transform:scale(2)}}' +
    '@keyframes gta2MeterD{from{opacity:0.75}to{opacity:1}}',
    '<linearGradient id="gta2SkyD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#0b0f17"/><stop offset="1" stop-color="#05070b"/>' +
    '</linearGradient>' +
    '<pattern id="gta2ScanD" width="8" height="6" patternUnits="userSpaceOnUse">' +
      '<rect width="8" height="2" fill="#000000" opacity="0.32"/>' +
    '</pattern>' +
    radGrad("gta1SirenR", "#ef4444", 0.35) +
    radGrad("gta1SirenB", "#3b82f6", 0.35) +
    radGrad("gta2RedGlow", "#e0353c", 0.28) +
    radGrad("gta2GreenGlow", "#22c55e", 0.28) +
    radGrad("gta2CyanGlow", "#06b6d4", 0.28) +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta2SkyD)"/>' +
  '<g class="cdb-flank-l">' +
    '<circle cx="150" cy="300" r="160" fill="url(#gta2RedGlow)"/>' +
    '<circle cx="150" cy="760" r="140" fill="url(#gta2GreenGlow)"/>' +
    '<g shape-rendering="crispEdges" opacity="0.72">' +
      '<rect x="164" y="-450" width="96" height="1550" fill="#101520"/>' +
      '<line x1="212" y1="-420" x2="212" y2="1080" stroke="#94a3b8" stroke-width="4" stroke-dasharray="20 20" opacity="0.55"/>' +
      '<rect x="24" y="180" width="124" height="240" fill="#131926"/><rect x="32" y="188" width="108" height="224" fill="#1a2233"/>' +
      '<rect x="44" y="208" width="16" height="16" fill="#e0353c"/><rect x="104" y="340" width="16" height="16" fill="#f5b82e"/>' +
      '<rect x="24" y="460" width="124" height="260" fill="#111722"/><rect x="32" y="468" width="108" height="244" fill="#182030"/>' +
      '<rect x="48" y="500" width="16" height="16" fill="#22c55e"/><rect x="100" y="640" width="16" height="16" fill="#22c55e"/>' +
      '<g transform="translate(148 780)">' +
        '<rect x="-8" y="-8" width="16" height="16" fill="#22c55e"/>' +
        '<rect class="ring" x="-20" y="-20" width="40" height="40" fill="none" stroke="#4ade80" stroke-width="3" style="transform-origin:0 0"/>' +
      '</g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle cx="1450" cy="320" r="160" fill="url(#gta2CyanGlow)"/>' +
    '<circle cx="1450" cy="740" r="160" fill="url(#gta2RedGlow)"/>' +
    '<g shape-rendering="crispEdges" opacity="0.72">' +
      '<rect x="1340" y="-450" width="96" height="1550" fill="#101520"/>' +
      '<line x1="1388" y1="-420" x2="1388" y2="1080" stroke="#94a3b8" stroke-width="4" stroke-dasharray="20 20" opacity="0.55"/>' +
      '<rect x="1452" y="160" width="124" height="250" fill="#131926"/><rect x="1460" y="168" width="108" height="234" fill="#1a2233"/>' +
      '<rect x="1480" y="196" width="16" height="16" fill="#06b6d4"/><rect x="1532" y="320" width="16" height="16" fill="#06b6d4"/>' +
      '<rect x="1452" y="450" width="124" height="270" fill="#111722"/><rect x="1460" y="458" width="108" height="254" fill="#182030"/>' +
      '<rect x="1480" y="490" width="16" height="16" fill="#e0353c"/><rect x="1528" y="650" width="16" height="16" fill="#f5b82e"/>' +
      '<g transform="translate(1396 460)"><g class="ztype">' +
        '<polygon points="2,0 -18,-80 48,-80 28,0" fill="#f5b82e" opacity="0.22"/>' +
        '<rect x="0" y="0" width="30" height="58" rx="3" fill="#05070b"/>' +
        '<rect x="2" y="4" width="26" height="50" fill="#1e293b"/>' +
        '<rect x="9" y="24" width="12" height="12" fill="#f5b82e"/>' +
        '<rect x="4" y="14" width="22" height="8" fill="#38bdf8"/>' +
        '<rect x="4" y="0" width="6" height="4" fill="#f5b82e"/><rect x="20" y="0" width="6" height="4" fill="#f5b82e"/>' +
      '</g></g>' +
      '<g transform="translate(1346 310)"><g class="cop2">' + gtaTopDownCar("cop", "down", true) + '</g></g>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-lt" shape-rendering="crispEdges" opacity="0.92">' + gta2RespectHud(true) + '</g>' +
  '<g class="cdb-flank-rt" shape-rendering="crispEdges" opacity="0.92">' + gta2TopRightHud(true) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta2ScanD)"/>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 10. GTA III - 2001 Liberty City 3D Universe Dawn (Light + Dark)
// =============================================================================
function gta3CornerHud(isDark) {
  var cash = isDark ? "#4ade80" : "#16a34a";
  var clk = isDark ? "#93c5fd" : "#1e3a8a";
  var boxBg = isDark ? "#070c0e" : "#dbe6e4";
  var boxStroke = isDark ? "#5ec4b6" : "#1b6b5c";
  var gunFill = isDark ? "#e2e8f0" : "#1e293b";
  var stars = gtaStarRow(3, 6, 114, 60, 24, "#f59e0b", isDark ? "#1f2937" : "#94a3b8", "#05070a");
  return '<g transform="translate(1306 62)">' +
    pxStr("22:15", 128, 2, 2.5, clk, isDark ? "#05070a" : "") +
    pxStr("$00148500", 62, 24, 2.5, cash, "#05070a") +
    '<rect x="114" y="45" width="90" height="8" fill="#05070a"/>' +
    '<rect x="116" y="47" width="66" height="4" fill="#60a5fa"/>' +
    '<rect x="114" y="54" width="90" height="4" fill="#ef4444" opacity="0.85"/>' +
    '<g transform="translate(212 0)">' +
      '<rect x="0" y="0" width="50" height="48" rx="6" fill="' + boxBg + '" stroke="' + boxStroke + '" stroke-width="2"/>' +
      '<path d="M10 18h26v6h-8v14h-6V24h-4l-4 7H9l2-7H8v-6z" fill="' + gunFill + '"/>' +
    '</g>' +
    (isDark ? '<g class="star">' + stars + '</g>' : stars) +
  '</g>';
}

function gtaIIILightSvg() {
  return openSvg(
    '.rain{animation:gta3Rain 3.2s linear infinite}' +
    '.rain.b{animation-delay:-1.6s}' +
    '.sweep{animation:gta3Sweep 8s linear infinite}' +
    '.fog{animation:gta3Fog 28s ease-in-out infinite alternate}' +
    '@keyframes gta3Rain{from{transform:translate(40px,-160px)}to{transform:translate(-60px,1160px)}}' +
    '@keyframes gta3Sweep{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}' +
    '@keyframes gta3Fog{from{transform:translateX(-45px)}to{transform:translateX(45px)}}',
    '<linearGradient id="gta3SkyL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#e5ecea"/><stop offset="0.6" stop-color="#d2ddda"/><stop offset="1" stop-color="#bac8c5"/>' +
    '</linearGradient>' +
    radGrad("gta3TealL", "#1b6b5c", 0.22) +
    radGrad("gta3FogL", "#eef3f2", 0.52) +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta3SkyL)"/>' +
  '<g class="cdb-flank-l">' +
    '<g fill="#7c908d" opacity="0.38">' +
      '<rect x="-120" y="420" width="190" height="600"/><rect x="78" y="340" width="85" height="680"/><rect x="172" y="460" width="68" height="560"/>' +
      '<path d="M250 1010 V380 H282 V1010 Z M240 460 H292 V480 H240 Z M240 620 H292 V640 H240 Z"/>' +
      '<path d="M282 400 Q420 580 520 660" fill="none" stroke="#647a77" stroke-width="5"/>' +
    '</g>' +
    '<g class="fog"><ellipse cx="260" cy="680" rx="340" ry="95" fill="url(#gta3FogL)"/></g>' +
    '<g class="rain" stroke="#52706c" stroke-width="1.5" opacity="0.35">' +
      '<line x1="120" y1="0" x2="96" y2="70"/><line x1="220" y1="220" x2="196" y2="290"/><line x1="90" y1="500" x2="66" y2="570"/>' +
    '</g>' +
    '<g class="rain b" stroke="#52706c" stroke-width="1.5" opacity="0.35">' +
      '<line x1="170" y1="0" x2="146" y2="70"/><line x1="60" y1="260" x2="36" y2="330"/><line x1="210" y1="540" x2="186" y2="610"/>' +
    '</g>' +
    '<g transform="translate(136 864)" opacity="0.52">' +
      '<circle cx="0" cy="0" r="78" fill="#b4c8c4" stroke="#1b6b5c" stroke-width="5"/>' +
      '<path d="M-74 -12 H74 M-18 -74 V74 M32 -68 V68" stroke="#64827e" stroke-width="4" fill="none"/>' +
      '<g class="sweep" style="transform-origin:0 0"><path d="M0 0 L0 -72 A72 72 0 0 1 52 -50 Z" fill="#1b6b5c" opacity="0.28"/></g>' +
      '<circle cx="-26" cy="-22" r="5" fill="#ec1757"/><circle cx="32" cy="18" r="5" fill="#d97706"/>' +
      '<polygon points="0,-8 6,7 -6,7" fill="#102022"/>' +
      '<rect x="-10" y="-87" width="20" height="16" rx="3" fill="#1b6b5c"/>' +
      pxStr("N", -4.5, -83, 1.8, "#ffffff", "") +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g fill="#7c908d" opacity="0.38">' +
      '<rect x="1360" y="440" width="72" height="580"/><rect x="1440" y="320" width="90" height="700"/><rect x="1536" y="410" width="180" height="610"/>' +
    '</g>' +
    '<g class="fog"><ellipse cx="1340" cy="720" rx="340" ry="95" fill="url(#gta3FogL)"/></g>' +
    '<g class="rain" stroke="#52706c" stroke-width="1.5" opacity="0.35">' +
      '<line x1="1420" y1="40" x2="1396" y2="110"/><line x1="1510" y1="330" x2="1486" y2="400"/><line x1="1380" y1="590" x2="1356" y2="660"/>' +
    '</g>' +
    '<g class="rain b" stroke="#52706c" stroke-width="1.5" opacity="0.35">' +
      '<line x1="1470" y1="20" x2="1446" y2="90"/><line x1="1390" y1="310" x2="1366" y2="380"/><line x1="1530" y1="560" x2="1506" y2="630"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt" opacity="0.62">' + gta3CornerHud(false) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaIIIDarkSvg() {
  return openSvg(
    '.rain{animation:gta3RainD 2.8s linear infinite}' +
    '.rain.b{animation-delay:-1.4s}' +
    '.sweep{animation:gta3SweepD 7.5s linear infinite}' +
    '.star{animation:gta3StarD 1.6s ease-in-out infinite alternate}' +
    '@keyframes gta3RainD{from{transform:translate(40px,-160px)}to{transform:translate(-60px,1160px)}}' +
    '@keyframes gta3SweepD{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}' +
    '@keyframes gta3StarD{from{opacity:0.45}to{opacity:1}}',
    '<linearGradient id="gta3SkyD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#0a1113"/><stop offset="0.55" stop-color="#0d171a"/><stop offset="1" stop-color="#05090a"/>' +
    '</linearGradient>' +
    radGrad("gta3AmberD", "#f09436", 0.26) +
    radGrad("gta3TealD", "#5ec4b6", 0.25) +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta3SkyD)"/>' +
  '<g class="cdb-flank-l">' +
    '<circle cx="180" cy="680" r="190" fill="url(#gta3AmberD)"/>' +
    '<g fill="#070c0e" stroke="#1b3136" stroke-width="1">' +
      '<rect x="-120" y="420" width="194" height="600"/><rect x="80" y="330" width="88" height="690"/><rect x="174" y="460" width="68" height="560"/>' +
      '<path d="M252 1010 V360 H286 V1010 Z M240 450 H298 V470 H240 Z M240 610 H298 V630 H240 Z"/>' +
      '<path d="M286 380 Q410 560 510 650" fill="none" stroke="#254247" stroke-width="4"/>' +
    '</g>' +
    '<g class="rain" stroke="#8ab8b4" stroke-width="1.4" opacity="0.28">' +
      '<line x1="110" y1="0" x2="86" y2="80"/><line x1="210" y1="200" x2="186" y2="280"/><line x1="85" y1="480" x2="61" y2="560"/><line x1="240" y1="700" x2="216" y2="780"/>' +
    '</g>' +
    '<g class="rain b" stroke="#8ab8b4" stroke-width="1.4" opacity="0.28">' +
      '<line x1="165" y1="30" x2="141" y2="110"/><line x1="65" y1="280" x2="41" y2="360"/><line x1="200" y1="540" x2="176" y2="620"/><line x1="115" y1="760" x2="91" y2="840"/>' +
    '</g>' +
    '<g transform="translate(136 864)">' +
      '<circle cx="0" cy="0" r="96" fill="url(#gta3TealD)"/>' +
      '<circle cx="0" cy="0" r="78" fill="#070d0f" stroke="#5ec4b6" stroke-width="5"/>' +
      '<path d="M-74 -12 H74 M-18 -74 V74 M32 -68 V68" stroke="#183236" stroke-width="6" fill="none"/>' +
      '<g class="sweep" style="transform-origin:0 0"><path d="M0 0 L0 -72 A72 72 0 0 1 54 -48 Z" fill="#5ec4b6" opacity="0.28"/></g>' +
      '<circle cx="-28" cy="-24" r="5.5" fill="#ec1757"/><circle cx="30" cy="20" r="5.5" fill="#f09436"/>' +
      '<polygon points="0,-9 6,7 -6,7" fill="#ffffff"/>' +
      '<rect x="-10" y="-87" width="20" height="16" rx="3" fill="#070d0f" stroke="#5ec4b6" stroke-width="1.5"/>' +
      pxStr("N", -4.5, -83, 1.8, "#ffffff", "") +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle cx="1430" cy="700" r="190" fill="url(#gta3AmberD)"/>' +
    '<g fill="#070c0e" stroke="#1b3136" stroke-width="1">' +
      '<rect x="1358" y="430" width="74" height="590"/><rect x="1438" y="310" width="92" height="710"/><rect x="1536" y="400" width="180" height="620"/>' +
    '</g>' +
    '<g class="rain" stroke="#8ab8b4" stroke-width="1.4" opacity="0.28">' +
      '<line x1="1410" y1="40" x2="1386" y2="120"/><line x1="1520" y1="320" x2="1496" y2="400"/><line x1="1380" y1="580" x2="1356" y2="660"/><line x1="1490" y1="760" x2="1466" y2="840"/>' +
    '</g>' +
    '<g class="rain b" stroke="#8ab8b4" stroke-width="1.4" opacity="0.28">' +
      '<line x1="1475" y1="20" x2="1451" y2="100"/><line x1="1385" y1="290" x2="1361" y2="370"/><line x1="1510" y1="530" x2="1486" y2="610"/><line x1="1420" y1="790" x2="1396" y2="870"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-rt" opacity="0.90">' + gta3CornerHud(true) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 11. GTA IV - 2008 Liberty City HD Era / Broker Bridge Noir (Light + Dark)
// =============================================================================
function gta4CornerHud(isDark) {
  var cash = isDark ? "#4ade80" : "#15803d";
  var stars = gtaStarRow(3, 6, 0, 28, 22, isDark ? "#f59e0b" : "#d97706", isDark ? "#232936" : "#94a3b8", "#05070a");
  var crestBg = isDark ? "#040301" : "#3a414c";
  var crestStroke = isDark ? "#ffab00" : "#c47d14";
  var crestFace = isDark ? "#ffab00" : "#d99622";
  var crestInk = isDark ? "#040301" : "#181c24";
  return '<g transform="translate(1292 66)">' +
      pxStr("$248,500", 0, 0, 3, cash, "#05070a") +
      stars +
    '</g>' +
    '<g transform="translate(1456 62)"><g class="pulse">' +
      '<rect x="0" y="0" width="88" height="88" rx="16" fill="' + crestBg + '" stroke="' + crestStroke + '" stroke-width="3"/>' +
      '<rect x="5" y="5" width="78" height="78" rx="12" fill="' + crestFace + '"/>' +
      '<path d="M20 18 L13 56 H25 L28 42 H37 C41 42 42 44 41 49 L40 56 H52 L53 47 C54 42 51 39 48 38 C53 36 57 32 58 26 C59 20 53 18 43 18 Z M30 26 H40 C44 26 45 28 44 30 C43 33 41 34 38 34 H28 Z" fill="' + crestInk + '"/>' +
      '<polygon points="62,42 65,52 76,52 67,58 70,69 62,62 53,69 56,58 48,52 59,52" fill="#ffffff" stroke="' + crestInk + '" stroke-width="2"/>' +
    '</g></g>';
}

function gtaIVLightSvg() {
  return openSvg(
    '.bokeh{animation:gta4Drift 24s ease-in-out infinite alternate}' +
    '.bokeh.b{animation-duration:32s;animation-direction:alternate-reverse}' +
    '.pulse{animation:gta4Pulse 5s ease-in-out infinite alternate}' +
    '@keyframes gta4Drift{from{transform:translateX(-28px)}to{transform:translateX(28px)}}' +
    '@keyframes gta4Pulse{from{opacity:0.65}to{opacity:0.95}}',
    '<linearGradient id="gta4SkyL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#eef0f4"/><stop offset="0.6" stop-color="#dde2e9"/><stop offset="1" stop-color="#c6ced8"/>' +
    '</linearGradient>' +
    radGrad("gta4GoldL", "#c47d14", 0.22) +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta4SkyL)"/>' +
  '<g class="cdb-flank-l">' +
    '<g fill="#737d8c" opacity="0.38">' +
      '<rect x="44" y="240" width="68" height="780"/><polygon points="78,140 52,240 104,240"/>' +
      '<rect x="124" y="380" width="76" height="640"/><rect x="210" y="450" width="58" height="570"/>' +
    '</g>' +
    '<g class="bokeh"><circle cx="180" cy="640" r="80" fill="url(#gta4GoldL)"/></g>' +
    '<g transform="translate(136 864)" opacity="0.54"><g class="pulse">' +
      '<circle cx="0" cy="0" r="74" fill="#bcc5d1" stroke="#475569" stroke-width="2"/>' +
      '<path d="M-74 -10 H74 M-12 -74 V74 M34 -68 V68" stroke="#94a3b8" stroke-width="4" fill="none"/>' +
      '<path d="M0 0 L0 -32 L34 -32 L34 -56" fill="none" stroke="#d97706" stroke-width="4"/>' +
      '<path d="M0 -80 A80 80 0 0 0 0 80" fill="none" stroke="#16a34a" stroke-width="5"/>' +
      '<path d="M0 -80 A80 80 0 0 1 0 80" fill="none" stroke="#2563eb" stroke-width="5"/>' +
      '<circle cx="0" cy="0" r="5" fill="#181c24"/>' +
      '<rect x="-10" y="-87" width="20" height="16" rx="3" fill="#181c24"/>' +
      pxStr("N", -4.5, -83, 1.8, "#ffffff", "") +
    '</g></g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g fill="#737d8c" opacity="0.38">' +
      '<path d="M1380 1010 V280 H1510 V1010 H1476 V620 H1414 V1010 Z M1406 340 A38 55 0 0 1 1484 340 V540 H1406 Z"/>' +
    '</g>' +
    '<g stroke="#646e7d" stroke-width="2" opacity="0.35">' +
      '<line x1="1380" y1="300" x2="1180" y2="620"/><line x1="1380" y1="340" x2="1220" y2="620"/><line x1="1380" y1="380" x2="1260" y2="620"/>' +
      '<line x1="1510" y1="300" x2="1600" y2="480"/><line x1="1510" y1="340" x2="1600" y2="540"/>' +
    '</g>' +
    '<g class="bokeh"><circle cx="1420" cy="580" r="95" fill="url(#gta4GoldL)"/></g>' +
  '</g>' +
  '<g class="cdb-flank-rt" opacity="0.58">' + gta4CornerHud(false) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaIVDarkSvg() {
  return openSvg(
    '.bokeh{animation:gta4DriftD 22s ease-in-out infinite alternate}' +
    '.bokeh.b{animation-duration:30s;animation-direction:alternate-reverse}' +
    '.pulse{animation:gta4PulseD 4.5s ease-in-out infinite alternate}' +
    '@keyframes gta4DriftD{from{transform:translateX(-32px)}to{transform:translateX(32px)}}' +
    '@keyframes gta4PulseD{from{opacity:0.72}to{opacity:1}}',
    '<linearGradient id="gta4SkyD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#11141b"/><stop offset="0.6" stop-color="#171b24"/><stop offset="1" stop-color="#080a0e"/>' +
    '</linearGradient>' +
    radGrad("gta4GoldD", "#ffab00", 0.30) +
    radGrad("gta4TailD", "#ef4444", 0.24) +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta4SkyD)"/>' +
  '<g class="cdb-flank-l">' +
    '<g fill="#0a0c10" stroke="#232936" stroke-width="1">' +
      '<rect x="44" y="240" width="68" height="780"/><polygon points="78,140 52,240 104,240"/>' +
      '<rect x="124" y="380" width="76" height="640"/><rect x="210" y="450" width="58" height="570"/>' +
    '</g>' +
    '<g class="bokeh"><circle cx="160" cy="620" r="85" fill="url(#gta4GoldD)"/><circle cx="240" cy="640" r="65" fill="url(#gta4TailD)"/></g>' +
    '<g class="bokeh b"><circle cx="110" cy="650" r="55" fill="url(#gta4GoldD)"/></g>' +
    '<g transform="translate(136 864)">' +
      '<circle cx="0" cy="0" r="74" fill="#0c0f14" stroke="#262c3a" stroke-width="3"/>' +
      '<path d="M-74 -10 H74 M-12 -74 V74 M34 -68 V68" stroke="#1b212d" stroke-width="5" fill="none"/>' +
      '<path d="M0 0 L0 -32 L34 -32 L34 -56" fill="none" stroke="#f59e0b" stroke-width="4"/>' +
      '<path d="M0 -80 A80 80 0 0 0 0 80" fill="none" stroke="#4ade80" stroke-width="5.5"/>' +
      '<path d="M0 -80 A80 80 0 0 1 0 80" fill="none" stroke="#60a5fa" stroke-width="5.5"/>' +
      '<polygon points="0,-8 6,7 -6,7" fill="#ffffff"/>' +
      '<rect x="-10" y="-87" width="20" height="16" rx="3" fill="#0c0f14" stroke="#f59e0b" stroke-width="1.5"/>' +
      pxStr("N", -4.5, -83, 1.8, "#ffffff", "") +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g fill="#0a0c10" stroke="#232936" stroke-width="1">' +
      '<path d="M1380 1010 V280 H1510 V1010 H1476 V620 H1414 V1010 Z"/>' +
    '</g>' +
    '<g stroke="#2e3646" stroke-width="2" opacity="0.6">' +
      '<line x1="1380" y1="300" x2="1180" y2="620"/><line x1="1380" y1="340" x2="1220" y2="620"/><line x1="1380" y1="380" x2="1260" y2="620"/>' +
      '<line x1="1510" y1="300" x2="1600" y2="480"/><line x1="1510" y1="340" x2="1600" y2="540"/>' +
    '</g>' +
    '<g class="bokeh"><circle cx="1360" cy="610" r="95" fill="url(#gta4GoldD)"/><circle cx="1460" cy="625" r="70" fill="url(#gta4TailD)"/></g>' +
    '<g class="bokeh b"><circle cx="1410" cy="590" r="60" fill="url(#gta4GoldD)"/></g>' +
  '</g>' +
  '<g class="cdb-flank-rt" opacity="0.90">' + gta4CornerHud(true) + '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 12. GTA V - 2013 Los Santos Sun & Vinewood Hills (Light + Dark)
// =============================================================================
function gtaVLightSvg() {
  return openSvg(
    '.palm{transform-origin:117px 1000px;animation:gta5Palm 9s ease-in-out infinite alternate}' +
    '.palm.b{transform-origin:1486px 1000px;animation-duration:12s;animation-direction:alternate-reverse}' +
    '.wheel{animation:gta5WheelL 6s ease-in-out infinite alternate}' +
    '@keyframes gta5Palm{from{transform:rotate(-2.5deg)}to{transform:rotate(2.5deg)}}' +
    '@keyframes gta5WheelL{from{opacity:0.32}to{opacity:0.46}}',
    '<linearGradient id="gta5SkyL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#f7f2e4"/><stop offset="0.55" stop-color="#efe4cc"/><stop offset="1" stop-color="#dfd0b0"/>' +
    '</linearGradient>' +
    radGrad("gta5SunL", "#f5a623", 0.25) +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta5SkyL)"/>' +
  '<g class="cdb-flank-rt">' +
    '<circle cx="1420" cy="230" r="240" fill="url(#gta5SunL)"/>' +
    '<g transform="translate(1386 60)" opacity="0.62">' +
      pxStr("$1,420,500", 0, 0, 2.5, "#15803d", "#05070a") +
    '</g>' +
    '<g transform="translate(1380 86)" fill="#d97706" opacity="0.56">' +
      '<polygon points="12,0 15,8 24,8 17,13 19,22 12,17 5,22 7,13 0,8 9,8"/>' +
      '<polygon points="44,0 47,8 56,8 49,13 51,22 44,17 37,22 39,13 32,8 41,8"/>' +
      '<polygon points="76,0 79,8 88,8 81,13 83,22 76,17 69,22 71,13 64,8 73,8"/>' +
      '<polygon points="108,0 111,8 120,8 113,13 115,22 108,17 101,22 103,13 96,8 105,8"/>' +
      '<polygon points="140,0 143,8 152,8 145,13 147,22 140,17 133,22 135,13 128,8 137,8"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<path d="M-240 780 L-120 690 L140 620 L290 710 L420 780 Z" fill="#8fa38c" opacity="0.34"/>' +
    '<g transform="translate(20 618)" opacity="0.58">' +
      '<rect x="6" y="14" width="96" height="6" fill="#64748b"/>' +
      pxStr("VINEWOOD", 0, 0, 2.2, "#f8fafc", "#334155") +
    '</g>' +
    '<g class="palm" fill="#4a6e54" opacity="0.34">' +
      '<path d="M108 1020 Q118 680 136 420 L146 420 Q130 680 124 1020 Z"/>' +
      '<path d="M140 420 Q70 390 36 435 Q85 420 140 430 Z"/>' +
      '<path d="M140 420 Q80 350 48 370 Q95 380 140 420 Z"/>' +
      '<path d="M140 420 Q200 350 236 375 Q185 380 140 420 Z"/>' +
      '<path d="M140 420 Q210 395 244 440 Q190 420 140 430 Z"/>' +
    '</g>' +
    '<g transform="translate(44 820)" opacity="0.54">' +
      '<rect x="0" y="0" width="210" height="132" rx="4" fill="#d2cbb8" stroke="#1f7a3a" stroke-width="2.5"/>' +
      '<path d="M0 48 H210 M74 0 V116 M148 0 V116" stroke="#a8a08c" stroke-width="4"/>' +
      '<path d="M105 58 V48 H148 V18" fill="none" stroke="#9333ea" stroke-width="4"/>' +
      '<polygon points="105,50 112,66 98,66" fill="#ffffff" stroke="#1f2937" stroke-width="1"/>' +
      '<rect x="4" y="118" width="98" height="10" fill="#359a47"/>' +
      '<rect x="106" y="118" width="50" height="10" fill="#3b82f6"/>' +
      '<rect x="160" y="118" width="46" height="10" fill="#d97706"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<path d="M1180 780 L1350 610 L1490 670 L1640 590 L1840 780 Z" fill="#8fa38c" opacity="0.28"/>' +
    '<g class="palm b" fill="#4a6e54" opacity="0.32">' +
      '<path d="M1480 1020 Q1470 690 1452 440 L1462 440 Q1480 690 1492 1020 Z"/>' +
      '<path d="M1456 440 Q1390 410 1354 455 Q1405 440 1456 450 Z"/>' +
      '<path d="M1456 440 Q1400 370 1368 390 Q1415 400 1456 440 Z"/>' +
      '<path d="M1456 440 Q1516 370 1552 395 Q1505 400 1456 440 Z"/>' +
      '<path d="M1456 440 Q1526 415 1560 460 Q1506 440 1456 450 Z"/>' +
    '</g>' +
    '<g transform="translate(1488 888)"><g class="wheel">' +
      '<circle cx="0" cy="0" r="44" fill="#d2cbb8" stroke="#8fa38c" stroke-width="3"/>' +
      '<path d="M0 -38 A38 38 0 0 1 33 19" fill="none" stroke="#359a47" stroke-width="7"/>' +
      '<path d="M33 19 A38 38 0 0 1 -33 19" fill="none" stroke="#d97706" stroke-width="7"/>' +
      '<path d="M-33 19 A38 38 0 0 1 0 -38" fill="none" stroke="#3b82f6" stroke-width="7"/>' +
    '</g></g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaVDarkSvg() {
  return openSvg(
    '.palm{transform-origin:117px 1000px;animation:gta5PalmD 9s ease-in-out infinite alternate}' +
    '.palm.b{transform-origin:1486px 1000px;animation-duration:12s;animation-direction:alternate-reverse}' +
    '.beam{transform-origin:1480px 62px;animation:gta5BeamD 13s ease-in-out infinite alternate}' +
    '.beamL{transform-origin:120px 62px;animation:gta5BeamD 16s ease-in-out infinite alternate-reverse}' +
    '.wheel{animation:gta5WheelD 6s ease-in-out infinite alternate}' +
    '@keyframes gta5PalmD{from{transform:rotate(-2.5deg)}to{transform:rotate(2.5deg)}}' +
    '@keyframes gta5BeamD{from{transform:rotate(-14deg)}to{transform:rotate(12deg)}}' +
    '@keyframes gta5WheelD{from{opacity:0.65}to{opacity:1}}',
    '<linearGradient id="gta5SkyD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#0c1317"/><stop offset="0.65" stop-color="#131f24"/><stop offset="1" stop-color="#1d2822"/>' +
    '</linearGradient>' +
    '<linearGradient id="gta5Cone" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#e0f2fe" stop-opacity="0.24"/><stop offset="1" stop-color="#e0f2fe" stop-opacity="0"/>' +
    '</linearGradient>' +
    radGrad("gta5GreenD", "#4ec962", 0.25) +
    radGrad("gta5GoldD", "#f5a623", 0.22) +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta5SkyD)"/>' +
  '<g class="cdb-flank-lt">' +
    '<polygon class="beamL" points="120,62 -40,820 260,820" fill="url(#gta5Cone)"/>' +
  '</g>' +
  '<g class="cdb-flank-rt">' +
    '<polygon class="beam" points="1480,62 1320,820 1640,820" fill="url(#gta5Cone)"/>' +
    '<g transform="translate(1386 60)" opacity="0.92">' +
      pxStr("$1,420,500", 0, 0, 2.5, "#4ec962", "#05070a") +
    '</g>' +
    '<g transform="translate(1380 86)" fill="#f5a623" opacity="0.9">' +
      '<polygon points="12,0 15,8 24,8 17,13 19,22 12,17 5,22 7,13 0,8 9,8"/>' +
      '<polygon points="44,0 47,8 56,8 49,13 51,22 44,17 37,22 39,13 32,8 41,8"/>' +
      '<polygon points="76,0 79,8 88,8 81,13 83,22 76,17 69,22 71,13 64,8 73,8"/>' +
      '<polygon points="108,0 111,8 120,8 113,13 115,22 108,17 101,22 103,13 96,8 105,8"/>' +
      '<polygon points="140,0 143,8 152,8 145,13 147,22 140,17 133,22 135,13 128,8 137,8"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-l">' +
    '<circle cx="150" cy="850" r="200" fill="url(#gta5GreenD)"/>' +
    '<path d="M-240 780 L-120 690 L140 620 L290 710 L420 780 Z" fill="#09110d"/>' +
    '<g transform="translate(20 618)" opacity="0.88">' +
      '<rect x="6" y="14" width="96" height="6" fill="#334155"/>' +
      pxStr("VINEWOOD", 0, 0, 2.2, "#f8fafc", "#05070a") +
    '</g>' +
    '<g class="palm" fill="#070c09">' +
      '<path d="M108 1020 Q118 680 136 420 L146 420 Q130 680 124 1020 Z"/>' +
      '<path d="M140 420 Q70 390 36 435 Q85 420 140 430 Z"/>' +
      '<path d="M140 420 Q80 350 48 370 Q95 380 140 420 Z"/>' +
      '<path d="M140 420 Q200 350 236 375 Q185 380 140 420 Z"/>' +
      '<path d="M140 420 Q210 395 244 440 Q190 420 140 430 Z"/>' +
    '</g>' +
    '<g transform="translate(44 820)">' +
      '<rect x="0" y="0" width="210" height="132" rx="4" fill="#09100c" stroke="#359a47" stroke-width="2.5"/>' +
      '<path d="M0 48 H210 M74 0 V116 M148 0 V116" stroke="#182a20" stroke-width="5"/>' +
      '<path d="M105 58 V48 H148 V18" fill="none" stroke="#c084fc" stroke-width="4"/>' +
      '<polygon points="105,50 112,66 98,66" fill="#ffffff"/>' +
      '<rect x="4" y="118" width="98" height="10" fill="#4ec962"/>' +
      '<rect x="106" y="118" width="50" height="10" fill="#5db6e5"/>' +
      '<rect x="160" y="118" width="46" height="10" fill="#f5a623"/>' +
    '</g>' +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<circle cx="1450" cy="820" r="220" fill="url(#gta5GoldD)"/>' +
    '<g class="palm b" fill="#070c09">' +
      '<path d="M1480 1020 Q1470 690 1452 440 L1462 440 Q1480 690 1492 1020 Z"/>' +
      '<path d="M1456 440 Q1390 410 1354 455 Q1405 440 1456 450 Z"/>' +
      '<path d="M1456 440 Q1400 370 1368 390 Q1415 400 1456 440 Z"/>' +
      '<path d="M1456 440 Q1516 370 1552 395 Q1505 400 1456 440 Z"/>' +
      '<path d="M1456 440 Q1526 415 1560 460 Q1506 440 1456 450 Z"/>' +
    '</g>' +
    '<g transform="translate(1488 888)"><g class="wheel">' +
      '<circle cx="0" cy="0" r="44" fill="#09100c" stroke="#26382c" stroke-width="3"/>' +
      '<path d="M0 -38 A38 38 0 0 1 33 19" fill="none" stroke="#4ec962" stroke-width="7"/>' +
      '<path d="M33 19 A38 38 0 0 1 -33 19" fill="none" stroke="#f5a623" stroke-width="7"/>' +
      '<path d="M-33 19 A38 38 0 0 1 0 -38" fill="none" stroke="#5db6e5" stroke-width="7"/>' +
    '</g></g>' +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)"/></svg>';
}

// =============================================================================
// 13. GTA VI - Leonida & Vice City Synthwave Sunset (Light + Dark)
// =============================================================================
function gta6Rnd(seed) {
  var s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function gta6Frond(cx, cy, ang, len, wid, droop) {
  var a = ang * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
  var tx = cx + dx * len, ty = cy + dy * len + droop * len;
  var kx = cx + dx * len * 0.55, ky = cy + dy * len * 0.55 - droop * len * 0.4;
  var up = [], dn = [], N = 11, i;
  for (i = 0; i <= N; i++) {
    var t = i / N, u = 1 - t;
    var px = u * u * cx + 2 * u * t * kx + t * t * tx, py = u * u * cy + 2 * u * t * ky + t * t * ty;
    var gx = 2 * u * (kx - cx) + 2 * t * (tx - kx), gy = 2 * u * (ky - cy) + 2 * t * (ty - ky);
    var gl = Math.sqrt(gx * gx + gy * gy) || 1;
    gx /= gl; gy /= gl;
    var nx = gy, ny = -gx;
    if (ny > 0) { nx = -nx; ny = -ny; }
    var w = wid * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * t)), 0.6);
    up.push(Math.round(px + nx * w * 0.3) + " " + Math.round(py + ny * w * 0.3));
    dn.unshift(Math.round(px - nx * w * 0.3) + " " + Math.round(py - ny * w * 0.3));
    if (i > 0 && i < N) {
      up.push(Math.round(px + nx * w * 0.7 - gx * w * 0.12) + " " + Math.round(py + ny * w * 0.7 - gy * w * 0.12 + w * 0.45));
      dn.unshift(Math.round(px - nx * w * 1.25 - gx * w * 0.12) + " " + Math.round(py - ny * w * 1.25 - gy * w * 0.12 + w * 0.7));
    }
  }
  return "M" + up.join(" ") + " " + dn.join(" ") + "Z";
}
var GTA6_FRONDS = [[-176, 1, 0.55], [-154, 1.05, 0.45], [-130, 0.95, 0.32], [-106, 0.75, 0.2], [-84, 0.6, 0.1], [-62, 0.85, 0.22], [-38, 1, 0.34], [-16, 1.05, 0.45], [4, 1, 0.55], [28, 0.8, 0.75], [152, 0.8, 0.75]];
function gta6PalmDef(id, H, lean, seed) {
  var r = gta6Rnd(seed), cx = lean, cy = -H, L = H * 0.42, d = "", i;
  for (i = 0; i < GTA6_FRONDS.length; i++) {
    var f = GTA6_FRONDS[i];
    d += gta6Frond(cx, cy, f[0] + (r() - 0.5) * 10, L * f[1] * (0.9 + r() * 0.2), L * 0.16, f[2]);
  }
  var k = Math.round(lean * 0.12);
  return '<g id="' + id + '"><path d="M-11 0Q' + k + " " + Math.round(-H * 0.55) + " " + (cx - 5) + " " + (cy + 4) + "L" + (cx + 5) + " " + (cy + 4) + "Q" + (k + 18) + " " + Math.round(-H * 0.55) + ' 11 0Z"/>' +
    '<path d="' + d + '"/><circle cx="' + (cx - 6) + '" cy="' + (cy + 10) + '" r="6"/><circle cx="' + (cx + 5) + '" cy="' + (cy + 12) + '" r="6"/></g>';
}
function gta6Palm(id, x, s, flip, sway, fill, extra) {
  return '<g transform="translate(' + x + ' 1000) scale(' + (flip ? -s : s) + " " + s + ')"' + (extra || "") + '><g class="' + sway + '"><use href="#' + id + '" fill="' + fill + '"/></g></g>';
}
function gta6Bush(x, flip) {
  var m = flip ? -1 : 1;
  return '<g fill="#767bbd" transform="translate(' + x + ' 0) scale(' + m + ' 1)">' +
    '<use href="#gta6PalmA" transform="translate(-60 1235) scale(0.62 0.5)"/>' +
    '<use href="#gta6PalmA" transform="translate(60 1215) scale(-0.5 0.46)"/>' +
    '<use href="#gta6PalmA" transform="translate(-40 1290) scale(0.75 0.62)" fill="#8186c6"/>' +
    '<ellipse cx="-20" cy="1018" rx="150" ry="52"/></g>';
}
function gta6Far(x0, x1, base, minH, maxH, minW, maxW, seed, fill) {
  var r = gta6Rnd(seed), x = x0, d = "";
  while (x < x1) {
    var w = Math.round(minW + r() * (maxW - minW)), h = Math.round(minH + r() * (maxH - minH));
    if (r() < 0.12) h = Math.round(h * 1.7);
    d += "M" + x + " " + base + "v-" + h + "h" + w + "v" + h + "z";
    x += w + (r() < 0.25 ? Math.round(r() * 14) : 0);
  }
  return '<path d="' + d + '" fill="' + fill + '"/>';
}
function gta6Towers(list, base, seed, inner) {
  var r = gta6Rnd(seed), body = ["", ""], win = ["", "", ""], blink = "", neon = ["", ""], roof = "", mast = "", lit = 0, i;
  for (i = 0; i < list.length; i++) {
    var b = list[i], x = b[0], w = b[1], top = base - b[2], k = i % 2;
    body[k] += "M" + x + " " + base + "V" + top + "h" + w + "V" + base + "z";
    if (b[3] === 1) body[k] += "M" + (x + Math.round(w * 0.2)) + " " + top + "v-22h" + Math.round(w * 0.6) + "v22z";
    if (b[3] === 2) mast += "M" + (x + Math.round(w / 2) - 1) + " " + top + "v-" + Math.round(b[2] * 0.16) + "h2v" + Math.round(b[2] * 0.16) + "z";
    var ex = inner > 0 ? x + w - 2 : x;
    neon[k] += "M" + ex + " " + (top + 4) + "h2V" + base + "h-2z";
    if (r() < 0.6) roof += "M" + x + " " + (top - 1) + "h" + w + "v2h-" + w + "z";
    for (var wy = top + 10; wy < base - 8; wy += 13) {
      for (var wx = x + 6; wx < x + w - 6; wx += 9) {
        if (r() < 0.17) {
          var q = r(), c = q < 0.62 ? 0 : (q < 0.86 ? 1 : 2), sq = "M" + wx + " " + wy + "h3v5h-3z";
          lit++;
          if (lit % 11 === 0) blink += sq; else win[c] += sq;
        }
      }
    }
  }
  return '<path d="' + body[0] + '" fill="#1f0a34"/><path d="' + body[1] + '" fill="#2e0e43"/>' +
    '<path d="' + mast + '" fill="#2e0e43"/>' +
    '<path d="' + neon[0] + '" fill="#ed9663" opacity="0.7"/><path d="' + neon[1] + '" fill="#e24c86" opacity="0.75"/>' +
    '<path d="' + roof + '" fill="#4bd1d9" opacity="0.7"/>' +
    '<path d="' + win[0] + '" fill="#f4d1c8" opacity="0.8"/><path d="' + win[1] + '" fill="#e14d86"/><path d="' + win[2] + '" fill="#6ecde2"/>' +
    '<path class="gta6Blink" d="' + blink + '" fill="#f4d1c8"/>';
}
function gta6Hotels(list, base, seed, shadeLeft) {
  var r = gta6Rnd(seed), d = ["", ""], sh = "", rows = "", i;
  for (i = 0; i < list.length; i++) {
    var b = list[i], x = b[0], w = b[1], top = base - b[2], sw = Math.round(w * 0.3);
    d[i % 2] += "M" + x + " " + base + "V" + top + "h" + w + "V" + base + "z";
    if (b[3] === 1) d[i % 2] += "M" + (x + 6) + " " + top + "q" + (w / 2 - 6) + " -" + Math.round(w * 0.45) + " " + (w - 12) + " 0zM" + (x + w / 2 - 1) + " " + (top - Math.round(w * 0.45)) + "v-30h2v30z";
    sh += "M" + (shadeLeft ? x : x + w - sw) + " " + base + "V" + top + "h" + sw + "V" + base + "z";
    for (var y = top + 12; y < base - 6; y += 12 + Math.round(r() * 2)) rows += "M" + (x + 5) + " " + y + "h" + (w - 10) + "v2h-" + (w - 10) + "z";
  }
  return '<path d="' + d[0] + '" fill="#fab9a5"/><path d="' + d[1] + '" fill="#f3ba9d"/>' +
    '<path d="' + sh + '" fill="#c79ab8" opacity="0.45"/><path d="' + rows + '" fill="#fff0e6" opacity="0.55"/>';
}
function gta6Stars(n, seed, fill) {
  var r = gta6Rnd(seed), out = ["", "", "", ""], i;
  for (i = 0; i < n; i++) {
    out[i % 4] += '<circle cx="' + Math.round(-500 + r() * 2600) + '" cy="' + Math.round(14 + r() * 470) + '" r="' + (0.7 + Math.round(r() * 8) / 10) + '"/>';
  }
  return '<g fill="' + fill + '" opacity="0.75">' + out[0] + '<g class="gta6Tw">' + out[1] + '</g><g class="gta6Tw b">' + out[2] + '</g><g class="gta6Tw c">' + out[3] + '</g></g>';
}
function gta6Logo(x, y, s, halo) {
  return '<g transform="translate(' + x + " " + y + ") scale(" + s + ')">' + (halo || "") +
    '<use href="#gta6VI" fill="none" stroke="#1e0031" stroke-width="17" stroke-linejoin="round"/>' +
    '<use href="#gta6VI" fill="none" stroke="#4c266c" stroke-width="12" stroke-linejoin="round"/>' +
    '<use href="#gta6VI" fill="none" stroke="#fdfcfd" stroke-width="5" stroke-linejoin="round"/>' +
    '<use href="#gta6VI" fill="url(#gta6LogoG)"/>' +
    '<g clip-path="url(#gta6VIClip)" opacity="0.3"><use href="#gta6PalmA" fill="#38035b" transform="translate(18 100) scale(0.16)"/><use href="#gta6PalmA" fill="#38035b" transform="translate(104 108) scale(-0.15 0.15)"/></g>' +
    '</g>';
}
var GTA6_LOGO_DEFS =
  '<path id="gta6VI" d="M0 0H26L38 40L50 0H76L50 72H26ZM84 0H108V72H84Z"/>' +
  '<clipPath id="gta6VIClip"><use href="#gta6VI"/></clipPath>' +
  '<linearGradient id="gta6LogoG" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#545dc9"/><stop offset="0.09" stop-color="#6b55c6"/><stop offset="0.18" stop-color="#8745bf"/><stop offset="0.27" stop-color="#ae3bbd"/>' +
    '<stop offset="0.36" stop-color="#c642aa"/><stop offset="0.45" stop-color="#db5598"/><stop offset="0.54" stop-color="#ef6b90"/><stop offset="0.63" stop-color="#fa7785"/>' +
    '<stop offset="0.72" stop-color="#fe8073"/><stop offset="0.81" stop-color="#ff8c5f"/><stop offset="0.9" stop-color="#ff9b53"/><stop offset="1" stop-color="#ffb352"/>' +
  '</linearGradient>';
var GTA6_SWAY_CSS =
  '.gta6Sw{transform-origin:0px 0px;animation:gta6Sway 9s ease-in-out infinite alternate}' +
  '.gta6Sw.b{animation-duration:12s;animation-direction:alternate-reverse}' +
  '.gta6Sw.c{animation-duration:10.5s;animation-delay:-4s}' +
  '@keyframes gta6Sway{from{transform:rotate(-1.4deg)}to{transform:rotate(1.4deg)}}';

function gtaVILightSvg() {
  var base = 846;
  return openSvg(
    GTA6_SWAY_CSS +
    '.gta6Plane{animation:gta6Fly 80s linear infinite}' +
    '.gta6Glint{transform-origin:800px 900px;animation:gta6Glint 7s ease-in-out infinite alternate}' +
    '@keyframes gta6Fly{0%{transform:translateX(-160px);opacity:0}8%{opacity:0.7}88%{opacity:0.7}100%{transform:translateX(520px);opacity:0}}' +
    '@keyframes gta6Glint{from{opacity:0.45;transform:scaleX(0.92)}to{opacity:0.8;transform:scaleX(1.06)}}',
    '<linearGradient id="gta6SkyL" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="' + base + '">' +
      '<stop offset="0" stop-color="#e9def0"/><stop offset="0.35" stop-color="#f1e0ed"/><stop offset="0.62" stop-color="#f9e2e9"/>' +
      '<stop offset="0.82" stop-color="#fde3df"/><stop offset="1" stop-color="#feddc8"/>' +
    '</linearGradient>' +
    '<linearGradient id="gta6LagoonL" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#f6d6dc"/><stop offset="0.4" stop-color="#f1d3de"/><stop offset="1" stop-color="#f7dcd3"/>' +
    '</linearGradient>' +
    radGrad("gta6GlowL", "#fc8f92", 0.42) +
    '<linearGradient id="gta6DiscL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff5ea"/><stop offset="1" stop-color="#ffd6bd"/></linearGradient>' +
    radGrad("gta6CoreL", "#ffcaa2", 0.9) +
    '<clipPath id="gta6AboveL"><rect x="-800" y="0" width="3200" height="' + base + '"/></clipPath>' +
    '<clipPath id="gta6BelowL"><rect x="-800" y="' + base + '" width="3200" height="200"/></clipPath>' +
    gta6PalmDef("gta6PalmA", 520, 70, 7) +
    GTA6_LOGO_DEFS +
    CALM_LIGHT
  ) +
  '<rect x="-800" width="3200" height="1000" fill="url(#gta6SkyL)"/>' +
  '<g clip-path="url(#gta6AboveL)"><g class="cdb-pane-c">' +
    '<circle cx="800" cy="720" r="330" fill="url(#gta6GlowL)"/>' +
    '<circle cx="800" cy="720" r="120" fill="url(#gta6CoreL)" opacity="0.7"/>' +
    '<circle cx="800" cy="720" r="62" fill="url(#gta6DiscL)" opacity="0.94"/>' +
  '</g></g>' +
  gta6Far(-800, 2400, base, 8, 34, 22, 64, 41, "#eecbd3") +
  '<rect x="-800" y="' + base + '" width="3200" height="160" fill="url(#gta6LagoonL)"/>' +
  '<path d="M-800 ' + (base + 18) + 'h3200v2h-3200zM-800 ' + (base + 52) + 'h3200v2h-3200zM-800 ' + (base + 98) + 'h3200v3h-3200z" fill="#fff4ee" opacity="0.6"/>' +
  '<g clip-path="url(#gta6BelowL)"><g class="cdb-pane-c"><g class="gta6Glint">' +
    '<path d="M700 854h200v4h-200zM722 868h156v4h-156zM744 884h112v3h-112zM768 900h64v3h-64z" fill="#ffcaa2"/>' +
  '</g></g></g>' +
  '<g class="cdb-flank-lt"><g class="gta6Plane"><path transform="translate(386 0) scale(-1 1)" d="M160 150l30 -2l6 -12h5l-2 13l16 -1l5 -6h4l-2 8l2 8h-4l-5 -6l-16 -1l2 13h-5l-6 -12l-30 -2z" fill="#a17caa"/></g></g>' +
  '<g class="cdb-flank-rt">' + gta6Logo(1446, 42, 0.86, '<rect x="-26" y="-18" width="160" height="108" rx="44" fill="#fff6f0" opacity="0.35"/>') + '</g>' +
  '<g class="cdb-flank-l">' +
    '<g clip-path="url(#gta6AboveL)">' + gta6Hotels([[400, 64, 150, 0], [180, 120, 340, 0], [300, 92, 250, 1], [470, 54, 96, 0]], base, 5, true) + '</g>' +
    '<path d="M44 1000V250h6V1000z" fill="#b48cb4" opacity="0.6"/><path d="M26 262h42v4h-42z" fill="#b48cb4" opacity="0.6"/>' +
    '<path d="M30 264Q300 350 700 300M66 264Q340 380 760 342M30 264Q240 420 520 470" fill="none" stroke="#a681ad" stroke-width="1.4" opacity="0.45"/>' +
    gta6Palm("gta6PalmA", 470, 0.36, false, "gta6Sw c", "#cd81a7") +
    gta6Palm("gta6PalmA", 540, 0.3, true, "gta6Sw", "#cd81a7") +
    gta6Palm("gta6PalmA", 300, 0.68, true, "gta6Sw b", "#9c5d92") +
    gta6Palm("gta6PalmA", 110, 1.02, false, "gta6Sw", "#9f6ea6") +
    gta6Bush(70, 0) +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g clip-path="url(#gta6AboveL)">' + gta6Hotels([[1090, 60, 120, 0], [1310, 110, 300, 0], [1200, 86, 210, 1], [1430, 80, 380, 0]], base, 9, false) + '</g>' +
    gta6Palm("gta6PalmA", 1150, 0.34, false, "gta6Sw b", "#cd81a7") +
    gta6Palm("gta6PalmA", 1240, 0.42, true, "gta6Sw c", "#cd81a7") +
    gta6Palm("gta6PalmA", 1320, 0.66, false, "gta6Sw c", "#9c5d92") +
    gta6Palm("gta6PalmA", 1500, 0.98, true, "gta6Sw b", "#9f6ea6") +
    gta6Bush(1530, 1) +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmL)"/></svg>';
}

function gtaVIDarkSvg() {
  var base = 820, stripes = "", bars = "", i;
  var sy = [[716, 3], [740, 4], [762, 6], [782, 8], [801, 10]];
  for (i = 0; i < sy.length; i++) stripes += "M560 " + sy[i][0] + "h480v" + sy[i][1] + "h-480z";
  var bc = ["#fba4ba", "#e291ab", "#da7891", "#be6e99"], br = gta6Rnd(23), bk = ["", "", ""];
  for (i = 0; i < 13; i++) {
    var bw = Math.round(250 * (1 - i * 0.065) * (0.75 + br() * 0.3)), bx = 800 - Math.round(bw / 2) + Math.round((br() - 0.5) * 30);
    bk[i % 3] += '<rect x="' + bx + '" y="' + (base + 6 + i * 10) + '" width="' + bw + '" height="' + (i < 5 ? 3 : 2) + '" fill="' + bc[i % 4] + '"/>';
  }
  bars = '<g class="gta6Shim">' + bk[0] + '</g><g class="gta6Shim b">' + bk[1] + '</g><g class="gta6Shim c">' + bk[2] + '</g>';
  return openSvg(
    GTA6_SWAY_CSS +
    '.gta6Tw{animation:gta6Tw 5s ease-in-out infinite alternate}.gta6Tw.b{animation-duration:7s;animation-delay:-2s}.gta6Tw.c{animation-duration:9s;animation-delay:-5s}' +
    '.gta6Blink{animation:gta6Blink 11s steps(1) infinite}' +
    '.gta6Stripe{animation:gta6Stripe 16s ease-in-out infinite alternate}' +
    '.gta6Shim{transform-origin:800px 880px;animation:gta6Shim 4.5s ease-in-out infinite alternate}.gta6Shim.b{animation-duration:6s;animation-delay:-2s}.gta6Shim.c{animation-duration:5.2s;animation-delay:-3.5s}' +
    '.gta6Ripple{animation:gta6Ripple 14s ease-in-out infinite alternate}' +
    '@keyframes gta6Tw{from{opacity:0.15}to{opacity:1}}' +
    '@keyframes gta6Blink{0%{opacity:1}40%{opacity:0.15}55%{opacity:1}80%{opacity:0.3}}' +
    '@keyframes gta6Stripe{from{transform:translateY(-3px)}to{transform:translateY(4px)}}' +
    '@keyframes gta6Shim{from{opacity:0.5;transform:scaleX(0.9)}to{opacity:0.95;transform:scaleX(1.08)}}' +
    '@keyframes gta6Ripple{from{transform:translateX(-24px)}to{transform:translateX(24px)}}',
    '<linearGradient id="gta6SkyD" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="' + base + '">' +
      '<stop offset="0" stop-color="#1a0530"/><stop offset="0.42" stop-color="#2d0c4c"/><stop offset="0.64" stop-color="#49105e"/>' +
      '<stop offset="0.77" stop-color="#6e1968"/><stop offset="0.85" stop-color="#952179"/><stop offset="0.905" stop-color="#bf3478"/>' +
      '<stop offset="0.945" stop-color="#e94776"/><stop offset="0.97" stop-color="#ed5f6c"/><stop offset="0.988" stop-color="#ec7867"/><stop offset="1" stop-color="#ec935e"/>' +
    '</linearGradient>' +
    '<linearGradient id="gta6WaterD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#280b3e"/><stop offset="0.45" stop-color="#17082d"/><stop offset="1" stop-color="#09061b"/>' +
    '</linearGradient>' +
    '<linearGradient id="gta6HazeD" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#bf3478" stop-opacity="0.38"/><stop offset="1" stop-color="#bf3478" stop-opacity="0"/>' +
    '</linearGradient>' +
    '<linearGradient id="gta6SunD" gradientUnits="userSpaceOnUse" x1="0" y1="638" x2="0" y2="' + base + '">' +
      '<stop offset="0" stop-color="#fff1d2"/><stop offset="0.22" stop-color="#fee8cb"/><stop offset="0.42" stop-color="#ffd8c7"/><stop offset="0.6" stop-color="#ffc8c6"/>' +
      '<stop offset="0.78" stop-color="#ffbace"/><stop offset="1" stop-color="#f26294"/>' +
    '</linearGradient>' +
    radGrad("gta6GlowD", "#f26294", 0.48) +
    '<mask id="gta6SunMask" maskUnits="userSpaceOnUse" x="500" y="560" width="600" height="300"><rect x="500" y="560" width="600" height="300" fill="#fff"/>' +
      '<path class="gta6Stripe" d="' + stripes + '" fill="#000"/></mask>' +
    '<mask id="gta6CalmMask" maskUnits="userSpaceOnUse" x="-800" y="0" width="3200" height="1000"><rect x="-800" width="3200" height="1000" fill="#fff"/><g class="cdb-pane-c"><circle cx="800" cy="852" r="214" fill="#888"/></g><rect x="-800" y="' + base + '" width="3200" height="200" fill="#fff"/></mask>' +
    '<clipPath id="gta6AboveD"><rect x="-800" y="0" width="3200" height="' + base + '"/></clipPath>' +
    '<clipPath id="gta6BelowD"><rect x="-800" y="' + base + '" width="3200" height="200"/></clipPath>' +
    gta6PalmDef("gta6PalmA", 520, 70, 7) +
    GTA6_LOGO_DEFS +
    CALM_DARK
  ) +
  '<rect x="-800" width="3200" height="' + base + '" fill="url(#gta6SkyD)"/>' +
  gta6Stars(56, 3, "#fde8f0") +
  '<g clip-path="url(#gta6AboveD)"><g class="cdb-pane-c">' +
    '<circle cx="800" cy="790" r="440" fill="url(#gta6GlowD)"/>' +
    '<circle cx="800" cy="852" r="214" fill="url(#gta6SunD)" mask="url(#gta6SunMask)"/>' +
  '</g></g>' +
  gta6Far(-800, 2400, base, 10, 34, 18, 52, 11, "#3d1051") +
  gta6Far(-780, 2400, base, 6, 22, 30, 80, 29, "#2e0e43") +
  '<rect x="-800" y="' + base + '" width="3200" height="180" fill="url(#gta6WaterD)"/>' +
  '<rect x="-800" y="' + base + '" width="3200" height="46" fill="url(#gta6HazeD)"/>' +
  '<g class="gta6Ripple" opacity="0.5"><path d="M-800 846h3200v1h-3200zM-760 872h3200v1h-3200zM-820 905h3200v2h-3200zM-780 948h3200v2h-3200z" fill="#6e1968"/></g>' +
  '<g clip-path="url(#gta6BelowD)"><g class="cdb-pane-c">' + bars + '</g></g>' +
  '<g class="cdb-flank-rt">' + gta6Logo(1446, 42, 0.86) + '</g>' +
  '<g class="cdb-flank-l">' +
    '<g clip-path="url(#gta6AboveD)">' + gta6Towers([[470, 58, 70, 0], [404, 70, 112, 2], [330, 78, 160, 0], [262, 72, 214, 1], [176, 92, 270, 0], [92, 88, 340, 2], [0, 96, 410, 1]], base, 13, 1) + '</g>' +
    gta6Palm("gta6PalmA", 430, 0.5, true, "gta6Sw c", "#170726") +
    gta6Palm("gta6PalmA", 250, 0.72, true, "gta6Sw b", "#130522") +
    gta6Palm("gta6PalmA", 80, 1.02, false, "gta6Sw", "#0e031a") +
  '</g>' +
  '<g class="cdb-flank-r">' +
    '<g clip-path="url(#gta6AboveD)">' + gta6Towers([[1074, 56, 64, 0], [1126, 74, 104, 1], [1196, 80, 150, 2], [1272, 70, 206, 0], [1338, 96, 262, 1], [1430, 82, 330, 2], [1508, 92, 420, 0]], base, 31, -1) + '</g>' +
    gta6Palm("gta6PalmA", 1180, 0.48, false, "gta6Sw b", "#170726") +
    gta6Palm("gta6PalmA", 1360, 0.7, false, "gta6Sw c", "#130522") +
    gta6Palm("gta6PalmA", 1525, 0.98, true, "gta6Sw", "#0e031a") +
  '</g>' +
  '<rect x="-800" width="3200" height="1000" fill="url(#calmD)" mask="url(#gta6CalmMask)"/></svg>';
}

var ARK_HANGAR_IMG = "data:image/jpeg;base64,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";
function arkHangarSvg(isLight) {
  var bg = isLight ? "#f1f1f1" : "#0d0d0d";
  var veilO = isLight ? "0.4" : "0.2";
  var vgO = isLight ? ".3" : ".5";
  var lamp = isLight ? "#008577" : "#5fe0cf";
  var ht = isLight ? "#000" : "#fff";
  var htO = isLight ? ".05" : ".07";
  var hz = isLight ? "#d4a800" : "#e6c02a";
  var fg = isLight ? "#222" : "#f2f2f2";
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" font-family="sans-serif">' +
    '<style></style><defs>' +
    '<linearGradient id="ak-col" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="' + bg + '" stop-opacity="0.2"/>' +
    '<stop offset=".5" stop-color="' + bg + '" stop-opacity="0.2"/>' +
    '<stop offset=".8" stop-color="' + bg + '" stop-opacity="0"/></linearGradient>' +
    '<radialGradient id="ak-vg" cx=".5" cy=".5" r=".75">' +
    '<stop offset=".55" stop-color="#000" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#000" stop-opacity="' + vgO + '"/></radialGradient>' +
    '<radialGradient id="ak-lamp">' +
    '<stop offset="0" stop-color="' + lamp + '" stop-opacity=".8"/>' +
    '<stop offset=".25" stop-color="' + lamp + '" stop-opacity=".28"/>' +
    '<stop offset="1" stop-color="' + lamp + '" stop-opacity="0"/></radialGradient>' +
    '<pattern id="ak-ht" width="5" height="5" patternUnits="userSpaceOnUse">' +
    '<circle cx="2.5" cy="2.5" r=".9" fill="' + ht + '" opacity="' + htO + '"/></pattern>' +
    '<pattern id="ak-hz" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">' +
    '<rect width="16" height="16" fill="#1c1c1c"/>' +
    '<rect width="8" height="16" fill="' + hz + '"/></pattern>' +
    '</defs>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="' + bg + '"/>' +
    '<image href="' + ARK_HANGAR_IMG + '" x="-400" y="0" width="2400" height="1000" preserveAspectRatio="xMaxYMid slice"/>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="' + bg + '" opacity="' + veilO + '"/>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="url(#ak-col)"/>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="url(#ak-ht)"/>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="url(#ak-vg)"/>' +
    '<circle cx="456" cy="510" r="46" fill="url(#ak-lamp)"/>' +
    '<circle cx="748" cy="242" r="40" fill="url(#ak-lamp)"/>' +
    '<circle cx="420" cy="227" r="34" fill="url(#ak-lamp)"/>' +
    '<circle cx="101" cy="500" r="40" fill="url(#ak-lamp)"/>' +
    '<circle cx="746" cy="342" r="30" fill="url(#ak-lamp)"/>' +
    '<g class="cdb-flank-l">' +
    '<g fill="none" stroke="' + fg + '" stroke-width="2" opacity=".7">' +
    '<path d="M426 459v-9h9"/><path d="M486 459v-9h-9"/><path d="M426 501v9h9"/><path d="M486 501v9h-9"/>' +
    '</g></g>' +
    '<g class="cdb-flank-lt">' +
    '<g opacity=".92">' +
    '<rect x="26" y="22" width="76" height="32" fill="#333333"/>' +
    '<rect x="104" y="22" width="112" height="32" fill="#333333"/>' +
    '<path d="M72 31l-9 7l9 7" fill="none" stroke="' + fg + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<g fill="none" stroke="#9a9a9a" stroke-width=".8">' +
    '<path d="M160 24l17 10v18l-17 10l-17 -10v-18z" transform="translate(0 -4) scale(1 .78) translate(0 8)"/>' +
    '<path d="M143 31l34 14M177 31l-34 14M160 22v32M143 38h34" opacity=".7"/>' +
    '</g>' +
    '<path d="M160 31l-8 7v7h5v-4h6v4h5v-7z" fill="' + fg + '"/>' +
    '</g>' +
    '<g>' +
    '<rect x="26" y="62" width="112" height="17" fill="#565656"/>' +
    '<text x="34" y="74" font-size="9.5" letter-spacing="1.6" fill="#fff">RHODES ISLAND</text>' +
    '<rect x="144" y="62" width="64" height="17" fill="' + hz + '"/>' +
    '<text x="152" y="74" font-size="9.5" font-weight="700" letter-spacing="1.4" fill="#111">STANDBY</text>' +
    '</g>' +
    '<text x="28" y="98" font-size="9" letter-spacing="2" fill="' + fg + '" opacity=".6">DOCK-07 · LANDSHIP BAY</text>' +
    '</g>' +
    '<g class="cdb-flank-rt">' +
    '<path d="M1462 52l20 11.5v23l-20 11.5l-20 -11.5v-23z" transform="translate(0 -23)" fill="none" stroke="#4599be" stroke-width="2.2"/>' +
    '<path d="M1462 52l10 6v12l-10 6l-10 -6v-12z" transform="translate(0 -12)" fill="#4599be" opacity=".85"/>' +
    '<text x="1494" y="66" font-size="40" font-weight="300" fill="' + fg + '" opacity=".92">07</text>' +
    '<text x="1546" y="66" font-size="17" fill="' + fg + '" opacity=".6">/12</text>' +
    '</g>' +
    '<g class="cdb-flank-r">' +
    '<g fill="none" stroke="' + fg + '" stroke-width="2" opacity=".45">' +
    '<path d="M1545 860h30v60h-30"/>' +
    '</g></g>' +
    '<rect x="-800" y="990" width="3200" height="10" fill="url(#ak-hz)" opacity=".9"/>' +
    '</svg>';
}
function arkHangarLightSvg() { return arkHangarSvg(true); }
function arkHangarDarkSvg() { return arkHangarSvg(false); }

var GAMING_SCENES = [
  {
    id: "mario",
    title: "Mushroom Kingdom",
    blurb: "Overworld clouds, warp pipes, and bobbing question blocks by day; Bowser's castle embers by night.",
    window: "both",
    category: "gaming",
    glass: { blur: 14, tint: "#24140e", lightTint: "#d8ecff", opacity: 0.42 },
    lightScene: marioLightSvg,
    darkScene: marioDarkSvg
  },
  {
    id: "playstation",
    title: "DualShock Waves",
    blurb: "Floating triangle, circle, cross, and square glyphs over liquid ribbon waves and midnight monoliths.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#141824", lightTint: "#e5e8f0", opacity: 0.42 },
    lightScene: playstationLightSvg,
    darkScene: playstationDarkSvg
  },
  {
    id: "gameboy",
    title: "Dot Matrix Grid",
    blurb: "Falling tetrominoes over a DMG dot-matrix pocket shell in light mode and classic pea-soup LCD in dark mode.",
    window: "both",
    category: "gaming",
    glass: { blur: 12, tint: "#0a220a", lightTint: "#dcd8ce", opacity: 0.44 },
    lightScene: gameboyLightSvg,
    darkScene: gameboyDarkSvg
  },
  {
    id: "final-fantasy",
    title: "Crystal Prelude",
    blurb: "Hovering Mothercrystals and rising Lifestream aether motes on Amano parchment or classic blue window.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#0e1940", lightTint: "#f3ecd9", opacity: 0.42 },
    lightScene: finalFantasyLightSvg,
    darkScene: finalFantasyDarkSvg
  },
  {
    id: "zelda",
    title: "Hyrule Sanctuary",
    blurb: "Golden Triforce geometry and drifting woodland fairies in the Lost Woods meadow and twilight Sacred Grove.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#142418", lightTint: "#edf2e1", opacity: 0.42 },
    lightScene: zeldaLightSvg,
    darkScene: zeldaDarkSvg
  },
  {
    id: "warcraft",
    title: "Azeroth Hearth",
    blurb: "Turning arcane and fel rune circles over cartographic parchment by day and tavern hearth embers by night.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#1f1710", lightTint: "#efe7d5", opacity: 0.42 },
    lightScene: warcraftLightSvg,
    darkScene: warcraftDarkSvg
  },
  {
    id: "dragonball",
    title: "Kami's Lookout",
    blurb: "Flying Nimbus clouds and glowing four-star Dragon Balls with rising golden Ki sparks.",
    window: "both",
    category: "gaming",
    glass: { blur: 15, tint: "#161a28", lightTint: "#e9f2fb", opacity: 0.42 },
    lightScene: dragonballLightSvg,
    darkScene: dragonballDarkSvg
  },
  {
    id: "gta-i",
    title: "1997 Pixel Liberty",
    blurb: "Top-down 1997 Pixel Liberty blocks, checkered taxi chased by police cruisers, pager alert, cop-head wanted bar, and green cash HUD.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#12151a", lightTint: "#e6e0d2", opacity: 0.56 },
    lightScene: gtaILightSvg,
    darkScene: gtaIDarkSvg
  },
  {
    id: "gta-ii",
    title: "Anywhere City 1999",
    blurb: "Pixel cyber-noir streets, 3-gang Respect-o-Meter HUD bars, ringing payphones, and Zaibatsu Z-Type cruisers.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#0e121a", lightTint: "#e2e5ec", opacity: 0.56 },
    lightScene: gtaIILightSvg,
    darkScene: gtaIIDarkSvg
  },
  {
    id: "gta-iii",
    title: "Liberty City 2001",
    blurb: "Rain-streaked Callahan Bridge, sodium-vapor streetlamp fog, and the classic circular teal GTA III radar.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#0e1517", lightTint: "#dfe6e4", opacity: 0.56 },
    lightScene: gtaIIILightSvg,
    darkScene: gtaIIIDarkSvg
  },
  {
    id: "gta-iv",
    title: "Broker Bridge Noir",
    blurb: "Algonquin & Broker Bridge steel cables, golden headlight bokeh, and the Rockstar NYC gold bevel crest.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#13161b", lightTint: "#e5e8ec", opacity: 0.56 },
    lightScene: gtaIVLightSvg,
    darkScene: gtaIVDarkSvg
  },
  {
    id: "gta-v",
    title: "Los Santos Horizon",
    blurb: "Vinewood palm silhouettes, sweeping LSPD helicopter searchlights, and the 3-character HUD radar.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#11171a", lightTint: "#f2ede2", opacity: 0.56 },
    lightScene: gtaVLightSvg,
    darkScene: gtaVDarkSvg
  },
  {
    id: "gta-vi",
    title: "Vice City Sunset",
    blurb: "A striped Vice City sunset sinks behind a neon skyline and drooping palms by night, and lilac palms frame a pastel Leonida golden hour by day.",
    window: "both",
    category: "gaming",
    glass: { blur: 16, tint: "#1d032f", lightTint: "#fdeee6", opacity: 0.58 },
    lightScene: gtaVILightSvg,
    darkScene: gtaVIDarkSvg
  },
  {
    id: "ark-hangar",
    title: "Ark Hangar",
    blurb: "Rhodes Island terminal HUD with dock telemetry, halftone screen and hazard stripe.",
    window: "both",
    category: "gaming",
    glass: { blur: 6, tint: "#1f1f1f", lightTint: "#f4f4f4", opacity: 0.55 },
    lightScene: arkHangarLightSvg,
    darkScene: arkHangarDarkSvg
  }
];

// 15 Minimal Smart Animated Linux Distro Backdrop Scenes (strict ES5)
// Designed to accompany js/linux_themes.json via js/backdrop_scenes.js.

function linuxSceneSvg(style, defs, bgFill, calmId, leftFlank, rightFlank, extraTop) {
  return openSvg(style, defs) +
    '<rect x="-800" y="0" width="3200" height="1000" fill="' + bgFill + '"/>' +
    (extraTop || "") +
    '<g class="cdb-flank-l">' + leftFlank + '</g>' +
    '<g class="cdb-flank-r">' + rightFlank + '</g>' +
    '<rect x="-800" y="0" width="3200" height="1000" fill="url(#' + calmId + ')"/>' +
    '</svg>';
}

// =============================================================================
// 1. Arch Linux - Minimal A-Peak Contour Ridges + Pacman Byte Stream
// =============================================================================
function archLinuxBuildSvg(dark) {
  var bg = dark
    ? '<linearGradient id="archBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1016"/><stop offset="0.6" stop-color="#10161d"/><stop offset="1" stop-color="#151f2b"/></linearGradient>' + radGrad("archGlowD", "#1793d1", 0.16) + CALM_DARK
    : '<linearGradient id="archBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f6fa"/><stop offset="0.6" stop-color="#eaf0f7"/><stop offset="1" stop-color="#dfe8f3"/></linearGradient>' + radGrad("archGlowL", "#0b74b8", 0.11) + CALM_LIGHT;
  var ink = dark ? "#3ba8e8" : "#0b74b8";
  var sub = dark ? "#64748b" : "#7c91aa";
  var opLine = dark ? "0.24" : "0.18";
  var opSoft = dark ? "0.14" : "0.10";
  var style =
    ".archFloat{animation:archRidge 16s ease-in-out infinite alternate}" +
    ".archFloatB{animation:archRidge 22s ease-in-out infinite alternate-reverse}" +
    ".pacDot{animation:archDot 2.8s ease-in-out infinite alternate}" +
    ".pacDot.d2{animation-delay:-0.9s}.pacDot.d3{animation-delay:-1.8s}" +
    "@keyframes archRidge{from{transform:translateY(-6px)}to{transform:translateY(6px)}}" +
    "@keyframes archDot{from{opacity:0.18}to{opacity:0.68}}";
  var left =
    '<circle cx="130" cy="760" r="240" fill="url(#archGlow' + (dark ? "D" : "L") + ')"/>' +
    '<g class="archFloat" fill="none" stroke="' + ink + '" stroke-linecap="round">' +
      '<path d="M-40 940 L110 640 L260 940" stroke-width="1.6" opacity="' + opLine + '"/>' +
      '<path d="M-10 950 L110 708 L230 950" stroke-width="1.2" opacity="' + opSoft + '"/>' +
      '<path d="M22 960 L110 778 L198 960" stroke-width="1" stroke-dasharray="4 6" opacity="' + opLine + '"/>' +
    '</g>' +
    '<g class="archFloatB" fill="none" stroke="' + sub + '" stroke-width="1" opacity="' + opSoft + '">' +
      '<path d="M-80 860 Q80 800 290 870"/>' +
      '<path d="M-80 895 Q95 835 310 905"/>' +
    '</g>' +
    '<g fill="' + ink + '">' +
      '<circle class="pacDot" cx="44" cy="952" r="2.6"/><circle class="pacDot d2" cx="68" cy="952" r="2.6"/>' +
      '<circle class="pacDot d3" cx="92" cy="952" r="2.6"/><circle class="pacDot" cx="116" cy="952" r="2.6"/>' +
      '<circle class="pacDot d2" cx="140" cy="952" r="2.6"/><circle class="pacDot d3" cx="164" cy="952" r="2.6"/>' +
    '</g>';
  var right =
    '<circle cx="1470" cy="740" r="230" fill="url(#archGlow' + (dark ? "D" : "L") + ')"/>' +
    '<g class="archFloatB" fill="none" stroke="' + ink + '" stroke-linecap="round">' +
      '<path d="M1350 940 L1478 656 L1606 940" stroke-width="1.6" opacity="' + opLine + '"/>' +
      '<path d="M1384 950 L1478 730 L1572 950" stroke-width="1.2" opacity="' + opSoft + '"/>' +
      '<path d="M1448 890 A30 34 0 0 1 1508 890" stroke-width="1.4" opacity="' + opLine + '"/>' +
    '</g>' +
    '<g fill="' + ink + '">' +
      '<circle class="pacDot d3" cx="1392" cy="952" r="2.6"/><circle class="pacDot" cx="1416" cy="952" r="2.6"/>' +
      '<circle class="pacDot d2" cx="1440" cy="952" r="2.6"/><circle class="pacDot d3" cx="1464" cy="952" r="2.6"/>' +
      '<circle class="pacDot" cx="1488" cy="952" r="2.6"/><circle class="pacDot d2" cx="1512" cy="952" r="2.6"/>' +
    '</g>';
  var topRt =
    '<g class="cdb-flank-rt"><g transform="translate(1430 78)" opacity="' + opLine + '">' +
      '<path d="M24 0 L48 44 L36 39 A12 14 0 0 0 12 39 L0 44 Z" fill="none" stroke="' + ink + '" stroke-width="1.4"/>' +
    '</g></g>';
  return linuxSceneSvg(style, bg, "url(#archBg" + (dark ? "D" : "L") + ")", calmId(dark), left, right, topRt);
}
function calmId(dark) { return dark ? "calmD" : "calmL"; }
function archLinuxLightSvg() { return archLinuxBuildSvg(false); }
function archLinuxDarkSvg() { return archLinuxBuildSvg(true); }

// =============================================================================
// 2. CachyOS - Low-Poly Hexagon-C Facets + BORE Scheduler Ticks + Orbiting Orbs
// =============================================================================
function cachyosBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="cachyBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#081014"/><stop offset="0.6" stop-color="#0c1419"/><stop offset="1" stop-color="#101d24"/></linearGradient>' + radGrad("cachyGlowD", "#00aa88", 0.17) + CALM_DARK
    : '<linearGradient id="cachyBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f8f7"/><stop offset="0.6" stop-color="#e5f2f0"/><stop offset="1" stop-color="#d8ece8"/></linearGradient>' + radGrad("cachyGlowL", "#008066", 0.10) + CALM_LIGHT;
  var teal = dark ? "#18c9a5" : "#007d64";
  var cyan = dark ? "#22c4ea" : "#007aa3";
  var opFacet = dark ? "0.14" : "0.10";
  var opLine = dark ? "0.28" : "0.22";
  var style =
    ".cachyOrbit{transform-origin:0px 0px;animation:cachySpin 26s linear infinite}" +
    ".cachyOrbit.b{animation-duration:38s;animation-direction:reverse}" +
    ".boreTick{transform-origin:0px 920px;animation:cachyTick 2.4s ease-in-out infinite alternate}" +
    ".boreTick.t2{animation-delay:-0.5s}.boreTick.t3{animation-delay:-1.0s}.boreTick.t4{animation-delay:-1.5s}" +
    "@keyframes cachySpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    "@keyframes cachyTick{from{transform:scaleY(0.65);opacity:0.22}to{transform:scaleY(1.18);opacity:0.55}}";
  var left =
    '<circle cx="140" cy="740" r="240" fill="url(#cachyGlow' + id + ')"/>' +
    '<g transform="translate(46 660)">' +
      '<polygon points="48,0 132,0 108,42 66,42 42,84 66,126 150,126 126,168 42,168 0,94" fill="' + teal + '" opacity="' + opFacet + '"/>' +
      '<polygon points="48,0 108,42 132,0" fill="' + cyan + '" opacity="' + opFacet + '"/>' +
      '<polygon points="0,94 66,42 42,84" fill="' + teal + '" opacity="' + opLine + '"/>' +
      '<path d="M48 0 H132 L108 42 H66 L42 84 L66 126 H150 L126 168 H42 L0 94 Z" fill="none" stroke="' + cyan + '" stroke-width="1.3" opacity="' + opLine + '"/>' +
    '</g>' +
    '<g transform="translate(214 736)">' +
      '<g class="cachyOrbit"><circle cx="34" cy="0" r="5" fill="' + cyan + '" opacity="0.45"/><circle cx="-18" cy="28" r="3" fill="' + teal + '" opacity="0.35"/></g>' +
      '<g class="cachyOrbit b"><circle cx="0" cy="-48" r="2.6" fill="' + cyan + '" opacity="0.4"/></g>' +
    '</g>';
  var right =
    '<circle cx="1460" cy="760" r="220" fill="url(#cachyGlow' + id + ')"/>' +
    '<g fill="none" stroke="' + cyan + '" stroke-width="1.1" opacity="' + opLine + '">' +
      '<circle cx="1468" cy="740" r="78" stroke-dasharray="5 7"/>' +
      '<circle cx="1468" cy="740" r="52" stroke="' + teal + '" opacity="0.6"/>' +
    '</g>' +
    '<g transform="translate(1468 740)"><g class="cachyOrbit">' +
      '<circle cx="78" cy="0" r="5.5" fill="' + cyan + '" opacity="0.52"/>' +
      '<circle cx="-54" cy="56" r="4" fill="' + teal + '" opacity="0.46"/>' +
      '<circle cx="-30" cy="-72" r="2.8" fill="' + cyan + '" opacity="0.44"/>' +
    '</g></g>' +
    '<g fill="' + teal + '">' +
      '<rect class="boreTick" x="1370" y="886" width="4" height="34" rx="2"/>' +
      '<rect class="boreTick t2" x="1386" y="878" width="4" height="42" rx="2"/>' +
      '<rect class="boreTick t3" x="1402" y="892" width="4" height="28" rx="2"/>' +
      '<rect class="boreTick t4" x="1418" y="872" width="4" height="48" rx="2"/>' +
      '<rect class="boreTick" x="1434" y="884" width="4" height="36" rx="2"/>' +
      '<rect class="boreTick t2" x="1450" y="894" width="4" height="26" rx="2"/>' +
      '<rect class="boreTick t3" x="1466" y="876" width="4" height="44" rx="2"/>' +
      '<rect class="boreTick t4" x="1482" y="888" width="4" height="32" rx="2"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#cachyBg" + id + ")", calmId(dark), left, right, "");
}
function cachyosLightSvg() { return cachyosBuildSvg(false); }
function cachyosDarkSvg() { return cachyosBuildSvg(true); }

// =============================================================================
// 3. Ubuntu - Yaru Origami Facets + Concentric Circle-of-Friends Arcs
// =============================================================================
function ubuntuBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="ubuBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140e13"/><stop offset="0.6" stop-color="#1a1218"/><stop offset="1" stop-color="#251722"/></linearGradient>' + radGrad("ubuGlowD", "#e95420", 0.16) + CALM_DARK
    : '<linearGradient id="ubuBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#faf6f4"/><stop offset="0.6" stop-color="#f3eae5"/><stop offset="1" stop-color="#ebe0da"/></linearGradient>' + radGrad("ubuGlowL", "#c44114", 0.10) + CALM_LIGHT;
  var orange = dark ? "#f06a38" : "#c44114";
  var plum = dark ? "#c471b8" : "#77216f";
  var opPoly = dark ? "0.12" : "0.08";
  var opArc = dark ? "0.28" : "0.22";
  var style =
    ".ubuSpin{transform-origin:0px 0px;animation:ubuRot 54s linear infinite}" +
    ".ubuSpinRev{transform-origin:0px 0px;animation:ubuRot 72s linear infinite reverse}" +
    ".ubuSway{animation:ubuDrift 18s ease-in-out infinite alternate}" +
    "@keyframes ubuRot{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    "@keyframes ubuDrift{from{transform:translateY(-5px)}to{transform:translateY(5px)}}";
  var left =
    '<circle cx="120" cy="790" r="240" fill="url(#ubuGlow' + id + ')"/>' +
    '<g class="ubuSway">' +
      '<polygon points="-60,980 120,760 280,980" fill="' + plum + '" opacity="' + opPoly + '"/>' +
      '<polygon points="30,980 180,820 310,980" fill="' + orange + '" opacity="' + opPoly + '"/>' +
    '</g>' +
    '<g transform="translate(132 760)">' +
      '<g class="ubuSpin" fill="none" stroke="' + orange + '" stroke-width="1.6" opacity="' + opArc + '">' +
        '<path d="M0 -64 A64 64 0 0 1 55.4 32"/>' +
        '<path d="M55.4 32 A64 64 0 0 1 -55.4 32" stroke="' + plum + '"/>' +
        '<path d="M-55.4 32 A64 64 0 0 1 0 -64"/>' +
        '<circle cx="0" cy="-76" r="5" fill="' + orange + '" stroke="none"/>' +
        '<circle cx="65.8" cy="38" r="5" fill="' + orange + '" stroke="none"/>' +
        '<circle cx="-65.8" cy="38" r="5" fill="' + orange + '" stroke="none"/>' +
      '</g>' +
    '</g>';
  var right =
    '<circle cx="1470" cy="740" r="230" fill="url(#ubuGlow' + id + ')"/>' +
    '<g class="ubuSway">' +
      '<polygon points="1310,980 1480,740 1660,980" fill="' + orange + '" opacity="' + opPoly + '"/>' +
      '<polygon points="1380,980 1550,800 1660,980" fill="' + plum + '" opacity="' + opPoly + '"/>' +
    '</g>' +
    '<g transform="translate(1466 756)">' +
      '<g class="ubuSpinRev" fill="none" stroke="' + plum + '" stroke-width="1.3" opacity="' + opArc + '">' +
        '<circle cx="0" cy="0" r="82" stroke-dasharray="18 14"/>' +
        '<circle cx="0" cy="0" r="48" stroke="' + orange + '" stroke-dasharray="10 10"/>' +
      '</g>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#ubuBg" + id + ")", calmId(dark), left, right, "");
}
function ubuntuLightSvg() { return ubuntuBuildSvg(false); }
function ubuntuDarkSvg() { return ubuntuBuildSvg(true); }

// =============================================================================
// 4. Linux Mint - Botanical Leaf-Vein Beziers + Emerald Glass Ellipses
// =============================================================================
function linuxMintBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="mintBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0e140f"/><stop offset="0.6" stop-color="#121813"/><stop offset="1" stop-color="#18221a"/></linearGradient>' + radGrad("mintGlowD", "#86be43", 0.15) + CALM_DARK
    : '<linearGradient id="mintBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f8f2"/><stop offset="0.6" stop-color="#eaf2e6"/><stop offset="1" stop-color="#dfecda"/></linearGradient>' + radGrad("mintGlowL", "#3d7a22", 0.10) + CALM_LIGHT;
  var leaf = dark ? "#86be43" : "#3d7a22";
  var jade = dark ? "#6cc79e" : "#2e7d63";
  var opLeaf = dark ? "0.14" : "0.10";
  var opVein = dark ? "0.28" : "0.22";
  var style =
    ".mintBreathe{transform-origin:0px 0px;animation:mintPulse 10s ease-in-out infinite alternate}" +
    ".mintSway{transform-origin:0px 0px;animation:mintRock 14s ease-in-out infinite alternate}" +
    "@keyframes mintPulse{from{transform:scale(0.95);opacity:0.75}to{transform:scale(1.05);opacity:1}}" +
    "@keyframes mintRock{from{transform:rotate(-2.2deg)}to{transform:rotate(2.2deg)}}";
  var left =
    '<circle cx="130" cy="780" r="230" fill="url(#mintGlow' + id + ')"/>' +
    '<g transform="translate(40 940)"><g class="mintSway">' +
      '<path d="M0 0 Q10 -170 150 -250 Q160 -70 0 0 Z" fill="' + leaf + '" opacity="' + opLeaf + '" stroke="' + leaf + '" stroke-width="1.3"/>' +
      '<path d="M0 0 Q72 -112 150 -250 M38 -72 L96 -96 M64 -116 L124 -138 M92 -164 L140 -178" fill="none" stroke="' + leaf + '" stroke-width="1.1" opacity="' + opVein + '"/>' +
    '</g></g>' +
    '<g transform="translate(178 820)"><g class="mintBreathe">' +
      '<ellipse cx="0" cy="0" rx="54" ry="26" fill="' + jade + '" opacity="' + opLeaf + '"/>' +
    '</g></g>';
  var right =
    '<circle cx="1470" cy="760" r="230" fill="url(#mintGlow' + id + ')"/>' +
    '<g transform="translate(1540 940)"><g class="mintSway">' +
      '<path d="M0 0 Q-16 -180 -160 -248 Q-150 -64 0 0 Z" fill="' + jade + '" opacity="' + opLeaf + '" stroke="' + leaf + '" stroke-width="1.3"/>' +
      '<path d="M0 0 Q-76 -112 -160 -248 M-40 -74 L-100 -98 M-68 -120 L-128 -142" fill="none" stroke="' + leaf + '" stroke-width="1.1" opacity="' + opVein + '"/>' +
    '</g></g>' +
    '<g transform="translate(1420 790)"><g class="mintBreathe">' +
      '<ellipse cx="0" cy="0" rx="48" ry="22" fill="' + leaf + '" opacity="' + opLeaf + '"/>' +
    '</g></g>';
  return linuxSceneSvg(style, bg, "url(#mintBg" + id + ")", calmId(dark), left, right, "");
}
function linuxMintLightSvg() { return linuxMintBuildSvg(false); }
function linuxMintDarkSvg() { return linuxMintBuildSvg(true); }

// =============================================================================
// 5. Fedora - Adwaita Flowing Infinity-Ribbon + Layered Horizon Waves
// =============================================================================
function fedoraBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="fedBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f131b"/><stop offset="0.6" stop-color="#131720"/><stop offset="1" stop-color="#192130"/></linearGradient>' + radGrad("fedGlowD", "#51a2da", 0.16) + CALM_DARK
    : '<linearGradient id="fedBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5f7fb"/><stop offset="0.6" stop-color="#ebf0f8"/><stop offset="1" stop-color="#dfe6f4"/></linearGradient>' + radGrad("fedGlowL", "#295a9e", 0.10) + CALM_LIGHT;
  var blue = dark ? "#62aee6" : "#295a9e";
  var navy = dark ? "#78a4e8" : "#3c6eb4";
  var opLine = dark ? "0.28" : "0.22";
  var opSoft = dark ? "0.12" : "0.09";
  var style =
    ".fedWave{animation:fedGlide 20s ease-in-out infinite alternate}" +
    ".fedWaveB{animation:fedGlide 26s ease-in-out infinite alternate-reverse}" +
    ".fedInf{stroke-dasharray:420;stroke-dashoffset:0;animation:fedDash 18s linear infinite}" +
    "@keyframes fedGlide{from{transform:translateX(-22px)}to{transform:translateX(22px)}}" +
    "@keyframes fedDash{from{stroke-dashoffset:0}to{stroke-dashoffset:840}}";
  var left =
    '<circle cx="130" cy="800" r="240" fill="url(#fedGlow' + id + ')"/>' +
    '<g class="fedWave" fill="none" stroke="' + blue + '">' +
      '<path d="M-80 860 C40 800 180 910 310 850" stroke-width="1.6" opacity="' + opLine + '"/>' +
      '<path d="M-80 895 C55 835 190 945 320 885" stroke-width="1.2" opacity="' + opSoft + '"/>' +
    '</g>' +
    '<path class="fedWaveB" d="M-120 960 Q120 880 340 960 V1020 H-120 Z" fill="' + navy + '" opacity="' + opSoft + '"/>';
  var right =
    '<circle cx="1460" cy="740" r="240" fill="url(#fedGlow' + id + ')"/>' +
    '<g transform="translate(1456 760)" fill="none">' +
      '<path d="M-82 0 C-82 -44 -20 -44 0 0 C20 44 82 44 82 0 C82 -44 20 -44 0 0 C-20 44 -82 44 -82 0 Z" stroke="' + blue + '" stroke-width="1.4" opacity="' + opSoft + '"/>' +
      '<path class="fedInf" d="M-82 0 C-82 -44 -20 -44 0 0 C20 44 82 44 82 0 C82 -44 20 -44 0 0 C-20 44 -82 44 -82 0 Z" stroke="' + blue + '" stroke-width="2" opacity="' + opLine + '"/>' +
    '</g>' +
    '<path class="fedWave" d="M1260 960 Q1470 880 1720 960 V1020 H1260 Z" fill="' + blue + '" opacity="' + opSoft + '"/>';
  return linuxSceneSvg(style, bg, "url(#fedBg" + id + ")", calmId(dark), left, right, "");
}
function fedoraLightSvg() { return fedoraBuildSvg(false); }
function fedoraDarkSvg() { return fedoraBuildSvg(true); }

// =============================================================================
// 6. Debian - Golden-Ratio Fibonacci Spiral Arcs + Faint Constellation Nodes
// =============================================================================
function debianBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="debBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120c0f"/><stop offset="0.6" stop-color="#161113"/><stop offset="1" stop-color="#201519"/></linearGradient>' + radGrad("debGlowD", "#a81d33", 0.17) + CALM_DARK
    : '<linearGradient id="debBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#faf5f6"/><stop offset="0.6" stop-color="#f3e8eb"/><stop offset="1" stop-color="#ebd8de"/></linearGradient>' + radGrad("debGlowL", "#a81d33", 0.09) + CALM_LIGHT;
  var crim = dark ? "#e85d75" : "#a81d33";
  var mute = dark ? "#a78bfa" : "#5e4b75";
  var opLine = dark ? "0.28" : "0.22";
  var style =
    ".debSpin{transform-origin:0px 0px;animation:debTurn 60s linear infinite}" +
    ".debNode{animation:debPulse 4.6s ease-in-out infinite alternate}" +
    ".debNode.b{animation-delay:-2.3s}" +
    "@keyframes debTurn{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    "@keyframes debPulse{from{opacity:0.20}to{opacity:0.72}}";
  var spiral =
    '<path d="M0 -84 A84 84 0 1 1 -80 26 A56 56 0 1 1 18 -48 A34 34 0 1 1 -16 18 A18 18 0 1 1 6 -8" fill="none" stroke="' + crim + '" stroke-width="1.5" stroke-linecap="round"/>';
  var left =
    '<circle cx="136" cy="770" r="230" fill="url(#debGlow' + id + ')"/>' +
    '<g transform="translate(136 770)"><g class="debSpin" opacity="' + opLine + '">' + spiral + '</g></g>' +
    '<g fill="' + crim + '">' +
      '<circle class="debNode" cx="72" cy="692" r="3"/><circle class="debNode b" cx="212" cy="726" r="2.5"/>' +
      '<circle class="debNode" cx="176" cy="848" r="2.8"/><circle class="debNode b" cx="92" cy="862" r="2.2"/>' +
    '</g>';
  var right =
    '<circle cx="1464" cy="750" r="230" fill="url(#debGlow' + id + ')"/>' +
    '<g transform="translate(1464 750)"><g class="debSpin" opacity="' + opLine + '">' + spiral + '</g></g>' +
    '<g stroke="' + mute + '" stroke-width="0.9" opacity="' + opLine + '" fill="none">' +
      '<path d="M1370 840 L1430 790 L1510 830 L1560 770"/>' +
    '</g>' +
    '<g fill="' + mute + '">' +
      '<circle class="debNode b" cx="1370" cy="840" r="2.6"/><circle class="debNode" cx="1430" cy="790" r="2.6"/>' +
      '<circle class="debNode b" cx="1510" cy="830" r="2.6"/><circle class="debNode" cx="1560" cy="770" r="2.6"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#debBg" + id + ")", calmId(dark), left, right, "");
}
function debianLightSvg() { return debianBuildSvg(false); }
function debianDarkSvg() { return debianBuildSvg(true); }

// =============================================================================
// 7. NixOS - 60-Degree Isometric Lambda Lattice + Declarative Derivation Links
// =============================================================================
function nixosBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="nixBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c101a"/><stop offset="0.6" stop-color="#101521"/><stop offset="1" stop-color="#162033"/></linearGradient>' + radGrad("nixGlowD", "#5277c3", 0.16) + CALM_DARK
    : '<linearGradient id="nixBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f6fc"/><stop offset="0.6" stop-color="#e8eef8"/><stop offset="1" stop-color="#dce5f5"/></linearGradient>' + radGrad("nixGlowL", "#365ba8", 0.10) + CALM_LIGHT;
  var ice = dark ? "#7ebae4" : "#2f76a8";
  var royal = dark ? "#85a6eb" : "#365ba8";
  var opHex = dark ? "0.32" : "0.26";
  var style =
    ".nixFlow{stroke-dasharray:12 18;animation:nixDash 10s linear infinite}" +
    ".nixNode{animation:nixBlink 4s ease-in-out infinite alternate}" +
    ".nixNode.b{animation-delay:-2s}" +
    "@keyframes nixDash{from{stroke-dashoffset:0}to{stroke-dashoffset:60}}" +
    "@keyframes nixBlink{from{opacity:0.25}to{opacity:0.75}}";
  var hexLattice =
    '<polygon points="0,-66 57,-33 57,33 0,66 -57,33 -57,-33" fill="none" stroke="' + royal + '" stroke-width="1.6"/>' +
    '<polygon points="0,-38 33,-19 33,19 0,38 -33,19 -33,-19" fill="none" stroke="' + ice + '" stroke-width="1.3"/>' +
    '<line x1="-57" y1="-33" x2="57" y2="33" stroke="' + ice + '" stroke-width="1.2"/>' +
    '<line x1="57" y1="-33" x2="-57" y2="33" stroke="' + royal + '" stroke-width="1.2"/>' +
    '<line x1="0" y1="-66" x2="0" y2="66" stroke="' + ice + '" stroke-width="1.2"/>';
  var left =
    '<circle cx="136" cy="760" r="230" fill="url(#nixGlow' + id + ')"/>' +
    '<g transform="translate(136 740)" opacity="' + opHex + '">' + hexLattice + '</g>' +
    '<g fill="none" stroke="' + ice + '" stroke-width="1.4" opacity="' + opHex + '">' +
      '<path class="nixFlow" d="M40 870 L136 806 L236 864 L236 940"/>' +
    '</g>' +
    '<g fill="' + ice + '">' +
      '<circle class="nixNode" cx="40" cy="870" r="3"/><circle class="nixNode b" cx="136" cy="806" r="3"/>' +
      '<circle class="nixNode" cx="236" cy="864" r="3"/>' +
    '</g>';
  var right =
    '<circle cx="1464" cy="760" r="230" fill="url(#nixGlow' + id + ')"/>' +
    '<g transform="translate(1468 750)" opacity="' + opHex + '">' + hexLattice + '</g>' +
    '<g fill="none" stroke="' + royal + '" stroke-width="1.4" opacity="' + opHex + '">' +
      '<path class="nixFlow" d="M1370 864 L1468 816 L1566 870"/>' +
    '</g>' +
    '<g fill="' + royal + '">' +
      '<circle class="nixNode b" cx="1370" cy="864" r="3"/><circle class="nixNode" cx="1468" cy="816" r="3"/>' +
      '<circle class="nixNode b" cx="1566" cy="870" r="3"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#nixBg" + id + ")", calmId(dark), left, right, "");
}
function nixosLightSvg() { return nixosBuildSvg(false); }
function nixosDarkSvg() { return nixosBuildSvg(true); }

// =============================================================================
// 8. openSUSE - Tumbleweed Rolling Wireframe Wave + Geeko Spiral Curve
// =============================================================================
function opensuseBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="suseBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1417"/><stop offset="0.6" stop-color="#0f1a1e"/><stop offset="1" stop-color="#14242a"/></linearGradient>' + radGrad("suseGlowD", "#73ba25", 0.16) + CALM_DARK
    : '<linearGradient id="suseBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f8f5"/><stop offset="0.6" stop-color="#e8f1eb"/><stop offset="1" stop-color="#dcebe2"/></linearGradient>' + radGrad("suseGlowL", "#3f7a12", 0.10) + CALM_LIGHT;
  var green = dark ? "#7ec42f" : "#3f7a12";
  var teal = dark ? "#35b4c9" : "#1c637a";
  var opLine = dark ? "0.34" : "0.28";
  var style =
    ".suseWave{stroke-dasharray:16 14;animation:suseRoll 14s linear infinite}" +
    ".suseDrift{animation:suseDrift 16s ease-in-out infinite alternate}" +
    "@keyframes suseRoll{from{stroke-dashoffset:0}to{stroke-dashoffset:60}}" +
    "@keyframes suseDrift{from{transform:translateX(-16px)}to{transform:translateX(16px)}}";
  var left =
    '<circle cx="130" cy="780" r="230" fill="url(#suseGlow' + id + ')"/>' +
    '<g class="suseDrift" fill="none" opacity="' + opLine + '">' +
      '<path d="M-40 840 Q60 760 160 840 T340 840" stroke="' + green + '" stroke-width="1.6"/>' +
      '<path class="suseWave" d="M-40 875 Q60 795 160 875 T340 875" stroke="' + teal + '" stroke-width="1.2"/>' +
      '<path d="M-40 910 Q60 830 160 910 T340 910" stroke="' + green + '" stroke-width="1"/>' +
    '</g>' +
    '<g transform="translate(120 710)" fill="none" stroke="' + green + '" opacity="' + opLine + '">' +
      '<path d="M-48 10 A48 48 0 1 1 42 30 Q18 40 -10 26" stroke-width="1.5"/>' +
      '<circle cx="12" cy="-6" r="10" stroke-width="1.3"/><circle cx="14" cy="-6" r="3" fill="' + green + '"/>' +
    '</g>';
  var right =
    '<circle cx="1470" cy="760" r="230" fill="url(#suseGlow' + id + ')"/>' +
    '<g class="suseDrift" fill="none" opacity="' + opLine + '">' +
      '<path d="M1260 850 Q1370 770 1470 850 T1680 850" stroke="' + teal + '" stroke-width="1.6"/>' +
      '<path class="suseWave" d="M1260 885 Q1370 805 1470 885 T1680 885" stroke="' + green + '" stroke-width="1.2"/>' +
    '</g>' +
    '<g stroke="' + teal + '" stroke-width="1.2" opacity="' + opLine + '">' +
      '<line x1="1390" y1="680" x2="1410" y2="680"/><line x1="1430" y1="680" x2="1450" y2="680"/>' +
      '<line x1="1470" y1="680" x2="1490" y2="680"/><line x1="1510" y1="680" x2="1530" y2="680"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#suseBg" + id + ")", calmId(dark), left, right, "");
}
function opensuseLightSvg() { return opensuseBuildSvg(false); }
function opensuseDarkSvg() { return opensuseBuildSvg(true); }

// =============================================================================
// 9. Pop!_OS - COSMIC Tiling Wireframe Boxes + Orbit Arc + Blinking Cursor _
// =============================================================================
function popOsBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="popBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#131110"/><stop offset="0.6" stop-color="#181615"/><stop offset="1" stop-color="#221e1c"/></linearGradient>' + radGrad("popGlowD", "#48b9c7", 0.14) + CALM_DARK
    : '<linearGradient id="popBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7f5f2"/><stop offset="0.6" stop-color="#eeeae4"/><stop offset="1" stop-color="#e5dfd6"/></linearGradient>' + radGrad("popGlowL", "#197885", 0.09) + CALM_LIGHT;
  var cyan = dark ? "#48b9c7" : "#197885";
  var amber = dark ? "#f5a623" : "#b86800";
  var opTile = dark ? "0.26" : "0.20";
  var style =
    ".popFocus{animation:popPulse 5s ease-in-out infinite alternate}" +
    ".popCursor{animation:popBlink 1.1s steps(2,jump-none) infinite}" +
    "@keyframes popPulse{from{opacity:0.14}to{opacity:0.42}}" +
    "@keyframes popBlink{0%{opacity:0.12}50%{opacity:0.78}100%{opacity:0.12}}";
  var left =
    '<circle cx="140" cy="770" r="230" fill="url(#popGlow' + id + ')"/>' +
    '<g transform="translate(36 690)" fill="none" stroke="' + cyan + '">' +
      '<rect x="0" y="0" width="130" height="190" rx="10" stroke-width="1.3" opacity="' + opTile + '"/>' +
      '<rect class="popFocus" x="140" y="0" width="90" height="114" rx="10" stroke="' + amber + '" stroke-width="1.6"/>' +
      '<rect x="140" y="124" width="90" height="66" rx="10" stroke-width="1.3" opacity="' + opTile + '"/>' +
    '</g>';
  var right =
    '<circle cx="1460" cy="760" r="230" fill="url(#popGlow' + id + ')"/>' +
    '<g transform="translate(1332 690)" fill="none" stroke="' + cyan + '">' +
      '<rect class="popFocus" x="0" y="0" width="144" height="90" rx="10" stroke="' + cyan + '" stroke-width="1.5"/>' +
      '<rect x="154" y="0" width="84" height="190" rx="10" stroke-width="1.3" opacity="' + opTile + '"/>' +
      '<rect x="0" y="100" width="144" height="90" rx="10" stroke-width="1.3" opacity="' + opTile + '"/>' +
      '<path d="M10 156 A90 42 -16 0 1 226 116" stroke="' + amber + '" stroke-width="1.1" stroke-dasharray="4 6" opacity="' + opTile + '"/>' +
    '</g>';
  var topRt =
    '<g class="cdb-flank-rt"><g transform="translate(1470 76)">' +
      '<rect class="popCursor" x="0" y="18" width="26" height="5" rx="2.5" fill="' + amber + '"/>' +
    '</g></g>';
  return linuxSceneSvg(style, bg, "url(#popBg" + id + ")", calmId(dark), left, right, topRt);
}
function popOsLightSvg() { return popOsBuildSvg(false); }
function popOsDarkSvg() { return popOsBuildSvg(true); }

// =============================================================================
// 10. Manjaro - Stepped 3-Column Geometric Monoliths + Alpine Contours
// =============================================================================
function manjaroBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="manBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1211"/><stop offset="0.6" stop-color="#101817"/><stop offset="1" stop-color="#162422"/></linearGradient>' + radGrad("manGlowD", "#35bfa4", 0.15) + CALM_DARK
    : '<linearGradient id="manBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f8f6"/><stop offset="0.6" stop-color="#e6f1ee"/><stop offset="1" stop-color="#d8ebe5"/></linearGradient>' + radGrad("manGlowL", "#127d69", 0.10) + CALM_LIGHT;
  var jade = dark ? "#35bfa4" : "#127d69";
  var slate = dark ? "#5cb8cc" : "#2e7080";
  var opCol = dark ? "0.14" : "0.10";
  var opLine = dark ? "0.25" : "0.19";
  var style =
    ".manDrift{animation:manSlide 22s ease-in-out infinite alternate}" +
    ".manCol{animation:manLift 14s ease-in-out infinite alternate}" +
    ".manCol.b{animation-delay:-7s}" +
    "@keyframes manSlide{from{transform:translateX(-18px)}to{transform:translateX(18px)}}" +
    "@keyframes manLift{from{transform:translateY(0)}to{transform:translateY(-8px)}}";
  var left =
    '<circle cx="130" cy="780" r="230" fill="url(#manGlow' + id + ')"/>' +
    '<g class="manCol" fill="' + jade + '" opacity="' + opCol + '" stroke="' + jade + '" stroke-width="1.2">' +
      '<rect x="44" y="680" width="46" height="280" rx="6"/><rect x="44" y="680" width="110" height="46" rx="6"/>' +
      '<rect x="108" y="746" width="46" height="214" rx="6"/>' +
      '<rect x="172" y="680" width="46" height="280" rx="6"/>' +
    '</g>' +
    '<path class="manDrift" d="M-60 910 L60 830 L170 890 L280 820 L340 870" fill="none" stroke="' + slate + '" stroke-width="1.3" opacity="' + opLine + '"/>';
  var right =
    '<circle cx="1470" cy="760" r="230" fill="url(#manGlow' + id + ')"/>' +
    '<g class="manCol b" fill="' + slate + '" opacity="' + opCol + '" stroke="' + jade + '" stroke-width="1.2">' +
      '<rect x="1376" y="700" width="42" height="260" rx="6"/>' +
      '<rect x="1434" y="756" width="42" height="204" rx="6"/>' +
      '<rect x="1492" y="700" width="42" height="260" rx="6"/>' +
    '</g>' +
    '<path class="manDrift" d="M1260 905 L1380 835 L1490 885 L1610 815 L1700 865" fill="none" stroke="' + jade + '" stroke-width="1.3" opacity="' + opLine + '"/>';
  return linuxSceneSvg(style, bg, "url(#manBg" + id + ")", calmId(dark), left, right, "");
}
function manjaroLightSvg() { return manjaroBuildSvg(false); }
function manjaroDarkSvg() { return manjaroBuildSvg(true); }

// =============================================================================
// 11. EndeavourOS - Curved Space Horizon + Tri-Color Sail Trails + Stars
// =============================================================================
function endeavourosBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="endBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0e0b18"/><stop offset="0.6" stop-color="#13101f"/><stop offset="1" stop-color="#1c1630"/></linearGradient>' + radGrad("endGlowD", "#7f3fbf", 0.16) + CALM_DARK
    : '<linearGradient id="endBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f4fa"/><stop offset="0.6" stop-color="#ece8f6"/><stop offset="1" stop-color="#e1dbf2"/></linearGradient>' + radGrad("endGlowL", "#6935a3", 0.10) + CALM_LIGHT;
  var purp = dark ? "#9e7aff" : "#6935a3";
  var coral = dark ? "#f2798f" : "#b83d54";
  var peri = dark ? "#7f8cff" : "#4b59c9";
  var opSail = dark ? "0.20" : "0.14";
  var opArc = dark ? "0.28" : "0.20";
  var style =
    ".endStar{animation:endTwinkle 3.8s ease-in-out infinite alternate}" +
    ".endStar.b{animation-delay:-1.9s}" +
    ".endGlide{animation:endSway 18s ease-in-out infinite alternate}" +
    "@keyframes endTwinkle{from{opacity:0.15}to{opacity:0.75}}" +
    "@keyframes endSway{from{transform:translateY(-4px)}to{transform:translateY(4px)}}";
  var left =
    '<circle cx="136" cy="760" r="240" fill="url(#endGlow' + id + ')"/>' +
    '<path d="M-120 930 Q120 820 350 930" fill="none" stroke="' + peri + '" stroke-width="1.3" opacity="' + opArc + '"/>' +
    '<g class="endGlide">' +
      '<polygon points="62,846 154,678 96,846" fill="' + coral + '" opacity="' + opSail + '"/>' +
      '<polygon points="96,846 154,678 198,842" fill="' + purp + '" opacity="' + opSail + '"/>' +
      '<path d="M84 860 Q218 852 154 678" fill="none" stroke="' + peri + '" stroke-width="2" opacity="' + opArc + '"/>' +
    '</g>' +
    '<g fill="' + purp + '">' +
      '<circle class="endStar" cx="64" cy="660" r="2"/><circle class="endStar b" cx="218" cy="642" r="2.2"/>' +
      '<circle class="endStar" cx="242" cy="760" r="1.8"/><circle class="endStar b" cx="46" cy="744" r="1.8"/>' +
    '</g>';
  var right =
    '<circle cx="1464" cy="760" r="240" fill="url(#endGlow' + id + ')"/>' +
    '<path d="M1240 930 Q1480 820 1740 930" fill="none" stroke="' + purp + '" stroke-width="1.3" opacity="' + opArc + '"/>' +
    '<g class="endGlide" fill="none" stroke-linecap="round" opacity="' + opArc + '">' +
      '<path d="M1354 854 Q1458 764 1528 674" stroke="' + coral + '" stroke-width="1.6"/>' +
      '<path d="M1390 864 Q1480 778 1538 686" stroke="' + purp + '" stroke-width="1.6"/>' +
      '<path d="M1426 870 Q1502 794 1548 698" stroke="' + peri + '" stroke-width="1.6"/>' +
    '</g>' +
    '<g fill="' + coral + '">' +
      '<circle class="endStar b" cx="1364" cy="670" r="2.2"/><circle class="endStar" cx="1548" cy="640" r="2"/>' +
      '<circle class="endStar b" cx="1420" cy="726" r="1.8"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#endBg" + id + ")", calmId(dark), left, right, "");
}
function endeavourosLightSvg() { return endeavourosBuildSvg(false); }
function endeavourosDarkSvg() { return endeavourosBuildSvg(true); }

// =============================================================================
// 12. Kali Linux - Radial Radar Sweep Arc + Hexagonal Packet Mesh
// =============================================================================
function kaliLinuxBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="kaliBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#090c11"/><stop offset="0.6" stop-color="#0d1117"/><stop offset="1" stop-color="#131b26"/></linearGradient>' + radGrad("kaliGlowD", "#367bf0", 0.16) + CALM_DARK
    : '<linearGradient id="kaliBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f6f9"/><stop offset="0.6" stop-color="#e7eef5"/><stop offset="1" stop-color="#dbe4ef"/></linearGradient>' + radGrad("kaliGlowL", "#1f5ec7", 0.10) + CALM_LIGHT;
  var blue = dark ? "#5897f5" : "#1f5ec7";
  var cyan = dark ? "#38bdf8" : "#2e6b85";
  var opLine = dark ? "0.24" : "0.18";
  var style =
    ".kaliSweep{transform-origin:0px 0px;animation:kaliRot 14s linear infinite}" +
    ".kaliTick{animation:kaliPing 3.4s ease-in-out infinite alternate}" +
    ".kaliTick.b{animation-delay:-1.7s}" +
    "@keyframes kaliRot{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    "@keyframes kaliPing{from{opacity:0.20}to{opacity:0.75}}";
  var left =
    '<circle cx="136" cy="760" r="230" fill="url(#kaliGlow' + id + ')"/>' +
    '<g fill="none" stroke="' + cyan + '" stroke-width="1.1" opacity="' + opLine + '">' +
      '<polygon points="88,710 122,690 156,710 156,750 122,770 88,750"/>' +
      '<polygon points="156,750 190,730 224,750 224,790 190,810 156,790"/>' +
      '<polygon points="88,790 122,770 156,790 156,830 122,850 88,830"/>' +
      '<line x1="46" y1="888" x2="240" y2="888" stroke-dasharray="4 8"/>' +
    '</g>' +
    '<g fill="' + cyan + '">' +
      '<rect class="kaliTick" x="62" y="906" width="16" height="3" rx="1.5"/>' +
      '<rect class="kaliTick b" x="88" y="906" width="28" height="3" rx="1.5"/>' +
      '<rect class="kaliTick" x="126" y="906" width="12" height="3" rx="1.5"/>' +
    '</g>';
  var right =
    '<circle cx="1468" cy="760" r="230" fill="url(#kaliGlow' + id + ')"/>' +
    '<g transform="translate(1468 770)">' +
      '<g fill="none" stroke="' + blue + '" opacity="' + opLine + '">' +
        '<circle cx="0" cy="0" r="88" stroke-width="1.2"/>' +
        '<circle cx="0" cy="0" r="58" stroke-width="1" stroke-dasharray="4 6"/>' +
        '<circle cx="0" cy="0" r="28" stroke-width="1"/>' +
        '<line x1="-88" y1="0" x2="88" y2="0" stroke-width="0.9"/>' +
        '<line x1="0" y1="-88" x2="0" y2="88" stroke-width="0.9"/>' +
      '</g>' +
      '<g class="kaliSweep">' +
        '<path d="M0 0 L0 -88 A88 88 0 0 1 62 -62 Z" fill="' + cyan + '" opacity="' + (dark ? "0.18" : "0.14") + '"/>' +
        '<line x1="0" y1="0" x2="0" y2="-88" stroke="' + cyan + '" stroke-width="1.5" opacity="0.55"/>' +
      '</g>' +
      '<circle class="kaliTick" cx="38" cy="-36" r="3" fill="' + cyan + '"/>' +
      '<circle class="kaliTick b" cx="-44" cy="24" r="2.6" fill="' + blue + '"/>' +
    '</g>';
  return linuxSceneSvg(style, bg, "url(#kaliBg" + id + ")", calmId(dark), left, right, "");
}
function kaliLinuxLightSvg() { return kaliLinuxBuildSvg(false); }
function kaliLinuxDarkSvg() { return kaliLinuxBuildSvg(true); }

// =============================================================================
// 13. Gentoo - Concentric Portage Contour Rings + Ebuild Sine-Wave Ripple
// =============================================================================
function gentooBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="genBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#100e18"/><stop offset="0.6" stop-color="#14121e"/><stop offset="1" stop-color="#1d192b"/></linearGradient>' + radGrad("genGlowD", "#a596e6", 0.15) + CALM_DARK
    : '<linearGradient id="genBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5f4f9"/><stop offset="0.6" stop-color="#ece9f5"/><stop offset="1" stop-color="#e1ddef"/></linearGradient>' + radGrad("genGlowL", "#54487a", 0.09) + CALM_LIGHT;
  var lav = dark ? "#a596e6" : "#54487a";
  var plum = dark ? "#c49ce8" : "#6f599e";
  var opLine = dark ? "0.26" : "0.20";
  var style =
    ".genRingA{transform-origin:0px 0px;animation:genRot 44s linear infinite}" +
    ".genRingB{transform-origin:0px 0px;animation:genRot 62s linear infinite reverse}" +
    ".genSine{animation:genWave 14s ease-in-out infinite alternate}" +
    "@keyframes genRot{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}" +
    "@keyframes genWave{from{transform:translateX(-16px)}to{transform:translateX(16px)}}";
  var left =
    '<circle cx="136" cy="770" r="230" fill="url(#genGlow' + id + ')"/>' +
    '<g transform="translate(136 756)" fill="none" opacity="' + opLine + '">' +
      '<g class="genRingA"><circle cx="0" cy="0" r="76" stroke="' + lav + '" stroke-width="1.4" stroke-dasharray="28 14"/></g>' +
      '<g class="genRingB"><circle cx="0" cy="0" r="52" stroke="' + plum + '" stroke-width="1.2" stroke-dasharray="16 12"/></g>' +
      '<circle cx="0" cy="0" r="22" stroke="' + lav + '" stroke-width="1.2"/>' +
    '</g>' +
    '<path class="genSine" d="M-40 905 C40 875 110 935 190 905 C240 886 280 912 320 905" fill="none" stroke="' + plum + '" stroke-width="1.3" opacity="' + opLine + '"/>';
  var right =
    '<circle cx="1464" cy="760" r="230" fill="url(#genGlow' + id + ')"/>' +
    '<g transform="translate(1468 756)" fill="none" opacity="' + opLine + '">' +
      '<g class="genRingB"><circle cx="0" cy="0" r="78" stroke="' + plum + '" stroke-width="1.4" stroke-dasharray="24 14"/></g>' +
      '<g class="genRingA"><circle cx="0" cy="0" r="46" stroke="' + lav + '" stroke-width="1.2" stroke-dasharray="14 10"/></g>' +
    '</g>' +
    '<path class="genSine" d="M1280 905 C1350 875 1420 935 1500 905 C1560 882 1620 918 1680 905" fill="none" stroke="' + lav + '" stroke-width="1.3" opacity="' + opLine + '"/>';
  return linuxSceneSvg(style, bg, "url(#genBg" + id + ")", calmId(dark), left, right, "");
}
function gentooLightSvg() { return gentooBuildSvg(false); }
function gentooDarkSvg() { return gentooBuildSvg(true); }

// =============================================================================
// 14. Zorin OS - Translucent Z-Chevron Prism Planes Gently Shifting Refractions
// =============================================================================
function zorinOsBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="zorBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b121b"/><stop offset="0.6" stop-color="#0f1722"/><stop offset="1" stop-color="#152133"/></linearGradient>' + radGrad("zorGlowD", "#15a6f0", 0.16) + CALM_DARK
    : '<linearGradient id="zorBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f8fc"/><stop offset="0.6" stop-color="#e6f0f9"/><stop offset="1" stop-color="#d9e8f6"/></linearGradient>' + radGrad("zorGlowL", "#0b74ba", 0.10) + CALM_LIGHT;
  var sky = dark ? "#47b5f5" : "#0b74ba";
  var ice = dark ? "#7cc4f5" : "#28749c";
  var opPlane = dark ? "0.14" : "0.10";
  var opEdge = dark ? "0.28" : "0.22";
  var style =
    ".zorPrismA{animation:zorShiftA 15s ease-in-out infinite alternate}" +
    ".zorPrismB{animation:zorShiftB 19s ease-in-out infinite alternate}" +
    "@keyframes zorShiftA{from{transform:translateX(-10px);opacity:0.75}to{transform:translateX(10px);opacity:1}}" +
    "@keyframes zorShiftB{from{transform:translateX(10px);opacity:0.70}to{transform:translateX(-10px);opacity:1}}";
  var left =
    '<circle cx="130" cy="770" r="230" fill="url(#zorGlow' + id + ')"/>' +
    '<g class="zorPrismA">' +
      '<polygon points="44,700 226,700 180,740 84,740" fill="' + sky + '" opacity="' + opPlane + '" stroke="' + sky + '" stroke-width="1.2"/>' +
      '<polygon points="24,784 206,746 106,826 44,826" fill="' + ice + '" opacity="' + opPlane + '" stroke="' + ice + '" stroke-width="1.2"/>' +
    '</g>' +
    '<g class="zorPrismB">' +
      '<polygon points="44,872 226,872 204,912 66,912" fill="' + sky + '" opacity="' + opPlane + '" stroke="' + sky + '" stroke-width="1.2"/>' +
    '</g>';
  var right =
    '<circle cx="1470" cy="760" r="230" fill="url(#zorGlow' + id + ')"/>' +
    '<g class="zorPrismB">' +
      '<polygon points="1374,700 1556,700 1534,740 1396,740" fill="' + ice + '" opacity="' + opPlane + '" stroke="' + sky + '" stroke-width="1.2"/>' +
      '<polygon points="1354,784 1576,746 1466,826 1384,826" fill="' + sky + '" opacity="' + opPlane + '" stroke="' + sky + '" stroke-width="1.2"/>' +
    '</g>' +
    '<g class="zorPrismA">' +
      '<polygon points="1374,872 1556,872 1534,912 1396,912" fill="' + ice + '" opacity="' + opPlane + '" stroke="' + ice + '" stroke-width="1.2"/>' +
    '</g>';
  var topLt =
    '<g class="cdb-flank-lt"><g transform="translate(36 74)" opacity="' + opEdge + '">' +
      '<path d="M0 0 H44 L14 26 H44" fill="none" stroke="' + sky + '" stroke-width="1.6" stroke-linejoin="round"/>' +
    '</g></g>';
  return linuxSceneSvg(style, bg, "url(#zorBg" + id + ")", calmId(dark), left, right, topLt);
}
function zorinOsLightSvg() { return zorinOsBuildSvg(false); }
function zorinOsDarkSvg() { return zorinOsBuildSvg(true); }

// =============================================================================
// 15. Linux From Scratch - DocBook Blueprint Grid + Jigsaw Outline + Build Stage Ticks
// =============================================================================
function lfsBuildSvg(dark) {
  var id = dark ? "D" : "L";
  var bg = dark
    ? '<linearGradient id="lfsBgD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1019"/><stop offset="0.6" stop-color="#0f1420"/><stop offset="1" stop-color="#151d2e"/></linearGradient>' + radGrad("lfsGlowD", "#4da3ff", 0.15) + CALM_DARK
    : '<linearGradient id="lfsBgL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f8fc"/><stop offset="0.6" stop-color="#edf2fa"/><stop offset="1" stop-color="#e1e9f6"/></linearGradient>' + radGrad("lfsGlowL", "#005cd6", 0.09) + CALM_LIGHT;
  var cobalt = dark ? "#4da3ff" : "#005cd6";
  var gold = dark ? "#f0b429" : "#9c6d00";
  var opGrid = dark ? "0.14" : "0.11";
  var opLine = dark ? "0.36" : "0.28";
  var style =
    ".lfsStage{animation:lfsStep 4.8s ease-in-out infinite alternate}" +
    ".lfsStage.s2{animation-delay:-1.2s}.lfsStage.s3{animation-delay:-2.4s}.lfsStage.s4{animation-delay:-3.6s}" +
    ".lfsFloat{animation:lfsBob 14s ease-in-out infinite alternate}" +
    "@keyframes lfsStep{from{opacity:0.20}to{opacity:0.78}}" +
    "@keyframes lfsBob{from{transform:translateY(-4px)}to{transform:translateY(4px)}}";
  var left =
    '<circle cx="136" cy="770" r="230" fill="url(#lfsGlow' + id + ')"/>' +
    '<g stroke="' + cobalt + '" stroke-width="0.9" opacity="' + opGrid + '">' +
      '<line x1="20" y1="680" x2="270" y2="680"/><line x1="20" y1="730" x2="270" y2="730"/>' +
      '<line x1="20" y1="780" x2="270" y2="780"/><line x1="20" y1="830" x2="270" y2="830"/>' +
      '<line x1="20" y1="880" x2="270" y2="880"/><line x1="20" y1="930" x2="270" y2="930"/>' +
      '<line x1="60" y1="650" x2="60" y2="960"/><line x1="110" y1="650" x2="110" y2="960"/>' +
      '<line x1="160" y1="650" x2="160" y2="960"/><line x1="210" y1="650" x2="210" y2="960"/>' +
    '</g>' +
    '<g class="lfsFloat" fill="none">' +
      '<path d="M78 720 H116 C112 700 144 700 140 720 H188 V768 C168 764 168 796 188 792 V840 H140 C144 860 112 860 116 840 H78 Z" stroke="' + cobalt + '" stroke-width="1.6" opacity="' + opLine + '"/>' +
      '<circle cx="118" cy="766" r="6" stroke="' + cobalt + '" stroke-width="1.1" opacity="' + opLine + '"/>' +
      '<circle cx="144" cy="766" r="6" stroke="' + cobalt + '" stroke-width="1.1" opacity="' + opLine + '"/>' +
      '<path d="M114 788 Q131 798 148 788" stroke="' + gold + '" stroke-width="1.4" opacity="' + opLine + '"/>' +
    '</g>';
  var right =
    '<circle cx="1464" cy="760" r="230" fill="url(#lfsGlow' + id + ')"/>' +
    '<g stroke="' + cobalt + '" stroke-width="0.9" opacity="' + opGrid + '">' +
      '<line x1="1330" y1="680" x2="1580" y2="680"/><line x1="1330" y1="730" x2="1580" y2="730"/>' +
      '<line x1="1330" y1="780" x2="1580" y2="780"/><line x1="1330" y1="830" x2="1580" y2="830"/>' +
      '<line x1="1330" y1="880" x2="1580" y2="880"/><line x1="1330" y1="930" x2="1580" y2="930"/>' +
      '<line x1="1380" y1="650" x2="1380" y2="960"/><line x1="1430" y1="650" x2="1430" y2="960"/>' +
      '<line x1="1480" y1="650" x2="1480" y2="960"/><line x1="1530" y1="650" x2="1530" y2="960"/>' +
    '</g>' +
    '<g transform="translate(1356 762)">' +
      '<line x1="12" y1="16" x2="196" y2="16" stroke="' + cobalt + '" stroke-width="1.2" opacity="' + opLine + '"/>' +
      '<g class="lfsStage"><circle cx="12" cy="16" r="6" fill="' + cobalt + '"/><text x="12" y="38" text-anchor="middle" font-size="9" fill="' + cobalt + '">binutils</text></g>' +
      '<g class="lfsStage s2"><circle cx="72" cy="16" r="6" fill="' + cobalt + '"/><text x="72" y="38" text-anchor="middle" font-size="9" fill="' + cobalt + '">gcc</text></g>' +
      '<g class="lfsStage s3"><circle cx="132" cy="16" r="6" fill="' + cobalt + '"/><text x="132" y="38" text-anchor="middle" font-size="9" fill="' + cobalt + '">glibc</text></g>' +
      '<g class="lfsStage s4"><circle cx="196" cy="16" r="6.5" fill="' + gold + '"/><text x="196" y="38" text-anchor="middle" font-size="9" fill="' + gold + '">kernel</text></g>' +
    '</g>';
  var topRt =
    '<g class="cdb-flank-rt"><g transform="translate(1442 74)" opacity="' + opLine + '">' +
      '<rect x="0" y="0" width="96" height="24" rx="4" fill="none" stroke="' + cobalt + '" stroke-width="1.2" stroke-dasharray="4 3"/>' +
      '<text x="48" y="15" text-anchor="middle" font-size="10" fill="' + cobalt + '">LFS-BOOK</text>' +
    '</g></g>';
  return linuxSceneSvg(style, bg, "url(#lfsBg" + id + ")", calmId(dark), left, right, topRt);
}
function lfsLightSvg() { return lfsBuildSvg(false); }
function lfsDarkSvg() { return lfsBuildSvg(true); }

var LINUX_SCENES = [
  {
    id: "arch-linux",
    title: "Arch Contour",
    blurb: "Minimal wireframe A-peak contour ridges with a subtle pacman byte-stream along the flank horizon.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#10161d", lightTint: "#f3f6fa", opacity: 0.38 },
    lightScene: archLinuxLightSvg,
    darkScene: archLinuxDarkSvg
  },
  {
    id: "cachyos",
    title: "BORE Scheduler",
    blurb: "Low-poly hexagon-C facets, subtle BORE kernel scheduler waveform ticks, and three orbiting teal-cyan orbs.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#0c1419", lightTint: "#f1f8f7", opacity: 0.38 },
    lightScene: cachyosLightSvg,
    darkScene: cachyosDarkSvg
  },
  {
    id: "ubuntu",
    title: "Yaru Origami",
    blurb: "Translucent Yaru origami polygon facets paired with quietly turning Circle-of-Friends hairline arcs.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#1a1218", lightTint: "#faf6f4", opacity: 0.38 },
    lightScene: ubuntuLightSvg,
    darkScene: ubuntuDarkSvg
  },
  {
    id: "linux-mint",
    title: "Botanical Lattice",
    blurb: "Minimal botanical leaf-vein bezier curves and softly breathing emerald glass ellipses.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#121813", lightTint: "#f4f8f2", opacity: 0.38 },
    lightScene: linuxMintLightSvg,
    darkScene: linuxMintDarkSvg
  },
  {
    id: "fedora",
    title: "Adwaita Ribbon",
    blurb: "Flowing Adwaita infinity-ribbon hairline strokes over calm layered porcelain or slate horizon waves.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#131720", lightTint: "#f5f7fb", opacity: 0.38 },
    lightScene: fedoraLightSvg,
    darkScene: fedoraDarkSvg
  },
  {
    id: "debian",
    title: "Fibonacci Spiral",
    blurb: "Golden-ratio Fibonacci spiral arcs turning quietly alongside faint constellation nodes.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#161113", lightTint: "#faf5f6", opacity: 0.38 },
    lightScene: debianLightSvg,
    darkScene: debianDarkSvg
  },
  {
    id: "nixos",
    title: "Lambda Lattice",
    blurb: "60-degree isometric snowflake lattice and clean declarative derivation-node pulse links.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#101521", lightTint: "#f3f6fc", opacity: 0.38 },
    lightScene: nixosLightSvg,
    darkScene: nixosDarkSvg
  },
  {
    id: "opensuse",
    title: "Tumbleweed Wave",
    blurb: "Rolling wireframe waves, minimalist Geeko spiral curve, and crisp emerald-teal grid ticks.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#0f1a1e", lightTint: "#f4f8f5", opacity: 0.38 },
    lightScene: opensuseLightSvg,
    darkScene: opensuseDarkSvg
  },
  {
    id: "pop-os",
    title: "COSMIC Tiling",
    blurb: "Golden-ratio tiling-window wireframe boxes, subtle planetary orbit arc, and blinking terminal cursor.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#181615", lightTint: "#f7f5f2", opacity: 0.38 },
    lightScene: popOsLightSvg,
    darkScene: popOsDarkSvg
  },
  {
    id: "manjaro",
    title: "Alpine Monoliths",
    blurb: "Stepped three-column geometric monoliths and slow-drifting alpine contour lines.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#101817", lightTint: "#f2f8f6", opacity: 0.38 },
    lightScene: manjaroLightSvg,
    darkScene: manjaroDarkSvg
  },
  {
    id: "endeavouros",
    title: "Orbital Sail",
    blurb: "Curved cosmic horizon, tri-color geometric sail trails, and a quiet twinkling starfield.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#13101f", lightTint: "#f6f4fa", opacity: 0.38 },
    lightScene: endeavourosLightSvg,
    darkScene: endeavourosDarkSvg
  },
  {
    id: "kali-linux",
    title: "Packet Radar",
    blurb: "Subtle radial radar sweep arc paired with a faint hexagonal packet mesh and signal ticks.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#0d1117", lightTint: "#f3f6f9", opacity: 0.38 },
    lightScene: kaliLinuxLightSvg,
    darkScene: kaliLinuxDarkSvg
  },
  {
    id: "gentoo",
    title: "Portage Rings",
    blurb: "Concentric Portage contour rings and a smooth ebuild sine-wave ripple across the flanks.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#14121e", lightTint: "#f5f4f9", opacity: 0.38 },
    lightScene: gentooLightSvg,
    darkScene: gentooDarkSvg
  },
  {
    id: "zorin-os",
    title: "Chevron Prism",
    blurb: "Crisp translucent Z-chevron prism planes gently shifting light refractions on the flanks.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#0f1722", lightTint: "#f3f8fc", opacity: 0.38 },
    lightScene: zorinOsLightSvg,
    darkScene: zorinOsDarkSvg
  },
  {
    id: "linux-from-scratch",
    title: "DocBook Blueprint",
    blurb: "Blueprint grid with an interlocking jigsaw outline and pulsing toolchain build-stage ticks.",
    window: "both",
    category: "linux",
    glass: { blur: 14, tint: "#0f1420", lightTint: "#f6f8fc", opacity: 0.38 },
    lightScene: lfsLightSvg,
    darkScene: lfsDarkSvg
  }
];

var __cdb_DEFAULT_TWINS={"honu-lagoon":"night-reef","night-reef":"honu-lagoon"};
var __cdb_sceneMap={};
var __cdb_sceneOrder=[];
var __cdb_svgCache={};
var __cdb_i,__cdb_u,__cdb_g;
for(__cdb_i=0;__cdb_i<__cdb_UPSTREAM_THEMES.length;__cdb_i++){
  __cdb_u=__cdb_UPSTREAM_THEMES[__cdb_i];
  if(!__cdb_u||!__cdb_u.id)continue;
  __cdb_sceneOrder.push(__cdb_u.id);
  __cdb_sceneMap[__cdb_u.id]={
    id:__cdb_u.id,
    title:__cdb_u.title||__cdb_u.id,
    blurb:__cdb_u.blurb||"",
    window:__cdb_u.window||"dark",
    twin:__cdb_u.twin||__cdb_DEFAULT_TWINS[__cdb_u.id]||"",
    category:"scenes",
    glass:{
      blur:typeof(__cdb_u.glass&&__cdb_u.glass.blur)==="number"?__cdb_u.glass.blur:14,
      tint:(__cdb_u.glass&&__cdb_u.glass.tint)||"#14123a",
      lightTint:__cdb_u.window==="light"?((__cdb_u.glass&&__cdb_u.glass.tint)||"#f4efe4"):null,
      opacity:typeof(__cdb_u.glass&&__cdb_u.glass.opacity)==="number"?__cdb_u.glass.opacity:0.38
    },
    scene:__cdb_u.scene,
    lightScene:null,
    darkScene:null
  };
}
function __cdb_registerScenes(list, defaultCat){
  var i, g;
  for(i=0;i<list.length;i++){
    g=list[i];
    if(!g||!g.id)continue;
    __cdb_sceneOrder.push(g.id);
    __cdb_sceneMap[g.id]={
      id:g.id,
      title:g.title||g.id,
      blurb:g.blurb||"",
      window:g.window||"both",
      twin:"",
      category:g.category||defaultCat,
      glass:{
        blur:g.glass.blur,
        tint:g.glass.tint,
        lightTint:g.glass.lightTint||g.glass.tint,
        opacity:g.glass.opacity
      },
      scene:g.darkScene||g.lightScene,
      lightScene:g.lightScene||null,
      darkScene:g.darkScene||null
    };
  }
}
function neonRainDarkSvg() { return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1600 1000\" width=\"100%\" height=\"100%\" preserveAspectRatio=\"xMidYMid slice\"><style>.rain{animation:nr-rain 1.15s linear infinite}.rain.b{animation-duration:1.9s}.fl{animation:nr-fl 9s steps(1,end) infinite}.bk{animation:nr-bk 2.6s steps(1,end) infinite}.sg{animation:nr-sg 11s steps(1,end) infinite}.car{animation:nr-fly 46s linear infinite}.car.r{animation-name:nr-flyr}.train{animation:nr-train 52s linear infinite}.beam{transform-box:fill-box;transform-origin:50% 100%;animation:nr-sway 34s ease-in-out infinite alternate}.beam.b{animation-duration:47s;animation-direction:alternate-reverse}.scan{animation:nr-scan 7s linear infinite}.tail{transform-box:fill-box;transform-origin:0% 100%;animation:nr-tail 5.5s ease-in-out infinite alternate}.ear{transform-box:fill-box;transform-origin:50% 100%;animation:nr-ear 13s ease-in-out infinite}.pulse{animation:nr-pulse 9s ease-in-out infinite alternate}@keyframes nr-rain{from{transform:translateY(0)}to{transform:translateY(160px)}}@keyframes nr-fl{0%,100%{opacity:.85}41%{opacity:.15}44%{opacity:.8}47%{opacity:.2}52%{opacity:.85}}@keyframes nr-bk{0%,100%{opacity:1}55%{opacity:.08}}@keyframes nr-sg{0%,100%{opacity:1}62%{opacity:.25}63.5%{opacity:1}65%{opacity:.35}66%{opacity:1}88%{opacity:.6}89%{opacity:1}}@keyframes nr-fly{from{transform:translateX(-260px)}to{transform:translateX(1860px)}}@keyframes nr-flyr{from{transform:translateX(1860px) scaleX(-1)}to{transform:translateX(-260px) scaleX(-1)}}@keyframes nr-train{0%{transform:translateX(-320px)}38%,100%{transform:translateX(1900px)}}@keyframes nr-sway{from{transform:rotate(-7deg)}to{transform:rotate(8deg)}}@keyframes nr-scan{from{transform:translateY(0)}to{transform:translateY(58px)}}@keyframes nr-tail{from{transform:rotate(-7deg)}to{transform:rotate(9deg)}}@keyframes nr-ear{0%,91%,100%{transform:rotate(0)}94%{transform:rotate(-14deg)}97%{transform:rotate(4deg)}}@keyframes nr-pulse{from{opacity:.75}to{opacity:1}}[data-paused] *{animation-play-state:paused!important}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs><linearGradient id=\"nr-sky\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#05051a\"/><stop offset=\"0.45\" stop-color=\"#0d0a2a\"/><stop offset=\"0.78\" stop-color=\"#231040\"/><stop offset=\"1\" stop-color=\"#3a1248\"/></linearGradient><radialGradient id=\"nr-glow1\"><stop offset=\"0\" stop-color=\"#ff2a6d\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#ff2a6d\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-glow2\"><stop offset=\"0\" stop-color=\"#19d3e6\" stop-opacity=\"0.2\"/><stop offset=\"1\" stop-color=\"#19d3e6\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-2de2e6\"><stop offset=\"0\" stop-color=\"#2de2e6\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#2de2e6\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-ff2a6d\"><stop offset=\"0\" stop-color=\"#ff2a6d\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#ff2a6d\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-ffc857\"><stop offset=\"0\" stop-color=\"#ffc857\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#ffc857\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"nr-hz1\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#ff2a6d\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#ff2a6d\" stop-opacity=\"0.2\"/></linearGradient><linearGradient id=\"nr-hz2\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#3b1b7a\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#3b1b7a\" stop-opacity=\"0.3\"/></linearGradient><linearGradient id=\"nr-beam\" x1=\"0\" y1=\"1\" x2=\"0\" y2=\"0\"><stop offset=\"0\" stop-color=\"#7fe8ff\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#7fe8ff\" stop-opacity=\"0\"/></linearGradient><linearGradient id=\"nr-trail\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#ff3b5c\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#ff3b5c\" stop-opacity=\".7\"/></linearGradient><linearGradient id=\"nr-holo\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#ff2a6d\" stop-opacity=\".55\"/><stop offset=\"1\" stop-color=\"#7a4dff\" stop-opacity=\".35\"/></linearGradient><radialGradient id=\"nr-calm\" cx=\".5\" cy=\".46\" r=\".62\"><stop offset=\"0\" stop-color=\"#04040f\" stop-opacity=\"0.3\"/><stop offset=\".6\" stop-color=\"#04040f\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#04040f\" stop-opacity=\"0\"/></radialGradient><pattern id=\"nr-rain\" width=\"120\" height=\"160\" patternUnits=\"userSpaceOnUse\" patternTransform=\"skewX(-11)\"><path d=\"M12 6v34M47 70v46M83 22v26M104 104v38M30 128v22M66 0v14\" stroke=\"#bfe9ff\" stroke-width=\"1\" stroke-linecap=\"round\" fill=\"none\"/></pattern><pattern id=\"nr-rain2\" width=\"170\" height=\"160\" patternUnits=\"userSpaceOnUse\" patternTransform=\"skewX(-11)\"><path d=\"M20 30v56M96 96v60M140 10v44M60 120v30\" stroke=\"#bfe9ff\" stroke-width=\"1.4\" stroke-linecap=\"round\" fill=\"none\"/></pattern></defs><rect width=\"1600\" height=\"1000\" fill=\"url(#nr-sky)\"/><ellipse class=\"pulse\" cx=\"860\" cy=\"960\" rx=\"1050\" ry=\"360\" fill=\"url(#nr-glow1)\"/><ellipse cx=\"180\" cy=\"900\" rx=\"620\" ry=\"300\" fill=\"url(#nr-glow2)\"/><path class=\"beam\" d=\"M318 740l-46 -640h92z\" fill=\"url(#nr-beam)\"/><path class=\"beam b\" d=\"M1296 760l-58 -620h116z\" fill=\"url(#nr-beam)\"/><g fill=\"#1a1240\"><path d=\"M70 1000V402l14 -34h34l14 34V1000z\"/><rect x=\"100\" y=\"300\" width=\"3\" height=\"70\"/><path d=\"M1436 1000V452l22 -26h40l22 26V1000z\"/><rect x=\"1476\" y=\"356\" width=\"3\" height=\"72\"/></g><path d=\"M76 440h50M76 520h50M76 600h50M1442 500h72M1442 590h72\" stroke=\"#2de2e6\" stroke-width=\"1.5\" opacity=\"0.5\"/><circle class=\"bk\" cx=\"101.5\" cy=\"298\" r=\"2.6\" fill=\"#ff3b5c\"/><circle class=\"bk\" style=\"animation-delay:-1.2s\" cx=\"1477.5\" cy=\"354\" r=\"2.6\" fill=\"#ff3b5c\"/><g fill=\"#1a1240\"><rect x=\"-40\" y=\"712\" width=\"66\" height=\"288\"/><rect x=\"-18\" y=\"679\" width=\"36\" height=\"35\"/><path d=\"M30 1000V738L117 766V1000z\"/><rect x=\"111\" y=\"613\" width=\"98\" height=\"387\"/><rect x=\"204\" y=\"620\" width=\"69\" height=\"380\"/><rect x=\"266\" y=\"657\" width=\"104\" height=\"343\"/><rect x=\"368\" y=\"766\" width=\"48\" height=\"234\"/><path d=\"M421 1000V794L493 781V1000z\"/><rect x=\"492\" y=\"692\" width=\"51\" height=\"308\"/><rect x=\"509\" y=\"642\" width=\"2\" height=\"52\"/><rect x=\"548\" y=\"652\" width=\"49\" height=\"348\"/><rect x=\"567\" y=\"627\" width=\"24\" height=\"27\"/><rect x=\"582\" y=\"572\" width=\"2\" height=\"57\"/><rect x=\"607\" y=\"780\" width=\"53\" height=\"220\"/><rect x=\"639\" y=\"707\" width=\"2\" height=\"75\"/><rect x=\"672\" y=\"733\" width=\"86\" height=\"267\"/><rect x=\"693\" y=\"674\" width=\"2\" height=\"61\"/><rect x=\"751\" y=\"751\" width=\"82\" height=\"249\"/><rect x=\"837\" y=\"800\" width=\"49\" height=\"200\"/><rect x=\"852\" y=\"784\" width=\"29\" height=\"18\"/><rect x=\"879\" y=\"676\" width=\"81\" height=\"324\"/><rect x=\"956\" y=\"739\" width=\"64\" height=\"261\"/><rect x=\"1016\" y=\"784\" width=\"80\" height=\"216\"/><rect x=\"1106\" y=\"678\" width=\"65\" height=\"322\"/><rect x=\"1133\" y=\"652\" width=\"30\" height=\"28\"/><rect x=\"1189\" y=\"741\" width=\"89\" height=\"259\"/><rect x=\"1273\" y=\"634\" width=\"83\" height=\"366\"/><rect x=\"1368\" y=\"664\" width=\"58\" height=\"336\"/><rect x=\"1421\" y=\"568\" width=\"81\" height=\"432\"/><rect x=\"1496\" y=\"735\" width=\"82\" height=\"265\"/><rect x=\"1512\" y=\"706\" width=\"35\" height=\"31\"/><rect x=\"1589\" y=\"623\" width=\"59\" height=\"377\"/></g><path fill=\"#c9b8ff\" opacity=\"0.3\" d=\"M-36 965h3v3h-3zM5 896h3v3h-3zM15 763h3v3h-3zM17 781h3v3h-3zM-12 822h3v3h-3zM-6 811h3v3h-3zM-9 890h3v3h-3zM45 951h3v3h-3zM84 864h3v3h-3zM85 936h3v3h-3zM44 931h3v3h-3zM54 789h3v3h-3zM50 753h3v3h-3zM53 897h3v3h-3zM93 952h3v3h-3zM198 695h3v3h-3zM193 926h3v3h-3zM175 957h3v3h-3zM159 700h3v3h-3zM185 901h3v3h-3zM131 631h3v3h-3zM116 992h3v3h-3zM198 673h3v3h-3zM182 692h3v3h-3zM170 720h3v3h-3zM142 635h3v3h-3zM147 729h3v3h-3zM152 877h3v3h-3zM145 921h3v3h-3zM228 760h3v3h-3zM242 842h3v3h-3zM261 695h3v3h-3zM211 809h3v3h-3zM265 862h3v3h-3zM250 926h3v3h-3zM260 892h3v3h-3zM234 884h3v3h-3zM216 900h3v3h-3zM217 896h3v3h-3zM335 674h3v3h-3zM326 758h3v3h-3zM347 667h3v3h-3zM289 753h3v3h-3zM288 907h3v3h-3zM349 726h3v3h-3zM341 696h3v3h-3zM311 930h3v3h-3zM337 949h3v3h-3zM331 719h3v3h-3zM341 694h3v3h-3zM301 762h3v3h-3zM305 686h3v3h-3zM378 903h3v3h-3zM400 917h3v3h-3zM373 968h3v3h-3zM376 887h3v3h-3zM445 945h3v3h-3zM487 918h3v3h-3zM463 920h3v3h-3zM437 966h3v3h-3zM442 904h3v3h-3zM457 925h3v3h-3zM526 959h3v3h-3zM511 967h3v3h-3zM512 986h3v3h-3zM508 929h3v3h-3zM504 913h3v3h-3zM503 900h3v3h-3zM580 821h3v3h-3zM556 783h3v3h-3zM579 697h3v3h-3zM565 815h3v3h-3zM559 739h3v3h-3zM575 733h3v3h-3zM627 823h3v3h-3zM640 844h3v3h-3zM617 889h3v3h-3zM642 829h3v3h-3zM704 823h3v3h-3zM731 947h3v3h-3zM719 956h3v3h-3zM701 923h3v3h-3zM716 788h3v3h-3zM722 750h3v3h-3zM719 975h3v3h-3zM732 750h3v3h-3zM804 843h3v3h-3zM821 918h3v3h-3zM792 890h3v3h-3zM763 787h3v3h-3zM784 983h3v3h-3zM768 780h3v3h-3zM788 828h3v3h-3zM843 854h3v3h-3zM858 841h3v3h-3zM868 981h3v3h-3zM916 891h3v3h-3zM902 958h3v3h-3zM948 976h3v3h-3zM946 851h3v3h-3zM894 826h3v3h-3zM890 777h3v3h-3zM937 721h3v3h-3zM917 692h3v3h-3zM894 817h3v3h-3zM893 995h3v3h-3zM1014 803h3v3h-3zM964 814h3v3h-3zM967 863h3v3h-3zM960 833h3v3h-3zM995 853h3v3h-3zM977 906h3v3h-3zM1036 803h3v3h-3zM1087 973h3v3h-3zM1050 820h3v3h-3zM1040 859h3v3h-3zM1026 838h3v3h-3zM1045 871h3v3h-3zM1150 842h3v3h-3zM1143 791h3v3h-3zM1128 914h3v3h-3zM1142 777h3v3h-3zM1127 863h3v3h-3zM1161 695h3v3h-3zM1126 704h3v3h-3zM1110 695h3v3h-3zM1257 890h3v3h-3zM1217 880h3v3h-3zM1253 811h3v3h-3zM1250 776h3v3h-3zM1248 917h3v3h-3zM1256 888h3v3h-3zM1243 997h3v3h-3zM1257 827h3v3h-3zM1304 759h3v3h-3zM1320 743h3v3h-3zM1294 849h3v3h-3zM1321 669h3v3h-3zM1293 649h3v3h-3zM1286 962h3v3h-3zM1309 862h3v3h-3zM1297 670h3v3h-3zM1287 982h3v3h-3zM1325 901h3v3h-3zM1313 948h3v3h-3zM1387 822h3v3h-3zM1374 907h3v3h-3zM1383 752h3v3h-3zM1389 900h3v3h-3zM1372 806h3v3h-3zM1395 840h3v3h-3zM1407 837h3v3h-3zM1456 593h3v3h-3zM1464 687h3v3h-3zM1470 669h3v3h-3zM1425 747h3v3h-3zM1473 618h3v3h-3zM1485 718h3v3h-3zM1489 911h3v3h-3zM1450 703h3v3h-3zM1489 973h3v3h-3zM1425 622h3v3h-3zM1458 994h3v3h-3zM1436 649h3v3h-3zM1476 876h3v3h-3zM1505 944h3v3h-3zM1502 896h3v3h-3zM1538 862h3v3h-3zM1510 822h3v3h-3zM1549 909h3v3h-3zM1563 819h3v3h-3zM1536 817h3v3h-3zM1505 962h3v3h-3zM1639 989h3v3h-3zM1625 702h3v3h-3zM1626 889h3v3h-3zM1629 639h3v3h-3zM1636 930h3v3h-3zM1638 980h3v3h-3zM1637 960h3v3h-3zM1607 674h3v3h-3z\"/><g fill=\"#2a1d55\"><rect x=\"-10\" y=\"752\" width=\"1620\" height=\"4\"/><rect x=\"60\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"250\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"440\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"630\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"820\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1010\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1200\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1390\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1580\" y=\"754\" width=\"5\" height=\"250\"/></g><g class=\"train\" transform=\"translate(520 0)\"><path fill=\"#bff6ff\" opacity=\".9\" d=\"M0 745h9v4h-9zM13 745h9v4h-9zM26 745h9v4h-9zM39 745h9v4h-9zM52 745h9v4h-9zM65 745h9v4h-9zM78 745h9v4h-9zM91 745h9v4h-9zM104 745h9v4h-9zM117 745h9v4h-9z\"/><path d=\"M0 751h126\" stroke=\"#bff6ff\" stroke-width=\"1\" opacity=\".5\"/></g><rect y=\"560\" width=\"1600\" height=\"440\" fill=\"url(#nr-hz1)\"/><g transform=\"translate(0 486)\"><g class=\"car\" style=\"animation-duration:58s;animation-delay:-7s\" transform=\"translate(420 0)\"><rect x=\"-56\" y=\"-0.6\" width=\"51.2\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.2\" fill=\"#ff3b5c\"/><circle cx=\"5.6\" cy=\"0\" r=\"1.5\" fill=\"#eafcff\"/></g></g><g transform=\"translate(0 540)\"><g class=\"car r\" style=\"animation-duration:71s;animation-delay:-30s\" transform=\"translate(1180 0)\"><rect x=\"-56\" y=\"-0.6\" width=\"51.2\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.2\" fill=\"#ff3b5c\"/><circle cx=\"5.6\" cy=\"0\" r=\"1.5\" fill=\"#eafcff\"/></g></g><g transform=\"translate(0 612)\"><g class=\"car\" style=\"animation-duration:49s;animation-delay:-18s\" transform=\"translate(760 0)\"><rect x=\"-63\" y=\"-0.6\" width=\"57.6\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.4\" fill=\"#ff3b5c\"/><circle cx=\"6.3\" cy=\"0\" r=\"1.7\" fill=\"#eafcff\"/></g></g><g fill=\"#100b2b\"><path d=\"M-40 1000V721L82 737V1000z\"/><rect x=\"92\" y=\"681\" width=\"113\" height=\"319\"/><rect x=\"139\" y=\"650\" width=\"45\" height=\"33\"/><rect x=\"155\" y=\"595\" width=\"2\" height=\"57\"/><rect x=\"224\" y=\"771\" width=\"100\" height=\"229\"/><rect x=\"329\" y=\"797\" width=\"77\" height=\"203\"/><rect x=\"375\" y=\"755\" width=\"2\" height=\"44\"/><rect x=\"401\" y=\"748\" width=\"92\" height=\"252\"/><rect x=\"457\" y=\"708\" width=\"2\" height=\"42\"/><rect x=\"514\" y=\"784\" width=\"97\" height=\"216\"/><rect x=\"619\" y=\"859\" width=\"63\" height=\"141\"/><rect x=\"704\" y=\"864\" width=\"107\" height=\"136\"/><path d=\"M822 1000V823L895 807V1000z\"/><rect x=\"911\" y=\"868\" width=\"59\" height=\"132\"/><rect x=\"923\" y=\"839\" width=\"32\" height=\"31\"/><path d=\"M980 1000V805L1077 823V1000z\"/><rect x=\"1013\" y=\"777\" width=\"53\" height=\"30\"/><path d=\"M1098 1000V874L1210 845V1000z\"/><path d=\"M1205 1000V769L1293 743V1000z\"/><rect x=\"1287\" y=\"770\" width=\"61\" height=\"230\"/><rect x=\"1366\" y=\"737\" width=\"90\" height=\"263\"/><rect x=\"1403\" y=\"700\" width=\"38\" height=\"39\"/><rect x=\"1418\" y=\"636\" width=\"2\" height=\"66\"/><rect x=\"1468\" y=\"712\" width=\"56\" height=\"288\"/><rect x=\"1536\" y=\"674\" width=\"75\" height=\"326\"/><rect x=\"1552\" y=\"645\" width=\"50\" height=\"31\"/><rect x=\"1563\" y=\"588\" width=\"2\" height=\"59\"/><rect x=\"1608\" y=\"815\" width=\"117\" height=\"185\"/></g><path fill=\"#a8ecff\" opacity=\"0.8\" d=\"M-23 731h4v6h-4zM43 731h4v6h-4zM65 866h4v6h-4zM-34 896h4v6h-4zM-23 896h4v6h-4zM-1 896h4v6h-4zM-34 911h4v6h-4zM-23 911h4v6h-4zM-12 926h4v6h-4zM65 926h4v6h-4zM65 941h4v6h-4zM-23 986h4v6h-4zM142 706h4v6h-4zM186 721h4v6h-4zM153 736h4v6h-4zM142 766h4v6h-4zM175 766h4v6h-4zM131 796h4v6h-4zM120 811h4v6h-4zM164 841h4v6h-4zM98 856h4v6h-4zM109 871h4v6h-4zM98 946h4v6h-4zM142 946h4v6h-4zM109 961h4v6h-4zM131 961h4v6h-4zM285 781h4v6h-4zM230 826h4v6h-4zM252 856h4v6h-4zM263 856h4v6h-4zM241 871h4v6h-4zM252 871h4v6h-4zM285 871h4v6h-4zM307 886h4v6h-4zM230 901h4v6h-4zM263 901h4v6h-4zM241 961h4v6h-4zM252 961h4v6h-4zM263 976h4v6h-4zM357 807h4v6h-4zM335 822h4v6h-4zM346 822h4v6h-4zM390 912h4v6h-4zM390 957h4v6h-4zM473 803h4v6h-4zM407 833h4v6h-4zM418 833h4v6h-4zM451 848h4v6h-4zM429 878h4v6h-4zM462 878h4v6h-4zM451 908h4v6h-4zM407 923h4v6h-4zM531 794h4v6h-4zM553 824h4v6h-4zM586 839h4v6h-4zM520 869h4v6h-4zM553 869h4v6h-4zM564 869h4v6h-4zM575 869h4v6h-4zM575 884h4v6h-4zM575 899h4v6h-4zM575 914h4v6h-4zM564 929h4v6h-4zM564 944h4v6h-4zM597 944h4v6h-4zM575 974h4v6h-4zM553 989h4v6h-4zM625 899h4v6h-4zM658 989h4v6h-4zM787 904h4v6h-4zM721 919h4v6h-4zM754 919h4v6h-4zM710 934h4v6h-4zM787 949h4v6h-4zM732 964h4v6h-4zM787 964h4v6h-4zM787 979h4v6h-4zM872 847h4v6h-4zM872 907h4v6h-4zM928 923h4v6h-4zM986 815h4v6h-4zM997 830h4v6h-4zM986 875h4v6h-4zM1030 875h4v6h-4zM1052 920h4v6h-4zM1019 950h4v6h-4zM1030 950h4v6h-4zM1041 950h4v6h-4zM1137 855h4v6h-4zM1148 870h4v6h-4zM1104 900h4v6h-4zM1115 915h4v6h-4zM1126 915h4v6h-4zM1126 960h4v6h-4zM1148 975h4v6h-4zM1255 768h4v6h-4zM1222 813h4v6h-4zM1277 813h4v6h-4zM1255 843h4v6h-4zM1244 873h4v6h-4zM1255 873h4v6h-4zM1277 873h4v6h-4zM1304 870h4v6h-4zM1326 885h4v6h-4zM1337 960h4v6h-4zM1427 822h4v6h-4zM1416 837h4v6h-4zM1372 852h4v6h-4zM1438 852h4v6h-4zM1416 882h4v6h-4zM1405 897h4v6h-4zM1383 927h4v6h-4zM1427 927h4v6h-4zM1405 942h4v6h-4zM1438 957h4v6h-4zM1394 972h4v6h-4zM1485 962h4v6h-4zM1542 684h4v6h-4zM1542 699h4v6h-4zM1586 729h4v6h-4zM1586 834h4v6h-4zM1597 849h4v6h-4zM1586 864h4v6h-4zM1564 909h4v6h-4zM1553 939h4v6h-4zM1586 969h4v6h-4zM1564 984h4v6h-4zM1575 984h4v6h-4zM1614 825h4v6h-4zM1658 825h4v6h-4zM1658 840h4v6h-4zM1713 840h4v6h-4zM1691 930h4v6h-4zM1625 960h4v6h-4z\"/><path fill=\"#ffc46b\" opacity=\"0.6\" d=\"M32 731h4v6h-4zM-23 746h4v6h-4zM65 746h4v6h-4zM-34 791h4v6h-4zM10 866h4v6h-4zM-1 881h4v6h-4zM43 911h4v6h-4zM-23 926h4v6h-4zM54 956h4v6h-4zM32 986h4v6h-4zM142 781h4v6h-4zM164 781h4v6h-4zM109 796h4v6h-4zM153 796h4v6h-4zM164 826h4v6h-4zM186 826h4v6h-4zM98 886h4v6h-4zM175 946h4v6h-4zM252 901h4v6h-4zM241 916h4v6h-4zM230 931h4v6h-4zM307 931h4v6h-4zM296 946h4v6h-4zM379 852h4v6h-4zM335 867h4v6h-4zM335 882h4v6h-4zM346 897h4v6h-4zM368 897h4v6h-4zM407 758h4v6h-4zM429 758h4v6h-4zM462 803h4v6h-4zM473 893h4v6h-4zM407 938h4v6h-4zM429 938h4v6h-4zM440 983h4v6h-4zM520 929h4v6h-4zM542 929h4v6h-4zM531 974h4v6h-4zM564 974h4v6h-4zM520 989h4v6h-4zM872 892h4v6h-4zM828 952h4v6h-4zM950 968h4v6h-4zM997 815h4v6h-4zM1030 815h4v6h-4zM997 845h4v6h-4zM1030 845h4v6h-4zM1030 890h4v6h-4zM1019 920h4v6h-4zM986 935h4v6h-4zM986 965h4v6h-4zM1137 930h4v6h-4zM1137 975h4v6h-4zM1244 798h4v6h-4zM1222 873h4v6h-4zM1233 903h4v6h-4zM1337 795h4v6h-4zM1315 810h4v6h-4zM1326 810h4v6h-4zM1293 840h4v6h-4zM1337 870h4v6h-4zM1304 915h4v6h-4zM1315 945h4v6h-4zM1383 807h4v6h-4zM1438 807h4v6h-4zM1394 822h4v6h-4zM1372 912h4v6h-4zM1416 957h4v6h-4zM1553 804h4v6h-4zM1575 849h4v6h-4zM1553 864h4v6h-4zM1575 924h4v6h-4zM1713 825h4v6h-4zM1636 870h4v6h-4zM1636 885h4v6h-4zM1680 885h4v6h-4zM1691 960h4v6h-4zM1713 960h4v6h-4z\"/><path fill=\"#ff6fa5\" opacity=\"0.3\" d=\"M54 731h4v6h-4zM-1 761h4v6h-4zM32 806h4v6h-4zM54 821h4v6h-4zM-34 851h4v6h-4zM54 851h4v6h-4zM120 691h4v6h-4zM186 766h4v6h-4zM164 871h4v6h-4zM98 901h4v6h-4zM120 901h4v6h-4zM120 931h4v6h-4zM274 796h4v6h-4zM241 886h4v6h-4zM274 931h4v6h-4zM357 852h4v6h-4zM418 818h4v6h-4zM451 818h4v6h-4zM440 863h4v6h-4zM451 863h4v6h-4zM418 878h4v6h-4zM473 923h4v6h-4zM407 983h4v6h-4zM575 809h4v6h-4zM542 824h4v6h-4zM586 899h4v6h-4zM710 889h4v6h-4zM743 889h4v6h-4zM754 889h4v6h-4zM721 964h4v6h-4zM754 964h4v6h-4zM798 979h4v6h-4zM1008 845h4v6h-4zM986 860h4v6h-4zM1063 890h4v6h-4zM1041 935h4v6h-4zM1052 935h4v6h-4zM1052 950h4v6h-4zM1192 855h4v6h-4zM1137 900h4v6h-4zM1137 915h4v6h-4zM1159 915h4v6h-4zM1255 888h4v6h-4zM1211 918h4v6h-4zM1244 918h4v6h-4zM1255 948h4v6h-4zM1293 810h4v6h-4zM1304 825h4v6h-4zM1372 837h4v6h-4zM1438 912h4v6h-4zM1438 972h4v6h-4zM1586 714h4v6h-4zM1553 729h4v6h-4zM1575 759h4v6h-4zM1597 759h4v6h-4zM1542 969h4v6h-4zM1691 855h4v6h-4zM1625 885h4v6h-4zM1636 960h4v6h-4zM1625 975h4v6h-4zM1647 975h4v6h-4z\"/><rect class=\"fl\" style=\"animation-delay:-0s;animation-duration:7s\" x=\"-23\" y=\"866\" width=\"4\" height=\"6\" fill=\"#ffc46b\"/><rect class=\"fl\" style=\"animation-delay:-1.9s;animation-duration:10s\" x=\"98\" y=\"706\" width=\"4\" height=\"6\" fill=\"#a8ecff\"/><rect class=\"fl\" style=\"animation-delay:-3.8s;animation-duration:13s\" x=\"484\" y=\"878\" width=\"4\" height=\"6\" fill=\"#a8ecff\"/><rect class=\"fl\" style=\"animation-delay:-5.7s;animation-duration:7s\" x=\"542\" y=\"944\" width=\"4\" height=\"6\" fill=\"#ff6fa5\"/><rect class=\"fl\" style=\"animation-delay:-7.6s;animation-duration:10s\" x=\"754\" y=\"949\" width=\"4\" height=\"6\" fill=\"#a8ecff\"/><rect class=\"fl\" style=\"animation-delay:-9.5s;animation-duration:13s\" x=\"839\" y=\"832\" width=\"4\" height=\"6\" fill=\"#ffc46b\"/><rect class=\"fl\" style=\"animation-delay:-11.4s;animation-duration:7s\" x=\"1383\" y=\"897\" width=\"4\" height=\"6\" fill=\"#ffc46b\"/><rect class=\"fl\" style=\"animation-delay:-13.3s;animation-duration:10s\" x=\"1625\" y=\"825\" width=\"4\" height=\"6\" fill=\"#a8ecff\"/><rect class=\"fl\" style=\"animation-delay:-15.2s;animation-duration:13s\" x=\"1680\" y=\"915\" width=\"4\" height=\"6\" fill=\"#ffc46b\"/><g><rect x=\"409\" y=\"774\" width=\"76\" height=\"60\" fill=\"url(#nr-holo)\"/><clipPath id=\"nr-hc\"><rect x=\"409\" y=\"774\" width=\"76\" height=\"60\"/></clipPath><g clip-path=\"url(#nr-hc)\"><rect class=\"scan\" x=\"409\" y=\"774\" width=\"76\" height=\"3\" fill=\"#fff\" opacity=\".35\"/><path d=\"M417 818l21 -20l19 12l22 -22\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1.6\" opacity=\".6\"/></g><g fill=\"none\" stroke=\"#ff2a6d\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M409 774h76v60h-76z\" stroke-width=\"7.8\" opacity=\"0.1\"/><path d=\"M409 774h76v60h-76z\" stroke-width=\"3.6\" opacity=\"0.3\"/><path d=\"M409 774h76v60h-76z\" stroke-width=\"1.2\"/></g></g><g class=\"sg\"><ellipse cx=\"148\" cy=\"743\" rx=\"46\" ry=\"63\" fill=\"url(#nr-g-2de2e6)\"/><g fill=\"none\" stroke=\"#2de2e6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"10.4\" opacity=\"0.1\"/><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"4.8\" opacity=\"0.3\"/><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"1.6\"/></g></g><g><ellipse cx=\"1249\" cy=\"794\" rx=\"46\" ry=\"52\" fill=\"url(#nr-g-ffc857)\"/><g fill=\"none\" stroke=\"#ffc857\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"10.4\" opacity=\"0.1\"/><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"4.8\" opacity=\"0.3\"/><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"1.6\"/></g></g><g class=\"sg\"><ellipse cx=\"1496\" cy=\"785\" rx=\"46\" ry=\"74\" fill=\"url(#nr-g-ff2a6d)\"/><g fill=\"none\" stroke=\"#ff2a6d\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"10.4\" opacity=\"0.1\"/><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"4.8\" opacity=\"0.3\"/><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"1.6\"/></g></g><rect y=\"640\" width=\"1600\" height=\"360\" fill=\"url(#nr-hz2)\"/><g transform=\"translate(0 688)\"><g class=\"car\" style=\"animation-duration:40s;animation-delay:-12s\" transform=\"translate(300 0)\"><rect x=\"-70\" y=\"-0.6\" width=\"64\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.5\" fill=\"#ff3b5c\"/><circle cx=\"7\" cy=\"0\" r=\"1.9\" fill=\"#eafcff\"/></g></g><g transform=\"translate(0 726)\"><g class=\"car r\" style=\"animation-duration:53s;animation-delay:-41s\" transform=\"translate(1340 0)\"><rect x=\"-70\" y=\"-0.6\" width=\"64\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.5\" fill=\"#ff3b5c\"/><circle cx=\"7\" cy=\"0\" r=\"1.9\" fill=\"#eafcff\"/></g></g><g fill=\"#06051a\"><rect x=\"-40\" y=\"874\" width=\"168\" height=\"126\"/><rect x=\"130\" y=\"883\" width=\"164\" height=\"117\"/><rect x=\"149\" y=\"851\" width=\"109\" height=\"34\"/><rect x=\"209\" y=\"825\" width=\"2\" height=\"28\"/><path d=\"M313 1000V820L433 848V1000z\"/><rect x=\"458\" y=\"912\" width=\"80\" height=\"88\"/><rect x=\"465\" y=\"896\" width=\"53\" height=\"18\"/><rect x=\"490\" y=\"862\" width=\"2\" height=\"36\"/><rect x=\"560\" y=\"884\" width=\"121\" height=\"116\"/><rect x=\"573\" y=\"853\" width=\"56\" height=\"33\"/><rect x=\"692\" y=\"873\" width=\"87\" height=\"127\"/><rect x=\"800\" y=\"918\" width=\"140\" height=\"82\"/><rect x=\"901\" y=\"878\" width=\"2\" height=\"42\"/><rect x=\"979\" y=\"898\" width=\"123\" height=\"102\"/><rect x=\"1000\" y=\"876\" width=\"55\" height=\"24\"/><rect x=\"1013\" y=\"818\" width=\"2\" height=\"60\"/><path d=\"M1168 1000V764L1318 793V1000z\"/><rect x=\"1230\" y=\"749\" width=\"74\" height=\"17\"/><rect x=\"1359\" y=\"884\" width=\"89\" height=\"116\"/><rect x=\"1484\" y=\"909\" width=\"99\" height=\"91\"/><rect x=\"1608\" y=\"887\" width=\"145\" height=\"113\"/></g><circle class=\"bk\" style=\"animation-delay:-0s\" cx=\"210\" cy=\"825\" r=\"2.6\" fill=\"#ff3b5c\"/><circle class=\"bk\" style=\"animation-delay:-0.7s\" cx=\"902\" cy=\"878\" r=\"2.6\" fill=\"#ff3b5c\"/><rect x=\"1168\" y=\"764\" width=\"150\" height=\"240\" fill=\"#06051a\"/><path fill=\"#a8ecff\" opacity=\"0.8\" d=\"M10 981h5v8h-5zM152 895h5v8h-5zM194 914h5v8h-5zM208 914h5v8h-5zM208 933h5v8h-5zM405 889h5v8h-5zM377 927h5v8h-5zM349 965h5v8h-5zM480 924h5v8h-5zM508 943h5v8h-5zM508 981h5v8h-5zM568 896h5v8h-5zM666 915h5v8h-5zM596 934h5v8h-5zM610 953h5v8h-5zM920 930h5v8h-5zM892 949h5v8h-5zM906 968h5v8h-5zM808 987h5v8h-5zM1288 795h5v8h-5zM1190 852h5v8h-5zM1190 909h5v8h-5zM1274 909h5v8h-5zM1246 966h5v8h-5zM1232 985h5v8h-5zM1562 978h5v8h-5zM1686 956h5v8h-5z\"/><path fill=\"#ffc46b\" opacity=\"0.6\" d=\"M24 886h5v8h-5zM10 905h5v8h-5zM80 905h5v8h-5zM278 914h5v8h-5zM278 952h5v8h-5zM194 971h5v8h-5zM391 832h5v8h-5zM363 851h5v8h-5zM377 851h5v8h-5zM405 851h5v8h-5zM363 908h5v8h-5zM480 981h5v8h-5zM666 934h5v8h-5zM582 972h5v8h-5zM652 972h5v8h-5zM836 949h5v8h-5zM920 949h5v8h-5zM1085 910h5v8h-5zM1218 776h5v8h-5zM1204 814h5v8h-5zM1260 852h5v8h-5zM1204 871h5v8h-5zM1409 972h5v8h-5zM1616 937h5v8h-5zM1658 937h5v8h-5zM1714 937h5v8h-5zM1658 956h5v8h-5z\"/><path fill=\"#ff6fa5\" opacity=\"0.3\" d=\"M349 851h5v8h-5zM405 870h5v8h-5zM363 965h5v8h-5zM522 943h5v8h-5zM522 962h5v8h-5zM808 930h5v8h-5zM878 968h5v8h-5zM1043 929h5v8h-5zM1015 967h5v8h-5zM1302 776h5v8h-5zM1232 890h5v8h-5zM1409 953h5v8h-5zM1644 956h5v8h-5zM1714 956h5v8h-5z\"/><rect class=\"fl\" style=\"animation-delay:-0s;animation-duration:7s\" x=\"1288\" y=\"776\" width=\"5\" height=\"8\" fill=\"#a8ecff\"/><path d=\"M1168 764h150\" stroke=\"#2de2e6\" stroke-width=\"1.4\" opacity=\"0.6\"/><g transform=\"translate(1262 764) scale(1.55)\" fill=\"#04030f\" stroke=\"#ff5c93\" stroke-opacity=\"0.6\" stroke-width=\"0.7\"><path class=\"tail\" d=\"M8 -3.5C20 -3 27 -6 26 -13C25.6 -16 22 -16 22.4 -13C22.8 -9.5 17 -8.5 8 -8.5z\"/><path d=\"M-11 0C-14 -12 -11 -22 -5 -26.5C-8.8 -29 -10 -33.5 -8.6 -37.5L-9.5 -47L-3.4 -42.4C-1.2 -43.1 1.2 -43.1 3.4 -42.4L9.5 -47L8.6 -37.5C10 -33.5 8.8 -29 5 -26.5C11 -22 14 -12 11 0z\"/><path class=\"ear\" d=\"M3.4 -42.4L9.5 -47L8.6 -37.5z\"/></g><rect class=\"rain b\" x=\"-300\" y=\"-340\" width=\"2200\" height=\"1700\" fill=\"url(#nr-rain)\" opacity=\"0.1\"/><rect class=\"rain\" x=\"-300\" y=\"-340\" width=\"2200\" height=\"1700\" fill=\"url(#nr-rain2)\" opacity=\"0.2\"/><rect width=\"1600\" height=\"1000\" fill=\"url(#nr-calm)\"/></svg>"; }
function neonRainLightSvg() { return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1600 1000\" width=\"100%\" height=\"100%\" preserveAspectRatio=\"xMidYMid slice\"><style>.rain{animation:nr-rain 1.15s linear infinite}.rain.b{animation-duration:1.9s}.fl{animation:nr-fl 9s steps(1,end) infinite}.bk{animation:nr-bk 2.6s steps(1,end) infinite}.sg{animation:nr-sg 11s steps(1,end) infinite}.car{animation:nr-fly 46s linear infinite}.car.r{animation-name:nr-flyr}.train{animation:nr-train 52s linear infinite}.beam{transform-box:fill-box;transform-origin:50% 100%;animation:nr-sway 34s ease-in-out infinite alternate}.beam.b{animation-duration:47s;animation-direction:alternate-reverse}.scan{animation:nr-scan 7s linear infinite}.tail{transform-box:fill-box;transform-origin:0% 100%;animation:nr-tail 5.5s ease-in-out infinite alternate}.ear{transform-box:fill-box;transform-origin:50% 100%;animation:nr-ear 13s ease-in-out infinite}.pulse{animation:nr-pulse 9s ease-in-out infinite alternate}@keyframes nr-rain{from{transform:translateY(0)}to{transform:translateY(160px)}}@keyframes nr-fl{0%,100%{opacity:.85}41%{opacity:.15}44%{opacity:.8}47%{opacity:.2}52%{opacity:.85}}@keyframes nr-bk{0%,100%{opacity:1}55%{opacity:.08}}@keyframes nr-sg{0%,100%{opacity:1}62%{opacity:.25}63.5%{opacity:1}65%{opacity:.35}66%{opacity:1}88%{opacity:.6}89%{opacity:1}}@keyframes nr-fly{from{transform:translateX(-260px)}to{transform:translateX(1860px)}}@keyframes nr-flyr{from{transform:translateX(1860px) scaleX(-1)}to{transform:translateX(-260px) scaleX(-1)}}@keyframes nr-train{0%{transform:translateX(-320px)}38%,100%{transform:translateX(1900px)}}@keyframes nr-sway{from{transform:rotate(-7deg)}to{transform:rotate(8deg)}}@keyframes nr-scan{from{transform:translateY(0)}to{transform:translateY(58px)}}@keyframes nr-tail{from{transform:rotate(-7deg)}to{transform:rotate(9deg)}}@keyframes nr-ear{0%,91%,100%{transform:rotate(0)}94%{transform:rotate(-14deg)}97%{transform:rotate(4deg)}}@keyframes nr-pulse{from{opacity:.75}to{opacity:1}}[data-paused] *{animation-play-state:paused!important}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs><linearGradient id=\"nr-sky\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#e6e7f9\"/><stop offset=\"0.5\" stop-color=\"#ece4f4\"/><stop offset=\"0.82\" stop-color=\"#f7dbe6\"/><stop offset=\"1\" stop-color=\"#fbd3dc\"/></linearGradient><radialGradient id=\"nr-glow1\"><stop offset=\"0\" stop-color=\"#ff7aa8\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#ff7aa8\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-glow2\"><stop offset=\"0\" stop-color=\"#6fd6e3\" stop-opacity=\"0.2\"/><stop offset=\"1\" stop-color=\"#6fd6e3\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-00899a\"><stop offset=\"0\" stop-color=\"#00899a\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#00899a\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-d81b60\"><stop offset=\"0\" stop-color=\"#d81b60\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#d81b60\" stop-opacity=\"0\"/></radialGradient><radialGradient id=\"nr-g-c77700\"><stop offset=\"0\" stop-color=\"#c77700\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#c77700\" stop-opacity=\"0\"/></radialGradient><linearGradient id=\"nr-hz1\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#ffffff\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#ffffff\" stop-opacity=\"0.5\"/></linearGradient><linearGradient id=\"nr-hz2\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#f6dfee\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#f6dfee\" stop-opacity=\"0.5\"/></linearGradient><linearGradient id=\"nr-beam\" x1=\"0\" y1=\"1\" x2=\"0\" y2=\"0\"><stop offset=\"0\" stop-color=\"#ffffff\" stop-opacity=\"0.3\"/><stop offset=\"1\" stop-color=\"#ffffff\" stop-opacity=\"0\"/></linearGradient><linearGradient id=\"nr-trail\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#d81b60\" stop-opacity=\"0\"/><stop offset=\"1\" stop-color=\"#d81b60\" stop-opacity=\".7\"/></linearGradient><linearGradient id=\"nr-holo\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"1\"><stop offset=\"0\" stop-color=\"#d81b60\" stop-opacity=\".55\"/><stop offset=\"1\" stop-color=\"#6a4bd6\" stop-opacity=\".35\"/></linearGradient><radialGradient id=\"nr-calm\" cx=\".5\" cy=\".46\" r=\".62\"><stop offset=\"0\" stop-color=\"#f4f2fb\" stop-opacity=\"0.3\"/><stop offset=\".6\" stop-color=\"#f4f2fb\" stop-opacity=\"0.1\"/><stop offset=\"1\" stop-color=\"#f4f2fb\" stop-opacity=\"0\"/></radialGradient><pattern id=\"nr-rain\" width=\"120\" height=\"160\" patternUnits=\"userSpaceOnUse\" patternTransform=\"skewX(-11)\"><path d=\"M12 6v34M47 70v46M83 22v26M104 104v38M30 128v22M66 0v14\" stroke=\"#57548f\" stroke-width=\"1\" stroke-linecap=\"round\" fill=\"none\"/></pattern><pattern id=\"nr-rain2\" width=\"170\" height=\"160\" patternUnits=\"userSpaceOnUse\" patternTransform=\"skewX(-11)\"><path d=\"M20 30v56M96 96v60M140 10v44M60 120v30\" stroke=\"#57548f\" stroke-width=\"1.4\" stroke-linecap=\"round\" fill=\"none\"/></pattern></defs><rect width=\"1600\" height=\"1000\" fill=\"url(#nr-sky)\"/><ellipse class=\"pulse\" cx=\"860\" cy=\"960\" rx=\"1050\" ry=\"360\" fill=\"url(#nr-glow1)\"/><ellipse cx=\"180\" cy=\"900\" rx=\"620\" ry=\"300\" fill=\"url(#nr-glow2)\"/><path class=\"beam\" d=\"M318 740l-46 -640h92z\" fill=\"url(#nr-beam)\"/><path class=\"beam b\" d=\"M1296 760l-58 -620h116z\" fill=\"url(#nr-beam)\"/><g fill=\"#d7d5ee\"><path d=\"M70 1000V402l14 -34h34l14 34V1000z\"/><rect x=\"100\" y=\"300\" width=\"3\" height=\"70\"/><path d=\"M1436 1000V452l22 -26h40l22 26V1000z\"/><rect x=\"1476\" y=\"356\" width=\"3\" height=\"72\"/></g><path d=\"M76 440h50M76 520h50M76 600h50M1442 500h72M1442 590h72\" stroke=\"#00899a\" stroke-width=\"1.5\" opacity=\"0.5\"/><circle class=\"bk\" cx=\"101.5\" cy=\"298\" r=\"2.6\" fill=\"#d81b60\"/><circle class=\"bk\" style=\"animation-delay:-1.2s\" cx=\"1477.5\" cy=\"354\" r=\"2.6\" fill=\"#d81b60\"/><g fill=\"#d7d5ee\"><rect x=\"-40\" y=\"712\" width=\"66\" height=\"288\"/><rect x=\"-18\" y=\"679\" width=\"36\" height=\"35\"/><path d=\"M30 1000V738L117 766V1000z\"/><rect x=\"111\" y=\"613\" width=\"98\" height=\"387\"/><rect x=\"204\" y=\"620\" width=\"69\" height=\"380\"/><rect x=\"266\" y=\"657\" width=\"104\" height=\"343\"/><rect x=\"368\" y=\"766\" width=\"48\" height=\"234\"/><path d=\"M421 1000V794L493 781V1000z\"/><rect x=\"492\" y=\"692\" width=\"51\" height=\"308\"/><rect x=\"509\" y=\"642\" width=\"2\" height=\"52\"/><rect x=\"548\" y=\"652\" width=\"49\" height=\"348\"/><rect x=\"567\" y=\"627\" width=\"24\" height=\"27\"/><rect x=\"582\" y=\"572\" width=\"2\" height=\"57\"/><rect x=\"607\" y=\"780\" width=\"53\" height=\"220\"/><rect x=\"639\" y=\"707\" width=\"2\" height=\"75\"/><rect x=\"672\" y=\"733\" width=\"86\" height=\"267\"/><rect x=\"693\" y=\"674\" width=\"2\" height=\"61\"/><rect x=\"751\" y=\"751\" width=\"82\" height=\"249\"/><rect x=\"837\" y=\"800\" width=\"49\" height=\"200\"/><rect x=\"852\" y=\"784\" width=\"29\" height=\"18\"/><rect x=\"879\" y=\"676\" width=\"81\" height=\"324\"/><rect x=\"956\" y=\"739\" width=\"64\" height=\"261\"/><rect x=\"1016\" y=\"784\" width=\"80\" height=\"216\"/><rect x=\"1106\" y=\"678\" width=\"65\" height=\"322\"/><rect x=\"1133\" y=\"652\" width=\"30\" height=\"28\"/><rect x=\"1189\" y=\"741\" width=\"89\" height=\"259\"/><rect x=\"1273\" y=\"634\" width=\"83\" height=\"366\"/><rect x=\"1368\" y=\"664\" width=\"58\" height=\"336\"/><rect x=\"1421\" y=\"568\" width=\"81\" height=\"432\"/><rect x=\"1496\" y=\"735\" width=\"82\" height=\"265\"/><rect x=\"1512\" y=\"706\" width=\"35\" height=\"31\"/><rect x=\"1589\" y=\"623\" width=\"59\" height=\"377\"/></g><path fill=\"#ffffff\" opacity=\"0.5\" d=\"M-36 965h3v3h-3zM5 896h3v3h-3zM15 763h3v3h-3zM17 781h3v3h-3zM-12 822h3v3h-3zM-6 811h3v3h-3zM-9 890h3v3h-3zM45 951h3v3h-3zM84 864h3v3h-3zM85 936h3v3h-3zM44 931h3v3h-3zM54 789h3v3h-3zM50 753h3v3h-3zM53 897h3v3h-3zM93 952h3v3h-3zM198 695h3v3h-3zM193 926h3v3h-3zM175 957h3v3h-3zM159 700h3v3h-3zM185 901h3v3h-3zM131 631h3v3h-3zM116 992h3v3h-3zM198 673h3v3h-3zM182 692h3v3h-3zM170 720h3v3h-3zM142 635h3v3h-3zM147 729h3v3h-3zM152 877h3v3h-3zM145 921h3v3h-3zM228 760h3v3h-3zM242 842h3v3h-3zM261 695h3v3h-3zM211 809h3v3h-3zM265 862h3v3h-3zM250 926h3v3h-3zM260 892h3v3h-3zM234 884h3v3h-3zM216 900h3v3h-3zM217 896h3v3h-3zM335 674h3v3h-3zM326 758h3v3h-3zM347 667h3v3h-3zM289 753h3v3h-3zM288 907h3v3h-3zM349 726h3v3h-3zM341 696h3v3h-3zM311 930h3v3h-3zM337 949h3v3h-3zM331 719h3v3h-3zM341 694h3v3h-3zM301 762h3v3h-3zM305 686h3v3h-3zM378 903h3v3h-3zM400 917h3v3h-3zM373 968h3v3h-3zM376 887h3v3h-3zM445 945h3v3h-3zM487 918h3v3h-3zM463 920h3v3h-3zM437 966h3v3h-3zM442 904h3v3h-3zM457 925h3v3h-3zM526 959h3v3h-3zM511 967h3v3h-3zM512 986h3v3h-3zM508 929h3v3h-3zM504 913h3v3h-3zM503 900h3v3h-3zM580 821h3v3h-3zM556 783h3v3h-3zM579 697h3v3h-3zM565 815h3v3h-3zM559 739h3v3h-3zM575 733h3v3h-3zM627 823h3v3h-3zM640 844h3v3h-3zM617 889h3v3h-3zM642 829h3v3h-3zM704 823h3v3h-3zM731 947h3v3h-3zM719 956h3v3h-3zM701 923h3v3h-3zM716 788h3v3h-3zM722 750h3v3h-3zM719 975h3v3h-3zM732 750h3v3h-3zM804 843h3v3h-3zM821 918h3v3h-3zM792 890h3v3h-3zM763 787h3v3h-3zM784 983h3v3h-3zM768 780h3v3h-3zM788 828h3v3h-3zM843 854h3v3h-3zM858 841h3v3h-3zM868 981h3v3h-3zM916 891h3v3h-3zM902 958h3v3h-3zM948 976h3v3h-3zM946 851h3v3h-3zM894 826h3v3h-3zM890 777h3v3h-3zM937 721h3v3h-3zM917 692h3v3h-3zM894 817h3v3h-3zM893 995h3v3h-3zM1014 803h3v3h-3zM964 814h3v3h-3zM967 863h3v3h-3zM960 833h3v3h-3zM995 853h3v3h-3zM977 906h3v3h-3zM1036 803h3v3h-3zM1087 973h3v3h-3zM1050 820h3v3h-3zM1040 859h3v3h-3zM1026 838h3v3h-3zM1045 871h3v3h-3zM1150 842h3v3h-3zM1143 791h3v3h-3zM1128 914h3v3h-3zM1142 777h3v3h-3zM1127 863h3v3h-3zM1161 695h3v3h-3zM1126 704h3v3h-3zM1110 695h3v3h-3zM1257 890h3v3h-3zM1217 880h3v3h-3zM1253 811h3v3h-3zM1250 776h3v3h-3zM1248 917h3v3h-3zM1256 888h3v3h-3zM1243 997h3v3h-3zM1257 827h3v3h-3zM1304 759h3v3h-3zM1320 743h3v3h-3zM1294 849h3v3h-3zM1321 669h3v3h-3zM1293 649h3v3h-3zM1286 962h3v3h-3zM1309 862h3v3h-3zM1297 670h3v3h-3zM1287 982h3v3h-3zM1325 901h3v3h-3zM1313 948h3v3h-3zM1387 822h3v3h-3zM1374 907h3v3h-3zM1383 752h3v3h-3zM1389 900h3v3h-3zM1372 806h3v3h-3zM1395 840h3v3h-3zM1407 837h3v3h-3zM1456 593h3v3h-3zM1464 687h3v3h-3zM1470 669h3v3h-3zM1425 747h3v3h-3zM1473 618h3v3h-3zM1485 718h3v3h-3zM1489 911h3v3h-3zM1450 703h3v3h-3zM1489 973h3v3h-3zM1425 622h3v3h-3zM1458 994h3v3h-3zM1436 649h3v3h-3zM1476 876h3v3h-3zM1505 944h3v3h-3zM1502 896h3v3h-3zM1538 862h3v3h-3zM1510 822h3v3h-3zM1549 909h3v3h-3zM1563 819h3v3h-3zM1536 817h3v3h-3zM1505 962h3v3h-3zM1639 989h3v3h-3zM1625 702h3v3h-3zM1626 889h3v3h-3zM1629 639h3v3h-3zM1636 930h3v3h-3zM1638 980h3v3h-3zM1637 960h3v3h-3zM1607 674h3v3h-3z\"/><g fill=\"#c9c6e6\"><rect x=\"-10\" y=\"752\" width=\"1620\" height=\"4\"/><rect x=\"60\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"250\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"440\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"630\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"820\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1010\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1200\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1390\" y=\"754\" width=\"5\" height=\"250\"/><rect x=\"1580\" y=\"754\" width=\"5\" height=\"250\"/></g><g class=\"train\" transform=\"translate(520 0)\"><path fill=\"#5d5aa0\" opacity=\".9\" d=\"M0 745h9v4h-9zM13 745h9v4h-9zM26 745h9v4h-9zM39 745h9v4h-9zM52 745h9v4h-9zM65 745h9v4h-9zM78 745h9v4h-9zM91 745h9v4h-9zM104 745h9v4h-9zM117 745h9v4h-9z\"/><path d=\"M0 751h126\" stroke=\"#5d5aa0\" stroke-width=\"1\" opacity=\".5\"/></g><rect y=\"560\" width=\"1600\" height=\"440\" fill=\"url(#nr-hz1)\"/><g transform=\"translate(0 486)\"><g class=\"car\" style=\"animation-duration:58s;animation-delay:-7s\" transform=\"translate(420 0)\"><rect x=\"-56\" y=\"-0.6\" width=\"51.2\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.2\" fill=\"#d81b60\"/><circle cx=\"5.6\" cy=\"0\" r=\"1.5\" fill=\"#3d3a78\"/></g></g><g transform=\"translate(0 540)\"><g class=\"car r\" style=\"animation-duration:71s;animation-delay:-30s\" transform=\"translate(1180 0)\"><rect x=\"-56\" y=\"-0.6\" width=\"51.2\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.2\" fill=\"#d81b60\"/><circle cx=\"5.6\" cy=\"0\" r=\"1.5\" fill=\"#3d3a78\"/></g></g><g transform=\"translate(0 612)\"><g class=\"car\" style=\"animation-duration:49s;animation-delay:-18s\" transform=\"translate(760 0)\"><rect x=\"-63\" y=\"-0.6\" width=\"57.6\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.4\" fill=\"#d81b60\"/><circle cx=\"6.3\" cy=\"0\" r=\"1.7\" fill=\"#3d3a78\"/></g></g><g fill=\"#c2c0e2\"><path d=\"M-40 1000V721L82 737V1000z\"/><rect x=\"92\" y=\"681\" width=\"113\" height=\"319\"/><rect x=\"139\" y=\"650\" width=\"45\" height=\"33\"/><rect x=\"155\" y=\"595\" width=\"2\" height=\"57\"/><rect x=\"224\" y=\"771\" width=\"100\" height=\"229\"/><rect x=\"329\" y=\"797\" width=\"77\" height=\"203\"/><rect x=\"375\" y=\"755\" width=\"2\" height=\"44\"/><rect x=\"401\" y=\"748\" width=\"92\" height=\"252\"/><rect x=\"457\" y=\"708\" width=\"2\" height=\"42\"/><rect x=\"514\" y=\"784\" width=\"97\" height=\"216\"/><rect x=\"619\" y=\"859\" width=\"63\" height=\"141\"/><rect x=\"704\" y=\"864\" width=\"107\" height=\"136\"/><path d=\"M822 1000V823L895 807V1000z\"/><rect x=\"911\" y=\"868\" width=\"59\" height=\"132\"/><rect x=\"923\" y=\"839\" width=\"32\" height=\"31\"/><path d=\"M980 1000V805L1077 823V1000z\"/><rect x=\"1013\" y=\"777\" width=\"53\" height=\"30\"/><path d=\"M1098 1000V874L1210 845V1000z\"/><path d=\"M1205 1000V769L1293 743V1000z\"/><rect x=\"1287\" y=\"770\" width=\"61\" height=\"230\"/><rect x=\"1366\" y=\"737\" width=\"90\" height=\"263\"/><rect x=\"1403\" y=\"700\" width=\"38\" height=\"39\"/><rect x=\"1418\" y=\"636\" width=\"2\" height=\"66\"/><rect x=\"1468\" y=\"712\" width=\"56\" height=\"288\"/><rect x=\"1536\" y=\"674\" width=\"75\" height=\"326\"/><rect x=\"1552\" y=\"645\" width=\"50\" height=\"31\"/><rect x=\"1563\" y=\"588\" width=\"2\" height=\"59\"/><rect x=\"1608\" y=\"815\" width=\"117\" height=\"185\"/></g><path fill=\"#ffffff\" opacity=\"0.7\" d=\"M-23 731h4v6h-4zM43 731h4v6h-4zM65 866h4v6h-4zM-34 896h4v6h-4zM-23 896h4v6h-4zM-1 896h4v6h-4zM-34 911h4v6h-4zM-23 911h4v6h-4zM-12 926h4v6h-4zM65 926h4v6h-4zM65 941h4v6h-4zM-23 986h4v6h-4zM142 706h4v6h-4zM186 721h4v6h-4zM153 736h4v6h-4zM142 766h4v6h-4zM175 766h4v6h-4zM131 796h4v6h-4zM120 811h4v6h-4zM164 841h4v6h-4zM98 856h4v6h-4zM109 871h4v6h-4zM98 946h4v6h-4zM142 946h4v6h-4zM109 961h4v6h-4zM131 961h4v6h-4zM285 781h4v6h-4zM230 826h4v6h-4zM252 856h4v6h-4zM263 856h4v6h-4zM241 871h4v6h-4zM252 871h4v6h-4zM285 871h4v6h-4zM307 886h4v6h-4zM230 901h4v6h-4zM263 901h4v6h-4zM241 961h4v6h-4zM252 961h4v6h-4zM263 976h4v6h-4zM357 807h4v6h-4zM335 822h4v6h-4zM346 822h4v6h-4zM390 912h4v6h-4zM390 957h4v6h-4zM473 803h4v6h-4zM407 833h4v6h-4zM418 833h4v6h-4zM451 848h4v6h-4zM429 878h4v6h-4zM462 878h4v6h-4zM451 908h4v6h-4zM407 923h4v6h-4zM531 794h4v6h-4zM553 824h4v6h-4zM586 839h4v6h-4zM520 869h4v6h-4zM553 869h4v6h-4zM564 869h4v6h-4zM575 869h4v6h-4zM575 884h4v6h-4zM575 899h4v6h-4zM575 914h4v6h-4zM564 929h4v6h-4zM564 944h4v6h-4zM597 944h4v6h-4zM575 974h4v6h-4zM553 989h4v6h-4zM625 899h4v6h-4zM658 989h4v6h-4zM787 904h4v6h-4zM721 919h4v6h-4zM754 919h4v6h-4zM710 934h4v6h-4zM787 949h4v6h-4zM732 964h4v6h-4zM787 964h4v6h-4zM787 979h4v6h-4zM872 847h4v6h-4zM872 907h4v6h-4zM928 923h4v6h-4zM986 815h4v6h-4zM997 830h4v6h-4zM986 875h4v6h-4zM1030 875h4v6h-4zM1052 920h4v6h-4zM1019 950h4v6h-4zM1030 950h4v6h-4zM1041 950h4v6h-4zM1137 855h4v6h-4zM1148 870h4v6h-4zM1104 900h4v6h-4zM1115 915h4v6h-4zM1126 915h4v6h-4zM1126 960h4v6h-4zM1148 975h4v6h-4zM1255 768h4v6h-4zM1222 813h4v6h-4zM1277 813h4v6h-4zM1255 843h4v6h-4zM1244 873h4v6h-4zM1255 873h4v6h-4zM1277 873h4v6h-4zM1304 870h4v6h-4zM1326 885h4v6h-4zM1337 960h4v6h-4zM1427 822h4v6h-4zM1416 837h4v6h-4zM1372 852h4v6h-4zM1438 852h4v6h-4zM1416 882h4v6h-4zM1405 897h4v6h-4zM1383 927h4v6h-4zM1427 927h4v6h-4zM1405 942h4v6h-4zM1438 957h4v6h-4zM1394 972h4v6h-4zM1485 962h4v6h-4zM1542 684h4v6h-4zM1542 699h4v6h-4zM1586 729h4v6h-4zM1586 834h4v6h-4zM1597 849h4v6h-4zM1586 864h4v6h-4zM1564 909h4v6h-4zM1553 939h4v6h-4zM1586 969h4v6h-4zM1564 984h4v6h-4zM1575 984h4v6h-4zM1614 825h4v6h-4zM1658 825h4v6h-4zM1658 840h4v6h-4zM1713 840h4v6h-4zM1691 930h4v6h-4zM1625 960h4v6h-4z\"/><path fill=\"#6f6aa8\" opacity=\"0.5\" d=\"M32 731h4v6h-4zM-23 746h4v6h-4zM65 746h4v6h-4zM-34 791h4v6h-4zM10 866h4v6h-4zM-1 881h4v6h-4zM43 911h4v6h-4zM-23 926h4v6h-4zM54 956h4v6h-4zM32 986h4v6h-4zM142 781h4v6h-4zM164 781h4v6h-4zM109 796h4v6h-4zM153 796h4v6h-4zM164 826h4v6h-4zM186 826h4v6h-4zM98 886h4v6h-4zM175 946h4v6h-4zM252 901h4v6h-4zM241 916h4v6h-4zM230 931h4v6h-4zM307 931h4v6h-4zM296 946h4v6h-4zM379 852h4v6h-4zM335 867h4v6h-4zM335 882h4v6h-4zM346 897h4v6h-4zM368 897h4v6h-4zM407 758h4v6h-4zM429 758h4v6h-4zM462 803h4v6h-4zM473 893h4v6h-4zM407 938h4v6h-4zM429 938h4v6h-4zM440 983h4v6h-4zM520 929h4v6h-4zM542 929h4v6h-4zM531 974h4v6h-4zM564 974h4v6h-4zM520 989h4v6h-4zM872 892h4v6h-4zM828 952h4v6h-4zM950 968h4v6h-4zM997 815h4v6h-4zM1030 815h4v6h-4zM997 845h4v6h-4zM1030 845h4v6h-4zM1030 890h4v6h-4zM1019 920h4v6h-4zM986 935h4v6h-4zM986 965h4v6h-4zM1137 930h4v6h-4zM1137 975h4v6h-4zM1244 798h4v6h-4zM1222 873h4v6h-4zM1233 903h4v6h-4zM1337 795h4v6h-4zM1315 810h4v6h-4zM1326 810h4v6h-4zM1293 840h4v6h-4zM1337 870h4v6h-4zM1304 915h4v6h-4zM1315 945h4v6h-4zM1383 807h4v6h-4zM1438 807h4v6h-4zM1394 822h4v6h-4zM1372 912h4v6h-4zM1416 957h4v6h-4zM1553 804h4v6h-4zM1575 849h4v6h-4zM1553 864h4v6h-4zM1575 924h4v6h-4zM1713 825h4v6h-4zM1636 870h4v6h-4zM1636 885h4v6h-4zM1680 885h4v6h-4zM1691 960h4v6h-4zM1713 960h4v6h-4z\"/><path fill=\"#fff1c9\" opacity=\"0.3\" d=\"M54 731h4v6h-4zM-1 761h4v6h-4zM32 806h4v6h-4zM54 821h4v6h-4zM-34 851h4v6h-4zM54 851h4v6h-4zM120 691h4v6h-4zM186 766h4v6h-4zM164 871h4v6h-4zM98 901h4v6h-4zM120 901h4v6h-4zM120 931h4v6h-4zM274 796h4v6h-4zM241 886h4v6h-4zM274 931h4v6h-4zM357 852h4v6h-4zM418 818h4v6h-4zM451 818h4v6h-4zM440 863h4v6h-4zM451 863h4v6h-4zM418 878h4v6h-4zM473 923h4v6h-4zM407 983h4v6h-4zM575 809h4v6h-4zM542 824h4v6h-4zM586 899h4v6h-4zM710 889h4v6h-4zM743 889h4v6h-4zM754 889h4v6h-4zM721 964h4v6h-4zM754 964h4v6h-4zM798 979h4v6h-4zM1008 845h4v6h-4zM986 860h4v6h-4zM1063 890h4v6h-4zM1041 935h4v6h-4zM1052 935h4v6h-4zM1052 950h4v6h-4zM1192 855h4v6h-4zM1137 900h4v6h-4zM1137 915h4v6h-4zM1159 915h4v6h-4zM1255 888h4v6h-4zM1211 918h4v6h-4zM1244 918h4v6h-4zM1255 948h4v6h-4zM1293 810h4v6h-4zM1304 825h4v6h-4zM1372 837h4v6h-4zM1438 912h4v6h-4zM1438 972h4v6h-4zM1586 714h4v6h-4zM1553 729h4v6h-4zM1575 759h4v6h-4zM1597 759h4v6h-4zM1542 969h4v6h-4zM1691 855h4v6h-4zM1625 885h4v6h-4zM1636 960h4v6h-4zM1625 975h4v6h-4zM1647 975h4v6h-4z\"/><rect class=\"fl\" style=\"animation-delay:-0s;animation-duration:7s\" x=\"-23\" y=\"866\" width=\"4\" height=\"6\" fill=\"#6f6aa8\"/><rect class=\"fl\" style=\"animation-delay:-1.9s;animation-duration:10s\" x=\"98\" y=\"706\" width=\"4\" height=\"6\" fill=\"#ffffff\"/><rect class=\"fl\" style=\"animation-delay:-3.8s;animation-duration:13s\" x=\"484\" y=\"878\" width=\"4\" height=\"6\" fill=\"#ffffff\"/><rect class=\"fl\" style=\"animation-delay:-5.7s;animation-duration:7s\" x=\"542\" y=\"944\" width=\"4\" height=\"6\" fill=\"#fff1c9\"/><rect class=\"fl\" style=\"animation-delay:-7.6s;animation-duration:10s\" x=\"754\" y=\"949\" width=\"4\" height=\"6\" fill=\"#ffffff\"/><rect class=\"fl\" style=\"animation-delay:-9.5s;animation-duration:13s\" x=\"839\" y=\"832\" width=\"4\" height=\"6\" fill=\"#6f6aa8\"/><rect class=\"fl\" style=\"animation-delay:-11.4s;animation-duration:7s\" x=\"1383\" y=\"897\" width=\"4\" height=\"6\" fill=\"#6f6aa8\"/><rect class=\"fl\" style=\"animation-delay:-13.3s;animation-duration:10s\" x=\"1625\" y=\"825\" width=\"4\" height=\"6\" fill=\"#ffffff\"/><rect class=\"fl\" style=\"animation-delay:-15.2s;animation-duration:13s\" x=\"1680\" y=\"915\" width=\"4\" height=\"6\" fill=\"#6f6aa8\"/><g><rect x=\"409\" y=\"774\" width=\"76\" height=\"60\" fill=\"url(#nr-holo)\"/><clipPath id=\"nr-hc\"><rect x=\"409\" y=\"774\" width=\"76\" height=\"60\"/></clipPath><g clip-path=\"url(#nr-hc)\"><rect class=\"scan\" x=\"409\" y=\"774\" width=\"76\" height=\"3\" fill=\"#fff\" opacity=\".35\"/><path d=\"M417 818l21 -20l19 12l22 -22\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1.6\" opacity=\".6\"/></g><g fill=\"none\" stroke=\"#d81b60\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M409 774h76v60h-76z\" stroke-width=\"7.8\" opacity=\"0\"/><path d=\"M409 774h76v60h-76z\" stroke-width=\"3.6\" opacity=\"0.1\"/><path d=\"M409 774h76v60h-76z\" stroke-width=\"1.2\"/></g></g><g class=\"sg\"><ellipse cx=\"148\" cy=\"743\" rx=\"46\" ry=\"63\" fill=\"url(#nr-g-00899a)\"/><g fill=\"none\" stroke=\"#00899a\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"10.4\" opacity=\"0\"/><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"4.8\" opacity=\"0.1\"/><path d=\"M137 703h22v80h-22zM142 721a6 6 0 1 0 12 0a6 6 0 1 0-12 0M142 740h12M142 746h12M142 770l6 -11l6 11z\" stroke-width=\"1.6\"/></g></g><g><ellipse cx=\"1249\" cy=\"794\" rx=\"46\" ry=\"52\" fill=\"url(#nr-g-c77700)\"/><g fill=\"none\" stroke=\"#c77700\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"10.4\" opacity=\"0\"/><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"4.8\" opacity=\"0.1\"/><path d=\"M1238 765h22v58h-22zM1244 778l10 10M1254 778l-10 10M1243 805l6 -7l6 7l-6 7z\" stroke-width=\"1.6\"/></g></g><g class=\"sg\"><ellipse cx=\"1496\" cy=\"785\" rx=\"46\" ry=\"74\" fill=\"url(#nr-g-d81b60)\"/><g fill=\"none\" stroke=\"#d81b60\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"10.4\" opacity=\"0\"/><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"4.8\" opacity=\"0.1\"/><path d=\"M1485 734h22v102h-22zM1491 746v12M1501 746v12M1491 752h10M1490 771h12M1490 777h12M1490 796a6 6 0 1 0 12 0a6 6 0 1 0-12 0M1490 818l6 -7l6 7l-6 7z\" stroke-width=\"1.6\"/></g></g><rect y=\"640\" width=\"1600\" height=\"360\" fill=\"url(#nr-hz2)\"/><g transform=\"translate(0 688)\"><g class=\"car\" style=\"animation-duration:40s;animation-delay:-12s\" transform=\"translate(300 0)\"><rect x=\"-70\" y=\"-0.6\" width=\"64\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.5\" fill=\"#d81b60\"/><circle cx=\"7\" cy=\"0\" r=\"1.9\" fill=\"#3d3a78\"/></g></g><g transform=\"translate(0 726)\"><g class=\"car r\" style=\"animation-duration:53s;animation-delay:-41s\" transform=\"translate(1340 0)\"><rect x=\"-70\" y=\"-0.6\" width=\"64\" height=\"1.2\" fill=\"url(#nr-trail)\"/><circle cx=\"0\" cy=\"0\" r=\"1.5\" fill=\"#d81b60\"/><circle cx=\"7\" cy=\"0\" r=\"1.9\" fill=\"#3d3a78\"/></g></g><g fill=\"#aaa8d4\"><rect x=\"-40\" y=\"874\" width=\"168\" height=\"126\"/><rect x=\"130\" y=\"883\" width=\"164\" height=\"117\"/><rect x=\"149\" y=\"851\" width=\"109\" height=\"34\"/><rect x=\"209\" y=\"825\" width=\"2\" height=\"28\"/><path d=\"M313 1000V820L433 848V1000z\"/><rect x=\"458\" y=\"912\" width=\"80\" height=\"88\"/><rect x=\"465\" y=\"896\" width=\"53\" height=\"18\"/><rect x=\"490\" y=\"862\" width=\"2\" height=\"36\"/><rect x=\"560\" y=\"884\" width=\"121\" height=\"116\"/><rect x=\"573\" y=\"853\" width=\"56\" height=\"33\"/><rect x=\"692\" y=\"873\" width=\"87\" height=\"127\"/><rect x=\"800\" y=\"918\" width=\"140\" height=\"82\"/><rect x=\"901\" y=\"878\" width=\"2\" height=\"42\"/><rect x=\"979\" y=\"898\" width=\"123\" height=\"102\"/><rect x=\"1000\" y=\"876\" width=\"55\" height=\"24\"/><rect x=\"1013\" y=\"818\" width=\"2\" height=\"60\"/><path d=\"M1168 1000V764L1318 793V1000z\"/><rect x=\"1230\" y=\"749\" width=\"74\" height=\"17\"/><rect x=\"1359\" y=\"884\" width=\"89\" height=\"116\"/><rect x=\"1484\" y=\"909\" width=\"99\" height=\"91\"/><rect x=\"1608\" y=\"887\" width=\"145\" height=\"113\"/></g><circle class=\"bk\" style=\"animation-delay:-0s\" cx=\"210\" cy=\"825\" r=\"2.6\" fill=\"#d81b60\"/><circle class=\"bk\" style=\"animation-delay:-0.7s\" cx=\"902\" cy=\"878\" r=\"2.6\" fill=\"#d81b60\"/><rect x=\"1168\" y=\"764\" width=\"150\" height=\"240\" fill=\"#aaa8d4\"/><path fill=\"#ffffff\" opacity=\"0.7\" d=\"M10 981h5v8h-5zM152 895h5v8h-5zM194 914h5v8h-5zM208 914h5v8h-5zM208 933h5v8h-5zM405 889h5v8h-5zM377 927h5v8h-5zM349 965h5v8h-5zM480 924h5v8h-5zM508 943h5v8h-5zM508 981h5v8h-5zM568 896h5v8h-5zM666 915h5v8h-5zM596 934h5v8h-5zM610 953h5v8h-5zM920 930h5v8h-5zM892 949h5v8h-5zM906 968h5v8h-5zM808 987h5v8h-5zM1288 795h5v8h-5zM1190 852h5v8h-5zM1190 909h5v8h-5zM1274 909h5v8h-5zM1246 966h5v8h-5zM1232 985h5v8h-5zM1562 978h5v8h-5zM1686 956h5v8h-5z\"/><path fill=\"#6f6aa8\" opacity=\"0.5\" d=\"M24 886h5v8h-5zM10 905h5v8h-5zM80 905h5v8h-5zM278 914h5v8h-5zM278 952h5v8h-5zM194 971h5v8h-5zM391 832h5v8h-5zM363 851h5v8h-5zM377 851h5v8h-5zM405 851h5v8h-5zM363 908h5v8h-5zM480 981h5v8h-5zM666 934h5v8h-5zM582 972h5v8h-5zM652 972h5v8h-5zM836 949h5v8h-5zM920 949h5v8h-5zM1085 910h5v8h-5zM1218 776h5v8h-5zM1204 814h5v8h-5zM1260 852h5v8h-5zM1204 871h5v8h-5zM1409 972h5v8h-5zM1616 937h5v8h-5zM1658 937h5v8h-5zM1714 937h5v8h-5zM1658 956h5v8h-5z\"/><path fill=\"#fff1c9\" opacity=\"0.3\" d=\"M349 851h5v8h-5zM405 870h5v8h-5zM363 965h5v8h-5zM522 943h5v8h-5zM522 962h5v8h-5zM808 930h5v8h-5zM878 968h5v8h-5zM1043 929h5v8h-5zM1015 967h5v8h-5zM1302 776h5v8h-5zM1232 890h5v8h-5zM1409 953h5v8h-5zM1644 956h5v8h-5zM1714 956h5v8h-5z\"/><rect class=\"fl\" style=\"animation-delay:-0s;animation-duration:7s\" x=\"1288\" y=\"776\" width=\"5\" height=\"8\" fill=\"#ffffff\"/><path d=\"M1168 764h150\" stroke=\"#00899a\" stroke-width=\"1.4\" opacity=\"0.7\"/><g transform=\"translate(1262 764) scale(1.55)\" fill=\"#6d6aa6\"><path class=\"tail\" d=\"M8 -3.5C20 -3 27 -6 26 -13C25.6 -16 22 -16 22.4 -13C22.8 -9.5 17 -8.5 8 -8.5z\"/><path d=\"M-11 0C-14 -12 -11 -22 -5 -26.5C-8.8 -29 -10 -33.5 -8.6 -37.5L-9.5 -47L-3.4 -42.4C-1.2 -43.1 1.2 -43.1 3.4 -42.4L9.5 -47L8.6 -37.5C10 -33.5 8.8 -29 5 -26.5C11 -22 14 -12 11 0z\"/><path class=\"ear\" d=\"M3.4 -42.4L9.5 -47L8.6 -37.5z\"/></g><rect class=\"rain b\" x=\"-300\" y=\"-340\" width=\"2200\" height=\"1700\" fill=\"url(#nr-rain)\" opacity=\"0.1\"/><rect class=\"rain\" x=\"-300\" y=\"-340\" width=\"2200\" height=\"1700\" fill=\"url(#nr-rain2)\" opacity=\"0.1\"/><rect width=\"1600\" height=\"1000\" fill=\"url(#nr-calm)\"/></svg>"; }
var COMMUNITY_SCENES = [
  {
    id: "neon-rain",
    title: "Neon Rain",
    blurb: "Rainy cyberpunk night city with three skyline layers, flying traffic, neon signs and a rooftop cat.",
    window: "both",
    category: "scenes",
    glass: { blur: 16, tint: "#0b0a1f", lightTint: "#f3f1fb", opacity: 0.5 },
    lightScene: neonRainLightSvg,
    darkScene: neonRainDarkSvg
  }
];
__cdb_registerScenes(COMMUNITY_SCENES, "scenes");
__cdb_registerScenes(LINUX_SCENES, "linux");
__cdb_registerScenes(GAMING_SCENES, "gaming");
function __cdb_evalSvg(key,fn){
  if(typeof fn!=="function")return null;
  if(__cdb_svgCache[key])return __cdb_svgCache[key];
  try{
    var s=fn();
    if(typeof s==="string"&&s.length>0){__cdb_svgCache[key]=s;return s}
  }catch(e){}
  return null;
}
function __cdb_getScene(id){
  if(typeof id!=="string"||!id||!__cdb_sceneMap[id])return null;
  var e=__cdb_sceneMap[id];
  var lightSvg=e.lightScene?__cdb_evalSvg(id+":light",e.lightScene):null;
  var darkSvg=e.darkScene?__cdb_evalSvg(id+":dark",e.darkScene):null;
  var mainSvg=__cdb_evalSvg(id+":main",e.scene)||darkSvg||lightSvg;
  return {
    id:e.id,
    title:e.title,
    blurb:e.blurb,
    window:e.window,
    twin:e.twin,
    category:e.category,
    glass:{blur:e.glass.blur,tint:e.glass.tint,lightTint:e.glass.lightTint,opacity:e.glass.opacity},
    svg:mainSvg,
    lightSvg:lightSvg,
    darkSvg:darkSvg
  };
}
function __cdb_listScenes(){
  var out=[],i,id,e;
  for(i=0;i<__cdb_sceneOrder.length;i++){
    id=__cdb_sceneOrder[i];
    e=__cdb_sceneMap[id];
    if(!e)continue;
    out.push({
      id:e.id,
      title:e.title,
      displayName:e.title,
      blurb:e.blurb,
      window:e.window,
      twin:e.twin||"",
      category:e.category,
      glass:{blur:e.glass.blur,tint:e.glass.tint,lightTint:e.glass.lightTint,opacity:e.glass.opacity}
    });
  }
  return out;
}
function __cdb_buildSpec(raw){
  if(!raw||raw==="off"||raw==="none")return null;
  if(typeof raw==="string"){
    var s=__cdb_getScene(raw);
    if(!s||!s.svg)return null;
    return {
      id:s.id,
      title:s.title,
      twin:s.twin||"",
      svg:s.svg,
      lightSvg:s.lightSvg||null,
      darkSvg:s.darkSvg||null,
      glass:{
        blur:s.glass.blur,
        tint:s.glass.tint,
        lightTint:s.glass.lightTint||(s.window==="light"?s.glass.tint:null),
        opacity:s.glass.opacity
      }
    };
  }
  if(typeof raw==="object"){
    var baseId=typeof raw.scene==="string"?raw.scene:(typeof raw.id==="string"?raw.id:"");
    var base=baseId?__cdb_getScene(baseId):null;
    var lScene=typeof raw.lightScene==="string"?__cdb_getScene(raw.lightScene):null;
    var dScene=typeof raw.darkScene==="string"?__cdb_getScene(raw.darkScene):null;
    var svg=(typeof raw.svg==="string"&&raw.svg)||(base&&base.svg)||(dScene&&dScene.svg)||(lScene&&lScene.svg)||null;
    if(!svg)return null;
    var lSvg=(typeof raw.lightSvg==="string"&&raw.lightSvg)||(lScene&&(lScene.lightSvg||lScene.svg))||(base&&base.lightSvg)||null;
    var dSvg=(typeof raw.darkSvg==="string"&&raw.darkSvg)||(dScene&&(dScene.darkSvg||dScene.svg))||(base&&base.darkSvg)||null;
    var bg=base?base.glass:{blur:14,tint:"#14123a",lightTint:null,opacity:0.38};
    var rg=raw.glass&&typeof raw.glass==="object"?raw.glass:{};
    var lTint=(typeof rg.lightTint==="string"&&rg.lightTint)||(lScene&&lScene.glass&&(lScene.glass.lightTint||lScene.glass.tint))||bg.lightTint||(base&&base.window==="light"?bg.tint:null);
    var dTint=(typeof rg.tint==="string"&&rg.tint)||(dScene&&dScene.glass&&dScene.glass.tint)||bg.tint;
    return {
      id:baseId||"custom",
      title:(base&&base.title)||baseId||"Custom backdrop",
      twin:(typeof raw.twin==="string"&&raw.twin)||(base&&base.twin)||"",
      svg:svg,
      lightSvg:lSvg,
      darkSvg:dSvg,
      glass:{
        blur:typeof rg.blur==="number"?rg.blur:bg.blur,
        tint:dTint,
        lightTint:lTint,
        opacity:typeof rg.opacity==="number"?rg.opacity:bg.opacity
      }
    };
  }
  return null;
}
globalThis.__cdbBackdropScenes={
  list:__cdb_listScenes,
  get:__cdb_getScene,
  buildSpec:__cdb_buildSpec
};
})();
