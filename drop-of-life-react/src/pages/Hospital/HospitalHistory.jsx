import { statusTone } from './requestUtils.js';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import Card from '../../components/Card.jsx';
import Badge from '../../components/Badge.jsx';
import { TypeTag, Segmented } from '../../components/Controls.jsx';
import { priorityTone } from '../../utils.js';

// Request history with search and filter
// Finished = transfused or cancelled
const FINISHED = ['transfused', 'cancelled', 'escalated'];

export default function HospitalHistory({ t, history }) {
  const h = t.hospital;
  const [q, setQ] = useState('');
  const [result, setResult] = useState('all');

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return history.filter((r) =>
      (result === 'all' || (result === 'waiting' ? !FINISHED.includes(r.status) : r.status === result)) &&
      (!term || r.patient.toLowerCase().includes(term) || r.id.toLowerCase().includes(term) || (r.mrn || '').includes(term) || r.type.toLowerCase() === term));
  }, [history, q, result]);

  const filters = [{ id: 'all', label: h.all }, { id: 'transfused', label: h.filterTransfused }, { id: 'waiting', label: h.filterWaiting }];

  return (
    <div className="dashMain">
      <div className="dashHeader"><h1>{h.historyTitle}</h1><p>{h.historySub}</p></div>
      <div className="searchBar">
        <Search size={17} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={h.search} />
      </div>
      <div className="filterRow"><Segmented options={filters} value={result} onChange={setResult} /></div>
      <Card>
        {rows.length === 0 ? <p className="emptyState">{h.noResults}</p> : (
          <div className="tableWrap">
            <table className="table" key={`${q}-${result}`}>
              <thead><tr><th>{h.reqId}</th><th>{h.date}</th><th>{h.patient}</th><th>{h.mrn}</th><th>{h.type}</th><th>{h.unitsLabel}</th><th>{h.caseType}</th><th>{t.bank.status}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="mono">{r.id}</td><td className="mono">{r.date}</td><td>{r.patient}</td><td className="mono">{r.mrn}</td><td><TypeTag type={r.type} /></td><td>{r.units}</td>
                    <td><Badge tone={priorityTone(r.urgency)}>{t.priority[r.urgency]}</Badge></td>
                    <td><Badge tone={statusTone(r.status)}>{t.status[r.status]}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
