import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { buildSystemPrompt } from "@/lib/ai/knowledge";
import { formatCourseDropdownName } from "@/lib/utils/exams/formatCourseDropdownName";

/**
 * PN AI (PubNurse AI) chat endpoint.
 *
 * Keyless by default. It races free OpenAI-compatible providers that do not
 * require an API key:
 *
 *   1. Kilo AI Gateway        (free models, no key, reasoning disabled)
 *   2. Pollinations Classic   (no key, one request at a time per IP)
 *   3. OVHcloud AI Endpoints  (no key, low per-model quota)
 *
 * Providers are launched with a small stagger and whichever produces real
 * answer text first wins; the rest are aborted. A provider that rate-limits or
 * fails is cooled down briefly so it cannot stall the next request, and a hung
 * provider can never block a faster one.
 *
 * To use a key-based provider (Gemini, Groq, OpenRouter, Ollama, etc.), set:
 *   PN_AI_BASE_URL=https://api.groq.com/openai/v1
 *   PN_AI_MODEL=openai/gpt-oss-120b
 *   PN_AI_API_KEY=...
 *
 * Scope is enforced in the system prompt: PubNurse-only help, polite refusal
 * for anything outside the app, no exam answers, no medical advice.
 */

const CUSTOM_BASE_URL = process.env.PN_AI_BASE_URL?.trim() || "";
const CUSTOM_MODEL = process.env.PN_AI_MODEL?.trim() || "";
const CUSTOM_API_KEY = process.env.PN_AI_API_KEY?.trim() || "";
const CUSTOM_REFERRER = process.env.PN_AI_REFERRER?.trim() || "";

const MAX_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 24000;
const MAX_OUTPUT_TOKENS = 700;

const FIRST_TOKEN_TIMEOUT_MS = 6000;
const STREAM_TIMEOUT_MS = 60000;
// Start the next provider before the current one gives up. This hides a slow
// or hung provider behind a faster one instead of making the user wait.
const HEDGE_DELAY_MS = 700;
const PROVIDER_DEADLINE_MS = 20000;

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 30;

type ChatRole = "user" | "assistant";
interface ChatMessage {
  role: ChatRole;
  content: string;
}

interface Provider {
  id: string;
  url: string;
  model: string;
  headers: Record<string, string>;
  // Provider-specific request fields (e.g. disabling token-by-token reasoning
  // so the answer starts immediately instead of after a long "thinking" phase).
  extra?: Record<string, unknown>;
}

const rateState = globalThis as unknown as {
  __pnAiRateBuckets?: Map<string, number[]>;
};
const rateBuckets = (rateState.__pnAiRateBuckets ??= new Map<string, number[]>());

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return (
    req.headers.get("x-real-ip") ||
    req.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const hits = (rateBuckets.get(ip) ?? []).filter(
    (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS
  );

  if (hits.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(ip, hits);
    return true;
  }

  hits.push(now);
  rateBuckets.set(ip, hits);

  // Opportunistic cleanup so the map cannot grow forever.
  if (rateBuckets.size > 500) {
    for (const [key, value] of rateBuckets) {
      const live = value.filter(
        (timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS
      );
      if (live.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, live);
    }
  }

  return false;
}

function normalizeMessages(input: unknown): ChatMessage[] {
  if (!Array.isArray(input)) return [];

  const cleaned: ChatMessage[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") continue;
    const role = (raw as { role?: unknown }).role;
    const content = (raw as { content?: unknown }).content;
    if (role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string") continue;
    const text = content.trim();
    if (!text) continue;
    cleaned.push({
      role,
      content: text.slice(0, MAX_MESSAGE_CHARS),
    });
  }

  const recent = cleaned.slice(-MAX_MESSAGES);
  let total = 0;
  const bounded: ChatMessage[] = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    const message = recent[i];
    if (total + message.content.length > MAX_TOTAL_CHARS) break;
    total += message.content.length;
    bounded.unshift(message);
  }
  return bounded;
}

// Users (and older backend data) sometimes use raw course spellings such as
// "A-T Exams-RN" or "H-S Exams-RN". Normalize them to the same front-end names
// PN AI answers with, so the model recognizes the course instead of treating it
// as an unsupported program. This only changes what the model sees; the chat UI
// still shows the user's original text.
function normalizeCourseNames(value: string): string {
  return value
    .replace(/\bA\s*-\s*T\b/gi, "ATI")
    .replace(/\bH\s*-\s*S\b/gi, "HESI")
    .replace(/\bHesi\b/gi, "HESI")
    .replace(/rhem(?:p|pl|l)?ify/gi, "Examplify")
    .replace(/exemplify/gi, "Examplify")
    .replace(/\brhenis\b\s*/gi, "");
}

const CATALOG_NOUN =
  /\b(courses?|subjects?|exams?|programs?|topics?|catalog|curriculum)\b/i;
const CATALOG_ASK =
  /\b(what|which|list|show|available|offer|have|includes?|cover|find|browse|look for|how many|tell me)\b/i;
const CATALOG_PROGRAM =
  /\b(rn|lpn|exit|nursing|ati|hesi|examplify|exemplify|kaplan|kap-lan|general|a-t|h-s)\b/i;

// NCLEX, HESI A2, ATI TEAS and any other program area are not offered by this
// front end. Answer those questions from the system prompt's program rules
// instead of fetching a catalog for unrelated programs. Bare "ATI"/"HESI"
// still fetch the catalog because those are valid course names inside the RN
// and LPN dashboards (for example "ATI Exam-RN").
const UNSUPPORTED_PROGRAM_QUERY =
  /\b(nclex(?:-rn|-pn)?|hesi\s*a2|ati\s*teas|teas)\b/i;

function needsCatalog(query: string): boolean {
  if (UNSUPPORTED_PROGRAM_QUERY.test(query)) return false;
  return (
    CATALOG_NOUN.test(query) &&
    (CATALOG_ASK.test(query) || CATALOG_PROGRAM.test(query))
  );
}

function resolveOrigin(req: NextRequest): string {
  const requestOrigin = req.nextUrl.origin;
  const isUnreachableBindAddress =
    /^https?:\/\/(0\.0\.0\.0|\[::\])(:|\/|$)/i.test(requestOrigin);
  const publicOrigin = (
    process.env.SKEW_LINE_APP_DOMAIN?.trim() || "https://pubnurse.com"
  ).replace(/\/$/, "");
  return (
    process.env.PN_AI_INTERNAL_ORIGIN?.trim().replace(/\/$/, "") ||
    (isUnreachableBindAddress ? publicOrigin : requestOrigin)
  );
}

type CatalogMode = "compact" | "detailed";

const CATALOG_TTL_MS = 15 * 60 * 1000;
const CATALOG_DEADLINE_MS = 4500;
const MAX_DETAILED_SUBJECTS = 60;

const SUPPORTED_EXAM_TYPES = ["rn-nursing", "lpn-nursing"] as const;
type CatalogExamType = (typeof SUPPORTED_EXAM_TYPES)[number];

const PROGRAM_LABELS: Record<CatalogExamType, string> = {
  "rn-nursing": "RN Nursing / RN Exit",
  "lpn-nursing": "LPN Nursing / LPN Exit",
};

interface CatalogCourse {
  title?: string;
  examCount?: number;
  questionCount?: number;
  subCategories?: Array<{ title?: string }>;
}

interface CatalogPayload {
  examType?: string;
  count?: number;
  courses?: CatalogCourse[];
}

// Shape of a row returned by /api/exams/all-subjects. That endpoint already
// applies the front-end course naming convention (A-T -> ATI, H-S -> HESI) and
// exposes real question/exam totals, so PN AI reads the same numbers users see
// on the cards instead of the raw subject count.
interface AllSubjectsItem {
  panelSlug?: string;
  courseName?: string;
  name?: string;
  questionCount?: number;
  examCount?: number;
}

type CatalogByType = Record<CatalogExamType, CatalogPayload>;

const catalogState = globalThis as unknown as {
  __pnAiCourseCache?: Map<string, { payload: CatalogPayload; timestamp: number }>;
  __pnAiCourseInFlight?: Map<string, Promise<CatalogPayload | null>>;
  __pnAiAllSubjectsCache?: { payload: CatalogByType; timestamp: number };
  __pnAiAllSubjectsInFlight?: Promise<CatalogByType | null> | null;
};
const catalogCache = (catalogState.__pnAiCourseCache ??= new Map());
const catalogInFlight = (catalogState.__pnAiCourseInFlight ??= new Map());

function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

function catalogExamTypes(query: string): CatalogExamType[] {
  const q = query.toLowerCase();
  if (/\blpn\b/.test(q)) return ["lpn-nursing"];
  if (/\brn\b/.test(q)) return ["rn-nursing"];
  return [...SUPPORTED_EXAM_TYPES];
}

async function getCourseCatalog(
  req: NextRequest,
  examType: CatalogExamType
): Promise<CatalogPayload | null> {
  const cached = catalogCache.get(examType);
  if (cached && Date.now() - cached.timestamp < CATALOG_TTL_MS) {
    if (process.env.PN_AI_DEBUG === "1") {
      console.log(`[PN AI] catalog hit ${examType}`);
    }
    return cached.payload;
  }

  const existing = catalogInFlight.get(examType);
  if (existing) {
    if (process.env.PN_AI_DEBUG === "1") {
      console.log(`[PN AI] catalog join ${examType}`);
    }
    return existing;
  }

  if (process.env.PN_AI_DEBUG === "1") {
    console.log(`[PN AI] catalog miss ${examType}`);
  }

  const promise = fetchCourseCatalog(req, examType)
    .then((payload) => {
      if (payload) catalogCache.set(examType, { payload, timestamp: Date.now() });
      return payload;
    })
    .finally(() => {
      catalogInFlight.delete(examType);
    });

  catalogInFlight.set(examType, promise);
  return promise;
}

function forwardSessionHeaders(req: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {};

  const cookie = req.headers.get("cookie");
  if (cookie) headers.cookie = cookie;
  const castoLine = req.headers.get("x-casto-line");
  const castoBadge = req.headers.get("x-casto-badge");
  const authHeader = req.headers.get("authorization");
  if (castoLine) headers["x-casto-line"] = castoLine;
  if (castoBadge) headers["x-casto-badge"] = castoBadge;
  if (authHeader) headers.authorization = authHeader;

  return headers;
}

async function fetchAllSubjectsCatalog(
  req: NextRequest
): Promise<CatalogByType | null> {
  const origin = resolveOrigin(req);
  const headers = forwardSessionHeaders(req);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${origin}/api/exams/all-subjects`, {
      headers,
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      if (process.env.PN_AI_DEBUG === "1") {
        console.log(`[PN AI] all-subjects HTTP ${res.status}`);
      }
      return null;
    }

    const data = (await res.json().catch(() => null)) as {
      subjects?: AllSubjectsItem[];
    } | null;
    const items = Array.isArray(data?.subjects) ? data.subjects : [];
    if (items.length === 0) {
      if (process.env.PN_AI_DEBUG === "1") {
        console.log("[PN AI] all-subjects empty");
      }
      return null;
    }

    const grouped: Record<CatalogExamType, Map<string, CatalogCourse>> = {
      "rn-nursing": new Map(),
      "lpn-nursing": new Map(),
    };

    for (const item of items) {
      const panel = item.panelSlug;
      if (panel !== "rn-nursing" && panel !== "lpn-nursing") continue;

      const title = formatCourseDropdownName(item.courseName || "").trim();
      if (!title || title === "All Courses" || title === "Course") continue;

      const courses = grouped[panel];
      const subjectTitle = (item.name || "").trim();
      const questions = Number(item.questionCount || 0);
      const exams = Number(item.examCount || 0);
      const existing = courses.get(title);

      if (existing) {
        existing.questionCount = (existing.questionCount || 0) + questions;
        existing.examCount = (existing.examCount || 0) + exams;
        if (subjectTitle) existing.subCategories?.push({ title: subjectTitle });
      } else {
        courses.set(title, {
          title,
          questionCount: questions,
          examCount: exams,
          subCategories: subjectTitle ? [{ title: subjectTitle }] : [],
        });
      }
    }

    const build = (panel: CatalogExamType): CatalogPayload | null => {
      const courses = Array.from(grouped[panel].values());
      if (courses.length === 0) return null;
      return { examType: panel, count: courses.length, courses };
    };

    return {
      "rn-nursing": build("rn-nursing") ?? { courses: [] },
      "lpn-nursing": build("lpn-nursing") ?? { courses: [] },
    };
  } catch (error) {
    if (process.env.PN_AI_DEBUG === "1") {
      console.log(
        `[PN AI] all-subjects failed: ${
          error instanceof Error ? error.message : "unknown"
        }`
      );
    }
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function getAllSubjectsCatalog(
  req: NextRequest
): Promise<CatalogByType | null> {
  const cached = catalogState.__pnAiAllSubjectsCache;
  if (cached && Date.now() - cached.timestamp < CATALOG_TTL_MS) {
    return cached.payload;
  }

  const existing = catalogState.__pnAiAllSubjectsInFlight;
  if (existing) return existing;

  const promise = fetchAllSubjectsCatalog(req)
    .then((payload) => {
      if (payload) {
        catalogState.__pnAiAllSubjectsCache = {
          payload,
          timestamp: Date.now(),
        };
      }
      return payload;
    })
    .finally(() => {
      catalogState.__pnAiAllSubjectsInFlight = null;
    });

  catalogState.__pnAiAllSubjectsInFlight = promise;
  return promise;
}

async function fetchCourseCatalog(
  req: NextRequest,
  examType: CatalogExamType
): Promise<CatalogPayload | null> {
  const all = await getAllSubjectsCatalog(req);
  const payload = all?.[examType];
  if (!payload || !payload.courses || payload.courses.length === 0) {
    if (process.env.PN_AI_DEBUG === "1") {
      console.log(`[PN AI] catalog ${examType} empty`);
    }
    return null;
  }
  return payload;
}

function buildCatalogText(
  mode: CatalogMode,
  types: CatalogExamType[],
  entries: Array<[CatalogExamType, CatalogPayload | null]>
): string | null {
  const lines: string[] = [];
  let courseCount = 0;
  let questionCount = 0;
  let listedSubjects = 0;

  for (const [examType, payload] of entries) {
    if (!payload?.courses?.length) continue;
    lines.push(`Program: ${PROGRAM_LABELS[examType]} (${examType})`);

    for (const course of payload.courses) {
      const title = (course.title || "").trim();
      if (!title) continue;
      courseCount += 1;

      const subjects = (course.subCategories || [])
        .map((subject) => (subject.title || "").trim())
        .filter(Boolean);

      const exams = Number(course.examCount || 0);
      const questions = Number(course.questionCount || 0);
      questionCount += questions;

      // Match the front-end cards: report the question count (not the subject
      // count) and the exam count, e.g. "ATI Exam-RN (44,144 questions, 787 exams)".
      const stats = [
        questions > 0 ? `${questions.toLocaleString()} questions` : "",
        exams > 0 ? `${exams.toLocaleString()} exams` : "",
      ]
        .filter(Boolean)
        .join(", ");

      lines.push(`- Course: ${title}${stats ? ` (${stats})` : ""}`);

      if (mode === "detailed") {
        for (const subject of subjects) {
          if (listedSubjects >= MAX_DETAILED_SUBJECTS) break;
          lines.push(`  - ${subject}`);
          listedSubjects += 1;
        }
      }
    }
  }

  if (lines.length === 0) return null;

  const scope = types.map((type) => PROGRAM_LABELS[type]).join(", ");
  lines.push(
    `Catalog summary: ${courseCount} courses and ${questionCount.toLocaleString()} questions for ${scope}. Use the exact course names above (for example "ATI Exam-RN", "HESI Exam-RN") and quote question counts, not subject counts.`
  );
  return lines.join("\n");
}

async function getLiveCatalog(
  req: NextRequest,
  mode: CatalogMode,
  types: CatalogExamType[]
): Promise<string | null> {
  const entries = await Promise.all(
    types.map(
      async (type) =>
        [
          type,
          await withDeadline(getCourseCatalog(req, type), CATALOG_DEADLINE_MS, null),
        ] as [CatalogExamType, CatalogPayload | null]
    )
  );

  if (process.env.PN_AI_DEBUG === "1") {
    const loaded = entries.filter(([, payload]) => Boolean(payload)).length;
    console.log(`[PN AI] catalog loaded ${loaded}/${types.length} programs`);
  }

  return buildCatalogText(mode, types, entries);
}

function baseHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "PubNurse-PN-AI/1.0",
  };
  if (CUSTOM_REFERRER) headers.Referer = CUSTOM_REFERRER;
  return headers;
}

function providers(): Provider[] {
  const headers = baseHeaders();

  // A configured provider is tried first, so the app can move to Gemini/Groq/
  // OpenRouter/Ollama without a code change. The keyless chain stays behind it
  // as backup, so one rate-limited request does not take PN AI down.
  const custom: Provider[] = [];
  if (CUSTOM_BASE_URL) {
    const url = /\/chat\/completions\/?$/.test(CUSTOM_BASE_URL)
      ? CUSTOM_BASE_URL.replace(/\/$/, "")
      : `${CUSTOM_BASE_URL.replace(/\/$/, "")}/chat/completions`;
    const customHeaders = baseHeaders();
    if (CUSTOM_API_KEY) {
      customHeaders.Authorization = `Bearer ${CUSTOM_API_KEY}`;
    }
    custom.push({
      id: "custom",
      url,
      model: CUSTOM_MODEL || "gpt-oss-120b",
      headers: customHeaders,
    });
  }

  // Kilo's free models are reasoning models: without this they stream a long
  // "thinking" phase before any answer, which looks like a hang. Disabling it
  // makes them answer in well under a second.
  const noReasoning = { reasoning: { enabled: false } };
  const kilo = (model: string): Provider => ({
    id: "kilo",
    url: "https://ai-gateway.kilo.ai/api/v1/chat/completions",
    model,
    headers,
    extra: noReasoning,
  });

  return [
    ...custom,
    kilo(
      process.env.PN_AI_KILO_MODEL?.trim() ||
        "nvidia/nemotron-3.5-lightning:free"
    ),
    kilo("nvidia/nemotron-3-ultra-550b-a55b:free"),
    {
      id: "pollinations",
      url: "https://text.pollinations.ai/openai",
      model: "openai",
      headers,
    },
    {
      id: "ovh",
      url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
      model: process.env.PN_AI_OVH_MODEL?.trim() || "gpt-oss-120b",
      headers,
    },
    {
      id: "pollinations",
      url: "https://text.pollinations.ai/openai",
      model: "openai-fast",
      headers,
    },
    {
      id: "ovh",
      url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
      model: "gpt-oss-20b",
      headers,
    },
    {
      id: "ovh",
      url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
      model: "Qwen3.8-27B",
      headers,
    },
    {
      id: "ovh",
      url: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/chat/completions",
      model: "DeepSeek-V4.1-Flash-1017",
      headers,
    },
  ];
}

// Providers that just rate-limited us are skipped for a short while so a dead
// endpoint cannot stall every request. If everything is cooling down we ignore
// the cooldowns and try anyway (a limit may have reset).
const healthState = globalThis as unknown as {
  __pnAiCooldowns?: Map<string, number>;
};
const cooldowns = (healthState.__pnAiCooldowns ??= new Map<string, number>());

function providerKey(provider: Provider): string {
  return `${provider.id}:${provider.model}`;
}

function isCoolingDown(provider: Provider): boolean {
  const until = cooldowns.get(providerKey(provider));
  return typeof until === "number" && Date.now() < until;
}

function coolDown(provider: Provider, ms: number): void {
  cooldowns.set(providerKey(provider), Date.now() + ms);
}

function cooldownForStatus(status: number): number {
  if (status === 402) return 5 * 60 * 1000;
  if (status === 404) return 10 * 60 * 1000;
  if (status === 429) return 45 * 1000;
  if (status >= 500) return 30 * 1000;
  return 60 * 1000;
}

interface SseState {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  decoder: TextDecoder;
  buffer: string;
  emitted: boolean;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout> | null;
}

function contentFromSseChunk(
  state: SseState,
  value: Uint8Array
): string {
  state.buffer += state.decoder.decode(value, { stream: true });
  const lines = state.buffer.split("\n");
  state.buffer = lines.pop() ?? "";

  let text = "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;

    try {
      const json = JSON.parse(payload) as {
        choices?: Array<{
          delta?: { content?: string };
          message?: { content?: string };
        }>;
      };
      const choice = json.choices?.[0];
      const content = choice?.delta?.content ?? choice?.message?.content ?? "";
      if (typeof content === "string" && content) text += content;
    } catch {
      // Ignore keep-alive or non-JSON SSE frames.
    }
  }
  return text;
}

type Opened =
  | { kind: "text"; text: string; provider: string }
  | { kind: "stream"; state: SseState; prelude: string; provider: string };

async function openProvider(
  provider: Provider,
  messages: ChatMessage[],
  systemPrompt: string,
  controller: AbortController = new AbortController()
): Promise<Opened | null> {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, FIRST_TOKEN_TIMEOUT_MS);
  const startedAt = Date.now();

  try {
    const res = await fetch(provider.url, {
      method: "POST",
      headers: provider.headers,
      cache: "no-store",
      signal: controller.signal,
      body: JSON.stringify({
        model: provider.model,
        messages: [
          { role: "system", content: systemPrompt },
          ...messages.map((message) => ({
            role: message.role,
            content: message.content,
          })),
        ],
        stream: true,
        temperature: 0.25,
        max_tokens: MAX_OUTPUT_TOKENS,
        ...(provider.extra || {}),
      }),
    });

    if (!res.ok || !res.body) {
      coolDown(provider, cooldownForStatus(res.status));
      if (process.env.PN_AI_DEBUG === "1") {
        console.log(
          `[PN AI] ${provider.id}/${provider.model} HTTP ${res.status} ${Date.now() - startedAt}ms cool ${Math.round(
            cooldownForStatus(res.status) / 1000
          )}s`
        );
      }
      controller.abort();
      return null;
    }

    const contentType = res.headers.get("content-type") || "";

    // Some OpenAI-compatible providers ignore `stream: true`. Handle a plain
    // JSON completion instead of showing raw JSON to the user.
    if (!contentType.includes("text/event-stream")) {
      const data = (await res.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: string } }>;
      } | null;
      const text = data?.choices?.[0]?.message?.content?.trim();
      controller.abort();
      if (!text) coolDown(provider, 30 * 1000);
      if (process.env.PN_AI_DEBUG === "1") {
        console.log(
          `[PN AI] ${provider.id}/${provider.model} json ${Date.now() - startedAt}ms ${text ? "ok" : "empty"}`
        );
      }
      return text ? { kind: "text", text, provider: provider.id } : null;
    }

    const state: SseState = {
      reader: res.body.getReader(),
      decoder: new TextDecoder(),
      buffer: "",
      emitted: false,
      controller,
      timer,
    };

    // Wait for the first real content chunk before committing to this
    // provider. Rate-limited or reasoning-only providers fail over cleanly.
    let prelude = "";
    while (true) {
      const { done, value } = await state.reader.read();
      if (done) break;
      prelude += contentFromSseChunk(state, value);
      if (prelude.trim()) {
        clearTimeout(timer);
        timer = null;
        state.timer = setTimeout(
          () => controller.abort(),
          STREAM_TIMEOUT_MS
        );
        timer = null;
        if (process.env.PN_AI_DEBUG === "1") {
          console.log(
            `[PN AI] ${provider.id}/${provider.model} first token ${Date.now() - startedAt}ms`
          );
        }
        return { kind: "stream", state, prelude, provider: provider.id };
      }
    }

    coolDown(provider, 30 * 1000);
    controller.abort();
    return null;
  } catch {
    // A race abort (another provider already answered) must not penalise this
    // provider. Only a real timeout or network failure triggers a cooldown.
    if (timedOut || !controller.signal.aborted) {
      coolDown(provider, 20 * 1000);
    }
    if (process.env.PN_AI_DEBUG === "1") {
      console.log(
        `[PN AI] ${provider.id}/${provider.model} failed ${Date.now() - startedAt}ms${
          timedOut ? " (timeout)" : ""
        }`
      );
    }
    controller.abort();
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function providersForRequest(): Provider[] {
  const all = providers();
  // Prefer providers that are not cooling down, but never drop one entirely:
  // it may have recovered, and the race aborts it if someone else answers first.
  const healthy = all.filter((provider) => !isCoolingDown(provider));
  const cooling = all.filter((provider) => isCoolingDown(provider));
  return [...healthy, ...cooling];
}

// Launch providers with a small stagger and keep whichever produces an answer
// first. A hung or rate-limited provider no longer blocks the whole request.
async function openFirst(
  list: Provider[],
  messages: ChatMessage[],
  systemPrompt: string
): Promise<Opened | null> {
  if (list.length === 0) return null;

  return new Promise<Opened | null>((resolve) => {
    const controllers: AbortController[] = [];
    let next = 0;
    let active = 0;
    let settled = false;
    let staggerTimer: ReturnType<typeof setTimeout> | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null;

    const clearStagger = () => {
      if (staggerTimer) {
        clearTimeout(staggerTimer);
        staggerTimer = null;
      }
    };

    const finish = (opened: Opened | null) => {
      if (settled) return;
      settled = true;
      clearStagger();
      if (deadline) clearTimeout(deadline);
      const winner =
        opened && opened.kind === "stream" ? opened.state.controller : null;
      for (const controller of controllers) {
        if (controller !== winner) controller.abort();
      }
      resolve(opened);
    };

    const launch = () => {
      if (settled || next >= list.length) return;
      const provider = list[next++];
      const controller = new AbortController();
      controllers.push(controller);
      active += 1;

      openProvider(provider, messages, systemPrompt, controller).then((opened) => {
        active -= 1;
        if (settled) {
          if (opened?.kind === "stream") opened.state.controller.abort();
          return;
        }
        if (opened) {
          finish(opened);
          return;
        }
        if (next >= list.length && active === 0) {
          finish(null);
          return;
        }
        // A fast failure should not wait for the stagger timer.
        if (active === 0 && next < list.length) {
          clearStagger();
          launch();
        }
      });

      if (next < list.length && !staggerTimer) {
        staggerTimer = setTimeout(() => {
          staggerTimer = null;
          launch();
        }, HEDGE_DELAY_MS);
      }
    };

    deadline = setTimeout(() => finish(null), PROVIDER_DEADLINE_MS);
    launch();
  });
}

function textResponse(text: string, provider: string): Response {
  return new Response(text, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
      "X-PN-AI-Provider": provider,
    },
  });
}

function errorResponse(message: string, status: number): Response {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: NextRequest) {
  const routeStartedAt = Date.now();
  const ip = clientIp(req);
  if (isRateLimited(ip)) {
    return errorResponse(
      "PN AI is getting a lot of requests right now. Please wait a minute and try again.",
      429
    );
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: unknown;
  } | null;

  const messages = normalizeMessages(body?.messages).map((message) => ({
    ...message,
    content: normalizeCourseNames(message.content),
  }));
  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return errorResponse("Please send a question for PN AI.", 400);
  }

  const lastUserText = messages[messages.length - 1].content;
  let catalogMs = 0;
  let catalog: string | null = null;
  if (needsCatalog(lastUserText)) {
    const catalogStartedAt = Date.now();
    const mode: CatalogMode = /\bsubjects?\b/i.test(lastUserText)
      ? "detailed"
      : "compact";
    catalog = await withDeadline(
      getLiveCatalog(req, mode, catalogExamTypes(lastUserText)),
      CATALOG_DEADLINE_MS,
      null
    );
    catalogMs = Date.now() - catalogStartedAt;
  }

  const systemPrompt = buildSystemPrompt(lastUserText, catalog);

  const opened = await openFirst(
    providersForRequest(),
    messages,
    systemPrompt
  );

  if (process.env.PN_AI_DEBUG === "1") {
    console.log(
      `[PN AI] total ${Date.now() - routeStartedAt}ms catalog ${catalogMs}ms/${
        catalog?.length ?? 0
      }ch prompt ${systemPrompt.length}ch provider ${opened?.provider ?? "none"}`
    );
  }

  if (!opened) {
    return errorResponse(
      "PN AI is at capacity right now. Please try again in a minute.",
      503
    );
  }

  if (opened.kind === "text") {
    return textResponse(opened.text, opened.provider);
  }

  const { state, prelude, provider } = opened;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(output) {
      let emitted = false;

      const emit = (text: string) => {
        if (!text) return;
        emitted = true;
        output.enqueue(encoder.encode(text));
      };

      // The prelude was read while probing the provider; flush it first.
      if (prelude.trim()) emit(prelude);

      try {
        while (true) {
          const { done, value } = await state.reader.read();
          if (done) break;
          emit(contentFromSseChunk(state, value));
        }

        if (!emitted) {
          emit(
            "PN AI could not produce a response for that question. Please rephrase it or contact support."
          );
        }
      } catch {
        if (!emitted) {
          emit(
            "PN AI lost the connection while answering. Please try again in a moment."
          );
        }
      } finally {
        if (state.timer) clearTimeout(state.timer);
        state.controller.abort();
        try {
          output.close();
        } catch {
          // already closed/cancelled
        }
      }
    },
    cancel() {
      if (state.timer) clearTimeout(state.timer);
      state.controller.abort();
      state.reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
      "X-PN-AI-Provider": provider,
    },
  });
}
