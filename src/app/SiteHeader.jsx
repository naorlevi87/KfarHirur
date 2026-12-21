// src/app/SiteHeader.jsx
// Single-row sticky header: consciousness toggle | [spacer] | site identity | logo | hamburger.

import { Link } from 'react-router-dom';
import '../styles/app/SiteHeader.css';
import artCircle from '../assets/art/logo-circle.png';
import artWordmark from '../assets/art/logo-wordmark.png';
import logoCircle from '../assets/images/kfar-hirur-logo-circleOnly.png';
import { resolveSiteShellContent } from './resolveSiteShellContent.js';
import { getText } from '../utils/content/getText.js';
import { useAppContext } from './appState/useAppContext.js';
import { ConsciousnessSwitcher } from './ConsciousnessSwitcher.jsx';

export function SiteHeader({ isMenuOpen, onToggleMenu, artTheme = false, onChangeMode }) {
  const { locale } = useAppContext();
  const shell = resolveSiteShellContent(locale);
  const brand = shell.brand ?? {};
  const navigation = shell.navigation ?? {};

  return (
    <header className="site-header">
      {/* dir=ltr: physical left→right regardless of page RTL — switcher left, logo+hamburger right */}
      <div className="site-header-inner" dir="ltr">
        <ConsciousnessSwitcher artTheme={artTheme} onChangeMode={onChangeMode} />

        <div className="site-header-spacer" />

        {/* dir=rtl: Hebrew text flows correctly within this block */}
        <div className="site-identity" dir="rtl">
          {artTheme && locale === 'he' ? <img className="site-identity-wordmark" src={artWordmark} alt={getText(brand, 'title')} /> : <p className="site-identity-title">{getText(brand, 'title')}</p>}
          <p className="site-identity-subtitle">{getText(brand, 'subtitle')}</p>
        </div>

        <Link to="/" className="site-headerLogo-link" aria-label={getText(navigation, 'home') + ' · ' + getText(brand, 'title')}>
          <img
            src={artTheme ? artCircle : logoCircle}
            alt=""
            className="site-headerLogo"
          />
        </Link>

        <button
          type="button"
          className="site-hamburger"
          onClick={onToggleMenu}
          aria-expanded={isMenuOpen}
          aria-controls="site-navigation-menu"
          aria-label={getText(navigation, 'menuLabel')}
        >
          <span className="site-hamburger-line" aria-hidden="true" />
          <span className="site-hamburger-line" aria-hidden="true" />
          <span className="site-hamburger-line" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
