"""Train the chat intent classifier (Arabic + English).

Usage: python chat_model/train_chat_model.py
Input:  chat_model/training_data.csv (intent, lang, text)
Output: chat_model/chat_model.pkl, labels.json, metrics.json"""
import json
import sys
import warnings
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.calibration import CalibratedClassifierCV
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.naive_bayes import ComplementNB
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.svm import LinearSVC

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from text_prep import normalize  # noqa: E402

warnings.filterwarnings('ignore', message='Unknown solver options')
SEED = 42
NONE = 'common.none'  # Off-topic label


def features():
    """Character n-grams (robust to typos and dialect) + word n-grams."""
    return FeatureUnion([
        ('chars', TfidfVectorizer(analyzer='char_wb', ngram_range=(2, 5), sublinear_tf=True, min_df=1)),
        ('words', TfidfVectorizer(analyzer='word', ngram_range=(1, 2), sublinear_tf=True, token_pattern=r'[^\s]+')),
    ])


CANDIDATES = {
    'Logistic Regression': lambda: LogisticRegression(C=20, max_iter=5000, class_weight='balanced'),
    'Linear SVM': lambda: CalibratedClassifierCV(LinearSVC(C=1.0, class_weight='balanced'), cv=3),  # Calibrated for confidence scores
    'Naive Bayes': lambda: ComplementNB(alpha=0.3),
}


def build(name):
    return Pipeline([('features', features()), ('clf', CANDIDATES[name]())])


LABELS = json.loads((HERE / 'labels.json').read_text(encoding='utf-8'))['labels']


def role_mask(classes, role):
    return np.array([role in LABELS[c]['roles'] for c in classes])


def role_aware(proba, classes, true_labels):
    """Evaluate each sentence within its role's intents only (same as runtime)."""
    out = []
    for p, t in zip(proba, true_labels):
        m = role_mask(classes, LABELS[t]['roles'][0])
        out.append(classes[np.argmax(np.where(m, p, -1))])
    return np.array(out)


def load():
    train = pd.read_csv(HERE / 'training_data.csv')
    para = pd.read_csv(HERE / 'test_paraphrases.csv')
    for d in (train, para):
        d['clean'] = d['text'].map(normalize)
    return train, para


def best_threshold(model, X, y):
    """Pick the highest threshold that rejects off-topic without rejecting too many valid questions."""
    proba = cross_val_predict(model, X, y, cv=StratifiedKFold(5, shuffle=True, random_state=SEED), method='predict_proba')
    labels = np.array(sorted(set(y)))
    top, pred = proba.max(1), labels[proba.argmax(1)]
    y = np.asarray(y)
    best, score = 0.3, -1
    for t in np.arange(0.10, 0.61, 0.02):
        answered = (top >= t) & (pred != NONE)
        right = np.where(answered, pred == y, y == NONE)  # Off-topic correctly rejected
        if right.mean() > score:
            best, score = float(round(t, 2)), right.mean()
    return best


def main():
    train, para = load()
    X, y = train['clean'], train['intent']
    cv = StratifiedKFold(5, shuffle=True, random_state=SEED)
    print(f'البيانات: {len(train)} جملة · {y.nunique()} قصد · عربي {(train.lang == "ar").sum()} / إنجليزي {(train.lang == "en").sum()}')
    print('التقييم: Cross-Validation (5 أجزاء) — كل جملة تنختبر وهي مو في التدريب\n')

    results, preds = {}, {}
    for name in CANDIDATES:
        model = build(name)
        proba = cross_val_predict(model, X, y, cv=cv, method='predict_proba')
        classes = np.array(sorted(y.unique()))
        p_all = classes[proba.argmax(1)]
        p_role = role_aware(proba, classes, y)
        fitted = build(name).fit(X, y)
        pp = role_aware(fitted.predict_proba(para['clean']), fitted.classes_, para['intent'])
        results[name] = {'accuracy': accuracy_score(y, p_role), 'macro_f1': f1_score(y, p_role, average='macro'),
                         'accuracy_all_classes': accuracy_score(y, p_all), 'paraphrase_accuracy': accuracy_score(para['intent'], pp)}
        preds[name] = (p_role, pp)
        r = results[name]
        print(f'{name:<20} Accuracy {r["accuracy"]:.3f} · F1 {r["macro_f1"]:.3f} · الصياغات الجديدة {r["paraphrase_accuracy"]:.3f}'
              f'   (بدون فصل المستخدمين {r["accuracy_all_classes"]:.3f})')
    chosen = max(results, key=lambda n: (round(results[n]['macro_f1'] + results[n]['paraphrase_accuracy'], 3), n == 'Logistic Regression'))
    print(f'\nالمختار: {chosen}')

    p_role, pp = preds[chosen]
    per_lang = {l: round(accuracy_score(y[train.lang == l], p_role[(train.lang == l).values]), 3) for l in ('ar', 'en')}
    para_lang = {l: round(accuracy_score(para['intent'][para.lang == l], pp[(para.lang == l).values]), 3) for l in ('ar', 'en')}
    mistakes = [{'text': t, 'expected': e, 'predicted': g} for t, e, g in zip(para['text'], para['intent'], pp) if e != g]

    # Final model trained on all data; threshold from cross-validation
    final = build(chosen)
    threshold = best_threshold(final, X, y)
    final.fit(X, y)
    joblib.dump({'pipeline': final, 'threshold': threshold, 'none_label': NONE, 'algorithm': chosen,
                 'trained_on': len(train), 'version': 1}, HERE / 'chat_model.pkl')

    metrics = {'algorithm': chosen, 'sentences': len(train), 'intents': int(y.nunique()),
               'languages': train['lang'].value_counts().to_dict(),
               'cross_validation': {'folds': 5, 'accuracy': round(results[chosen]['accuracy'], 3), 'macro_f1': round(results[chosen]['macro_f1'], 3),
                                    'by_language': per_lang, 'accuracy_without_role_filter': round(results[chosen]['accuracy_all_classes'], 3)},
               'paraphrase_test': {'sentences': len(para), 'accuracy': round(results[chosen]['paraphrase_accuracy'], 3), 'by_language': para_lang,
                                   'mistakes': mistakes},
               'confidence_threshold': threshold,
               'comparison': {k: {kk: round(vv, 3) for kk, vv in v.items()} for k, v in results.items()}}
    (HERE / 'metrics.json').write_text(json.dumps(metrics, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'Accuracy {metrics["cross_validation"]["accuracy"]} (عربي {per_lang["ar"]} · إنجليزي {per_lang["en"]}) · '
          f'الصياغات الجديدة {metrics["paraphrase_test"]["accuracy"]} · حد الثقة {threshold}')
    for x in mistakes:
        print(f'  ✗ "{x["text"]}" ← توقع {x["predicted"]} (الصح {x["expected"]})')
    print('\n✅ انحفظ chat_model/chat_model.pkl و metrics.json')


if __name__ == '__main__':
    main()
