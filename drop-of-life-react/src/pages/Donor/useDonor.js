import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { distanceKm } from '../../geo/locations.js';

// Donor data: profile, urgent calls, history, booking
// Also syncs location for matching
export function useDonor(user, point) {
  const live = user?.role === 'donor';
  const [profile, setProfile] = useState(null);
  const [urgent, setUrgent] = useState([]);
  const [history, setHistory] = useState([]);
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(false);
  const sent = useRef(null);

  const reload = useCallback(() => {
    if (!live) return Promise.resolve();
    return Promise.all([
      api.donor(user.id).then(setProfile),
      api.urgent(user.id).then(setUrgent),
      api.donorHistory(user.id).then(setHistory),
      api.booking(user.id).then(setBooking),
    ]).then(() => setError(false)).catch(() => setError(true));
  }, [live, user?.id]);

  useEffect(() => { sent.current = null; reload(); }, [reload]);

  // Poll every 20s
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => { if (!document.hidden) reload(); }, 20000);
    return () => clearInterval(id);
  }, [live, reload]);

  // Sync location when moved > 200 m
  useEffect(() => {
    if (!live || !point) return;
    if (sent.current && distanceKm(sent.current, point) < 0.2) return;
    sent.current = { lat: point.lat, lng: point.lng };
    api.sendLocation(user.id, sent.current).catch(() => {});
  }, [live, user?.id, point?.lat, point?.lng]);

  // Book appointment (marks call as accepted)
  async function book({ bankId, slot, date, request }) {
    await api.book(user.id, { bankId, slot, date, notificationId: request?.notificationId || null });
    await reload();
  }

  async function saveContact(data) {
    await api.updateDonor(user.id, data);
    await reload();
  }

  return { live, profile, urgent, history, booking, error, reload, book, saveContact };
}
