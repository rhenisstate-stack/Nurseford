"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FaBullhorn } from "react-icons/fa6";
import {
  Send,
  X,
  CheckCheck,
  Clock,
  Inbox,
  Mail,
  RefreshCw,
  Star,
  Headset,
  Search,
  ExternalLink,
} from "lucide-react";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";
import { useRelativeHeedMessage } from "@/lib/hooks/users/heed/relative/useRelativeHeedMessage";
import {
  useUpdateHeedMessageStatus,
  HEED_STATUS_EVENT,
} from "@/lib/hooks/users/heed/status/useUpdateHeedMessageStatus";
import {
  submitSupportIssue,
  type ClientReadStatus,
} from "@/lib/services/auth/supportService";
import { timeAgo } from "@/app/(web)/pages/heed/partials/heedFormat";

interface HeedMessageBellDropdownProps {
  currentDashboard?: string;
  align?: "right" | "left" | "center";
  triggerClassName?: string;
}

type Filter = "All" | ClientReadStatus;

type SupportPreset = {
  label: string;
  topic: string;
  template: string;
};

const FILTERS: { key: Filter; label: string; icon: React.ReactNode }[] = [
  { key: "All", label: "All", icon: <Inbox className="h-3 w-3" /> },
  { key: "Unread", label: "Unread", icon: <Mail className="h-3 w-3" /> },
  { key: "Later", label: "Later", icon: <Clock className="h-3 w-3" /> },
  { key: "Starred", label: "Starred", icon: <Star className="h-3 w-3" /> },
];

const PRESETS: SupportPreset[] = [
  { label: "Exam or Technical Issue", topic: "Exam or Technical Issue", template: "Hi support, I'm running into a technical issue with an exam or practice test: " },
  { label: "Unable To Access Account", topic: "Unable To Access Account", template: "Hi support, I'm having trouble accessing my PubNurse account. Here is what happens when I try to log in: " },
  { label: "Payment / Billing Issue", topic: "Payment / Billing Issue", template: "Hi support, I have a question about a payment or billing issue: " },
  { label: "Account Recovery Problem", topic: "Account Recovery Problem", template: "Hi support, I need help recovering my account. The issue I'm facing is: " },
  { label: "Something Else", topic: "General Inquiry", template: "" },
];

const DEFAULT_COMPOSER_PLACEHOLDER = "Type your message...";
const SOMETHING_ELSE_PLACEHOLDER = "Describe what you need help with, and our support team will get back to you...";

const MIN_LENGTH = 10;

function StatusBadge({ status }: { status?: string | null }) {
  const classes =
    status === "Resolved"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60"
      : status === "Responded"
      ? "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60"
      : "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60";
  return (
    <span className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${classes}`}>
      {status || "Open"}
    </span>
  );
}

export default function HeedMessageBellDropdown({
  currentDashboard = "rn-nursing",
  align = "right",
  triggerClassName,
}: HeedMessageBellDropdownProps) {
  const { user } = useCurrentSystemUser();
  const [isOpen, setIsOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<Filter>("All");
  const [searchInput, setSearchInput] = useState("");

  const [selectedTopic, setSelectedTopic] = useState<string>(PRESETS[0].topic);
  const [composerText, setComposerText] = useState("");
  const [composerPlaceholder, setComposerPlaceholder] = useState(DEFAULT_COMPOSER_PLACEHOLDER);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [sendSuccess, setSendSuccess] = useState("");

  const containerRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<NodeJS.Timeout | null>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);

  const { messages, setMessageSearch, isLoading, error, refetch } = useRelativeHeedMessage({
    items: 60,
    clientStatus: statusFilter === "All" ? null : statusFilter,
    pollMs: isOpen ? 7000 : 0,
  });

  const { updateStatus, isUpdating } = useUpdateHeedMessageStatus();

  useEffect(() => {
    const t = setTimeout(() => {
      setMessageSearch(searchInput.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, setMessageSearch]);

  useEffect(() => {
    if (!sendSuccess) return;
    const t = setTimeout(() => setSendSuccess(""), 4000);
    return () => clearTimeout(t);
  }, [sendSuccess]);

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [composerText]);

  // Click-away & Escape key handler: stays open until click outside / close / Escape.
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Hover to open (optional smooth entry), but NO mouseLeave auto-close!
  const handleMouseEnter = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => {
      setIsOpen(true);
    }, 150);
  };

  const handleToggleClick = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setIsOpen((prev) => !prev);
  };

  const unreadMessages = messages.filter((m) => m.clientReadStatus === "Unread" || !m.isRead);
  const unreadIds = unreadMessages.map((m) => m.guidId).filter(Boolean);

  const thread = useMemo(() => {
    return [...messages].sort((a, b) => {
      const at = new Date(a.createdAt || a.updatedAt || (a as any).respondedAt || 0).getTime();
      const bt = new Date(b.createdAt || b.updatedAt || (b as any).respondedAt || 0).getTime();
      return at - bt;
    });
  }, [messages]);

  useEffect(() => {
    if (!isOpen) return;
    threadEndRef.current?.scrollIntoView({ block: "end" });
  }, [isOpen, thread.length, sendSuccess]);

  const applyStatus = async (ids: string[], status: ClientReadStatus) => {
    if (!ids.length) return;
    await updateStatus(ids, status);
    refetch();
  };

  const handleSendNewConversation = async () => {
    setSendError("");
    setSendSuccess("");

    const clean = composerText.trim();
    if (clean.length < MIN_LENGTH) {
      setSendError(`Write at least ${MIN_LENGTH} characters (${clean.length}/${MIN_LENGTH})`);
      return;
    }

    const rawPhone = user?.phoneNumber || "";
    const userPhone = rawPhone
      ? (rawPhone.startsWith("+") ? rawPhone : "+" + rawPhone.replace(/\D/g, ""))
      : "";
    const email = user?.email || "";

    if (!email || !userPhone) {
      setSendError("Your account email and phone number are required to contact support.");
      return;
    }

    const category = selectedTopic || "General Inquiry";
    try {
      setIsSending(true);
      const result = await submitSupportIssue({
        ...(user?.guidId ? { userGuidId: user.guidId } : {}),
        email,
        phone: userPhone,
        category,
        message: clean,
      });

      if (result?.error || result?.success === false) {
        throw new Error(result?.error ?? result?.message ?? "Failed to send message.");
      }

      setComposerText("");
      setSelectedTopic("");
      setComposerPlaceholder(DEFAULT_COMPOSER_PLACEHOLDER);
      setSendSuccess("Message sent to PubNurse Support ✅");
      window.dispatchEvent(new CustomEvent(HEED_STATUS_EVENT));
      await refetch();
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setIsSending(false);
    }
  };

  const handlePresetClick = (preset: SupportPreset) => {
    setSelectedTopic(preset.topic);
    setComposerText(preset.template);
    setComposerPlaceholder(preset.label === "Something Else" ? SOMETHING_ELSE_PLACEHOLDER : DEFAULT_COMPOSER_PLACEHOLDER);
    setSendError("");
    requestAnimationFrame(() => {
      const el = areaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
  };

  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSending) handleSendNewConversation();
    }
  };

  const alignmentClass =
    align === "left"
      ? "sm:left-0 sm:right-auto"
      : align === "center"
      ? "sm:left-1/2 sm:-translate-x-1/2 sm:right-auto"
      : "sm:right-0 sm:left-auto";

  return (
    <div ref={containerRef} className="relative inline-block" onMouseEnter={handleMouseEnter}>
      <button
        type="button"
        onClick={handleToggleClick}
        aria-label={unreadIds.length > 0 ? `${unreadIds.length} new messages` : "Notifications & Messages"}
        title={unreadIds.length > 0 ? `${unreadIds.length} new message${unreadIds.length === 1 ? "" : "s"}` : "Message Support"}
        aria-expanded={isOpen}
        aria-haspopup="true"
        className={
          triggerClassName ||
          "relative flex items-center justify-center w-9 h-9 lg:w-10 lg:h-10 rounded-lg border border-[var(--text-color)]/25 text-[var(--text-color)] hover:bg-[var(--text-color)]/10 transition-colors cursor-pointer"
        }
      >
        <FaBullhorn className="w-[16px] h-[16px] lg:w-[18px] lg:h-[18px]" />
        {unreadIds.length > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs animate-pulse">
            {unreadIds.length > 99 ? "99+" : unreadIds.length}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div className="fixed inset-0 bg-black/25 sm:hidden z-40" onClick={() => setIsOpen(false)} />

          <div
            role="dialog"
            aria-label="Message Support"
            className={`fixed sm:absolute inset-x-2 top-14 sm:top-full mt-1 sm:mt-2 sm:w-[460px] max-w-[calc(100vw-1.5rem)] max-h-[min(650px,calc(100vh-4.5rem))] sm:max-h-[min(650px,calc(100vh-5rem))] rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#1E293B] shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150 overflow-hidden flex flex-col ${alignmentClass}`}
          >
            <div className="bg-white dark:bg-[#1E293B] border-b border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-between shrink-0 select-none">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-2xs">
                  <Headset className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm text-navy dark:text-white leading-tight">Support Messages</h3>
                    {unreadIds.length > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800 px-2 py-0.5 rounded-full">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
                        {unreadIds.length} new
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60 px-2 py-0.5 rounded-full">
                        All caught up
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-navy/55 dark:text-white/50 leading-tight">Clinical &amp; technical inquiries</p>
                </div>
              </div>

              <div className="flex items-center gap-1 text-navy/60 dark:text-white/60">
                <button type="button" onClick={() => refetch()} disabled={isLoading} className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-navy dark:hover:text-white transition cursor-pointer" title="Refresh messages">
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                </button>
                <button type="button" onClick={() => setIsOpen(false)} className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-navy dark:hover:text-white transition cursor-pointer" title="Close" aria-label="Close">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-[#16233B] px-3.5 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-800/80 p-0.5">
                  {FILTERS.map((f) => (
                    <button key={f.key} type="button" onClick={() => setStatusFilter(f.key)} className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer ${statusFilter === f.key ? "bg-white dark:bg-[#1E293B] text-navy dark:text-white shadow-2xs" : "text-navy/60 dark:text-white/60 hover:text-navy dark:hover:text-white"}`}>
                      {f.icon}
                      <span>{f.label}</span>
                    </button>
                  ))}
                </div>
                {unreadIds.length > 0 && (
                  <button type="button" onClick={() => applyStatus(unreadIds, "Read")} disabled={isUpdating} className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-navy/80 dark:text-white/80 shadow-2xs transition hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer">
                    <CheckCheck className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-navy/40 dark:text-white/40" />
                <input type="text" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search conversations..." className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] pl-8 pr-3 py-1.5 text-xs text-navy dark:text-white placeholder:text-navy/40 dark:placeholder:text-white/40 outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 scrollbar-thin bg-slate-50/70 dark:bg-[#0F172A]">
              {error && <div className="rounded-xl border border-red-500/30 bg-red-50 dark:bg-red-950/40 p-2.5 text-xs text-red-600 dark:text-red-300">{error}</div>}

              {isLoading && messages.length === 0 && (
                <div className="space-y-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex animate-pulse items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white dark:bg-white/5">
                      <div className="h-9 w-9 rounded-xl bg-slate-200 dark:bg-slate-700" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-1/3 rounded bg-slate-200 dark:bg-slate-700" />
                        <div className="h-2.5 w-2/3 rounded bg-slate-200 dark:bg-slate-700" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!isLoading && thread.length === 0 && (
                <div className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-8 text-center bg-white dark:bg-[#16233B] shadow-2xs">
                  <Inbox className="h-7 w-7 text-navy/40 dark:text-white/40" />
                  <p className="text-xs font-bold text-navy dark:text-white">{statusFilter === "All" ? "No messages yet" : `No ${statusFilter.toLowerCase()} messages`}</p>
                  <p className="text-[11px] text-navy/55 dark:text-white/50">Send a message below and our team will get back to you.</p>
                </div>
              )}

              {thread.map((m) => {
                const isUnread = m.clientReadStatus === "Unread" || !m.isRead;
                const topic = (m.category || "").trim();
                const body = (m.message || "").trim();
                const showTopic = !!topic && topic.toLowerCase() !== body.toLowerCase();
                return (
                  <div key={m.guidId || m.id} className="space-y-2">
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-blue-600 text-white px-3 py-2 shadow-2xs">
                        <div className="flex items-center gap-2 mb-1">
                          {showTopic && <span className="text-[9px] font-bold uppercase tracking-wide text-blue-100/90">{topic}</span>}
                          {isUnread && <span className="h-1.5 w-1.5 rounded-full bg-white/90" />}
                        </div>
                        <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">{m.message}</p>
                        <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-blue-100/80">
                          <span>{timeAgo(m.createdAt || m.updatedAt)}</span>
                          <StatusBadge status={m.status} />
                        </div>
                      </div>
                    </div>

                    {m.response ? (
                      <div className="flex justify-start">
                        <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#16233B] px-3 py-2 shadow-2xs">
                          <div className="flex items-center gap-2 mb-1">
                            <div className="flex h-5 w-5 items-center justify-center rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                              <Headset className="h-3 w-3" />
                            </div>
                            <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">PubNurse Support</span>
                          </div>
                          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words text-navy/85 dark:text-white/85">{m.response}</p>
                          <div className="mt-1 text-[10px] text-navy/45 dark:text-white/40">{timeAgo((m as any).respondedAt ?? m.updatedAt ?? m.createdAt)}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-start">
                        <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 px-3 py-2">
                          <p className="text-[11px] text-navy/55 dark:text-white/50">Waiting for support response...</p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={threadEndRef} />
            </div>

            <div className="border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#16233B] p-3 space-y-2 shrink-0">
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handlePresetClick(preset)}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer active:scale-[0.98] ${selectedTopic === preset.topic ? "bg-blue-600 text-white shadow-2xs hover:bg-blue-700" : "bg-slate-100 dark:bg-slate-800 text-navy/70 dark:text-white/70 hover:bg-slate-200 dark:hover:bg-slate-700 active:bg-slate-300 dark:active:bg-slate-600"}`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex items-end gap-2">
                <textarea ref={areaRef} rows={2} value={composerText} onChange={(e) => setComposerText(e.target.value)} onKeyDown={onComposerKeyDown} placeholder={composerPlaceholder} className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/60 px-3 py-2 text-xs outline-none transition focus:border-blue-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-1 focus:ring-blue-500/20 text-navy dark:text-white placeholder:text-navy/40 dark:placeholder:text-white/40" />
                <button type="button" onClick={handleSendNewConversation} disabled={isSending || composerText.trim().length === 0} aria-label="Send" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition active:scale-95 disabled:opacity-40 cursor-pointer">
                  <Send className={`h-4 w-4 ${isSending ? "animate-pulse" : ""}`} />
                </button>
              </div>

              <div className="flex items-center justify-between px-1 text-[10px]">
                <span className="text-navy/45 dark:text-white/40">Enter to send · Shift+Enter for newline</span>
                {sendError ? <span className="font-semibold text-red-500">{sendError}</span> : sendSuccess ? <span className="font-semibold text-emerald-600 dark:text-emerald-400">{sendSuccess}</span> : <span className="text-navy/45 dark:text-white/40">{composerText.trim().length} chars</span>}
              </div>
            </div>

            <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-[#16233B] flex items-center justify-between gap-2 shrink-0 text-xs">
              <span className="text-[11px] font-medium text-navy/55 dark:text-white/50">{messages.length} conversation{messages.length === 1 ? "" : "s"}</span>
              <Link href="/pages/heed/relative" onClick={() => setIsOpen(false)} className="py-1 px-3 rounded-lg bg-[#0A2540] hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-700 text-white font-semibold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer">
                <span>Open Full Inbox</span>
                <ExternalLink className="w-3 h-3 opacity-80" />
              </Link>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
