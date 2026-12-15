"use client";

import { useEffect, useState } from "react";
import { Download, MonitorDown, X } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const DISMISS_KEY = "pubnurse-install-banner-dismissed";

function isStandaloneMode() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export default function InstallAppBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const dismissed = window.localStorage.getItem(DISMISS_KEY) === "1";
    const standalone = isStandaloneMode();
    setInstalled(standalone);
    if (dismissed || standalone) return;

    // Show a subtle banner immediately on desktop. It becomes installable when the browser fires beforeinstallprompt.
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    if (isDesktop) setVisible(true);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
      setVisible(true);
    };

    const onInstalled = () => {
      setInstalled(true);
      setVisible(false);
      setDeferredPrompt(null);
      window.localStorage.removeItem(DISMISS_KEY);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Install prompt can still work in supported cases; don't block UI.
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  };

  const install = async () => {
    if (!deferredPrompt) {
      setShowHelp((v) => !v);
      return;
    }

    // Hide the banner as soon as install is clicked so it doesn't persist.
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // ignore
    }

    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  if (!visible || installed) return null;

  const canInstall = !!deferredPrompt;

  return (
    <div className="fixed bottom-4 left-1/2 z-[120] w-[calc(100%-2rem)] max-w-[620px] -translate-x-1/2">
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/95 px-3 py-2 shadow-xl shadow-emerald-900/10 backdrop-blur dark:border-emerald-800 dark:bg-emerald-950/90">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
            <MonitorDown className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold leading-tight text-slate-900 dark:text-white">
              Install PubNurse
            </p>
            <p className="truncate text-[11px] leading-tight text-emerald-800/80 dark:text-emerald-100/80">
              {canInstall
                ? "Pin to your desktop for faster access."
                : "Install is available when browser install is ready."}
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            disabled={installing}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {installing ? "Installing..." : canInstall ? "Install" : "How to install"}
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="shrink-0 rounded-lg p-1.5 text-emerald-700/70 transition hover:bg-emerald-100 hover:text-emerald-900 dark:text-emerald-200/70 dark:hover:bg-emerald-900 dark:hover:text-emerald-100"
            aria-label="Dismiss install banner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {showHelp && !canInstall && (
          <div className="mt-2 rounded-lg border border-emerald-200 bg-white/80 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700 dark:border-emerald-800 dark:bg-slate-900/60 dark:text-slate-200">
            <p className="font-semibold text-slate-900 dark:text-white">Desktop install (browser-controlled)</p>
            <p className="mt-1">
              A website can’t create a desktop shortcut file by itself. Use your browser’s install option:
            </p>
            <p className="mt-1">
              <span className="font-medium">Chrome/Edge:</span> menu (⋮) → <span className="font-medium">Install PubNurse</span> / <span className="font-medium">Apps → Install this site as an app</span>.
            </p>
            <p className="mt-1">
              For the native Install button to work here, open PubNurse on <span className="font-medium">HTTPS</span> (or localhost) in a supported browser. The installed app uses the PubNurse logo icon.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
