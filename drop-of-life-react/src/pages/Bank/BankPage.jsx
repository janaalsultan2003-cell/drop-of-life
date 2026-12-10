import { useEffect, useState } from 'react';
import { BLOOD_TYPES } from '../../data.js';
import { api } from '../../api.js';
import EntityLocationCard from '../../components/EntityLocationCard.jsx';
import BankHome from './BankHome.jsx';
import BankRequests from './BankRequests.jsx';
import BankAppointments from './BankAppointments.jsx';
import BankInventory from './BankInventory.jsx';
import './Bank.css';

// Days until appointment
function withDayOffset(u) {
  const date = new Date(`${u.date}T00:00:00`);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return { ...u, date, dayOffset: Math.round((date - today) / 86400000) };
}

// Blood bank pages
export default function BankPage({ t, lang, sub, setSub, bank }) {
  const emptyForecast = { shortage: [], demand: {} };
  const [inventory, setInventory] = useState(() => BLOOD_TYPES.map((type) => ({ type, units: 0, target: 1, safety: 0, lastSupply: null })));
  const [expiring, setExpiring] = useState([]);
  const [requests, setRequests] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [forecast, setForecast] = useState({ week: emptyForecast, month: emptyForecast });
  const [series, setSeries] = useState(null); // Fulfilled requests (chart)
  const [error, setError] = useState(false);

  const loadInventory = () => api.inventory(bank.id).then((d) => { setInventory(d.inventory); setExpiring(d.expiring); });
  const loadRequests = () => Promise.all([api.requests(bank.id).then(setRequests), api.fulfilled(bank.id).then(setSeries)]);
  const loadForecast = () => api.forecast(bank.id).then(setForecast); // Shortage and demand forecast
  const loadAppointments = () => api.appointments(bank.id).then((d) => { setAppointments(d.today); setUpcoming(d.upcoming.map(withDayOffset)); });

  useEffect(() => {
    Promise.all([
      loadInventory(),
      loadAppointments(),
      loadRequests(),
      loadForecast(),
    ]).catch(() => setError(true));
    // Poll every 20s; forecast and calls every minute
    const id = setInterval(() => { loadRequests(); loadAppointments(); loadInventory(); }, 20000);
    const fid = setInterval(() => { loadForecast(); }, 60000);
    return () => { clearInterval(id); clearInterval(fid); };
  }, [bank?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function addUnits({ type, count, date }) {
    await api.addUnits(bank.id, { type, count, date });
    loadInventory(); loadForecast();
  }

  // Call donors for a request (matching)
  async function callDonors(r) {
    const { called } = await api.callDonors(bank.id, r.id.replace('REQ-', ''));
    await loadRequests();
    return called;
  }
  // Restock call, then refresh forecast
  const restockCall = async (type) => {
    const r = await api.restockCall(bank.id, type);
    loadForecast(); loadInventory();
    return r;
  };
  const loadCalls = (params) => api.restockCalls(bank.id, params);   // Restock calls and responses

  // Advance request; refresh stock and forecast
  async function advanceRequest(r) {
    await api.advanceRequest(bank.id, r.id.replace('REQ-', ''));
    await loadRequests();
    loadInventory(); loadForecast();
  }

  async function setApptStatus(id, status) {
    setAppointments((list) => list.map((a) => (a.id === id ? { ...a, status } : a)));
    await api.setAppointment(id, status);
    if (status === 'donated') { loadInventory(); loadForecast(); } // Donation adds a unit
  }

  const bankName = { ar: bank.name, en: bank.name };

  let view;
  if (sub === 'requests') view = <BankRequests t={t} lang={lang} rows={requests} onAdvance={advanceRequest} onCallDonors={callDonors} />;
  else if (sub === 'appointments') view = <BankAppointments t={t} lang={lang} appointments={appointments} upcoming={upcoming} setStatus={setApptStatus} loadCalls={loadCalls} />;
  else if (sub === 'inventory') view = <BankInventory t={t} lang={lang} inventory={inventory} onAdd={addUnits} forecasts={forecast} expiring={expiring} onRestock={restockCall} loadCalls={loadCalls} />;
  else view = <><BankHome t={t} lang={lang} inventory={inventory} bankName={bankName} series={series} forecast={forecast} onViewInventory={() => setSub('inventory')} />
    <div className="dashMain dashWide"><EntityLocationCard t={t} point={{ lat: bank.lat, lng: bank.lng }} /></div></>;

  return (
    <div key={sub} className="pageEnter">
      {error && <p className="apiError">{t.auth.serverOffline}</p>}
      {view}
    </div>
  );
}
