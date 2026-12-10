import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';

export default function DonorHistory({ t, lang, rows = [] }) {
  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{t.donorNav.history}</h1></div>
      <Card title={t.donor.historyTitle}>
        {rows.length === 0 ? <p className="emptyState">{t.donor.noHistory}</p> : (
          <table className="table">
            <thead><tr><th>{t.donor.date}</th><th>{t.donor.location}</th><th>{t.donor.status}</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.date + d.place.ar}><td>{d.date}</td><td>{d.place[lang]}</td><td><Badge tone="success">{lang === 'ar' ? 'مكتمل' : 'Completed'}</Badge></td></tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
