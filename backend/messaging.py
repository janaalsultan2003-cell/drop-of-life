"""Email notifications (Gmail SMTP), sent in a background thread.
If SMTP is not configured, emails are skipped and in-app notifications still work."""
import os
import re
import smtplib
import threading
from email.message import EmailMessage
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parent / '.env'


ENV_PROBLEM = None


def load_env():
    """Load backend/.env (system environment variables take precedence)."""
    global ENV_PROBLEM
    if not ENV_FILE.exists():
        near = [f.name for f in ENV_FILE.parent.glob('.env*') if f.name != '.env.example'] + \
               [f.name for f in ENV_FILE.parent.glob('env*')]
        ENV_PROBLEM = (f'ملف .env مو موجود في {ENV_FILE.parent} — فيه ملف باسم: {", ".join(near)} (لازم اسمه .env بالضبط)'
                       if near else f'ملف .env مو موجود في {ENV_FILE.parent}')
        return
    for line in ENV_FILE.read_text(encoding='utf-8-sig').splitlines():
        line = line.strip()
        if line.startswith('export '):
            line = line[7:]
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


load_env()

SMTP_HOST = os.getenv('SMTP_HOST', 'smtp.gmail.com')
SMTP_PORT = int(os.getenv('SMTP_PORT', '587'))
SMTP_TLS = os.getenv('SMTP_TLS', '1') != '0'
SMTP_USER = os.getenv('SMTP_USER', '')
SMTP_PASS = os.getenv('SMTP_PASS', '').replace(' ', '')  # App Passwords may contain spaces
MAIL_FROM = os.getenv('MAIL_FROM', SMTP_USER)

SITE_URL = os.getenv('SITE_URL', 'http://localhost:5173')

EMAIL_ON = bool(SMTP_USER and SMTP_PASS)
if not EMAIL_ON and not ENV_PROBLEM:
    ENV_PROBLEM = 'SMTP_USER أو SMTP_PASS فاضي في backend/.env' if ENV_FILE.exists() else ENV_PROBLEM
LAST_ERROR = None
print(f'[email] {"مفعّل ✓ من " + SMTP_USER if EMAIL_ON else "مطفي ✗ — " + str(ENV_PROBLEM)}')


# Reserved test domains are never emailed
TEST_DOMAINS = ('.invalid', '.test', '.example', '.localhost', '@example.com', '@example.org', '@example.net')


def deliverable(email):
    e = (email or '').strip().lower()
    return '@' in e and not e.endswith(TEST_DOMAINS)


def esc(x):
    return str(x).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def ltr(x):
    """Keep LTR value intact inside Arabic text."""
    return f'\u2066{x}\u2069'


def cell(v):
    """Render an LTR value."""
    v = esc(v)
    return v if re.search('[\u0600-\u06FF]', v) else f'<span dir="ltr" style="unicode-bidi:embed">{v}</span>'


def email_html(title, intro, details=(), code=None, button=None, note=None):
    """HTML email template."""
    rows = ''.join(f'''<tr><td style="padding:9px 0;color:#7a6a6c;font-size:13px;border-bottom:1px solid #f1e6e7">{esc(k)}</td>
        <td style="padding:9px 0;color:#2b1d1f;font-size:14px;font-weight:700;text-align:left;border-bottom:1px solid #f1e6e7">{cell(v)}</td></tr>'''
                   for k, v in details)
    table = f'<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 6px">{rows}</table>' if rows else ''
    code_box = (f'''<div style="margin:22px 0;text-align:center"><span style="display:inline-block;letter-spacing:10px;font-size:30px;font-weight:800;
        color:#b3122e;background:#fdf0f2;border:1px dashed #e7a3ae;border-radius:12px;padding:12px 18px 12px 8px">{esc(code)}</span></div>''' if code else '')
    label, url = button if button else (None, None)
    btn = (f'''<div style="margin:24px 0 8px;text-align:center"><a href="{esc(url)}" style="display:inline-block;background:#b3122e;color:#fff;
        text-decoration:none;font-weight:700;font-size:15px;padding:12px 28px;border-radius:10px">{esc(label)}</a></div>''' if button else '')
    foot = f'<p style="margin:16px 0 0;color:#8c7b7d;font-size:12.5px;line-height:1.8">{esc(note)}</p>' if note else ''
    return f'''<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f6f1f1;font-family:Tahoma,Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f1f1;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 10px rgba(80,20,30,.08)">
<tr><td style="background:#b3122e;padding:18px 24px;color:#fff;font-size:18px;font-weight:800">🩸 قطرة حياة <span style="font-weight:400;font-size:13px;opacity:.85">| Drop of Life</span></td></tr>
<tr><td style="padding:26px 26px 22px;direction:rtl;text-align:right">
<h1 style="margin:0 0 10px;font-size:20px;color:#2b1d1f">{esc(title)}</h1>
<p style="margin:0;color:#4a3a3c;font-size:15px;line-height:1.9">{esc(intro)}</p>
{table}{code_box}{btn}{foot}
</td></tr>
<tr><td style="background:#fbf7f7;padding:14px 24px;color:#9a8b8d;font-size:11.5px;text-align:center;line-height:1.7">
وصلتك هالرسالة لأنك مسجّل كمتبرع في قطرة حياة · <a href="{esc(SITE_URL)}" style="color:#b3122e">{esc(SITE_URL)}</a></td></tr>
</table></td></tr></table></body></html>'''


def send_email(to, subject, text, html=None):
    msg = EmailMessage()
    msg['Subject'], msg['From'], msg['To'] = subject, f'قطرة حياة | Drop of Life <{MAIL_FROM}>', to
    msg.set_content(f'{text}\n\n{SITE_URL}')
    if html:
        msg.add_alternative(html, subtype='html')
    with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=20) as s:
        if SMTP_TLS:
            s.starttls()
            s.login(SMTP_USER, SMTP_PASS)
        s.send_message(msg)


def _deliver(people, subject, text, html):
    global LAST_ERROR
    for p in people:
        if EMAIL_ON and deliverable(p.get('email')):
            try:
                send_email(p['email'], subject, text, html)
                print(f'[email] ✓ انرسل إلى {p["email"]}: {subject}')
            except Exception as e:  # One failure should not stop the rest
                LAST_ERROR = explain(e)
                print(f'[email] ✗ {p["email"]}: {LAST_ERROR}')


def notify(people, subject, text, html=None):
    """Send emails in the background (if enabled)."""
    people = [p for p in people if deliverable(p.get('email'))]
    if people and EMAIL_ON:
        threading.Thread(target=_deliver, args=(people, subject, text, html), daemon=True).start()


def explain(e):
    """Readable SMTP error message."""
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return ('Gmail رفض الدخول (535): SMTP_PASS لازم يكون App Password من 16 حرف (مو كلمة مرور الإيميل)، '
                'والتحقق بخطوتين مفعّل، و SMTP_USER نفس الإيميل اللي سوّيت منه الـ App Password')
    if isinstance(e, (OSError, smtplib.SMTPConnectError)) and not isinstance(e, smtplib.SMTPException):
        return f'ما قدر يتصل بـ {SMTP_HOST}:{SMTP_PORT} — تأكد من الإنترنت أو إن الشبكة/الجدار الناري ما يمنع المنفذ ({e})'
    return str(e)

