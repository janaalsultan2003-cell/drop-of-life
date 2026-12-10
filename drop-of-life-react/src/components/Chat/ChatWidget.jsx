import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageCircle, X, Send, Droplet, RotateCcw, LayoutGrid, ArrowLeft, ArrowRight,
  UserPlus, ClipboardCheck, MapPin, Droplets, GitMerge, Info, HeartPulse, CalendarDays, BellRing, Award, Sparkles,
  AlertTriangle, TrendingDown, Inbox, CalendarCheck, Hourglass, Users, ClipboardList, Search, Zap, Stethoscope, Headphones,
} from 'lucide-react';
import { CHAT_CONFIG, NUDGE } from './chatConfig.js';
import { api } from '../../api.js';
import './ChatWidget.css';
import { readStore, writeStore } from '../../utils.js';

// Icon names sent by the server (chatbot.py SERVICES)
const ICONS = { UserPlus, ClipboardCheck, MapPin, Droplets, GitMerge, Info, HeartPulse, CalendarDays, BellRing, Award, Sparkles,
  AlertTriangle, TrendingDown, Inbox, CalendarCheck, Hourglass, Users, ClipboardList, Search, Send, Zap, Stethoscope, Headphones };

const MAX_SAVED = 40;   // Messages kept per session
const read = (key) => readStore(key, null, true);
const write = (key, v) => writeStore(key, v, true);
const clock = (ts, lang) => new Date(ts).toLocaleTimeString(lang === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit' });

// Isolate blood types inside Arabic text
const TYPE_RE = /((?:AB|A|B|O)[+-])/gi;
const isolate = (s, key) => s.split(TYPE_RE).map((p, k) => (k % 2 ? <bdi key={`${key}-${k}`} dir="ltr">{p.toUpperCase()}</bdi> : p));

/* Minimal markdown: **bold**, bullets and detail lines */
function RichText({ text }) {
  return text.split('\n').map((line, i) => {
    if (!line.trim()) return <span key={i} className="chatGap" />;
    const parts = line.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith('**') ? <strong key={j}>{isolate(p.slice(2, -2), j)}</strong> : isolate(p, j)));
    const kind = line.startsWith('  ') ? ' sub' : /^(•|\d+\.)\s/.test(line) ? ' bullet' : '';
    return <span key={i} className={`chatLine${kind}`}>{parts}</span>;
  });
}

/* Chat widget
   role: visitor | donor | bank | hospital
   point: donor location (nearest banks)
   onAction({page, sub}): navigate from a reply button */
export default function ChatWidget({ role, lang, user, point, onAction }) {
  const config = CHAT_CONFIG[role];
  const uid = role === 'donor' ? user?.id : role === 'bank' ? user?.bank?.id : role === 'hospital' ? user?.hospital?.id : null;
  if (!config?.enabled) return null;
  // Separate conversation per user
  return <Chat key={`${role}-${uid || 'guest'}-${lang}`} role={role} uid={uid} lang={lang} user={user} point={point} onAction={onAction} config={config} />;
}

function Chat({ role, uid, lang, user, point, onAction, config }) {
  const store = `dol.chat.${role}.${uid || 'guest'}.${lang}`;
  const name = role === 'bank' ? user?.bank?.name : role === 'hospital' ? user?.hospital?.name : user?.name?.split(' ')[0];
  const welcome = { id: 'w', from: 'bot', text: config.welcome[lang].replace('{name}', name || (lang === 'ar' ? 'فيك' : 'there')), at: Date.now(), welcome: true };

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(() => read(store)?.messages || [welcome]);
  const [services, setServices] = useState([]);
  const [showServices, setShowServices] = useState(false);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const [nudge, setNudge] = useState(false);
  const session = useMemo(() => read(store)?.session || Math.random().toString(36).slice(2), [store]);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const ar = lang === 'ar';
  const Arrow = ar ? ArrowLeft : ArrowRight;

  // Service buttons from the server
  useEffect(() => {
    let on = true;
    api.chatServices(role, lang).then((d) => { if (on) setServices(d.services); }).catch(() => {});
    return () => { on = false; };
  }, [role, lang]);

  useEffect(() => { write(store, { session, messages: messages.slice(-MAX_SAVED) }); }, [messages, store, session]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, typing, open, showServices]);
  useEffect(() => { if (open) { setNudge(false); setTimeout(() => inputRef.current?.focus(), 250); } }, [open]);

  // One-time hint per session
  useEffect(() => {
    if (read('dol.chat.nudged')) return undefined;
    const t1 = setTimeout(() => { setNudge(true); write('dol.chat.nudged', true); }, 4000);
    const t2 = setTimeout(() => setNudge(false), 12000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);

  async function ask({ text: value, service, label, here }) {
    if (typing) return;
    const shown = (label || value || '').trim();
    if (!shown) return;
    const lastBot = [...messages].reverse().find((m) => m.from === 'bot' && m.intent);
    const lastIntent = lastBot?.intent;
    // Browser location, else known donor location
    const where = here || (role === 'donor' ? point : null);
    setMessages((m) => [...m, { id: `u${Date.now()}`, from: 'user', text: shown, at: Date.now() }]);
    setText('');
    setShowServices(false);
    setTyping(true);
    try {
      const [r] = await Promise.all([
        api.chat({ role, uid, lang, session, name, text: service ? null : value, service, last: lastIntent, state: lastBot?.state, point: where }),
        new Promise((ok) => setTimeout(ok, 450)),   // Typing delay
      ]);
      setMessages((m) => [...m, { id: `b${Date.now()}`, from: 'bot', text: r.reply, actions: r.actions, chips: r.chips, intent: r.intent, state: r.state, at: Date.now() }]);
    } catch {
      setMessages((m) => [...m, { id: `e${Date.now()}`, from: 'bot', error: true, at: Date.now(),
        text: ar ? 'الخدمة متوقفة مؤقتًا للصيانة. نرجع لكم قريبًا، شكرًا لصبركم.' : "The service is temporarily down for maintenance. We'll be back soon, thank you for your patience." }]);
    } finally {
      setTyping(false);
    }
  }

  // 'Use my location' button
  function shareLocation(a) {
    const say = (txt) => setMessages((m) => [...m, { id: `e${Date.now()}`, from: 'bot', error: true, at: Date.now(), text: txt }]);
    if (!navigator.geolocation) { say(ar ? 'متصفحك ما يدعم تحديد الموقع — اكتب المدينة والحي.' : "Your browser can't share location — type your city and district."); return; }
    setTyping(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setTyping(false); ask({ service: a.service, label: ar ? '📍 موقعي الحالي' : '📍 My current location', here: { lat: pos.coords.latitude, lng: pos.coords.longitude } }); },
      (err) => {
        setTyping(false);
        say(err.code === 1
          ? (ar ? 'رفضت السماح بتحديد موقعك. يرجى السماح بالوصول للموقع، أو اكتب المدينة والحي.' : 'You denied location access. Please allow access to your location, or type your city and district.')
          : (ar ? 'ما قدرت أحدد موقعك الحين — اكتب المدينة والحي.' : "Couldn't get your location — type your city and district."));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  function runAction(a) {
    if (a.locate) return shareLocation(a);
    onAction?.(a);
    if (a.page === 'auth') setOpen(false);
  }

  function reset() {
    setMessages([{ ...welcome, at: Date.now() }]);
    setShowServices(false);
  }

  const lastBot = messages[messages.length - 1]?.from === 'bot' ? messages[messages.length - 1] : null;
  const chips = !typing && lastBot && !lastBot.welcome ? (lastBot.chips || []) : [];
  const showGrid = (messages.length === 1 || showServices) && services.length > 0;

  return (
    <div className={`chatRoot role-${role}`}>
      {open && (
        <div className="chatPanel" role="dialog" aria-label={config.title[lang]}>
          <div className="chatHead">
            <span className="chatAvatar"><Droplet size={19} fill="currentColor" /></span>
            <div className="chatHeadText">
              <strong>{config.title[lang]}</strong>
              <span className="chatStatus">{typing ? (ar ? 'يكتب الحين...' : 'typing...') : config.subtitle[lang]}</span>
            </div>
            <button type="button" className="chatIconBtn" onClick={reset} title={ar ? 'محادثة جديدة' : 'New chat'} aria-label={ar ? 'محادثة جديدة' : 'New chat'}><RotateCcw size={15} /></button>
            <button type="button" className="chatIconBtn close" onClick={() => setOpen(false)} aria-label={ar ? 'إغلاق' : 'Close'}><X size={17} /></button>
          </div>

          <div className="chatList" ref={listRef}>
            {messages.map((m) => (
              <div key={m.id} className={`chatRow ${m.from}`}>
                {m.from === 'bot' && <span className="chatMini"><Droplet size={11} fill="currentColor" /></span>}
                <div className="chatBubbleWrap">
                  <div className={`chatMsg ${m.from} ${m.error ? 'error' : ''}`} dir="auto"><RichText text={m.text} /></div>
                  {m.actions?.length > 0 && (
                    <div className="chatActions">
                      {m.actions.map((a, i) => (a.href
                        ? <a key={i} href={a.href} target={a.href.startsWith('mailto:') ? '_blank' : undefined} rel="noreferrer">{a.label}</a>
                        : <button type="button" key={i} disabled={typing} onClick={() => runAction(a)}>{a.label} {!a.locate && <Arrow size={13} />}</button>
                      ))}
                    </div>
                  )}
                  <span className="chatTime">{clock(m.at, lang)}</span>
                </div>
              </div>
            ))}

            {showGrid && (
              <div className="chatServices">
                <p className="chatServicesTitle">{ar ? 'خدماتي لك' : 'How I can help'}</p>
                <div className="chatGrid">
                  {services.map((s, i) => {
                    const Icon = ICONS[s.icon] || Sparkles;
                    return (
                      <button type="button" key={s.id} style={{ animationDelay: `${i * 0.05}s` }} onClick={() => ask({ service: s.id, label: s.label })}>
                        <span className="chatGridIcon"><Icon size={17} /></span>
                        <span>{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {typing && <div className="chatRow bot"><span className="chatMini"><Droplet size={11} fill="currentColor" /></span><div className="chatMsg bot typing"><i /><i /><i /></div></div>}
          </div>

          {chips.length > 0 && (
            <div className="chatChips">
              {chips.map((c) => <button type="button" key={c} onClick={() => ask({ text: c })}>{c}</button>)}
            </div>
          )}

          <form className="chatInput" onSubmit={(e) => { e.preventDefault(); ask({ text }); }}>
            <button type="button" className={`chatMenuBtn ${showServices ? 'on' : ''}`} onClick={() => setShowServices((s) => !s)} title={ar ? 'الخدمات' : 'Services'} aria-label={ar ? 'الخدمات' : 'Services'}><LayoutGrid size={17} /></button>
            <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder={ar ? 'اكتب سؤالك...' : 'Type your question...'} maxLength={300} />
            <button type="submit" className="chatSend" disabled={!text.trim() || typing} aria-label={ar ? 'إرسال' : 'Send'}><Send size={16} /></button>
          </form>
          <p className="chatFoot">{ar ? 'مساعد ذكي بمودل قطرة حياة · عربي و English' : 'Smart assistant · Drop of Life model · العربية & English'}</p>
        </div>
      )}

      {nudge && !open && <button type="button" className="chatNudge" onClick={() => setOpen(true)}>{NUDGE[lang]}</button>}
      <button type="button" className={`chatFab ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)} aria-label={config.title[lang]}>
        <span key={open ? 'x' : 'c'} className="iconSwap">{open ? <X size={22} /> : <MessageCircle size={22} />}</span>
      </button>
    </div>
  );
}
