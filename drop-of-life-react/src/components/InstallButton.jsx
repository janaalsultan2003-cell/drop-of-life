import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import Modal from './Modal.jsx';

// PWA install button; shows manual steps when the browser lacks the install prompt (e.g. iOS)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export default function InstallButton({ t }) {
  const [installed, setInstalled] = useState(isStandalone);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const done = () => setInstalled(true);
    window.addEventListener('dol-installed', done);
    return () => window.removeEventListener('dol-installed', done);
  }, []);

  if (installed) return null;

  const install = async () => {
    const prompt = window.__dolInstallPrompt;
    if (!prompt) { setHelp(true); return; }
    prompt.prompt();
    const { outcome } = await prompt.userChoice;
    window.__dolInstallPrompt = null;
    if (outcome === 'accepted') setInstalled(true);
  };

  return (
    <>
      <button type="button" className="installBtn" onClick={install} title={t.install.button} aria-label={t.install.button}>
        <Download size={14} /><span className="installLabel">{t.install.button}</span>
      </button>
      {help && (
        <Modal title={t.install.title} onClose={() => setHelp(false)}
          footer={<button className="btn btnGhost" onClick={() => setHelp(false)}>{t.install.ok}</button>}>
          <p className="installHelp">{isIOS() ? t.install.ios : t.install.other}</p>
        </Modal>
      )}
    </>
  );
}
