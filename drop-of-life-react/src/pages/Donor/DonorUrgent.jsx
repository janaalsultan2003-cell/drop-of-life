import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import MatchesList from '../../components/MatchesList.jsx';

export default function DonorUrgent({ t, lang, onAvailable, onDecline, point, matches, badge, eligible }) {
  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{t.donorNav.urgent}</h1></div>
      <Card title={t.donor.matchesTitle} action={<Badge tone="danger">{badge || t.donor.matchBadge}</Badge>}>
        <MatchesList t={t} lang={lang} onAvailable={onAvailable} onDecline={onDecline} point={point} matches={matches} eligible={eligible} />
      </Card>
    </div>
  );
}
