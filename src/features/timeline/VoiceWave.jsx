const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('he', { granularity:'grapheme' }) : null;

export function VoiceWave({ text, inline=false }) {
  // Expose one continuous string even when each visible glyph turns independently.
  return <>
    <span className="tl-reader-text">{text}</span>
    <span aria-hidden="true" className={inline ? 'moment-inline' : 'moment-reader-glyphs'}>
    {text.split(/(\s+)/).map((word,i) => /^\s+$/.test(word) ? word :
      <span key={i} className="moment-reader-word" dir="auto">
        {(segmenter ? Array.from(segmenter.segment(word), v => v.segment) : Array.from(word))
          .map((letter,j) => <span key={j}>{letter}</span>)}
      </span>)}
    </span>
  </>;
}
