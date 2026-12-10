"""Chat assistant: role-based services (visitor, donor, bank, hospital) in Arabic and English.

Intent comes from a button press or from the chat model (chat_model.pkl); entities (blood type, city, district) are extracted from the text."""
import json
import random
import re
import sys
from datetime import date, timedelta
from pathlib import Path

import joblib
import numpy as np

CHAT_MODEL = Path(__file__).resolve().parent.parent / 'chat_model'
sys.path.insert(0, str(CHAT_MODEL))
from text_prep import detect_lang, normalize  # noqa: E402

# ============================ Entities ============================
# Blood type spellings (Arabic and English)
BLOOD_TYPES = {
    'O-': ['O-', 'O سالب', 'او سالب', 'أو سالب', 'اوه سالب', 'o negative', 'O negative'],
    'O+': ['O+', 'O موجب', 'او موجب', 'أو موجب', 'اوه موجب', 'o positive', 'O positive'],
    'A-': ['A-', 'A سالب', 'اي سالب', 'إي سالب', 'ايه سالب', 'a negative', 'A negative'],
    'A+': ['A+', 'A موجب', 'اي موجب', 'إي موجب', 'ايه موجب', 'a positive', 'A positive'],
    'B-': ['B-', 'B سالب', 'بي سالب', 'ب سالب', 'b negative', 'B negative'],
    'B+': ['B+', 'B موجب', 'بي موجب', 'ب موجب', 'b positive', 'B positive'],
    'AB-': ['AB-', 'AB سالب', 'اي بي سالب', 'ايه بي سالب', 'ab negative', 'AB negative'],
    'AB+': ['AB+', 'AB موجب', 'اي بي موجب', 'ايه بي موجب', 'ab positive', 'AB positive'],
}
CITY_EN = {'الرياض': 'Riyadh', 'جدة': 'Jeddah', 'الدمام': 'Dammam', 'الخبر': 'Al Khobar', 'الظهران': 'Dhahran'}
CITIES = {  # Approximate city centers
    'الرياض': (['الرياض', 'رياض', 'riyadh'], 24.7136, 46.6753),
    'جدة': (['جدة', 'جده', 'jeddah'], 21.5433, 39.1728),
    'الدمام': (['الدمام', 'دمام', 'dammam'], 26.4207, 50.0888),
    'الخبر': (['الخبر', 'خبر', 'khobar'], 26.2794, 50.2083),
    'الظهران': (['الظهران', 'ظهران', 'dhahran'], 26.2886, 50.1140),
}

# Support contacts
SUPPORT_PHONE = '0503018763'
SUPPORT_EMAIL = 'infsys45@gmail.com'
MOH_PHONE = '937'  # MOH call center

# ============================ Cities and districts ============================
# Same locations file as the frontend
LOCATIONS_FILE = CHAT_MODEL.parent / 'drop-of-life-react' / 'src' / 'geo' / 'sa-locations.json'
MIN_DISTRICTS = 30  # Large cities only (small village names collide with common words)
SKIP_CITIES = {'العيون', 'الرين'}


def _district_key(name):
    """Strip the 'district' prefix."""
    return re.sub(r'^حي\s+', '', normalize(name)).strip()


def load_places():
    """Load cities and districts; falls back to bank cities if the file is missing."""
    places = {c: {'en': CITY_EN[c], 'lat': lat, 'lng': lng, 'keys': [normalize(s) for s in syns], 'districts': []}
              for c, (syns, lat, lng) in CITIES.items()}
    try:
        raw = json.loads(LOCATIONS_FILE.read_text(encoding='utf-8'))
    except Exception as e:
        print(f'[chat] ملف الأحياء ما انفتح ({e}) ← نعرف المدن بس')
        return places
    per_city = {}
    for city_id, ar, en, lat, lng in raw['districts']:
        per_city.setdefault(city_id, []).append({'key': _district_key(ar), 'en_key': normalize(en or ''), 'ar': ar, 'en': en or ar, 'lat': lat, 'lng': lng})
    for city_id, _region, ar, en, lat, lng in raw['cities']:
        ds = per_city.get(city_id, [])
        name = next((c for c in CITIES if normalize(c) == normalize(ar)), ar)
        if name not in CITIES and (len(ds) < MIN_DISTRICTS or ar in SKIP_CITIES):
            continue
        p = places.setdefault(name, {'en': en, 'lat': lat, 'lng': lng, 'keys': [normalize(ar), normalize(en)], 'districts': []})
        if len(ds) > len(p['districts']):
            p['districts'] = [d for d in ds if len(d['key']) >= 3]
    places.get('مكة المكرمة', {}).get('keys', []).extend(['مكه'])
    return places


PLACES = load_places()

# ============================ Intents per role ============================
ALL = ('visitor', 'donor', 'bank', 'hospital')
INTENTS = {
    'common.greeting': ALL, 'common.thanks': ALL, 'common.help': ALL, 'info.compatibility': ALL,
    'common.support': ALL, 'common.howareyou': ALL, 'common.bot': ALL, 'common.ok': ALL, 'common.bye': ALL, 'common.compliment': ALL,
    'common.unwell': ('bank', 'hospital'), 'info.health': ('visitor', 'donor'),
    'info.about': ('visitor', 'donor'), 'info.rules': ('visitor', 'donor'), 'donor.tips': ('donor', 'visitor'),
    'visitor.register': ('visitor',), 'visitor.nearest': ('visitor',), 'visitor.needed': ('visitor', 'donor'),
    'donor.eligibility': ('donor',), 'donor.appointment': ('donor',), 'donor.urgent': ('donor',), 'donor.nearest': ('donor',), 'donor.points': ('donor',),
    'bank.low': ('bank',), 'bank.stock_type': ('bank',), 'bank.forecast': ('bank',), 'bank.requests': ('bank',),
    'bank.appointments': ('bank',), 'bank.expiring': ('bank',), 'bank.calls': ('bank',),
    'hospital.requests': ('hospital',), 'hospital.find': ('hospital',), 'hospital.urgency': ('hospital',), 'hospital.how': ('hospital',),
}

# Service buttons per role (icons from lucide)
SERVICES = {
    'visitor': [('visitor.register', 'UserPlus', 'كيف أسجل كمتبرع؟', 'How do I sign up?'),
                ('info.rules', 'ClipboardCheck', 'مين يقدر يتبرع؟', 'Who can donate?'),
                ('visitor.nearest', 'MapPin', 'أقرب بنك دم', 'Nearest blood bank'),
                ('visitor.needed', 'Droplets', 'الفصائل الأكثر احتياجًا', 'Most needed types'),
                ('info.compatibility', 'GitMerge', 'توافق الفصائل', 'Blood compatibility'),
                ('info.about', 'Info', 'وش هي قطرة حياة؟', 'What is Drop of Life?')],
    'donor': [('donor.eligibility', 'HeartPulse', 'أقدر أتبرع الحين؟', 'Can I donate now?'),
              ('donor.appointment', 'CalendarDays', 'موعدي', 'My appointment'),
              ('donor.urgent', 'BellRing', 'الطلبات العاجلة لي', 'Urgent requests for me'),
              ('donor.nearest', 'MapPin', 'أقرب البنوك لي', 'Nearest banks'),
              ('donor.points', 'Award', 'نقاطي وتبرعاتي', 'My points & donations'),
              ('donor.tips', 'Sparkles', 'نصايح قبل وبعد التبرع', 'Before & after tips')],
    'bank': [('bank.low', 'AlertTriangle', 'الفصائل تحت حد الأمان', 'Below safety level'),
             ('bank.forecast', 'TrendingDown', 'تنبؤ النقص', 'Shortage forecast'),
             ('bank.requests', 'Inbox', 'الطلبات اللي تنتظرني', 'Pending requests'),
             ('bank.appointments', 'CalendarCheck', 'مواعيد اليوم', "Today's appointments"),
             ('bank.expiring', 'Hourglass', 'وحدات قربت تنتهي', 'Expiring units'),
             ('bank.calls', 'Users', 'ملخص النداءات', 'Calls summary')],
    'hospital': [('hospital.requests', 'ClipboardList', 'حالة طلباتي', 'My requests'),
                 ('hospital.how', 'Send', 'كيف أرسل طلب دم؟', 'How to request blood'),
                 ('hospital.urgency', 'Zap', 'عاجل أو عاجل جدًا؟', 'Urgent vs very urgent'),
                 ('info.compatibility', 'GitMerge', 'توافق الفصائل', 'Blood compatibility')],
}
# Shared services
for _role in ('visitor', 'donor'):
    SERVICES[_role].append(('info.health', 'Stethoscope', 'تعبان؟ أقدر أتبرع؟', 'Unwell — can I donate?'))
for _role in SERVICES:
    SERVICES[_role].append(('common.support', 'Headphones', 'تواصل مع الدعم', 'Contact support'))


# ============================ Chat model ============================
def norm(s):
    return normalize(s)


def load_model():
    """Load the chat model; retrain from training_data.csv if loading fails."""
    try:
        return joblib.load(CHAT_MODEL / 'chat_model.pkl')
    except Exception as e:
        print(f'[chat model] ما انفتح ({e}) ← نعيد التدريب...')
        import train_chat_model
        train_chat_model.main()
        return joblib.load(CHAT_MODEL / 'chat_model.pkl')


try:
    _M = load_model()
    _LABELS = json.loads((CHAT_MODEL / 'labels.json').read_text(encoding='utf-8'))['labels']
    _METRICS = json.loads((CHAT_MODEL / 'metrics.json').read_text(encoding='utf-8'))
except Exception as e:  # Buttons-only fallback
    print(f'[chat model] {e}')
    _M, _LABELS, _METRICS = None, {}, {}


def predict(text, role):
    """Predict intent for this role; returns (intent, confidence) or None when off-topic / low confidence."""
    if not _M:
        return None, 0.0
    proba = _M['pipeline'].predict_proba([normalize(text)])[0]
    classes = _M['pipeline'].classes_
    allowed = np.array([role in _LABELS.get(c, {}).get('roles', ()) for c in classes])
    k = int(np.argmax(np.where(allowed, proba, -1)))
    label, conf = classes[k], float(proba[k])
    if label == _M['none_label'] or conf < _M['threshold']:
        return None, conf
    return _LABELS[label].get('handler', {}).get(role, label), conf


def find_blood_type(text):
    t = ' ' + norm(text) + ' '
    for bt, syns in sorted(BLOOD_TYPES.items(), key=lambda x: -len(x[0])):  # AB- before B-
        for s in sorted(syns, key=len, reverse=True):
            n = norm(s).strip()
            if re.search(r'(?<![a-z\u0600-\u06FF])' + re.escape(n) + r'(?![a-z\u0600-\u06FF])', t):
                return bt
    m = re.search(r'\b(ab|a|b|o)\s*([+-])', t)
    return (m.group(1).upper() + m.group(2)) if m else None


def _has(t, phrase):
    """Whole-word phrase match."""
    return bool(phrase) and re.search(r'(?<![\w])' + re.escape(phrase) + r'(?![\w])', t) is not None


def find_city(text):
    t = norm(text)
    best = None
    for city, p in PLACES.items():
        for k in p['keys']:
            if _has(t, k) and (not best or len(k) > best[1]):
                best = (city, len(k))
    return best[0] if best else None


def find_districts(text, city=None):
    """Districts mentioned in the text: [(city, district)]."""
    t = norm(text)
    found = []
    for name, p in PLACES.items():
        if city and name != city:
            continue
        for d in p['districts']:
            if _has(t, d['key']) or (len(d['en_key']) >= 4 and _has(t, d['en_key'])):
                found.append((name, d))
    if not found:
        return []
    longest = max(len(d['key']) for _, d in found)  # Prefer longer matches
    return [(c, d) for c, d in found if len(d['key']) == longest]


TIME_AGO = re.compile(r'(?:قبل|من)\s+((?:\d+\s*)?(?:يوم|يومين|ايام|اسبوع|اسبوعين|اسابيع|شهر|شهرين|شهور|اشهر|ساعه|ساعات|امس)\w*)')


# ============================ Replies ============================
AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
REQ_AR = {'sent': 'بانتظار البنوك', 'searching': 'نبحث عن مخزون', 'donor_call': 'نداء متبرعين', 'reserved': 'محجوز ✓',
          'preparing': 'قيد التجهيز', 'on_the_way': 'في الطريق 🚑', 'received': 'تم الاستلام', 'transfused': 'تم نقل الدم ✓',
          'cancelled': 'ملغي', 'escalated': 'مُصعّد'}
REQ_EN = {'sent': 'waiting for banks', 'searching': 'searching', 'donor_call': 'donor call', 'reserved': 'reserved ✓', 'preparing': 'preparing',
          'on_the_way': 'on the way 🚑', 'received': 'received', 'transfused': 'transfused ✓', 'cancelled': 'cancelled', 'escalated': 'escalated'}


def fdate(d, lang):
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    return f'{d.day} {AR_MONTHS[d.month - 1]} {d.year}' if lang == 'ar' else d.strftime('%d %b %Y')


def hm(td):
    s = td.seconds if isinstance(td, timedelta) else 0
    return f'{s // 3600:02d}:{s % 3600 // 60:02d}'


def ltr(x):
    return f'⁦{x}⁩'  # Keep LTR text intact inside Arabic


class Ctx:
    """Request context passed to every reply handler."""
    def __init__(self, role, uid, lang, blood_type=None, city=None, point=None, name=None, text='', state=None):
        self.role, self.uid, self.lang, self.bt, self.city, self.point = role, uid, lang, blood_type, city, point
        self.name, self.text, self.state, self.intent = (name or '').strip()[:40], text, state or {}, None
        self.ar = lang == 'ar'

    def t(self, ar, en):
        return ar if self.ar else en

    def hi(self, ar='', en=''):
        """User name suffix for replies."""
        return (f' {ar}{self.name}' if self.ar else f' {en}{self.name}') if self.name else ''


def pick(*options):
    """Pick a random phrasing."""
    return random.choice(options)


def out(reply, actions=(), chips=(), state=None):
    """state: what the next message is expected to answer."""
    return {'reply': reply, 'actions': list(actions), 'chips': list(chips), 'state': state}


def action(c, page, ar, en, sub=None):
    return {'label': c.t(ar, en), 'page': page, 'sub': sub}


def link(label, href):
    """Link button (call / email)."""
    return {'label': label, 'href': href}


def locate(c):
    """'Use my location' button."""
    return {'label': c.t('📍 استخدم موقعي', '📍 Use my location'), 'locate': True, 'service': c.intent}


H = {}  # intent -> handler


def handler(*names):
    def deco(f):
        for n in names:
            H[n] = f
        return f
    return deco


# ---------- General ----------
@handler('common.greeting')
def _greet(c, db):
    t = norm(c.text)
    first = ('وعليكم السلام ورحمة الله' if 'السلام' in t or 'سلام' in t.split() else
             'صباح النور والسرور' if 'صباح' in t else 'مساء النور' if 'مساء' in t or 'مسا' in t.split() else
             pick('هلا والله', 'يا هلا ومرحبا', 'أهلين وسهلين', 'هلا وغلا'))
    en = 'Good morning' if 'morning' in t else 'Good evening' if 'evening' in t else pick('Hi', 'Hello', 'Hey there')
    return out(c.t(f'{first}{c.hi()} 🤍 ' + pick('أنا مساعد قطرة حياة، وش أقدر أسوي لك اليوم؟', 'كيف أقدر أخدمك؟ اختر خدمة أو اكتب سؤالك.',
                                                  'تفضّل، اسألني أي شي عن التبرع والمنصة.'),
                   f"{en}{c.hi()} 🤍 " + pick("I'm the Drop of Life assistant — how can I help today?", 'How can I help? Pick a service or type a question.')),
               chips=service_chips(c)[:4])


@handler('common.thanks')
def _thanks(c, db):
    return out(c.t(pick(f'العفو{c.hi("يا ")}، بالخدمة دايمًا 🩸', 'الله يعافيك، هذا واجبي 🤍', f'ولو{c.hi("يا ")}! أي وقت تحتاجني أنا هنا 🤍',
                        'العفو، شكرًا لك إنك جزء من قطرة حياة 🩸'),
                   pick(f"You're welcome{c.hi()} — anytime 🩸", 'My pleasure 🤍', 'Anytime! Glad I could help 🤍')),
               chips=service_chips(c)[:3])


@handler('common.help')
def _help(c, db):
    lines = '\n'.join(f'• {ar if c.ar else en}' for _, _, ar, en in SERVICES[c.role])
    return out(c.t(f'أبشر{c.hi()}، أقدر أساعدك في:\n{lines}\n\nأو اكتب سؤالك بكلامك العادي وأنا أفهمك 😉',
                   f'Sure{c.hi()}, I can help with:\n{lines}\n\nOr just type your question.'), chips=service_chips(c))


@handler('common.howareyou')
def _how(c, db):
    return out(c.t(pick(f'الحمد لله بخير وبأحسن حال 😄 وأنت{c.hi("يا ")} عساك بخير؟ وش أقدر أسوي لك؟',
                        'بخير دامك بخير 🤍 جاهز أساعدك، وش في بالك؟',
                        'تمام الحمد لله! عساك طيب؟ اسألني عن التبرع أو أي خدمة في المنصة.'),
                   pick(f"I'm doing great, thanks for asking{c.hi()} 😄 How can I help?", 'All good here 🤍 What can I do for you?')),
               chips=service_chips(c)[:3])


@handler('common.bot')
def _bot(c, db):
    return out(c.t('أنا **مساعد قطرة حياة** 🤖🩸\nمودل ذكاء اصطناعي خاص بالمنصة (مو خدمة خارجية)، يفهم العربي والعامية والإنجليزي، '
                   'ويرد عليك من بيانات المنصة الحقيقية حسب حسابك.\nأنا مو إنسان، بس لو تبي تكلم أحد من الفريق اختر **تواصل مع الدعم**.',
                   "I'm the **Drop of Life assistant** 🤖🩸 — the platform's own AI model. I understand Arabic (incl. dialect) and English, "
                   'and answer from live platform data. Not a human — choose **Contact support** to reach the team.'),
               chips=[c.t('تواصل مع الدعم', 'Contact support')] + service_chips(c)[:2])


@handler('common.ok')
def _ok(c, db):
    return out(c.t(pick('تمام 👍 تبي شي ثاني؟', 'أبشر 👌 لو احتجت أي شي أنا هنا.', 'حلو! فيه شي ثاني أقدر أساعدك فيه؟'),
                   pick('Great 👍 anything else?', 'Alright 👌 I\'m here if you need anything.')), chips=service_chips(c)[:3])


@handler('common.bye')
def _bye(c, db):
    return out(c.t(pick(f'مع السلامة{c.hi("يا ")} 🤍 الله يحفظك.', 'في أمان الله 🤍 تذكّر: قطرة منك ممكن تنقذ حياة 🩸', f'الله يسعدك{c.hi("يا ")}، نشوفك على خير 👋'),
                   pick(f'Goodbye{c.hi()} 🤍', 'Take care 🤍 one drop can save a life 🩸', 'See you soon 👋')))


@handler('common.compliment')
def _compliment(c, db):
    return out(c.t(pick('تسلم 🤍 هذا من ذوقك!', 'الله يسعدك، كلامك يفرحني 😄', 'ونعم فيك 🤍 أي خدمة ثانية؟'),
                   pick('Thank you 🤍 that made my day!', 'You\'re too kind 😄')), chips=service_chips(c)[:3])


@handler('common.support')
def _support(c, db):
    return out(c.t(f'**الدعم الفني لقطرة حياة** 🎧\n• 📞 الجوال: {ltr(SUPPORT_PHONE)}\n• ✉️ الإيميل: {ltr(SUPPORT_EMAIL)}\n\n'
                   'اكتب لنا مشكلتك أو اقتراحك، ونرد عليك بأسرع وقت 🤍',
                   f'**Drop of Life support** 🎧\n• 📞 Phone: {SUPPORT_PHONE}\n• ✉️ Email: {SUPPORT_EMAIL}\n\nTell us your issue or suggestion and we\'ll get back to you soon.'),
               actions=[link(c.t('📞 اتصل بالدعم', '📞 Call support'), f'tel:{SUPPORT_PHONE}'),
                        link(c.t('✉️ أرسل إيميل', '✉️ Send an email'), f'mailto:{SUPPORT_EMAIL}?subject=' + c.t('دعم قطرة حياة', 'Drop of Life support'))])


@handler('common.unwell')
def _unwell(c, db):
    return out(c.t(pick(f'سلامتك{c.hi("يا ")} 🤍 ما تشوف شر. خذ لك راحة، وأنا هنا لو احتجت شي.', 'سلامتك ألف سلامة 🤍 لا تضغط على نفسك، والشغل بينتظرك.'),
                   pick(f'Sorry to hear that{c.hi()} 🤍 take a break — I\'m here if you need anything.', 'Take care of yourself 🤍')))


@handler('info.about')
def _about(c, db):
    return out(c.t('**قطرة حياة** منصة تربط المتبرعين ببنوك الدم والمستشفيات:\n'
                   '• تتنبأ بنقص كل فصيلة قبل أسبوع (ذكاء اصطناعي)\n• تنادي أقرب المتبرعين المناسبين لما ينقص المخزون أو يجي طلب عاجل\n'
                   '• المستشفى يطلب دم والنظام يختار أقرب بنك يقدر يعطي\n• المتبرع يحجز موعده ويتابع أهليته ونقاطه',
                   '**Drop of Life** connects donors with blood banks and hospitals: shortage forecasting a week ahead, calling the nearest '
                   'matching donors, smart bank selection for hospital requests, and donor booking.'),
               actions=[action(c, 'auth', 'سجّل كمتبرع', 'Sign up as a donor')] if c.role == 'visitor' else [])


@handler('info.rules')
def _rules(c, db):
    return out(c.t('**شروط التبرع بالدم (وزارة الصحة):**\n• العمر من 18 إلى 65 سنة\n• الوزن 50 كجم أو أكثر\n'
                   '• تكون بصحة جيدة وما عندك أمراض معدية\n• يمر **8 أسابيع** على الأقل من آخر تبرع\n• بحد أقصى **5 تبرعات** في السنة\n'
                   '• تجيب هويتك معك\n\nوقبل التبرع يقيسون لك الحرارة والنبض والضغط والهيموجلوبين 🩺\nالكمية حوالي 450–500 مل، وتبرعك ممكن ينقذ حتى 3 أرواح 🤍',
                   '**Donation requirements (MOH):** age 18–65, weight ≥ 50 kg, in good health with no infectious disease, at least **8 weeks** since '
                   'your last donation, max **5 donations** a year, bring your ID. Temperature, pulse, blood pressure and hemoglobin are checked first; '
                   'about 450–500 ml is collected.'),
               actions=[action(c, 'auth', 'سجّل الحين', 'Sign up now')] if c.role == 'visitor' else [])


@handler('info.compatibility')
def _compat(c, db):
    comp = db['compatible']
    if not c.bt:
        return out(c.t('أي فصيلة تبي تعرف توافقها؟', 'Which blood type?'), chips=list(BLOOD_TYPES))
    gets = comp[c.bt]
    gives = [t for t, src in comp.items() if c.bt in src]
    return out(c.t(f'فصيلة **{ltr(c.bt)}**:\n• **تاخذ من:** {"، ".join(map(ltr, gets))}\n• **تعطي لـ:** {"، ".join(map(ltr, gives))}'
                   + ('\n\n💡 O- يقدر يعطي كل الفصائل، عشان كذا دايمًا مطلوب.' if c.bt == 'O-' else ''),
                   f'**{c.bt}** receives from: {", ".join(gets)} · donates to: {", ".join(gives)}'),
               chips=[t for t in BLOOD_TYPES if t != c.bt][:4])


# ---------- Visitor ----------
@handler('visitor.register')
def _register(c, db):
    return out(c.t('التسجيل سهل ويأخذ دقيقة:\n1. اضغط **تسجيل الدخول** ← **متبرع** ← **إنشاء حساب**\n'
                   '2. عبّ اسمك وهويتك وجوالك وفصيلتك\n3. حدد حيّك أو موقعك على الخريطة (عشان نبلغك لما أقرب بنك يحتاجك)\n'
                   '4. بعدها تقدر تحجز موعد وتشوف الطلبات العاجلة 🩸',
                   'Tap **Log in** → **Donor** → **Create account**, fill in your details, blood type and location — then book and get urgent calls.'),
               actions=[action(c, 'auth', 'إنشاء حساب متبرع', 'Create donor account')], chips=['مين يقدر يتبرع؟' if c.ar else 'Who can donate?'])


# ---------- Nearest blood bank ----------
CENTER_WORDS = ('وسط', 'ما يهم', 'مايهم', 'اي مكان', 'center', 'centre', 'downtown', 'anywhere')


def where_from(c):
    """Resolve (lat, lng, label) from browser location, district or city; otherwise (None, follow-up question)."""
    if c.point:
        return c.point['lat'], c.point['lng'], c.t('منك', 'from you')
    city = c.city or c.state.get('city')
    hits = find_districts(c.text, city)
    if len({h[0] for h in hits}) > 1 and len([h for h in hits if h[0] in CITIES]) == 1:
        hits = [h for h in hits if h[0] in CITIES]  # Unique city with banks
    cities = sorted({h[0] for h in hits})
    if len(cities) > 1:  # Ambiguous: ask which city
        hits = sorted(hits, key=lambda h: h[0] not in CITIES)
        dname = hits[0][1]['ar'] if hits[0][1]['ar'].startswith('حي') else 'حي ' + hits[0][1]['ar']
        return None, None, out(c.t(f'**{dname}** موجود في أكثر من مدينة، في أي مدينة؟', f'**{hits[0][1]["en"]}** is in more than one city — which one?'),
                               chips=[f'{h[1]["ar"]} {h[0]}' if c.ar else f'{h[1]["en"]} {PLACES[h[0]]["en"]}' for h in hits[:4]])
    if hits:
        city, d = hits[0]
        return d['lat'], d['lng'], c.t(f'من {d["ar"]} في {city}', f'from {d["en"]}, {PLACES[city]["en"]}')
    if city and any(_has(norm(c.text), norm(w)) for w in CENTER_WORDS):
        p = PLACES[city]
        return p['lat'], p['lng'], c.t(f'من وسط {city}', f'from central {p["en"]}')
    if city:
        p = PLACES[city]
        again = c.state.get('ask') == 'district' and c.state.get('city') == city and not c.city
        return None, None, out(
            c.t((f'ما لقيت حي بهالاسم في {city} 🤔 تأكد من الاسم، أو ' if again else f'تمام، {city} 👍 في أي حي؟ اكتب اسم الحي، أو ')
                + 'اضغط **📍 استخدم موقعي**.',
                (f"I couldn't find that district in {p['en']} 🤔 check the name, or " if again else f'Great, {p["en"]} 👍 which district? Type it, or ')
                + 'tap **📍 Use my location**.'),
            actions=[locate(c)], chips=[c.t(f'وسط {city}', f'Central {p["en"]}')], state={'ask': 'district', 'city': city})
    return None, None, out(c.t('وش مدينتك وحيّك؟ 🏙️ مثل: **الرياض حي النرجس**\nأو اضغط **📍 استخدم موقعي** وأحدد لك أقرب بنك بالضبط.',
                               'Which city and district? 🏙️ e.g. **Riyadh, Al Narjis** — or tap **📍 Use my location**.'),
                           actions=[locate(c)], chips=list(CITIES) if c.ar else list(CITY_EN.values()), state={'ask': 'city'})


def bank_lines(c, db, lat, lng, n, bt=None):
    lines = []
    for b in db['banks_near'](lat, lng, n):
        units = db['live_stock'](b['id']).get(bt, 0) if bt else None
        lines.append(f'• **{b["name"]}**\n  📍 {b["km"]:.1f} {c.t("كم", "km")}' + (c.t(f' · 🩸 {units} وحدة {ltr(bt)}', f' · 🩸 {units} units of {bt}') if bt else ''))
    return '\n'.join(lines)


@handler('visitor.nearest')
def _v_nearest(c, db):
    lat, lng, where = where_from(c)
    if lat is None:
        return where
    return out(c.t(f'أقرب بنوك الدم {where}:\n{bank_lines(c, db, lat, lng, 4)}', f'Nearest blood banks {where}:\n{bank_lines(c, db, lat, lng, 4)}'),
               actions=[action(c, 'auth', 'سجّل واحجز موعد', 'Sign up & book')], chips=[c.t('مين يقدر يتبرع؟', 'Who can donate?')])


@handler('donor.nearest')
def _d_nearest(c, db):
    me = donor_row(c, db)
    lat, lng, where = where_from(c) if (c.point or c.city or c.state.get('city') or find_districts(c.text)) else (None, None, None)
    if lat is None and where is None and me and me['latitude'] is not None:  # Fall back to registered location
        lat, lng, where = float(me['latitude']), float(me['longitude']), c.t('من موقعك المسجّل', 'from your saved location')
    if lat is None:
        return where or where_from(c)[2]
    t = me['blood_type'] if me else None
    return out(c.t(f'أقرب البنوك {where}:\n{bank_lines(c, db, lat, lng, 3, t)}\n\nتبي مكان ثاني؟ اكتب المدينة والحي، أو اضغط **📍 استخدم موقعي**.',
                   f'Nearest banks {where}:\n{bank_lines(c, db, lat, lng, 3, t)}\n\nAnother place? Type the city and district, or use your location.'),
               actions=[action(c, 'donor', 'احجز موعد', 'Book', 'appointment'), locate(c)])


@handler('visitor.needed')
def _needed(c, db):
    s = db['national_stock']()
    low = sorted((x for x in s if x['percent'] < 100), key=lambda x: x['percent'])[:3]
    if not low:
        return out(c.t('✅ مخزون كل الفصائل كافي الحين في البنوك. ومع ذلك تبرعك يحمي المخزون لأي طارئ 🩸',
                       '✅ All blood types are well stocked right now.'),
                   actions=[action(c, 'auth', 'سجّل كمتبرع', 'Sign up')] if c.role == 'visitor' else [])
    lines = '\n'.join(f'• **{ltr(x["type"])}** — المخزون {x["percent"]}% من المطلوب' if c.ar else
                      f'• **{x["type"]}** — stock at {x["percent"]}% of target' for x in low)
    return out(c.t(f'الفصائل الأكثر احتياجًا الحين في كل البنوك:\n{lines}\n\nلو فصيلتك منها، تبرعك يفرق كثير 🩸',
                   f'Most needed right now across all banks:\n{lines}'),
               actions=[action(c, 'auth', 'سجّل كمتبرع', 'Sign up')] if c.role == 'visitor' else
               [action(c, 'donor', 'احجز موعد', 'Book', 'appointment')])


# ---------- Donor ----------
def donor_row(c, db):
    r = db['query']("""SELECT u.full_name, d.blood_type, d.points, d.latitude, d.longitude FROM donor d
                       JOIN `user` u ON u.national_id = d.national_id WHERE d.national_id = %s""", (c.uid,))
    return r[0] if r else None


@handler('donor.eligibility')
def _eligibility(c, db):
    me = donor_row(c, db)
    if not me:
        return out(c.t('ما لقيت حسابك، سجّل دخول من جديد.', "Couldn't find your account — please log in again."))
    ok, nxt = db['donor_eligibility'](c.uid)
    first = me['full_name'].split()[0]
    if ok:
        return out(c.t(f'أبشر يا {first} ✅ **تقدر تتبرع الحين.** فصيلتك {ltr(me["blood_type"])}.',
                       f'Good news {first} ✅ **you can donate now.** Your type is {me["blood_type"]}.'),
                   actions=[action(c, 'donor', 'احجز موعد', 'Book an appointment', 'appointment')])
    days = (nxt - date.today()).days
    return out(c.t(f'للحين لا يا {first} ⏳ لازم يمر 8 أسابيع بين كل تبرع.\nتقدر تتبرع من **{fdate(nxt, "ar")}** (باقي **{days}** يوم).',
                   f'Not yet {first} ⏳ — you can donate again from **{fdate(nxt, "en")}** ({days} days).'),
               chips=[c.t('نصايح قبل التبرع', 'Tips')])


@handler('donor.appointment')
def _appt(c, db):
    r = db['query']("""SELECT a.appt_date, a.appt_time, b.name FROM appointment a JOIN blood_bank b ON b.bank_id = a.bank_id
                       WHERE a.donor_id = %s AND a.status = 'waiting' AND a.appt_date >= CURDATE() ORDER BY a.appt_date LIMIT 1""", (c.uid,))
    if not r:
        return out(c.t('ما عندك موعد قادم. تقدر تحجز من صفحة **حجز موعد** 📅', 'No upcoming appointment. Book one from **Book appointment** 📅'),
                   actions=[action(c, 'donor', 'احجز موعد', 'Book', 'appointment')])
    a = r[0]
    when = c.t('اليوم' if a['appt_date'] == date.today() else 'بكرة' if a['appt_date'] == date.today() + timedelta(days=1) else fdate(a['appt_date'], 'ar'),
               fdate(a['appt_date'], 'en'))
    return out(c.t(f'📅 موعدك **{when}** الساعة **{hm(a["appt_time"])}**\n🏥 في **{a["name"]}**\n\nلا تنسى هويتك، واشرب ماء كثير قبلها 💧\n'
                   'لو تبي تغيّر الموعد كلّم البنك أو احجز من جديد بعد ما يمر.',
                   f'📅 **{when}** at **{hm(a["appt_time"])}** — **{a["name"]}**. Bring your ID and drink water 💧'),
               actions=[action(c, 'donor', 'تفاصيل موعدي', 'View appointment', 'appointment')])


@handler('donor.urgent')
def _urgent(c, db):
    rows = db['query']("""SELECT n.message, b.name FROM receives_notif rn JOIN notification n ON n.notification_id = rn.notification_id
                          JOIN blood_bank b ON b.bank_id = n.bank_id
                          WHERE rn.donor_id = %s AND rn.response = 'no_response' AND n.created_at >= NOW() - INTERVAL 3 DAY
                          ORDER BY n.created_at DESC LIMIT 3""", (c.uid,))
    if not rows:
        return out(c.t('ما فيه طلبات عاجلة لك الحين 🤍 أول ما بنك قريب يحتاج فصيلتك بيوصلك نداء.',
                       'No urgent requests for you right now 🤍'))
    lines = '\n'.join(f'• {"طلب مريض" if "REQ-" in r["message"] else "نقص مخزون"} — **{r["name"]}**' if c.ar else
                      f'• {"Patient request" if "REQ-" in r["message"] else "Low stock"} — **{r["name"]}**' for r in rows)
    return out(c.t(f'🔔 عندك **{len(rows)}** نداء:\n{lines}\n\nاضغط **أنا متاح** واحجز عند نفس البنك.', f'🔔 {len(rows)} call(s):\n{lines}'),
               actions=[action(c, 'donor', 'شوف الطلبات العاجلة', 'Open urgent requests', 'urgent')])


@handler('donor.points')
def _points(c, db):
    me = donor_row(c, db)
    if not me:
        return out(c.t('ما لقيت حسابك.', 'Account not found.'))
    hist = db['query']("""SELECT a.appt_date, b.name FROM appointment a JOIN blood_bank b ON b.bank_id = a.bank_id
                          WHERE a.donor_id = %s AND a.status = 'donated' ORDER BY a.appt_date DESC LIMIT 3""", (c.uid,))
    n = me['points'] // 50
    lines = '\n'.join(f'• {fdate(h["appt_date"], c.lang)} — {h["name"]}' for h in hist)
    return out(c.t(f'⭐ نقاطك: **{me["points"]}**\n🩸 عدد تبرعاتك: **{n}**' + (f'\n\nآخر تبرعاتك عندنا:\n{lines}' if hist else '')
                   + '\n\nكل تبرع = 50 نقطة، وكل تبرع ممكن ينقذ حتى 3 أرواح 🤍',
                   f'⭐ Points: **{me["points"]}** · 🩸 Donations: **{n}**' + (f'\n{lines}' if hist else '')),
               actions=[action(c, 'donor', 'سجل التبرعات', 'Donation history', 'history')])


@handler('donor.tips')
def _tips(c, db):
    return out(c.t('**قبل التبرع:**\n• نام كويس الليلة اللي قبل\n• اشرب ماء كثير\n• كل وجبة خفيفة، وابعد عن الدسم\n• جيب هويتك\n\n'
                   '**بعد التبرع (وزارة الصحة):**\n• ارتاح وكل وجبة خفيفة، وما تطلع إلا بعد 10–15 دقيقة\n• لا تسوي مجهود قوي ولا تشيل أشياء ثقيلة لمدة **5 ساعات**\n'
                   '• لو دخت: انسدح وارفع رجولك\n• أكثر من السوائل',
                   '**Before:** sleep well, drink water, eat a light meal, bring ID.\n**After (MOH):** rest and have a snack, leave after 10–15 min, '
                   'avoid strenuous activity and heavy lifting for **5 hours**, if dizzy lie down with your legs raised, drink plenty of fluids.'),
               chips=[c.t('تعبان؟ أقدر أتبرع؟', 'Unwell — can I donate?')])


# ---------- Health (source: MOH blood donation awareness) ----------
HEALTH_TOPICS = [  # (topic, keywords)
    ('infectious', ['ايدز', 'hiv', 'كبد', 'hepatitis', 'زهري', 'syphilis', 'ملاريا', 'malaria']),
    ('chronic', ['سكر', 'سكري', 'السكر', 'السكري', 'diabetes', 'diabetic', 'سرطان', 'cancer', 'مزمن', 'chronic', 'ضغطي مرتفع', 'ضغط مرتفع',
                 'high blood pressure', 'hypertension', 'عندي ضغط', 'علاج للضغط', 'علاج الضغط', 'ربو', 'asthma']),
    ('anemia', ['فقر دم', 'فقر الدم', 'انيميا', 'anemia', 'anaemia', 'هيموجلوبين', 'الهيموجلوبين', 'hemoglobin', 'حديد', 'iron']),
    ('dizzy', ['دخت', 'دوخه', 'دوخة', 'دايخ', 'دوار', 'اغمى', 'اغماء', 'dizzy', 'faint', 'fainted', 'ضغطي نازل']),
    ('pregnancy', ['حامل', 'حمل', 'مرضعه', 'رضاعه', 'ارضع', 'ولاده', 'ولدت', 'نفاس', 'pregnant', 'pregnancy', 'breastfeeding', 'gave birth']),
    ('procedure', ['عمليه', 'جراحه', 'خلعت', 'خلع', 'ضرس', 'اسنان', 'حجامه', 'وشم', 'تاتو', 'surgery', 'operation', 'tooth', 'dental',
                   'tattoo', 'cupping', 'piercing']),
    ('meds', ['مضاد', 'دواء', 'ادويه', 'علاج', 'حبوب', 'antibiotic', 'antibiotics', 'medication', 'medicine', 'pills', 'treatment']),
    ('sick', ['تعبت', 'تعبان', 'تعبانه', 'تعبانة', 'مريض', 'مريضه', 'مرضت', 'حراره', 'حرارة', 'حمى', 'سخونه', 'زكام', 'انفلونزا', 'رشح', 'كحه', 'برد',
              'كورونا', 'التهاب', 'صداع', 'اسهال', 'fever', 'sick', 'cold', 'flu', 'ill', 'cough', 'covid', 'headache', 'unwell', 'tired', 'weak']),
]
MOH_NOTE = ('\n\n💡 معلومات عامة من **وزارة الصحة**، والقرار النهائي لطبيب بنك الدم بعد الفحص. لاستشارة صحية: **{p}**',
            '\n\n💡 General information from the **Ministry of Health** — the blood bank doctor makes the final call. Health advice: **{p}**')


def health_topic(text):
    t = ' ' + norm(text) + ' '
    for topic, words in HEALTH_TOPICS:
        if any(_has(t, norm(w)) for w in words):
            return topic
    return None


@handler('info.health')
def _health(c, db):
    topic = health_topic(c.text)
    ago = TIME_AGO.search(norm(c.text))
    when = c.t(f'مدام تعبك كان {ago.group(0)}، ', 'Since it was a while ago, ') if ago and topic in ('sick', None) else ''
    salam = c.t(f'سلامتك{c.hi("يا ")} 🤍 ما تشوف شر.\n', f'Sorry to hear that{c.hi()} 🤍\n')
    R = {
        'sick': c.t(f'{salam}{when}المهم حالتك الحين:\n'
                    '• حسب **وزارة الصحة** لازم المتبرع يكون **بصحة جيدة**، و**حرارته ما تزيد عن 37** يوم التبرع\n'
                    '• لو لسا فيك أعراض (حرارة، كحة، زكام…) ← أجّل التبرع لين تتعافى تمامًا\n'
                    '• لو تعافيت وصرت طيب ← تقدر تروح، والبنك يفحصك قبل التبرع (الحرارة والنبض والضغط والهيموجلوبين) ويقرر\n'
                    '• لو أخذت مضاد حيوي أو أي علاج ← اذكره في استبيان ما قبل التبرع',
                    f'{salam}Per the **Ministry of Health**, donors must be **in good health** with a temperature **not above 37°C**.\n'
                    '• Still have symptoms (fever, cough, cold)? → wait until you fully recover\n'
                    '• Fully recovered? → you can go; the bank checks temperature, pulse, blood pressure and hemoglobin first\n'
                    '• Took antibiotics or other medication? → mention it in the pre-donation questionnaire'),
        'meds': c.t(f'{salam}بعض الأدوية تأجّل التبرع وبعضها عادي، والمدة تختلف حسب الدواء وسببه — عشان كذا ما أقدر أعطيك رقم ثابت.\n'
                    '• اذكر اسم الدواء وسببه في **استبيان ما قبل التبرع**\n• طبيب بنك الدم يقرر إذا تقدر تتبرع الحين أو تنتظر\n'
                    '• وحسب وزارة الصحة لازم تكون **بصحة جيدة** يوم التبرع',
                    f'{salam}Some medicines delay donation and others don\'t — it depends on the drug and the reason, so there is no single rule.\n'
                    '• Mention it in the **pre-donation questionnaire**\n• The blood bank doctor decides\n• MOH requires you to be **in good health** on the day'),
        'chronic': c.t(f'{salam}صفحة **وزارة الصحة** تذكر **الأمراض المزمنة (مثل السكري والضغط والسرطان)** ضمن الحالات اللي ما يُسمح لها بالتبرع.\n'
                       '• تقييم حالتك بالضبط (نوع العلاج واستقرار الحالة) يرجع لطبيب بنك الدم\n'
                       '• ولو ما تقدر تتبرع، تقدر تساعد بإنك تشجع أهلك وأصحابك يسجلون في قطرة حياة 🤍',
                       f'{salam}The **MOH** page lists **chronic diseases (e.g. diabetes, hypertension, cancer)** among conditions not allowed to donate.\n'
                       '• Your exact case (treatment, stability) is assessed by the blood bank doctor\n'
                       '• If you can\'t donate, you can still help by encouraging family and friends to sign up 🤍'),
        'anemia': c.t(f'{salam}حسب **وزارة الصحة**:\n• **فقر الدم الحاد** من الحالات اللي ما يُسمح لها بالتبرع\n'
                      '• الهيموجلوبين المطلوب: **14–17** للرجال و **12–14** للنساء\n'
                      '• البنك يقيس الهيموجلوبين قبل التبرع بنقطة دم من إصبعك، فلو كان أقل يأجلون تبرعك لين يتحسن',
                      f'{salam}Per the **MOH**:\n• **Severe anemia** is a reason not to donate\n• Required hemoglobin: **14–17** (men), **12–14** (women)\n'
                      '• The bank checks it with a finger-prick before donating and defers you if it\'s low'),
        'dizzy': c.t(f'{salam}الدوخة بعد التبرع تصير أحيانًا. نصايح **وزارة الصحة**:\n• **انسدح وارفع رجولك** لين تروح الدوخة\n• أكثر من السوائل وكل وجبة خفيفة\n'
                     '• لا تسوي مجهود قوي ولا تشيل أشياء ثقيلة لمدة **5 ساعات** بعد التبرع\n• لو ما تحسنت أو تكررت ← راجع الطبيب',
                     f'{salam}Dizziness after donating can happen. **MOH** advice:\n• **Lie down and raise your legs**\n• Drink plenty of fluids and have a snack\n'
                     '• Avoid strenuous activity and heavy lifting for **5 hours**\n• If it doesn\'t improve → see a doctor'),
        'pregnancy': c.t(f'{salam}خلال **الحمل والرضاعة وبعد الولادة** يتأجل التبرع عادةً عشان صحتك وصحة الطفل.\n'
                         '• المدة تحددها طبيبة/طبيب بنك الدم، فاسألهم قبل ما تحجزين\n• وتقدرين تساعدين بإنك تشجعين غيرك يتبرع 🤍',
                         f'{salam}Donation is usually deferred during **pregnancy, breastfeeding and after delivery**.\n'
                         '• The blood bank doctor sets the waiting period — ask before booking'),
        'procedure': c.t(f'{salam}**العمليات، وخلع الأسنان، والحجامة، والوشم** تحتاج فترة انتظار قبل التبرع، والمدة تختلف حسب الحالة — '
                         'عشان كذا ما أعطيك رقم بدون مصدر رسمي.\n• اذكرها في **استبيان ما قبل التبرع**\n• طبيب بنك الدم يحدد متى تقدر تتبرع',
                         f'{salam}**Surgery, tooth extraction, cupping and tattoos** need a waiting period that depends on the case.\n'
                         '• Mention it in the **pre-donation questionnaire**\n• The blood bank doctor will tell you when you can donate'),
        'infectious': c.t('حسب **وزارة الصحة**، **الأمراض المعدية** (مثل الإيدز، والتهاب الكبد ب و ج، والزهري، والملاريا) من الحالات اللي ما يُسمح لها بالتبرع، '
                          'عشان سلامة المريض اللي بياخذ الدم 🤍\n• ولو عندك سؤال عن حالتك بالضبط، استشر طبيبك',
                          'Per the **MOH**, **infectious diseases** (e.g. HIV, hepatitis B and C, syphilis, malaria) are not allowed to donate, '
                          'to protect the patient 🤍'),
    }
    general = c.t(f'{salam}شروط **وزارة الصحة** الصحية للتبرع:\n• بصحة جيدة وما عندك أمراض معدية\n• الحرارة ما تزيد عن 37\n'
                  '• النبض 50–100 والضغط والهيموجلوبين طبيعية (يقيسونها لك قبل التبرع)\n'
                  '• ما يتبرع: الأمراض المعدية، وأمراض الدم الوراثية، وفقر الدم الحاد، والأمراض المزمنة (السكري والضغط والسرطان)\n\n'
                  'قل لي وش اللي فيك بالضبط (حرارة؟ دواء؟ عملية؟) وأوضح لك أكثر.',
                  f'{salam}**MOH** health conditions for donating: in good health with no infectious disease, temperature ≤ 37°C, normal pulse, '
                  'blood pressure and hemoglobin (checked before donating). Not allowed: infectious diseases, inherited blood disorders, severe anemia, '
                  'chronic diseases (diabetes, hypertension, cancer).\n\nTell me more (fever? medicine? surgery?) and I\'ll explain.')
    body = R.get(topic, general)
    return out(body + c.t(*MOH_NOTE).format(p=MOH_PHONE),
               chips=[c.t('شروط التبرع', 'Donation requirements'), c.t('نصايح قبل وبعد التبرع', 'Before & after tips')] if c.role == 'donor' else
               [c.t('مين يقدر يتبرع؟', 'Who can donate?')])


# ---------- Blood bank ----------
def bank_levels(c, db):
    stock, levels = db['bank_stock'](c.uid), db['stock_levels'](c.uid)
    return [{'type': t, 'units': stock.get(t, 0), 'target': levels[t][0], 'safety': levels[t][1]} for t in db['types']]


@handler('bank.low')
def _low(c, db):
    rows = bank_levels(c, db)
    low = [r for r in rows if r['units'] < r['safety']]
    near = [r for r in rows if r['safety'] <= r['units'] < r['target']]
    if not low and not near:
        return out(c.t('✅ كل الفصائل فوق المستوى المطلوب. المخزون ممتاز.', '✅ All types are at or above target.'))
    txt = ''
    if low:
        txt += c.t('🔴 **تحت حد الأمان:**\n', '🔴 **Below safety:**\n') + '\n'.join(
            f'• {ltr(r["type"])}: {r["units"]} وحدة (حد الأمان {r["safety"]})' if c.ar else f'• {r["type"]}: {r["units"]} (safety {r["safety"]})' for r in low)
    if near:
        txt += ('\n\n' if low else '') + c.t('🟠 **أقل من المطلوب:**\n', '🟠 **Below target:**\n') + '\n'.join(
            f'• {ltr(r["type"])}: {r["units"]} من {r["target"]}' if c.ar else f'• {r["type"]}: {r["units"]} of {r["target"]}' for r in near)
    return out(txt, actions=[action(c, 'bank', 'افتح المخزون', 'Open inventory', 'inventory')], chips=[c.t('تنبؤ النقص', 'Shortage forecast')])


@handler('bank.stock_type')
def _stock_type(c, db):
    if not c.bt:
        return out(c.t('أي فصيلة؟', 'Which type?'), chips=list(BLOOD_TYPES))
    r = next(x for x in bank_levels(c, db) if x['type'] == c.bt)
    state = c.t('🔴 تحت حد الأمان' if r['units'] < r['safety'] else '🟠 أقل من المطلوب' if r['units'] < r['target'] else '🟢 ممتاز',
                'below safety' if r['units'] < r['safety'] else 'below target' if r['units'] < r['target'] else 'good')
    return out(c.t(f'فصيلة **{ltr(c.bt)}**: **{r["units"]}** وحدة — {state}\n(حد الأمان {r["safety"]} · المطلوب {r["target"]})',
                   f'**{c.bt}**: **{r["units"]}** units — {state} (safety {r["safety"]}, target {r["target"]})'),
               actions=[action(c, 'bank', 'افتح المخزون', 'Open inventory', 'inventory')])


@handler('bank.forecast')
def _forecast(c, db):
    f = db['forecast'](c.uid)
    if not f['shortage']:
        return out(c.t('🔮 المودل ما يتوقع نقص في أي فصيلة خلال الأسبوع الجاي ✅', '🔮 No shortage expected next week ✅'))
    lines = '\n'.join(f'• **{ltr(s["type"])}** — نقص خلال {s["days"]} {"يوم" if s["days"] == 1 else "أيام"} (ثقة {s["confidence"]}%)' if c.ar else
                      f'• **{s["type"]}** — within {s["days"]} day(s) ({s["confidence"]}% confidence)' for s in f['shortage'])
    top = max(f['week'].items(), key=lambda x: x[1])
    return out(c.t(f'🔮 **تنبؤ النقص:**\n{lines}\n\n📈 أكثر فصيلة متوقع طلبها هالأسبوع: {ltr(top[0])} ({top[1]} وحدة)\n'
                   'تقدر تستدعي المتبرعين القريبين من صفحة المخزون.',
                   f'🔮 **Shortage forecast:**\n{lines}\n\n📈 Highest expected demand: {top[0]} ({top[1]} units)'),
               actions=[action(c, 'bank', 'افتح المخزون', 'Open inventory', 'inventory')])


@handler('bank.requests')
def _b_requests(c, db):
    rows = db['query']("""SELECT r.request_id, r.blood_type, r.units_requested, r.priority, r.status, h.name FROM blood_request r
                          JOIN patient p ON p.patient_id = r.patient_id JOIN hospital h ON h.license_no = p.license_no
                          WHERE r.bank_id = %s AND r.status IN ('sent', 'searching', 'donor_call', 'reserved', 'preparing')
                          ORDER BY r.priority = 'very_urgent' DESC, r.request_date LIMIT 5""", (c.uid,))
    if not rows:
        return out(c.t('📭 ما فيه طلبات تنتظرك الحين.', '📭 No pending requests.'))
    st = REQ_AR if c.ar else REQ_EN
    lines = '\n'.join(f'• {"⚡ " if r["priority"] == "very_urgent" else ""}REQ-{r["request_id"]} · {ltr(r["blood_type"])} · {r["units_requested"]} '
                      f'{c.t("وحدات", "units")} · {r["name"]} — {st[r["status"]]}' for r in rows)
    return out(c.t(f'📥 عندك **{len(rows)}** طلب يحتاج متابعة:\n{lines}', f'📥 **{len(rows)}** request(s):\n{lines}'),
               actions=[action(c, 'bank', 'الطلبات الواردة', 'Incoming requests', 'requests')])


@handler('bank.appointments')
def _b_appts(c, db):
    rows = db['query']("""SELECT a.appt_time, a.status, u.full_name, d.blood_type FROM appointment a
                          JOIN donor d ON d.national_id = a.donor_id JOIN `user` u ON u.national_id = a.donor_id
                          WHERE a.bank_id = %s AND a.appt_date = CURDATE() ORDER BY a.appt_time""", (c.uid,))
    if not rows:
        return out(c.t('📅 ما فيه مواعيد اليوم.', '📅 No appointments today.'))
    icon = {'waiting': '⏳', 'donated': '✅', 'no_show': '❌', 'cancelled': '❌'}
    lines = '\n'.join(f'• {hm(r["appt_time"])} — {r["full_name"]} ({ltr(r["blood_type"])}) {icon[r["status"]]}' for r in rows)
    done = sum(r['status'] == 'donated' for r in rows)
    return out(c.t(f'📅 مواعيد اليوم (**{len(rows)}** · تبرع منهم {done}):\n{lines}', f"📅 Today's appointments ({len(rows)}, {done} donated):\n{lines}"),
               actions=[action(c, 'bank', 'مواعيد المتبرعين', 'Appointments', 'appointments')])


@handler('bank.expiring')
def _expiring(c, db):
    rows = db['query']("""SELECT blood_type, COUNT(*) AS n, MIN(DATEDIFF(expiry_date, CURDATE())) AS d FROM blood_unit
                          WHERE bank_id = %s AND status = 'available' AND expiry_date BETWEEN CURDATE() AND CURDATE() + INTERVAL 7 DAY
                          GROUP BY blood_type ORDER BY d""", (c.uid,))
    if not rows:
        return out(c.t('✅ ما فيه وحدات تنتهي صلاحيتها خلال 7 أيام.', '✅ Nothing expires within 7 days.'))
    lines = '\n'.join(f'• {ltr(r["blood_type"])}: {r["n"]} وحدة — أقربها بعد {r["d"]} يوم' if c.ar else
                      f'• {r["blood_type"]}: {r["n"]} unit(s) — first in {r["d"]} day(s)' for r in rows)
    return out(c.t(f'⏳ **وحدات تنتهي خلال أسبوع:**\n{lines}\n\n💡 اصرف الأقرب انتهاءً أول عشان نقلل الهدر.',
                   f'⏳ **Expiring within 7 days:**\n{lines}'),
               actions=[action(c, 'bank', 'افتح المخزون', 'Open inventory', 'inventory')])


@handler('bank.calls')
def _calls(c, db):
    r = db['query']("""SELECT COUNT(DISTINCT n.notification_id) AS calls, COUNT(rn.donor_id) AS sent,
                              COALESCE(SUM(rn.response = 'accepted'), 0) AS ok, COALESCE(SUM(n.message LIKE '%%REQ-%%'), 0) AS req
                       FROM notification n LEFT JOIN receives_notif rn ON rn.notification_id = n.notification_id
                       WHERE n.bank_id = %s AND n.created_at >= NOW() - INTERVAL 7 DAY""", (c.uid,))[0]
    if not r['calls']:
        return out(c.t('📣 ما سويت نداءات آخر 7 أيام.', '📣 No calls in the last 7 days.'))
    return out(c.t(f'📣 **آخر 7 أيام:**\n• {r["calls"]} نداء\n• وصل لـ **{r["sent"]}** متبرع\n• وافق **{int(r["ok"])}** ✓',
                   f'📣 **Last 7 days:** {r["calls"]} calls · reached **{r["sent"]}** donors · **{int(r["ok"])}** accepted'),
               actions=[action(c, 'bank', 'النداءات', 'Calls', 'appointments')])


# ---------- Hospital ----------
@handler('hospital.requests')
def _h_requests(c, db):
    rows = db['query']("""SELECT r.request_id, r.blood_type, r.units_requested, r.status, b.name FROM blood_request r
                          JOIN patient p ON p.patient_id = r.patient_id LEFT JOIN blood_bank b ON b.bank_id = r.bank_id
                          WHERE p.license_no = %s ORDER BY r.request_date DESC LIMIT 5""", (c.uid,))
    if not rows:
        return out(c.t('📋 ما أرسلت طلبات للحين.', '📋 No requests yet.'), actions=[action(c, 'hospital', 'طلب دم جديد', 'New request', 'request')])
    st = REQ_AR if c.ar else REQ_EN
    lines = '\n'.join(f'• REQ-{r["request_id"]} · {ltr(r["blood_type"])} · {r["units_requested"]} — **{st[r["status"]]}**'
                      + (f' ({r["name"]})' if r['name'] and r['status'] not in ('sent', 'searching', 'donor_call') else '') for r in rows)
    return out(c.t(f'📋 آخر طلباتك:\n{lines}', f'📋 Latest requests:\n{lines}'),
               actions=[action(c, 'hospital', 'سجل الطلبات', 'Request history', 'history')])


@handler('hospital.find')
def _find(c, db):
    """Deprecated: banks are selected automatically."""
    what = c.t(f' فصيلة **{ltr(c.bt)}**', f' **{c.bt}**') if c.bt else ''
    return out(c.t(f'ما تحتاج تدوّر بنفسك{what} 👌\nأرسل **طلب دم جديد**، و**النظام يختار البنك تلقائيًا**: أقرب بنك عنده الكمية ويبقى بعدها فوق حد الأمان، '
                   'ولو ما فيه مخزون كافي ينادي المتبرعين القريبين المناسبين.',
                   f"No need to search yourself{what} 👌 Send a **new blood request** and **the system picks the bank automatically** — the nearest bank "
                   'that has enough units and stays above its safety level, or it calls nearby matching donors.'),
               actions=[action(c, 'hospital', 'طلب دم جديد', 'New blood request', 'request')], chips=[c.t('عاجل أو عاجل جدًا؟', 'Urgent vs very urgent')])


@handler('hospital.urgency')
def _urgency(c, db):
    return out(c.t('**عاجل:** المريض يحتاج الدم خلال ساعات — النظام يحجز من نفس الفصيلة بس.\n\n'
                   '**عاجل جدًا ⚡:** حالة حرجة وفورية — لو نفس الفصيلة ما كفت، النظام يكمّل من **الفصائل المتوافقة** (و O- آخر شي)، '
                   'وطلبك يتقدم على غيره في قائمة البنك.',
                   '**Urgent:** needed within hours, same type only. **Very urgent ⚡:** critical — may use compatible types and jumps the queue.'))


@handler('hospital.how')
def _how_request(c, db):
    return out(c.t('1. افتح **طلب دم** من القائمة\n2. اكتب اسم المريض ورقم ملفه\n3. اختر الفصيلة وعدد الوحدات (1–20) والأولوية\n'
                   '4. اضغط **إرسال الطلب** ← النظام يحجز من أقرب بنك عنده كفاية\n5. تابع الحالة من **سجل الطلبات**، وأكّد الاستلام ونقل الدم',
                   'Open **Request blood**, fill patient, type, units and priority, then **Submit** — the system reserves from the nearest suitable bank.'),
               actions=[action(c, 'hospital', 'طلب دم جديد', 'New request', 'request')])


# ============================ Entry point ============================
def service_chips(c):
    return [ar if c.ar else en for _, _, ar, en in SERVICES[c.role]]


def services(role, lang):
    return [{'id': i, 'icon': icon, 'label': ar if lang == 'ar' else en} for i, icon, ar, en in SERVICES.get(role, [])]


def fallback(c):
    return out(c.t(pick('آسف، ما فهمت عليك 🙏 جرّب تختار من الخدمات، أو اكتب سؤالك بطريقة ثانية.',
                        f'ممكن توضّح أكثر{c.hi("يا ")}؟ 🤔 أنا أفهم أسئلة التبرع والمنصة، أو اختر خدمة من تحت.',
                        'ما وصلتني الفكرة 😅 جرّب بكلمات ثانية، ولو تبي أحد من الفريق اختر **تواصل مع الدعم**.'),
                   pick("Sorry, I didn't get that 🙏 Try a service below or rephrase.", 'Could you say that differently? 🤔 Or pick a service below.')),
               chips=service_chips(c)[:3] + [c.t('تواصل مع الدعم', 'Contact support')])


NEAREST = ('visitor.nearest', 'donor.nearest')
USES_TYPE = ('info.compatibility', 'bank.stock_type', 'hospital.find')  # Services that ask for a blood type

# Single-word small talk
SMALL_TALK = {
    'common.ok': ['تمام', 'اوكي', 'اوك', 'طيب', 'زين', 'ماشي', 'فهمت', 'ايه', 'اي', 'ايوه', 'نعم', 'خلاص', 'تم', 'اكيد', 'ان شاء الله', 'ابشر', 'تمام فهمت',
                  'وصلت', 'مفهوم', 'اوكي تمام', 'تمام تمام', 'طيب تمام', 'زين كذا', 'تمام الله يعطيك العافيه', 'ok', 'okay', 'k', 'yes', 'yeah', 'yep', 'alright',
                  'got it', 'sure', 'fine', 'understood', 'cool', 'i see', 'noted', 'ok got it', 'okay got it'],
    'common.compliment': ['شاطر', 'كفو', 'كفو والله', 'والله انك كفو', 'انت رهيب', 'رهيب', 'حلو', 'حلو مره', 'ممتاز', 'احسنت', 'ذكي', 'انت ذكي', 'ابدعت', 'جميل',
                          'روعه', 'يا حلوك', 'عجبتني', 'انت مفيد', 'ما شاء الله عليك', 'ما شاء الله', 'برافو', 'اسطوره', 'فنان', 'وحش', 'يا سلام',
                          'good job', 'smart', 'you are smart', 'awesome', 'great', 'nice', 'you are helpful', 'well done', 'amazing', 'love it',
                          'you are the best', 'brilliant', 'excellent', 'you are awesome', 'perfect', 'wow'],
    'common.bye': ['باي', 'باي باي', 'مع السلامه', 'يلا باي', 'سلام', 'bye', 'bye bye', 'goodbye', 'see you', 'see ya'],
    'common.unwell': ['تعبت', 'تعبان', 'تعبانه', 'مريض', 'مريضه', 'سلامتك'],
}
_SMALL = {normalize(p): i for i, ps in SMALL_TALK.items() for p in ps}


def reply(body, db):
    """Handle a chat message or service button; returns reply, actions, chips and state."""
    role = body.get('role') if body.get('role') in SERVICES else 'visitor'
    text = (body.get('text') or '').strip()[:300]
    # Reply in the message language; buttons in the site language
    lang = detect_lang(text, 'en' if body.get('lang') == 'en' else 'ar') if text else ('en' if body.get('lang') == 'en' else 'ar')
    uid = body.get('uid') if role != 'visitor' else None
    if role != 'visitor' and not uid:
        role = 'visitor'
    point = body.get('point') if isinstance(body.get('point'), dict) and 'lat' in body['point'] else None
    state = body.get('state') if isinstance(body.get('state'), dict) else {}
    last = body.get('last') if body.get('last') in INTENTS else None
    intent, engine, conf = body.get('service'), 'service', None
    bt, city = find_blood_type(text), find_city(text)
    if not intent and text:
        # Suggestion chip -> service
        by_label = {lbl: i for i, _, ar, en in SERVICES[role] for lbl in (ar, en)}
        intent = by_label.get(text)
        # Follow-up to 'which district/city?'
        waiting = last in NEAREST and state.get('ask')
        if not intent and waiting and (city or find_districts(text, state.get('city'))
                                       or any(_has(norm(text), norm(w)) for w in CENTER_WORDS)):
            intent = last
        # City + district in one message
        if not intent and city and role in ('visitor', 'donor') and len(norm(text).split()) <= 5 and find_districts(text, city):
            intent = f'{role}.nearest'
        # Follow-up with blood type or city only
        if not intent and len(norm(text).split()) <= 2 and (bt and last in USES_TYPE or city and last in NEAREST):
            intent = last
        if not intent:  # Small talk
            intent = _SMALL.get(norm(text))
            if intent == 'common.unwell' and role in ('visitor', 'donor'):
                intent = 'info.health'
            engine = 'rules' if intent else engine
        if not intent:
            intent, conf = predict(text, role)
            engine = 'model'
            if waiting and (not intent or conf < 0.5):  # Unknown district
                intent = last
    if not intent and bt:
        intent = 'bank.stock_type' if role == 'bank' else 'hospital.find' if role == 'hospital' else 'info.compatibility'
    if not intent and role in ('visitor', 'donor') and (city or find_districts(text)):
        intent = f'{role}.nearest'
    c = Ctx(role, uid, lang, bt, city, point, body.get('name'), text, state if intent == last else {})
    c.intent = intent
    if not intent or role not in INTENTS.get(intent, ()) or intent not in H:
        res, intent = fallback(c), None
    else:
        try:
            res = H[intent](c, db)
        except Exception as e:
            print(f'[chat] {intent}: {e}')
            res = out(c.t('صار خطأ وأنا أجيب البيانات، جرّب بعد شوي 🙏', 'Something went wrong — try again shortly 🙏'))
    return {**res, 'intent': intent, 'engine': engine, 'confidence': None if conf is None else round(conf, 2), 'lang': lang}


def status():
    """Chat model status."""
    cv = _METRICS.get('cross_validation', {})
    return {'model': bool(_M), 'algorithm': _METRICS.get('algorithm'), 'accuracy': cv.get('accuracy')}
