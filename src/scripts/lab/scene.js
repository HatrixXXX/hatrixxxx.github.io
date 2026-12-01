import './engine.js';
function mountLabScene() {
  'use strict';
  const T=window.Lab3D,canvas=document.querySelector('#scene'),host=document.querySelector('#lab-scene');
  if(!T||!canvas||!host||canvas.dataset.mounted)return;canvas.dataset.mounted='true';
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.65));renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.setClearColor(0x160e25,0);
  const scene=new T.Scene(),model=new T.Group();scene.add(model);
  const camera=new T.PerspectiveCamera(34,1,.1,90);camera.position.set(-10.5,8.0,19.1);
  const controls=new T.OrbitControls(camera,canvas);controls.target.set(0,1.95,.15);controls.enableDamping=true;controls.dampingFactor=.075;
  controls.minDistance=9;controls.maxDistance=36;controls.minPolarAngle=.2;controls.maxPolarAngle=1.48;controls.rotateSpeed=.65;controls.zoomSpeed=.7;controls.panSpeed=.55;controls.update();
  const reduceQuery=matchMedia('(prefers-reduced-motion: reduce)');let reduced=reduceQuery.matches,disposed=false;
  controls.enableDamping=!reduced;
  const P={dark:0x241d32,deep:0x181423,case:0x504159,lilac:0x74607f,light:0xa68c9d,cream:0xa39780,edge:0x241d2e,metal:0x463b52,amber:0xffbd16,teal:0x00dbc0,brass:0x9a7950,orange:0xb86606,gold:0xd9a43b};
  const meshes=[],targets=[],screens=[],motion=[],geometries=new Map(),materials=new Map(),textures=[];
  const v=(x,y,z)=>new T.Vector3(x,y,z);
  let seed=198607;function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
  function cv(w=512,h=512){const c=document.createElement('canvas');c.width=w;c.height=h;return[c,c.getContext('2d')]}
  function tex(c){const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;textures.push(t);return t}
  function paintTexture(color,kind='plastic'){
    const [c,q]=cv();q.fillStyle='#'+new T.Color(color).getHexString();q.fillRect(0,0,512,512);
    for(let i=0;i<2600;i++){const x=rand()*512,y=rand()*512;q.fillStyle=i%3?'rgba(6,4,14,.08)':'rgba(242,206,179,.06)';q.fillRect(x,y,1+rand()*3,1+rand()*2)}
    for(let i=0;i<95;i++){const side=i%4,x=side===0?rand()*13:side===1?499+rand()*13:rand()*512,y=side===2?rand()*11:side===3?500+rand()*12:rand()*512;q.fillStyle=kind==='metal'?'rgba(66,44,44,.5)':'rgba(204,168,140,.34)';q.fillRect(x,y,2+rand()*24,1+rand()*4)}
    for(let i=0;i<42;i++){const x=rand()*512,y=rand()*512;q.strokeStyle=i%3?'rgba(15,8,23,.13)':'rgba(252,212,168,.12)';q.lineWidth=.7;q.beginPath();q.moveTo(x,y);q.lineTo(x+rand()*36+4,y+rand()*5);q.stroke()}
    return tex(c);
  }
  function mat(color,rough=.6,metal=.08,worn=false){const key=[color,rough,metal,worn].join(':');if(!materials.has(key))materials.set(key,new T.MeshStandardMaterial({color:worn?0xffffff:color,map:worn?paintTexture(color,metal>.4?'metal':'plastic'):null,roughness:rough,metalness:metal}));return materials.get(key)}
  const black=mat(P.deep,.84,.02),rubber=mat(0x17141e,.93),silver=mat(0xa69ba2,.32,.72),brass=mat(P.brass,.4,.58);
  function mesh(parent,geometry,material,x=0,y=0,z=0){const m=new T.Mesh(geometry,material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);meshes.push(m);return m}
  function geo(key,create){if(!geometries.has(key))geometries.set(key,create());return geometries.get(key)}
  function box(parent,x,y,z,w,h,d,material,r=.035){return mesh(parent,geo(`b${w},${h},${d},${r}`,()=>r?new T.RoundedBoxGeometry(w,h,d,3,Math.min(r,w/3,h/3,d/3)):new T.BoxGeometry(w,h,d)),material,x,y,z)}
  function cyl(parent,x,y,z,r,d,material,r2=r,n=32){const m=mesh(parent,geo(`c${r},${r2},${d},${n}`,()=>new T.CylinderGeometry(r,r2,d,n)),material,x,y,z);m.rotation.x=Math.PI/2;return m}
  function ball(parent,x,y,z,sx,sy,sz,material){const m=mesh(parent,geo('sphere',()=>new T.SphereGeometry(1,24,16)),material,x,y,z);m.scale.set(sx,sy,sz);return m}
  function torus(parent,x,y,z,r,tube,material){return mesh(parent,geo(`t${r},${tube}`,()=>new T.TorusGeometry(r,tube,8,40)),material,x,y,z)}
  function group(parent,x=0,y=0,z=0,ry=0,rx=0){const g=new T.Group();g.position.set(x,y,z);g.rotation.set(rx,ry,0);parent.add(g);return g}
  function tube(parent,points,r,material,segments=32){return mesh(parent,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>v(...p))),segments,r,7,false),material)}
  function rr(shape,x,y,w,h,r){shape.moveTo(x+r,y);shape.lineTo(x+w-r,y);shape.quadraticCurveTo(x+w,y,x+w,y+r);shape.lineTo(x+w,y+h-r);shape.quadraticCurveTo(x+w,y+h,x+w-r,y+h);shape.lineTo(x+r,y+h);shape.quadraticCurveTo(x,y+h,x,y+h-r);shape.lineTo(x,y+r);shape.quadraticCurveTo(x,y,x+r,y)}
  function frame(parent,x,y,z,w,h,iw,ih,depth,material){const shape=new T.Shape();rr(shape,-w/2,-h/2,w,h,.13);const hole=new T.Path();rr(hole,-iw/2,-ih/2,iw,ih,.105);shape.holes.push(hole);const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.025,bevelThickness:.025,curveSegments:7});g.translate(0,0,-depth/2);return mesh(parent,g,material,x,y,z)}
  function decal(parent,x,y,z,w,h,text,bg='#a7a477',fg='#292231',angle=0){const [c,q]=cv(256,128);q.fillStyle=bg;q.fillRect(0,0,256,128);q.strokeStyle=fg;q.lineWidth=4;q.strokeRect(7,7,242,114);q.fillStyle=fg;q.font='bold 36px sans-serif';q.textAlign='center';q.textBaseline='middle';q.fillText(text,128,64,228);for(let i=0;i<24;i++){q.fillStyle='rgba(33,22,34,.12)';q.fillRect(rand()*256,rand()*128,rand()*18,2)}const m=mesh(parent,new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map:tex(c),roughness:.94,metalness:0,polygonOffset:true,polygonOffsetFactor:-2}),x,y,z);m.rotation.z=angle;m.castShadow=false;return m}
  function screw(parent,x,y,z,r=.035){cyl(parent,x,y,z,r,.012,silver,r,12);box(parent,x,y,z+.009,r*1.25,.009,.005,black,.001);box(parent,x,y,z+.009,.009,r*1.25,.005,black,.001)}
  function topScrew(parent,x,y,z,r=.03){const g=group(parent,x,y,z,0,-Math.PI/2);screw(g,0,0,0,r)}
  function vents(parent,x,y,z,w,h,count=9,axis='front'){const g=group(parent,x,y,z);if(axis==='side')g.rotation.y=Math.PI/2;if(axis==='top')g.rotation.x=-Math.PI/2;for(let i=0;i<count;i++)box(g,(i-(count-1)/2)*w/count,0,0,w/count*.38,h,.015,black,.004);return g}
  function interact(root,type,extra={}){const state={root,type,hover:0,pressed:0,highlight:[],...extra};root.traverse(o=>{if(o.isMesh){o.userData.action=state;if(type!=='screen'&&o.material.isMeshStandardMaterial){o.material=o.material.clone();const glowing=o.material.emissive.getHex()!==0;o.material.userData.baseGlow=glowing?o.material.emissiveIntensity:0;if(!glowing)o.material.emissive.copy(o.material.color).multiplyScalar(.25);o.material.emissiveIntensity=o.material.userData.baseGlow;state.highlight.push(o.material)}}});targets.push(state);return state}
  function led(parent,x,y,z,color=P.teal){cyl(parent,x,y,z,.033,.018,black);const m=ball(parent,x,y,z+.016,.023,.023,.017,new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.7,roughness:.22}));motion.push({type:'led',obj:m,phase:rand()*6});return m}
  function knob(parent,x,y,z,r=.105,color=P.case){const g=group(parent,x,y,z);cyl(g,0,0,0,r*1.2,.032,black);const dial=group(g,0,0,.04);cyl(dial,0,0,0,r,.095,mat(color,.4,.25));torus(dial,0,0,.045,r*.88,.009,brass);for(let i=0;i<16;i++){const a=i/16*Math.PI*2;box(dial,Math.cos(a)*r*.92,Math.sin(a)*r*.92,0,.012,.018,.076,mat(0x241c30,.68),.003)}box(dial,0,r*.59,.053,.017,r*.45,.01,mat(0xe2bb79,.4),.003);const state=interact(g,'knob',{dial,angle:0,targetAngle:0});return state}
  function button(parent,x,y,z,w=.13,color=P.cream){const g=group(parent,x,y,z);box(g,0,0,0,w+.035,.125,.05,black,.015);const cap=box(g,0,0,.036,w,.085,.062,mat(color,.49,.08),.012);return interact(g,'button',{cap,baseZ:cap.position.z})}
  function toggle(parent,x,y,z){const g=group(parent,x,y,z);cyl(g,0,0,0,.065,.04,brass);const arm=group(g,0,0,.02);tube(arm,[[0,0,0],[0,.12,.065]],.021,silver,5);ball(arm,0,.13,.069,.037,.05,.035,black);return interact(g,'toggle',{arm,targetAngle:0,angle:0})}
  function speaker(parent,x,y,z,r){const g=group(parent,x,y,z);cyl(g,0,0,0,r,.07,black);torus(g,0,0,.035,r*.94,.035,mat(0x675368,.46,.3));cyl(g,0,0,.05,r*.78,.07,mat(0x302338,.83),r*.67);torus(g,0,0,.093,r*.68,.035,rubber);const dome=ball(g,0,0,.108,r*.26,r*.26,.075,mat(0x201828,.6));motion.push({type:'speaker',obj:dome,z:.108,phase:rand()*8});
    const [c,q]=cv(128,128);q.clearRect(0,0,128,128);q.strokeStyle='#211827';q.lineWidth=2.0;for(let i=0;i<128;i+=8){q.beginPath();q.moveTo(i,0);q.lineTo(i,128);q.stroke();q.beginPath();q.moveTo(0,i);q.lineTo(128,i);q.stroke()}const grille=mesh(g,new T.CircleGeometry(r*.86,40),new T.MeshStandardMaterial({map:tex(c),transparent:true,roughness:.82,side:T.DoubleSide,depthWrite:false}),0,0,.145);grille.castShadow=false;for(let i=0;i<4;i++){let a=Math.PI*.25+i*Math.PI/2;screw(g,Math.cos(a)*r*.91,Math.sin(a)*r*.91,.065,.026)}return g}
  function meter(parent,x,y,z,r=.22){cyl(parent,x,y,z,r+.025,.05,black);torus(parent,x,y,z+.029,r,.014,brass);const [c,q]=cv(256,256);q.fillStyle='#c3a15b';q.fillRect(0,0,256,256);q.strokeStyle='#342d2d';q.lineWidth=3;for(let i=0;i<21;i++){let a=-Math.PI*.87+i/20*Math.PI*.74;q.beginPath();q.moveTo(128+Math.cos(a)*88,170+Math.sin(a)*88);q.lineTo(128+Math.cos(a)*(i%5?81:73),170+Math.sin(a)*(i%5?81:73));q.stroke()}q.font='bold 23px serif';q.textAlign='center';q.fillStyle='#3b3430';q.fillText('VU',128,119);q.font='12px sans-serif';q.fillText('LEVEL',128,214);const disc=mesh(parent,new T.CircleGeometry(r*.9,40),new T.MeshBasicMaterial({map:tex(c),color:0xbda776}),x,y,z+.038);disc.castShadow=false;const needle=group(parent,x,y-r*.34,z+.06);tube(needle,[[0,0,0],[-r*.31,r*.91,0]],.008,mat(0x601f2e),3);cyl(needle,0,0,0,.025,.012,black);motion.push({type:'meter',obj:needle,phase:rand()*6});return needle}
  function drawAnime(q,variant=0){
    q.save();q.scale(q.canvas.width/640,q.canvas.height/480);q.fillStyle=variant?'#663b55':'#272540';q.fillRect(0,0,640,480);
    const g=q.createLinearGradient(0,0,640,480);g.addColorStop(0,'#da9561');g.addColorStop(.45,'#8c547b');g.addColorStop(1,'#222538');q.fillStyle=g;q.fillRect(0,0,640,480);
    q.strokeStyle='#e7d2ad';q.lineWidth=1;for(let i=0;i<30;i++){q.globalAlpha=.15+rand()*.3;q.beginPath();q.moveTo(rand()*640,0);q.lineTo(rand()*640,480);q.stroke()}q.globalAlpha=1;
    q.fillStyle='#26263b';for(let i=0;i<24;i++)q.fillRect(i*30,260+Math.sin(i*7)*60,24,220);q.fillStyle='#e8a66b';for(let i=0;i<60;i++)q.fillRect(rand()*640,270+rand()*210,2,7);
    function path(d,fill,stroke='#201b30',width=2.4){const p=new Path2D(d);q.fillStyle=fill;q.fill(p);if(stroke){q.strokeStyle=stroke;q.lineWidth=width;q.stroke(p)}}
    if(variant){
      path('M172 480 L201 370 L267 331 L277 299 L371 297 L381 335 L450 372 L491 480 Z','#bc727d');
      path('M172 480 L201 374 L253 345 L279 409 L278 480 Z','#497889');path('M376 338 L443 372 L477 480 L374 480 L351 407 Z','#6d698d');
      path('M278 283 L365 279 L374 340 L325 376 L267 337 Z','#d6a894');
      path('M217 140 Q233 76 319 72 Q406 78 421 159 L409 230 L377 296 Q352 333 319 334 Q281 326 249 288 L219 219 Z','#e0b79a');
      path('M373 130 L411 151 L412 231 L377 294 L344 322 Q389 312 420 246 L435 178 Z','#bd7e81',null);
      path('M193 480 Q184 351 197 230 Q170 145 216 70 Q255 9 329 26 Q422 33 454 119 Q473 201 436 310 L424 469 L383 471 L401 273 L406 190 L387 129 L360 180 L335 133 L310 186 L290 140 L249 209 L231 295 L238 469 Z','#352e56');
      path('M212 126 Q239 54 325 43 Q399 47 425 111 L378 72 L323 72 L274 120 L239 185 Z','#69608c',null);
      path('M212 254 L223 387 L211 465 M427 227 L406 411 L418 471 M256 111 L302 65 L268 157 M317 67 L341 68 L310 162 M365 74 L393 93 L368 151','#4c416e','#9c789a',1.8);
      path('M249 207 Q273 190 300 207 L299 226 Q271 237 251 225 Z','#f2e6c7');path('M344 202 Q372 183 398 198 L392 219 Q367 233 345 220 Z','#f2e6c7');
      path('M249 205 Q272 188 301 205 M343 200 Q370 184 400 196','#242137','#252238',5);
      path('M269 199 Q284 196 287 211 L283 228 Q271 234 264 221 L264 207 Z','#377f88');path('M365 193 Q381 189 384 204 L379 221 Q367 226 360 214 L359 201 Z','#377f88');
      q.fillStyle='#152b43';q.fillRect(273,203,6,21);q.fillRect(369,196,7,24);q.fillStyle='#f4f2d7';q.fillRect(265,202,5,7);q.fillRect(360,196,6,7);
      path('M314 220 L306 258 L315 262 M300 285 Q320 295 341 282 M307 300 L329 299','#d29588','#a55b72',2.4);
      path('M243 365 L269 338 L326 378 L303 415 Z','#bbd1c6');path('M326 378 L374 339 L397 367 L351 416 Z','#d7caa9');
      path('M219 399 L258 382 L275 440 L236 454 Z','#d99591');path('M388 391 L424 396 L414 443 L379 440 Z','#ceae81');
      q.fillStyle='#2e4b66';q.fillRect(235,407,16,23);q.fillStyle='#eedbba';q.font='italic 900 56px serif';q.fillText('1986',25,458);q.fillStyle='#b7dbc8';q.font='bold 16px monospace';q.fillText('AFTER THE LAST SIGNAL',24,28);q.restore();return;
    }
    path('M170 480 L192 376 Q230 341 270 330 L283 295 L364 295 L378 337 Q447 346 505 414 L523 480 Z','#a45764');
    path('M190 384 L244 351 L268 375 L283 458 L256 480 L177 480 Z','#d58673');
    path('M386 341 L446 365 L458 449 L404 480 L356 474 L374 393 Z','#4b5760');
    path('M275 298 L363 295 L367 344 L324 377 L275 341 Z','#d49b76');
    path('M279 324 L309 343 L339 342 L363 323 L367 346 L325 369 L274 345 Z','#945d63',null);
    path('M255 357 L277 340 L324 374 L302 406 Z','#dad4b1');path('M324 374 L369 342 L390 362 L349 408 Z','#d4c7aa');
    path('M210 112 Q236 47 313 40 Q394 38 427 111 L430 203 L407 255 L376 297 Q343 327 321 326 Q289 320 256 282 L227 222 Z','#d8a77f');
    path('M372 98 Q411 127 409 204 L389 272 L362 302 L321 319 Q374 319 404 272 L432 202 L427 116 Z','#b96f6c',null);
    path('M205 220 Q180 150 206 89 Q229 28 312 17 Q399 7 435 85 Q451 145 429 225 L406 248 L411 171 L392 146 L377 91 L355 156 L335 113 L313 153 L293 111 L275 170 L262 134 L239 191 L228 250 Z','#26243b');
    path('M223 90 Q242 43 312 32 Q377 24 407 74 L366 55 L323 59 L282 81 L253 124 Z','#514057',null);
    path('M228 88 L277 61 L246 141 M285 50 L316 44 L289 123 M326 43 L350 46 L326 116 M373 55 L400 79 L390 121','#44324f','#795260',1.4);
    path('M254 191 Q278 172 302 190 L301 213 Q275 222 256 210 Z','#eee2c1');
    path('M344 189 Q373 170 396 187 L392 208 Q366 218 346 209 Z','#eee2c1');
    path('M254 190 Q278 175 303 190 M345 188 Q372 173 398 185','#201b30','#211a2c',4.8);
    path('M276 183 Q288 180 292 193 L290 210 Q279 220 272 207 L272 192 Z','#766045');
    path('M366 181 Q379 178 383 191 L380 208 Q369 216 362 204 L361 189 Z','#766045');
    path('M279 187 L286 187 L286 207 L279 207 Z','#192432',null);path('M367 185 L376 184 L375 205 L368 207 Z','#192432',null);
    q.fillStyle='#fff3ce';q.fillRect(274,187,5,7);q.fillRect(365,184,5,7);q.fillRect(285,206,3,3);q.fillRect(377,202,3,3);
    path('M252 169 Q275 155 301 172 M346 169 Q371 154 397 166','#3b2332','#392232',3);
    path('M323 200 L311 246 L320 249 M305 272 Q327 278 346 268 M312 285 L334 285','#c1806c','#955360',2);
    path('M211 158 Q188 157 187 196 Q187 245 221 252 L232 234 L225 177 Z','#5c6971');
    path('M211 170 L198 176 L197 226 L217 238 L223 224 L219 183 Z','#a6b8ad');
    path('M197 199 L218 198 L219 217 L198 214 Z','#ddcba5');
    path('M414 143 L435 156 L447 226 L426 249 L410 236 L418 213 Z','#646375');
    path('M200 131 Q210 39 305 13 Q399 -7 445 102 L432 121 Q383 26 308 36 Q238 51 221 142 Z','#b1b4ac');
    path('M205 113 Q227 39 306 23 Q391 4 437 97','#e2d0a6','#4b4859',3);
    path('M433 212 L455 231 L446 269 L394 288 L390 275 L431 257 Z','#727f83');
    path('M410 274 L382 281 L381 290 L413 287 Z','#23263a');
    path('M215 390 L261 376 L277 438 L237 451 L211 431 Z','#656e75');path('M224 401 L252 393 L259 421 L230 430 Z','#d2c5a8');
    path('M388 386 L421 382 L427 426 L396 432 Z','#c8bd9c');q.fillStyle='#813c4d';q.fillRect(399,393,16,21);
    path('M286 426 L346 426 L357 478 L276 480 Z','#383d51');path('M300 439 L330 439 L336 466 L294 466 Z','#c29e75');
    for(let i=0;i<5;i++){q.strokeStyle='#e5b489';q.lineWidth=1;q.beginPath();q.moveTo(450+i*9,404+i*3);q.lineTo(474+i*8,476);q.stroke()}
    if(variant)q.restore();
    q.fillStyle='#eee1bb';q.font='italic 900 50px serif';q.fillText(variant?'1986':'ORBITAL',28,451);q.fillStyle='#b2d9c4';q.font='bold 14px monospace';q.fillText('星の彼方  /  SIGNAL 07',28,27);q.restore();
  }
  function amberArt(source){const [c,q]=cv(source.width,source.height);q.drawImage(source,0,0);const p=q.getImageData(0,0,c.width,c.height);for(let i=0;i<p.data.length;i+=4){const l=(p.data[i]*.26+p.data[i+1]*.6+p.data[i+2]*.14)/255;p.data[i]=20+Math.pow(l,.72)*235;p.data[i+1]=9+Math.pow(l,.85)*212;p.data[i+2]=3+l*23}q.putImageData(p,0,0);return c}
  function screenBase(kind){const [c,q]=cv(640,480);if(kind==='anime'||kind==='portrait'){drawAnime(q,kind==='portrait'?1:0);return kind==='anime'?amberArt(c):c}return c}
  function pixel(q,x,y,w,h,color){q.fillStyle=color;q.fillRect(Math.round(x),Math.round(y),w,h)}
  function drawGame(q,kind,t){const W=q.canvas.width,H=q.canvas.height;q.save();q.scale(W/320,H/240);q.fillStyle=kind==='boot'?'#043d3c':'#dd9605';q.fillRect(0,0,320,240);
    if(kind==='boot'){q.fillStyle='#12e6c5';q.fillRect(10,11,300,218);q.strokeStyle='#062f37';q.lineWidth=4;q.strokeRect(17,18,286,204);q.fillStyle='#073f42';q.font='italic bold 17px serif';q.fillText('EPM presents',24,39);q.font='15px monospace';q.fillText('CALIFORNIA',96,79);q.font='bold 63px monospace';q.fillText('GAMES',26,150);q.font='12px monospace';q.fillText('SYSTEM 88  •  READY',32,196);for(let i=0;i<8;i++)pixel(q,33+i*32,210,22,3,'#07594f')}
    else if(kind==='mono'){q.fillStyle='#f4c616';q.fillRect(12,14,296,210);q.strokeStyle='#97690c';q.lineWidth=2;for(let i=0;i<7;i++){q.strokeRect(17+i*41,36,36,127);q.strokeRect(18+i*41,168,35,10)}q.fillStyle='#835008';q.font='bold 13px monospace';q.fillText('MEMORY / 003',20,28);const x=181+Math.sin(t*.28)*4;pixel(q,x,63,35,50,'#705009');pixel(q,x-14,75,58,33,'#705009');pixel(q,x-5,112,41,54,'#705009');pixel(q,x-13,157,20,12,'#705009');pixel(q,x+24,158,25,11,'#705009');pixel(q,62,54,40,44,'#997115');pixel(q,56,64,51,23,'#997115');pixel(q,61,96,12,17,'#997115');pixel(q,89,96,12,17,'#997115');pixel(q,63,65,12,17,'#f1ce28');pixel(q,87,65,12,17,'#f1ce28');pixel(q,71,110,18,45,'#997115');for(let j=0;j<4;j++)pixel(q,61,121+j*8,37,3,'#997115');q.font='12px monospace';q.fillText('PRESS START  >>',22,204)}
    else if(kind==='platform'){q.fillStyle='#f1cb22';q.fillRect(0,20,320,193);q.strokeStyle='#b18512';q.lineWidth=2;for(let i=0;i<8;i++){let x=i*54-(t*7%54);q.beginPath();q.moveTo(x,145);q.lineTo(x+23,83);q.lineTo(x+52,145);q.stroke()}for(let i=0;i<12;i++){let x=i*30-(t*7%30);pixel(q,x,181,29,22,'#99610b');pixel(q,x+2,184,25,3,'#e4b518');pixel(q,x+4,191,2,10,'#d8a215')}for(let i=0;i<4;i++){pixel(q,105+i*22,132,20,18,'#a2710c');pixel(q,108+i*22,135,14,3,'#edc727')}const x=110+Math.sin(t*.7)*10;pixel(q,x,147,13,9,'#875206');pixel(q,x-4,156,24,9,'#875206');pixel(q,x+1,165,6,13,'#875206');pixel(q,x+13,165,6,13,'#875206');q.fillStyle='#a0720d';q.font='bold 11px monospace';q.fillText('WORLD 1 - 3   0008600',12,14);q.fillText('COMPLETE  1UP  × 03',22,229)}
    else{q.fillStyle='#f1c823';q.fillRect(0,21,320,188);const offset=t*(kind==='street'?5:9)%48;q.strokeStyle='#9e690b';q.lineWidth=1;for(let i=-1;i<9;i++){let x=i*48-offset,h=44+(i*73%65);q.strokeRect(x,154-h,39,h);for(let a=0;a<3;a++)for(let b=0;b<3;b++)q.strokeRect(x+5+a*10,159-h+b*15,6,8)}q.fillStyle='#92600a';q.fillRect(0,163,320,8);for(let i=0;i<14;i++)q.fillRect(i*26-offset,186,18,3);let x=138+Math.sin(t*.6)*10;pixel(q,x,132,10,21,'#80520a');pixel(q,x+2,122,11,11,'#80520a');pixel(q,x-4,146,7,12,'#80520a');pixel(q,x+8,151,10,6,'#80520a');for(let i=0;i<5;i++){pixel(q,30+i*59,93-(i%2)*27,10,11,'#c68d0d');pixel(q,32+i*59,90-(i%2)*27,6,4,'#ffde39')}q.fillStyle='#82550a';q.font='bold 11px monospace';q.fillText(kind==='street'?'NIGHT CITY  02':'1UP  0003450  /  COMPLETE',10,14);q.fillText('●●●   STAGE 03',10,225)}q.restore();}
  function glassGeometry(w,h){const g=new T.PlaneGeometry(w,h,32,24),p=g.attributes.position;for(let i=0;i<p.count;i++){let x=p.getX(i),y=p.getY(i),cx=Math.max(-w/2+.1,Math.min(w/2-.1,x)),cy=Math.max(-h/2+.1,Math.min(h/2-.1,y)),dx=x-cx,dy=y-cy,l=Math.hypot(dx,dy);if(l>.1){x=cx+dx/l*.1;y=cy+dy/l*.1}p.setXYZ(i,x,y,.09*(1-(x/(w/2))**2)*(1-(y/(h/2))**2))}g.computeVertexNormals();return g}
  function makeScreen(parent,x,y,z,w,h,kind){const [c,q]=cv(512,384),base=screenBase(kind),map=tex(c),material=new T.MeshBasicMaterial({map,toneMapped:false});const geometry=glassGeometry(w,h),display=mesh(parent,geometry,material,x,y,z);display.castShadow=false;const glass=mesh(parent,geometry,new T.MeshPhysicalMaterial({color:0x76617a,transparent:true,opacity:.075,roughness:.13,metalness:.12,clearcoat:1,clearcoatRoughness:.05,depthWrite:false}),x,y,z+.006);glass.castShadow=false;const state=interact(display,'screen',{material,kind,pulse:0});glass.userData.action=state;screens.push({c,q,map,base,kind,state,phase:rand()*10});const light=new T.PointLight(kind==='boot'?P.teal:0xffac08,kind==='portrait'?1.8:3.8,3.2,2);light.position.set(x,y,z+.33);parent.add(light);return state}
  function crt(parent,x,y,z,w,h,d,kind,{color=P.case,yaw=0,tilt=0,wide=false,label='星間電子'}={}){
    const g=group(parent,x,y,z,yaw,tilt),caseMat=mat(color,.48,.14,true),front=mat(color===P.case?0x49384f:color,.48,.12,true);
    box(g,0,0,-.10,w*.92,h*.91,d,caseMat,.14);box(g,0,0,d*.39,w,h,d*.26,front,.16);
    frame(g,0,0,d*.51,w*.965,h*.95,w*.91,h*.88,.035,black);
    const sw=w*(wide?.84:.70),sh=h*.76,sx=wide?0:-w*.085;
    frame(g,sx,.015,d*.53,sw+.16,sh+.16,sw,sh,.085,mat(0x21182d,.38,.16));
    frame(g,sx,.015,d*.57,sw+.042,sh+.042,sw-.03,sh-.03,.025,mat(0x917256,.35,.48));
    makeScreen(g,sx,.015,d*.575,sw-.045,sh-.045,kind);
    if(!wide){knob(g,w*.39,-h*.26,d*.55,.085);for(let i=0;i<3;i++)button(g,w*.39,h*.23-i*h*.15,d*.535,.075,0x696075);led(g,w*.39,-h*.07,d*.56,0xc69019)}
    for(const a of [-1,1]){screw(g,a*w*.443,-h*.426,d*.532,.024);screw(g,a*w*.443,h*.426,d*.532,.024);vents(g,a*w*.465,0,-d*.22,d*.46,h*.38,9,'side')}
    vents(g,0,h*.455,-d*.15,w*.62,d*.24,14,'top');box(g,0,-h*.39,d*.544,w*.48,.019,.006,mat(0xbca174,.5),.002);
    decal(g,-w*.25,h*.39,d*.542,w*.25,h*.074,label,'#565064','#c9b789',.015);
    const back=box(g,0,0,-d*.61,w*.72,h*.72,.04,mat(0x33263f,.73),.08);for(let i=0;i<2;i++)vents(g,0,(i-.5)*h*.31,-d*.635,w*.53,.07,15);
    for(const a of [-1,1])for(const b of [-1,1]){screw(g,a*w*.3,b*h*.3,-d*.66,.027);box(g,a*w*.32,-h*.51,a*d*.22,.19,.08,.20,rubber,.028)}
    decal(g,0,0,-d*.667,w*.31,h*.12,'MODEL / 86','#81766f','#241a30');
    return g;
  }
  function cassette(parent,x,y,z,w=1.28,h=.48){const pivot=group(parent,x,y-h/2,z),door=group(pivot,0,0,0);box(door,0,h/2,0,w,h,.085,mat(0x76636d,.4,.2,true),.045);frame(door,0,h/2,.046,w*.78,h*.64,w*.69,h*.50,.028,black);box(door,0,h/2,.055,w*.68,h*.49,.018,mat(0x3f383c,.6),.024);for(const a of [-1,1]){const reel=group(door,a*w*.21,h/2,.087);cyl(reel,0,0,0,h*.19,.012,mat(0xb29b7c,.62));cyl(reel,0,0,.009,h*.07,.012,black);for(let k=0;k<3;k++){const spoke=box(reel,0,0,.015,h*.3,.022,.012,mat(0x766778),.002);spoke.rotation.z=k*Math.PI/3}motion.push({type:'reel',obj:reel,phase:rand()*6})}const a=interact(door,'cassette',{pivot,door,openedAt:-100,angle:0});return a}
  function deskMap(){const[c,q]=cv(1024,1024);q.fillStyle='#b97d06';q.fillRect(0,0,1024,1024);for(let i=0;i<24000;i++){q.fillStyle=i%3?'rgba(53,27,28,.08)':'rgba(255,196,79,.09)';q.fillRect(rand()*1024,rand()*1024,1+rand()*3,1+rand()*2)}
    for(let i=0;i<260;i++){const edge=i%4,x=edge===0?rand()*22:edge===1?1000+rand()*24:rand()*1024,y=edge===2?rand()*24:edge===3?1000+rand()*24:rand()*1024;q.fillStyle='#48343f';q.beginPath();q.moveTo(x,y);for(let k=0;k<6;k++)q.lineTo(x+(rand()-.5)*40,y+(rand()-.5)*16);q.fill()}
    for(let i=0;i<200;i++){let x=rand()*1024,y=rand()*1024;q.strokeStyle=i%3?'rgba(48,28,37,.24)':'rgba(255,221,151,.19)';q.lineWidth=rand()*1.2+.4;q.beginPath();q.moveTo(x,y);q.lineTo(x+rand()*45+3,y+rand()*4);q.stroke()}
    q.strokeStyle='#6d4828';q.lineWidth=2;q.strokeRect(30,30,964,964);q.fillStyle='rgba(236,198,96,.63)';q.font='bold 36px monospace';q.fillText('84 ↗ 31',733,934);q.font='bold 17px monospace';q.fillText('ELECTRONIC SERVICE  /  06',61,935);q.strokeRect(59,904,363,47);return tex(c)}
  const boardTex=deskMap();
  box(model,0,-.46,0,11.2,.84,11.2,mat(0x3b3046,.55,.58,true),.12);
  box(model,0,-.016,0,11.08,.11,11.08,mat(P.orange,.65,.46),.055);
  const deskSurface=mesh(model,new T.PlaneGeometry(10.98,10.98),new T.MeshPhysicalMaterial({map:boardTex,roughness:.88,metalness:0,specularIntensity:.2,bumpMap:boardTex,bumpScale:.025}),0,.047,0);deskSurface.rotation.x=-Math.PI/2;
  box(model,0,-.91,0,11.35,.13,11.35,mat(0x20192b,.6,.55),.04);
  for(const x of [-5.2,5.2])for(const z of [-5.2,5.2])box(model,x,-1.04,z,.6,.22,.6,rubber,.045);
  for(const z of [-5.37,5.37])tube(model,[[-5.4,.05,z],[5.4,.05,z]],.014,brass,2);
  for(const x of [-5.37,5.37])tube(model,[[x,.05,-5.4],[x,.05,5.4]],.014,brass,2);
  for(let i=0;i<20;i++){let x=-5.05+i*.53;topScrew(model,x,.065,5.25,.027);topScrew(model,x,.065,-5.25,.027)}
  for(const [x,w] of [[-3.9,2.5],[0,3.5],[3.9,2.3]]){box(model,x,-.46,5.62,w,.60,.07,black,.045);frame(model,x,-.46,5.65,w-.08,.51,w-.21,.36,.046,mat(0x51425b,.5,.6));for(let i=0;i<8;i++)box(model,x-w*.37+i*w*.106,-.46,5.664,.095,.29,.034,black,.018);screw(model,x-w*.44,-.46,5.70,.036);screw(model,x+w*.44,-.46,5.70,.036)}
  for(const x of [-5.1,-2.3,2.2,5.1]){const rib=box(model,x,-.45,5.67,.14,.66,.11,mat(0x514258,.48,.55),.025);rib.rotation.z=x<0?-.24:.24}
  const plate=decal(model,3.5,-.34,5.652,1.3,.21,'84 ↗ 31','#2b243a','#c18b27',.03);
  for(let row=0;row<4;row++)for(let col=0;col<10;col++){let x=-4.8+col*1.02,z=2.3+row*.82;if((x>-2.3&&x<1.8)||(x>2&&z<4.0))continue;const slot=box(model,x,.058,z,.055,.018,.23,black,.012);slot.rotation.y=.28;const lip=box(model,x-.029,.071,z,.021,.018,.16,brass,.004);lip.rotation.y=.28}
  // Main VHS / computer, with a projecting turquoise terminal and a dense top deck.
  const hostMachine=group(model,-.65,.91,.75,-.035);const hostMat=mat(0x615680,.44,.25,true);
  box(hostMachine,0,0,0,4.35,1.5,2.70,hostMat,.16);box(hostMachine,0,.65,.07,4.22,.15,2.67,mat(0x867799,.48,.23,true),.07);
  frame(hostMachine,0,0,1.365,4.22,1.33,4.12,1.23,.045,black);box(hostMachine,0,-.64,1.397,4.04,.10,.035,mat(0x392b47,.48,.4),.02);
  box(hostMachine,-1.4,-.02,1.43,1.40,1.31,.46,mat(0x393441,.36,.32,true),.16);
  frame(hostMachine,-1.4,.025,1.69,1.28,1.18,1.10,.98,.055,black);makeScreen(hostMachine,-1.4,.025,1.733,1.08,.96,'boot');
  box(hostMachine,.77,.22,1.391,2.0,.33,.085,black,.02);const slotDoor=group(hostMachine,.77,.135,1.442);box(slotDoor,0,.085,0,1.79,.17,.04,mat(0xa37b23,.41,.44),.017);interact(slotDoor,'cassette',{door:slotDoor,openedAt:-100,angle:0});
  box(hostMachine,.77,.37,1.428,1.93,.025,.013,brass,.003);decal(hostMachine,.80,-.12,1.410,.71,.14,'VHS / STEREO','#625768','#bcaba0');
  for(let i=0;i<5;i++)button(hostMachine,.06+i*.38,-.40,1.42,.22,i===4?P.teal:0x776878);
  knob(hostMachine,-.26,.08,1.45,.12,0x3f364d);knob(hostMachine,.06,-.12,1.43,.08,0x4d4158);toggle(hostMachine,1.67,-.18,1.44);
  for(let i=0;i<4;i++)led(hostMachine,-.16+i*.17,.48,1.45,i===0?P.teal:0xbc821b);
  vents(hostMachine,-2.178,0,-.4,1.6,.39,15,'side');vents(hostMachine,.71,.746,-.4,1.64,.5,15,'top');
  const deck=group(hostMachine,.31,.77,-.30,0,-Math.PI/2);box(deck,0,0,0,1.50,.71,.035,mat(0x3c3047,.5,.4),.045);cassette(deck,0,0,.045,1.18,.45);
  const topLabel=decal(hostMachine,-1.1,.756,.16,1.35,.5,'修理済 / 1986','#a8bd65','#36404a',-.05);topLabel.rotation.x=-Math.PI/2;
  const topSticker=decal(hostMachine,.91,.758,.72,.80,.28,'星間電機','#a7318a','#e9b66e',.12);topSticker.rotation.x=-Math.PI/2;
  for(const [x,z,w,h,text,bg,fg,a] of [[-1.32,-.79,.88,.25,'電波 86','#c4b78f','#352b48',.12],[-.46,.52,.75,.32,'GAME LAB','#285e77','#bfd5c4',-.13],[1.18,-.80,.66,.24,'CAUTION','#d0a224','#32293a',.04],[-1.86,.50,.34,.51,'再生','#9c473c','#e5baa0',-.09]]){const label=decal(hostMachine,x,.76,z,w,h,text,bg,fg,a);label.rotation.x=-Math.PI/2}
  const groove=group(hostMachine,.25,.767,-.25,0,-Math.PI/2);frame(groove,0,0,0,2.12,1.48,2.05,1.41,.019,mat(0x332a40,.52,.45));
  for(let i=0;i<4;i++){box(hostMachine,-.55+i*.27,.785,.72,.16,.041,.12,mat(i===0?0xad6525:0x74606e,.45,.35),.014)}
  for(const x of [-1.96,1.96])for(const z of [-1.13,1.1])topScrew(hostMachine,x,.758,z,.032);
  for(const x of [-1.75,1.75])for(const z of [-.93,.96])box(hostMachine,x,-.79,z,.34,.1,.34,rubber,.035);
  // Tall central radio/CRT stack, with the speaker column attached to the right side.
  const tower=group(model,.66,0,-1.59,-.035);
  box(tower,0,1.47,0,2.76,.71,2.2,mat(0x58484f,.52,.34,true),.10);for(let i=0;i<3;i++)meter(tower,-.86+i*.80,1.43,1.13,.21);
  crt(tower,-.2,2.94,0,2.76,2.18,2.19,'anime',{color:0x44323c,wide:true,label:'ORBITAL / 07'});
  box(tower,1.53,2.78,.04,.76,2.34,2.14,mat(0x3d293f,.53,.28,true),.07);speaker(tower,1.53,2.74,1.16,.53);speaker(tower,1.53,3.62,1.16,.22);speaker(tower,1.53,1.87,1.16,.20);
  const sideSticker=decal(tower,1.711,3.07,.2,.57,.82,'修理中','#5eaf7d','#153638',.08);sideSticker.rotation.y=Math.PI/2;
  box(tower,.06,4.40,-.08,3.02,.80,1.95,mat(0x665558,.48,.25,true),.1);
  box(tower,.06,4.40,.909,2.84,.67,.038,mat(0x897a65,.64,.24,true),.04);
  meter(tower,.20,4.4,.95,.255);meter(tower,.88,4.4,.95,.255);
  for(let i=0;i<3;i++)knob(tower,-1.07+i*.26,4.32,.97,.068,0x3b303d);decal(tower,-.73,4.61,.946,.84,.10,'RADIO TUNE','#44333e','#c4aa7d');
  for(let i=0;i<4;i++)box(tower,-1.29+i*.84,4.85,.1,.075,.12,1.67,black,.012);
  knob(tower,-.52,4.81,.42,.08);toggle(tower,.15,4.81,.40);
  // Small yellow CRT on its metal stand, sitting on the left of the main host.
  const small=crt(model,-2.20,2.64,.35,2.06,1.39,1.42,'platform',{color:0x605462,label:'T-06',yaw:.10,tilt:-.045});
  for(const x of [-3.01,-1.38]){box(model,x,1.97,.4,.11,.40,1.22,mat(0x776d61,.42,.56,true),.035);cyl(model,x,2.30,1.11,.11,.08,brass)}
  box(model,-2.19,1.82,.40,1.95,.11,1.30,mat(0x746057,.48,.52),.045);
  // Front-left portable CRT, tilted back, with a deep body and side labels.
  const portable=crt(model,-4.18,1.45,1.87,2.12,2.30,1.82,'portrait',{color:0x3d4b42,wide:true,yaw:.28,tilt:-.16,label:'T-87'});
  const ps=decal(portable,-1.071,.08,-.04,.96,1.21,'電波 / 27','#805e46','#d5b58b',-.03);ps.rotation.y=-Math.PI/2;
  for(const [y,z,w,h,text,bg,fg,a] of [[.59,.35,.51,.33,'RUN','#9b443f','#d7a16e',.14],[-.51,.27,.59,.38,'遊戯','#534c73','#d9b498',-.12],[.21,-.56,.43,.27,'1986','#ad873b','#282c3c',.06]]){const label=decal(portable,-1.078,y,z,w,h,text,bg,fg,a);label.rotation.y=-Math.PI/2}
  const px=decal(portable,-.71,-.76,1.041,.26,.37,'87','#73473f','#deb387',-.11);
  tube(portable,[[-.86,1.06,-.28],[-.86,1.25,-.28],[.69,1.25,-.28],[.69,1.06,-.28]],.045,mat(0x514647,.4,.55),12);
  // Right-hand radio computer and the wide, higher yellow street-game monitor.
  const radio=group(model,3.62,1.15,.64,-.07);box(radio,0,0,0,3.34,1.90,2.06,mat(0x463551,.44,.28,true),.14);
  frame(radio,-.72,.12,1.073,1.58,1.40,1.37,1.17,.11,black);makeScreen(radio,-.72,.12,1.14,1.34,1.14,'mono');
  box(radio,.93,-.05,1.059,1.35,1.50,.04,mat(0x3f304a,.51,.35,true),.036);
  for(let i=0;i<3;i++)knob(radio,.48+i*.37,.47,1.105,.086,0x43324a);
  knob(radio,.74,-.29,1.11,.19,0x3e3147);knob(radio,1.31,-.27,1.11,.18,0x3e3147);
  for(let i=0;i<3;i++)button(radio,.43,-.09-i*.25,1.105,.08,0x81636d);
  decal(radio,.93,.76,1.084,1.09,.14,'MEMORY / LEVEL','#342840','#bfa262');
  decal(radio,1.19,.22,1.090,.31,.19,'17','#245661','#bde8b4',-.05);decal(radio,-1.55,-.30,1.088,.16,.53,'再生','#a0473a','#e3aa73',0);
  const cassetteTop=group(radio,.64,.98,.1,0,-Math.PI/2);cassette(cassetteTop,0,0,0,1.20,.58);
  for(let i=0;i<7;i++)button(radio,-1.35+i*.29,-.79,1.095,.17,i===0?0xb75c2d:0x776078);
  box(model,3.83,2.29,-.79,2.54,.51,1.8,mat(0x574460,.54,.25,true),.065);crt(model,3.98,3.20,-.90,2.95,1.56,1.66,'street',{color:0x44304c,label:'CHANNEL / 17',yaw:-.13});
  // Keyboard caps and legends are separate meshes, with real per-row heights.
  const [glyphCanvas,glyphQ]=cv(512,512);glyphQ.clearRect(0,0,512,512);const glyphs='1234567890QWERTYUIOPASDFGHJKLZXCVBNM[];:,./+-=!?';glyphQ.fillStyle='#aacbc8';glyphQ.font='bold 30px monospace';glyphQ.textAlign='center';glyphQ.textBaseline='middle';for(let i=0;i<glyphs.length;i++)glyphQ.fillText(glyphs[i],(i%8)*64+32,Math.floor(i/8)*64+32);const glyphMat=new T.MeshBasicMaterial({map:tex(glyphCanvas),transparent:true,depthWrite:false,toneMapped:false,opacity:.86});
  function legend(parent,char,x,y,z,w=.12,h=.13){const i=glyphs.indexOf(char);if(i<0)return;const g=new T.PlaneGeometry(w,h),uv=g.attributes.uv;for(let k=0;k<uv.count;k++)uv.setXY(k,(i%8+uv.getX(k))/8,1-(Math.floor(i/8)+1-uv.getY(k))/8);const m=mesh(parent,g,glyphMat,x,y,z);m.rotation.x=-Math.PI/2;m.castShadow=false}
  function keyboard(x,z,yaw,width=3.72){const g=group(model,x,.14,z,yaw),scale=width/3.72;g.scale.setScalar(scale);box(g,0,0,0,3.72,.22,1.55,mat(0x62506e,.48,.28,true),.10);box(g,0,.10,0,3.53,.10,1.35,mat(0x252334,.55,.25),.055);
    const rows=['1234567890-+','QWERTYUIOP[]','ASDFGHJKL;:','ZXCVBNM,./?'];
    for(let r=0;r<5;r++)for(let k=0;k<14;k++){if(r===4&&k>3&&k<10)continue;const space=r===4&&k===3,w=space?1.62:.218,xx=(k-6.5)*.247+(space?.73:0),zz=(r-2)*.244,yy=.227+(4-r)*.018;const cap=group(g,xx,yy,zz);const color=space?0xc29827:(k===0||k===13)&&r%2===0?0x3fada1:(r+k)%4===0?0x766480:0x4b3e63;box(cap,0,0,0,w,.145,.218,mat(color,.4,.16),.027);box(cap,0,.074,0,w*.85,.01,.168,mat(color,.41,.15),.021);if(!space)legend(cap,rows[r%4][k%rows[r%4].length],-.018,.083,-.014);interact(cap,'key',{baseY:yy,cap})}
    for(const xx of [-1.6,1.6])topScrew(g,xx,.14,.63,.026);for(let i=0;i<3;i++)led(g,1.38+i*.09,.21,-.66,i===0?P.teal:0x8d7546);box(g,0,-.13,.59,3.41,.05,.10,rubber,.02);return g}
  keyboard(-.12,3.80,-.10,3.87);keyboard(3.62,2.82,-.045,3.11);
  // Cats are modeled with gold ceramic bodies, collars, painted faces and pivoting paws.
  function cat(parent,x,y,z,s,glowing=false){const g=group(parent,x,y,z);g.scale.setScalar(s);const gold=new T.MeshStandardMaterial({color:glowing?0xf5b909:0xb99836,metalness:glowing?.23:.68,roughness:.29,emissive:glowing?0xffb000:0x221600,emissiveIntensity:glowing?.55:.1});ball(g,0,.29,0,.23,.32,.19,gold);ball(g,0,.64,0,.24,.21,.2,gold);for(const a of [-1,1]){const ear=mesh(g,new T.ConeGeometry(.10,.20,3),gold,a*.16,.82,0);ear.rotation.z=-a*.14;ball(g,a*.12,.08,.1,.095,.09,.10,gold);tube(g,[[a*.06,.65,.187],[a*.10,.665,.189],[a*.137,.643,.176]],.009,black,8);tube(g,[[a*.16,.60,.178],[a*.22,.58,.159]],.007,black,3)}ball(g,0,.596,.197,.026,.018,.013,mat(0xa1273b));torus(g,0,.43,0,.19,.025,mat(0x9b1e39));cyl(g,0,.37,.184,.055,.019,brass);decal(g,0,.24,.201,.15,.20,'福','#d8b950','#573936');const arm=group(g,.26,.45,0);ball(arm,0,.10,0,.075,.16,.08,gold);ball(arm,0,.235,.01,.083,.07,.07,gold);interact(g,'cat',{arm,phase:rand()*10});if(glowing){const l=new T.PointLight(0xffd30c,3.6,2.5);l.position.set(0,.5,.2);g.add(l)}return g}
  box(model,-3.48,.99,-.07,.55,1.92,1.14,mat(0x4e4158,.52,.3,true),.05);vents(model,-3.76,.99,.06,.70,.37,8,'side');cat(model,-3.48,1.98,-.04,.79,true);cat(tower,.79,4.87,-.37,.53);
  // Green enamel mug with an open rim and a real handle.
  const mug=group(model,1.69,.11,1.21,.16);const profile=[[0,0],[.22,0],[.25,.04],[.27,.64],[.245,.67],[.22,.62],[.20,.06],[0,.06]].map(p=>new T.Vector2(...p));mesh(mug,new T.LatheGeometry(profile,40),mat(0x277461,.34,.2,true));const mh=torus(mug,.28,.36,0,.18,.035,mat(0x286756,.36,.2));mh.rotation.y=Math.PI/2;decal(mug,0,.33,.25,.32,.20,'夜更け','#93493d','#d5a471');
  const can=group(model,-4.79,.25,.02,0,.02);can.rotation.z=Math.PI/2+.16;const[cc,cq]=cv(512,256);cq.fillStyle='#277969';cq.fillRect(0,0,512,256);cq.fillStyle='#20354a';cq.font='900 84px serif';cq.fillText('ラムネ',52,157);cq.font='22px serif';cq.fillText('冷やしてお飲みください',27,220);const cm=new T.MeshStandardMaterial({map:tex(cc),metalness:.4,roughness:.44});mesh(can,new T.CylinderGeometry(.225,.225,.76,40),cm);for(const y of [-.39,.39]){const cap=mesh(can,new T.CylinderGeometry(.222,.222,.026,40),silver,0,y,0);const ring=torus(can,0,y,0,.194,.014,silver);ring.rotation.x=Math.PI/2}const tab=torus(can,0,.411,.055,.055,.012,black);tab.rotation.x=Math.PI/2;
  // Tapes, cards, repair notes and exposed connectors close up the foreground.
  function looseTape(x,z,ry){const g=group(model,x,.11,z,ry,-Math.PI/2);box(g,0,0,0,.91,.55,.14,mat(0x302b3a,.55,.2,true),.045);decal(g,0,.06,.073,.76,.30,'C-90 / MIX','#7da18a','#2f3f46');for(const a of [-1,1]){cyl(g,a*.20,-.02,.084,.079,.012,black);cyl(g,a*.20,-.02,.094,.035,.012,silver)}return g}
  looseTape(-2.78,3.70,-.2);looseTape(-3.56,3.22,.14);looseTape(2.27,4.2,.08);
  const card=group(model,-2.3,.105,4.54,-.16);box(card,0,0,0,.70,.12,.8,mat(0x526773,.49,.3,true),.035);for(let i=0;i<7;i++)box(card,-.22+i*.075,.076,.39,.042,.012,.10,brass,.003);
  for(let i=0;i<3;i++){const m=decal(model,1.78+i*.3,.07,3.87+(i%2)*.22,.55,.42,i?'87-06':'調整済','#b9ab81','#493b54',i*.16);m.rotation.x=-Math.PI/2}
  for(let i=0;i<18;i++){let x=-4.7+rand()*9.2,z=3.05+rand()*1.8;if(x>-.9&&x<1.7)continue;const sc=group(model,x,.07,z,rand()*3,-Math.PI/2);screw(sc,0,0,0,.023)}
  // Broad, thick leaves emerge from the right rear without closing the room.
  const plant=group(model,5.15,.09,-.5);const pot=mesh(plant,new T.CylinderGeometry(.29,.20,.50,32),mat(0x2b2d3a,.66,.2),0,.25,0);cyl(plant,0,.5,0,.27,.025,black).rotation.x=0;
  for(let i=0;i<7;i++){const sh=new T.Shape();sh.moveTo(0,0);sh.bezierCurveTo(-.38,.46,-.28,1.0,0,1.6);sh.bezierCurveTo(.29,1.04,.36,.42,0,0);const leaf=mesh(plant,new T.ExtrudeGeometry(sh,{depth:.035,bevelEnabled:true,bevelSize:.022,bevelThickness:.02,bevelSegments:2,steps:1,curveSegments:12}),mat(i%2?0x406322:0x294929,.47,.05));leaf.position.set(0,.4,0);leaf.scale.y=1.6;leaf.rotation.set(.3+rand()*.4,i*.82,(i-3)*.22);tube(leaf,[[0,0,.05],[0,.7,.057],[0,1.51,.05]],.009,mat(0x8b963e),10)}
  // Antennas, rear wiring and the tightly coiled radio lead.
  const wire=mat(0x1b1827,.79,.1),blueWire=mat(0x29698c,.57,.2);
  function antenna(parent,x,y,z,h,lean=.15){tube(parent,[[x,y,z],[x+lean,y+h*.65,z-.13],[x+lean*1.4,y+h,z-.18]],.019,silver,3);cyl(parent,x,y,z,.06,.15,brass).rotation.x=0;ball(parent,x+lean*1.4,y+h,z-.18,.032,.032,.032,silver)}
  antenna(model,-4.75,1.81,.34,2.33,-.25);antenna(model,-1.44,3.37,-.2,1.44,.09);antenna(model,3.86,3.94,-1.01,1.9,.58);
  tube(model,[[-.9,.22,3.22],[-1.65,.09,2.71],[-2.35,.08,2.6],[-2.46,.52,1.96]],.031,wire,34);
  tube(model,[[3.17,.25,2.24],[2.17,.10,2.05],[1.53,.11,2.28],[1.33,.35,1.44]],.034,wire,28);
  tube(model,[[.13,1.55,-2.78],[-.24,.97,-3.19],[.69,.12,-3.44],[2.71,.13,-2.9],[3.81,.53,-1.69]],.036,wire,40);
  tube(model,[[-4.30,.6,1.03],[-4.78,.09,.63],[-4.67,.12,-1.16],[-3.2,.11,-2.41],[-1.89,.5,-1.68]],.029,wire,38);
  const spiral=[];for(let i=0;i<150;i++){const t=i/149,a=t*Math.PI*24;spiral.push([1.36+t*.97,.36+Math.sin(a)*.09,.74+Math.cos(a)*.09])}tube(model,spiral,.022,blueWire,150);
  for(const [x,z] of [[-2.5,2.7],[1.4,2.2],[3.6,2.16]]){box(model,x,.115,z,.23,.16,.13,black,.025);cyl(model,x,.14,z+.085,.043,.08,brass)}
  // Violet rim, warm task light and local CRT light establish the reference's contrast.
  scene.add(new T.HemisphereLight(0xaaa0bb,0x27121f,.90));
  const key=new T.DirectionalLight(0xffdbac,3.4);key.position.set(-4.5,8,6);key.castShadow=true;key.shadow.mapSize.set(2048,2048);Object.assign(key.shadow.camera,{left:-8,right:8,top:8,bottom:-8,near:.5,far:30});key.shadow.bias=-.00025;key.shadow.normalBias=.025;key.shadow.radius=3;key.target.position.set(0,1,0);scene.add(key,key.target);
  const fill=new T.DirectionalLight(0xc1b3d9,1.3);fill.position.set(0,3,8);scene.add(fill);
  const rim=new T.DirectionalLight(0xa733ff,1.7);rim.position.set(5,5,-4);scene.add(rim);
  const magenta=new T.PointLight(0xe22bc9,5,6,2);magenta.position.set(4.2,4.4,-2.7);scene.add(magenta);
  const cool=new T.PointLight(0x21bfcb,4,5,2);cool.position.set(-3.7,2.8,3.0);scene.add(cool);
  let hovered=null,pointerDown=null,dragging=false,signalKick=0,feedbackUntil=0,lastTexture=-1,lastTime=0,lastRender=0,raf=0,dirty=true,lastFit=1;
  const raycaster=new T.Raycaster(),pointer=new T.Vector2();
  function pick(event){const r=canvas.getBoundingClientRect();pointer.set((event.clientX-r.left)/r.width*2-1,1-(event.clientY-r.top)/r.height*2);raycaster.setFromCamera(pointer,camera);const hits=raycaster.intersectObjects(model.children,true);for(const hit of hits)return hit.object.userData.action||null;return null}
  function wake(){dirty=true;if(!raf&&!disposed&&!document.hidden)raf=requestAnimationFrame(render)}
  function select(state){if(hovered===state)return;hovered=state;canvas.dataset.hover=state?.type||'';canvas.style.cursor=state?'pointer':dragging?'grabbing':'grab';wake()}
  function action(state){if(!state)return;const t=performance.now()/1000;state.pressedAt=t;canvas.dataset.interaction=state.type;
    if(state.type==='key'){state.pressed=1;feedbackUntil=t+1;signalKick=.7;setTimeout(wake,1100)}
    if(state.type==='button'){state.pressed=1;signalKick=1.2;state.on=!state.on}
    if(state.type==='knob'){state.targetAngle=state.targetAngle>.65?-.5:state.targetAngle+.32;signalKick=.9}
    if(state.type==='toggle'){state.targetAngle=state.targetAngle>0?-.35:.35;signalKick=1.1}
    if(state.type==='cassette'){state.openedAt=t;setTimeout(wake,1700)}
    if(state.type==='cat'){state.waveAt=t}
    if(state.type==='screen'){state.pulseUntil=t+.65;feedbackUntil=t+.65}
    renderer.shadowMap.needsUpdate=true;wake();
  }
  canvas.addEventListener('pointermove',event=>{if(!dragging)select(pick(event))});
  canvas.addEventListener('pointerleave',()=>select(null));
  canvas.addEventListener('pointerdown',event=>{pointerDown={x:event.clientX,y:event.clientY,state:pick(event)}});
  canvas.addEventListener('pointerup',event=>{if(pointerDown&&Math.hypot(event.clientX-pointerDown.x,event.clientY-pointerDown.y)<5)action(pointerDown.state);pointerDown=null});
  controls.addEventListener('start',()=>{dragging=true});controls.addEventListener('end',()=>{dragging=false;wake()});controls.addEventListener('change',wake);
  canvas.addEventListener('keydown',event=>{const offset=camera.position.clone().sub(controls.target),spherical=new T.Spherical().setFromVector3(offset);let handled=true;if(event.key==='ArrowLeft')spherical.theta-=.10;else if(event.key==='ArrowRight')spherical.theta+=.10;else if(event.key==='ArrowUp')spherical.phi=Math.max(.2,spherical.phi-.08);else if(event.key==='ArrowDown')spherical.phi=Math.min(1.48,spherical.phi+.08);else if(event.key==='+'||event.key==='=')spherical.radius*=.91;else if(event.key==='-')spherical.radius*=1.09;else if(event.key==='Enter')action(hovered);else handled=false;if(handled){event.preventDefault();camera.position.copy(controls.target).add(new T.Vector3().setFromSpherical(spherical));controls.update();wake()}});
  function paintScreen(screen,t,realTime){const{q,c,base,kind,state,phase}=screen;q.clearRect(0,0,c.width,c.height);if(kind==='anime'||kind==='portrait'){q.fillStyle='#171729';q.fillRect(0,0,c.width,c.height);q.drawImage(base,Math.sin(t*.3+phase)*1.1,Math.sin(t*.4+phase)*.5,c.width,c.height)}else drawGame(q,kind,t+phase);
    q.fillStyle='rgba(21,6,12,.065)';for(let y=Math.floor(t*4)%3;y<c.height;y+=3)q.fillRect(0,y,c.width,1);
    if(!reduced&&Math.sin(t*.28+phase)>.999){q.fillStyle='rgba(255,226,164,.07)';for(let i=0;i<12;i++)q.fillRect(rand()*c.width,rand()*c.height,rand()*40+2,1)}
    if(!reduced&&(state===hovered||realTime<(state.pulseUntil||0))){const scanY=(realTime*180+phase*50)%c.height;q.fillStyle='rgba(255,238,200,.035)';q.fillRect(0,scanY,c.width,11)}
    const vignette=q.createRadialGradient(c.width/2,c.height/2,c.height*.3,c.width/2,c.height/2,c.width*.65);vignette.addColorStop(0,'rgba(8,3,12,0)');vignette.addColorStop(1,'rgba(12,5,14,.48)');q.fillStyle=vignette;q.fillRect(0,0,c.width,c.height);
    q.strokeStyle='rgba(255,242,218,.11)';q.lineWidth=3;q.beginPath();q.moveTo(18,24);q.bezierCurveTo(70,10,c.width-80,12,c.width-22,24);q.stroke();
    if(realTime<feedbackUntil&&kind==='boot'){q.fillStyle='#063837';q.fillRect(35,310,440,43);q.fillStyle='#5bf5bb';q.font='bold 21px monospace';q.fillText('INPUT RECEIVED  ▪',54,339)}screen.map.needsUpdate=true;
  }
  function resize(){const width=host.clientWidth,height=host.clientHeight;if(!width||!height)return;renderer.setSize(width,height,false);camera.aspect=width/height;const fit=Math.max(1,1.15/camera.aspect);camera.position.sub(controls.target).multiplyScalar(fit/lastFit).add(controls.target);lastFit=fit;camera.far=150;camera.updateProjectionMatrix();controls.maxDistance=70*fit;controls.update();wake()}
  function render(ms){raf=0;if(disposed||document.hidden)return;if(!dragging&&!dirty&&ms-lastRender<32){raf=requestAnimationFrame(render);return}lastRender=ms;const time=ms/1000,dt=Math.min(.05,time-(lastTime||time));lastTime=time;controls.update();signalKick=reduced?signalKick:signalKick*Math.exp(-dt*2.5);
    let active=false;
    for(const state of targets){const hover=state===hovered?1:0;state.hover=reduced?hover:T.MathUtils.damp(state.hover,hover,15,dt);for(const material of state.highlight)material.emissiveIntensity=(material.userData.baseGlow||0)+state.hover*.2;
      if(state.type==='key'){const age=time-(state.pressedAt||-10),press=age<.28?Math.sin(Math.min(1,age/.28)*Math.PI):0;state.root.position.y=state.baseY-(reduced?0:state.hover*.018+press*.067);active||=press>0}
      if(state.type==='button'){const age=time-(state.pressedAt||-10),press=age<.3?Math.sin(age/.3*Math.PI):0;state.cap.position.z=state.baseZ-(reduced?0:press*.044);for(const material of state.highlight)material.emissiveIntensity=state.hover*.18+(state.on?.12:0);active||=press>0}
      if(state.type==='knob'){state.angle=reduced?state.targetAngle:T.MathUtils.damp(state.angle,state.targetAngle,10,dt);state.dial.rotation.z=state.angle}
      if(state.type==='toggle'){state.angle=reduced?state.targetAngle:T.MathUtils.damp(state.angle,state.targetAngle,12,dt);state.arm.rotation.x=state.angle}
      if(state.type==='cassette'){const age=time-state.openedAt,target=age<1.5?.58:0;state.angle=reduced?target:T.MathUtils.damp(state.angle,target,6,dt);state.door.rotation.x=state.angle;active||=age<2.6}
      if(state.type==='cat'){const age=time-(state.waveAt||-10),idle=Math.max(0,Math.sin(time*.27+state.phase))**12;state.arm.rotation.z=reduced?(age<1.5?.18:0):age<1.6?Math.sin(age*8)*.27:Math.sin(time*1.3)*idle*.11;active||=age<1.8}
      if(state.type==='screen')state.material.color.setScalar((state.kind==='portrait'?1:state.kind==='boot'?1.12:1.28)+state.hover*.07+(reduced?0:Math.sin(time*1.15+state.root.id)*.012));
    }
    for(const m of motion){if(m.type==='meter')m.obj.rotation.z=(reduced?0:Math.sin(time*.8+m.phase)*.08)+signalKick*.11;if(!reduced&&m.type==='reel')m.obj.rotation.z=time*.22+m.phase;if(!reduced&&m.type==='speaker')m.obj.position.z=m.z+Math.sin(time*11+m.phase)*.0018;if(m.type==='led')m.obj.material.emissiveIntensity=1.3+signalKick*.8+(reduced?0:Math.sin(time*.9+m.phase)*.18)}
    if(time-lastTexture>.085){for(const screen of screens)paintScreen(screen,reduced?0:time,time);lastTexture=time}
    if(active)renderer.shadowMap.needsUpdate=true;renderer.render(scene,camera);canvas.dataset.ready='true';renderer.shadowMap.autoUpdate=false;dirty=false;if(!raf&&(!reduced||active))raf=requestAnimationFrame(render);
  }
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(host);
  function onMotion(event){reduced=event.matches;controls.enableDamping=!reduced;wake()}reduceQuery.addEventListener('change',onMotion);
  function onVisibility(){if(document.hidden){cancelAnimationFrame(raf);raf=0}else{lastTime=0;wake()}}document.addEventListener('visibilitychange',onVisibility);
  function destroy(){if(disposed)return;disposed=true;delete canvas.dataset.mounted;cancelAnimationFrame(raf);controls.dispose();resizeObserver.disconnect();reduceQuery.removeEventListener('change',onMotion);document.removeEventListener('visibilitychange',onVisibility);scene.traverse(o=>{if(o.isMesh){o.geometry.dispose();if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose()}});textures.forEach(t=>t.dispose());renderer.dispose()}
  document.addEventListener('astro:before-swap',destroy,{once:true});resize();wake();
}
mountLabScene();
document.addEventListener('astro:page-load', mountLabScene);
