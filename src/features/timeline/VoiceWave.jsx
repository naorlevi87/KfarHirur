import { useAppContext } from '../../app/appState/useAppContext.js';

const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('he', { granularity:'grapheme' }) : null;

export function VoiceWave({ text, alternate, inline=false }) {
  const { mode } = useAppContext();
  const paired = alternate && alternate !== text;
  const other = mode === 'shay' ? 'naor' : 'shay';
  // Expose one continuous string even when each visible glyph turns independently.
  return <>
    <span className="tl-reader-text">{text}</span>
    {paired ? <span aria-hidden="true" className="moment-voices">
      <Glyphs text={text} voice={mode} />
      <Glyphs text={alternate} voice={other} />
    </span> : <Glyphs text={text} inline={inline} />}
  </>;
}

function Glyphs({ text, voice, inline }) {
  return <span aria-hidden="true" data-voice-side={voice}
      className={inline ? 'moment-inline' : 'moment-reader-glyphs'}>
    {text.split(/(\s+)/).map((word,i) => /^\s+$/.test(word) ? word :
      <span key={i} className="moment-reader-word" dir="auto">
        {(segmenter ? Array.from(segmenter.segment(word), v => v.segment) : Array.from(word))
          .map((letter,j) => <span key={j}>{letter}</span>)}
      </span>)}
    </span>;
}
