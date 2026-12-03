"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { ArrowRight, Compass, CreditCard, ShieldAlert, X } from "lucide-react";
import { useRelativeStrataPrograms } from "@/lib/hooks/nexus/strata/learning/programs/relative/useRelativeStrataPrograms";
import type { DiscreteSubscriptionPackage } from "@/lib/hooks/nexus/subscription/packages/dicreate/useDiscreteDominionSubscriptionPackages";
import {
  getProgramFamily,
  isPackageActiveAndPaid,
  isUniversalPackage,
  packageMatchesExamSlug,
} from "@/lib/hooks/nexus/subscription/packages/useExamSubscriptionAccess";

type PkgWithCluster = DiscreteSubscriptionPackage & {
  terminalClusterTableName?: string;
  terminalClusterGuidId?: string;
};

export interface SubscribedProgramTarget {
  slug: string;
  name: string;
  href: string;
}

const CANDIDATE_DASHBOARDS: {
  slug: string;
  name: string;
  segments: string[];
  getHref: (isExitContext?: boolean) => string;
}[] = [
  {
    slug: "rn-nursing",
    name: "RN Nursing",
    segments: ["RN_NURSING", "NCLEX_RN", "RN_EXIT"],
    getHref: (isExitContext) => (isExitContext ? "/dashboards/rn-nursing?track=exit" : "/subjects?track=rn"),
  },
  {
    slug: "lpn-nursing",
    name: "LPN Nursing",
    segments: ["LPN_NURSING", "NCLEX_PN", "LPN_EXIT"],
    getHref: (isExitContext) => (isExitContext ? "/dashboards/lpn-nursing?track=exit" : "/subjects?track=lpn"),
  },
  {
    slug: "nclex-rn",
    name: "NCLEX-RN",
    segments: ["NCLEX_RN", "RN_NURSING", "RN_EXIT"],
    getHref: () => "/dashboards/nclex-rn",
  },
  {
    slug: "nclex-pn",
    name: "NCLEX-PN",
    segments: ["NCLEX_PN", "LPN_NURSING", "LPN_EXIT"],
    getHref: () => "/dashboards/nclex-pn",
  },
  {
    slug: "hesi-a2",
    name: "HESI A2",
    segments: ["HESI_A2"],
    getHref: () => "/dashboards/hesi-a2",
  },
  {
    slug: "ati-teas",
    name: "ATI TEAS",
    segments: ["ATI_TEAS"],
    getHref: () => "/dashboards/ati-teas",
  },
];

function getMatchingSegmentsForSlug(slug: string): string[] {
  const s = (slug || "").toLowerCase().trim();
  if (s === "lpn-nursing" || s === "nclex-pn" || s === "lpn-exit") {
    return ["LPN_NURSING", "NCLEX_PN", "LPN_EXIT"];
  }
  if (s === "rn-nursing" || s === "nclex-rn" || s === "rn-exit") {
    return ["RN_NURSING", "NCLEX_RN", "RN_EXIT"];
  }
  return [s.toUpperCase().replace(/-/g, "_")];
}

export function useProgramSubscriptionSummary({
  signedIn,
  packages,
  subsLoading,
  currentPanelSlug,
  isExitContext = false,
}: {
  signedIn: boolean;
  packages: DiscreteSubscriptionPackage[];
  subsLoading: boolean;
  currentPanelSlug: string;
  isExitContext?: boolean;
}) {
  const { programs } = useRelativeStrataPrograms();

  const matchingSegments = useMemo(
    () => getMatchingSegmentsForSlug(currentPanelSlug),
    [currentPanelSlug]
  );

  const hasCurrentSubscription = useMemo(() => {
    if (!signedIn || subsLoading) return false;

    const currentProgramIds = new Set(
      programs
        .filter((p) => matchingSegments.includes((p.segment ?? "").toUpperCase().trim()))
        .map((p) => p.guidId)
    );

    return (packages || []).some((pkg) => {
      if (!isPackageActiveAndPaid(pkg)) return false;
      if (isUniversalPackage(pkg)) return true;

      const p = pkg as PkgWithCluster;
      const tbl = (p.terminalClusterTableName ?? "").toLowerCase();
      const isProgramTbl = tbl === "strata_programs" || tbl === "programs" || tbl === "program";
      if (isProgramTbl && p.terminalClusterGuidId && currentProgramIds.has(p.terminalClusterGuidId)) {
        return true;
      }

      const target = (pkg.target ?? "").toUpperCase().trim();
      if (matchingSegments.includes(target)) return true;

      return packageMatchesExamSlug(pkg, currentPanelSlug);
    });
  }, [signedIn, subsLoading, packages, programs, matchingSegments, currentPanelSlug]);

  const otherSubscriptions = useMemo<SubscribedProgramTarget[]>(() => {
    if (!signedIn || subsLoading || hasCurrentSubscription) return [];

    const currentFamily = getProgramFamily(currentPanelSlug);
    const activePkgs = (packages || []).filter(isPackageActiveAndPaid);
    if (activePkgs.length === 0) return [];

    const out: SubscribedProgramTarget[] = [];
    const seenFamilies = new Set<string>();

    for (const candidate of CANDIDATE_DASHBOARDS) {
      const candidateFamily = getProgramFamily(candidate.slug);
      if (candidateFamily === currentFamily) continue;
      if (seenFamilies.has(candidateFamily)) continue;

      const candidateIds = new Set(
        programs
          .filter((p) => candidate.segments.includes((p.segment ?? "").toUpperCase().trim()))
          .map((p) => p.guidId)
      );

      const matched = activePkgs.some((pkg) => {
        if (isUniversalPackage(pkg)) return true;
        const p = pkg as PkgWithCluster;
        const tbl = (p.terminalClusterTableName ?? "").toLowerCase();
        const isProgramTbl = tbl === "strata_programs" || tbl === "programs" || tbl === "program";
        if (isProgramTbl && p.terminalClusterGuidId && candidateIds.has(p.terminalClusterGuidId)) {
          return true;
        }
        const target = (pkg.target ?? "").toUpperCase().trim();
        if (candidate.segments.includes(target)) return true;
        return packageMatchesExamSlug(pkg, candidate.slug);
      });

      if (matched) {
        seenFamilies.add(candidateFamily);
        out.push({
          slug: candidate.slug,
          name: candidate.name,
          href: candidate.getHref(isExitContext),
        });
      }
    }

    return out;
  }, [signedIn, subsLoading, hasCurrentSubscription, currentPanelSlug, packages, programs, isExitContext]);

  return {
    hasCurrentSubscription,
    otherSubscriptions,
  };
}

export function ProgramSubscriptionDisclaimerModal({
  isOpen,
  currentProgramName,
  packagesHref,
  otherSubscriptions,
  onContinueExploring,
  onSwitchTarget,
}: {
  isOpen: boolean;
  currentProgramName: string;
  packagesHref: string;
  otherSubscriptions: SubscribedProgramTarget[];
  onContinueExploring: () => void;
  onSwitchTarget?: (target: SubscribedProgramTarget) => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onContinueExploring();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onContinueExploring]);

  if (!isOpen) return null;

  const primaryOther = otherSubscriptions[0];

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onContinueExploring}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="program-sub-disclaimer-title"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#1E293B] p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200"
      >
        <button
          type="button"
          onClick={onContinueExploring}
          aria-label="Close"
          className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-4 flex items-center gap-2 pr-8">
          <span className="inline-flex items-center rounded-full border border-amber-200 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
            {currentProgramName}
          </span>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 ring-4 ring-amber-50 dark:ring-amber-950/30">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="program-sub-disclaimer-title"
              className="text-base sm:text-lg font-bold leading-snug text-slate-900 dark:text-white"
            >
              No Subscription in {currentProgramName}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {primaryOther ? (
                <>
                  You do not have a subscription in this program. Would you wish to{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    continue exploring
                  </span>{" "}
                  or{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    switch to {primaryOther.name}
                  </span>{" "}
                  where you have an active subscription?
                </>
              ) : (
                <>
                  You do not have a subscription in this program. Would you wish to{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    continue exploring
                  </span>{" "}
                  or view subscription packages to unlock full access?
                </>
              )}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onContinueExploring}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>Continue Exploring</span>
          </button>

          {primaryOther ? (
            onSwitchTarget ? (
              <button
                type="button"
                onClick={() => onSwitchTarget(primaryOther)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-all cursor-pointer"
              >
                <span className="truncate">Switch to {primaryOther.name}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <Link
                href={primaryOther.href}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-all"
              >
                <span className="truncate">Switch to {primaryOther.name}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            )
          ) : (
            <Link
              href={packagesHref}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm transition-all"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>View Plans</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
