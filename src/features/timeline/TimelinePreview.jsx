import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { publishedMoment, DANA_SLUG } from './publishedMoment.js';
import { VoiceWave } from './VoiceWave.jsx';
import { ZoomablePhoto } from './ZoomablePhoto.jsx';

export function TimelinePreview({ item, onClose, origin, ui }) {
  const dana = item.slug === DANA_SLUG;

  const compact = item.blocks.every(b => b.type === 'text') && item.blocks.reduce((n, b) => n + b.text.length, 0) < 420;
  const dialog = useRef(null);

  useLayoutEffect(() => {
    const panel = dialog.current;
    panel.querySelector('button').focus({ preventScroll:true });
    if (!origin || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dest = panel.getBoundingClientRect();
    const dx = origin.left + origin.width/2 - dest.left - dest.width/2;
    const dy = origin.top + origin.height/2 - dest.top - dest.height/2;
    const anim = panel.animate([
      { translate: dx+'px '+dy+'px', scale: String(Math.min(1,origin.width/dest.width)), opacity:.82 },
      { translate: '0px 0px', scale:'1', opacity:1 }
    ], {duration:310, easing:'cubic-bezier(.2,.8,.24,1)'});
    return () => anim.cancel();
  }, [origin]);
  useEffect(() => {
    const close = e => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.site-menuRoot--open') && !document.querySelector('dialog[open]')) onClose();
    };
    window.addEventListener('keydown',close);
    return () => window.removeEventListener('keydown',close);
  }, [onClose]);

  return <>
    <div className="tl-preview-backdrop" onClick={onClose} />
    <div ref={dialog} role="dialog" aria-label={item.content.title}
      className={`tl-preview tl-preview--dana tl-preview--expanded tl-preview--moment-reader${compact ? " tl-preview--compact" : ""}`}>
      <div className="tl-preview__expanded-scroll">
        <div className="tl-preview__expanded-content moment-reader-content">
          <div className="tl-preview__expanded-year">
            <button className="tl-preview__close-expanded" onClick={onClose} aria-label={ui.closeExpanded || 'חזרה לציר'}>×</button>
            <time dateTime={item.date}><span className="long-date">{item.content.fullDate}</span>
              <span className="short-date">{item.date.split('-').reverse().join('.')}</span></time>
          </div>
          <h1 className="tl-preview__expanded-title"><VoiceWave text={item.content.title} alternate={item.alternate?.content.title} inline/></h1>

          {dana && <div className="dana-subtitle">עתלית · חנוכת הבית</div>}
          <div className="tl-preview__expanded-blocks">
            <PublishedBlocks blocks={item.blocks} alternate={item.alternate?.blocks} />
          </div>

        </div>
      </div>
    </div>
  </>;
}

function PublishedBlocks({ blocks, alternate }) {
  const other = alternate ? publishedMoment(alternate).blocks : [];
  const { blocks:contents } = publishedMoment(blocks);
  const allPhotos = contents.filter(b => b.type === 'image' && b.url);
  const [openPhoto, setOpenPhoto] = useState(null);
  const [index, setIndex] = useState(0);
  const grouped = allPhotos.some(photo => photo.gallery);
  const photos = openPhoto?.gallery ?? (grouped ? [openPhoto] : allPhotos);
  const open = block => {
    setIndex(grouped ? 0 : allPhotos.indexOf(block));
    setOpenPhoto(block);
  };
  const dialog = useRef(null);
  const selected = openPhoto && photos[index];
  const close = () => { dialog.current?.close(); setOpenPhoto(null); };
  useLayoutEffect(() => {
    if (selected && !dialog.current.open) dialog.current.showModal();
  }, [selected]);
  const hasIntro = contents[0]?.type === 'text' && Boolean(contents[1]?.gallery);
  const rendered = contents.map((block, i) => block.type === 'image'
      ? block.url && <figure key={i} className={`dana-photo dana-story-thumb${block.transcript ? ' dana-sign-thumb' : block.gallery ? ' dana-hero' : ''}`}>
          <button type="button" onClick={() => open(block)} aria-label={block.caption || 'הגדלת צילום'}>
            <img src={block.url} alt={block.caption || ''} loading="lazy" />
          </button>
        </figure>
      : <Block block={block} alternate={other[i]?.type === block.type ? other[i].text : null} key={i} />);
  return <div className="dana-story">
    {hasIntro && <div className="dana-intro">
      <div className="dana-intro-copy">{rendered[0]}</div>
      {rendered[1]}
    </div>}
    <div className="dana-copy">{hasIntro ? rendered.slice(2) : rendered}</div>
    {selected && <dialog className="dana-photo-viewer" ref={dialog} dir="rtl" onClose={() => setOpenPhoto(null)}
      aria-label={selected.caption || 'תמונה מוגדלת'} onClick={e => {
        const r=e.currentTarget.getBoundingClientRect();
        if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
      }}>
      <div className="dana-viewer-controls"><button className="tl-preview__close-expanded" type="button" onClick={close} aria-label="סגירת הגדלה">×</button></div>
      <ZoomablePhoto key={selected.url} src={selected.url} alt={selected.caption || ''} onClose={close}
        onSwipe={photos.length > 1 ? step => setIndex((index + step + photos.length) % photos.length) : undefined}/>
      {photos.length>1 && <div className="dana-viewer-pages" role="group" aria-label="תמונות">
        {photos.map((photo,i) => <button key={i} type="button" aria-label={'צילום '+(i+1)} aria-pressed={index===i} onClick={() => setIndex(i)} />)}
      </div>}
      {selected.transcript && <div className="dana-viewer-transcript">
        {selected.transcript.split('\n\n').map((part,i) => <p key={i}>{part.split('\n').map((line, j) =>
          <span key={j}>{j > 0 && <br />}{line.endsWith('?') ? <strong>{line}</strong> : line}</span>)}</p>)}
      </div>}
    </dialog>}
  </div>;
}

function Block({ block, alternate }) {
  switch (block.type) {
    case 'quote':
      return <blockquote><VoiceWave text={block.text} alternate={alternate}/></blockquote>;
    case 'text':
      return <p className="dana-paragraph"><VoiceWave text={block.text} alternate={alternate} /></p>;
    case 'video':
      return (
        <div className="tl-block-video">
          <video src={block.url} controls playsInline />
        </div>
      );
    case 'link':
      return (
        <a className="tl-block-link" href={block.url} target="_blank" rel="noreferrer">
          {block.label ?? block.url}
        </a>
      );
    case 'cta':
      return (
        <a className="tl-block-cta" href={block.url} target="_blank" rel="noreferrer">
          {block.label}
        </a>
      );
    case 'youtube': {
      const ytId = extractYouTubeId(block.url ?? '');
      if (!ytId) return null;
      return (
        <div className="tl-block-embed tl-block-embed--youtube">
          <iframe
            src={`https://www.youtube.com/embed/${ytId}`}
            title="YouTube video"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      );
    }
    case 'instagram': {
      const igId = extractInstagramId(block.url ?? '');
      if (!igId) return null;
      return (
        <div className="tl-block-embed tl-block-embed--instagram">
          <iframe
            src={`https://www.instagram.com/p/${igId}/embed/`}
            title="Instagram post"
            scrolling="no"
            allowTransparency
          />
        </div>
      );
    }
    case 'facebook':
      if (!block.url) return null;
      return <FacebookEmbed url={block.url} />;
    default:
      return null;
  }
}

function FacebookEmbed({ url }) {
  const containerRef = useRef(null);

  useEffect(() => {
    function renderEmbed() {
      if (containerRef.current && window.FB?.XFBML) window.FB.XFBML.parse(containerRef.current);
    }
    if (!document.getElementById('facebook-jssdk')) {
      window.fbAsyncInit = () => { renderEmbed(); };
      const script = document.createElement('script');
      script.id    = 'facebook-jssdk';
      script.src   = 'https://connect.facebook.net/he_IL/sdk.js#xfbml=1&version=v19.0';
      script.async = true;
      script.defer = true;
      document.body.appendChild(script);
    } else {
      setTimeout(renderEmbed, 0);
    }
  }, [url]);

  return (
    <div className="tl-block-embed tl-block-embed--facebook" ref={containerRef}>
      <div id="fb-root" />
      <div className="fb-post" data-href={url} data-show-text="true" />
      <a className="tl-facebook-link" href={url} target="_blank" rel="noreferrer">לקריאת הפוסט בפייסבוק ↗</a>
    </div>
  );
}

function extractYouTubeId(url) {
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\n?#]+)/);
  return match?.[1] ?? null;
}

function extractInstagramId(url) {
  const match = url.match(/instagram\.com\/(?:p|reel|tv)\/([^/?]+)/);
  return match?.[1] ?? null;
}
