import { useEffect, useRef, useState } from 'react';
import { createClipPlayer, clipUrl } from './clipPlayer.js';
import '../../components/films/films.css';

export function KitchenFilm() {
  const clip = useRef(null);
  const player = useRef(null);
  const [status, setStatus] = useState('idle');
  useEffect(() => {
    const controller = createClipPlayer(clip.current, setStatus);
    player.current = controller;
    return () => controller.dispose();
  }, []);

  const canRetry = status === 'slow' || status === 'error';
  return (
      <figure className="crew-film">
        <figcaption id="crew-film-title">דקה במטבח של הג׳וז</figcaption>
        <div className="crew-screen" data-art-unit data-art-ignore>
          {status === 'idle' && <button className="crew-play" type="button" onClick={() => player.current.start()} aria-label="לצפייה בסרטון מהמטבח">
            <span className="film-play" aria-hidden="true" />
          </button>}
          <video ref={clip} tabIndex={status === 'idle' ? -1 : 0} controls={status !== 'idle'} playsInline preload="none" aria-labelledby="crew-film-title" width="432" height="768"
            poster="/stories/kitchen.jpg">
            <track kind="captions" src="/stories/kitchen.vtt" srcLang="he" label="עברית" />
          </video>
          <div role="status" className="crew-status">
            {status === 'loading' && 'הסרטון נטען…'}
            {status === 'slow' && 'הטעינה מתעכבת. אפשר לחכות או לנסות שוב.'}
            {status === 'error' && 'לא הצלחנו לטעון את הסרטון.'}
            {status === 'ready' && 'הסרטון מוכן. לחצו על ניגון.'}
          </div>
        </div>
        {canRetry && <div className="crew-recovery">
          <button type="button" className="jt-retry" onClick={() => player.current.retry()}>נסו שוב</button>
          <a className="watch" href={clipUrl} target="_blank" rel="noopener noreferrer">לפתיחת הסרטון ישירות</a>
        </div>}
        <details>
          <summary>מה רואים בסרטון?</summary>
          <p>בין הגחלים, המחבתות והקריאות ל״מלבי!״, הצוות מנסה לצלם סרטון גיוס רציני. מישהי אומרת ״אל תבואו״, כולם צוחקים, ובסוף קוראים יחד ״תבואו לעבוד פה!״ ומוחאים כפיים.</p>
        </details>
      </figure>
  );
}
