'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Headset,
  LogIn,
  MessageCircleMore,
  RefreshCw,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { useCurrentSystemUser } from '@/lib/hooks/users/account/current/useCurrentSystemUser';
import {
  fetchRelativeSupportMessages,
  supportService,
  type SupportMessageItem,
} from '@/lib/services/auth/supportService';
import LoginModal from '@/app/(web)/auth/modals/Login';
import RegisterModal from '@/app/(web)/auth/modals/Register';

type ChatBubble = {
  id: string;
  from: 'user' | 'support';
  text: string;
  createdAt: string;
  isTemp?: boolean;
};

type SupportCollectionPayload =
  | SupportMessageItem[]
  | {
      items?: SupportMessageItem[];
      records?: SupportMessageItem[];
      data?: SupportMessageItem[];
    }
  | null
  | undefined;

const POLL_MS = 7000;

function formatTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function extractItems(raw: unknown): SupportMessageItem[] {
  const payload = raw as SupportCollectionPayload;
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.records)) return payload.records;
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

function mapToChat(items: SupportMessageItem[]): ChatBubble[] {
  const bubbles: ChatBubble[] = [];

  for (const item of items) {
    const id = String(item.guidId || item.id || Math.random());
    const userText = (item.message || '').trim();
    const supportReply = (item.response || '').trim();

    if (userText) {
      bubbles.push({
        id: `${id}-user`,
        from: 'user',
        text: userText,
        createdAt: item.createdAt || new Date().toISOString(),
      });
    }

    if (supportReply) {
      bubbles.push({
        id: `${id}-support`,
        from: 'support',
        text: supportReply,
        createdAt:
          item.respondedAt || item.updatedAt || item.createdAt || new Date().toISOString(),
      });
    }
  }

  return bubbles.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

function mergeServerAndLocal(serverBubbles: ChatBubble[], prevBubbles: ChatBubble[]): ChatBubble[] {
  // Keep any temporary/optimistic bubbles that haven't appeared from the server yet
  const pendingTemps = prevBubbles.filter((b) => {
    if (!b.isTemp) return false;
    const alreadyOnServer = serverBubbles.some(
      (sb) => sb.from === 'user' && sb.text.trim() === b.text.trim()
    );
    return !alreadyOnServer;
  });

  return [...serverBubbles, ...pendingTemps].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export default function Tawkto() {
  const { user, authenticated, loading: authLoading } = useCurrentSystemUser();
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [text, setText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authModalStep, setAuthModalStep] = useState<'login' | 'register' | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(
    async (silent = false) => {
      if (!authenticated) return;
      if (!silent) setIsLoading(true);

      try {
        const result = await fetchRelativeSupportMessages({
          dynamicItems: 100,
        });

        if (result?.error || result?.success === false) {
          throw new Error(result.error ?? result.message ?? 'Unable to load messages.');
        }

        const list = extractItems(result?.data);
        const serverBubbles = mapToChat(list);

        setMessages((prev) => mergeServerAndLocal(serverBubbles, prev));
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load messages.');
        }
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [authenticated]
  );

  useEffect(() => {
    if (authLoading || !authenticated) return;
    void loadMessages();
    const timer = window.setInterval(() => void loadMessages(true), POLL_MS);
    return () => window.clearInterval(timer);
  }, [authLoading, authenticated, loadMessages]);

  useEffect(() => {
    if (isOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isOpen, messages.length]);

  const sendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || isSending) return;

    if (!authenticated || !user) {
      setAuthModalStep('login');
      return;
    }

    setIsSending(true);
    setError(null);

    try {
      const result = await supportService('SupportMessage', 'Store', {
        userGuidId: user.guidId,
        email: user.email || '',
        phone: user.phoneNumber || '',
        category: 'Website Chat',
        priority: 'Normal',
        title: `Chat — ${user.userName || user.email || 'User'}`,
        message: cleanText,
        source: 'website_chat_widget',
      });

      if (result?.error || result?.success === false) {
        throw new Error(result.error ?? result.message ?? 'Unable to send message.');
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `temp-${Date.now()}`,
          from: 'user',
          text: cleanText,
          createdAt: new Date().toISOString(),
          isTemp: true,
        },
      ]);
      setText('');
      await loadMessages(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed bottom-6 right-6 z-50">
      {isOpen && (
        <div
          className="absolute bottom-16 right-0 flex w-[calc(100vw-2rem)] max-w-[360px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
          style={{ height: 'min(500px, calc(100vh - 8rem))' }}
        >
          {/* Header */}
          <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
            <MessageCircleMore className="h-5 w-5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm font-bold">Support</p>
              <p className="text-[11px] text-emerald-100">
                {authenticated ? 'We usually reply soon' : 'Log in to chat'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="rounded-full p-1 hover:bg-white/15"
              aria-label="Close chat"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!authLoading && !authenticated ? (
            <div className="flex flex-1 flex-col items-center justify-center bg-[#e5ded8] px-6 text-center">
              <Headset className="h-10 w-10 text-emerald-700" />
              <h2 className="mt-3 text-base font-bold text-slate-900">Chat with support</h2>
              <p className="mt-1 text-xs text-slate-600">
                Log in or register to message our team.
              </p>
              <div className="mt-4 flex w-full flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setAuthModalStep('login')}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#075e54] py-2.5 text-sm font-bold text-white"
                >
                  <LogIn className="h-4 w-4" /> Login
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModalStep('register')}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-700/30 bg-white py-2.5 text-sm font-bold text-emerald-800"
                >
                  <UserPlus className="h-4 w-4" /> Register
                </button>
              </div>
            </div>
          ) : (
            <>
              {error && (
                <div className="bg-rose-50 px-3 py-1.5 text-xs text-rose-700">{error}</div>
              )}

              {/* Messages */}
              <div className="flex-1 overflow-y-auto bg-[#e5ded8] px-3 py-4">
                {isLoading ? (
                  <p className="text-center text-xs text-slate-600">Loading messages...</p>
                ) : messages.length === 0 ? (
                  <p className="mt-16 text-center text-xs text-slate-600">
                    No messages yet. Say hello below!
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {messages.map((msg) => {
                      const isUser = msg.from === 'user';
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[82%] rounded-xl px-3 py-2 text-sm shadow-sm ${
                              isUser
                                ? 'rounded-br-none bg-[#dcf8c6] text-slate-900'
                                : 'rounded-bl-none bg-white text-slate-900'
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                            <span className="mt-1 block text-right text-[10px] text-slate-500">
                              {formatTime(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={endRef} />
                  </div>
                )}
              </div>

              {/* Input */}
              <form
                onSubmit={sendMessage}
                className="flex items-center gap-2 border-t bg-slate-50 px-3 py-2.5"
              >
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm outline-none focus:border-emerald-600"
                />
                <button
                  type="submit"
                  disabled={isSending || !text.trim()}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#075e54] text-white disabled:opacity-50"
                >
                  {isSending ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-label="Support Chat"
        className="flex h-14 w-14 items-center justify-center rounded-full bg-teal-700 text-white shadow-xl hover:bg-teal-600"
      >
        {isOpen ? <X className="h-6 w-6" /> : <Headset className="h-6 w-6" />}
      </button>

      <LoginModal
        isOpen={authModalStep === 'login'}
        onClose={() => setAuthModalStep(null)}
        onSwitchToRegister={() => setAuthModalStep('register')}
        redirectPath="/"
      />
      <RegisterModal
        isOpen={authModalStep === 'register'}
        onClose={() => setAuthModalStep(null)}
        onSwitchToLogin={() => setAuthModalStep('login')}
      />
    </div>
  );
}