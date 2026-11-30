"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  X,
  GraduationCap,
  Stethoscope,
  Sparkles,
} from "lucide-react";

export interface TrackSubscriptionDisclaimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentTrack: "rn" | "lpn";
  onSwitchTrack: (targetTrack: "rn" | "lpn") => void;
  onContinue: () => void;
  targetSubjectName?: string;
}

export default function TrackSubscriptionDisclaimerModal({
  isOpen,
  onClose,
  currentTrack,
  onSwitchTrack,
  onContinue,
  targetSubjectName,
}: TrackSubscriptionDisclaimerModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentTrackName = currentTrack === "rn" ? "RN Nursing" : "LPN Nursing";
  const subscribedTrack = currentTrack === "rn" ? "lpn" : "rn";
  const subscribedTrackName = subscribedTrack === "rn" ? "RN Nursing" : "LPN Nursing";

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="disclaimer-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 sm:p-6 shadow-2xl relative animate-in zoom-in-95 duration-200 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
          aria-label="Close dialog"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Header Icon + Badge */}
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
              Subscription Notice
            </span>
            <h3
              id="disclaimer-modal-title"
              className="text-base sm:text-lg font-bold text-navy dark:text-white leading-tight mt-0.5"
            >
              No active subscription for {currentTrackName}
            </h3>
          </div>
        </div>

        {/* Explanatory Context Box */}
        <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50 dark:bg-white/5 p-3.5 space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
          <p>
            You don&apos;t have an active subscription for <strong className="text-navy dark:text-white">{currentTrackName}</strong>.
          </p>
          <div className="flex items-center gap-2 p-2 rounded-lg bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-medium text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              You have an active subscription for <strong>{subscribedTrackName} Exams</strong>.
            </span>
          </div>
          {targetSubjectName && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
              Target: <span className="font-semibold text-slate-700 dark:text-slate-200">{targetSubjectName}</span> ({currentTrackName})
            </p>
          )}
          <p className="text-xs pt-1">
            Would you wish to continue with <strong>{currentTrackName}</strong> or go to <strong>{subscribedTrackName}</strong> where you have an active subscription?
          </p>
        </div>

        {/* Action Buttons */}
        <div className="space-y-2.5 pt-1">
          {/* Primary Option: Go to the track with the active subscription */}
          <button
            type="button"
            onClick={() => onSwitchTrack(subscribedTrack)}
            className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl text-xs sm:text-sm font-bold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-600/20 transition-all active:scale-[0.98] cursor-pointer"
          >
            <div className="flex items-center gap-2">
              {subscribedTrack === "lpn" ? (
                <Stethoscope className="w-4 h-4 shrink-0" />
              ) : (
                <GraduationCap className="w-4 h-4 shrink-0" />
              )}
              <span>Go to {subscribedTrackName} (Active Subscription)</span>
            </div>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          {/* Secondary Option: Continue with current track */}
          <button
            type="button"
            onClick={onContinue}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 transition-all active:scale-[0.98] cursor-pointer"
          >
            <span>Continue with {currentTrackName}</span>
          </button>
        </div>

        {/* Subtle Upgrade option for current track */}
        <div className="pt-1 text-center">
          <Link
            href={`/dashboards/${currentTrack === "rn" ? "rn-nursing" : "lpn-nursing"}/vista/subscriptions/items`}
            onClick={onClose}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline"
          >
            <Sparkles className="w-3 h-3 text-amber-500" />
            <span>Upgrade to {currentTrackName} Full Access</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
