"""Rule-based donor matching (same as ml/Matching_Score.ipynb; config in ml/models/matching_config.json).

match_score = 0.4 x proximity + 0.3 x blood type + 0.3 x experience
  - proximity  = 1 - distance / 40 km (Haversine; donors beyond 40 km are excluded)
  - blood type = 1.0 exact match, 0.5 compatible
  - experience = min(donation count, max donations) / max donations"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

CONFIG = json.loads((Path(__file__).resolve().parent.parent / 'ml' / 'models' / 'matching_config.json').read_text(encoding='utf-8'))
W = CONFIG['weights']
MAX_DISTANCE_KM = CONFIG['max_distance_km']
MAX_DONATIONS = CONFIG['max_donations']
COMPATIBLE = CONFIG['compatible']  # Recipient type -> compatible donor types

# Notification text (also used to avoid repeat calls within 24h)
RESTOCK_MSG = 'مخزون فصيلة {t} منخفض في {bank} — نحتاج تبرعك، احجز موعدك'
PATIENT_MSG = 'مطلوب فصيلة {t} بشكل عاجل لمريض (طلب REQ-{rid}) — تبرّع في {bank}'


def haversine_km(lat1, lng1, lat2, lng2):
    lat1, lng1, lat2, lng2 = map(np.radians, [lat1, lng1, lat2, lng2])
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lng2 - lng1) / 2) ** 2
    return 6371 * 2 * np.arcsin(np.sqrt(a))  # Earth radius (km)


def match_donors(donors: pd.DataFrame, bank_lat, bank_lng, request_type, top=10):
    """Return the top eligible donors ranked by match score."""
    c = donors[donors['blood_type'].isin(COMPATIBLE[request_type])].copy()
    if c.empty:
        return c
    c['distance_km'] = haversine_km(c['lat'].astype(float), c['lng'].astype(float), float(bank_lat), float(bank_lng)).round(2)
    c = c[c['distance_km'] <= MAX_DISTANCE_KM]
    c['distance_score'] = 1 - c['distance_km'] / MAX_DISTANCE_KM
    c['type_score'] = np.where(c['blood_type'] == request_type, 1.0, 0.5)
    c['experience_score'] = c['donation_count'].clip(upper=MAX_DONATIONS) / MAX_DONATIONS
    c['match_score'] = (W['distance'] * c['distance_score'] + W['type'] * c['type_score']
                        + W['experience'] * c['experience_score']).round(3)
    return c.sort_values('match_score', ascending=False).head(top)
