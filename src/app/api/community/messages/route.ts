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

function encodeMessageText(category: CommunityCategory, text: string): string {
  const clean = cleanText(text, 2000);
  if (category === "discussion") return clean;
  const label = category.charAt(0).toUpperCase() + category.slice(1);
  return `[${label}] ${clean}`;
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

  const castoLine = req.headers.get("x-casto-line");
  const castoBadge = req.headers.get("x-casto-badge");
  const auth = req.headers.get("authorization");
  const cookie = req.headers.get("cookie");
  if (castoLine) headers["x-casto-line"] = castoLine;
  if (castoBadge) headers["x-casto-badge"] = castoBadge;
  if (auth) headers["authorization"] = auth;
  if (cookie) headers["cookie"] = cookie;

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

async function resolveCommunitySpaceGuid(req: NextRequest): Promise<string | null> {
  if (runtime.__pubnurseCommunitySpaceGuid) return runtime.__pubnurseCommunitySpaceGuid;
  if (runtime.__pubnurseCommunitySpacePromise) return runtime.__pubnurseCommunitySpacePromise;

  runtime.__pubnurseCommunitySpacePromise = (async () => {
    const list = await backendFetch(req, `${FORUM_BASE}/spaces`, { method: "GET" });
    const spaces = firstArray(list.data, asRecord(list.data)?.data, asRecord(list.data)?.items);

    for (const space of spaces) {
      const name = extractSpaceName(space).toLowerCase();
      if (name === SPACE_NAME.toLowerCase()) {
        const guid = extractSpaceGuid(space);
        if (guid) {
          runtime.__pubnurseCommunitySpaceGuid = guid;
          return guid;
        }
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
      },
    });

    const createdGuid = extractSpaceGuid(created.data);
    if (createdGuid) {
      runtime.__pubnurseCommunitySpaceGuid = createdGuid;
      return createdGuid;
    }

    // If create failed (e.g. already exists but not returned in list shape), try listing again.
    const listAgain = await backendFetch(req, `${FORUM_BASE}/spaces`, { method: "GET" });
    const spacesAgain = firstArray(listAgain.data, asRecord(listAgain.data)?.data, asRecord(listAgain.data)?.items);
    for (const space of spacesAgain) {
      const name = extractSpaceName(space).toLowerCase();
      if (name === SPACE_NAME.toLowerCase()) {
        const guid = extractSpaceGuid(space);
        if (guid) {
          runtime.__pubnurseCommunitySpaceGuid = guid;
          return guid;
        }
      }
    }

    return null;
  })().finally(() => {
    runtime.__pubnurseCommunitySpacePromise = undefined;
  });

  return runtime.__pubnurseCommunitySpacePromise;
}

export async function GET(req: NextRequest) {
  try {
    const spaceGuid = await resolveCommunitySpaceGuid(req);
    if (!spaceGuid) {
      return NextResponse.json(
        { success: false, error: "Community space is not available yet." },
        { status: 503 }
      );
    }

    const { res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
      method: "GET",
    });

    if (!res.ok) {
      const msg = asRecord(data)?.error || asRecord(data)?.message || "Failed to load community messages.";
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

    const spaceGuid = await resolveCommunitySpaceGuid(req);
    if (!spaceGuid) {
      return NextResponse.json(
        { success: false, error: "Community space is not available yet." },
        { status: 503 }
      );
    }

    const message = encodeMessageText(category, text);

    const { res, data } = await backendFetch(req, `${FORUM_BASE}/spaces/${encodeURIComponent(spaceGuid)}/messages`, {
      method: "POST",
      body: {
        // send common field names; backend can ignore unknown ones
        message,
        content: message,
        text: message,
        body: message,
        category,
        type: category,
        authorName: author,
        displayName: author,
        clientId: cleanText(body?.clientId, 80),
      },
    });

    if (!res.ok) {
      const msg = asRecord(data)?.error || asRecord(data)?.message || "Failed to send message.";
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
