import { useState } from 'react';
import { AlertTriangle, Droplets, CheckCircle2, BellRing } from 'lucide-react';
import Card from '../../components/Card.jsx';
import StatTile from '../../components/StatTile.jsx';
import { Segmented } from '../../components/Controls.jsx';
import DonationsChart from './DonationsChart.jsx';
import StockDrops, { lowCount, LowBadge } from './StockDrops.jsx';
import { formatDate, ltr } from '../../utils.js';

// Format chart labels (weekdays / week numbers)
const EMPTY = { today: { labels: [], values: [0] }, week: { labels: [], values: [0] }, month: { labels: [], values: [0] } };

export default function BankHome({ t, lang, inventory, bankName, onViewInventory, series: all, forecast }) {
  const b = t.bank;
  const [range, setRange] = useState('week');
  const series = (all || EMPTY)[range];
  const dayName = (iso) => formatDate(`${iso}T00:00:00`, lang, { weekday: 'short' });
  const labels = !Array.isArray(series.labels) ? series.labels[lang]
    : range === 'week' && series.labels[0]?.includes('-') ? series.labels.map(dayName)
    : range === 'month' ? series.labels.map((n) => `${b.weekShort} ${n}`) : series.labels;
  const fulfilled = series.values.reduce((a, v) => a + v, 0);
  const low = lowCount(inventory);
  const total = inventory.reduce((a, x) => a + x.units, 0);
  // Unhandled shortage alerts older than REMIND_HOURS
  const ignored = (forecast?.week?.shortage || []).filter((s) => s.remind).map((s) => s.type);

  return (
    <div className="dashMain dashWide">
      <div className="dashHeader dashHeaderRow">
        <div><h1>{b.welcome} {bankName[lang]}</h1><p>{b.welcomeSub}</p></div>
        <Segmented value={range} onChange={setRange} options={[{ id: 'today', label: b.today }, { id: 'week', label: b.week }, { id: 'month', label: b.month }]} />
      </div>

      {ignored.length > 0 && (
        <div className="remindBanner" role="alert">
          <BellRing size={18} />
          <span>{b.remindBanner.replace('{types}', ignored.map(ltr).join(lang === 'ar' ? '، ' : ', ')).replace('{h}', forecast.remindHours || 6)}</span>
          <button className="btn btnPrimary btnSm" onClick={onViewInventory}>{b.remindAction}</button>
        </div>
      )}

      <div className="tileRow">
        <StatTile icon={AlertTriangle} label={b.critical} value={low} tone="danger" highlight={low > 0} />
        <StatTile icon={Droplets} label={b.totalUnits} value={total} tone="success" />
        <StatTile key={`ful-${range}`} icon={CheckCircle2} label={b.fulfilled} value={fulfilled} tone="warning" />
      </div>

      <Card title={b.chartTitle}>
        <DonationsChart key={range} labels={labels} values={series.values} unit={b.chartUnit} />
      </Card>

      <Card title={b.quickStock} action={<div className="cardActions"><LowBadge t={t} count={low} /><button className="btn btnGhost btnSm" onClick={onViewInventory}>{b.viewAll}</button></div>}>
        <StockDrops t={t} inventory={inventory} size={64} />
      </Card>
    </div>
  );
}
