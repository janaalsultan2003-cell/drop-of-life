import { CheckCircle2, Clock, CalendarCheck, Building2, CalendarDays } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import DropGauge from '../../components/DropGauge.jsx';
import MatchesList from '../../components/MatchesList.jsx';
import { useCountUp } from '../../hooks.js';
import './DonorHome.css';
import { formatDate } from '../../utils.js';

// Count-up number
function CountUp({ value }) {
  return <>{useCountUp(value)}</>;
}

const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);

// Upcoming appointment
function BookingCard({ t, lang, booking, onOpen }) {
  const d = t.donor;
  const day = new Date(`${booking.date}T00:00:00`);
  const diff = Math.round((day - new Date(new Date().toDateString())) / 86400000);
  const dateText = formatDate(day, lang, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Card title={<><CalendarCheck size={16} /> {d.apptTitle}</>} action={onOpen && <button className="btn btnGhost btnSm" onClick={onOpen}>{d.apptOpen}</button>}>
      <ul className="miniStats bookingFacts">
        <li><span><Building2 size={13} /> {d.apptBank}</span><strong>{booking.bankName || '—'}</strong></li>
        <li><span><CalendarDays size={13} /> {d.apptDate}</span><strong>{diff === 0 ? d.apptToday : diff === 1 ? d.apptTomorrow : ''} {dateText}</strong></li>
        <li><span><Clock size={13} /> {d.apptTime}</span><strong><bdi>{booking.slot}</bdi></strong></li>
      </ul>
    </Card>
  );
}

export default function DonorHome({ t, lang, onAvailable, onDecline, point, matches = [], profile, eligible: canDonate = true, booking, onOpenBooking }) {
  const d = t.donor;
  const today = new Date().toISOString().slice(0, 10);
  const type = profile?.bloodType || 'O+';
  const since = profile?.lastDonation ? daysBetween(profile.lastDonation, today) : null;
  const wait = profile?.nextEligible && !profile.eligible ? daysBetween(today, profile.nextEligible) : 0;
  const eligible = profile ? profile.eligible : true;
  const percent = eligible ? 100 : Math.max(5, Math.round((since / 56) * 100));
  const fmt = (iso) => formatDate(iso, lang, { day: 'numeric', month: 'long', year: 'numeric' });
  const lastText = !profile ? d.lastDonation : profile.lastDonation ? d.lastDonationN.replace('{date}', fmt(profile.lastDonation)).replace('{days}', since) : d.neverDonated;
  const donations = profile ? profile.donations : 0;
  const count = matches.length;
  const badge = d.matchBadgeN.replace('{type}', type);

  return (
    <div className="dashMain">
      <div className="dashHeader">
        <h1>{profile ? d.welcomeName.replace('{name}', profile.name.split(' ')[0]) : d.welcome}</h1>
        <p>{profile ? (count ? d.welcomeSubN.replace('{type}', type).replace('{n}', count) : d.welcomeSubNone) : d.welcomeSub}</p>
      </div>
      {booking?.date && booking?.slot && <BookingCard t={t} lang={lang} booking={booking} onOpen={onOpenBooking} />}
      <div className="grid2">
        <Card title={d.eligibilityTitle}>
          <div className="eligibility">
            <DropGauge percent={percent} label={type} sub={eligible ? d.eligible : d.notEligibleShort} size={92} />
            <div className="eligibilityText">
              <p>{eligible ? <CheckCircle2 size={15} /> : <Clock size={15} />} {eligible ? d.eligible : d.notEligible.replace('{days}', wait)}</p>
              <p className="muted">{lastText}</p>
            </div>
          </div>
        </Card>
        <Card title={d.quickTitle}>
          <ul className="miniStats">
            <li><span>{d.totalDonations}</span><strong><CountUp value={donations} /></strong></li>
            <li><span>{d.livesSaved}</span><strong><CountUp value={donations} /></strong></li>
            <li><span>{d.points}</span><strong><CountUp value={profile ? profile.points : 0} /></strong></li>
          </ul>
        </Card>
      </div>
      <Card title={d.matchesTitle} action={<Badge tone="danger">{profile ? badge : d.matchBadge}</Badge>}>
        <MatchesList t={t} lang={lang} onAvailable={onAvailable} onDecline={onDecline} point={point} matches={matches} eligible={canDonate} />
      </Card>
    </div>
  );
}
