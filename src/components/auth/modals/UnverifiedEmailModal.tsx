"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MailCheck,
  Send,
  X,
} from "lucide-react";
import { resolveValidation } from "@/lib/services/auth/validateService";
import {
  confirmEmailVerificationCode,
  sendEmailVerificationCode,
} from "@/lib/services/auth/supportService";

type Phase = "form" | "success";

export interface UnverifiedEmailModalProps {
  open: boolean;
  email: string;
  /** Returned by the login challenge so we can confirm/resend without another lookup. */
  userGuidId?: string;
  /** Backend hint: "Both" (link + code), "Code" or "Link". */
  emailMethod?: string | null;
  onClose: () => void;
  onVerified?: (email: string) => void;
}

const methodKey = (method?: string | null) => (method ?? "").toLowerCase();

export default function UnverifiedEmailModal({
  open,
  email,
  userGuidId,
  emailMethod,
  onClose,
  onVerified,
}: UnverifiedEmailModalProps) {
  const [code, setCode] = useState("");
  const [phase, setPhase] = useState<Phase>("form");
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset every time the modal opens for a (possibly different) account.
  useEffect(() => {
    if (!open) return;
    setCode("");
    setPhase("form");
    setError("");
    setInfo("");
    setVerifying(false);
    setResending(false);
    const t = window.setTimeout(() => inputRef.current?.focus(), 80);
    return () => window.clearTimeout(t);
  }, [open, email, userGuidId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const method = methodKey(emailMethod);
  const description =
    method === "link"
      ? "Open the verification link we emailed you to finish setting up your account. If the email also includes a code, you can enter it below."
      : method === "code"
        ? "Enter the verification code we emailed you to activate your account."
        : "Your email is not verified yet. We emailed you a verification link and a code — open the link in your inbox, or enter the code below.";

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;

    const token = code.trim();
    if (!token) {
      setError("Enter the verification code from your email.");
      return;
    }

    setVerifying(true);
    setError("");
    setInfo("");

    try {
      let guid = userGuidId;

      // Older login responses may omit the user id; the validate endpoint can
      // resolve it from the email + code before we consume the code.
      if (!guid) {
        const resolved = await resolveValidation({
          context: "verification",
          token,
          email,
        });

        if (resolved.error || !resolved.data) {
          setError(resolved.error ?? "This code is invalid or has expired.");
          return;
        }
        guid = resolved.data.userGuidId;
      }

      const result = await confirmEmailVerificationCode(guid, email, token, "verification");

      if (result.error || result.success === false) {
        setError(result.error ?? result.message ?? "Verification failed. Please request a new code.");
        return;
      }

      setPhase("success");
    } catch {
      setError("Something went wrong while verifying. Please try again.");
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!userGuidId || resending) return;

    setResending(true);
    setError("");
    setInfo("");

    try {
      const result = await sendEmailVerificationCode(userGuidId, email);

      if (result.error || result.success === false) {
        setError(result.error ?? result.message ?? "Could not resend the verification email. Please try again.");
        return;
      }

      setInfo(result.message ?? `A fresh verification email is on its way to ${email}.`);
    } catch {
      setError("Could not resend the verification email. Please try again.");
    } finally {
      setResending(false);
    }
  };

  const handleContinue = () => {
    if (onVerified) onVerified(email);
    else onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-slate-950/60 px-4 py-6 backdrop-blur-sm"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unverified-email-title"
        className="relative w-full max-w-md rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>

        {phase === "success" ? (
          <div className="px-6 py-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h2 id="unverified-email-title" className="text-base font-bold text-slate-900 dark:text-white">
              Email verified
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              <span className="font-semibold">{email}</span> is now verified. You can sign in to continue.
            </p>
            <button
              type="button"
              onClick={handleContinue}
              className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-teal-600/20 transition hover:bg-teal-700"
            >
              Continue to Sign In
            </button>
          </div>
        ) : (
          <div className="px-5 pb-5 pt-6 sm:px-6">
            <div className="mb-4 flex items-start gap-3">
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400">
                <MailCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 id="unverified-email-title" className="text-base font-bold text-slate-900 dark:text-white">
                  Verify your email to sign in
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {description}
                </p>
              </div>
            </div>

            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                Verification sent to
              </p>
              <p className="mt-0.5 truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                {email}
              </p>
            </div>

            {error && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/90 p-2.5 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p className="flex-1 text-[11px] leading-snug">{error}</p>
              </div>
            )}

            {info && (
              <div className="mb-3 flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/90 p-2.5 text-teal-800 dark:border-teal-800/60 dark:bg-teal-950/40 dark:text-teal-200">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <p className="flex-1 text-[11px] leading-snug">{info}</p>
              </div>
            )}

            <form onSubmit={handleVerify} className="space-y-3">
              <div>
                <label htmlFor="verification-code" className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Verification code
                </label>
                <input
                  ref={inputRef}
                  id="verification-code"
                  name="code"
                  type="text"
                  inputMode="text"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Paste the code from your email"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 font-mono text-sm tracking-widest text-slate-900 shadow-2xs transition placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800/50 dark:text-white dark:focus:border-teal-400 dark:focus:bg-slate-800"
                />
                <p className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                  Tip: the same code is inside the verification email we sent you.
                </p>
              </div>

              <button
                type="submit"
                disabled={verifying}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-teal-600/20 transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {verifying ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <span>Verify Email</span>
                )}
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="text-[11px] font-semibold text-slate-500 transition hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Back to sign in
              </button>

              {userGuidId && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resending}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-600 transition hover:text-teal-700 disabled:opacity-60 dark:text-teal-400 dark:hover:text-teal-300"
                >
                  {resending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  <span>{resending ? "Sending..." : "Resend verification email"}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
