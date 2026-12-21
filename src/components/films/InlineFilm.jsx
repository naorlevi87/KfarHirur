import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import './films.css';

export function InlineFilm({ videoId, poster, title }) {
  const navigate = useNavigate();
  const { pathname, search, hash, state, key } = useLocation();
  const [origin, setOrigin] = useState(null);
  const playing = origin !== null && state?.inlineFilm?.from === origin && state.inlineFilm.id === videoId;
  const posterButton = useRef(null);
  const closeButton = useRef(null);
  const returnScroll = useRef(null);

  // Back dismisses the film. A restored history entry alone never loads YouTube.
  function open() {
    setOrigin(key);
    navigate({ pathname, search, hash }, {
      state: { ...state, inlineFilm: { id: videoId, from: key } }, preventScrollReset: true,
    });
  }
  useLayoutEffect(() => {
    if (origin === null) return;
    const target = (playing ? closeButton : posterButton).current;
    const film = target.closest('.film');
    const main = film.closest('main');
    if (playing) {
      // Tapping a partly visible poster should reveal the controls too.
      const bounds = film.getBoundingClientRect();
      const viewport = main.getBoundingClientRect();
      returnScroll.current = main.scrollTop;
      if (bounds.top < viewport.top - 1 || bounds.bottom > viewport.bottom + 1) {
        film.scrollIntoView({ block: bounds.height > viewport.height ? 'end' : 'center', behavior: 'instant' });
      }
    } else if (returnScroll.current !== null) {
      main.scrollTop = returnScroll.current;
      returnScroll.current = null;
    }
    target.focus({ preventScroll: true });
  }, [origin, playing]);

  return <div className="film" onKeyDown={e => {
    if (playing && e.key === 'Escape') navigate(-1);
  }}>
    <div className="film-stage" data-art-unit>
      {playing ? <iframe
        title={title}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?playsinline=1&hl=he&cc_load_policy=1&cc_lang_pref=he&rel=0&autoplay=1`}
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
      /> : <button type="button" className="film-poster" data-art-ignore ref={posterButton} onClick={open}>
        <img src={poster} alt="" loading="lazy" />
        <span><i className="film-play" aria-hidden="true" />{title}</span>
      </button>}
    </div>
    <div className="film-actions">
      {playing && <button type="button" ref={closeButton} onClick={() => navigate(-1)}>סגירת הנגן</button>}
      <a href={'https://youtu.be/' + videoId} target="_blank" rel="noopener noreferrer">לצפייה ביוטיוב</a>
    </div>
  </div>;
}
