import { useEffect, useRef } from 'react';
import { paperScroll } from './ArtScene.js';
import flame from '../assets/art/motifs/flame.webp';
import hybrid from '../assets/art/motifs/flame-fish.webp';
import fish from '../assets/art/motifs/fish.webp';
import cat from '../assets/art/motifs/cat.webp';
import fox from '../assets/art/motifs/fox.webp';
import fractal from '../assets/art/motifs/fractal.webp';
import fractalNaor from '../assets/art/motifs/fractal-naor.webp';
import fractalShay from '../assets/art/motifs/fractal-shay.webp';
import foundation from '../assets/art/motifs/foundation-pure.webp';
import foundationSky from '../assets/art/motifs/foundation-sky.webp';
import constellation from '../assets/art/motifs/constellation-pure.webp';
import ripples from '../assets/art/motifs/ripples.webp';
import ripplesEmbers from '../assets/art/motifs/ripples-embers.webp';
import embers from '../assets/art/motifs/embers.webp';
import stairsNaor from '../assets/art/motifs/stairs-naor.webp';
import stairsShay from '../assets/art/motifs/stairs-shay.webp';
import pathNaor from '../assets/art/motifs/path-naor.webp';
import pathShay from '../assets/art/motifs/path-shay.webp';

// Separate articulated ink layers. Coordinates are on the illustrated paper,
// not on the timeline's zoom world or on the text layout.
const SOURCES={flame,hybrid,fish,cat,fox,fractal,fractalNaor,fractalShay,foundation,foundationSky,constellation,ripples,ripplesEmbers,embers,stairsNaor,stairsShay,pathNaor,pathShay};
const images={};
function loadSprites(){
  for(const [key,url] of Object.entries(SOURCES)){
    if(!images[key]){
      const im=new Image();
      im.src=url;
      images[key]=im;
    }
  }
}
const TILE=8188/724*390;
const MOTIFS=[
  {kind:'stairs',x:.045,y:88,size:177,side:1,angle:-.14,alpha:.55},
  {kind:'path',x:.975,y:305,size:202,side:-1,angle:-.29,alpha:.46},
  {kind:'path',x:.035,y:492,size:210,side:1,angle:.16,alpha:.45},
  {kind:'flow',x:.13,y:284,size:195,side:1,angle:-.08,alpha:.60},
  {kind:'fractal',x:.925,y:126,size:158,side:-1,angle:.12,alpha:.44},
  {kind:'face',x:.88,y:699,size:173,side:-1,angle:.08,alpha:.56},
  {kind:'structure',x:.17,y:701,size:177,side:1,angle:-.04,alpha:.54},
  {kind:'stairs',x:.94,y:938,size:192,side:-1,angle:.23,alpha:.50},
  {kind:'path',x:.07,y:1060,size:198,side:1,angle:-.11,alpha:.43},
  {kind:'flow',x:.91,y:1195,size:182,side:-1,angle:.47,alpha:.53},
  {kind:'ripple',x:.12,y:1360,size:183,side:1,angle:-.07,alpha:.49},
  {kind:'stairs',x:.96,y:1590,size:206,side:-1,angle:-.14,alpha:.49},
  {kind:'path',x:.035,y:1740,size:210,side:1,angle:.18,alpha:.41},
  {kind:'face',x:.11,y:1930,size:169,side:1,angle:-.34,alpha:.51},
  {kind:'structure',x:.93,y:2110,size:184,side:-1,angle:.04,alpha:.46},
  {kind:'flow',x:.91,y:2480,size:180,side:-1,angle:.17,alpha:.53},
  {kind:'stairs',x:.045,y:2660,size:195,side:1,angle:.12,alpha:.49},
  {kind:'fractal',x:.93,y:2790,size:167,side:-1,angle:.14,alpha:.44},
  {kind:'path',x:.95,y:3070,size:211,side:-1,angle:-.27,alpha:.44},
  {kind:'face',x:.11,y:3180,size:165,side:1,angle:-.15,alpha:.51},
  {kind:'ripple',x:.93,y:3430,size:176,side:-1,angle:.12,alpha:.45},
  {kind:'flow',x:.08,y:3600,size:185,side:1,angle:-.18,alpha:.51},
  {kind:'stairs',x:.035,y:3870,size:205,side:1,angle:-.13,alpha:.50},
  {kind:'fractal',x:.89,y:4040,size:155,side:-1,angle:.21,alpha:.40},
];
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const ease=t=>{t=clamp(t);return t*t*(3-2*t);};
function drawRaster(ctx,im,x,y,size,angle,alpha,deform=0){
  if(Array.isArray(ctx)){for(const target of ctx)drawRaster(target.ctx,im,x,y,size,angle,alpha*target.weight,deform);return;}
  if(!im||alpha<.007)return;
  ctx.save();
  ctx.globalAlpha=clamp(alpha);
  ctx.translate(x,y);ctx.rotate(angle);
  ctx.transform(1+deform*.12,deform*.10,-deform*.17,1-deform*.10,0,0);
  ctx.drawImage(im,-size/2,-size/2,size,size);
  ctx.restore();
}
function draw(ctx,key,x,y,size,angle,alpha,deform=0){
  const im=images[key];
  if(im?.complete&&im.naturalWidth)drawRaster(ctx,im,x,y,size,angle,alpha,deform);
}
// Paint a single shared silhouette. Complementary spatial masks exchange ink
// within the illustration rather than placing two translucent complete objects
// on top of each other (which made extra heads, eyes, and double outlines).
const MIX_SIZE=320;
let mixBuffers;
function mergeIllustrations(ctx,kind,a,b,t,x,y,size,angle,alpha,deform){
  if(t<=.004){draw(ctx,a,x,y,size,angle,alpha,deform);return;}
  if(t>=.996){draw(ctx,b,x,y,size,angle,alpha,deform);return;}
  const first=images[a],second=images[b];
  if(!first?.naturalWidth||!second?.naturalWidth){
    draw(ctx,first?.naturalWidth?a:b,x,y,size,angle,alpha,deform);return;
  }
  if(!mixBuffers){
    mixBuffers=Array.from({length:2},()=>{const c=document.createElement('canvas');c.width=c.height=MIX_SIZE;return c;});
  }
  const n=MIX_SIZE;
  // Every point progresses smoothly, with a different spatial phase; there is
  // no threshold that suddenly replaces the face of a whole illustration.
  const stops=Array.from({length:13},(_,i)=>i/12);
  const maskValue=v=>ease(t+.27*(.5-v)*Math.sin(Math.PI*t));
  for(let i=0;i<2;i++){
    const c=mixBuffers[i].getContext('2d');
    c.globalCompositeOperation='copy';c.drawImage(i===0?first:second,0,0,n,n);
    c.globalCompositeOperation='destination-in';
    const g=kind==='fractal'||kind==='ripple'
      ? c.createRadialGradient(n*.51,n*.49,0,n*.51,n*.49,n*.72)
      : kind==='structure'?c.createLinearGradient(0,0,0,n):c.createLinearGradient(0,n,n,0);
    for(const stop of stops){
      const target=maskValue(stop);
      g.addColorStop(stop,`rgba(0,0,0,${i===0?1-target:target})`);
    }
    c.fillStyle=g;c.fillRect(0,0,n,n);c.globalCompositeOperation='source-over';
  }
  const merged=mixBuffers[0].getContext('2d');merged.globalCompositeOperation='lighter';merged.drawImage(mixBuffers[1],0,0);merged.globalCompositeOperation='source-over';
  drawRaster(ctx,mixBuffers[0],x,y,size,angle,alpha,deform);
}
const TRIPLETS={
  flow:{naor:'fish',mid:'hybrid',shay:'flame'},
  fractal:{naor:'fractalNaor',mid:'fractal',shay:'fractalShay'},
  structure:{naor:'foundation',mid:'foundationSky',shay:'constellation'},
  ripple:{naor:'ripples',mid:'ripplesEmbers',shay:'embers'},
};
const BEHAVIOR={
  flow:{start:.02,end:.90},
  face:{start:.29,end:.88},
  fractal:{start:.12,end:.96},
  structure:{start:.20,end:.97},
  ripple:{start:.04,end:.79},
  stairs:{start:.10,end:.83},
  path:{start:.24,end:.98},
};
function motifGesture(kind,t,v,side){
  if(t===null||t<=0||t>=1)return {dx:0,dy:0,scale:1,turn:0,shine:0,echo:0};
  const arc=Math.sin(Math.PI*t),wave=Math.sin(Math.PI*2*t),round=ease(t);
  switch(kind){
    // Fish swims in a curved arc; it does not rush forward with everything else.
    case 'flow':return {dx:side*55*arc*v.travel,dy:(-24*arc+wave*9)*v.lift,scale:1+.23*arc,turn:side*.35*wave*v.turn,shine:.26*arc,echo:0};
    // A rosette blooms around a nearly fixed center and turns in its own time.
    case 'fractal':return {dx:side*9*wave,dy:-5*arc,scale:1+.32*arc*arc,turn:v.spin*Math.PI*2*round,shine:.20*arc,echo:arc*.25};
    // The animal peeks and withdraws late, with a small curious tilt.
    case 'face':return {dx:side*31*arc*arc*v.travel,dy:7*wave*v.lift,scale:1+.10*arc,turn:-side*.19*arc*v.turn,shine:.20*arc*arc,echo:0};
    // The stable foundation stays rooted; the constellation rises and opens.
    case 'structure':return {dx:side*6*arc,dy:-43*arc*v.lift,scale:1+.16*arc,turn:.08*wave,shine:.19*arc,echo:0};
    // Ripples spread radially rather than translating towards the viewer.
    case 'ripple':return {dx:side*5*wave,dy:7*arc,scale:1+.49*arc,turn:.11*wave,shine:.17*arc,echo:arc*.24};
    // Stairs slip gently vertically; the paper path unfurls horizontally.
    case 'stairs':return {dx:0,dy:-16*wave*v.lift,scale:1+.07*arc,turn:.06*wave,shine:.12*arc,echo:0};
    case 'path':return {dx:side*23*arc*v.travel,dy:8*Math.sin(3*Math.PI*t)*arc,scale:1+.12*arc,turn:side*.16*wave,shine:.12*arc,echo:0};
    default:return {dx:0,dy:0,scale:1,turn:0,shine:0,echo:0};
  }
}
function drawTriplet(ctx,kind,mode,from,to,morph,x,y,size,turn,alpha,phase){
  const art=TRIPLETS[kind],key=m=>art[m];
  const deform=kind==='structure'?.20:kind==='ripple'?.62:.42;
  if(morph===null){
    draw(ctx,key(mode),x,y,size,turn,alpha,Math.sin(phase)*(kind==='structure'?.012:.045));
    return;
  }
  const first=morph<.5?key(from):art.mid;
  const next=morph<.5?art.mid:key(to);
  const phaseInPose=morph<.5?morph*2:(morph-.5)*2;
  mergeIllustrations(ctx,kind,first,next,phaseInPose,x,y,size,turn,alpha,Math.sin(Math.PI*morph*2)*deform+Math.sin(phase)*(kind==='structure'?.012:.045));
}
const PAIRS={
  face:{naor:'cat',shay:'fox'},
  stairs:{naor:'stairsNaor',shay:'stairsShay'},
  path:{naor:'pathNaor',shay:'pathShay'},
};
function drawPair(ctx,kind,mode,from,to,morph,x,y,size,angle,alpha,phase){
  const key=m=>PAIRS[kind][m];
  if(morph===null){
    draw(ctx,key(mode),x,y,size,angle,alpha,Math.sin(phase)*.025);
    return;
  }
  const mix=morph;
  mergeIllustrations(ctx,kind,key(from),key(to),mix,x,y,size,angle,alpha,Math.sin(morph*Math.PI)*.16+Math.sin(phase)*.025);
}

export function ArtMotifs({rootRef,scrollRef,mode,paused}){
  const canvasRef=useRef(null),lightRef=useRef(null),modeRef=useRef(mode);
  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(()=>{
    const root=rootRef.current,canvas=canvasRef.current,lightCanvas=lightRef.current,scroller=scrollRef.current;
    const ctx=canvas?.getContext('2d',{alpha:true}),lightCtx=lightCanvas?.getContext('2d',{alpha:true});
    if(!root||!ctx||!lightCtx)return;
    loadSprites();
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    let raf=0,last=0,width=0,height=0,active=null,lastScroll=-1,lastMode=null,dirty=true;
    const start=e=>{
      const detail=e.detail??{};
      const from=detail.from??root.dataset.consciousnessMode;
      active={wave:detail.wave,from,to:detail.to??(from==='shay'?'naor':'shay'),start:performance.now(),duration:detail.duration??4000,
        // Keep each motif on its own patch of paper, but vary the excursion, timing,
        // and rotation each time. The final resting composition never changes.
        variations:MOTIFS.map(()=>({stagger:(Math.random()-.5)*.11,end:(Math.random()-.5)*.09,travel:.86+Math.random()*.40,
          lift:.82+Math.random()*.45,turn:.75+Math.random()*.50,spin:Math.random()<.5?-1:1}))};
      dirty=true;
    };
    const end=()=>{active=null;dirty=true;};
    const requestDraw=()=>{dirty=true;};
    root.addEventListener('art-transition-start',start);
    root.addEventListener('art-transition-end',end);
    scroller?.addEventListener('scroll',requestDraw,{passive:true});
    Object.values(images).forEach(im=>im.addEventListener('load',requestDraw));
    reduced.addEventListener?.('change',requestDraw);
    const resize=new ResizeObserver(requestDraw);resize.observe(root);

    function frame(now){
      raf=requestAnimationFrame(frame);
      if(document.hidden)return;
      const w=root.clientWidth,h=root.clientHeight;
      if(!w||!h)return;
      if(w!==width||h!==height){
        width=w;height=h;canvas.width=lightCanvas.width=w;canvas.height=lightCanvas.height=h;dirty=true;
      }
      const scroll=paperScroll(scroller);
      const current=modeRef.current;
      const modeChanged=current!==lastMode,scrollChanged=scroll!==lastScroll;
      // The idle artwork breathes very slowly; transitions run at up to 30fps.
      const fps=active?.wave?65:active?30:12;
      if(!dirty&&!modeChanged&&!scrollChanged&&(reduced.matches||(paused&&!active)||now-last<1000/fps))return;
      ctx.clearRect(0,0,w,h);lightCtx.clearRect(0,0,w,h);
      last=now;lastMode=current;lastScroll=scroll;dirty=false;
      const paperWidth=Math.min(w,800),scale=paperWidth/390,offset=(w-paperWidth)/2;
      const period=TILE*scale;
      const cycle=((scroll%period)+period)%period;
      const p=active&&!reduced.matches?(active.wave ? active.wave.progress : clamp((now-active.start)/active.duration)):null;
      for(let i=0;i<MOTIFS.length;i++){
        const motif=MOTIFS[i];
        const phase=reduced.matches?0:now/6800+i*1.77;
        const behavior=BEHAVIOR[motif.kind],v=active?.variations[i]??{stagger:0,end:0,travel:1,lift:1,turn:1,spin:1};
        // Foundation is grounded, ripples slosh, the warm skyline drifts slightly.
        const idleWarm=active&&p!==null?(active.from==='shay'?1-ease(p):ease(p)):(current==='shay'?1:0);
        const idleAmp=motif.kind==='structure'?.4+.95*idleWarm:motif.kind==='ripple'?1.35:1;
        const idleX=reduced.matches?0:Math.sin(phase)*2.4*scale*idleAmp;
        const idleY=reduced.matches?0:Math.cos(phase*.83)*3.4*scale*idleAmp;
        const idleTurn=reduced.matches?0:Math.sin(phase*.61)*.023*idleAmp;
        for(let shift=-period;shift<=h+period;shift+=period){
          const y0=motif.y*scale-cycle+shift;
          if(y0 < -260*scale || y0>h+260*scale)continue;
          // Different actions start at different times; nothing is a uniform wipe.
          const begin=clamp(behavior.start+v.stagger,0,.38);
          const endAt=clamp(behavior.end+v.end,begin+.50,.995);
          const t=active?.wave ? active.wave.mix(motif.x*paperWidth+offset,Math.max(0,Math.min(y0,h)),.255)
            : p===null?null:clamp((p-begin)/(endAt-begin));
          const q=t===null?null:active?.wave?t:ease(t);
          const gesture=motifGesture(motif.kind,t,v,motif.side);
          if(active?.wave) {
            gesture.dx*=.30;gesture.dy*=.30;gesture.shine*=.45;
            gesture.scale=1+(gesture.scale-1)*.34;
            gesture.turn=motif.kind==='fractal'?Math.sin(t*Math.PI)*.21:gesture.turn*.33;
            gesture.echo=0;
          }
          const x=offset+motif.x*paperWidth+idleX+gesture.dx*scale;
          const y=y0+idleY+gesture.dy*scale;
          const size=motif.size*scale*gesture.scale;
          const opacity=motif.alpha+gesture.shine;
          const turn=motif.angle+idleTurn+gesture.turn;
          // In light mode pigments multiply into paper. In the dark mode the
          // same drawing is rendered as luminous ink. Both materials evolve
          // continuously per motif, not at the global narrator commit.
          const lightWeight=q===null?(current==='shay'?1:0):(active.from==='shay'?1-q:q);
          const layers=[{ctx,weight:1-lightWeight},{ctx:lightCtx,weight:lightWeight*1.16}];
          if(TRIPLETS[motif.kind]){
            drawTriplet(layers,motif.kind,current,active?.from,active?.to,q,x,y,size,turn,opacity,phase);
            if(motif.kind==='fractal'&&gesture.echo>.01){
              drawTriplet(layers,'fractal',current,active?.from,active?.to,q,
                x+motif.side*size*.17,y+size*.18,size*.47,turn-v.spin*2*Math.PI*(q??0),gesture.echo,phase);
            }
            if(motif.kind==='ripple'&&gesture.echo>.02){
              const echo=active.to==='shay'?'embers':'ripples';
              draw(layers,echo,x+motif.side*size*.28,y-size*.22,size*.46,turn+v.spin*.2,gesture.echo,0);
            }
          } else if(PAIRS[motif.kind]) drawPair(layers,motif.kind,current,active?.from,active?.to,q,x,y,size,turn,opacity,phase);
        }
      }
    }
    raf=requestAnimationFrame(frame);
    return()=>{
      cancelAnimationFrame(raf);resize.disconnect();
      root.removeEventListener('art-transition-start',start);
      root.removeEventListener('art-transition-end',end);
      scroller?.removeEventListener('scroll',requestDraw);
      Object.values(images).forEach(im=>im.removeEventListener('load',requestDraw));
      reduced.removeEventListener?.('change',requestDraw);
    };
  },[rootRef,scrollRef,paused]);
  return <>
    <svg aria-hidden="true" width="0" height="0" style={{position:'absolute'}}><defs>
      <filter id="art-motif-light-ink" colorInterpolationFilters="sRGB">
        <feColorMatrix type="matrix" values="0 0 0 0 1   0 .48 0 0 .39   0 .32 0 0 .22   -.35 -1.12 -.18 0 1.50" result="ink"/>
        <feComposite in="ink" in2="SourceAlpha" operator="in"/>
      </filter>
    </defs></svg>
    <canvas ref={canvasRef} className="art-motif-canvas art-motif-ink" aria-hidden="true"/>
    <canvas ref={lightRef} className="art-motif-canvas art-motif-light" aria-hidden="true"/>
  </>;
}
