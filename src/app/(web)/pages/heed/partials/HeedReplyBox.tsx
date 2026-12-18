"use client";

import { useEffect, useRef, useState } from "react";
import { Send, X, MessageSquarePlus } from "lucide-react";
import {
  submitSupportIssue,
  type SupportMessageItem,
} from "@/lib/services/auth/supportService";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";
import { HEED_STATUS_EVENT } from "@/lib/hooks/users/heed/status/useUpdateHeedMessageStatus";

type SupportPreset = {
  label: string;
  topic: string;
  template: string;
};

const PRESETS: SupportPreset[] = [
  { label: "Exam or Technical Issue", topic: "Exam or Technical Issue", template: "Hi support, I'm running into a technical issue with an exam or practice test: " },
  { label: "Unable To Access Account", topic: "Unable To Access Account", template: "Hi support, I'm having trouble accessing my PubNurse account. Here is what happens when I try to log in: " },
  { label: "Payment / Billing Issue", topic: "Payment / Billing Issue", template: "Hi support, I have a question about a payment or billing issue: " },
  { label: "Account Recovery Problem", topic: "Account Recovery Problem", template: "Hi support, I need help recovering my account. The issue I'm facing is: " },
  { label: "Something Else", topic: "General Inquiry", template: "" },
];

const DEFAULT_PLACEHOLDER = "Tell us what you need assistance with . . .";
const SOMETHING_ELSE_PLACEHOLDER = "Describe what you need help with, and our support team will get back to you...";
const REPLY_PLACEHOLDER = "Type a reply . . .";

const MIN_LENGTH = 10;

export default function HeedReplyBox({
  parent = null,
  onSent,
}: {
  parent?: SupportMessageItem | null;
  onSent?: (text: string, sentAt: string) => void;
}) {
  const { user } = useCurrentSystemUser();

  const [selectedTopic, setSelectedTopic] = useState<string>(PRESETS[0].topic);
  const [text, setText] = useState("");
  const [placeholder, setPlaceholder] = useState(parent ? REPLY_PLACEHOLDER : DEFAULT_PLACEHOLDER);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const areaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow the textarea
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(""), 4000);
    return () => clearTimeout(t);
  }, [success]);

  const handleSend = async () => {
    setError("");
    setSuccess("");

    const clean = text.trim();
    if (clean.length < MIN_LENGTH) {
      setError(`Write at least ${MIN_LENGTH} characters (${clean.length}/${MIN_LENGTH})`);
      return;
    }

    const rawPhone =
      (user as any)?.phoneNumber || user?.phones?.find((p) => p.isPrimary)?.phoneNumber || "";
    const userPhone = rawPhone
      ? rawPhone.startsWith("+")
        ? rawPhone
        : "+" + rawPhone.replace(/\D/g, "")
      : "";

    const email = parent?.email || user?.email || "";
    const phone = parent?.phone || userPhone;

    if (!email) {
      setError("No email on file for your account. Please use the Support page.");
      return;
    }

    const body = parent
      ? `[Reply to "${parent.title}" · Ref ${parent.guidId}]\n\n${clean}`
      : clean;

    try {
      setIsSending(true);

      const result = await submitSupportIssue({
        ...(user ? { userGuidId: user.guidId } : {}),
        email,
        phone,
        category: parent?.category ?? (selectedTopic || "General Inquiry"),
        message: body,
      });

      if (result?.error || result?.success === false) {
        throw new Error(result.error ?? result.message ?? "Failed to send message ⚓");
      }

      setText("");
      setSelectedTopic("");
      setPlaceholder(parent ? REPLY_PLACEHOLDER : DEFAULT_PLACEHOLDER);
      setSuccess("Sent ✅");
      window.dispatchEvent(new CustomEvent(HEED_STATUS_EVENT));
      onSent?.(clean, new Date().toISOString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message ⚓");
    } finally {
      setIsSending(false);
    }
  };

  const handlePresetClick = (preset: SupportPreset) => {
    setSelectedTopic(preset.topic);
    setText(preset.template);
    setPlaceholder(preset.label === "Something Else" ? SOMETHING_ELSE_PLACEHOLDER : (parent ? REPLY_PLACEHOLDER : DEFAULT_PLACEHOLDER));
    setError("");
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSending) handleSend();
    }
  };

  const composer = (
    <>
      <div className="flex items-end gap-2.5">
        <textarea
          ref={areaRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="max-h-40 flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/50 px-4 py-2.5 text-sm text-navy dark:text-white placeholder:text-navy/40 dark:placeholder:text-white/40 outline-none transition focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-blue-500/20"
        />
        <button
          type="button"
          onClick={handleSend}
          disabled={isSending || text.trim().length === 0}
          aria-label="Send"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-2xs transition hover:bg-blue-700 active:scale-95 disabled:opacity-40 disabled:hover:scale-100 cursor-pointer"
        >
          <Send className={`h-4 w-4 ${isSending ? "animate-pulse" : ""}`} />
        </button>
      </div>

      <div className="mt-1.5 flex items-center justify-between px-1 text-[11px]">
        <span className="text-navy/45 dark:text-white/40">Press Enter to send · Shift+Enter for new line</span>
        {error ? (
          <span className="font-semibold text-red-500">{error}</span>
        ) : success ? (
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">{success}</span>
        ) : (
          <span className="text-navy/45 dark:text-white/40">{text.trim().length} chars</span>
        )}
      </div>
    </>
  );

  // ── Reply composer (single message page) ──
  if (parent) return <div>{composer}</div>;

  // ── New conversation card (list page) ──
  return (
    <section className="space-y-3.5 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#1E293B] p-5 shadow-xs transition-all">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-navy dark:text-white">
          <MessageSquarePlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          New Message To Support
        </h2>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => handlePresetClick(preset)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer active:scale-[0.98] ${
              selectedTopic === preset.topic
                ? "bg-blue-600 text-white shadow-2xs hover:bg-blue-700"
                : "bg-slate-100 dark:bg-slate-800/80 text-navy/70 dark:text-white/70 hover:bg-slate-200/80 dark:hover:bg-slate-700 active:bg-slate-300 dark:active:bg-slate-600"
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {composer}
    </section>
  );
}