// src/app/MainLayout.jsx
// Single root layout: header, hamburger menu state, route outlet, auth modal.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AuthModal } from '../features/auth/AuthModal.jsx';
import { resolveSiteShellContent } from './resolveSiteShellContent.js';
import { runMomentWave } from './momentWave.js';
import { flushSync } from 'react-dom';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { HamburgerMenu } from './HamburgerMenu.jsx';
import { SiteHeader } from './SiteHeader.jsx';
import { useAppContext } from './appState/useAppContext.js';
import '../styles/app/PublicArtTheme.css';
import "./momentWave.css";
import { preloadArt, changeConsciousness } from './ArtTransition.js';
import { paperScroll } from './ArtScene.js';
import { ArtMotifs } from './ArtMotifs.jsx';
export function MainLayout() {
  const { locale, mode, setMode } = useAppContext();
  const { pathname, key } = useLocation();
  const onTimeline = pathname.startsWith('/timeline');
  useLayoutEffect(() => {
    const page = pathname === '/' ? 'ג׳וז ולוז' : pathname === '/ken-ze-oved' ? 'איך עוזרים לג׳וז?' :
      pathname === '/join-team' ? 'להצטרף לצוות' :
      pathname.startsWith('/timeline') ? 'ציר הזמן' : '';
    document.title = page ? page + ' · כפר הירעור' : 'כפר הירעור';
  }, [pathname]);
  const navigationType = useNavigationType();
  const artTheme = /^(?:\/|\/ken-ze-oved\/?|\/join-team\/?|\/timeline(?:\/[^/]+)?\/?)$/.test(pathname);
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const scrollRef = useRef(null);
  const stopTransition = useRef(null);
  const localTransition=useRef(null);

  const scrollPositions = useRef(new Map());
  const previousLocation = useRef(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const previous = previousLocation.current;
    if (previous && previous.pathname !== pathname) {
      delete el.dataset.paperOffset;
      el.scrollTop = navigationType === 'POP' ? (scrollPositions.current.get(key) ?? 0) : 0;
    }
    previousLocation.current = { pathname, key };
    rootRef.current?.style.setProperty('--art-scroll', `${-paperScroll(el)}px`);
    const remember = () => scrollPositions.current.set(key, el.scrollTop);
    // Clicking a newly scrolled-into-view link can precede the scroll event.
    el.addEventListener('scroll', remember, { passive: true });
    el.addEventListener('click', remember, true);
    remember();
    return () => {
      el.removeEventListener('scroll', remember);
      el.removeEventListener('click', remember, true);
    };
  }, [pathname, key, navigationType]);
  useEffect(() => { if (artTheme) preloadArt(); }, [artTheme]);
  useLayoutEffect(() => () => {
    // Leaving the map during a wave should preserve the last requested voice.
    const running = localTransition.current;
    if (running) {
      running();
      setMode(running.destination());
    }
    localTransition.current=null;
  }, [onTimeline, setMode]);
  useEffect(() => () => { stopTransition.current?.(); }, []);
  useEffect(() => { stopTransition.current?.(); stopTransition.current=null; }, [pathname]);
  const onScroll = () => rootRef.current?.style.setProperty('--art-scroll', `${-paperScroll(scrollRef.current)}px`);
  const changeMode = (event) => {
    const root = rootRef.current;
    const from = root.dataset.consciousnessMode;
    const to = from === 'shay' ? 'naor' : 'shay';
    if (pathname.startsWith('/timeline')) {
      if (localTransition.current) {
        localTransition.current.reverse();
        return;
      }
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setMode(to);
        return;
      }
      localTransition.current = runMomentWave(root, from, target => {
        localTransition.current = null;
        flushSync(() => setMode(target));
      });
      return;
    }
    if (!artTheme) { setMode(to); return; }
    if (rootRef.current?.dataset.artChanging) {
      stopTransition.current?.();
      if (rootRef.current.dataset.consciousnessMode === to) return;
    }
    stopTransition.current = changeConsciousness({
      root: rootRef.current, canvas: canvasRef.current, scrollElement: scrollRef.current,
      from: mode, to, commit: () => setMode(to),
      touch: event?.detail ? { x: event.clientX, y: event.clientY } : null,
    });
  };
  const [isMenuOpen,      setIsMenuOpen]      = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [pauseArt, setPauseArt] = useState(false);
  const dir  = locale === 'he' ? 'rtl' : 'ltr';
  const lang = locale === 'he' ? 'he'  : 'en';

  const toggleMenu = () => setIsMenuOpen((open) => !open);
  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
    rootRef.current?.querySelector('.site-hamburger')?.focus({preventScroll:true});
  }, []);
  return (
    <div
      ref={rootRef}
      className={`main-layout${artTheme ? ' main-layout--art' : ''}`}
      data-consciousness-mode={mode}

      dir={dir}
      lang={lang}
    >
      {artTheme && <canvas ref={canvasRef} className="art-transition-canvas" hidden aria-hidden="true" />}
      {artTheme && <ArtMotifs paused={pauseArt} rootRef={rootRef} scrollRef={scrollRef} mode={mode} />}
      {artTheme && <div className="art-paper-tooth" aria-hidden="true" />}
      <SiteHeader onChangeMode={changeMode} artTheme={artTheme} isMenuOpen={isMenuOpen} onToggleMenu={toggleMenu} />
      <HamburgerMenu onOpenAuth={() => {closeMenu();setIsAuthModalOpen(true);}} pauseArt={pauseArt} onPauseArt={artTheme ? setPauseArt : null} isOpen={isMenuOpen} onClose={closeMenu} />
      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} copy={resolveSiteShellContent(locale).auth ?? {}} />
      <main inert={isMenuOpen} ref={scrollRef} onScroll={artTheme ? onScroll : undefined} className="main-layout-content">
        <Outlet context={{pauseArt}} />
      </main>
    </div>
  );
}
