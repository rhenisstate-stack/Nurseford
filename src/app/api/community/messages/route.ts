import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type CommunityCategory = "question" | "answer" | "discussion";

export interface CommunityMessage {
  id: string;
  clientId: string;
  author: string;
  text: string;
  category: CommunityCategory;
  createdAt: string;
}

const MAX_MESSAGES = 1000;
const MAX_AUTHOR_CHARS = 60;
const MAX_TEXT_CHARS = 2000;
const RATE_LIMIT_WINDOW_MS = 10_000;
const RATE_LIMIT_MAX = 8;

const store = globalThis as unknown as {
  __pubnurseCommunityMessages?: CommunityMessage[];
  __pubnurseCommunityRateBuckets?: Map<string, number[]>;
};

const messages = (store.__pubnurseCommunityMessages ??= []);
const rateBuckets = (store.__pubnurseCommunityRateBuckets ??= new Map());

const CATEGORIES: CommunityCategory[] = ["question", "answer", "discussion"];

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
  const hits: number[] = (rateBuckets.get(ip) ?? []).filter(
    (timestamp: number) => now - timestamp < RATE_LIMIT_WINDOW_MS
  );

  if (hits.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(ip, hits);
    return true;
  }

  hits.push(now);
  rateBuckets.set(ip, hits);
  return false;
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

export async function GET() {
  return NextResponse.json(
    {
      success: true,
      data: {
        items: [...messages].sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        ),
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}

export async function POST(req: NextRequest) {
  if (isRateLimited(clientIp(req))) {
    return NextResponse.json(
      { success: false, error: "Please wait a moment before posting again." },
      { status: 429 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    author?: unknown;
    text?: unknown;
    category?: unknown;
    clientId?: unknown;
  } | null;

  const author = cleanText(body?.author, MAX_AUTHOR_CHARS);
  const text = cleanText(body?.text, MAX_TEXT_CHARS);
  const requestedCategory = cleanText(body?.category, 20).toLowerCase();
  const category: CommunityCategory = CATEGORIES.includes(
    requestedCategory as CommunityCategory
  )
    ? (requestedCategory as CommunityCategory)
    : "discussion";

  if (!author) {
    return NextResponse.json(
      { success: false, error: "Enter a display name before posting." },
      { status: 400 }
    );
  }

  if (!text) {
    return NextResponse.json(
      { success: false, error: "Write a message before sending." },
      { status: 400 }
    );
  }

  const item: CommunityMessage = {
    id: randomUUID(),
    clientId: cleanText(body?.clientId, 80) || "",
    author,
    text,
    category,
    createdAt: new Date().toISOString(),
  };

  messages.push(item);
  if (messages.length > MAX_MESSAGES) {
    messages.splice(0, messages.length - MAX_MESSAGES);
  }

  return NextResponse.json(
    { success: true, data: { item } },
    {
      status: 201,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
