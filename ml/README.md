# Machine Learning

Models were trained in Google Colab on `dataset/Drop_of_Life_Dataset_Merged.xlsx`.
The backend loads the saved files from `ml/models/` (see `backend/forecast.py` and `backend/matching.py`).

| Notebook | Output file | Model |
|---|---|---|
| `notebooks/01_Shortage_Model.ipynb` | `models/shortage_model.pkl` | Logistic Regression (StandardScaler + class_weight=balanced): shortage within 7 days |
| `notebooks/02_Demand_Model.ipynb` | `models/demand_model.pkl` | Random Forest Regressor (300 trees): demand for the next 7 days |
| `notebooks/03_Matching_Score.ipynb` | `models/matching_config.json` | Donor matching score: 0.4 distance (max 40 km) + 0.3 blood type + 0.3 experience (max 8 donations) |

Train/test split is chronological: training before 2025-10-20, testing from 2025-10-20 to 2025-12-31.

## Results on the test set

| Model | Result |
|---|---|
| Demand (Random Forest) | MAE 6.16 units per week, R² 0.989 (baseline "last week's average × 7": MAE 7.49) |
| Shortage (Logistic Regression) | Accuracy 0.91, Recall 0.94, Precision 0.60, F1 0.73, ROC-AUC 0.97 |

The shortage model uses two extra features computed from the data:
`days_of_supply = closing_inventory / demand_7d_avg` and `stock_vs_min = closing_inventory / minimum_stock_level`.
