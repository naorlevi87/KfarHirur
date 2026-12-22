// Canvas is used only while changing consciousness. A small, coherent mask grows
// independently from several places; the pictures, controls and timeline stay DOM/SVG.
import { flushSync } from 'react-dom';
import naor from '../assets/art/paper-n4.webp';
import shay from '../assets/art/paper-s10.webp';
import { createChoreography, shuffled } from './ArtChoreography.js';
import { paperInk } from './PaperInk.js';
import { paperScroll, sceneText, sceneLabels, sceneLayout, isControl } from './ArtScene.js';

const PALETTES = {
  naor: { url: naor, paper: '#9faaf1', rgb: '159,170,241' },
  shay: { url: shay, paper: '#cc3900', rgb: '204,57,0' },
};
const images = {};
export function preloadArt() {
  for (const [mode, { url }] of Object.entries(PALETTES)) {
    if (!images[mode]) {
      const image = new Image();
      image.src = url;
      images[mode] = image;
    }
  }
}

function paint(ctx, mode, w, h, scroll) {
  const { paper, rgb } = PALETTES[mode];
  const image = images[mode];
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
  if (image?.naturalWidth) {
    const iw = Math.min(w, 800), ih = iw * image.naturalHeight / image.naturalWidth;
    const x = (w - iw) / 2;
    for (let y = -((scroll % ih + ih) % ih); y < h; y += ih) ctx.drawImage(image, x, y, iw, ih);
  }
  const veil = ctx.createLinearGradient(0, 0, w, 0);
  for (const [at, alpha] of [[0,.20],[.27,.50],[.73,.50],[1,.20]]) veil.addColorStop(at, `rgba(${rgb},${alpha})`);
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, w, h);
  // Match the stationary desktop edge feather during the color transition.
  if(w>800){
    const feather=ctx.createLinearGradient(0,0,w,0);
    const stops=[[0,1],[(w/2-400)/w,1],[(w/2-305)/w,.20],[(w/2-245)/w,0],[(w/2+245)/w,0],[(w/2+305)/w,.20],[(w/2+400)/w,1],[1,1]];
    for(const [at,alpha] of stops)feather.addColorStop(at,`rgba(${rgb},${alpha})`);
    ctx.fillStyle=feather;ctx.fillRect(0,0,w,h);
  }

}

const smooth = t => { t = Math.max(0, Math.min(1, t)); return t*t*(3-2*t); };
function field(w,h,plan) {
  const {points,phase}=plan;
  const data = new Float32Array(w*h);
  let max = 0;
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const u=x/(w-1), v=y/(h-1);
    const n = .047*Math.sin(u*31 + v*14+phase) + .035*Math.sin(v*36-u*19-phase) + .022*Math.sin(u*65+v*52+phase*.7);
    let d = Infinity;
    for (const [px,py,delay] of points) {
      const dx=u-px, dy=v-py;
      d=Math.min(d, Math.hypot(dx*.85,dy*1.12)+delay);
    }
    const value = Math.max(0,d+n);
    data[y*w+x]=value; max=Math.max(max,value);
  }
  for(let i=0;i<data.length;i++) data[i]=data[i]/max;
  return data;
}

// Capture actual text positions rather than inventing characters or rasterizing the UI.
function visibleBounds(el,bounds){
  const r=el.getBoundingClientRect();
  return r.width>0 && r.height>0 && r.right>bounds.left && r.left<bounds.right &&
    r.bottom>bounds.top+78 && r.top<bounds.bottom-12 && getComputedStyle(el).visibility!=='hidden';
}
function collectWords(el,bounds) {
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),pieces=[];
  let node;
  while ((node=walker.nextNode())) {
    for (const m of node.textContent.matchAll(/\S+/gu)) {
      const range=document.createRange();
      range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
      const r=range.getBoundingClientRect();
      if(r.width>0 && r.top>bounds.top+72 && r.bottom<bounds.bottom+6 && r.left>=bounds.left && r.right<=bounds.right)
        pieces.push({node,start:m.index,text:m[0],r});
    }
  }
  return pieces;
}
function textIsVisible(el,r){
  // Avoid launching letters from text covered by an open preview or clipped by scrolling.
  const x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
  const hit=document.elementFromPoint(x,y);
  return !hit||hit===el||el.contains(hit)||hit.contains(el);
}
function releaseWords(root,incoming,plan,count=plan.count,slotOffset=0) {
  if(!count)return null;
  const bounds=root.getBoundingClientRect();
  const preview=root.querySelector('.tl-preview');
  const scope=preview && visibleBounds(preview,bounds)?preview:root;
  const elements=sceneText(scope,bounds);
  const groups=elements.filter(el=>!el.closest('h1,h2,h3,a,button,[data-stay-readable]')&&el.animate&&visibleBounds(el,bounds)&&el.textContent.trim()).map(el=>({
    el,style:getComputedStyle(el),pieces:collectWords(el,bounds).filter(w=>textIsVisible(el,w.r)),
  })).filter(g=>g.pieces.length && (g.el.closest('[data-voice-reading],[data-paper-copy]')
    ? Boolean(CSS.highlights && window.Highlight)
    : g.pieces.length<=60 && g.pieces.length===Array.from(g.el.textContent.matchAll(/\S+/gu)).length));
  // Every visible candidate is eligible. Pick different elements first, then
  // fill remaining slots from the other words. This stays independent of copy length.
  const candidates=groups.flatMap(group=>group.pieces.map((word,index)=>({
    group,word,index,glyphs:typeof Intl.Segmenter==='function'
      ? Array.from(new Intl.Segmenter('he',{granularity:'grapheme'}).segment(word.text))
      : Array.from(word.text).map((segment,index)=>({segment,index})),
  })).filter(({glyphs})=>glyphs.some(g=>/\p{L}/u.test(g.segment))));
  const ordered=shuffled(candidates),usedGroups=new Set(),selected=[];
  const buttonWord=ordered.find(c=>c.group.el.closest('a[href],button,[role=button]'));
  if(buttonWord){selected.push(buttonWord);usedGroups.add(buttonWord.group);}
  for(const c of ordered){
    if(selected.length===count)break;
    if(!usedGroups.has(c.group)){selected.push(c);usedGroups.add(c.group);}
    if(selected.length===count)break;
  }
  for(const c of ordered){
    if(selected.length===count)break;
    if(!selected.includes(c))selected.push(c);
  }
  if(!selected.length)return null;
  const heroes=[],anims=[],hidden=[],excluded=new Set(),reserved=[];
  const layer=document.createElement('div');
  layer.className='art-copy-fragments';layer.setAttribute('aria-hidden','true');
  root.appendChild(layer);
  selected.forEach((c,i)=>{c.slot=slotOffset+i;});
  for(const group of usedGroups){
    const {el,style,pieces}=group;
    const reading=el.closest('[data-voice-reading],[data-paper-copy]');
    const chosen=selected.filter(c=>c.group===group).sort((a,b)=>b.index-a.index);
    for(const {word,index,glyphs,slot} of chosen){
      const options=glyphs.filter(g=>/\p{L}/u.test(g.segment));
      const g=options[Math.floor(Math.random()*options.length)],segments=[];
      const add=(start,end,hero=false)=>{
        if(end<=start)return;
        const range=document.createRange();
        range.setStart(word.node,word.start+start);range.setEnd(word.node,word.start+end);
        const r=range.getBoundingClientRect();
        const text=word.text.slice(start,end);
        if(hero && reading)reserved.push(range);
        if(hero)heroes.push({text,r,slot,fontFamily:style.fontFamily,fontSize:style.fontSize,fontWeight:style.fontWeight,color:style.color});
        segments.push({text,r,hero});
      };
      add(0,g.index);add(g.index,g.index+g.segment.length,true);add(g.index+g.segment.length,word.text.length);
      pieces.splice(index,1,...segments);
    }
    if(reading)continue;
    // CTA buttons have independent movement; letters are taken from the remaining visible copy.
    excluded.add(el);
    el.dataset.artFragmented='true';
    if(!isControl(el))hidden.push(el.animate([{opacity:0},{opacity:0}],{duration:4000,fill:'forwards'}));
    pieces.forEach(({text,r,hero},i)=>{
      if(hero)return;
      const span=document.createElement('span');
      span.className='art-copy-fragment';span.textContent=text;span.dir='auto';
      Object.assign(span.style,{left:`${r.left-bounds.left}px`,top:`${r.top-bounds.top}px`,fontFamily:style.fontFamily,fontWeight:style.fontWeight,fontSize:style.fontSize,lineHeight:`${r.height}px`,color:style.color,textShadow:style.textShadow});
      layer.appendChild(span);
      const angle=plan.wordPhase+i*2.39996+chosen[0].slot;
      const sign=Math.sin(angle)>0?1:-1;
      const dx=Math.cos(angle)*(18+(i%5)*7),dy=Math.sin(angle)*(13+(i%4)*9);
      const turn=sign*(7+(i%5)*6);
      const off=`translate(${dx}px,${dy}px) rotate(${turn}deg) scale(.8)`;
      const mid=`translate(${-sign*5}px,${dy*.25}px) rotate(${-turn*.35}deg) scale(1.08)`;
      const rest='translate(0,0) rotate(0deg) scale(1)';
      const frames=incoming
        ? [{opacity:0,transform:off},{opacity:1,transform:mid,offset:.62},{opacity:1,transform:rest}]
        : [{opacity:1,transform:rest},{opacity:1,transform:mid,offset:.36},{opacity:0,transform:off}];
      anims.push(span.animate(frames,{duration:incoming?1030:830,delay:(i%9)*47,easing:'cubic-bezier(.25,.65,.3,1)',fill:'both'}));
    });
  }
  // Only lift the selected letters in a long passage. This works on a
  // partially visible paragraph and leaves the rest of its lines readable.
  if(reserved.length)CSS.highlights.set('voice-letter',new Highlight(...reserved));
  let cleaned=false;
  const clean=()=>{
    if(cleaned)return;
    cleaned=true;
    if(reserved.length)CSS.highlights.delete('voice-letter');
    hidden.forEach(a=>a.cancel());anims.forEach(a=>a.cancel());excluded.forEach(el=>delete el.dataset.artFragmented);layer.remove();
  };
  return {excluded,clean,heroes:heroes.sort((a,b)=>a.slot-b.slot)};
}

// The timeline is SVG, not a paragraph. Read character boxes in world space,
 // convert to viewport pixels, and never touch the pan/zoom transform.
function timelineGlyphs(el,bounds){
  const matrix=el.getScreenCTM?.();
  if(!matrix||!el.getExtentOfChar)return [];
  const style=getComputedStyle(el),factor=Math.hypot(matrix.a,matrix.b);
  const glyphs=[];
  for(const m of el.textContent.matchAll(/\p{L}/gu)){
    try{
      const box=el.getExtentOfChar(m.index);
      const q=[new DOMPoint(box.x,box.y),new DOMPoint(box.x+box.width,box.y),
        new DOMPoint(box.x,box.y+box.height),new DOMPoint(box.x+box.width,box.y+box.height)].map(p=>p.matrixTransform(matrix));
      const xs=q.map(p=>p.x),ys=q.map(p=>p.y);
      const left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
      if(right-left<1||left<bounds.left+3||right>bounds.right-3||top<bounds.top+79||bottom>bounds.bottom-3)continue;
      const r={left,right,top,bottom,width:right-left,height:bottom-top};
      if(!textIsVisible(el,r))continue;
      glyphs.push({text:m[0],r,source:el,box:{x:box.x,y:box.y,width:box.width,height:box.height},
        fontFamily:style.fontFamily,fontSize:`${Math.max(10,parseFloat(style.fontSize)*factor)}px`,fontWeight:style.fontWeight,color:style.fill||style.color});
    }catch{ /* unsupported or clipped glyph; keep other visible labels */ }
  }
  return glyphs;
}
// Hide only the real selected SVG glyphs, leaving all other characters in
// their original positions. The holes remain until the exact landing.
let landingMaskId=0;
const SVG_NS='http://www.w3.org/2000/svg';
function reserveTimelineGlyphs(heroes){
  const grouped=new Map();
  for(const h of heroes){if(h.source&&h.box){if(!grouped.has(h.source))grouped.set(h.source,[]);grouped.get(h.source).push(h.box);}}
  const masks=[];
  for(const [el,boxes] of grouped){
    const svg=el.ownerSVGElement;if(!svg)continue;
    try{
      const bounds=el.getBBox(),pad=3;
      const defs=document.createElementNS(SVG_NS,'defs');
      const mask=document.createElementNS(SVG_NS,'mask');
      const id=`art-glyph-mask-${++landingMaskId}`;
      mask.setAttribute('id',id);mask.setAttribute('maskUnits','userSpaceOnUse');mask.setAttribute('maskContentUnits','userSpaceOnUse');mask.style.maskType='luminance';
      for(const [k,v] of Object.entries({x:bounds.x-pad,y:bounds.y-pad,width:bounds.width+pad*2,height:bounds.height+pad*2}))mask.setAttribute(k,String(v));
      function rect(b,fill,grow=0){
        const r=document.createElementNS(SVG_NS,'rect');
        for(const [k,v] of Object.entries({x:b.x-grow,y:b.y-grow,width:b.width+grow*2,height:b.height+grow*2}))r.setAttribute(k,String(v));
        r.setAttribute('fill',fill);mask.appendChild(r);
      }
      rect(bounds,'white',pad);
      for(const box of boxes)rect(box,'black',.35);
      defs.appendChild(mask);svg.appendChild(defs);
      const previous=el.getAttribute('mask');
      el.setAttribute('mask',`url(#${id})`);el.dataset.artLandingMask=id;
      masks.push({el,defs,previous});
    }catch{ /* if a node disappeared mid-layout, do not change its DOM */ }
  }
  return ()=>{
    for(const {el,defs,previous} of masks){
      if(previous===null)el.removeAttribute('mask');else el.setAttribute('mask',previous);
      delete el.dataset.artLandingMask;defs.remove();
    }
  };
}
function releaseTimelineLabels(root,incoming,plan,count=plan.count,slotOffset=0) {
  if(!count)return null;
  const bounds=root.getBoundingClientRect();
  const labels=shuffled(Array.from(root.querySelectorAll('.tl-feature svg text'))
    .filter(el=>visibleBounds(el,bounds)&&Number(el.closest('.tl-node')?.getAttribute('opacity')??1)>.1)
    .map(el=>({el,glyphs:timelineGlyphs(el,bounds)})).filter(x=>x.glyphs.length));
  const chosen=labels.slice(0,count),heroes=[],anims=[];
  chosen.forEach(({el,glyphs},slot)=>{
    const letter=glyphs[Math.floor(Math.random()*glyphs.length)];
    heroes.push({...letter,slot:slotOffset+slot});
    // The text stays anchored; it briefly loses its ink as a real character escapes.
    anims.push(el.animate(incoming
      ? [{opacity:.16},{opacity:.45,offset:.5},{opacity:1}]
      : [{opacity:1},{opacity:.65,offset:.32},{opacity:.16}],
      {duration:incoming?1540:1150,delay:slot*35,easing:'ease-in-out',fill:'both'}));
    const node=el.closest('.tl-node')?.querySelector('.tl-node-point');
    if(node){
      anims.push(node.animate(incoming
        ? [{opacity:.55,transform:'scale(1.34)'},{opacity:1,transform:'scale(.83)',offset:.58},{opacity:1,transform:'scale(1)'}]
        : [{opacity:1,transform:'scale(1)'},{opacity:1,transform:'scale(1.45)',offset:.5},{opacity:.65,transform:'scale(1.08)'}],
        {duration:incoming?1180:950,delay:slot*85,easing:'ease-in-out',fill:'both'}));
    }
  });
  // At a very deep zoom only one item may be visible. Its real characters can
  // still take different flights, rather than making fake nodes appear.
  if(heroes.length<count&&chosen.length){
    const extras=shuffled(chosen.flatMap(x=>x.glyphs)).filter(g=>!heroes.some(h=>h.r.left===g.r.left&&h.r.top===g.r.top));
    for(const g of extras.slice(0,count-heroes.length))heroes.push({...g,slot:slotOffset+heroes.length});
  }
  if(!heroes.length)return null;
  const releaseMasks=reserveTimelineGlyphs(heroes);
  let done=false;
  const clean=()=>{if(done)return;done=true;anims.forEach(a=>a.cancel());releaseMasks();};
  return {excluded:new Set(),heroes,clean};
}
function releasePage(root,incoming,plan){
  const timeline=root.querySelector('.tl-feature');
  if(!timeline)return releaseWords(root,incoming,plan);
  const preview=root.querySelector('.tl-preview');
  if(!preview)return releaseTimelineLabels(root,incoming,plan);
  // With an open window, choose from its actual visible text. When the small
  // card leaves the road exposed, let some of those labels participate too.
  const expanded=preview.classList.contains('tl-preview--expanded');
  const count=expanded?plan.count:Math.ceil(plan.count/2);
  const words=releaseWords(root,incoming,plan,count);
  const n=words?.heroes.length??0;
  const nodes=expanded?null:releaseTimelineLabels(root,incoming,plan,plan.count-n,n);
  if(!words)return nodes;
  if(!nodes)return words;
  return {excluded:words.excluded,heroes:[...words.heroes,...nodes.heroes],clean(){words.clean();nodes.clean();}};
}

function flyLetter(root, hero, incoming, plan) {
  if(!hero)return null;
  const bounds=root.getBoundingClientRect(), r=hero.r;
  const span=document.createElement('span');
  span.className='art-foreground-letter';span.setAttribute('aria-hidden','true');
  span.textContent=hero.text;
  span.dataset.move=plan.slots[hero.slot].name;
  span.dataset.artSlot=String(hero.slot);
  const slot=plan.slots[hero.slot];
  const size=parseFloat(hero.fontSize)||17;
  const scale=Math.min(9,Math.max(2,Math.min(bounds.width*.37,slot.size)/size));
  const x=r.left+r.width/2-bounds.left, y=r.top+r.height/2-bounds.top;
  const dx=bounds.width*slot.x-x,dy=bounds.height*slot.y-y;
  Object.assign(span.style,{left:`${x}px`,top:`${y}px`,fontFamily:hero.fontFamily,fontSize:hero.fontSize,fontWeight:hero.fontWeight??'700',lineHeight:`${r.height}px`,color:hero.color});
  root.appendChild(span);
  const pose=(tx,ty,rz,ry,sc)=>`translate(-50%,-50%) perspective(700px) translate(${tx}px,${ty}px) rotateZ(${rz}deg) rotate${slot.axis}(${ry}deg) scale(${sc})`;
  const rest=pose(0,0,0,0,1);
  const front=pose(dx,dy,0,0,scale);
  const bx=Math.max(-78,Math.min(78,dy*slot.bend)), by=Math.max(-95,Math.min(95,-dx*slot.bend));
  const sign=slot.direction, spin=slot.spin*sign;
  const frames=incoming
    ? [{transform:pose(dx,dy,0,-90*sign,scale),opacity:1},{transform:front,opacity:1,offset:.18},{transform:pose(dx*.52-bx,dy*.56-by,-spin*.72,slot.tilt,scale*.59),opacity:1,offset:.58},{transform:pose(-7*sign,8,12*sign,0,1.16),opacity:1,offset:.85},{transform:rest,opacity:1}]
    : [{transform:rest,opacity:1},{transform:pose(dx*.18+bx*.45,dy*.24+by*.45,-spin*.32,0,Math.min(2.2,scale)),opacity:1,offset:.24},{transform:pose(dx*.72+bx,dy*.77+by,spin,-slot.tilt,scale*.84),opacity:1,offset:.57},{transform:front,opacity:1,offset:.84},{transform:pose(dx,dy,0,90*sign,scale),opacity:1}];
  const delay=incoming?slot.delay*.75:slot.delay;
  const anim=span.animate(frames,{duration:(incoming?1550:1280)-delay,delay,easing:'cubic-bezier(.32,.15,.35,1)',fill:'both'});
  let cleaned=false;
  const clean=()=>{if(cleaned)return;cleaned=true;anim.cancel();span.remove();};
  // Do not reveal the real glyph or remove its flying counterpart independently.
  const finished=anim.finished;finished.catch(()=>{});
  return {clean,finished};
}

// The chosen lab motion: the letters migrate individually to and from
// the real swatch, without a glow or a whole-word flip.
function animateNarrator(el,incoming) {
  const mode=el.classList.contains('cs-art-name--shay')?'shay':'naor';
  const target=mode;
  const dot=el.closest('.cs-toggle')?.querySelector('.cs-art-option--'+target+' .cs-art-dot');
  const dr=dot?.getBoundingClientRect();
  return Array.from(el.querySelectorAll('.cs-art-letter')).map((glyph,i)=>{
    const r=glyph.getBoundingClientRect();
    const dx=dr?dr.left+dr.width/2-r.left-r.width/2:0;
    const dy=dr?dr.top+dr.height/2-r.top-r.height/2:19;
    const swayed=(i-1)*5, turn=(i%2?1:-1)*12;
    const dotPose=`translate(${dx}px,${dy}px) scale(.12)`;
    const frames=incoming
      ? [{opacity:0,transform:dotPose},{opacity:1,transform:`translate(${swayed}px,-3px) rotate(${turn}deg)`,offset:.65},{opacity:1,transform:'none'}]
      : [{opacity:1,transform:'none'},{opacity:1,transform:`translate(${swayed}px,4px) rotate(${turn}deg)`,offset:.4},{opacity:0,transform:dotPose}];
    return glyph.animate(frames,{duration:incoming?850:660,delay:i*(incoming?110:100),easing:'cubic-bezier(.32,.05,.28,1)',fill:'both'});
  });
}

function animateCopy(root, incoming, exclude, plan) {
  const bounds=root.getBoundingClientRect();
  const narrator=root.querySelector('.cs-art-name--'+root.dataset.consciousnessMode);
  const elements=[...new Set([narrator,...sceneLabels(root,bounds)])].filter(Boolean);
  return elements.map((el, i) => {
    if(exclude?.has(el)&&!isControl(el))return;
    if(el.closest('[data-voice-reading],[data-paper-copy]'))return;
    if(el.matches('[data-voice-copy]')){
      // Never crossfade two different sentences in the same space. Finish
      // folding the old lines before React changes their content.
      const y=el.getBoundingClientRect().top / bounds.height;
      const button=el.classList.contains('art-button-label');
      const delay=button?0:Math.max(0,Math.min(1,y))*140;
      const flat={opacity:1,transform:'translateY(0) rotateX(0deg)'};
      const edge={opacity:0,transform:incoming?'translateY(6px) rotateX(-40deg)':'translateY(-6px) rotateX(40deg)'};
      return el.animate(incoming?[edge,flat]:[flat,edge],{
        duration:button?420:480,delay:incoming?delay:(button?800:640+delay),
        easing:'ease-in-out',fill:'both',
      });
    }
    if(el.closest('h1,h2,h3,[data-stay-readable]'))return;
    if(!isControl(el)&&el.closest('a[href],button,[role=button]')&&!el.matches('.cs-art-name'))return;
    if(el.classList.contains('cs-art-name')) return animateNarrator(el,incoming);
    if(isControl(el)) {
      const moves=[
        ['rotate(2deg) translateX(2px)','rotate(-4deg) translateX(-3px)','rotate(4deg)','rotate(-3deg) scale(.96)'],
        ['scale(1.07,.89)','scale(.94,1.08)','scale(1.04,.95)','scale(.97,1.02)'],
        ['translateY(-5px) rotate(-2deg)','translateY(3px) rotate(2deg)','translateY(-2px)','translateY(2px) scale(.98)'],
        ['skewX(-7deg) rotate(-1deg)','skewX(7deg) rotate(2deg)','skewX(-3deg)','skewX(2deg) scale(.97)'],
      ][plan.buttonVariant];
      const shake=incoming
        ? [{transform:moves[3]},{transform:moves[1],offset:.25},{transform:moves[2],offset:.54},{transform:moves[0],offset:.75},{transform:'none'}]
        : [{transform:'none'},{transform:moves[0],offset:.23},{transform:moves[1],offset:.36},{transform:moves[2],offset:.56},{transform:moves[0],offset:.79},{transform:moves[3]}];
      return el.animate(shake,{duration:incoming?700:930,delay:incoming?75:50,easing:'ease-in-out',fill:incoming?'none':'forwards'});
    }
    const r=el.getBoundingClientRect();
    if (r.bottom < bounds.top+72 || r.top > bounds.bottom || el.closest('header')) return;
    return el.animate(incoming
      ? [{opacity:.72,transform:'translateY(7px) rotate(1deg)'},{opacity:1,transform:'none'}]
      : [{opacity:1,transform:'none'},{opacity:.72,transform:'translateY(-6px) rotate(-1deg)'}],
      {duration:incoming?800:590, delay:incoming?(i%4)*100:400+(i%4)*90, easing:'ease-in-out', fill:incoming?'none':'forwards'});
  }).flat().filter(Boolean);
}

// Keep copy legible as the local paper changes, independently of the React mode.
function localInk(root,from) {
  const saved=new Map();
  const paperText=paperInk(root,from);
  const reading=root.querySelector('[data-voice-reading]');
  const extras='[data-reading-out] p,[data-stay-readable],.site-identity-subtitle,.site-hamburger,.cs-sublabel,.cs-toggle,.cs-art-name,.site-identity-wordmark,svg text,.art-foreground-letter,.art-copy-fragment';
  let elements=[];
  let last=-100,refresh=-Infinity;
  return {
    reset(){paperText?.reset(); refresh=-Infinity; last=-100;},
    update(now,values,mw,mh,threshold,edge) {
      const bounds=root.getBoundingClientRect();
      paperText?.update(bounds,values,mw,mh,threshold,edge);
      if(now-last<32)return;last=now;
      if(!elements.length||now-refresh>180){elements=[...new Set([...sceneLabels(root,bounds),...root.querySelectorAll(extras)])];refresh=now;}
      for(const el of elements){
        if(!el.isConnected)continue;
        if(paperText && el.closest('main :is(h1,h2,h3,[data-paper-copy],[data-stay-readable])'))continue;
        if(el.closest('.tl-preview,.kig-share-card,[data-stay-readable] bdi'))continue;
        const r=el.getBoundingClientRect();
        if(!r.width||!r.height||r.bottom<bounds.top||r.top>bounds.bottom)continue;
        const x=Math.max(0,Math.min(mw-1,Math.floor((r.left+r.width/2-bounds.left)/bounds.width*mw)));
        const y=Math.max(0,Math.min(mh-1,Math.floor((r.top+r.height/2-bounds.top)/bounds.height*mh)));
        const a=smooth((threshold-values[y*mw+x]+edge)/(2*edge));
        const light=from==='naor'?1-a:a;
        const mix=light;
        const blend=(a,b)=>a.map((v,i)=>Math.round(v+(b[i]-v)*mix)).join(',');
        const ink='rgb('+blend([255,255,255],[23,26,72])+')';
        // The opposite halo keeps the moving ink readable during its brief
        // midtone phase, then vanishes as the new paper settles.
        const halo=4*mix*(1-mix);
        const outline='rgba('+blend([26,19,44],[255,255,255])+','+(halo*.82)+')';
        const rgb=blend([204,57,0],[159,170,241]);
        const props={'--ink':ink,'--text-primary':ink,'--text-body':ink,'--text-heading':ink,'--paper-rgb':rgb,'color':ink};
        if(isControl(el))props['--art-button']='rgba('+blend([83,23,0],[255,247,231])+',.40)';
        if(el.matches('.site-identity-wordmark'))props.filter='invert('+(1-mix)+')';
        if(el.matches('svg text')){props.fill=ink;if(!el.closest('.tl-node'))props.stroke='rgba('+rgb+',.82)';}
        if(!el.matches('svg text,.site-identity-wordmark,.site-hamburger,.cs-toggle'))props['text-shadow']='0 0 2px '+outline+', 0 0 4px '+outline;
        if(reading && el.matches('[data-voice-copy], [data-stay-readable], .art-foreground-letter')){
          const contrast=mix>.5?'rgb(225 231 255 / .8)':'rgb(64 16 0 / .88)';
          props['text-shadow']+=', 0 1px 3px '+contrast;
        }
        if(el.matches('p,blockquote,li'))props['text-shadow']+=', 0 0 5px rgba('+rgb+',.95), 0 0 12px rgba('+rgb+',.85)';
        if(!saved.has(el))saved.set(el,new Map());
        for(const [key,value] of Object.entries(props)){
          const original=saved.get(el);
          if(!original.has(key))original.set(key,[el.style.getPropertyValue(key),el.style.getPropertyPriority(key)]);
          el.style.setProperty(key,value);
        }
      }
    },
    clean(){paperText?.clean();for(const [el,props] of saved)for(const [key,[value,priority]] of props){if(value)el.style.setProperty(key,value,priority);else el.style.removeProperty(key);}saved.clear();}
  };
}

// Let the new lines take over the visible slice of the essay in reading
// order. The two soft edges never overlap. Both are in viewport coordinates,
// independent of how much taller one narrator's text is.
function turnReadingPage(root,scroll) {
  const article=scroll?.querySelector('[data-voice-reading]');
  if(!article)return;
  const before=article.getBoundingClientRect(), view=scroll.getBoundingClientRect();
  if(before.bottom<=view.top || before.top>=view.bottom)return;
  if(!CSS.supports('mask-image', 'linear-gradient(black, transparent)'))return;
  const old=article.cloneNode(true);
  old.removeAttribute('data-voice-reading');
  old.setAttribute('data-reading-out','');
  old.setAttribute('aria-hidden','true');
  const frame=document.createElement('div');
  frame.inert=true;
  Object.assign(frame.style,{position:'absolute',inset:'0',top:view.top-root.getBoundingClientRect().top+'px',
    overflow:'hidden',pointerEvents:'none',zIndex:2});
  Object.assign(old.style,{position:'absolute',top:before.top-view.top+'px',
    left:before.left-view.left+'px',width:before.width+'px'});
  frame.append(old);
  return ()=>{
    root.append(frame);
    const after=article.getBoundingClientRect();
    const height=view.height;
    const feather=38;
    const edge=(node,top,out)=>{
      const start=view.top-top;
      node.style.maskImage=out
        ? 'linear-gradient(transparent 50%, black calc(50% + 38px))'
        : 'linear-gradient(black calc(50% - 38px), transparent 50%)';
      const half=Math.max(before.height,after.height)+height+feather;
      node.style.maskSize='100% '+(2*half)+'px';
      node.style.maskRepeat='no-repeat';
      return node.animate([start-half-feather,start-half+height+feather].map(y=>({maskPosition:'0 '+y+'px'})),
        {duration:760,easing:'cubic-bezier(.34,.14,.36,1)',fill:'both'});
    };
    const out=edge(old,before.top,true);
    const enter=edge(article,after.top,false);
    const clean=()=>{
      if(!frame.parentNode)return;
      frame.remove();
      enter.cancel();out.cancel();
      article.style.removeProperty('mask-image');
      article.style.removeProperty('mask-size');
      article.style.removeProperty('mask-repeat');
    };
    enter.onfinish=clean;
    return clean;
  };
}

// A single chromatic wave travels across the viewport from the actual tap.
// Only its moving edge is illuminated, not the whole screen at once.
function touchSpark(root,to,touch) {
  const bounds=root.getBoundingClientRect(), button=root.querySelector('.cs-toggle')?.getBoundingClientRect();
  if(!button)return {clean(){}};
  const x=(touch?.x??(button.left+button.width/2))-bounds.left;
  const y=(touch?.y??(button.top+button.height/2))-bounds.top;
  const layer=document.createElement('canvas');
  layer.className='art-touch-wave';
  layer.setAttribute('aria-hidden','true');
  layer.width=Math.max(1,Math.round(bounds.width));layer.height=Math.max(1,Math.round(bounds.height));
  const ctx=layer.getContext('2d');
  if(!ctx)return {clean(){}};
  root.append(layer);
  const maxRadius=Math.hypot(Math.max(x,bounds.width-x),Math.max(y,bounds.height-y));
  const tint=to==='shay'?'255,167,103':'166,185,255';
  const start=performance.now();
  let done=false,frame;
  const clean=()=>{if(done)return;done=true;cancelAnimationFrame(frame);layer.remove();};
  function tick(now){
    const p=Math.max(0,Math.min(1,(now-start)/850));
    const r=12+(maxRadius+100)*p;
    const band=27+38*p;
    const inner=Math.max(0,r-band),outer=r+band;
    const strength=Math.min(1,p*12)*(1-.72*p);
    const gradient=ctx.createRadialGradient(x,y,inner,x,y,outer);
    gradient.addColorStop(0,'rgba('+tint+',0)');
    gradient.addColorStop(.27,'rgba('+tint+','+(.12*strength)+')');
    gradient.addColorStop(.49,'rgba('+tint+','+(.36*strength)+')');
    gradient.addColorStop(.57,'rgba('+tint+','+(.23*strength)+')');
    gradient.addColorStop(1,'rgba('+tint+',0)');
    ctx.clearRect(0,0,layer.width,layer.height);
    ctx.fillStyle=gradient;ctx.fillRect(0,0,layer.width,layer.height);
    if(p<1)frame=requestAnimationFrame(tick);else clean();
  }
  frame=requestAnimationFrame(tick);
  return {clean};
}

export function changeConsciousness({root, canvas, scrollElement, from, to, commit, touch}) {
  function immediate(){
    const layout=root && scrollElement && sceneLayout(root,scrollElement);
    if(layout){
      flushSync(commit);
      layout.preserveScroll();
    } else commit();
    return () => {};
  }
  if (!root || !canvas || !images[from]?.complete || !images[to]?.complete ||
      !images[from]?.naturalWidth || !images[to]?.naturalWidth ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return immediate();
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return immediate();
  const target=document.createElement('canvas'), mask=document.createElement('canvas');
  const oldArt=document.createElement('canvas'), newArt=document.createElement('canvas');
  const tc=target.getContext('2d'), mc=mask.getContext('2d');
  const oc=oldArt.getContext('2d'), nc=newArt.getContext('2d');
  if(!tc||!mc||!oc||!nc)return immediate();
  const plan=createChoreography();
  const ink=localInk(root,from);
  const spark=touchSpark(root,to,touch);
  let fragments=null, flights=[], outgoing=[], incomingEffects=[], frame, switched=false, ended=false, w=0,h=0,mw=0,mh=0,values,pixels;
  const start=performance.now(), duration=4000;
  let lastScroll=scrollElement?.scrollTop||0, cachedScroll=null;
  let finishReading;
  const clearSpatial=()=>{finishReading?.();fragments?.clean();fragments=null;flights.forEach(f=>f?.clean());flights=[];};
  const onTimelineMove=e=>{if(e.target.closest?.(".tl-feature")&&!e.target.closest?.(".tl-preview"))clearSpatial();};
  root.addEventListener("pointerdown",onTimelineMove,true);
  root.addEventListener("wheel",onTimelineMove,true);
  const finish = (cancelPending=false) => {
    if(ended)return;
    ended=true;
    cancelAnimationFrame(frame);
    if(!switched && !cancelPending){switched=true;commit();}
    finishReading?.();
    canvas.hidden=true;
    root.removeEventListener('pointerdown',onTimelineMove,true);
    root.removeEventListener('wheel',onTimelineMove,true);
    root.removeAttribute('data-art-changing');
    delete root.dataset.artVariant;
    delete root.dataset.artCopyOut;
    outgoing.forEach(a=>a.cancel());incomingEffects.forEach(a=>a.cancel());
    fragments?.clean();
    flights.forEach(f=>f?.clean());
    spark.clean();
    ink.clean();
    root.dispatchEvent(new Event('art-transition-end'));
  };
  root.dataset.artChanging='true';
  root.dataset.artVariant=plan.signature;
  root.dispatchEvent(new CustomEvent('art-transition-start',{detail:{from,to,duration}}));
  canvas.hidden=false;
  function tick(now) {
    const p=Math.max(0,Math.min(1,(now-start)/duration));
    // Logical pixels, capped to the viewport; no full-size texture copies or WebGL setup.
    const width=root.clientWidth,height=root.clientHeight;
    if(width!==w||height!==h){
      if (w && h) clearSpatial();
      w=width;h=height;
      if(!w||!h){finish();return;}
      canvas.width=target.width=oldArt.width=newArt.width=w; canvas.height=target.height=oldArt.height=newArt.height=h;
      cachedScroll=null;
      mw=96; mh=Math.max(64,Math.min(220,Math.round(mw*h/w)));
      mask.width=mw; mask.height=mh; values=field(mw,mh,plan);
      pixels=mc.createImageData(mw,mh);
    }
    if(p>=.17&&!switched&&!root.dataset.artCopyOut){
      root.dataset.artCopyOut='true';fragments=releasePage(root,false,plan);flights=(fragments?.heroes??[]).map(hero=>flyLetter(root,hero,false,plan));outgoing=animateCopy(root,false,fragments?.excluded,plan);
    }
    if(p>=.49&&!switched){
      switched=true;
      outgoing.forEach(a=>a.cancel());
      outgoing=[];
      fragments?.clean();
      flights.forEach(f=>f?.clean());
      const layout=sceneLayout(root,scrollElement);
      const turn=turnReadingPage(root,scrollElement);
      flushSync(commit);
      ink.reset();
      layout.preserveScroll?.();
      finishReading=turn?.();
      lastScroll=scrollElement?.scrollTop||0;
      fragments=releasePage(root,true,plan);
      flights=(fragments?.heroes??[]).map(hero=>flyLetter(root,hero,true,plan)).filter(Boolean);
      const layoutEffects=layout.play(fragments?.excluded);
      incomingEffects=[...animateCopy(root,true,fragments?.excluded,plan),...layoutEffects];
      // The letters and their real text land in one paint. Never reveal the
      // finished paragraph from an estimated timeout while a glyph is flying.
      const landingGroup=fragments,landingFlights=flights;
      Promise.allSettled(landingFlights.map(f=>f.finished)).then(()=>{
        if(fragments!==landingGroup||flights!==landingFlights)return;
        landingGroup?.clean();landingFlights.forEach(f=>f.clean());
        fragments=null;flights=[];
      });
    }
    const scroll=scrollElement?.scrollTop||0;
    if(scroll!==lastScroll){ if(Math.abs(scroll-lastScroll)>2)clearSpatial(); lastScroll=scroll; }
    const paper=paperScroll(scrollElement);
    if(cachedScroll!==paper){
      paint(oc,from,w,h,paper);paint(nc,to,w,h,paper);cachedScroll=paper;
    }
    ctx.drawImage(oldArt,0,0);
    tc.globalCompositeOperation='copy';tc.drawImage(newArt,0,0);
    const edge=.18, threshold=-edge+p*(1+2*edge);
    for(let i=0;i<values.length;i++){
      pixels.data[i*4+3]=Math.round(255*smooth((threshold-values[i]+edge)/(2*edge)));
    }
    mc.putImageData(pixels,0,0);
    tc.globalCompositeOperation='destination-in';
    tc.imageSmoothingEnabled=true;
    tc.drawImage(mask,0,0,w,h);
    tc.globalCompositeOperation='source-over';
    ctx.drawImage(target,0,0);
    ink.update(now,values,mw,mh,threshold,edge);
    if(p<1)frame=requestAnimationFrame(tick);else { delete root.dataset.artCopyOut;finish(); }
  }
  tick(start);
  // A second tap before the midpoint cancels the uncommitted change.
  const stop=()=>finish();
  stop.cancelPending=()=>{
    const pending=!switched;
    finish(true);
    return pending;
  };
  return stop;
}
