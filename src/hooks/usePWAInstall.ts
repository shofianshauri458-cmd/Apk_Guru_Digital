import { useEffect, useState } from 'react';
import {
  detectClientPlatform,
  isRunningStandalone,
  type ClientPlatform,
} from '../utils/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface EarlyPromptWindow extends Window {
  __pwaDeferredPrompt?: BeforeInstallPromptEvent | null;
}

export function isAndroidInAppBrowser(userAgent: string): boolean {
  const ua = userAgent || '';
  return /\b(FBAN|FBAV|Instagram|Line|TikTok|BytedanceWebview|WhatsApp)\b/i.test(ua) ||
    (/Android/i.test(ua) && /; wv\)/i.test(ua));
}

export function isPrivateDevPreviewHost(hostname: string): boolean {
  return /^ais-dev-/i.test(hostname);
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    if (typeof window === 'undefined') return null;
    return (window as EarlyPromptWindow).__pwaDeferredPrompt ?? null;
  });
  const [isInstalled, setIsInstalled] = useState(false);
  const [platform, setPlatform] = useState<ClientPlatform>('windows');
  const [inAppBrowser, setInAppBrowser] = useState(false);
  const [privateDevHost, setPrivateDevHost] = useState(false);

  useEffect(() => {
    const standalone = isRunningStandalone(
      window.matchMedia('(display-mode: standalone)').matches,
      (window.navigator as unknown as { standalone?: boolean }).standalone
    );
    setIsInstalled(standalone);
    setPlatform(detectClientPlatform(window.navigator.userAgent));
    setInAppBrowser(isAndroidInAppBrowser(window.navigator.userAgent));
    setPrivateDevHost(isPrivateDevPreviewHost(window.location.hostname));

    const earlyPrompt = (window as EarlyPromptWindow).__pwaDeferredPrompt;
    if (earlyPrompt) {
      setDeferredPrompt(earlyPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      (window as EarlyPromptWindow).__pwaDeferredPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      (window as EarlyPromptWindow).__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      (window as EarlyPromptWindow).__pwaDeferredPrompt = null;
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: platform === 'ios',
    inAppBrowser,
    privateDevHost,
    platform,
    install,
  };
}
