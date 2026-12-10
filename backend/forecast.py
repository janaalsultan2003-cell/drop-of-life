"""Per-bank shortage and demand forecasting.

Models were trained on one reference bank (BB-125). Each bank's live stock is divided by its size
(bank_scale.json) to match the training scale; demand predictions are scaled back."""
import json
import math
from pathlib import Path

import joblib
import pandas as pd

TYPES = ['O-', 'O+', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-']


class Forecaster:
    def __init__(self, dataset: Path, models: Path, scales: Path):
        daily = pd.read_excel(dataset, sheet_name='daily_inventory').sort_values(['blood_type', 'date'])
        self.last = daily.groupby('blood_type').tail(1).set_index('blood_type')  # Latest day per blood type
        self.levels = pd.read_excel(dataset, sheet_name='current_stock').set_index('blood_type')
        self.shortage_model = joblib.load(models / 'shortage_model.pkl')  # Logistic Regression
        self.demand_model = joblib.load(models / 'demand_model.pkl')  # Random Forest
        self.scales = json.loads(scales.read_text(encoding='utf-8'))['scale']

    def scale(self, bank_id):
        return float(self.scales.get(bank_id, 1.0))

    def stock_levels(self, bank_id):
        """Target and safety levels per blood type, scaled by bank size."""
        f = self.scale(bank_id)
        return {t: (max(1, math.ceil(self.levels.loc[t, 'target_level'] * f)),
                    max(1, math.ceil(self.levels.loc[t, 'safety_level'] * f))) for t in TYPES}

    def features(self, bank_id, stock):
        """Latest feature row with live stock at reference scale."""
        f = self.scale(bank_id)
        x = self.last.copy()
        s = pd.Series({t: stock.get(t, 0) / f for t in x.index})
        delta = s - x['closing_inventory']
        x['closing_inventory'] = s
        x['opening_inventory'] += delta
        x['inventory_7d_avg'] += delta
        x['days_of_supply'] = s / x['demand_7d_avg'].clip(lower=0.1)
        x['stock_vs_min'] = s / x['minimum_stock_level'].clip(lower=1)
        return x.reset_index()

    def run(self, bank_id, stock):
        """Forecast per blood type: shortage confidence, days of supply, weekly demand."""
        f = self.scale(bank_id)
        x = self.features(bank_id, stock)
        # Same column order as training
        x['confidence'] = self.shortage_model.predict_proba(x[list(self.shortage_model.feature_names_in_)])[:, 1] * 100
        x['demand_week'] = self.demand_model.predict(x[list(self.demand_model.feature_names_in_)]) * f
        return x

    def forecast(self, bank_id, stock):
        x = self.run(bank_id, stock)
        # Shortage when confidence >= 50%
        shortage = [{'type': r.blood_type, 'days': max(1, int(r.days_of_supply)), 'confidence': round(r.confidence)}
                    for r in x.sort_values('confidence', ascending=False).itertuples() if r.confidence >= 50]
        week = {r.blood_type: int(round(r.demand_week)) for r in x.itertuples()}
        month = {t: int(round(v * 30 / 7)) for t, v in week.items()}  # Monthly = weekly x 30/7
        return {'asOf': str(x['date'].max().date()), 'shortage': shortage, 'week': week, 'month': month}

