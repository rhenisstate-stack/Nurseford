"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Loader2,
  Maximize2,
  MessageCircleMore,
  Minus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";

type ChatRole = "user" | "assistant";

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
}

const GREETING: ChatMessage = {
  id: "pn-ai-welcome",
  role: "assistant",
  content:
    "Hi, I'm PN AI — the PubNurse assistant. Ask me about navigating PubNurse, courses and subjects, exams, email verification, accounts, subscriptions, or reports. I only answer PubNurse questions.",
};

const SUGGESTIONS = [
  "How do I start RN Exams Prep",
  "What courses are available?",
  "How do I verify my email?",
  "Where can I see my progress?",
];

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return tokens.map((token, index) => {
    if (!token) return null;
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <code
          key={index}
          className="rounded bg-slate-100 px-1 py-0.5 text-[11.5px] text-teal-700 dark:bg-slate-900/60 dark:text-teal-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return <strong key={index}>{token.slice(2, -2)}</strong>;
    }
    const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      const [, label, href] = link;
      const safe = href.startsWith("/") || /^https?:\/\//i.test(href);
      if (!safe) return <span key={index}>{label}</span>;
      return (
        <a
          key={index}
          href={href}
          target={href.startsWith("http") ? "_blank" : undefined}
          rel="noopener noreferrer"
          className="font-medium text-teal-700 underline underline-offset-2 dark:text-teal-300"
        >
          {label}
        </a>
      );
    }
    return <span key={index}>{token}</span>;
  });
}

function MessageBody({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, index) => {
        const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
        const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
        if (heading) {
          return (
            <p key={index} className="font-semibold">
              {renderInline(heading[1])}
            </p>
          );
        }
        if (bullet) {
          return (
            <p key={index} className="flex gap-1.5">
              <span aria-hidden="true">•</span>
              <span>{renderInline(bullet[1])}</span>
            </p>
          );
        }
        if (!line.trim()) return <span key={index} className="block h-1.5" />;
        return <p key={index}>{renderInline(line)}</p>;
      })}
    </>
  );
}

let messageCounter = 0;
const nextId = () => `pn-ai-${Date.now()}-${messageCounter++}`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export default function PubNurseAI() {
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<DragState | null>(null);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const reset = useCallback(() => {
    stop();
    setMessages([GREETING]);
    setInput("");
    setError("");
    window.setTimeout(() => inputRef.current?.focus(), 60);
  }, [stop]);

  // Closing (the X) cancels any in-flight answer and starts a fresh chat, so
  // the next time PN AI is opened it does not resume the old conversation.
  const close = useCallback(() => {
    stop();
    setOpen(false);
    setMinimized(false);
    setMessages([GREETING]);
    setInput("");
    setError("");
  }, [stop]);

  const openChat = useCallback(() => {
    setMinimized(false);
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      if (!minimized) inputRef.current?.focus();
    }, 80);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, minimized, close]);

  useEffect(() => {
    if (!open || minimized) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, streaming, open, minimized]);

  const handleDragStart = (event: React.PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button")) return;

    const panel = panelRef.current;
    if (!panel) return;

    const rect = panel.getBoundingClientRect();
    const margin = 8;
    const baseLeft = rect.left - dragOffset.x;
    const baseTop = rect.top - dragOffset.y;

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: dragOffset.x,
      originY: dragOffset.y,
      minX: margin - baseLeft,
      maxX: window.innerWidth - margin - baseLeft - rect.width,
      minY: margin - baseTop,
      maxY: window.innerHeight - margin - baseTop - rect.height,
    };

    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleDragMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const nextX = drag.originX + (event.clientX - drag.startX);
    const nextY = drag.originY + (event.clientY - drag.startY);

    setDragOffset({
      x: clamp(nextX, Math.min(drag.minX, drag.maxX), Math.max(drag.minX, drag.maxX)),
      y: clamp(nextY, Math.min(drag.minY, drag.maxY), Math.max(drag.minY, drag.maxY)),
    });
  };

  const handleDragEnd = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || streaming) return;

    const userMessage: ChatMessage = { id: nextId(), role: "user", content: text };
    const assistantId = nextId();
    const history = [...messages, userMessage];

    setMessages([...history, { id: assistantId, role: "assistant", content: "" }]);
    setInput("");
    setError("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: history.map((message) => ({
            role: message.role,
            content: message.content,
          })),
        }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          data?.error || `PN AI is unavailable right now (${res.status}).`
        );
      }

      if (!res.body) {
        throw new Error("PN AI returned an empty response.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId ? { ...message, content: answer } : message
          )
        );
      }

      if (!answer.trim()) {
        throw new Error("PN AI returned an empty response.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantId && !message.content
              ? { ...message, content: "Stopped." }
              : message
          )
        );
      } else {
        const message =
          err instanceof Error
            ? err.message
            : "PN AI could not answer right now. Please try again.";
        setError(message);
        setMessages((current) =>
          current.filter(
            (item) => !(item.id === assistantId && item.content === "")
          )
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => (open ? close() : openChat())}
        aria-label={open ? "Close PN AI and start a new chat" : "Open PN AI, the PubNurse assistant"}
        aria-expanded={open}
        className="group fixed bottom-24 right-4 z-[10055] flex h-14 items-center gap-2 rounded-full bg-gradient-to-r from-teal-600 via-teal-600 to-sky-700 px-4 text-white shadow-xl shadow-teal-900/20 transition-all duration-200 hover:from-teal-500 hover:to-sky-600 hover:shadow-2xl focus:outline-none focus:ring-4 focus:ring-teal-300 active:scale-95 sm:right-6"
      >
        <span className="absolute -right-0.5 -top-0.5 flex h-3.5 w-3.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
          <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" />
        </span>
        {open ? (
          <X className="h-5 w-5" />
        ) : (
          <Bot className="h-5 w-5 transition-transform duration-200 group-hover:scale-110" />
        )}
        <span className="text-xs font-bold tracking-wide">PN AI</span>
      </button>

      {open && (
        <section
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="PN AI, the PubNurse assistant"
          style={{ transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)` }}
          className="fixed bottom-40 right-4 z-[10060] flex max-h-[min(70vh,600px)] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl shadow-slate-950/20 dark:border-slate-700 dark:bg-[#1E293B] sm:right-6 sm:w-[400px]"
        >
          <header
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
            title="Drag to move"
            className="flex cursor-grab touch-none select-none items-center gap-3 border-b border-slate-100 bg-gradient-to-r from-teal-600 to-sky-700 px-4 py-3 text-white active:cursor-grabbing dark:border-slate-700"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-sm font-bold leading-tight">
                PN AI
                <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide">
                  PubNurse
                </span>
              </p>
              <p className="truncate text-[11px] text-white/80">
                {minimized ? "Chat minimized · drag or expand" : "PubNurse AI · app help only"}
              </p>
            </div>
            <button
              type="button"
              onClick={reset}
              aria-label="Start a new chat"
              title="New chat"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setMinimized((value) => !value)}
              aria-label={minimized ? "Expand PN AI" : "Minimize PN AI"}
              title={minimized ? "Expand" : "Minimize"}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
            >
              {minimized ? <Maximize2 className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close PN AI and start a new chat"
              title="Close (starts a new chat next time)"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          {!minimized && (
          <div
            ref={scrollRef}
            aria-live="polite"
            className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 px-4 py-4 dark:bg-slate-900/40"
          >
            {messages.map((message, index) => {
              const isUser = message.role === "user";
              const isPlaceholder = !message.content && message.role === "assistant";
              return (
                <div
                  key={message.id}
                  className={`flex items-end gap-2 ${isUser ? "justify-end" : "justify-start"}`}
                >
                  {!isUser && (
                    <span className="mb-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white shadow-sm">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div
                    className={`max-w-[85%] break-words rounded-2xl px-3.5 py-2.5 text-[12.5px] leading-relaxed shadow-sm ${
                      isUser
                        ? "rounded-br-md bg-teal-600 text-white"
                        : "rounded-bl-md border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    }`}
                  >
                    {isPlaceholder ? (
                      <span className="flex items-center gap-1 py-0.5">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500 [animation-delay:-0.2s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500 [animation-delay:-0.1s]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-500" />
                      </span>
                    ) : (
                      <MessageBody text={message.content} />
                    )}
                    {isUser && index === messages.length - 1 && streaming && (
                      <span className="sr-only">Sending</span>
                    )}
                  </div>
                </div>
              );
            })}

            {messages.length === 1 && (
              <div className="pt-1">
                <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                  <MessageCircleMore className="h-3 w-3" />
                  Try asking
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => send(suggestion)}
                      className="rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-600 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-teal-700 dark:hover:bg-teal-950/40 dark:hover:text-teal-300"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-snug text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                {error}
              </div>
            )}
          </div>
          )}

          {!minimized && (
          <div className="border-t border-slate-100 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-[#1E293B]">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder="Ask about PubNurse..."
                aria-label="Message PN AI"
                className="max-h-24 min-h-[40px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-[12.5px] text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-teal-400 dark:focus:bg-slate-800"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={stop}
                  aria-label="Stop PN AI response"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-700 text-white transition hover:bg-slate-800"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={!input.trim()}
                  aria-label="Send message to PN AI"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-md shadow-teal-600/20 transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {streaming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              )}
            </div>
            <p className="mt-1.5 text-center text-[9.5px] leading-snug text-slate-400 dark:text-slate-500">
              PN AI helps with PubNurse only. It can make mistakes — don&apos;t share
              passwords. For account help, contact support.
            </p>
          </div>
          )}
        </section>
      )}
    </>
  );
}
