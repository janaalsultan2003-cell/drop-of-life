import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import EntityLocationCard from '../../components/EntityLocationCard.jsx';
import HospitalHome from './HospitalHome.jsx';
import HospitalRequest from './HospitalRequest.jsx';
import HospitalHistory from './HospitalHistory.jsx';
import './Hospital.css';

const DONE = ['transfused', 'cancelled', 'escalated'];

// Hospital pages
export default function HospitalPage({ t, lang, sub, setSub, hospital }) {
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState(false);
  const [trackId, setTrackId] = useState(null);

  const load = () => api.hospitalRequests(hospital.id).then((rs) => { setRequests(rs); setError(false); }).catch(() => setError(true));
  // Poll every 20s
  useEffect(() => {
    load();
    const id = setInterval(load, 20000);
    return () => clearInterval(id);
  }, [hospital?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(data) {
    const r = await api.newRequest(hospital.id, data);
    await load();
    return { ...data, id: r.id, status: r.status, bankName: r.bankName, km: r.km, compatible: r.compatible, helpBanks: r.helpBanks, donorCall: r.donorCall, called: r.called };
  }

  // Confirm receipt
  async function confirmReceived(id) {
    await api.confirmReceived(hospital.id, id.replace('REQ-', ''));
    await load();
  }

  // Confirm transfusion (final step)
  async function confirmTransfusion(id) {
    await api.confirmTransfused(hospital.id, id.replace('REQ-', ''));
    await load();
  }

  const history = requests;   // Filter: all / transfused / pending
  const month = new Date().toISOString().slice(0, 7);
  const receivedThisMonth = requests.filter((r) => r.status === 'transfused' && (r.transfusedAt || r.createdAt).startsWith(month)).length;
  const name = { ar: hospital.name, en: hospital.name };

  let view;
  if (sub === 'request') view = <HospitalRequest t={t} lang={lang} requests={requests} onSubmit={submit} onTrack={(id) => { setTrackId(id); setSub('dashboard'); }} />;
  else if (sub === 'history') view = <HospitalHistory t={t} history={history} />;
  else view = <HospitalHome t={t} lang={lang} hospitalName={name} requests={requests.filter((r) => !DONE.includes(r.status))} allRequests={requests} initialOpen={trackId} onTrackDone={() => setTrackId(null)} onConfirmReceived={confirmReceived} onConfirmTransfusion={confirmTransfusion} receivedThisMonth={receivedThisMonth} onNewRequest={() => setSub('request')} />;
  const location = sub !== 'request' && sub !== 'history' && (
    <div className="dashMain"><EntityLocationCard t={t} point={{ lat: hospital.lat, lng: hospital.lng }} /></div>
  );

  return (
    <div key={sub} className="pageEnter">
      {error && <p className="apiError">{t.auth.serverOffline}</p>}
      {view}
      {location}
    </div>
  );
}
