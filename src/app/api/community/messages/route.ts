import { NextRequest, NextResponse } from "next/server";
import { getBackendBaseUrl } from "@/lib/api/api/api";
import { getSiteHeaders } from "@/lib/config/siteHeaders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type CommunityCategory = "question" | "answer" | "discussion";

interface CommunityMessage {
  id: string;
  clientId: string;
  author: string;
  text: string;
  category: CommunityCategory;
  createdAt: string;
}

const SPACE_NAME = "PubNurse Community";
const FORUM_BASE = "/api/castoline/users/forum";

const runtime = globalThis as unknown as {
  __pubnurseCommunitySpaceGuid?: string;
  __pubnurseCommunitySpacePromise?: Promise<string | null>;
};

function cleanText(value: unknown, max = 4000): string {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstArray(...values: unknown[]): unknown[] {
  for (const value of values) {
    if (Array.isArray(value)) return value;
    const rec = asRecord(value);
    if (!rec) continue;
    for (const key of ["items", "messages", "spaces", "data", "results", "records"]) {
      const nested = rec[key];
      if (Array.isArray(nested)) return nested;
    }
  }
  return [];
}

function pickString(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
    if (typeof val === "number" && Number.isFinite(val)) return String(val);
  }
  return "";
}

function normalizeCategory(raw: string, text: string): { category: CommunityCategory; text: string } {
  const explicit = raw.toLowerCase().trim();
  if (explicit === "question" || explicit === "answer" || explicit === "discussion") {
    return { category: explicit, text };
  }

  const m = text.match(/^\[(question|answer|discussion)\]\s*/i);
  if (m) {
    return {
      category: m[1].toLowerCase() as CommunityCategory,
      text: text.replace(/^\[(question|answer|discussion)\]\s*/i, "").trim(),
    };
  }
  return { category: "discussion", text };
}

function encodeMessageText(_category: CommunityCategory, text: string): string {
  return cleanText(text, 2000);
}

function normalizeMessage(value: unknown): CommunityMessage | null {
  const obj = asRecord(value);
  if (!obj) return null;

  const id = pickString(obj, ["guidId", "guid", "id", "messageGuidId", "messageId"]);
  const rawText = pickString(obj, ["message", "content", "text", "body", "description"]);
  if (!rawText) return null;

  const rawCategory = pickString(obj, ["category", "type", "tag", "messageType"]);
  const { category, text } = normalizeCategory(rawCategory, rawText);

  const userObj = asRecord(obj.user) || asRecord(obj.author) || asRecord(obj.sender) || asRecord(obj.createdBy);
  const author =
    pickString(obj, ["author", "authorName", "senderName", "userName", "displayName", "createdByName"]) ||
    (userObj ? pickString(userObj, ["userName", "name", "displayName", "fullName", "email"]) : "") ||
    "Community Member";

  const createdAt =
    pickString(obj, ["createdAt", "created_at", "dateCreated", "sentAt", "updatedAt"]) ||
    new Date().toISOString();

  return {
    id: id || `${createdAt}-${author}-${text.slice(0, 16)}`,
    clientId: pickString(obj, ["clientId", "client_id"]),
    author,
    text,
    category,
    createdAt,
  };
}

async function backendFetch(
  req: NextRequest,
  path: string,
  init?: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown }
) {
  const backendBaseUrl = getBackendBaseUrl();
  const method = init?.method || "GET";
  const url = `${backendBaseUrl}${path}`;

  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...(await getSiteHeaders()),
  };

  const { castoBadge, castoLine } = getSessionTokensFromRequest(req);
  const auth = req.headers.get("authorization");
  if (castoLine) headers["x-casto-line"] = castoLine;
  if (castoBadge) headers["x-casto-badge"] = castoBadge;
  if (auth) headers["authorization"] = auth;

  const res = await fetch(url, {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify(init?.body ?? {}),
    cache: "no-store",
  });

  const data = await res.json().catch(() => null);
  return { res, data };
}

function extractSpaceGuid(value: unknown): string {
  const obj = asRecord(value);
  if (!obj) return "";
  const direct = pickString(obj, ["guidId", "guid", "id", "spaceGuidId", "spaceId"]);
  if (direct) return direct;
  for (const key of ["data", "space", "item", "result"]) {
    const nested = asRecord(obj[key]);
    if (nested) {
      const found = extractSpaceGuid(nested);
      if (found) return found;
    }
  }
  return "";
}

function extractSpaceName(value: unknown): string {
  const obj = asRecord(value);
  if (!obj) return "";
  return pickString(obj, ["name", "title", "spaceName", "displayName"]);
}

type SpaceResolveResult = { guid: string | null; detail?: string };

async function resolveCommunitySpaceGuid(req: NextRequest): Promise<SpaceResolveResult> {
  if (runtime.__pubnurseCommunitySpaceGuid) return { guid: runtime.__pubnurseCommunitySpaceGuid };

  const errors: string[] = [];
  const list = await backendFetch(req, `${FORUM_BASE}/spaces`, { method: "GET" });
  if (!list.res.ok) {
    errors.push(`list:${list.res.status}${asRecord(list.data)?.message ? ":" + String(asRecord(list.data)?.message).slice(0, 120) : ""}`);
  }
  const spaces = firstArray(list.data, asRecord(list.data)?.data, asRecord(list.data)?.items);

  for (const space of spaces) {
    const name = extractSpaceName(space).toLowerCase();
    const guid = extractSpaceGuid(space);
    if (!guid) continue;
    if (name === SPACE_NAME.toLowerCase() || (name.includes("pubnurse") && name.includes("community"))) {
      runtime.__pubnurseCommunitySpaceGuid = guid;
      return { guid };
    }
  }

  // Create the community space if it doesn't exist.
  const created = await backendFetch(req, `${FORUM_BASE}/spaces`, {
    method: "POST",
    body: {
      name: SPACE_NAME,
      title: SPACE_NAME,
      description: "PubNurse community questions, answers, and discussions.",
      isPublic: true,
      visibility: "public",
      type: "community",
      slug: "pubnurse-community",
    },
  });

  if (!created.res.ok) {
    const msg = asRecord(created.data)?.message || asRecord(created.data)?.error;
    errors.push(`create:${created.res.status}${msg ? ":" + String(msg).slice(0, 140) : ""}`);
  }

  const createdGuid = extractSpaceGuid(created.data);
  if (createdGuid) {
    runtime.__pubnurseCommunitySpaceGuid = createdGuid;
    return { guid: createdGuid };
  }

  // If create failed (e.g. already exists/race), try listing again.
  const listAgain = await backendFetch(req, `${FORUM_BASE}/spaces`, { method: "GET" });
  if (!listAgain.res.ok) {
    errors.push(`listAgain:${listAgain.res.status}`);
  }
  const spacesAgain = firstArray(listAgain.data, asRecord(listAgain.data)?.data, asRecord(listAgain.data)?.items);
  for (const space of spacesAgain) {
    const name = extractSpaceName(space).toLowerCase();
    const guid = extractSpaceGuid(space);
    if (!guid) continue;
    if (name === SPACE_NAME.toLowerCase() || (name.includes("pubnurse") && name.includes("community"))) {
      runtime.__pubnurseCommunitySpaceGuid = guid;
      return { guid };
    }
  }

  return { guid: null, detail: errors.join(" | ") || "space-not-found" };
}

function extractBackendMessage(data: unknown): string {
  const rec = asRecord(data);
  if (!rec) return "";
  const msg = rec.error || rec.message || rec.detail || rec.title;
  return typeof msg === "string" ? msg : "";
}

function isJoinRequiredMessage(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes("join") && m.includes("space");
}

async function ensureJoined(req: NextRequest, spaceGuid: string) {
  return backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/join`, {
    method: "POST",
    body: {},
  });
}

function getCookieValue(cookieHeader: string, name: string): string | null {
  const parts = cookieHeader.split(";").map((c) => c.trim());
  const match = parts.find((row) => row.startsWith(name + "="));
  if (!match) return null;
  const raw = match.slice(name.length + 1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function getSessionTokensFromRequest(req: NextRequest): { castoBadge: string | null; castoLine: string | null } {
  const headerBadge = req.headers.get("x-casto-badge");
  const headerLine = req.headers.get("x-casto-line");
  if (headerBadge && headerLine) return { castoBadge: headerBadge, castoLine: headerLine };

  const cookieHeader = req.headers.get("cookie") || "";
  const castoBadge = headerBadge || getCookieValue(cookieHeader, "skew_blanc_session_badge");
  const sessionsRaw = getCookieValue(cookieHeader, "skew_blanc_session_line");

  let castoLine = headerLine;
  if (!castoLine && sessionsRaw) {
    try {
      let sessions: Record<string, string>;
      try {
        sessions = JSON.parse(sessionsRaw);
      } catch {
        sessions = JSON.parse(decodeURIComponent(sessionsRaw));
      }
      if (castoBadge && sessions[castoBadge]) castoLine = String(sessions[castoBadge]);
      else {
        const vals = Object.values(sessions);
        castoLine = vals[0] ? String(vals[0]) : null;
      }
    } catch {
      castoLine = sessionsRaw;
    }
  }

  return { castoBadge: castoBadge || null, castoLine: castoLine || null };
}

function isAuthenticatedRequest(req: NextRequest): boolean {
  const { castoBadge, castoLine } = getSessionTokensFromRequest(req);
  if (castoBadge && castoLine) return true;
  const auth = req.headers.get("authorization");
  if (auth && auth.trim()) return true;
  return false;
}

export async function GET(req: NextRequest) {
  try {
    if (!isAuthenticatedRequest(req)) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }
    const resolved = await resolveCommunitySpaceGuid(req);
    const spaceGuid = resolved.guid;
    if (!spaceGuid) {
      return NextResponse.json(
        {
          success: false,
          error: "Community space is not available yet.",
          detail: resolved.detail,
        },
        { status: 503, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    let { res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
      method: "GET",
    });

    if (!res.ok) {
      const backendMsg = extractBackendMessage(data);
      if (isJoinRequiredMessage(backendMsg)) {
        const join = await ensureJoined(req, spaceGuid);
        if (join.res.ok) {
          ({ res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
            method: "GET",
          }));
        } else {
          const joinMsg = extractBackendMessage(join.data) || backendMsg;
          return NextResponse.json({ success: false, error: String(joinMsg) }, { status: join.res.status || res.status });
        }
      }
    }

    if (!res.ok) {
      const msg = extractBackendMessage(data) || "Failed to load community messages.";
      return NextResponse.json({ success: false, error: String(msg) }, { status: res.status });
    }

    const rawItems = firstArray(data, asRecord(data)?.data, asRecord(data)?.messages);
    const items = rawItems
      .map(normalizeMessage)
      .filter((v): v is CommunityMessage => Boolean(v))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    return NextResponse.json(
      { success: true, data: { items, spaceGuid } },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to load community messages." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isAuthenticatedRequest(req)) {
      return NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }
    const body = (await req.json().catch(() => null)) as {
      author?: unknown;
      text?: unknown;
      category?: unknown;
      clientId?: unknown;
    } | null;

    const author = cleanText(body?.author, 60);
    const text = cleanText(body?.text, 2000);
    const categoryRaw = cleanText(body?.category, 20).toLowerCase();
    const category: CommunityCategory =
      categoryRaw === "question" || categoryRaw === "answer" || categoryRaw === "discussion"
        ? categoryRaw
        : "discussion";

    if (!text) {
      return NextResponse.json({ success: false, error: "Write a message before sending." }, { status: 400 });
    }

    const resolved = await resolveCommunitySpaceGuid(req);
    const spaceGuid = resolved.guid;
    if (!spaceGuid) {
      return NextResponse.json(
        {
          success: false,
          error: "Community space is not available yet.",
          detail: resolved.detail,
        },
        { status: 503, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    const message = encodeMessageText(category, text);

    const postBody = {
      // send common field names; backend can ignore unknown ones
      message,
      content: message,
      text: message,
      body: message,
      authorName: author,
      displayName: author,
      clientId: cleanText(body?.clientId, 80),
    };

    let { res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
      method: "POST",
      body: postBody,
    });

    if (!res.ok) {
      const backendMsg = extractBackendMessage(data);
      if (isJoinRequiredMessage(backendMsg)) {
        const join = await ensureJoined(req, spaceGuid);
        if (join.res.ok) {
          ({ res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
            method: "POST",
            body: postBody,
          }));
        } else {
          const joinMsg = extractBackendMessage(join.data) || backendMsg;
          return NextResponse.json({ success: false, error: String(joinMsg) }, { status: res.status });
        }
      }
    }

    if (!res.ok) {
      const msg = extractBackendMessage(data) || "Failed to send message.";
      return NextResponse.json({ success: false, error: String(msg) }, { status: res.status });
    }

    const createdCandidate =
      asRecord(data)?.data || asRecord(data)?.item || asRecord(data)?.message || data;
    const normalized = normalizeMessage(createdCandidate);

    const finalItem: CommunityMessage = {
      id: normalized?.id || cleanText(asRecord(createdCandidate)?.guidId, 120) || `local-${Date.now()}`,
      clientId: normalized?.clientId || cleanText(body?.clientId, 80),
      author: normalized?.author || author || "Community Member",
      text: normalized?.text || text,
      category: normalized?.category || category,
      createdAt: normalized?.createdAt || new Date().toISOString(),
    };

    return NextResponse.json(
      { success: true, data: { item: finalItem, spaceGuid } },
      { status: 201, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to send message." },
      { status: 500 }
    );
  }
}
