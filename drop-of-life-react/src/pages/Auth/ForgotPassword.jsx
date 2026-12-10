import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Check, KeyRound, ShieldCheck, Mail } from 'lucide-react';
import { isEmail, passwordRules } from '../../utils.js';
import PasswordInput from '../../components/PasswordInput.jsx';
import { api } from '../../api.js';

const CODE_LENGTH = 4;
const RESEND_SECONDS = 60;

// Password reset: account -> code -> new password -> done
export default function ForgotPassword({ t, onBack }) {
  const f = t.forgot;
  const [step, setStep] = useState(0);
  const method = 'email';   // Email only
  const [account, setAccount] = useState('');
  const [accountTouched, setAccountTouched] = useState(false);
  const [code, setCode] = useState(Array(CODE_LENGTH).fill(''));
  const [codeError, setCodeError] = useState(false);
  const [timer, setTimer] = useState(RESEND_SECONDS);
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // Server error message
  const inputs = useRef([]);

  // Resend countdown
  useEffect(() => {
    if (step !== 1 || timer <= 0) return;
    const id = setTimeout(() => setTimer((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [step, timer]);

  useEffect(() => { if (step === 1) inputs.current[0]?.focus(); }, [step]);

  function setDigit(i, v) {
    const d = v.replace(/[^0-9]/g, '').slice(-1);
    const next = [...code]; next[i] = d; setCode(next); setCodeError(false);
    if (d && i < CODE_LENGTH - 1) inputs.current[i + 1]?.focus();
  }
  function onKeyDown(i, e) {
    if (e.key === 'Backspace' && !code[i] && i > 0) inputs.current[i - 1]?.focus();
  }
  function onPaste(e) {
    const digits = e.clipboardData.getData('text').replace(/[^0-9]/g, '').slice(0, CODE_LENGTH).split('');
    if (!digits.length) return;
    e.preventDefault();
    setCode(Array.from({ length: CODE_LENGTH }, (_, i) => digits[i] || ''));
    inputs.current[Math.min(digits.length, CODE_LENGTH - 1)]?.focus();
  }
  async function run(fn, next) {
    setBusy(true); setError(null);
    try { await fn(); next(); } catch (e) { setError(f.errors[e.message] || f.errors.failed); }
    setBusy(false);
  }
  const sendCode = () => run(() => api.forgotPassword(method, account), () => { setStep(1); setTimer(RESEND_SECONDS); setCode(Array(CODE_LENGTH).fill('')); });
  function verify() {
    if (code.some((c) => !c)) { setCodeError(true); return; }
    run(() => api.verifyResetCode(method, account, code.join('')), () => setStep(2));
  }
  const save = () => run(() => api.resetPassword(method, account, code.join(''), pass), () => setStep(3));

  const rules = passwordRules(pass);
  const accountValid = isEmail(account);
  // Masked destination
  const masked = account.replace(/^(.{2}).*(@.*)$/, '$1***$2');
  const mismatch = confirm.length > 0 && confirm !== pass;
  const canSave = rules.every(Boolean) && confirm === pass;

  if (step === 3) {
    return (
      <div className="forgotDone">
        <div className="apptConfirmIcon"><CheckCircle2 size={28} /></div>
        <h3>{f.doneTitle}</h3>
        <p className="muted">{f.doneSub}</p>
        <button className="btn btnPrimary btnBlock" onClick={onBack}>{f.toLogin}</button>
      </div>
    );
  }

  const icons = [Mail, ShieldCheck, KeyRound];
  const Icon = icons[step];

  return (
    <div className="forgot">
      <button className="fieldLink backLink" onClick={onBack}>{f.back}</button>
      <ol className="forgotSteps">
        {f.steps.map((s, i) => (
          <li key={s} className={i < step ? 'done' : i === step ? 'current' : ''}>
            <span className="forgotDot">{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</span>
            <span className="forgotStepLabel">{s}</span>
          </li>
        ))}
      </ol>

      <div key={step} className="tabPane">
        {error && <p className="formError">{error}</p>}
        <div className="forgotIcon"><Icon size={22} /></div>
        {step === 0 && (
          <>
            <p className="forgotSub">{f.idSub}</p>
            <label className="field"><span>{t.auth.email}</span>
              <input type="email" dir="ltr" placeholder="name@example.com" value={account} autoFocus
                className={accountTouched && !accountValid ? 'invalid' : ''} onBlur={() => setAccountTouched(true)}
                onChange={(e) => setAccount(e.target.value.replace(/\s/g, ''))} />
            </label>
            {accountTouched && account && !accountValid && <p className="formError startAlign">{t.auth.emailInvalid}</p>}
            <button className="btn btnPrimary btnBlock" disabled={!accountValid || busy} onClick={sendCode}>{f.sendCode}</button>
          </>
        )}
        {step === 1 && (
          <>
            <h3 className="forgotTitle">{f.codeTitle}</h3>
            <p className="forgotSub">{f.codeSubEmail.replace('{to}', masked)}</p>
            <div className={`otp ${codeError ? 'shake' : ''}`} dir="ltr" onPaste={onPaste}>
              {code.map((c, i) => (
                <input key={i} ref={(el) => { inputs.current[i] = el; }} inputMode="numeric" maxLength={1} value={c} className={c ? 'filled' : ''}
                  onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => onKeyDown(i, e)} aria-label={`${i + 1}`} />
              ))}
            </div>
            {codeError && <p className="formError">{f.codeError}</p>}
            <button className="btn btnPrimary btnBlock" disabled={busy} onClick={verify}>{f.verify}</button>
            <p className="resendRow">
              {timer > 0
                ? <>{f.resendIn} <strong>{timer}</strong> {f.seconds}</>
                : <button type="button" className="fieldLink backLink" onClick={() => { sendCode(); inputs.current[0]?.focus(); }}>{f.resend}</button>}
            </p>
          </>
        )}
        {step === 2 && (
          <>
            <h3 className="forgotTitle">{f.newTitle}</h3>
            <label className="field"><span>{f.newPass}</span><PasswordInput value={pass} onChange={(e) => setPass(e.target.value)} autoFocus /></label>
            <ul className="passRules">
              {f.rules.map((r, i) => <li key={r} className={rules[i] ? 'ok' : ''}><Check size={12} strokeWidth={3} /> {r}</li>)}
            </ul>
            <label className="field"><span>{f.confirmPass}</span><PasswordInput value={confirm} onChange={(e) => setConfirm(e.target.value)} className={mismatch ? 'invalid' : ''} /></label>
            {mismatch && <p className="formError">{f.mismatch}</p>}
            <button className="btn btnPrimary btnBlock" disabled={!canSave || busy} onClick={save}>{f.save}</button>
          </>
        )}
      </div>
    </div>
  );
}
