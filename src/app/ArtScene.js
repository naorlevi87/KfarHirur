// The animation reads the rendered scene, not the page's component names.
// Only the narrator, artwork and SVG map camera have special choreography.
const CONTROL='button,a[href],input,select,textarea,[role="button"],[role="switch"]';
const SKIP='[data-art-ignore],[hidden],[inert],[aria-hidden="true"],.art-copy-fragments,.art-foreground-letter,.cs-block';
const MEDIA='img,video,iframe,canvas,svg,object,[data-art-unit]';

export function isControl(el){return el.matches(CONTROL);}
function directText(el){return Array.from(el.childNodes).some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim());}
export function sceneVisible(el,bounds){
  const r=el.getBoundingClientRect();
  if(!(r.width>0&&r.height>0&&r.right>bounds.left&&r.left<bounds.right&&r.bottom>bounds.top&&r.top<bounds.bottom))return false;
  const s=getComputedStyle(el);
  return s.visibility!=='hidden'&&s.display!=='none';
}
export function sceneText(scope,bounds){
  // A group is an actual rendered text owner, with no nested text groups.
  // Plain labels and new controls work without an animation-specific class.
  const result=[];
  const owners=new Set();
  const walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);
  let node;
  while((node=walker.nextNode()))if(node.textContent.trim()&&node.parentElement)owners.add(node.parentElement);
  for(const el of owners){
    if(el.namespaceURI!=='http://www.w3.org/1999/xhtml'||el.closest(SKIP)||el.closest('script,style,textarea,select')||!directText(el))continue;
    if(Array.from(el.children).some(child=>child.textContent.trim()&&!child.matches('svg')))continue;
    if(sceneVisible(el,bounds))result.push(el);
  }
  return result;
}
export function sceneControls(scope,bounds){
  return Array.from(scope.querySelectorAll(CONTROL)).filter(el=>!el.closest(SKIP)&&sceneVisible(el,bounds));
}
export function sceneLabels(root,bounds){
  return [...new Set([...sceneText(root,bounds),...sceneControls(root,bounds)])];
}
export function sceneLayout(root,scroll){
  if(!scroll)return {play:()=>[]};
  const bounds=scroll.getBoundingClientRect();
  // Include the next heading and media just outside the viewport. Otherwise a
  // shorter paragraph can pull them through a photo that's still settling.
  const near={top:bounds.top-320,bottom:bounds.bottom+320,left:bounds.left,right:bounds.right};
  const elements=new Set([...sceneLabels(scroll,near),...Array.from(scroll.querySelectorAll(MEDIA)).filter(el=>!el.closest('.tl-feature')&&sceneVisible(el,near))]);
  const snapshots=new Map();
  // Carry a carousel or film together with its frame, caption and controls.
  for(const element of elements){
    const el=element.closest('[data-art-unit]') ?? element;
    if(!el.closest('.tl-feature,.tl-preview,[data-voice-copy],[data-stay-readable]'))snapshots.set(el,el.getBoundingClientRect());
  }
  // A paragraph index is not a reading position in another narrator's essay.
  // Preserve the introduction and the first film below the essay as anchors.
  const reading=scroll.querySelector('[data-voice-reading]');
  const before=reading?.getBoundingClientRect();
  const paper=paperScroll(scroll);
  const anchor=[...snapshots].filter(([,r])=>r.bottom>bounds.top+12&&r.top<bounds.top+180&&r.height>15)
    .sort((a,b)=>Math.abs(a[1].top-bounds.top)-Math.abs(b[1].top-bounds.top))[0];
  return {
    preserveScroll(){
      if(reading?.isConnected){
        const after=reading.getBoundingClientRect();
        const fraction=readingProgress(before, bounds);
        scroll.scrollTop+=after.top-before.top+fraction*(after.height-before.height);
        // Keep the paper and its animated motifs registered across the reflow.
        scroll.dataset.paperOffset=String(paper-scroll.scrollTop);
        root.style.setProperty('--art-scroll',-paper+'px');
        return;
      }
      if(!anchor||scroll.scrollTop<30||!anchor[0].isConnected)return;
      const delta=anchor[0].getBoundingClientRect().top-anchor[1].top;
      if(Math.abs(delta)>1&&Math.abs(delta)<bounds.height)scroll.scrollTop+=delta;
      scroll.dataset.paperOffset=String(paper-scroll.scrollTop);
      root.style.setProperty('--art-scroll',-paper+'px');
    },
    play(excluded){
      const animations=[];
      for(const [el,before] of snapshots){
        if(!el.isConnected||excluded?.has(el)||el.closest('[data-art-fragmented]'))continue;
        // Avoid moving descendants twice. A control already carries its text.
        if(el.closest(CONTROL)&&!isControl(el))continue;
        if(el.parentElement?.closest('svg'))continue;
        const after=el.getBoundingClientRect();
        const dx=before.left-after.left,dy=before.top-after.top;
        if(Math.abs(dx)<1&&Math.abs(dy)<1)continue;
        if(Math.abs(dx)>bounds.width||Math.abs(dy)>bounds.height)continue;
        animations.push(el.animate([{translate:dx+'px '+dy+'px'},{translate:'0px 0px'}],{duration:700,easing:'cubic-bezier(.22,.7,.3,1)'}));
      }
      return animations;
    }
  };
}

export function readingProgress(article, viewport){
  const range=article.height-viewport.height;
  if(range<=0){
    // On tall tablets both ends may be visible at once. A scroll position
    // rounded to the nearest pixel must not turn the first line into mid-story.
    if(Math.abs(article.top-viewport.top)<=1)return 0;
    if(Math.abs(article.top+article.height-(viewport.top+viewport.height))<=1)return 1;
    if(article.top>=viewport.top && article.top+article.height<=viewport.top+viewport.height)return .5;
    return article.top<viewport.top ? 1 : 0;
  }
  return Math.min(1,Math.max(0,(viewport.top-article.top)/range));
}

export function paperScroll(scroll){
  return scroll ? scroll.scrollTop + Number(scroll.dataset.paperOffset || 0) : 0;
}
