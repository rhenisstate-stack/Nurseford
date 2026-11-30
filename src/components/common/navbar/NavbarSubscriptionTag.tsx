'use client';

import { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import {
  useDiscreteDominionSubscriptionPackages,
  DiscreteSubscriptionPackage,
} from '@/lib/hooks/nexus/subscription/packages/dicreate/useDiscreteDominionSubscriptionPackages';
import {
  isPackageActiveAndPaid,
  packageMatchesExamSlug,
} from '@/lib/hooks/nexus/subscription/packages/useExamSubscriptionAccess';

interface NavbarSubscriptionTagProps {
  signedIn: boolean;
  mobile?: boolean;
  onClick?: () => void;
  panelSlug?: string;
}

function resolveTrack(
  pathname: string,
  searchTrack?: string | null,
  overrideTrack?: string | null
): 'rn-nursing' | 'lpn-nursing' {
  if (searchTrack) {
    const s = searchTrack.toLowerCase();
    if (s.includes('lpn') || s.includes('pn')) return 'lpn-nursing';
    if (s.includes('rn')) return 'rn-nursing';
  }
  if (overrideTrack) {
    return overrideTrack === 'lpn' || overrideTrack === 'lpn-nursing'
      ? 'lpn-nursing'
      : 'rn-nursing';
  }
  const p = pathname.toLowerCase();
  if (p.includes('lpn') || p.includes('nclex-pn')) return 'lpn-nursing';
  return 'rn-nursing';
}

export function isUserSubscribedToTrack(
  packages: DiscreteSubscriptionPackage[] | undefined,
  track: 'rn-nursing' | 'lpn-nursing'
): boolean {
  if (!packages || packages.length === 0) return false;

  return packages.some((pkg) => {
    // 1. Must be actively purchased & paid by this user
    if (!isPackageActiveAndPaid(pkg)) return false;

    // 2. Must specifically match the target track
    const target = (pkg.target ?? '').toUpperCase().trim();
    if (track === 'rn-nursing') {
      if (target === 'RN_NURSING' || target === 'RN_EXIT' || target === 'NCLEX_RN') {
        return true;
      }
      return packageMatchesExamSlug(pkg, 'rn-nursing');
    }

    if (track === 'lpn-nursing') {
      if (target === 'LPN_NURSING' || target === 'LPN_EXIT' || target === 'NCLEX_PN') {
        return true;
      }
      return packageMatchesExamSlug(pkg, 'lpn-nursing');
    }

    return false;
  });
}

function LoggedInSubscriptionTag({
  mobile,
  onClick,
  targetPanel,
}: {
  mobile?: boolean;
  onClick?: () => void;
  targetPanel: 'rn-nursing' | 'lpn-nursing';
}) {
  const { filteredSubscriptionPackages, loading } = useDiscreteDominionSubscriptionPackages({
    page: 1,
    perPage: 100,
    sortColumn: null,
    sortDirection: 'asc',
  });

  const hasActiveSubscription = useMemo(() => {
    return isUserSubscribedToTrack(filteredSubscriptionPackages, targetPanel);
  }, [filteredSubscriptionPackages, targetPanel]);

  if (loading) {
    if (mobile) {
      return (
        <div className="h-9 w-full rounded-xl bg-slate-200/70 dark:bg-slate-700/50 animate-pulse" />
      );
    }
    return (
      <div className="h-6 w-16 rounded-full bg-slate-200/70 dark:bg-slate-700/50 animate-pulse shrink-0" />
    );
  }

  // Active Subscription Tag for the current track
  if (hasActiveSubscription) {
    if (mobile) {
      return (
        <Link
          href={`/dashboards/${targetPanel}/vista/subscriptions/packages`}
          onClick={onClick}
          className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 text-center shadow-2xs transition-all active:scale-[0.98]"
          title="Active Subscription — View details"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span>Active</span>
        </Link>
      );
    }

    return (
      <Link
        href={`/dashboards/${targetPanel}/vista/subscriptions/packages`}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 transition-all shadow-2xs shrink-0 active:scale-[0.98]"
        title="Active Subscription — View details"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
        </span>
        <span>Active</span>
      </Link>
    );
  }

  // Logged-in with NO Active Subscription in this track → Upgrade Tag
  if (mobile) {
    return (
      <Link
        href={`/dashboards/${targetPanel}/vista/subscriptions/items`}
        onClick={onClick}
        className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500/15 to-orange-500/15 dark:from-amber-500/20 dark:to-orange-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 text-center shadow-2xs transition-all active:scale-[0.98]"
        title={`Upgrade to ${targetPanel === 'lpn-nursing' ? 'LPN' : 'RN'} Full Access`}
      >
        <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>Upgrade</span>
      </Link>
    );
  }

  return (
    <Link
      href={`/dashboards/${targetPanel}/vista/subscriptions/items`}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-gradient-to-r from-amber-500/15 to-orange-500/15 dark:from-amber-500/20 dark:to-orange-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 hover:border-amber-500/60 hover:bg-amber-500/25 transition-all shadow-2xs shrink-0 active:scale-[0.98]"
      title={`Upgrade to ${targetPanel === 'lpn-nursing' ? 'LPN' : 'RN'} Full Access`}
    >
      <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
      <span>Upgrade</span>
    </Link>
  );
}

export default function NavbarSubscriptionTag({
  signedIn,
  mobile = false,
  onClick,
  panelSlug,
}: NavbarSubscriptionTagProps) {
  const pathname = usePathname() || '';
  const searchParams = useSearchParams();
  const searchTrack = searchParams?.get('track');

  const [activeTrack, setActiveTrack] = useState<'rn-nursing' | 'lpn-nursing'>(() =>
    resolveTrack(pathname, searchTrack, panelSlug)
  );

  useEffect(() => {
    setActiveTrack(resolveTrack(pathname, searchParams?.get('track'), panelSlug));
  }, [pathname, searchParams, panelSlug]);

  useEffect(() => {
    const onTrackChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ track: string }>;
      if (customEvent?.detail?.track) {
        setActiveTrack(resolveTrack(pathname, customEvent.detail.track, panelSlug));
      }
    };
    const onPopState = () => {
      const sp = new URLSearchParams(window.location.search);
      setActiveTrack(resolveTrack(window.location.pathname, sp.get('track'), panelSlug));
    };
    window.addEventListener('pubnurse:track-changed', onTrackChange);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('pubnurse:track-changed', onTrackChange);
      window.removeEventListener('popstate', onPopState);
    };
  }, [pathname, panelSlug]);

  if (signedIn) {
    return (
      <LoggedInSubscriptionTag
        mobile={mobile}
        onClick={onClick}
        targetPanel={activeTrack}
      />
    );
  }

  // Guest / Not signed in → Upgrade Tag
  if (mobile) {
    return (
      <Link
        href={`/dashboards/${activeTrack}/vista/subscriptions/items`}
        onClick={onClick}
        className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-500/15 to-orange-500/15 dark:from-amber-500/20 dark:to-orange-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 text-center shadow-2xs transition-all active:scale-[0.98]"
        title="Upgrade to Full Access"
      >
        <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>Upgrade</span>
      </Link>
    );
  }

  return (
    <Link
      href={`/dashboards/${activeTrack}/vista/subscriptions/items`}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-gradient-to-r from-amber-500/15 to-orange-500/15 dark:from-amber-500/20 dark:to-orange-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40 hover:border-amber-500/60 hover:bg-amber-500/25 transition-all shadow-2xs shrink-0 active:scale-[0.98]"
      title="Upgrade to Full Access"
    >
      <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
      <span>Upgrade</span>
    </Link>
  );
}
