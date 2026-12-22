import { Link } from 'react-router-dom';
import { useTimelineItem } from '../../data/timeline/useTimelineItem.js';
import { publishedMoment } from './publishedMoment.js';
import './MomentLink.css';

// A link is only shown if this voice can open its published story.
export function MomentLink({ slug, campaign = false }) {
  const { item } = useTimelineItem(slug);
  if (!item) return null;
  const { cover, quote, blocks } = publishedMoment(item.blocks);
  const sign = blocks.find(block => block.transcript);
  const excerpt = campaign && sign?.transcript.split('\n').find(line => line.startsWith('הדאנה כאן'));
  const Heading = campaign ? 'h2' : 'h3';
  return (
    <Link className="hp-memory" to={'/timeline/' + item.slug} data-art-unit data-art-ignore>
      {cover && <img src={cover.url} loading="lazy" alt={cover.caption || ''} />}
      <div>
        <Heading>{excerpt ? 'מהשלט שכתבנו ב־' + item.date.slice(0, 4) : item.content.title}</Heading>
        {(excerpt || quote) && <p>{excerpt || quote}</p>}
        <strong>{campaign ? 'לסיפור של ' + item.content.title + '…' : 'לסיפור המלא…'}</strong>
      </div>
    </Link>
  );
}
