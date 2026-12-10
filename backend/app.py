"""Drop of Life API server: blood banks, hospitals, donors, ML forecasting and donor matching."""
import json
import os
import re
import secrets
import threading
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import bcrypt
import pandas as pd
import pymysql
from flask import Flask, jsonify, request
from flask_cors import CORS

from forecast import Forecaster, TYPES
from matching import match_donors, haversine_km, COMPATIBLE, RESTOCK_MSG, PATIENT_MSG
import messaging
import chatbot

ROOT = Path(__file__).resolve().parent.parent

# ---------------------------- Config ----------------------------
DB = dict(
    host=os.getenv('DB_HOST', '127.0.0.1'),  # 127.0.0.1 avoids slow IPv6 resolution on Windows
    port=int(os.getenv('DB_PORT', '3306')),
    user=os.getenv('DB_USER', 'root'),
    password=os.getenv('DB_PASS', ''),
    database=os.getenv('DB_NAME', 'drop_of_life'),
    unix_socket=os.getenv('DB_SOCKET') or None,
)
DATASET = Path(os.getenv('DATASET', ROOT / 'dataset' / 'Drop_of_Life_Dataset_Merged.xlsx'))
MODELS = ROOT / 'ml' / 'models'
SHELF_LIFE_DAYS = 42  # Red blood cell shelf life

app = Flask(__name__)
CORS(app)


def db():
    # Match the database collation
    return pymysql.connect(**DB, charset='utf8mb4', cursorclass=pymysql.cursors.DictCursor, autocommit=True, connect_timeout=5,
                           init_command='SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci')


def query(sql, args=None):
    with db() as con, con.cursor() as cur:
        cur.execute(sql, args)
        return cur.fetchall()


def execute(sql, args=None, many=False):
    with db() as con, con.cursor() as cur:
        (cur.executemany if many else cur.execute)(sql, args)
        return cur.lastrowid


class Conflict(Exception):
    """Business-rule conflict -> HTTP 409."""


@app.errorhandler(Conflict)
def conflict(e):
    return jsonify(error=str(e)), 409


def bank_name(bank_id):
    r = query('SELECT name FROM blood_bank WHERE bank_id = %s', (bank_id,))
    return r[0]['name'] if r else ''


def hhmm(td):
    """Format a TIME column (timedelta) as HH:MM."""
    return f'{td.seconds // 3600:02d}:{td.seconds % 3600 // 60:02d}'


# DB status -> UI status
REQ_STATUS = {'sent': 'sent', 'searching': 'searching', 'donor_call': 'donorCall', 'reserved': 'reserved', 'preparing': 'preparing',
              'on_the_way': 'onTheWay', 'received': 'received', 'transfused': 'transfused', 'escalated': 'escalated', 'cancelled': 'cancelled'}
PRIORITY = {'urgent': 'urgent', 'very_urgent': 'veryUrgent'}
APPT_TO_SITE = {'waiting': None, 'donated': 'donated', 'no_show': 'noShow', 'cancelled': 'noShow'}
APPT_TO_DB = {None: 'waiting', 'donated': 'donated', 'noShow': 'no_show'}


# ---------------------------- Models ----------------------------
models = Forecaster(DATASET, MODELS, Path(__file__).resolve().parent / 'bank_scale.json')


def live_stock(bank_id):
    """Available (unexpired) units per blood type, free to reserve."""
    return {r['blood_type']: int(r['n']) for r in query(
        """SELECT blood_type, COUNT(*) AS n FROM blood_unit
           WHERE bank_id = %s AND status = 'available' AND expiry_date >= CURDATE() GROUP BY blood_type""", (bank_id,))}


def bank_stock(bank_id):
    """Units physically in the bank: available + reserved but not yet issued."""
    return {r['blood_type']: int(r['n']) for r in query(
        """SELECT blood_type, COUNT(*) AS n FROM blood_unit
           WHERE bank_id = %s AND status IN ('available', 'reserved') AND expiry_date >= CURDATE() GROUP BY blood_type""", (bank_id,))}


def ensure_schema():
    """Create the restock_call table if missing (older databases)."""
    execute("""CREATE TABLE IF NOT EXISTS restock_call (
                 call_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
                 bank_id      VARCHAR(20) NOT NULL,
                 blood_type   ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
                 needed       TINYINT UNSIGNED NOT NULL,
                 source       ENUM('manual','auto') NOT NULL DEFAULT 'manual',
                 status       ENUM('active','covered') NOT NULL DEFAULT 'active',
                 waves        TINYINT UNSIGNED NOT NULL DEFAULT 0,
                 created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                 last_wave_at DATETIME NULL,
                 PRIMARY KEY (call_id),
                 KEY idx_call_bank (bank_id, status),
                 CONSTRAINT fk_call_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
                   ON DELETE CASCADE ON UPDATE CASCADE
               ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci""")
    if not query("SHOW COLUMNS FROM notification LIKE 'call_id'"):
        execute('ALTER TABLE notification ADD COLUMN call_id INT UNSIGNED NULL AFTER bank_id, ADD KEY idx_notif_call (call_id)')


# ---------------------------- Auth ----------------------------
ROLE_TYPE = {'bank': 'bank_staff', 'hospital': 'hospital_staff', 'donor': 'donor'}


@app.post('/api/login')
def login():
    body = request.get_json(force=True)
    login_id = (body.get('login') or '').strip()
    password = (body.get('password') or '').encode()
    role = body.get('role')
    rows = query('SELECT * FROM `user` WHERE (email = %s OR national_id = %s) AND user_type = %s', (login_id, login_id, ROLE_TYPE.get(role)))
    # bcrypt hashes from PHP ($2y$) are compatible with Python ($2b$)
    if not rows or not bcrypt.checkpw(password, rows[0]['password_hash'].replace('$2y$', '$2b$', 1).encode()):
        return jsonify(error='invalid'), 401
    u = rows[0]
    user = {'id': u['national_id'], 'name': u['full_name'], 'role': role}
    if role == 'bank':
        b = query('SELECT b.bank_id, b.name, b.latitude, b.longitude FROM bank_staff s JOIN blood_bank b ON b.bank_id = s.bank_id WHERE s.national_id = %s', (u['national_id'],))[0]
        user['bank'] = {'id': b['bank_id'], 'name': b['name'], 'lat': float(b['latitude']), 'lng': float(b['longitude'])}
    elif role == 'hospital':
        h = query('SELECT h.license_no, h.name, h.latitude, h.longitude FROM hospital_staff s JOIN hospital h ON h.license_no = s.license_no WHERE s.national_id = %s', (u['national_id'],))[0]
        user['hospital'] = {'id': h['license_no'], 'name': h['name'], 'lat': float(h['latitude']), 'lng': float(h['longitude'])}
    return jsonify(user)


# ---------------------------- Matching ----------------------------
# Donor call rules:
# - Restock calls: predicted shortage alerts staff; a real shortage (below safety level) triggers an automatic call.
# - Each wave reaches the 10 nearest donors; a new wave follows after EXPAND_HOURS until the gap is covered.
# - Hospital request calls: a single wave, triggered by staff.
# - A donor receives at most one call per 24 hours.

DONOR_REST_HOURS = 24  # Minimum gap between calls to the same donor
CALL_SIZE = 10  # Donors per wave
EXPAND_HOURS = float(os.getenv('EXPAND_HOURS', '24'))  # Hours before expanding a restock call
REMIND_HOURS = float(os.getenv('REMIND_HOURS', '6'))  # Hours before re-alerting staff


def eligible_donors(skip_recent=True):
    """Eligible donors with no upcoming appointment; optionally skip donors called in the last 24h."""
    rows = query("""SELECT d.national_id, d.blood_type, d.latitude AS lat, d.longitude AS lng, d.points DIV 50 AS donation_count
                    FROM donor d JOIN donor_eligibility e ON e.national_id = d.national_id
                    WHERE e.eligibility_status COLLATE utf8mb4_unicode_ci = 'eligible' AND d.latitude IS NOT NULL
                      AND NOT EXISTS (SELECT 1 FROM appointment a WHERE a.donor_id = d.national_id
                                      AND a.status = 'waiting' AND a.appt_date >= CURDATE())
                      AND (SELECT COUNT(*) FROM appointment a WHERE a.donor_id = d.national_id AND a.status = 'donated'
                           AND a.appt_date > CURDATE() - INTERVAL 365 DAY) < 5""" + ("""
                      AND NOT EXISTS (SELECT 1 FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
                                      WHERE rn.donor_id = d.national_id AND n.created_at >= NOW() - INTERVAL %s HOUR)""" if skip_recent else ''), (DONOR_REST_HOURS,) if skip_recent else None)
    return pd.DataFrame(rows, columns=['national_id', 'blood_type', 'lat', 'lng', 'donation_count'])


def notify_donors(bank_id, blood_type, message, request_id=None, top=CALL_SIZE, pool=None, call_id=None):
    """Match and notify donors; returns the IDs that were notified."""
    bank = query('SELECT latitude, longitude FROM blood_bank WHERE bank_id = %s', (bank_id,))[0]
    if pool is None:
        pool = eligible_donors()
    best = match_donors(pool, bank['latitude'], bank['longitude'], blood_type, top)
    if best.empty:
        return []
    nid = execute("INSERT INTO notification (channel, message, status, bank_id, call_id) VALUES (%s, %s, 'sent', %s, %s)",
                  ('email', message, bank_id, call_id))
    execute("INSERT IGNORE INTO receives_notif (donor_id, notification_id) VALUES (%s, %s)", [(d, nid) for d in best.national_id], many=True)
    if request_id:
        execute('INSERT IGNORE INTO matches (donor_id, request_id, match_score, distance_km) VALUES (%s, %s, %s, %s)',
                [(r.national_id, request_id, float(r.match_score), float(r.distance_km)) for r in best.itertuples()], many=True)
    name = bank_name(bank_id)
    if request_id:
        title, intro, text = ('وصلك استدعاء للتبرع بالدم 🩸',
                              f'وصلك استدعاء من {name}: مريض في حالة عاجلة يحتاج دم من فصيلتك، '
                              'وتبرعك اليوم ممكن يكون الفرق بين الخطر والأمان.',
                              f'وصلك استدعاء من {name} 🩸 مريض يحتاج فصيلتك. ادخل قطرة حياة ووافق على الاستدعاء.')
    else:
        title, intro, text = ('وصلك استدعاء للتبرع بالدم 🩸',
                              f'وصلك استدعاء من {name}: نحتاج متبرعين من فصيلتك عشان يكون الدم جاهز لأي مريض يحتاجه. '
                              'دقائق من وقتك تصنع فرق كبير في حياة غيرك.',
                              f'وصلك استدعاء من {name} 🩸 احجز موعد تبرعك من قطرة حياة.')
    html = messaging.email_html(title, intro, [('مكان التبرع', name)], button=('أوافق وأحجز موعد', messaging.SITE_URL),
                                note='اخترناك لأنك من أقرب المتبرعين وفصيلتك مناسبة. لو ما تقدر الحين ولا يهمك، شكرًا لأنك معنا 🤍')
    send_to_donors(list(best.national_id), 'جاك استدعاء للتبرع بالدم 🩸 | قطرة حياة', text, html)
    return list(best.national_id)


def send_to_donors(ids, subject, text, html=None):
    """Send an email to donors (when SMTP is configured)."""
    if not ids or not messaging.EMAIL_ON:
        return
    people = query(f"SELECT email, phone FROM `user` WHERE national_id IN ({','.join(['%s'] * len(ids))})", tuple(ids))
    messaging.notify(people, subject, text, html)


def stock_gap(bank_id):
    """Shortage per blood type = target level - (in stock + booked donations)."""
    stock, levels = bank_stock(bank_id), models.stock_levels(bank_id)
    booked = {r['blood_type']: int(r['n']) for r in query(
        """SELECT d.blood_type, COUNT(*) AS n FROM appointment a JOIN donor d ON d.national_id = a.donor_id
           WHERE a.bank_id = %s AND a.status = 'waiting' AND a.appt_date >= CURDATE() GROUP BY d.blood_type""", (bank_id,))}
    return {t: {'units': stock.get(t, 0), 'target': levels[t][0], 'safety': levels[t][1], 'booked': booked.get(t, 0),
                'gap': max(0, levels[t][0] - stock.get(t, 0) - booked.get(t, 0))} for t in TYPES}, stock


# ---------------------------- Restock calls ----------------------------
def active_call(bank_id, t):
    r = query("SELECT * FROM restock_call WHERE bank_id = %s AND blood_type = %s AND status = 'active' ORDER BY call_id DESC LIMIT 1", (bank_id, t))
    return r[0] if r else None


def call_accepted(call_id):
    """Number of donors who accepted a restock call (all waves)."""
    return int(query("""SELECT COUNT(*) AS n FROM notification n JOIN receives_notif rn ON rn.notification_id = n.notification_id
                        WHERE n.call_id = %s AND rn.response = 'accepted'""", (call_id,))[0]['n'])


def send_wave(bank_id, call):
    """Send the next wave to the 10 nearest donors not yet called."""
    name = bank_name(bank_id)
    contacted = {r['donor_id'] for r in query("""SELECT rn.donor_id FROM notification n JOIN receives_notif rn ON rn.notification_id = n.notification_id
                                                 WHERE n.call_id = %s""", (call['call_id'],))}
    pool = eligible_donors()
    pool = pool[~pool.national_id.isin(contacted)]
    got = notify_donors(bank_id, call['blood_type'], RESTOCK_MSG.format(t=call['blood_type'], bank=name), pool=pool, call_id=call['call_id'])
    # Record the attempt time even if no donors were found
    execute('UPDATE restock_call SET waves = waves + %s, last_wave_at = NOW() WHERE call_id = %s', (1 if got else 0, call['call_id']))
    return got


def start_call(bank_id, t, source='manual'):
    """Open a restock call for a blood type and send the first wave."""
    gaps, _ = stock_gap(bank_id)
    cid = execute('INSERT INTO restock_call (bank_id, blood_type, needed, source) VALUES (%s, %s, %s, %s)',
                  (bank_id, t, max(1, min(255, gaps[t]['gap'])), source))
    call = query('SELECT * FROM restock_call WHERE call_id = %s', (cid,))[0]
    return call, send_wave(bank_id, call)


def watch_stock(bank_id):
    """Auto-open restock calls on real shortages, close covered calls and expand stalled ones."""
    stock, levels = bank_stock(bank_id), models.stock_levels(bank_id)
    gaps = None
    for t in TYPES:
        danger = stock.get(t, 0) < levels[t][1]
        call = active_call(bank_id, t)
        if not call:
            if danger:
                start_call(bank_id, t, 'auto')
            continue
        gaps = gaps or stock_gap(bank_id)[0]
        # Close the call once the gap is covered
        if call_accepted(call['call_id']) >= call['needed'] or gaps[t]['gap'] == 0:
            execute("UPDATE restock_call SET status = 'covered' WHERE call_id = %s", (call['call_id'],))
        elif danger and (call['last_wave_at'] or call['created_at']) <= datetime.now() - timedelta(hours=EXPAND_HOURS):
            send_wave(bank_id, call)


def watch_all():
    """Run watch_stock for banks with an active call or a type below safety level."""
    stock = {}
    for r in query("""SELECT bank_id, blood_type, COUNT(*) AS n FROM blood_unit
                      WHERE status IN ('available', 'reserved') AND expiry_date >= CURDATE() GROUP BY bank_id, blood_type"""):
        stock.setdefault(r['bank_id'], {})[r['blood_type']] = int(r['n'])
    active = {r['bank_id'] for r in query("SELECT DISTINCT bank_id FROM restock_call WHERE status = 'active'")}
    # Skip banks that have not started using the system
    for bid in stock.keys() | active:
        levels = models.stock_levels(bid)
        if bid in active or any(stock.get(bid, {}).get(t, 0) < levels[t][1] for t in TYPES):
            try:
                watch_stock(bid)
            except Exception as e:
                print(f'[watch] {bid}: {e}')


# ---------------------------- Blood bank ----------------------------
@app.get('/api/banks/<bank_id>/inventory')
def inventory(bank_id):
    rows = {r['blood_type']: r for r in query(
        """SELECT blood_type, COUNT(*) AS units, SUM(status = 'reserved') AS reserved, MAX(donation_date) AS last_supply
           FROM blood_unit WHERE bank_id = %s AND status IN ('available', 'reserved') AND expiry_date >= CURDATE()
           GROUP BY blood_type""", (bank_id,))}
    # Target and safety levels scaled by bank size
    levels = models.stock_levels(bank_id)
    out = [{
        'type': t,
        'units': int(rows[t]['units']) if t in rows else 0,
        'reserved': int(rows[t]['reserved'] or 0) if t in rows else 0,
        'target': levels[t][0],
        'safety': levels[t][1],
        'lastSupply': str(rows[t]['last_supply']) if t in rows else None,
    } for t in TYPES]
    # Units expiring within 7 days
    exp = {}
    for u in query("""SELECT unit_id, blood_type, donation_date, expiry_date, DATEDIFF(expiry_date, CURDATE()) AS days
                       FROM blood_unit WHERE bank_id = %s AND status = 'available'
                         AND expiry_date BETWEEN CURDATE() AND CURDATE() + INTERVAL 7 DAY ORDER BY expiry_date, unit_id""", (bank_id,)):
        exp.setdefault(u['blood_type'], []).append({'id': u['unit_id'], 'donated': str(u['donation_date']), 'expiry': str(u['expiry_date']), 'days': int(u['days'])})
    expiring = sorted(({'type': t, 'units': len(us), 'days': us[0]['days'], 'ids': us} for t, us in exp.items()), key=lambda x: x['days'])
    # Restock outreach per blood type (last 7 days)
    gaps, _ = stock_gap(bank_id)
    calls = {}
    for r in query("""SELECT n.message, rn.response FROM notification n JOIN receives_notif rn ON rn.notification_id = n.notification_id
                       WHERE n.bank_id = %s AND n.created_at >= NOW() - INTERVAL 7 DAY""", (bank_id,)):
        m = re.search(r'فصيلة (\S+)', r['message'])
        if m:
            c = calls.setdefault(m.group(1), [0, 0])
            c[0] += 1
            c[1] += r['response'] == 'accepted'
    for x in out:
        g = gaps[x['type']]
        x['gap'], x['booked'] = g['gap'], g['booked']
        x['contacted'], x['accepted'] = calls.get(x['type'], [0, 0])
    return jsonify(inventory=out, expiring=expiring)


@app.post('/api/banks/<bank_id>/units')
def add_units(bank_id):
    body = request.get_json(force=True)
    d = date.fromisoformat(body['date'])
    rows = [(body['type'], d, d + timedelta(days=SHELF_LIFE_DAYS), bank_id)] * int(body['count'])
    execute("INSERT INTO blood_unit (blood_type, donation_date, expiry_date, status, bank_id) VALUES (%s, %s, %s, 'available', %s)", rows, many=True)
    fill_pending(bank_id)  # Fill pending requests
    return jsonify(ok=True)


def units_by_request(bank_id, cur=None):
    """Map reserved units to requests (earliest expiry first, same type before compatible)."""
    run = (lambda sql, args: (cur.execute(sql, args), cur.fetchall())[1]) if cur else query
    pool = {}
    for u in run("""SELECT unit_id, blood_type, expiry_date FROM blood_unit WHERE bank_id = %s AND status = 'reserved'
                    ORDER BY expiry_date, unit_id""", (bank_id,)):
        pool.setdefault(u['blood_type'], []).append({'id': u['unit_id'], 'type': u['blood_type'], 'expiry': str(u['expiry_date'])})
    reqs = run("""SELECT request_id, blood_type, units_requested FROM blood_request
                  WHERE bank_id = %s AND status IN ('reserved', 'preparing') ORDER BY request_date, request_id""", (bank_id,))
    out = {r['request_id']: [] for r in reqs}
    for same in (True, False):
        for r in reqs:
            for x in [r['blood_type']] if same else sorted(COMPATIBLE[r['blood_type']], key=lambda x: x == 'O-'):
                need = r['units_requested'] - len(out[r['request_id']])
                us = pool.get(x, [])
                out[r['request_id']] += us[:need]
                pool[x] = us[need:]
    return out


@app.get('/api/banks/<bank_id>/requests')
def bank_requests(bank_id):
    units, levels = live_stock(bank_id), models.stock_levels(bank_id)
    # Actionable requests first, then newest
    # Include requests this bank called donors for
    rows = query(
        """SELECT r.request_id, r.blood_type, r.units_requested, r.priority, r.request_date, r.status, h.name AS hospital,
                  (r.bank_id = %s) AS mine
           FROM blood_request r
           JOIN hospital_staff s ON s.national_id = r.staff_id
           JOIN hospital h ON h.license_no = s.license_no
           WHERE (r.bank_id = %s AND r.status NOT IN ('sent', 'searching', 'donor_call')) OR r.request_id IN %s
              OR EXISTS (SELECT 1 FROM notification n WHERE n.bank_id = %s AND n.message LIKE CONCAT('%%(طلب REQ-', r.request_id, ')%%'))
           ORDER BY r.status IN ('sent', 'searching', 'donor_call', 'reserved', 'preparing', 'on_the_way') DESC, r.request_date DESC
           LIMIT 60""", (bank_id, bank_id, pending_for(bank_id) or [0], bank_id))
    unit_ids = units_by_request(bank_id)
    # Matched donors and their responses
    donors = {}
    ids = [r['request_id'] for r in rows]
    if ids:
        for m in query(f"""SELECT m.request_id, m.donor_id, u.full_name, d.blood_type, m.match_score, m.distance_km,
                                  (SELECT rn.response FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
                                   WHERE rn.donor_id = m.donor_id AND n.bank_id = %s AND n.message LIKE CONCAT('%%(طلب REQ-', m.request_id, ')%%')
                                   ORDER BY n.notification_id DESC LIMIT 1) AS response
                           FROM matches m JOIN donor d ON d.national_id = m.donor_id JOIN `user` u ON u.national_id = m.donor_id
                           WHERE m.request_id IN ({','.join(['%s'] * len(ids))})
                             AND EXISTS (SELECT 1 FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
                                         WHERE rn.donor_id = m.donor_id AND n.bank_id = %s AND n.message LIKE CONCAT('%%(طلب REQ-', m.request_id, ')%%'))
                           ORDER BY m.match_score DESC""", (bank_id, *ids, bank_id)):
            donors.setdefault(m['request_id'], []).append({
                'name': m['full_name'], 'type': m['blood_type'], 'score': float(m['match_score']),
                'km': float(m['distance_km']), 'response': m['response'] or 'no_response'})
    return jsonify([{
        'id': f"REQ-{r['request_id']}",
        'hospital': {'ar': r['hospital'], 'en': r['hospital']},
        'type': r['blood_type'],
        'units': r['units_requested'],
        'urgency': PRIORITY[r['priority']],
        'date': r['request_date'].strftime('%Y-%m-%d'),
        'time': r['request_date'].strftime('%H:%M'),
        'status': REQ_STATUS[r['status']],
        # Would issuing this request drop stock below the safety level?
        'belowSafety': r['status'] in ('sent', 'searching', 'donor_call')
                       and units.get(r['blood_type'], 0) - r['units_requested'] < levels[r['blood_type']][1],
        'enough': units.get(r['blood_type'], 0) >= r['units_requested'],
        'available': units.get(r['blood_type'], 0),
        'otherBank': not r['mine'] and r['status'] not in PENDING,
        'compatibleTypes': COMPATIBLE[r['blood_type']],
        'callCount': CALL_SIZE,
        'donors': donors.get(r['request_id'], []),
        'unitIds': unit_ids.get(r['request_id'], []),
    } for r in rows])


@app.post('/api/banks/<bank_id>/requests/<int:req_id>/call-donors')
def call_donors(bank_id, req_id):
    """Call the 10 nearest compatible donors for a hospital request (one wave per bank)."""
    r = query('SELECT blood_type, units_requested, status, bank_id FROM blood_request WHERE request_id = %s', (req_id,))
    if not r or not (req_id in pending_for(bank_id) or (r[0]['bank_id'] == bank_id and r[0]['status'] in CALL_ACTIVE)):
        raise Conflict('invalid')
    if query("SELECT 1 FROM notification WHERE bank_id = %s AND message LIKE %s", (bank_id, f'%(طلب REQ-{req_id})%')):
        raise Conflict('alreadyCalled')
    already = {m['donor_id'] for m in query('SELECT donor_id FROM matches WHERE request_id = %s', (req_id,))}
    pool = eligible_donors()
    pool = pool[~pool.national_id.isin(already)]
    name = bank_name(bank_id)
    got = notify_donors(bank_id, r[0]['blood_type'], PATIENT_MSG.format(t=r[0]['blood_type'], rid=req_id, bank=name),
                        request_id=req_id, pool=pool)
    if got and r[0]['status'] in ('sent', 'searching'):
        execute("UPDATE blood_request SET status = 'donor_call' WHERE request_id = %s", (req_id,))
    return jsonify(called=len(got))


@app.post('/api/banks/<bank_id>/restock-call')
def restock_call(bank_id):
    """Staff-triggered restock call; returns the active call if one already exists."""
    t = request.get_json(force=True)['type']
    call = active_call(bank_id, t)
    if call:
        return jsonify(called=0, reason='active', callId=call['call_id'])
    call, got = start_call(bank_id, t, 'manual')
    # Explain why no donors were reached
    recent = False
    if not got:
        bank = query('SELECT latitude, longitude FROM blood_bank WHERE bank_id = %s', (bank_id,))[0]
        recent = not match_donors(eligible_donors(skip_recent=False), bank['latitude'], bank['longitude'], t, 1).empty
    return jsonify(called=len(got), reason='recent' if recent else None, callId=call['call_id'])


def call_info(c, now=None):
    """Restock call summary for the UI."""
    now = now or datetime.now()
    nxt = None
    if c['status'] == 'active':
        nxt = (c['last_wave_at'] or c['created_at']) + timedelta(hours=EXPAND_HOURS)
    return {'callId': c['call_id'], 'type': c['blood_type'], 'source': c['source'], 'status': c['status'], 'needed': c['needed'],
            'accepted': call_accepted(c['call_id']), 'waves': c['waves'], 'at': c['created_at'].isoformat(),
            'nextWaveAt': nxt.isoformat() if nxt else None}


@app.get('/api/banks/<bank_id>/restock-calls')
def restock_calls(bank_id):
    """Restock call history with notified donors and responses."""
    bank = query('SELECT latitude, longitude FROM blood_bank WHERE bank_id = %s', (bank_id,))[0]
    where, args = ['bank_id = %s'], [bank_id]
    if request.args.get('call'):
        where.append('call_id = %s'); args.append(int(request.args['call']))
    elif request.args.get('type'):
        where.append('blood_type = %s'); args.append(request.args['type'])
    limit = 1 if len(where) > 1 else int(request.args.get('limit', 100))
    heads = query(f"SELECT * FROM restock_call WHERE {' AND '.join(where)} ORDER BY status = 'active' DESC, call_id DESC LIMIT %s",
                  (*args, limit))
    calls = {c['call_id']: {**call_info(c), 'kind': 'stock', 'id': c['call_id'], 'donors': []} for c in heads}
    waves = {}
    for r in notified_donors(bank, 'n.call_id IN ({})', tuple(calls)):
        c = calls[r.pop('call_id')]
        wave = waves.setdefault(c['id'], {})
        r['wave'] = wave.setdefault(r.pop('notification_id'), len(wave) + 1)
        c['donors'].append(r)
    out = list(calls.values())
    if request.args.get('all') and len(where) == 1:
        notes = query("""SELECT n.notification_id, n.created_at, r.request_id, r.blood_type, r.units_requested, r.priority, h.name AS hospital
                         FROM notification n
                         JOIN blood_request r ON n.message LIKE CONCAT('%%(طلب REQ-', r.request_id, ')%%')
                         JOIN patient p ON p.patient_id = r.patient_id JOIN hospital h ON h.license_no = p.license_no
                         WHERE n.bank_id = %s AND n.call_id IS NULL ORDER BY n.notification_id DESC LIMIT %s""", (bank_id, limit))
        reqs = {n['notification_id']: {'kind': 'request', 'id': f"n{n['notification_id']}", 'requestId': f"REQ-{n['request_id']}",
                                       'type': n['blood_type'], 'units': n['units_requested'], 'urgency': PRIORITY[n['priority']],
                                       'hospital': n['hospital'], 'at': n['created_at'].isoformat(), 'donors': []} for n in notes}
        for r in notified_donors(bank, 'n.notification_id IN ({})', tuple(reqs)):
            r.pop('call_id')
            reqs[r.pop('notification_id')]['donors'].append({**r, 'wave': 1})
        # Active calls first, then newest
        out = sorted(out + list(reqs.values()), key=lambda c: (c.get('status') == 'active', c['at']), reverse=True)
    return jsonify(out)


def notified_donors(bank, where, ids):
    """Donors notified for a call, with distance, response and booking."""
    if not ids:
        return []
    rows = query(f"""SELECT n.call_id, n.notification_id, n.created_at, rn.response, u.full_name, d.blood_type, d.latitude, d.longitude,
                            (SELECT CONCAT(a.appt_date, ' ', TIME_FORMAT(a.appt_time, '%%H:%%i'), ' ', a.status) FROM appointment a
                             WHERE a.donor_id = d.national_id AND a.bank_id = n.bank_id AND a.appt_date >= DATE(n.created_at)
                             ORDER BY a.appt_date, a.appt_time LIMIT 1) AS appt
                     FROM notification n JOIN receives_notif rn ON rn.notification_id = n.notification_id
                     JOIN donor d ON d.national_id = rn.donor_id JOIN `user` u ON u.national_id = d.national_id
                     WHERE {where.format(','.join(['%s'] * len(ids)))} ORDER BY n.notification_id, u.full_name""", ids)
    out = []
    for r in rows:
        appt = r['appt'].split(' ') if r['appt'] else None
        out.append({'call_id': r['call_id'], 'notification_id': r['notification_id'], 'name': r['full_name'], 'type': r['blood_type'],
                    'sentAt': r['created_at'].isoformat(),
                    'km': round(float(haversine_km(float(r['latitude']), float(r['longitude']), float(bank['latitude']), float(bank['longitude']))), 1),
                    'response': r['response'] or 'no_response',
                    'appt': {'date': appt[0], 'time': appt[1], 'status': appt[2]} if appt else None})
    return out


def reserve_units(bank_id, req_id, compatible=False):
    """Reserve units for a request (earliest expiry first); compatible types allowed for very urgent requests."""
    con = db()
    con.autocommit(False)
    try:
        with con.cursor() as cur:
            cur.execute("SELECT blood_type, units_requested, status FROM blood_request WHERE request_id = %s FOR UPDATE", (req_id,))
            r = cur.fetchone()
            if not r or r['status'] not in PENDING:
                con.rollback()
                return False
            types = COMPATIBLE[r['blood_type']] if compatible else [r['blood_type']]
            cur.execute(f"""SELECT unit_id FROM blood_unit
                            WHERE bank_id = %s AND blood_type IN ({','.join(['%s'] * len(types))}) AND status = 'available' AND expiry_date >= CURDATE()
                            ORDER BY blood_type = %s DESC, blood_type = 'O-', expiry_date, unit_id LIMIT %s FOR UPDATE""",
                        (bank_id, *types, r['blood_type'], r['units_requested']))
            ids = [u['unit_id'] for u in cur.fetchall()]
            if len(ids) < r['units_requested']:
                con.rollback()
                return False
            cur.executemany("UPDATE blood_unit SET status = 'reserved' WHERE unit_id = %s", [(i,) for i in ids])
            cur.execute("UPDATE blood_request SET status = 'reserved', bank_id = %s WHERE request_id = %s", (bank_id, req_id))
        con.commit()
        return True
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()


def pending_for(bank_id):
    """Pending requests where this bank is among the 3 nearest (very urgent first, then oldest)."""
    rows = query("""SELECT r.request_id, r.priority, h.latitude, h.longitude FROM blood_request r
                    JOIN patient p ON p.patient_id = r.patient_id JOIN hospital h ON h.license_no = p.license_no
                    WHERE r.status IN ('sent', 'searching', 'donor_call') ORDER BY r.priority = 'very_urgent' DESC, r.request_date""")
    if not rows:
        return []
    banks = all_banks()
    return [r['request_id'] for r in rows
            if bank_id in nearest_banks(banks, r['latitude'], r['longitude']).head(HELP_BANKS).bank_id.values]


def fill_pending(bank_id):
    """Auto-reserve pending requests once stock is sufficient."""
    very = {r['request_id'] for r in query("SELECT request_id FROM blood_request WHERE status IN ('sent', 'searching', 'donor_call') AND priority = 'very_urgent'")}
    return [rid for rid in pending_for(bank_id) if reserve_units(bank_id, rid) or (rid in very and reserve_units(bank_id, rid, compatible=True))]


NEXT_STEP = {'reserved': 'preparing', 'preparing': 'on_the_way'}


@app.post('/api/banks/<bank_id>/requests/<int:req_id>/advance')
def advance_request(bank_id, req_id):
    con = db()
    con.autocommit(False)
    try:
        with con.cursor() as cur:
            cur.execute('SELECT blood_type, units_requested, status FROM blood_request WHERE request_id = %s AND bank_id = %s FOR UPDATE', (req_id, bank_id))
            r = cur.fetchone()
            if not r or r['status'] not in NEXT_STEP:
                raise Conflict('invalid')
            new = NEXT_STEP[r['status']]
            if new == 'on_the_way':
                # Reserved units leave the bank
                ids = [u['id'] for u in units_by_request(bank_id, cur).get(req_id, [])]
                if ids:
                    cur.execute(f"UPDATE blood_unit SET status = 'issued' WHERE unit_id IN ({','.join(['%s'] * len(ids))})", tuple(ids))
            cur.execute('UPDATE blood_request SET status = %s WHERE request_id = %s', (new, req_id))
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.close()
    if new == 'on_the_way':
        watch_stock(bank_id)  # Auto restock call if below safety level
    return jsonify(status=REQ_STATUS[new])


@app.get('/api/banks/<bank_id>/appointments')
def appointments(bank_id):
    base = """SELECT a.appointment_id, a.appt_date, a.appt_time, a.status, u.full_name, d.blood_type
              FROM appointment a JOIN donor d ON d.national_id = a.donor_id JOIN `user` u ON u.national_id = a.donor_id
              WHERE a.bank_id = %s AND """
    today = [{'id': r['appointment_id'], 'name': r['full_name'], 'time': hhmm(r['appt_time']), 'type': r['blood_type'], 'status': APPT_TO_SITE[r['status']]}
             for r in query(base + 'a.appt_date = CURDATE() ORDER BY a.appt_time', (bank_id,))]
    upcoming = [{'id': r['appointment_id'], 'name': r['full_name'], 'date': str(r['appt_date']), 'time': hhmm(r['appt_time']), 'type': r['blood_type']}
                for r in query(base + "a.appt_date > CURDATE() AND a.status = 'waiting' ORDER BY a.appt_date, a.appt_time LIMIT 30", (bank_id,))]
    return jsonify(today=today, upcoming=upcoming)


@app.patch('/api/appointments/<int:appt_id>')
def set_appointment(appt_id):
    status = request.get_json(force=True).get('status')
    execute('UPDATE appointment SET status = %s WHERE appointment_id = %s', (APPT_TO_DB[status], appt_id))
    if status == 'donated':
        # Donation completed: add unit, update donor's last donation and points
        a = query('SELECT a.bank_id, a.donor_id, d.blood_type FROM appointment a JOIN donor d ON d.national_id = a.donor_id WHERE a.appointment_id = %s', (appt_id,))[0]
        today = date.today()
        execute("INSERT INTO blood_unit (blood_type, donation_date, expiry_date, status, bank_id, donor_id) VALUES (%s, %s, %s, 'available', %s, %s)",
                (a['blood_type'], today, today + timedelta(days=SHELF_LIFE_DAYS), a['bank_id'], a['donor_id']))
        execute('UPDATE donor SET last_donation_date = %s, points = points + 50 WHERE national_id = %s', (today, a['donor_id']))
        fill_pending(a['bank_id'])
    return jsonify(ok=True)


@app.get('/api/banks/<bank_id>/forecast')
def forecast(bank_id):
    stock = live_stock(bank_id)
    f = models.forecast(bank_id, stock)

    # Persist predictions in shortage_prediction (one row per type per day)
    types = [s['type'] for s in f['shortage']]
    execute("DELETE FROM shortage_prediction WHERE bank_id = %s AND DATE(created_at) = CURDATE()"
            + (f" AND blood_type NOT IN ({','.join(['%s'] * len(types))})" if types else ''), (bank_id, *types))
    today = {r['blood_type']: r['prediction_id'] for r in query(
        'SELECT prediction_id, blood_type FROM shortage_prediction WHERE bank_id = %s AND DATE(created_at) = CURDATE()', (bank_id,))}
    for s in f['shortage']:
        vals = (date.today() + timedelta(days=s['days']), s['confidence'])
        if s['type'] in today:
            execute('UPDATE shortage_prediction SET predicted_shortage_date = %s, confidence_percentage = %s WHERE prediction_id = %s', (*vals, today[s['type']]))
        else:
            execute('INSERT INTO shortage_prediction (predicted_shortage_date, confidence_percentage, blood_type, bank_id) VALUES (%s, %s, %s, %s)', (*vals, s['type'], bank_id))

    now = datetime.now()
    for s in f['shortage']:
        days = sorted({r['d'] for r in query("""SELECT DATE(created_at) AS d FROM shortage_prediction WHERE bank_id = %s AND blood_type = %s
                                                 AND created_at >= CURDATE() - INTERVAL 30 DAY""", (bank_id, s['type']))}, reverse=True)
        first = days[0] if days else date.today()
        for d in days[1:]:
            if (first - d).days != 1:
                break
            first = d
        since = query("""SELECT MIN(created_at) AS t FROM shortage_prediction WHERE bank_id = %s AND blood_type = %s AND DATE(created_at) = %s""",
                      (bank_id, s['type'], first))[0]['t'] or now
        c = query("""SELECT * FROM restock_call WHERE bank_id = %s AND blood_type = %s AND (status = 'active' OR created_at >= %s)
                     ORDER BY call_id DESC LIMIT 1""", (bank_id, s['type'], since))
        s['since'] = since.isoformat()
        s['call'] = call_info(c[0], now) if c else None
        s['remind'] = not c and now - since >= timedelta(hours=REMIND_HOURS)

    return jsonify(asOf=f['asOf'], remindHours=REMIND_HOURS,
                   week={'shortage': f['shortage'], 'demand': f['week']},
                   month={'shortage': f['shortage'], 'demand': f['month']})


# ---------------------------- Hospital ----------------------------
NEAR_RADIUS_KM = 50  # Search radius for banks
HELP_BANKS = 3  # Number of banks a pending request is routed to
PENDING = ('sent', 'searching', 'donor_call')
CALL_ACTIVE = ('reserved', 'preparing', 'on_the_way')


@app.get('/api/hospitals/<hid>/requests')
def hospital_requests(hid):
    rows = query(
        """SELECT r.request_id, r.blood_type, r.units_requested, r.priority, r.request_date, r.status, r.bank_id,
                  b.name AS bank_name, p.full_name, p.medical_record_no, t.transfused_at,
                  EXISTS (SELECT 1 FROM notification n WHERE n.message LIKE CONCAT('%%(طلب REQ-', r.request_id, ')%%')
                          AND n.created_at <= r.request_date + INTERVAL 10 SECOND) AS donor_call
           FROM blood_request r
           JOIN patient p ON p.patient_id = r.patient_id
           LEFT JOIN blood_bank b ON b.bank_id = r.bank_id
           LEFT JOIN (SELECT patient_id, MAX(transfused_at) AS transfused_at FROM transfusion GROUP BY patient_id) t
                  ON t.patient_id = r.patient_id AND r.status = 'transfused'
           WHERE p.license_no = %s ORDER BY r.request_date DESC LIMIT 120""", (hid,))
    return jsonify([{
        'id': f"REQ-{r['request_id']}",
        'patient': r['full_name'],
        'mrn': r['medical_record_no'],
        'type': r['blood_type'],
        'units': r['units_requested'],
        'urgency': PRIORITY[r['priority']],
        'status': REQ_STATUS[r['status']],
        'donorCall': bool(r['donor_call']) or r['status'] == 'donor_call',
        'createdAt': r['request_date'].isoformat(),
        'date': r['request_date'].strftime('%Y-%m-%d'),
        'bank': None if r['status'] in PENDING else r['bank_id'],
        'bankName': None if r['status'] in PENDING else r['bank_name'],
        'transfusedAt': r['transfused_at'].isoformat() if r['transfused_at'] else None,
    } for r in rows])


def all_banks():
    return pd.DataFrame(query('SELECT bank_id, name, latitude, longitude FROM blood_bank'))


def nearest_banks(banks, lat, lng):
    """Banks sorted by distance (Haversine)."""
    banks = banks.copy()
    banks['km'] = haversine_km(banks.latitude.astype(float), banks.longitude.astype(float), float(lat), float(lng))
    return banks.sort_values('km')


def pick_bank(near, t, units, very_urgent):
    """Choose a bank: stays above safety level > has enough > compatible types (very urgent only)."""
    if near.empty:
        return None, False
    stock = {}
    for r in query(f"""SELECT bank_id, blood_type, COUNT(*) AS n FROM blood_unit
                       WHERE bank_id IN ({','.join(['%s'] * len(near))}) AND status = 'available' AND expiry_date >= CURDATE()
                       GROUP BY bank_id, blood_type""", tuple(near.bank_id)):
        stock.setdefault(r['bank_id'], {})[r['blood_type']] = int(r['n'])
    has = lambda b, x: stock.get(b, {}).get(x, 0)
    for b in near.bank_id:
        if has(b, t) - units >= models.stock_levels(b)[t][1]:
            return b, False
    for b in near.bank_id:
        if has(b, t) >= units:
            return b, False
    if very_urgent:
        for b in near.bank_id:
            if sum(has(b, x) for x in COMPATIBLE[t]) >= units:
                return b, True
    return None, False


@app.post('/api/hospitals/<hid>/requests')
def new_request(hid):
    """Create a blood request; auto-reserve from the best bank or route to the 3 nearest."""
    body = request.get_json(force=True)
    t, units, very = body['type'], int(body['units']), body['urgency'] == 'veryUrgent'
    h = query('SELECT latitude, longitude FROM hospital WHERE license_no = %s', (hid,))[0]
    banks = nearest_banks(all_banks(), h['latitude'], h['longitude'])
    help_banks = banks.head(HELP_BANKS)
    bank_id, compatible = pick_bank(banks[banks.km <= NEAR_RADIUS_KM], t, units, very)
    staff = query('SELECT national_id FROM hospital_staff WHERE license_no = %s LIMIT 1', (hid,))[0]['national_id']
    # Same file number in the same hospital = same patient
    p = query('SELECT patient_id FROM patient WHERE license_no = %s AND medical_record_no = %s', (hid, body['mrn']))
    pid = p[0]['patient_id'] if p else execute(
        'INSERT INTO patient (full_name, blood_type, medical_record_no, license_no) VALUES (%s, %s, %s, %s)', (body['patient'], t, body['mrn'], hid))
    rid = execute("INSERT INTO blood_request (blood_type, units_requested, priority, status, staff_id, bank_id, patient_id) VALUES (%s, %s, %s, 'sent', %s, %s, %s)",
                  (t, units, 'very_urgent' if very else 'urgent', staff, bank_id or help_banks.bank_id.iloc[0], pid))
    reserved = bool(bank_id) and reserve_units(bank_id, rid, compatible)
    got = []
    chosen = banks[banks.bank_id == bank_id].iloc[0] if reserved else None
    return jsonify(id=f'REQ-{rid}', status='reserved' if reserved else 'donorCall' if got else 'sent',
                   bank=bank_id if reserved else None, bankName=chosen['name'] if reserved else None,
                   km=round(float(chosen['km']), 1) if reserved else None, compatible=reserved and compatible,
                   helpBanks=[] if reserved else list(help_banks.name), donorCall=bool(got), called=len(got))


def hospital_step(hid, req_id, frm, to):
    r = query("""SELECT r.request_id, r.blood_type, r.units_requested, r.bank_id, r.patient_id, r.status FROM blood_request r
                 JOIN patient p ON p.patient_id = r.patient_id WHERE r.request_id = %s AND p.license_no = %s""", (req_id, hid))
    if not r or r[0]['status'] != frm:
        raise Conflict('invalid')
    execute('UPDATE blood_request SET status = %s WHERE request_id = %s', (to, req_id))
    return r[0]


@app.post('/api/hospitals/<hid>/requests/<int:req_id>/received')
def request_received(hid, req_id):
    hospital_step(hid, req_id, 'on_the_way', 'received')
    return jsonify(status='received')


@app.post('/api/hospitals/<hid>/requests/<int:req_id>/transfused')
def request_transfused(hid, req_id):
    """Record a transfusion and link the issued units."""
    r = hospital_step(hid, req_id, 'received', 'transfused')
    tid = execute('INSERT INTO transfusion (patient_id) VALUES (%s)', (r['patient_id'],))
    execute("""UPDATE blood_unit SET transfusion_id = %s WHERE bank_id = %s AND blood_type = %s AND status = 'issued'
               AND transfusion_id IS NULL ORDER BY expiry_date LIMIT %s""", (tid, r['bank_id'], r['blood_type'], r['units_requested']))
    return jsonify(status='transfused', transfusedAt=date.today().isoformat())


# ---------------------------- Donor ----------------------------
def banks_near(lat, lng, limit=5, ids=None):
    rows = pd.DataFrame(query('SELECT bank_id, name, latitude, longitude FROM blood_bank'))
    if ids:
        rows = rows[rows.bank_id.isin(ids)]
    rows['km'] = haversine_km(rows.latitude.astype(float), rows.longitude.astype(float), float(lat), float(lng))
    return [{'id': r.bank_id, 'ar': r.name, 'en': r.name, 'lat': float(r.latitude), 'lng': float(r.longitude)}
            for r in rows.sort_values('km').head(limit).itertuples()]


@app.post('/api/donors/register')
def register():
    b = request.get_json(force=True)
    if query('SELECT 1 FROM `user` WHERE national_id = %s OR email = %s', (b['id'], b['email'])):
        raise Conflict('exists')
    pw = bcrypt.hashpw(b['password'].encode(), bcrypt.gensalt(12)).decode().replace('$2b$', '$2y$', 1)
    execute("INSERT INTO `user` (national_id, full_name, email, password_hash, phone, user_type) VALUES (%s, %s, %s, %s, %s, 'donor')",
            (b['id'], b['name'], b['email'], pw, b['phone']))
    execute('INSERT INTO donor (national_id, gender, date_of_birth, blood_type, latitude, longitude) VALUES (%s, %s, %s, %s, %s, %s)',
            (b['id'], b['gender'], b['dob'], b['bloodType'], b.get('lat'), b.get('lng')))
    return jsonify(id=b['id'], name=b['name'], role='donor')


# MOH rules: 8 weeks between donations, max 5 per year
MAX_PER_YEAR = 5


def donor_eligibility(nid):
    """Returns (eligible, next eligible date)."""
    e = query("""SELECT eligibility_status, next_eligible_date FROM donor_eligibility WHERE national_id = %s""", (nid,))[0]
    year = [r['appt_date'] for r in query("""SELECT appt_date FROM appointment WHERE donor_id = %s AND status = 'donated'
                                              AND appt_date > CURDATE() - INTERVAL 365 DAY ORDER BY appt_date""", (nid,))]
    nxt = e['next_eligible_date'] if e['eligibility_status'] != 'eligible' else None
    if len(year) >= MAX_PER_YEAR:  # Annual limit reached
        cap = year[-MAX_PER_YEAR] + timedelta(days=365)
        nxt = max(nxt, cap) if nxt else cap
    return nxt is None or nxt <= date.today(), nxt


@app.get('/api/donors/<nid>')
def donor_profile(nid):
    r = query("""SELECT u.full_name, u.email, u.phone, d.gender, d.date_of_birth, d.blood_type, d.points, d.latitude, d.longitude,
                        e.last_donation_date, e.next_eligible_date, e.eligibility_status
                 FROM donor d JOIN `user` u ON u.national_id = d.national_id JOIN donor_eligibility e ON e.national_id = d.national_id
                 WHERE d.national_id = %s""", (nid,))[0]
    ok, nxt = donor_eligibility(nid)
    return jsonify(id=nid, name=r['full_name'], email=r['email'], phone=r['phone'], gender=r['gender'], dob=str(r['date_of_birth']),
                   bloodType=r['blood_type'], points=r['points'], donations=r['points'] // 50,
                   lat=float(r['latitude']) if r['latitude'] is not None else None, lng=float(r['longitude']) if r['longitude'] is not None else None,
                   lastDonation=str(r['last_donation_date']) if r['last_donation_date'] else None,
                   eligible=ok, nextEligible=str(nxt) if nxt and not ok else None)


@app.patch('/api/donors/<nid>')
def update_donor(nid):
    b = request.get_json(force=True)
    if query('SELECT 1 FROM `user` WHERE email = %s AND national_id <> %s', (b['email'], nid)):
        raise Conflict('exists')
    execute('UPDATE `user` SET phone = %s, email = %s WHERE national_id = %s', (b['phone'], b['email'], nid))
    return jsonify(ok=True)


@app.post('/api/donors/<nid>/location')
def update_location(nid):
    """Update the donor's last known location."""
    b = request.get_json(force=True)
    execute('UPDATE donor SET latitude = %s, longitude = %s WHERE national_id = %s', (round(b['lat'], 6), round(b['lng'], 6), nid))
    return jsonify(ok=True)


@app.get('/api/donors/<nid>/urgent')
def donor_urgent(nid):
    """Urgent calls received in the last 3 days; hidden once the donor books or becomes ineligible."""
    if has_booking(nid) or not donor_eligibility(nid)[0]:
        return jsonify([])
    rows = query("""SELECT n.notification_id, n.bank_id, n.message, n.created_at, rn.response
                    FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
                    WHERE rn.donor_id = %s AND rn.response IN ('no_response', 'accepted') AND n.created_at >= NOW() - INTERVAL 3 DAY
                      AND NOT (rn.response = 'accepted' AND EXISTS (
                          SELECT 1 FROM appointment a WHERE a.donor_id = rn.donor_id
                          AND (a.status = 'waiting' AND a.appt_date >= CURDATE()
                               OR a.status = 'donated' AND a.bank_id = n.bank_id AND a.appt_date >= DATE(n.created_at))))
                    ORDER BY rn.response = 'accepted' DESC, n.created_at DESC""", (nid,))
    me = query('SELECT latitude, longitude FROM donor WHERE national_id = %s', (nid,))[0]
    out = []
    for r in rows:
        restock = r['message'].startswith('مخزون')
        req = None if restock else re.search(r'REQ-(\d+)', r['message'])
        if not restock and not req:
            continue
        if req:
            req = query('SELECT priority, status FROM blood_request WHERE request_id = %s', (req.group(1),))
            if not req or req[0]['status'] == 'cancelled':
                continue
        ids = [r['bank_id']]
        banks = {b['id']: b for b in banks_near(me['latitude'] or 24.7, me['longitude'] or 46.7, 1, ids)}
        out.append({'id': f"n{r['notification_id']}", 'notificationId': r['notification_id'], 'source': 'bank' if restock else 'hospital', 'locked': True,
                    'bankIds': ids, 'banks': [banks[i] for i in ids if i in banks], 'message': r['message'],
                    'urgency': PRIORITY[req[0]['priority']] if req else 'urgent', 'accepted': r['response'] == 'accepted'})
    return jsonify(out)


@app.post('/api/donors/<nid>/respond')
def respond(nid):
    """Record the donor's response to a call (accepted / declined)."""
    b = request.get_json(force=True)
    if b.get('response') not in ('accepted', 'declined'):
        raise Conflict('invalid')
    execute('UPDATE receives_notif SET response = %s WHERE donor_id = %s AND notification_id = %s', (b['response'], nid, b['notificationId']))
    return jsonify(ok=True)


@app.get('/api/donors/<nid>/history')
def donor_history(nid):
    rows = query("""SELECT a.appt_date, b.name FROM appointment a JOIN blood_bank b ON b.bank_id = a.bank_id
                    WHERE a.donor_id = %s AND a.status = 'donated' ORDER BY a.appt_date DESC""", (nid,))
    return jsonify([{'date': str(r['appt_date']), 'place': {'ar': r['name'], 'en': r['name']}} for r in rows])


@app.get('/api/banks/near')
def near():
    return jsonify(banks_near(request.args['lat'], request.args['lng'], int(request.args.get('limit', 5))))


SLOTS = [f'{h:02d}:{m:02d}' for h in range(8, 18) for m in (0, 30) if h != 12]


BOOKING_DAYS = 7  # Booking window


@app.get('/api/banks/<bank_id>/slots')
def slots(bank_id):
    """Available slots for the next 7 days."""
    today, cutoff = date.today(), (datetime.now() + timedelta(minutes=30)).strftime('%H:%M')
    booked = {(r['appt_date'], hhmm(r['appt_time'])) for r in query(
        """SELECT appt_date, appt_time FROM appointment WHERE bank_id = %s AND status = 'waiting'
           AND appt_date BETWEEN CURDATE() AND CURDATE() + INTERVAL %s DAY""", (bank_id, BOOKING_DAYS))}
    days = []
    for i in range(BOOKING_DAYS + 1):
        d = today + timedelta(days=i)
        times = [t for t in SLOTS if i or t > cutoff]
        if times:
            days.append({'date': str(d), 'slots': [{'time': t, 'booked': (d, t) in booked} for t in times]})
    return jsonify(days=days[:BOOKING_DAYS])


def has_booking(nid):
    return bool(query("SELECT 1 FROM appointment WHERE donor_id = %s AND status = 'waiting' AND appt_date >= CURDATE()", (nid,)))


def accepted_call_banks(nid):
    """Banks whose call the donor accepted but has not donated at yet."""
    return {r['bank_id'] for r in query(
        """SELECT n.bank_id FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
           WHERE rn.donor_id = %s AND rn.response = 'accepted' AND n.created_at >= NOW() - INTERVAL 3 DAY
             AND NOT EXISTS (SELECT 1 FROM appointment a WHERE a.donor_id = rn.donor_id AND a.status = 'donated'
                             AND a.bank_id = n.bank_id AND a.appt_date >= DATE(n.created_at))""", (nid,))}


@app.get('/api/donors/<nid>/booking')
def donor_booking(nid):
    r = query("""SELECT a.bank_id, a.appt_date, a.appt_time, b.name FROM appointment a JOIN blood_bank b ON b.bank_id = a.bank_id
                 WHERE a.donor_id = %s AND a.status = 'waiting' AND a.appt_date >= CURDATE() ORDER BY a.appt_date LIMIT 1""", (nid,))
    if not r:
        return jsonify(None)
    r = r[0]
    return jsonify(bankId=r['bank_id'], bankName=r['name'], date=str(r['appt_date']),
                   slot=hhmm(r['appt_time']))


@app.post('/api/donors/<nid>/booking')
def book(nid):
    b = request.get_json(force=True)
    # Unify collation for the VIEW comparison
    if not donor_eligibility(nid)[0]:
        raise Conflict('notEligible')
    if has_booking(nid):
        raise Conflict('alreadyBooked')
    locked = accepted_call_banks(nid)
    if locked and b['bankId'] not in locked:  # Must book at the calling bank
        raise Conflict('invalid')
    d = date.fromisoformat(b['date'])
    if b['slot'] not in SLOTS or not 0 <= (d - date.today()).days <= BOOKING_DAYS or datetime.combine(d, datetime.strptime(b['slot'], '%H:%M').time()) < datetime.now():
        raise Conflict('slotTaken')
    if query("SELECT 1 FROM appointment WHERE bank_id = %s AND appt_date = %s AND appt_time = %s AND status = 'waiting'", (b['bankId'], b['date'], b['slot'])):
        raise Conflict('slotTaken')
    appt_id = execute("INSERT INTO appointment (appt_date, appt_time, status, donor_id, bank_id) VALUES (%s, %s, 'waiting', %s, %s)",
                      (b['date'], b['slot'], nid, b['bankId']))
    skip_early_reminders(appt_id, datetime.combine(d, datetime.strptime(b['slot'], '%H:%M').time()))
    if b.get('notificationId'):
        execute("UPDATE receives_notif SET response = 'accepted' WHERE donor_id = %s AND notification_id = %s", (nid, b['notificationId']))
    bname = bank_name(b['bankId'])
    send_to_donors([nid], 'تأكيد موعد التبرع | Appointment confirmed',
                   f"تم تأكيد موعد تبرعك في {bname} يوم {b['date']} الساعة {b['slot']}. شكرًا لك 🤍",
                   messaging.email_html('تم تأكيد موعدك ✅', 'شكرًا لك! انحجز موعد تبرعك، وننتظرك في الموعد.',
                                        [('بنك الدم', bname), ('التاريخ', b['date']), ('الوقت', b['slot'])],
                                        button=('عرض موعدي', messaging.SITE_URL),
                                        note='قبل التبرع: اشرب ماء كثير، نام كويس، وتناول وجبة خفيفة. لا تنسى تجيب هويتك.'))
    return jsonify(ok=True)


@app.get('/api/banks/<bank_id>/fulfilled')
def fulfilled(bank_id):
    """Approved requests over time (today hourly, 7 days daily, 4 weeks weekly)."""
    rows = query("""SELECT request_date FROM blood_request WHERE bank_id = %s
                    AND status IN ('reserved', 'preparing', 'on_the_way', 'received', 'transfused')
                    AND request_date >= CURDATE() - INTERVAL 27 DAY""", (bank_id,))
    dates = [r['request_date'] for r in rows]
    today = date.today()
    hours = list(range(8, 18))
    days = [today - timedelta(days=i) for i in range(6, -1, -1)]
    return jsonify(
        today={'labels': [str(x) for x in hours], 'values': [sum(d.date() == today and d.hour == x for d in dates) for x in hours]},
        week={'labels': [d.isoformat() for d in days], 'values': [sum(x.date() == d for x in dates) for d in days]},
        month={'labels': ['1', '2', '3', '4'], 'values': [sum(21 - 7 * w <= (today - x.date()).days < 28 - 7 * w for x in dates) for w in range(4)]},
    )


@app.get('/api/stats')
def stats():
    """Home page statistics."""
    s = query("""SELECT (SELECT COUNT(*) FROM donor) AS donors,
                        (SELECT COUNT(*) FROM blood_bank) + (SELECT COUNT(*) FROM hospital) AS partners,
                        (SELECT COUNT(*) FROM blood_request WHERE status <> 'cancelled') AS requests,
                        (SELECT COUNT(*) FROM blood_request WHERE status IN ('reserved', 'preparing', 'on_the_way', 'received', 'transfused')) AS met""")[0]
    stock = {r['blood_type']: int(r['n']) for r in query(
        "SELECT blood_type, COUNT(*) AS n FROM blood_unit WHERE status = 'available' AND expiry_date >= CURDATE() GROUP BY blood_type")}
    target = {t: sum(models.stock_levels(bid)[t][0] for bid in models.scales) for t in TYPES}
    return jsonify(donors=s['donors'], partners=s['partners'],
                   response=round(100 * s['met'] / s['requests']) if s['requests'] else 0,
                   stock=[{'type': t, 'units': stock.get(t, 0), 'percent': min(100, round(100 * stock.get(t, 0) / target[t]))} for t in TYPES])


# ---------------------------- Password reset ----------------------------
# In-memory reset codes: valid 10 minutes, 5 attempts
RESET_MINUTES, RESET_TRIES = 10, 5
RESETS = {}


def reset_key(b):
    return (b.get('method'), (b.get('account') or '').strip().lower())


def check_code(b):
    r = RESETS.get(reset_key(b))
    if not r or datetime.now() > r['expires']:
        RESETS.pop(reset_key(b), None)
        raise Conflict('expired')
    if r['tries'] >= RESET_TRIES:
        RESETS.pop(reset_key(b), None)
        raise Conflict('tooMany')
    if str(b.get('code')) != r['code']:
        r['tries'] += 1
        raise Conflict('badCode')
    return r


@app.post('/api/password/forgot')
def forgot_password():
    """Email a 4-digit reset code."""
    b = request.get_json(force=True)
    method, account = reset_key(b)
    if method != 'email' or not messaging.EMAIL_ON:
        raise Conflict('noChannel')
    u = query("SELECT national_id, email FROM `user` WHERE LOWER(email) = %s AND user_type = 'donor'", (account,))
    if not u:
        raise Conflict('notFound')
    code = f'{secrets.randbelow(10000):04d}'
    RESETS[(method, account)] = {'uid': u[0]['national_id'], 'code': code, 'expires': datetime.now() + timedelta(minutes=RESET_MINUTES), 'tries': 0}
    messaging.notify([{'email': u[0]['email']}], 'رمز استعادة كلمة المرور | Password reset code',
                     f'رمز التحقق لاستعادة كلمة المرور في قطرة حياة: {code}\nالرمز صالح لمدة {RESET_MINUTES} دقائق. لو ما طلبته تجاهل الرسالة.',
                     messaging.email_html('رمز استعادة كلمة المرور', 'استخدم هالرمز في صفحة "نسيت كلمة المرور" عشان تختار كلمة مرور جديدة:',
                                          code=code, note=f'الرمز صالح لمدة {RESET_MINUTES} دقائق. لو ما طلبته تجاهل الرسالة، وحسابك بأمان.'))
    return jsonify(ok=True)


@app.post('/api/password/verify')
def verify_reset_code():
    check_code(request.get_json(force=True))
    return jsonify(ok=True)


@app.post('/api/password/reset')
def reset_password():
    b = request.get_json(force=True)
    r = check_code(b)
    pw = b.get('password') or ''
    if len(pw) < 8 or not re.search(r'[a-z]', pw) or not re.search(r'[A-Z]', pw) or not re.search(r'[0-9]', pw):
        raise Conflict('weakPassword')
    h = bcrypt.hashpw(pw.encode(), bcrypt.gensalt(12)).decode().replace('$2b$', '$2y$', 1)
    execute('UPDATE `user` SET password_hash = %s WHERE national_id = %s', (h, r['uid']))
    RESETS.pop(reset_key(b), None)
    return jsonify(ok=True)


# ---------------------------- Appointment reminders ----------------------------
REMINDED = Path(__file__).resolve().parent / '.reminded.json'  # Sent reminders (prevents duplicates across restarts)
REMINDER_SECONDS = int(os.getenv('REMINDER_SECONDS', '300'))
_remind_lock = threading.Lock()


def load_reminded():
    try:
        d = json.loads(REMINDED.read_text())
    except Exception:
        return {'day': set(), 'hour': set()}
    if isinstance(d, list):  # Legacy format
        d = {'day': d}
    return {'day': set(d.get('day', [])), 'hour': set(d.get('hour', []))}


def save_reminded(done):
    REMINDED.write_text(json.dumps({k: sorted(v) for k, v in done.items()}))


def skip_early_reminders(appt_id, when):
    """Skip reminders whose time has already passed when booking."""
    left = when - datetime.now()
    with _remind_lock:
        done = load_reminded()
        if left <= timedelta(hours=24):
            done['day'].add(appt_id)
        if left <= timedelta(hours=1):
            done['hour'].add(appt_id)
        save_reminded(done)


def send_reminders():
    """Email reminders 24 hours and 1 hour before the appointment."""
    with _remind_lock:
        done = load_reminded()
        now = datetime.now()
        rows = query("""SELECT a.appointment_id, a.donor_id, a.appt_date, a.appt_time, b.name FROM appointment a
                        JOIN blood_bank b ON b.bank_id = a.bank_id
                        WHERE a.status = 'waiting' AND a.appt_date BETWEEN CURDATE() AND CURDATE() + INTERVAL 1 DAY""")
        for r in rows:
            hm = hhmm(r['appt_time'])
            left = datetime.combine(r['appt_date'], datetime.min.time()) + r['appt_time'] - now
            aid, details = r['appointment_id'], [('بنك الدم', r['name']), ('التاريخ', str(r['appt_date'])), ('الوقت', hm)]
            if timedelta(0) < left <= timedelta(hours=1) and aid not in done['hour']:
                send_to_donors([r['donor_id']], 'موعد تبرعك بعد ساعة ⏰ | Appointment in 1 hour',
                               f"تذكير: موعد تبرعك بعد ساعة تقريبًا (الساعة {hm}) في {r['name']}. لا تنسى هويتك 🤍",
                               messaging.email_html('موعد تبرعك بعد ساعة ⏰', f"باقي ساعة تقريبًا على موعد تبرعك في {r['name']}. ننتظرك 🤍",
                                                    details, button=('عرض موعدي', messaging.SITE_URL),
                                                    note='اشرب ماء، وكل وجبة خفيفة قبل ما تجي، ولا تنسى هويتك.'))
                done['hour'].add(aid)
                done['day'].add(aid)
            elif timedelta(hours=1) < left <= timedelta(hours=24) and aid not in done['day']:
                day = 'بكرة' if r['appt_date'] > now.date() else 'اليوم'
                send_to_donors([r['donor_id']], 'تذكير بموعد التبرع | Appointment reminder',
                               f"تذكير: موعد تبرعك {day} {r['appt_date']} الساعة {hm} في {r['name']}. اشرب ماء كثير ونام كويس 🤍",
                               messaging.email_html(f'موعد تبرعك {day} ⏰', f'نذكّرك بموعد تبرعك بالدم {day}. شكرًا إنك جزء من قطرة حياة.',
                                                    details, button=('عرض موعدي', messaging.SITE_URL),
                                                    note='اشرب ماء كثير، نام كويس، ولا تنسى تجيب هويتك.'))
                done['day'].add(aid)
        save_reminded(done)


def reminder_loop():
    while True:
        try:
            send_reminders()
        except Exception as e:
            print(f'[reminders] {e}')
        time.sleep(REMINDER_SECONDS)


WATCH_SECONDS = int(os.getenv('WATCH_SECONDS', '600'))


def stock_loop():
    """Background stock monitor."""
    while True:
        try:
            watch_all()
        except Exception as e:
            print(f'[watch] {e}')
        time.sleep(WATCH_SECONDS)


_last_no_show = None


def mark_no_shows():
    """Mark appointments 30 minutes overdue as no-show."""
    global _last_no_show
    if _last_no_show and datetime.now() - _last_no_show < timedelta(seconds=60):
        return
    _last_no_show = datetime.now()
    execute("""UPDATE appointment SET status = 'no_show'
               WHERE status = 'waiting' AND TIMESTAMP(appt_date, appt_time) + INTERVAL 30 MINUTE < NOW()""")


_reminders_started = False
_watch_started = False
_schema_ready = False


@app.before_request
def start_reminders():
    # Start background threads on first request
    global _reminders_started, _watch_started, _schema_ready
    if not _schema_ready:
        ensure_schema()
        _schema_ready = True
    mark_no_shows()
    if not _watch_started:
        _watch_started = True
        threading.Thread(target=stock_loop, daemon=True).start()
    if not _reminders_started and messaging.EMAIL_ON:
        _reminders_started = True
        threading.Thread(target=reminder_loop, daemon=True).start()


# ---------------------------- Chatbot ----------------------------
def chat_banks_near(lat, lng, limit=5):
    """Nearest banks with distance (km)."""
    rows = pd.DataFrame(query('SELECT bank_id, name, latitude, longitude FROM blood_bank'))
    rows['km'] = haversine_km(rows.latitude.astype(float), rows.longitude.astype(float), float(lat), float(lng))
    return [{'id': r.bank_id, 'name': r.name, 'km': float(r.km)} for r in rows.sort_values('km').head(limit).itertuples()]


def national_stock():
    """National stock ratio per blood type."""
    stock = {r['blood_type']: int(r['n']) for r in query(
        "SELECT blood_type, COUNT(*) AS n FROM blood_unit WHERE status = 'available' AND expiry_date >= CURDATE() GROUP BY blood_type")}
    target = {t: sum(models.stock_levels(bid)[t][0] for bid in models.scales) for t in TYPES}
    return [{'type': t, 'units': stock.get(t, 0), 'percent': min(100, round(100 * stock.get(t, 0) / target[t]))} for t in TYPES]


CHAT_DB = {'query': query, 'types': TYPES, 'compatible': COMPATIBLE, 'live_stock': live_stock, 'bank_stock': bank_stock,
           'stock_levels': models.stock_levels, 'forecast': lambda b: models.forecast(b, live_stock(b)),
           'donor_eligibility': lambda nid: donor_eligibility(nid), 'banks_near': chat_banks_near, 'national_stock': national_stock}


@app.get('/api/chat/services')
def chat_services():
    return jsonify(services=chatbot.services(request.args.get('role', 'visitor'), request.args.get('lang', 'ar')), **chatbot.status())


@app.post('/api/chat')
def chat():
    return jsonify(chatbot.reply(request.get_json(force=True), CHAT_DB))


if __name__ == '__main__':
    app.run(host=os.getenv('HOST', '127.0.0.1'), port=int(os.getenv('PORT', '5000')), debug=True)
