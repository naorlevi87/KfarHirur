// src/pages/kenZeOved/KenZeOvedPage.jsx
// Fundraising page — structure + composition only.
// All copy from useKenZeOvedPageData. Motion via staggered section entries.
// Financial transparency section is hidden pending content — set SHOW_TRANSPARENCY = true to re-enable.

import { DANA_SLUG } from '../../features/timeline/publishedMoment.js';
import { MomentLink } from '../../features/timeline/MomentLink.jsx';
import { useFundraisingTotal } from '../../data/fundraising/useFundraisingTotal.js';
import { Fragment, useCallback, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { shekels } from '../../utils/shekels.js';
import './KenZeOvedPage.css';
import { getText } from '../../utils/content/getText.js';
import { useAppContext } from '../../app/appState/useAppContext.js';
import { useKenZeOvedPageData } from './resolveKenZeOvedPageData.js';
import { resolveKenZeOvedUIContent } from './resolveKenZeOvedUIContent.js';
import { InlineFilm } from '../../components/films/InlineFilm.jsx';
import { extractYouTubeId } from './youtube.js';
import { Stories } from './Stories.jsx';
import { DonateButton } from './DonateButton.jsx';
import { VideoEmbed } from './VideoEmbed.jsx';

const SHOW_TRANSPARENCY = false;

// Single \n inside a paragraph → <br>. Double \n is already a paragraph break (handled by split above).
function renderLines(text) {
  const lines = text.split('\n');
  return lines.map((line, i) => (
    <Fragment key={i}>
      {line}
      {i < lines.length - 1 && <br />}
    </Fragment>
  ));
}

// Stagger parent — reveals children sequentially as page loads
const containerVariants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.1 } },
};

const blockVariants = {
  hidden: { opacity: 0, y: 22 },
  visible: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 80, damping: 18 } },
};

export function KenZeOvedPage() {
  const total = useFundraisingTotal();
  const reducedMotion = useReducedMotion();
  const { locale } = useAppContext();
  const ui = resolveKenZeOvedUIContent(locale);
  const { data, loading, alternate } = useKenZeOvedPageData();
  const [copied, setCopied] = useState(false);

  const [manualLink, setManualLink] = useState('');
  const handleCopyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setManualLink('');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setManualLink(window.location.href);
    }
  }, []);

  if (loading) return null;

  const { hero, cta, videoShort, videoLong, longText, transparency, share } = data;

  const shortId = videoShort?.type === 'youtube' && extractYouTubeId(videoShort.url || '');
  const pageUrl = window.location.href;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    getText(share, 'whatsappMessage') + pageUrl
  )}`;
  const facebookUrl = share.facebookMedia
    ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}&picture=${encodeURIComponent(share.facebookMedia)}`
    : `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(pageUrl)}`;

  const sameIntro = hero.body === alternate.hero?.body;
  const sameStory = longText.body === alternate.longText?.body;
  const introductions = sameIntro ? [hero] : [hero, alternate.hero ?? {}];
  const longParagraphs = (getText(longText, 'body') || '').split('\n\n').filter(Boolean);

  return (
    <div className="kig-page">
      <motion.div
        className="kig-inner"
        variants={containerVariants}
        initial={reducedMotion ? false : "hidden"}
        animate="visible"
      >
        {/* Block 1 — Story header */}
        <motion.section
          className="kig-hero"
          variants={blockVariants}
          aria-labelledby="kig-heading"
        >
          <h1 id="kig-heading" className="kig-heading">
            {getText(hero, 'heading')}
          </h1>
          <div className="kig-heroCopy">
            {introductions.map((intro, index) => (
              <div key={index} aria-hidden={index ? true : undefined}>
                {(getText(intro, 'body') || '').split('\n\n').filter(Boolean).map((p, i) => (
                  <p key={i} className="kig-heroP" data-paper-copy={sameIntro || undefined} data-voice-copy={!sameIntro || undefined}>{renderLines(p)}</p>
                ))}
              </div>
            ))}
          </div>
        </motion.section>

        {videoShort?.url && (
          <motion.section className="kig-shortVideo" variants={blockVariants} aria-label={ui.shortVideoLabel}>
            {shortId ? <InlineFilm videoId={shortId} poster="/stories/joz.jpg" title="לצפייה בסרטון הקצר" />
              : <VideoEmbed value={videoShort} autoplay />}
          </motion.section>
        )}

        {total !== null && (
          <p className="kig-total" data-stay-readable role="status" aria-atomic="true">
            גייסנו עד עכשיו <bdi>{shekels.format(total)}</bdi>
          </p>
        )}

        {/* Block 3 — CTAs */}
        <motion.section className="kig-cta" variants={blockVariants} aria-label={ui.ctaSectionLabel}>
          <DonateButton
            href={cta.donateUrl}
            label={getText(cta, 'donateLabel')}
            alternateLabel={alternate.cta?.donateLabel}
            ariaLabel={getText(cta, 'donateAriaLabel')}
          />
          <a
            href={cta.visitUrl}
            className="kig-visitBtn"
            aria-label={getText(cta, 'visitAriaLabel')}
          >
            <span className="art-button-label" data-voice-copy>{getText(cta, 'visitLabel')}</span>
            <span aria-hidden="true">{alternate.cta?.visitLabel}</span>
          </a>
        </motion.section>

        {/* Block 4 — Long emotional text */}
        <motion.section className="kig-longText" data-voice-reading={!sameStory || undefined} variants={blockVariants}>
          {longText.heading && <h2 className="kig-heading">{longText.heading}</h2>}
          {longParagraphs.map((p, i) => (
            <p key={i} className="kig-longP" data-paper-copy={sameStory || undefined} data-voice-copy={!sameStory || undefined}>{renderLines(p)}</p>
          ))}
        </motion.section>

        {/* Block 5 — Long video (YouTube or upload) */}
        <motion.section className="kig-longVideo" variants={blockVariants} aria-label={ui.longVideoLabel}>
          <Stories video={videoLong} />
        </motion.section>

        {/* Block 6 — Financial transparency (hidden, re-enable via SHOW_TRANSPARENCY) */}
        {SHOW_TRANSPARENCY && (
          <motion.section
            className="kig-transparency"
            variants={blockVariants}
            aria-labelledby="kig-transparencyHeading"
          >
            <h2 id="kig-transparencyHeading" className="kig-transparencyHeading">
              {getText(transparency, 'heading')}
            </h2>
            <p className="kig-transparencyPlaceholder">
              {getText(transparency, 'placeholder')}
            </p>
          </motion.section>
        )}

        {/* Block 7 — Repeat donate CTA */}
        <motion.section className="kig-cta" variants={blockVariants} aria-label="תמיכה חוזרת">
          <DonateButton
            href={cta.donateUrl}
            label={getText(cta, 'donateLabel')}
            alternateLabel={alternate.cta?.donateLabel}
            ariaLabel={getText(cta, 'donateAriaLabel')}
          />
        </motion.section>

        <MomentLink slug={DANA_SLUG} campaign />

        {/* Block 8 — Share (always last) */}
        <motion.section
          className="kig-share"
          variants={blockVariants}
          aria-labelledby="kig-shareHeading"
        >
          <div className="kig-share-card">
            <h2 id="kig-shareHeading" className="kig-shareHeading">
              <span data-voice-copy>{getText(share, 'heading')}</span>
              <span aria-hidden="true">{alternate.share?.heading}</span>
            </h2>
            <div className="kig-shareActions">

              {/* WhatsApp */}
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kig-shareBtn kig-shareBtn--whatsapp"
                aria-label="שיתוף בוואטסאפ"
              >
                <svg className="kig-shareIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                </svg>
              </a>

              {/* Facebook */}
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="kig-shareBtn kig-shareBtn--facebook"
                aria-label="שיתוף בפייסבוק"
              >
                <svg className="kig-shareIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
              </a>

              {/* Instagram — links to profile; story sharing enabled when instagramStoryMedia is set */}
              <a
                href={
                  share.instagramStoryMedia
                    ? `instagram-stories://share?backgroundVideo=${encodeURIComponent(share.instagramStoryMedia)}`
                    : 'https://www.instagram.com/joz_ve_loz/'
                }
                target="_blank"
                rel="noopener noreferrer"
                className="kig-shareBtn kig-shareBtn--instagram"
                aria-label="אינסטגרם"
              >
                <svg className="kig-shareIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 100 12.324 6.162 6.162 0 000-12.324zM12 16a4 4 0 110-8 4 4 0 010 8zm6.406-11.845a1.44 1.44 0 100 2.881 1.44 1.44 0 000-2.881z"/>
                </svg>
              </a>

              {/* Copy link */}
              <button
                type="button"
                className="kig-shareBtn kig-shareBtn--copy"
                onClick={handleCopyLink}
                aria-label={copied ? 'הלינק הועתק' : 'העתקת לינק'}
                aria-live="polite"
              >
                {copied ? (
                  <svg className="kig-shareIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
                  </svg>
                ) : (
                  <svg className="kig-shareIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" strokeWidth="2" fill="none"/>
                    <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" stroke="currentColor" strokeWidth="2" fill="none"/>
                  </svg>
                )}
              </button>

            </div>
            {manualLink && <label className="kig-manualLink">
              העתקה ידנית של הקישור
              <input dir="ltr" readOnly value={manualLink} onFocus={e => e.target.select()} />
            </label>}
          </div>
        </motion.section>

      </motion.div>
    </div>
  );
}
