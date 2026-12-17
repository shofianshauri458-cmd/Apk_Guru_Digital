import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { shouldUseLiteAndroidMode } from './utils/platform.ts';

interface EarlyPromptWindow extends Window {
  __pwaDeferredPrompt?: Event | null;
}

if (typeof window !== 'undefined') {
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  if (
    shouldUseLiteAndroidMode({
      userAgent: nav.userAgent || '',
      deviceMemory: nav.deviceMemory,
      hardwareConcurrency: nav.hardwareConcurrency,
      saveData: nav.connection?.saveData,
    })
  ) {
    document.documentElement.classList.add('android-lite');
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    (window as EarlyPromptWindow).__pwaDeferredPrompt = event;
  });

  if ('serviceWorker' in navigator) {
    registerSW({ immediate: true });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
