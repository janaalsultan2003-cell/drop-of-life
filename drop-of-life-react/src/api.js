// API client for backend/app.py
// Same host as the frontend (supports LAN access)
// Override with VITE_API_URL in .env
const BASE = import.meta.env.VITE_API_URL || `http://${window.location.hostname || 'localhost'}:5000/api`;

async function call(path, options = {}) {
  let res;
  try {
    // 20s request timeout
    res = await fetch(BASE + path, { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000), ...options });
  } catch {
    throw new Error('offline'); // Server unreachable
  }
  if (!res.ok) {
    if (res.status === 401) throw new Error('invalid');
    if (res.status === 409) throw new Error((await res.json().catch(() => ({}))).error || 'conflict'); // e.g. exists / alreadyBooked / insufficient
    throw new Error('server');
  }
  return res.json();
}

const send = (method) => (path, body) => call(path, { method, body: JSON.stringify(body) });
const post = send('POST');
const patch = send('PATCH');

export const api = {
  login: (login, password, role) => post('/login', { login, password, role }),
  forgotPassword: (method, account) => post('/password/forgot', { method, account }),
  verifyResetCode: (method, account, code) => post('/password/verify', { method, account, code }),
  resetPassword: (method, account, code, password) => post('/password/reset', { method, account, code, password }),
  inventory: (bankId) => call(`/banks/${bankId}/inventory`),
  addUnits: (bankId, data) => post(`/banks/${bankId}/units`, data),
  requests: (bankId) => call(`/banks/${bankId}/requests`),
  advanceRequest: (bankId, reqId) => post(`/banks/${bankId}/requests/${reqId}/advance`, {}),
  appointments: (bankId) => call(`/banks/${bankId}/appointments`),
  setAppointment: (id, status) => patch(`/appointments/${id}`, { status }),
  forecast: (bankId) => call(`/banks/${bankId}/forecast`),
  callDonors: (bankId, reqId) => post(`/banks/${bankId}/requests/${reqId}/call-donors`, {}),
  restockCall: (bankId, type) => post(`/banks/${bankId}/restock-call`, { type }),
  restockCalls: (bankId, params = {}) => call(`/banks/${bankId}/restock-calls?${new URLSearchParams(params)}`),
  fulfilled: (bankId) => call(`/banks/${bankId}/fulfilled`),
  stats: () => call('/stats'),

  // Chat
  chatServices: (role, lang) => call(`/chat/services?role=${role}&lang=${lang}`),
  chat: (body) => post('/chat', body),

  // Hospital
  hospitalRequests: (hid) => call(`/hospitals/${hid}/requests`),
  newRequest: (hid, data) => post(`/hospitals/${hid}/requests`, data),
  confirmReceived: (hid, reqId) => post(`/hospitals/${hid}/requests/${reqId}/received`, {}),
  confirmTransfused: (hid, reqId) => post(`/hospitals/${hid}/requests/${reqId}/transfused`, {}),

  // Donor
  register: (data) => post('/donors/register', data),
  donor: (nid) => call(`/donors/${nid}`),
  updateDonor: (nid, data) => patch(`/donors/${nid}`, data),
  sendLocation: (nid, point) => post(`/donors/${nid}/location`, point),
  urgent: (nid) => call(`/donors/${nid}/urgent`),
  respond: (nid, notificationId, response) => post(`/donors/${nid}/respond`, { notificationId, response }),
  donorHistory: (nid) => call(`/donors/${nid}/history`),
  booking: (nid) => call(`/donors/${nid}/booking`),
  book: (nid, data) => post(`/donors/${nid}/booking`, data),
  banksNear: (point, limit = 5) => call(`/banks/near?lat=${point.lat}&lng=${point.lng}&limit=${limit}`),
  slots: (bankId) => call(`/banks/${bankId}/slots`),
};
