// Progress is always measured from the Naor end, including on reversal.
const clamp = n => Math.max(0,Math.min(1,n));
const smooth = n => (n=clamp(n), n*n*(3-2*n));
const mixColor = (a,b,q) => 'rgb('+a.map((v,i)=>Math.round(v+(b[i]-v)*q)).join(' ')+')';
const dark=[54,33,69], white=[255,255,255], navy=[23,26,72];
const lavender=[239,222,236], orange=[165,46,8];
const duration=2500, margin=.26;
export function runMomentWave(root,from,commit) {
  let last=performance.now();
  let w=root.clientWidth,h=root.clientHeight;
  const dx=.42, dy=Math.sqrt(1-dx*dx);
  const distance=(x,y)=>Math.hypot(dx*x/w,dy*y/h);
  let progress=from==='shay'?1:0, sign=progress?-1:1;
  // Shorten the quiet tails without changing the order when the user reverses.
  const front=()=>progress*(1+2*margin)-margin+.046*Math.sin(2*Math.PI*progress);
  const mix=(x,y,r)=>smooth(.5+(front()-clamp(distance(x,y)))/(r*2));
  const wave={get progress(){return smooth(front())},mix};
  const points=[], glyphs=[], touched=new Map(), titles=new Map();
  function set(el,key,value){
    if(!touched.has(el)) touched.set(el,new Map());
    const keys=touched.get(el);
    if(!keys.has(key)) keys.set(key,el.style.getPropertyValue(key));
    el.style.setProperty(key,value);
  }
  function measure(selector,render,r=.17){
    for(const el of root.querySelectorAll(selector)){
      const rect=el.getBoundingClientRect();
      const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
      points.push({el,x,y,r,render,last:null});
    }
  }
  let layers=[],scroll;
  function measureScene(){
    w=root.clientWidth;
    h=root.clientHeight;
    points.length=0;
    scroll?.removeEventListener('scroll',onScroll);
    scroll=root.querySelector('.tl-preview__expanded-scroll');
    scroll?.addEventListener('scroll',onScroll,{passive:true});
    const ink=(el,q)=>{
      set(el,'color',mixColor(navy,white,q));
      set(el,'text-shadow','0 1px 3px rgb(34 14 45 / '+(.7*Math.sin(Math.PI*q))+')');
    };
    measure('.site-identity-subtitle,.cs-sublabel,.map-heading',ink,.055);
    measure('.tl-hint',(el,q)=>set(el,'color',mixColor([36,43,101],[255,235,210],q)));
    measure('.site-hamburger-line',(el,q)=>set(el,'background-color',mixColor(navy,white,q)));
    measure('.site-identity-wordmark',(el,q)=>{
      const shade=.94*Math.sin(Math.PI*q);
      set(el,'filter','invert('+q+') drop-shadow(0 1px 1px rgb(30 14 44 / '+shade+'))');
    },.09);
    measure('.cs-art-option',(el,q)=>{
      const warm=el.classList.contains('cs-art-option--shay');
      set(el,'--ring',warm?q:1-q);
      ink(el,q);
      if(warm)set(el.firstElementChild,'background-color',mixColor([204,57,0],[255,179,104],q));
    },.11);
    measure('.cs-art-name',(el,q)=>{
      q=smooth((front()+.242)/.49);
      const amount=el.classList.contains('cs-art-name--shay')?q:1-q;
      set(el,'opacity',String(smooth((amount-.24)/.76)));
      const side=el.classList.contains('cs-art-name--shay')?-1:1;
      set(el,'transform','translate('+((1-amount)*side*12)+'px,'+((1-amount)*19)+'px) rotateX('+((1-amount)*76)+'deg)');
    },.36);
    measure('.tl-preview__expanded-year time,.tl-preview__close-expanded,.dana-subtitle,.tl-teaser-footer',(el,q)=>{
      // Keep the little labels legible while the paper changes beneath them.
      set(el,'color',mixColor(dark,white,smooth((q-.46)/.24)));
      set(el,'text-shadow','0 1px 2px rgb(51 19 33 / '+(.66*Math.sin(Math.PI*q))+')');
    },.11);
    // The paper under each title letter changes as that letter turns edge-on.
    titles.clear();
    for(const el of root.querySelectorAll('.tl-preview__expanded-title,.tl-teaser h2')){
      const box=el.getBoundingClientRect();
      if(!box.width)continue;
      const y=box.top+box.height/2;
      const start=distance(box.left,y)-.055;
      const end=distance(box.right,y)+.055;
      titles.set(el,{box,start,span:end-start});
    }
    measure('.dana-copy blockquote',(el,q)=>set(el,'color',mixColor(dark,white,q)),.06);
    measure('.dana-story-thumb button',(el,q)=>set(el,'background-color',mixColor([249,237,246],[249,213,184],q)));
    measure('.tl-preview--expanded,.tl-teaser',(el,q)=>set(el,'color',mixColor(dark,white,q)),.37);
    measure('.tl-teaser-line,.tl-teaser-ring',(el,q)=>{
      set(el,'--teaser-ink',mixColor(dark,white,q));
      set(el,'--teaser-paper',mixColor(lavender,orange,q));
    });
    measure('.tl-road-layer,.tl-brush-overlay,.tl-node',(el,q)=>{
      set(el,'--road',mixColor([49,61,233],[255,241,137],q));
      set(el,'--ink',mixColor(navy,white,q));
      set(el,'--node-dab-pigment',mixColor([40,53,198],[255,247,196],q));
    },.4);
    measure('.tl-zoom-btn',(el,q)=>{
      set(el,'color',mixColor(navy,white,q));
      set(el,'background-color',mixColor([220,225,255],[110,30,0],q).replace(')', ' / '+(.94+.02*q)+')'));
      set(el,'border-color',mixColor([117,101,145],[255,187,129],q).replace(')', ' / '+(.52-.04*q)+')'));
    });
    layers=[root,...root.querySelectorAll('.tl-preview--expanded,.tl-teaser,.tl-preview__expanded-year')].map(el=>[el,el.getBoundingClientRect()]);
    measureGlyphs();
    for(const [el,box] of layers){
      set(el,'--cx',(-box.left-el.clientLeft)+'px');
      set(el,'--cy',(-box.top-el.clientTop)+'px');
      set(el,'--rx',w/dx+'px');set(el,'--ry',h/dy+'px');
    }
  }
  function measureGlyphs(){
    glyphs.length=0;
    for(const el of root.querySelectorAll('.moment-reader-word > span')){
      const b=el.getBoundingClientRect();
      if(b.bottom < -10 || b.top>h+10)continue;
      const x=(b.left+b.width/2)/w;
      const y=(b.top+b.height/2)/h;
      const title=titles.get(el.closest('h1,h2'));
      const side=el.closest('[data-voice-side]')?.dataset.voiceSide;
      // Paired glyphs use position, not character index, to share the same edge.
      const tilt=.28*Math.sin(side ? x*32+y*17 : (glyphs.length+1)*2.36);
      const d=title
        ? title.start+title.span*(x*w-title.box.left)/title.box.width
        : clamp(distance(x*w,y*h)+.082*(x-.5)*y+.009*Math.sin(x*34+y*14))-(side ? 0 : tilt*.106);
      glyphs.push({el,d,title,tilt,side,last:null});
    }
  }
  function render(){
    const f=front();
    for(const [el] of layers)set(el,'--front',(f*100)+'%');
    for(const p of points){
      const q=mix(p.x,p.y,p.r);
      if(q===p.last)continue;
      p.last=q;
      p.render(p.el,q);
    }
    for(const [el,{start,span}] of titles){
      const center=(f-start)/span*100;
      set(el,'--title-front',Math.max(-30,Math.min(130,center))+'%');
    }
    for(const g of glyphs){
      const linear=clamp(.5+(f-g.d)/.43);
      // Give the broad faces a long turn and make the edge-on interval brief.
      const open=smooth(linear);
      const t=g.title ? .68*open+.32*smooth((open-.42)/.16) : .57*open+.43*smooth((open-.42)/.16);
      if(t===g.last)continue;
      g.last=t;
      if(g.side){
        const visible=(t<.5 ? 'naor' : 'shay')===g.side;
        set(g.el,'visibility',visible?'visible':'hidden');
        if(!visible)continue;
      }
      const angle=(t<.5?t:t-1)*180;
      const lift=Math.sin(Math.PI*linear)**2;
      set(g.el,'transform',t===0||t===1?'none':'perspective(110px) translateY('+(-(3.3+g.tilt*4)*lift)+'px) scale('+(1+.17*lift)+') rotate3d('+g.tilt+',1,0,'+angle+'deg)');
      set(g.el,'color',t<.5?'#362145':'white');
      if(!g.title){
        if(t>0&&t<1)set(g.el,'text-shadow',t>.5?'0 1px 2px rgb(64 10 0 / '+(.74*lift)+')':'0 1px 2px rgb(255 238 235 / '+(.6*lift)+')');
        else set(g.el,'text-shadow','none');
      }
    }
  }
  let frame,dirty=false;
  const onScroll=()=>{dirty=true};
  measureScene();
  root.dataset.wave='active';
  const changes=new MutationObserver(onScroll);
  changes.observe(root.querySelector('.tl-feature'),{childList:true,subtree:true});
  const size=new ResizeObserver(onScroll);
  size.observe(root);
  const end=()=>{finish();commit(sign===1?'shay':'naor')};
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  motion.addEventListener('change',end);
  root.dispatchEvent(new CustomEvent('art-transition-start',{detail:{from:'naor',to:'shay',wave,duration}}));
  function finish(){
    size.disconnect();
    changes.disconnect();
    motion.removeEventListener('change',end);
    cancelAnimationFrame(frame);
    scroll?.removeEventListener('scroll',onScroll);
    root.dispatchEvent(new Event('art-transition-end'));
    delete root.dataset.wave;
    for(const [el,props] of touched) for(const [key,value] of props)el.style.setProperty(key,value);
  }
  function tick(now){
    if(dirty){measureScene();dirty=false}
    // Use elapsed time even when the phone misses a frame.
    const elapsed=Math.max(0,now-last);
    progress=clamp(progress+sign*elapsed/duration);
    last+=elapsed;
    render();
    if(sign===1?progress===1:progress===0){
      end();return;
    }
    frame=requestAnimationFrame(tick);
  }
  render();
  frame=requestAnimationFrame(tick);
  finish.reverse=()=>{sign*=-1};
  finish.destination=()=>sign===1?'shay':'naor';
  return finish;
}
