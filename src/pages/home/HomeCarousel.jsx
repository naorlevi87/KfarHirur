// src/pages/home/HomeCarousel.jsx
// Swiper carousel. Landscape images fill (cover). Portrait images show fully (contain + bg sides).

import { useEffect, useState } from 'react';
import { EffectFade, Autoplay, Pagination, A11y, Keyboard } from 'swiper/modules';
import { Swiper, SwiperSlide } from 'swiper/react';
import 'swiper/css';
import 'swiper/css/effect-fade';
import 'swiper/css/pagination';
import './HomeCarousel.css';

function CarouselImage({ src, alt }) {
  const [portrait, setPortrait] = useState(false);

  return (
    <img
      src={src}
      alt={alt}
      className={`hp-carousel__img${portrait ? ' hp-carousel__img--portrait' : ''}`}
      onLoad={e => {
        const { naturalWidth, naturalHeight } = e.currentTarget;
        setPortrait(naturalHeight > naturalWidth);
      }}
    />
  );
}

export function HomeCarousel({ images, altPrefix = '' }) {
  const [swiper, setSwiper] = useState(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!swiper || swiper.destroyed) return;
    const root = swiper.el?.closest('.main-layout--art');
    if (!root) return;
    const pause = () => swiper.autoplay?.pause();
    const resume = () => { if (swiper.autoplay?.running) swiper.autoplay.resume(); };
    root.addEventListener('art-transition-start', pause);
    root.addEventListener('art-transition-end', resume);
    return () => {
      root.removeEventListener('art-transition-start', pause);
      root.removeEventListener('art-transition-end', resume);
    };
  }, [swiper]);
  if (!images?.length) return null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const single = images.length === 1;

  return (
    <div className="photo-sequence" data-art-unit data-art-ignore>
    <Swiper
      a11y={{ paginationBulletMessage: 'מעבר לתמונה {{index}}', slideLabelMessage: '{{index}} מתוך {{slidesLength}}' }}
      role="region"
      onSwiper={setSwiper}
      effect="fade" fadeEffect={{crossFade:false}}
      modules={[EffectFade,Autoplay, Pagination, A11y, Keyboard]}
      autoplay={single || reduced ? false : { delay: 4000, disableOnInteraction: false, pauseOnMouseEnter: true }}
      keyboard={{ enabled: !single, onlyInViewport: true }}
      pagination={single ? false : { clickable: true }}
      loop={!single}
      grabCursor={true}
      slidesPerView={1}
      speed={reduced ? 0 : 550}
      className="hp-carousel"
      aria-label={altPrefix ? `תמונות — ${altPrefix}` : 'תמונות'}
    >
      {images.map((src, i) => (
        <SwiperSlide key={i}>
          <CarouselImage
            src={src}
            alt={altPrefix ? `${altPrefix}, תמונה ${i + 1}` : `תמונה ${i + 1}`}
          />
        </SwiperSlide>
      ))}
    </Swiper>
    {!single && !reduced && <button type="button" className="photo-pause"
      aria-label={paused ? 'המשך החלפת התמונות' : 'עצירת החלפת התמונות'}
      onClick={() => {
        if (!swiper || swiper.destroyed) return;
        if (paused) swiper.autoplay.start();
        else swiper.autoplay.stop();
        setPaused(!paused);
      }}><span aria-hidden="true">{paused ? '▶' : '❚❚'}</span></button>}
    </div>
  );
}
