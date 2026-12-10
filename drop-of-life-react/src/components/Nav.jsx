import { useState } from 'react';
import { Droplet, Globe, Menu, X } from 'lucide-react';
import { useScroll } from '../hooks.js';
import InstallButton from './InstallButton.jsx';
import './Nav.css';

export function LangToggle({ lang, setLang, dark }) {
  return (
    <button className={`langBtn ${dark ? 'dark' : ''}`} onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>
      <Globe size={14} /> {lang === 'ar' ? 'EN' : 'AR'}
    </button>
  );
}

// Public navbar
export function PublicNav({ t, lang, setLang, page, go }) {
  const [open, setOpen] = useState(false);
  const { scrolled } = useScroll();
  const links = [{ id: 'home', label: t.nav.home }];
  return (
    <header className={`siteNav ${scrolled ? 'scrolled' : ''}`}>
      <button className="brand" onClick={() => go('home')}><span className="brandDrop"><Droplet size={19} strokeWidth={2.4} /></span><span>{lang === 'ar' ? 'قطرة حياة' : 'Drop of Life'}</span></button>
      <nav className="siteLinks desktopOnly">
        {links.map((l) => <button key={l.id} className={page === l.id ? 'active' : ''} onClick={() => go(l.id)}>{l.label}</button>)}
      </nav>
      <div className="siteActions">
        <InstallButton t={t} />
        <LangToggle lang={lang} setLang={setLang} dark />
        <button className="btn btnPrimary btnSm desktopOnly" onClick={() => go('auth')}>{t.nav.login}</button>
        <button className="iconBtn mobileOnly" onClick={() => setOpen(!open)}><span key={open ? 'x' : 'm'} className="iconSwap">{open ? <X size={18} /> : <Menu size={18} />}</span></button>
      </div>
      {open && (
        <div className="mobileMenu">
          {links.map((l) => <button key={l.id} onClick={() => { go(l.id); setOpen(false); }}>{l.label}</button>)}
          <button className="btn btnPrimary btnBlock" onClick={() => { go('auth'); setOpen(false); }}>{t.nav.login}</button>
        </div>
      )}
    </header>
  );
}

// Authenticated navbar
export function AppNav({ t, lang, setLang, navItems, active, onNavigate, rolePill, go }) {
  const [open, setOpen] = useState(false);
  const { scrolled } = useScroll();
  return (
    <header className={`siteNav appNav ${scrolled ? 'scrolled' : ''}`}>
      <div className="appNavLeft">
        <button className="brand" onClick={() => go('home')}><span className="brandDrop"><Droplet size={19} strokeWidth={2.4} /></span><span>{lang === 'ar' ? 'قطرة حياة' : 'Drop of Life'}</span></button>
        <nav className="appLinks desktopOnly">
          {navItems.map((it) => {
            const Icon = it.icon;
            return <button key={it.id} className={active === it.id ? 'active' : ''} onClick={() => onNavigate(it.id)}><Icon size={15} /><span>{it.label}</span></button>;
          })}
        </nav>
      </div>
      <div className="siteActions">
        {rolePill && <span className="rolePill desktopOnly" title={rolePill}>{rolePill}</span>}
        <InstallButton t={t} />
        <LangToggle lang={lang} setLang={setLang} dark />
        <button className="btn btnGhostDark btnSm desktopOnly" onClick={() => go('home')}>{t.nav.logout}</button>
        <button className="iconBtn mobileOnly" onClick={() => setOpen(!open)}><span key={open ? 'x' : 'm'} className="iconSwap">{open ? <X size={18} /> : <Menu size={18} />}</span></button>
      </div>
      {open && (
        <div className="mobileMenu dark">
          {navItems.map((it) => <button key={it.id} className={active === it.id ? 'active' : ''} onClick={() => { onNavigate(it.id); setOpen(false); }}>{it.label}</button>)}
          <button className="btn btnGhostDark btnBlock" onClick={() => { go('home'); setOpen(false); }}>{t.nav.logout}</button>
        </div>
      )}
    </header>
  );
}
