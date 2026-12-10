import { useEffect, useState } from 'react';
import { Calendar, ClipboardList, Bell, User, Home as HomeIcon, Droplets, History, Inbox, CalendarCheck, Package } from 'lucide-react';
import { T } from './i18n.js';
import { PublicNav, AppNav } from './components/Nav.jsx';
import ScrollProgress from './components/ScrollProgress.jsx';
import ChatWidget from './components/Chat/ChatWidget.jsx';
import Home from './pages/Home/Home.jsx';
import Auth from './pages/Auth/Auth.jsx';
import DonorHome from './pages/Donor/DonorHome.jsx';
import DonorAppointment from './pages/Donor/DonorAppointment.jsx';
import DonorUrgent from './pages/Donor/DonorUrgent.jsx';
import DonorHistory from './pages/Donor/DonorHistory.jsx';
import DonorProfile from './pages/Donor/DonorProfile.jsx';
import BankPage from './pages/Bank/BankPage.jsx';
import HospitalPage from './pages/Hospital/HospitalPage.jsx';
import { useDonorLocation } from './geo/useDonorLocation.js';
import { useDonor } from './pages/Donor/useDonor.js';
import { nearestPlace } from './geo/locations.js';
import { api } from './api.js';

// State-based navigation (no router library)

export default function App() {
  const [lang, setLang] = useState('ar');
  const [page, setPage] = useState('home');
  const [authStart, setAuthStart] = useState('select');
  const [donorSub, setDonorSub] = useState('dashboard');
  const [donorRequest, setDonorRequest] = useState(null); // Request the donor accepted
  const [bankSub, setBankSub] = useState('dashboard');
  const [hospitalSub, setHospitalSub] = useState('dashboard');
  const [user, setUser] = useState(null); // Logged-in account
  const t = T[lang];
  // Donor location (live tracking with fixed-address fallback)
  const donorLoc = useDonorLocation(page === 'donor');
  // Location sent to the server: live, or fixed once confirmed for this donor
  const trustedPoint = donorLoc.source === 'live' || (user?.id && donorLoc.fixed?.owner === user.id) ? donorLoc.point : null;
  const donor = useDonor(page === 'donor' ? user : null, trustedPoint);
  // First login on this device: use the saved address
  useEffect(() => {
    const p = donor.profile;
    if (!p || p.lat == null || !donorLoc.data || donorLoc.fixed?.owner === p.id) return;
    const pin = { lat: p.lat, lng: p.lng };
    donorLoc.setFixed({ ...nearestPlace(donorLoc.data, pin), street: '—', pin, owner: p.id });
  }, [donor.profile?.id, donorLoc.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const booking = donor.booking;
  // Accepted call without booking -> booking locked to the calling bank
  const acceptedCall = donor.urgent.find((m) => m.accepted) || null;

  const go = (id, authStep = 'select') => {
    if (id === 'auth') setAuthStart(authStep);
    if (id === 'home' || id === 'auth') setUser(null); // Log out when leaving the dashboard
    setPage(id);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const donorNavItems = [
    { id: 'dashboard', label: t.donorNav.dashboard, icon: HomeIcon },
    { id: 'appointment', label: t.donorNav.appointment, icon: Calendar },
    { id: 'urgent', label: t.donorNav.urgent, icon: Bell },
    { id: 'history', label: t.donorNav.history, icon: ClipboardList },
    { id: 'profile', label: t.donorNav.profile, icon: User },
  ];
  const bankNavItems = [
    { id: 'dashboard', label: t.bankNav.home, icon: HomeIcon },
    { id: 'requests', label: t.bankNav.requests, icon: Inbox },
    { id: 'appointments', label: t.bankNav.appointments, icon: CalendarCheck },
    { id: 'inventory', label: t.bankNav.inventory, icon: Package },
  ];
  const hospitalNavItems = [
    { id: 'dashboard', label: t.hospitalNav.home, icon: HomeIcon },
    { id: 'request', label: t.hospitalNav.request, icon: Droplets },
    { id: 'history', label: t.hospitalNav.history, icon: History },
  ];

  // 'I'm available' -> booking linked to the request
  function onAvailable(match) {
    if (match.notificationId && !match.accepted) api.respond(user.id, match.notificationId, 'accepted').then(donor.reload).catch(() => {});
    setDonorRequest(match);
    setDonorSub('appointment');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  // Decline hides the call
  function onDecline(match) {
    if (donorRequest?.id === match.id) setDonorRequest(null);
    api.respond(user.id, match.notificationId, 'declined').then(donor.reload).catch(() => {});
  }
  function navDonor(id) {
    if (id === 'appointment') setDonorRequest(null);
    setDonorSub(id);
  }
  const subNav = (setter) => (id) => { setter(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  function renderDonorSub() {
    const matches = donor.urgent;
    const request = booking ? null : donorRequest || acceptedCall;
    if (donorSub === 'appointment') return <DonorAppointment key={request?.id || 'free'} t={t} lang={lang} request={request} loc={donorLoc} booking={booking} onBook={donor.book} profile={donor.profile} />;
    if (donorSub === 'urgent') return <DonorUrgent t={t} lang={lang} onAvailable={onAvailable} onDecline={onDecline} point={donorLoc.point} matches={matches} eligible={donor.profile?.eligible !== false} badge={donor.profile && t.donor.matchBadgeN.replace('{type}', donor.profile.bloodType)} />;
    if (donorSub === 'history') return <DonorHistory t={t} lang={lang} rows={donor.history} />;
    if (donorSub === 'profile') return <DonorProfile t={t} lang={lang} loc={donorLoc} profile={donor.profile} onSave={donor.saveContact} />;
    return <DonorHome t={t} lang={lang} onAvailable={onAvailable} onDecline={onDecline} point={donorLoc.point} matches={matches} profile={donor.profile} eligible={donor.profile?.eligible !== false} booking={booking} onOpenBooking={() => navDonor('appointment')} />;
  }

  let nav, content, viewKey = page;
  if (page === 'home') {
    nav = <PublicNav t={t} lang={lang} setLang={setLang} page={page} go={go} />;
    content = <Home t={t} lang={lang} go={go} />;
  } else if (page === 'auth') {
    nav = <PublicNav t={t} lang={lang} setLang={setLang} page={page} go={go} />;
    content = <Auth key={authStart} t={t} lang={lang} go={go} onLogin={setUser} initialStep={authStart} />;
    viewKey = `auth-${authStart}`;
  } else if (page === 'donor') {
    nav = <AppNav t={t} lang={lang} setLang={setLang} navItems={donorNavItems} active={donorSub} onNavigate={subNav(navDonor)} go={go} />;
    content = renderDonorSub();
    viewKey = `donor-${donorSub}-${donorRequest?.id || ''}`;
  } else if (page === 'bank') {
    nav = <AppNav t={t} lang={lang} setLang={setLang} navItems={bankNavItems} active={bankSub} onNavigate={subNav(setBankSub)} rolePill={user?.bank ? `${user.bank.name} · ${user.bank.id}` : `${t.common.role.bank} · ${lang === 'ar' ? 'الرياض' : 'Riyadh'}`} go={go} />;
    content = <BankPage t={t} lang={lang} sub={bankSub} setSub={subNav(setBankSub)} bank={user?.bank} />;
    // BankPage keeps its own state across tabs
  } else if (page === 'hospital') {
    nav = <AppNav t={t} lang={lang} setLang={setLang} navItems={hospitalNavItems} active={hospitalSub} onNavigate={subNav(setHospitalSub)} rolePill={user?.hospital ? `${user.hospital.name} · ${user.hospital.id}` : t.common.role.hospital} go={go} />;
    content = <HospitalPage t={t} lang={lang} sub={hospitalSub} setSub={subNav(setHospitalSub)} hospital={user?.hospital} />;
  }

  // Chat is role- and page-aware
  const chatRole = { donor: 'donor', bank: 'bank', hospital: 'hospital' }[page] || 'visitor';
  // Chat action button -> navigate
  function chatAction({ page: to, sub }) {
    if (to === 'auth') return go('auth', 'donor');
    if (to === 'donor' && page === 'donor') navDonor(sub);
    else if (to === 'bank' && page === 'bank') setBankSub(sub);
    else if (to === 'hospital' && page === 'hospital') setHospitalSub(sub);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="dolApp" dir={t.dir} lang={lang}>
      <ScrollProgress />
      {nav}
      <main key={viewKey} className="pageEnter">{content}</main>
      <ChatWidget role={chatRole} lang={lang} user={user} point={page === 'donor' ? donorLoc.point : null} onAction={chatAction} />
    </div>
  );
}
