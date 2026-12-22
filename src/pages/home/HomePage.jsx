// Public home, with the published CMS as the sole content source.
import { DANA_SLUG } from '../../features/timeline/publishedMoment.js';
import { MomentLink } from '../../features/timeline/MomentLink.jsx';
import { Link } from 'react-router-dom';
import { useHomePageData } from './resolveHomePageData.js';
import { HomeCarousel } from './HomeCarousel.jsx';
import { FundraisingVideo } from './FundraisingVideo.jsx';
import { IconFacebook, IconInstagram, IconOntopo } from './SocialIcons.jsx';
import './HomePage.css';

export function HomePage() {
  const { data, loading, alternate } = useHomePageData();
  if (loading) return null;
  const { origin = {}, joz = {}, visit = {}, fundraising = {}, join = {}, timeline = {}, images = {} } = data ?? {};

  return (
    <div className="hp" dir="rtl" lang="he">
      <section className="hp-hero hp-section">
        <div className="hp-block hp-hero-copy">
          <h1 className="hp-heading hp-hero-heading">{joz.heading}</h1>
          <p className="hp-body" data-voice-copy>{joz.body}</p>
          <p className="hp-visit-label" data-voice-copy>{visit.heading}</p>
          <a href={visit.reserveUrl} target="_blank" rel="noopener noreferrer" className="hp-cta hp-cta--primary">
            <IconOntopo className="hp-joz-link__icon" /><span className="art-button-label" data-voice-copy>{visit.reserveLabel}</span>
          </a>
        </div>
        <div className="hp-hero-media"><HomeCarousel images={images.joz} altPrefix="ג׳וז ולוז" /></div>
        <div className="hp-social" data-art-unit>
          <a href={visit.instagramUrl} target="_blank" rel="noopener noreferrer" aria-label={visit.instagramLabel}><IconInstagram className="hp-joz-link__icon" /></a>
          <a href={visit.facebookUrl} target="_blank" rel="noopener noreferrer" aria-label={visit.facebookLabel}><IconFacebook className="hp-joz-link__icon" /></a>
        </div>
      </section>

      <section className="hp-section hp-campaign">
        <div className="hp-block">
          <h2 className="hp-heading">{fundraising.heading}</h2>
          <p className="hp-body" data-voice-copy>{fundraising.subtext}</p>
          <Link to="/ken-ze-oved" className="hp-cta"><span className="art-button-label" data-voice-copy>{fundraising.ctaLabel}</span></Link>
        </div>
        {fundraising.videoUrl && <div className="hp-video"><FundraisingVideo src={fundraising.videoUrl} /></div>}
      </section>

      <section className="hp-section hp-origin">
        <div className="hp-block">
          <h2 className="hp-heading">{origin.heading}</h2>
          <p className="hp-body" data-voice-copy>{origin.body}</p>
          {timeline.teaser && <p className="hp-body" data-voice-copy>{timeline.teaser}</p>}
          <Link to="/timeline" className="hp-cta"><span className="art-button-label" data-voice-copy>{timeline.label}</span></Link>
        </div>
        <div className="hp-origin-media"><HomeCarousel images={[...(Array.isArray(images.atlit) ? images.atlit : []), ...(Array.isArray(images.zola) ? images.zola : [])]} altPrefix="הסיפור שלנו" /></div>
        <MomentLink slug={DANA_SLUG} />
      </section>

      <section className="hp-section hp-join">
        <div className="hp-block">
          <h2 className="hp-heading">{join.heading}</h2>
          <div className="hp-join-copy">
            <p className="hp-body" data-voice-copy>{join.subtext}</p>
            <p className="hp-body" aria-hidden="true">{alternate?.join?.subtext}</p>
          </div>
          <Link to="/join-team" className="hp-cta"><span className="art-button-label" data-voice-copy>{join.ctaLabel}</span></Link>
        </div>
        {images.crew && <div className="hp-origin-media"><HomeCarousel images={[images.crew]} altPrefix="צוות ג׳וז ולוז" /></div>}
      </section>
    </div>
  );
}
