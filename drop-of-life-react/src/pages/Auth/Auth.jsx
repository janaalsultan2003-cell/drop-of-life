import { useState } from 'react';
import { User, Building2, Hospital, AlertTriangle, Check } from 'lucide-react';
import { AddressFields, addressErrors } from '../../components/LocationPicker.jsx';
import { useLocations, DEFAULT_ADDRESS, writeFixed } from '../../geo/useDonorLocation.js';
import { addressPoint } from '../../geo/locations.js';
import Ambient from '../../components/Ambient.jsx';
import ForgotPassword from './ForgotPassword.jsx';
import PasswordInput from '../../components/PasswordInput.jsx';
import { BLOOD_TYPES } from '../../data.js';
import { lettersOnly, isName, isSaudiPhone, isEmail, isNationalId, passwordRules, ageFrom, MIN_AGE, MAX_AGE } from '../../utils.js';
import { api } from '../../api.js';
import './Auth.css';

export default function Auth({ t, lang, go, onLogin, initialStep = 'select' }) {
  const [step, setStep] = useState(initialStep); // 'select' | 'donor' | 'entity'
  const [tab, setTab] = useState('login');
  const [entityType, setEntityType] = useState('bank'); // 'bank' | 'hospital'
  const [forgot, setForgot] = useState(false);
  const [cred, setCred] = useState({ login: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [busy, setBusy] = useState(false);

  // Login (bank / hospital / donor)
  async function login(role) {
    setBusy(true); setLoginError('');
    try {
      const user = await api.login(cred.login.trim(), cred.password, role);
      onLogin(user);
      go(role);
    } catch (e) {
      setLoginError(e.message === 'invalid' ? t.auth.loginInvalid : t.auth.serverOffline);
    } finally {
      setBusy(false);
    }
  }
  const entityLogin = () => login(entityType);

  if (step === 'select') {
    return (
      <div className="pagePublic authWrap authSelect">
        <Ambient drops={[10, 26, 44, 60, 78, 92]} />
        <div className="selectWrap stagger in">
          <h2 className="selectTitle">{t.auth.selectTitle}</h2>
          <div className="selectGrid">
            <div className="selectCard" onClick={() => { setStep('donor'); setTab('login'); }}>
              <div className="selectIcon iconDonor"><User size={26} /></div>
              <h3>{t.auth.donor}</h3>
              <p>{t.auth.donorHint}</p>
            </div>
            <div className="selectCard" onClick={() => setStep('entity')}>
              <div className="selectIcon iconEntity"><Building2 size={26} /></div>
              <h3>{t.auth.entity}</h3>
              <p>{t.auth.entityHint}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'entity') {
    return (
      <div className="pagePublic authWrap">
        <div className="authCard">
          <div className="authBody">
            <button className="fieldLink backLink" onClick={() => setStep('select')}>{t.auth.backToSelect}</button>
            <p className="fieldLabel">{t.auth.entityType}</p>
            <div className="roleGrid roleGrid2">
              <div className={`roleCard ${entityType === 'bank' ? 'active' : ''}`} onClick={() => setEntityType('bank')}>
                <Building2 size={19} /><span>{t.auth.bank}</span>
              </div>
              <div className={`roleCard ${entityType === 'hospital' ? 'active' : ''}`} onClick={() => setEntityType('hospital')}>
                <Hospital size={19} /><span>{t.auth.hospital}</span>
              </div>
            </div>
            <label className="field"><span>{t.auth.idOrEmail}</span><input type="text" dir="ltr" value={cred.login} onChange={(e) => setCred({ ...cred, login: e.target.value })} /></label>
            <label className="field"><span>{t.auth.password}</span><PasswordInput value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && entityLogin()} /></label>
            {loginError && <p className="formError startAlign"><AlertTriangle size={13} /> {loginError}</p>}
            <button className="btn btnPrimary btnBlock" disabled={busy} onClick={entityLogin}>{busy ? t.auth.loggingIn : t.auth.loginBtn}</button>
          </div>
        </div>
      </div>
    );
  }

  if (forgot) {
    return (
      <div className="pagePublic authWrap">
        <div className="authCard"><div className="authBody"><ForgotPassword t={t} onBack={() => { setForgot(false); setTab('login'); }} /></div></div>
      </div>
    );
  }

  return (
    <div className="pagePublic authWrap">
      <div className="authCard">
        <div className={`authTabs tab-${tab}`}>
          <button className={tab === 'login' ? 'active' : ''} onClick={() => setTab('login')}>{t.auth.loginTab}</button>
          <button className={tab === 'register' ? 'active' : ''} onClick={() => setTab('register')}>{t.auth.registerTab}</button>
          <span className="tabIndicator" aria-hidden="true" />
        </div>
        <div className="authBody">
          <button className="fieldLink backLink" onClick={() => setStep('select')}>{t.auth.backToSelect}</button>
          <div key={tab} className="tabPane">
          {tab === 'login' ? (
            <>
              <label className="field"><span>{t.auth.idOrEmail}</span><input type="text" dir="ltr" value={cred.login} onChange={(e) => setCred({ ...cred, login: e.target.value })} /></label>
              <label className="field"><span>{t.auth.password}</span><PasswordInput value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && login('donor')} /></label>
              <button type="button" className="fieldLink backLink" onClick={() => setForgot(true)}>{t.auth.forgot}</button>
              {loginError && <p className="formError startAlign"><AlertTriangle size={13} /> {loginError}</p>}
              <button className="btn btnPrimary btnBlock" disabled={busy} onClick={() => login('donor')}>{busy ? t.auth.loggingIn : t.auth.loginBtn}</button>
            </>
          ) : <DonorRegister t={t} lang={lang} onDone={(user) => { onLogin(user); go('donor'); }} />}
          </div>
        </div>
      </div>
    </div>
  );
}

// Donor registration (submit enabled when all fields are valid)
function DonorRegister({ t, lang, onDone }) {
  const a = t.auth;
  const data = useLocations();
  const [f, setF] = useState({ name: '', id: '', phone: '', email: '', dob: '', pass: '', confirm: '' });
  const [gender, setGender] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [agree, setAgree] = useState(false);
  const [address, setAddress] = useState({ ...DEFAULT_ADDRESS, district: '', street: '' });
  const [touched, setTouched] = useState({});
  const [showAll, setShowAll] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);

  // Save account with address coordinates for matching
  async function register() {
    setSaving(true); setSaveError('');
    const point = addressPoint(data, address);
    try {
      const user = await api.register({ id: f.id, name: f.name.trim(), email: f.email.trim(), phone: f.phone, dob: f.dob, gender, bloodType, password: f.pass, lat: point?.lat, lng: point?.lng });
      writeFixed({ ...address, owner: user.id });
      onDone(user);
    } catch (e) {
      setSaveError(e.message === 'exists' ? a.accountExists : t.auth.serverOffline);
    } finally {
      setSaving(false);
    }
  }

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const blur = (k) => () => setTouched((x) => ({ ...x, [k]: true }));
  const age = f.dob ? ageFrom(f.dob) : null;
  const rules = passwordRules(f.pass);
  const addrErr = addressErrors(data, address);

  const errors = {
    name: !isName(f.name) && (f.name ? a.nameInvalid : a.required),
    id: !isNationalId(f.id) && (f.id ? a.idInvalid : a.required),
    phone: !isSaudiPhone(f.phone) && (f.phone ? a.phoneInvalid : a.required),
    email: !isEmail(f.email) && (f.email ? a.emailInvalid : a.required),
    dob: !f.dob ? a.required : (age < MIN_AGE || age > MAX_AGE) && a.ageError,
    gender: !gender && a.required,
    pass: !rules.every(Boolean) && a.passInvalid,
    confirm: (!f.confirm || f.confirm !== f.pass) && (f.confirm ? t.forgot.mismatch : a.required),
    address: !data || addrErr.city || addrErr.district || addrErr.street,
    bloodType: !bloodType && a.required,
    agree: !agree,
  };
  const valid = Object.values(errors).every((e) => !e);
  const show = (k) => (showAll || touched[k]) && errors[k];
  const field = (k, label, props = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={f[k]} onChange={set(k)} onBlur={blur(k)} className={show(k) ? 'invalid' : ''} {...props} />
      {show(k) && <small className="fieldError">{errors[k]}</small>}
    </label>
  );

  return (
    <>
      <div className="formGrid">
        {field('name', a.fullName, { type: 'text', onChange: (e) => setF((x) => ({ ...x, name: lettersOnly(e.target.value) })) })}
        {field('id', a.idOrReg, { type: 'text', inputMode: 'numeric', maxLength: 10, onChange: (e) => setF((x) => ({ ...x, id: e.target.value.replace(/[^0-9]/g, '') })) })}
        {field('phone', a.phone, { type: 'tel', inputMode: 'numeric', maxLength: 10, placeholder: '05XXXXXXXX', dir: 'ltr', onChange: (e) => setF((x) => ({ ...x, phone: e.target.value.replace(/[^0-9]/g, '') })) })}
        {field('email', a.email, { type: 'email', dir: 'ltr', placeholder: 'name@example.com' })}
        <label className="field">
          <span>{a.dob}</span>
          <input type="date" value={f.dob} onChange={set('dob')} onBlur={blur('dob')} className={(f.dob && errors.dob) || show('dob') ? 'invalid' : ''} />
          {!f.dob && show('dob') && <small className="fieldError">{errors.dob}</small>}
        </label>
        <div className="field"><span>{a.gender}</span>
          <div className="chipRow genderRow">
            {['male', 'female'].map((g) => <button type="button" key={g} className={`chip ${gender === g ? 'active' : ''}`} onClick={() => setGender(g)}>{a[g]}</button>)}
          </div>
          {show('gender') && <small className="fieldError">{errors.gender}</small>}
        </div>
      </div>
      {f.dob && errors.dob ? (
        <div className="ageWarn"><AlertTriangle size={16} /><div><strong>{a.ageError}</strong><span>{a.ageYours.replace('{age}', age)}</span></div></div>
      ) : <p className="fieldHint">{a.ageNote}</p>}

      <div className="formGrid">
        <label className="field"><span>{a.password}</span><PasswordInput value={f.pass} onChange={set('pass')} onBlur={blur('pass')} className={show('pass') ? 'invalid' : ''} /></label>
        <label className="field"><span>{t.forgot.confirmPass}</span><PasswordInput value={f.confirm} onChange={set('confirm')} onBlur={blur('confirm')} className={(f.confirm && f.confirm !== f.pass) || show('confirm') ? 'invalid' : ''} /></label>
      </div>
      <ul className="passRules">
        {t.forgot.rules.map((r, i) => <li key={r} className={rules[i] ? 'ok' : ''}><Check size={12} strokeWidth={3} /> {r}</li>)}
      </ul>
      {((f.confirm && f.confirm !== f.pass) || show('confirm')) && <p className="formError startAlign">{errors.confirm}</p>}

      <AddressFields t={t} lang={lang} data={data} value={address} onChange={setAddress} showErrors={showAll || touched.address} />

      <p className="fieldLabel">{a.bloodType}</p>
      <div className="chipRow chipGrid">
        {BLOOD_TYPES.map((bt) => <button key={bt} type="button" className={`chip ${bloodType === bt ? 'active' : ''}`} onClick={() => setBloodType(bt)}>{bt}</button>)}
      </div>
      {show('bloodType') && <p className="formError startAlign">{a.bloodTypeRequired}</p>}
      <label className="checkboxRow"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{a.agree}</span></label>

      {/* Wrapper catches clicks on the disabled button to highlight missing fields */}
      <div onClick={() => { if (!valid) { setShowAll(true); setTouched((x) => ({ ...x, address: true })); } }}>
        <button className="btn btnPrimary btnBlock" disabled={!valid || saving} onClick={register}>{saving ? a.registering : a.registerBtn}</button>
      </div>
      {saveError && <p className="formError centerHint"><AlertTriangle size={13} /> {saveError}</p>}
      {!valid && <p className="fieldHint centerHint">{showAll ? a.fixErrors : a.fillAll}</p>}
    </>
  );
}
