import React, { useCallback, useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X, Smartphone, MoreVertical, MonitorSmartphone } from 'lucide-react';
import { LogoMark } from '../components/ui/Logo';

interface BIPEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const w = (): any => (typeof window !== 'undefined' ? window : {});
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

if (typeof window !== 'undefined') {
  // index.html already caught the event (window.__bip); we just listen for updates.
  window.addEventListener('mn-bip', () => {
    if (w().__bip) { try { localStorage.removeItem('mn_installed'); } catch { /* ignore */ } } // prompt available = not installed here
    notify();
  });
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); w().__bip = e; try { localStorage.removeItem('mn_installed'); } catch { /* ignore */ } notify(); });
  window.addEventListener('appinstalled', () => {
    w().__bip = null;
    try { localStorage.setItem('mn_installed', '1'); } catch { /* ignore */ }
    notify();
  });
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.matchMedia?.('(display-mode: minimal-ui)').matches ||
  (navigator as any).standalone === true;
const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /android/i.test(navigator.userAgent);

/** True when this device already has the app installed (checked each load, so uninstalling brings the button back). */
let installedHere = (() => { try { return localStorage.getItem('mn_installed') === '1'; } catch { return false; } })();
if (typeof navigator !== 'undefined' && (navigator as any).getInstalledRelatedApps) {
  (navigator as any).getInstalledRelatedApps()
    .then((apps: unknown[]) => {
      installedHere = apps.length > 0;
      try { installedHere ? localStorage.setItem('mn_installed', '1') : localStorage.removeItem('mn_installed'); } catch { /* ignore */ }
      notify();
    })
    .catch(() => { /* keep the saved value */ });
}

export function useInstall() {
  const [, force] = useState(0);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const l = () => force(n => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const standalone = typeof window !== 'undefined' && isStandalone();
  const ios = typeof window !== 'undefined' && isIOS();
  // Always offer install unless the app is already installed / running as the installed app.
  const canInstall = !standalone && !installedHere;

  const install = useCallback(async () => {
    const d: BIPEvent | null = w().__bip || null;
    if (d) {
      try {
        await d.prompt();
        const choice = await d.userChoice.catch(() => null);
        if (choice?.outcome === 'accepted') { installedHere = true; try { localStorage.setItem('mn_installed', '1'); } catch { /* ignore */ } }
      } catch { setHelp(true); }
      w().__bip = null;
      notify();
    } else {
      setHelp(true); // browser gave no prompt: show exact steps for this device
    }
  }, []);

  return { canInstall, install, ios, iosHelp: help, closeIosHelp: () => setHelp(false) };
}

/** Step-by-step sheet used when the browser cannot show its own install prompt. */
export const IosInstallSheet: React.FC<{ open: boolean; onClose: () => void; brand: string }> = ({ open, onClose, brand }) => {
  if (!open) return null;
  const ios = isIOS();
  const android = isAndroid();
  const steps: [React.ReactNode, string][] = ios
    ? [
        [<Share className="w-5 h-5" />, 'Tap the Share button at the bottom of Safari'],
        [<SquarePlus className="w-5 h-5" />, 'Scroll down and tap "Add to Home Screen"'],
        [<Smartphone className="w-5 h-5" />, `Tap Add. ${brand} now opens like a normal app`]
      ]
    : android
    ? [
        [<MoreVertical className="w-5 h-5" />, 'Tap the three-dot menu at the top of Chrome'],
        [<SquarePlus className="w-5 h-5" />, 'Tap "Install app" or "Add to Home screen"'],
        [<Smartphone className="w-5 h-5" />, `Tap Install. ${brand} now opens like a normal app`]
      ]
    : [
        [<MonitorSmartphone className="w-5 h-5" />, 'Use Chrome or Edge, and look for the install icon at the right end of the address bar'],
        [<MoreVertical className="w-5 h-5" />, 'Or open the browser menu and choose "Install" / "Save and share → Install page as app"'],
        [<Smartphone className="w-5 h-5" />, `Confirm. ${brand} opens in its own window`]
      ];
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-50/40 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full sm:max-w-sm bg-slate-950 rounded-t-3xl sm:rounded-3xl border border-slate-800 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] page-enter" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoMark size={44} />
            <div>
              <div className="text-base font-extrabold text-slate-50">Install {brand}</div>
              <div className="text-xs text-slate-400">Add it to your device</div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <ol className="mt-5 space-y-3">
          {steps.map(([icon, text], i) => (
            <li key={i} className="flex items-center gap-3 p-3 rounded-xl bg-slate-900 border border-slate-800">
              <span className="w-9 h-9 shrink-0 rounded-lg bg-emerald-500/10 text-emerald-700 grid place-items-center">{icon}</span>
              <span className="text-sm text-slate-300">{text}</span>
            </li>
          ))}
        </ol>
        {ios && <p className="mt-4 text-[11px] text-slate-500">This works in Safari. If you are in another browser, open this page in Safari first.</p>}
      </div>
    </div>
  );
};

/** Install button for menus and headers. Always visible until the app is installed on this device. */
export const InstallButton: React.FC<{ brand: string; className?: string; label?: string }> = ({ brand, className = '', label = 'Install app' }) => {
  const { canInstall, install, iosHelp, closeIosHelp } = useInstall();
  if (!canInstall) return null;
  return (
    <>
      <button type="button" onClick={install} className={className}>
        <Download className="w-[18px] h-[18px]" /> {label}
      </button>
      <IosInstallSheet open={iosHelp} onClose={closeIosHelp} brand={brand} />
    </>
  );
};

/** Permanent banner at the top of the dashboard. No close button: it only disappears once the app is installed on this device. */
export const InstallBanner: React.FC<{ brand: string }> = ({ brand }) => {
  const { canInstall, install, iosHelp, closeIosHelp } = useInstall();
  if (!canInstall) return null;
  return (
    <>
      <div className="px-4 sm:px-8 pt-4 max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
          <LogoMark size={40} />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-slate-50">Install the {brand} app</div>
            <div className="text-xs text-slate-400">Opens full screen from your home screen, like a normal app.</div>
          </div>
          <button onClick={install} className="shrink-0 px-4 py-2 rounded-xl bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600">Install</button>
        </div>
      </div>
      <IosInstallSheet open={iosHelp} onClose={closeIosHelp} brand={brand} />
    </>
  );
};
