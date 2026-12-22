import { IconInstagram } from '../home/SocialIcons.jsx';
import { InlineFilm } from '../../components/films/InlineFilm.jsx';

import { extractYouTubeId } from './youtube.js';
import { VideoEmbed } from './VideoEmbed.jsx';

// The covers are the og:image files of these three original @joz_ve_loz reels.
const chapters = [
  ['DgfiGqLtUba', 'איך הכרנו'],
  ['DgsdKaeIOd6', 'איך נולד השם'],
  ['DhBHgpyhNwh', 'איך עברנו מהזולה בים לעתלית'],
];

export function Stories({ video }) {
  const id = video?.type === 'youtube' && video.url ? extractYouTubeId(video.url) : null;
  return <>
    {id ? (
      <InlineFilm videoId={id} poster="/stories/conversation.jpg" title="לצפייה בשיחה המלאה" />
    ) : video?.url ? <VideoEmbed value={video} /> : null}
    <section className="short-stories" aria-labelledby="stories-title">
      <h2 id="stories-title">שלושה רגעים מהדרך</h2>
      <p className="story-platform" data-paper-copy><IconInstagram /> לצפייה באינסטגרם</p>
      <ul className="story-posters">
        {chapters.map(([id, title]) => <li key={id}>
          <a href={`https://www.instagram.com/reel/${id}/`} target="_blank" rel="noopener noreferrer"
             aria-label={title + ' · לצפייה באינסטגרם'}>
            <span className="story-frame">
              <img src={`/stories/${id}.jpg`} width="360" height="640" alt="" loading="lazy" />
              <i className="film-play" aria-hidden="true" />
            </span>
            <span data-paper-copy>{title}</span>
          </a>
        </li>)}
      </ul>
    </section>
  </>;
}
