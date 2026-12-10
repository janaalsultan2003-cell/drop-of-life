import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles/base.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Capture the install prompt early
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__dolInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  window.__dolInstallPrompt = null;
  window.dispatchEvent(new Event('dol-installed'));
});

// Register service worker (PWA)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
