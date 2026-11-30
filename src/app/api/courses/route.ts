import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

import {
  getBackendBaseUrl,
} from "@/lib/api/api/api";
import { getSiteHeaders } from "@/lib/config/siteHeaders";
import { convertBackendKeysToCamel } from "@/lib/utils/convertors/pascalToCamelCase";
import { extractExamYear } from "@/lib/utils/exams/extractExamYear";
import { compareSubjects, getSubjectRank } from "@/lib/utils/exams/formatSubjectOrder";
import {
  fetchExamBreakdown,
  fetchMultipleExamsBreakdown,
} from "@/lib/services/exams/questionsBreakdownService";
import type { DashboardCourse, DashboardSubCategory } from "@/lib/hooks/home/useExamCourses";

type CourseExamType =
  | "nclex-rn"
  | "nclex-pn"
  | "hesi-a2"
  | "ati-teas"
  | "rn-nursing"
  | "lpn-nursing";

const VALID_EXAM_TYPES: CourseExamType[] = [
  "nclex-rn",
  "nclex-pn",
  "hesi-a2",
  "ati-teas",
  "rn-nursing",
  "lpn-nursing",
];

type SessionHeaders = Record<string, string>;

interface BackendCourseItem {
  id?: number | string;
  guidId?: string;
  name?: string;
  description?: string;
  difficulty?: string;
  level?: string;
  coursesCount?: number;
  subjectsCount?: number;
  order?: number | string;
  rank?: number | string;
  position?: number | string;
  sortOrder?: number | string;
  displayOrder?: number | string;
}

interface BackendSubjectItem {
  id?: number | string;
  guidId?: string;
  name?: string;
  description?: string;
  difficulty?: string;
  level?: string;
  coursesCount?: number;
  unitsCount?: number;
  examsCount?: number;
  questionsCount?: number;
  order?: number | string;
  rank?: number | string;
  position?: number | string;
  sortOrder?: number | string;
  displayOrder?: number | string;
}

interface BackendUnitItem {
  id?: number | string;
  guidId?: string;
  name?: string;
  questionsCount?: number;
  examsCount?: number;
}

interface BackendProgramItem {
  id?: number | string;
  guidId?: string;
  name?: string;
  programName?: string;
}

interface CoursesCacheEntry {
  data: unknown;
  timestamp: number;
}
const coursesResponseCache = new Map<string, CoursesCacheEntry>();
// High-performance server-side cache (TTL: 5 minutes) with instant response
const CACHE_TTL_MS = 5 * 60 * 1000;

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function parseOrder(value: unknown, fallbackIndex: number): number {
  if (typeof value === "number" && !isNaN(value)) return value;
  if (typeof value === "string") {
    const parsed = parseInt(value, 10);
    if (!isNaN(parsed)) return parsed;
  }
  return 10000 + fallbackIndex;
}

// Live-only NCLEX subject cards.  No seed fallback: every field on the returned
// card comes from the backend.  When the backend carries no stats yet the cards
// report 0/empty rather than fabricated numbers.
async function fetchBackendSubjects(courseId: number | string, sessionHeaders: SessionHeaders = {}): Promise<BackendSubjectItem[]> {
  const query = new URLSearchParams({
    fetchtype: "distinct",
    identifier: String(courseId),
    dynamicPage: "1",
    dynamicPerPage: "100",
    dynamicSearch: "",
  });

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/castoline/strata/learning/subjects/list/distinct?${query.toString()}`,
      { method: "GET", headers: { "Content-Type": "application/json", ...sessionHeaders }, cache: "no-store" }
    );
    if (!res.ok) return [];
    const raw = (await res.json()) as Record<string, unknown>;
    const converted = convertBackendKeysToCamel(raw) as { data?: { items?: BackendSubjectItem[] } };
    return converted.data?.items ?? [];
  } catch (err) {
    console.error(`❌ [/api/courses] subjects fetch failed for course ${courseId}:`, err);
    return [];
  }
}

async function fetchBackendSubjectUnits(subjectId: number | string, sessionHeaders: SessionHeaders = {}): Promise<BackendUnitItem[]> {
  const query = new URLSearchParams({
    fetchtype: "distinct",
    identifier: String(subjectId),
    dynamicPage: "1",
    dynamicPerPage: "100",
    dynamicSearch: "",
    dynamicSortColumn: "name",
    dynamicSortDirection: "asc",
  });

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/castoline/strata/learning/units/list/distinct?${query.toString()}`,
      { method: "GET", headers: { "Content-Type": "application/json", ...sessionHeaders }, cache: "no-store" }
    );
    if (!res.ok) return [];
    const raw = (await res.json()) as Record<string, unknown>;
    const converted = convertBackendKeysToCamel(raw) as { data?: { items?: BackendUnitItem[] } };
    return converted.data?.items ?? [];
  } catch (err) {
    console.error(`❌ [/api/courses] units fetch failed for subject ${subjectId}:`, err);
    return [];
  }
}

async function fetchBackendSubjectExams(subjectId: number | string, sessionHeaders: SessionHeaders = {}): Promise<DashboardSubCategory[]> {
  const query = new URLSearchParams({
    fetchtype: "nominal",
    identifier: String(subjectId),
    dynamicLearningStrataName: "subject",
    dynamicPage: "1",
    dynamicPerPage: "100",
    dynamicSortColumn: "updatedAt",
    dynamicSortDirection: "desc",
  });

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/castoline/strata/assessment/exams/list/nominal?${query.toString()}`,
      { method: "GET", headers: { "Content-Type": "application/json", ...sessionHeaders }, cache: "no-store" }
    );
    if (!res.ok) return [];
    const raw = (await res.json()) as Record<string, unknown>;
    const converted = convertBackendKeysToCamel(raw) as {
      data?: {
        items?: Array<{
          id?: number | string;
          guidId?: string;
          title?: string;
          questionsCount?: number;
          difficulty?: string;
          level?: string;
          updatedAt?: string;
          createdAt?: string;
        }>;
      };
    };
    const items = converted.data?.items ?? [];
    const g = globalThis as { __loggedExamSample?: boolean };
    if (items.length > 0 && !g.__loggedExamSample) {
      g.__loggedExamSample = true;
      console.log("🔍 [Backend Nominal Exam Sample]:", JSON.stringify(items[0], null, 2));
    }
    const sortedItems = [...items].sort((a, b) => {
      const yrB = extractExamYear(b.title, undefined, undefined, b.createdAt) ?? 0;
      const yrA = extractExamYear(a.title, undefined, undefined, a.createdAt) ?? 0;
      if (yrB !== yrA) return yrB - yrA;

      const timeB = b.updatedAt ? new Date(b.updatedAt).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
      const timeA = a.updatedAt ? new Date(a.updatedAt).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
      if (timeB !== timeA) return timeB - timeA;
      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
    return sortedItems.map((e, index) => ({
      id: String(e.guidId || e.id),
      title: e.title || `Exam ${index + 1}`,
      questionCount: e.questionsCount && e.questionsCount > 0 ? e.questionsCount : 0,
      difficulty: e.difficulty || e.level || null,
      usedCount: 0,
      order: index + 1,
    }));
  } catch (err) {
    console.error(`❌ [/api/courses] exams fetch failed for subject ${subjectId}:`, err);
    return [];
  }
}

async function fetchBackendPrograms(sessionHeaders: SessionHeaders = {}): Promise<BackendProgramItem[]> {
  // NOTE: the programs /list/distinct endpoint requires a Parent Identifier and
  // 400s ("Parent Identifier is Required ⚓") — the absolute list is the only
  // way to enumerate the top-level programs (still carries guidId + name).
  const query = new URLSearchParams({
    fetchtype: "absolute",
    dynamicPage: "1",
    dynamicPerPage: "200",
    dynamicSearch: "",
    dynamicSortColumn: "name",
    dynamicSortDirection: "asc",
  });

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/castoline/strata/learning/programs/list/absolute?${query.toString()}`,
      { method: "GET", headers: { "Content-Type": "application/json", ...sessionHeaders }, cache: "no-store" }
    );
    if (!res.ok) {
      console.error(`❌ [/api/courses] programs fetch failed: HTTP ${res.status}`);
      return [];
    }
    const raw = (await res.json()) as Record<string, unknown>;
    const converted = convertBackendKeysToCamel(raw) as { data?: { items?: BackendProgramItem[] } };
    return converted.data?.items ?? [];
  } catch (err) {
    console.error(`❌ [/api/courses] programs fetch failed:`, err);
    return [];
  }
}

async function fetchBackendProgramCourses(programId: string, sessionHeaders: SessionHeaders = {}): Promise<BackendCourseItem[]> {
  const query = new URLSearchParams({
    fetchtype: "distinct",
    identifier: programId,
    dynamicPage: "1",
    dynamicPerPage: "200",
    dynamicSearch: "",
  });

  try {
    const res = await fetch(
      `${getBackendBaseUrl()}/api/castoline/strata/learning/courses/list/distinct?${query.toString()}`,
      { method: "GET", headers: { "Content-Type": "application/json", ...sessionHeaders }, cache: "no-store" }
    );
    if (!res.ok) {
      console.error(`❌ [/api/courses] distinct courses fetch failed: HTTP ${res.status}`);
      return [];
    }

    const raw = (await res.json()) as Record<string, unknown>;
    const converted = convertBackendKeysToCamel(raw) as {
      data?: { items?: BackendCourseItem[] };
    };
    return converted.data?.items ?? [];
  } catch (err) {
    console.error(`❌ [/api/courses] distinct courses fetch failed:`, err);
    return [];
  }
}

// Map each exam type to its backend programName(s).  Note: the backend's
// `segment` field is unreliable (set to "ATI_TEAS" for almost everything), but
// `programName` is accurate. Dedicated "Exit Exams" are excluded because they
// belong to the Exit Exam dashboards, not the courses list.
const PROGRAM_NAMES: Record<CourseExamType, RegExp> = {
  "nclex-rn": /^NCLEX\s*RN$/i,
  "nclex-pn": /^NCLEX\s*PN$/i,
  "hesi-a2": /^HESI\s*A2$/i,
  "ati-teas": /^ATI\s*TEAS$/i,
  "rn-nursing": /^(?:RN\s*Nursing\s*Exams|RN\s*Exit\s*Exams)$/i,
  "lpn-nursing": /^(?:LPN\s*Nursing\s*Exams|LPN\s*Exit\s*Exams)$/i,
};

// Subjects follow the exact natural arrangement from the backend.

function normalizeDiff(val: unknown): "easy" | "medium" | "hard" | null {
  if (val === null || val === undefined) return null;
  const s = String(val).toLowerCase().trim();
  if (
    s === "easy" ||
    s === "beginner" ||
    s === "foundation" ||
    s === "novice" ||
    s === "1" ||
    s.includes("easy") ||
    s.includes("beginner") ||
    s.includes("foundation")
  ) {
    return "easy";
  }
  if (
    s === "medium" ||
    s === "moderate" ||
    s === "intermediate" ||
    s === "2" ||
    s.includes("medium") ||
    s.includes("intermediate") ||
    s.includes("moderate")
  ) {
    return "medium";
  }
  if (
    s === "hard" ||
    s === "difficult" ||
    s === "advanced" ||
    s === "expert" ||
    s === "3" ||
    s.includes("hard") ||
    s.includes("advanced") ||
    s.includes("difficult")
  ) {
    return "hard";
  }
  return null;
}

function computeDifficultyPercentages(
  subCategories: Array<{
    questionCount: number;
    difficulty?: string | null;
    easyCount?: number;
    mediumCount?: number;
    hardCount?: number;
  }>
) {
  let easyQs = 0;
  let mediumQs = 0;
  let hardQs = 0;

  for (const sc of subCategories) {
    if (
      (sc.easyCount !== undefined && sc.easyCount > 0) ||
      (sc.mediumCount !== undefined && sc.mediumCount > 0) ||
      (sc.hardCount !== undefined && sc.hardCount > 0)
    ) {
      easyQs += sc.easyCount || 0;
      mediumQs += sc.mediumCount || 0;
      hardQs += sc.hardCount || 0;
    }
  }

  const categorized = easyQs + mediumQs + hardQs;
  if (categorized > 0) {
    return {
      easyPct: Math.round((easyQs / categorized) * 100),
      mediumPct: Math.round((mediumQs / categorized) * 100),
      hardPct: Math.round((hardQs / categorized) * 100),
      easyCount: easyQs,
      mediumCount: mediumQs,
      hardCount: hardQs,
    };
  }
  return { easyPct: 0, mediumPct: 0, hardPct: 0, easyCount: 0, mediumCount: 0, hardCount: 0 };
}

// The live "Study By Course" grid is backed by the program's "Standalone
// Questions-…" course: each of its SUBJECTS is a course card (e.g. "Adult Health
// NCLEX-RN"). When backend subjects lack unit or question breakdowns, we
// enrich with reference placeholder counts and subcategories while preserving
// real backend IDs and GUIDs. Both subject and clientNeed categories are included
// to support both tab views.
async function fetchBackendStandaloneSubjectsAsCourses(
  examType: CourseExamType,
  programId: string,
  sessionHeaders: SessionHeaders = {}
): Promise<DashboardCourse[]> {
  const fallbackAll = (): DashboardCourse[] => [];

  const courses = await fetchBackendProgramCourses(programId, sessionHeaders);
  const standalone = courses.find((c) => /standalone/i.test(c.name ?? ""));
  if (!standalone) return fallbackAll();

  const subjects = await fetchBackendSubjects(
    standalone.id ?? standalone.guidId ?? "",
    sessionHeaders
  );
  if (subjects.length === 0) return fallbackAll();

  const clean = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

  const subjectCards: DashboardCourse[] = await Promise.all(
    subjects.map(async (s, i) => {
      const title = (s.name?.trim() || `Course ${i + 1}`)
        .replace(/rhem(?:p|pl|l)?ify/gi, "Examplify")
        .replace(/exemplify/gi, "Examplify")
        .replace(/rhenis\s*/gi, "")
        .trim();

      let subCategories: DashboardSubCategory[] = [];
      if (toNumber(s.unitsCount, 0) > 0) {
        const units = await fetchBackendSubjectUnits(s.id ?? s.guidId ?? "", sessionHeaders);
        subCategories = units.map((u, ui) => {
          const unitTitle = u.name?.trim() || `Unit ${ui + 1}`;
          const questionCount = toNumber(u.questionsCount ?? u.examsCount, 0);

          return {
            id: String(u.id ?? u.guidId ?? unitTitle),
            title: unitTitle,
            questionCount,
            usedCount: 0,
            order: ui + 1,
          };
        });
      }

      // If units are empty or have 0 questions, fetch the real nominal exams under this subject from the backend
      const unitsQuestions = subCategories.reduce((sum, sc) => sum + sc.questionCount, 0);
      if (subCategories.length === 0 || unitsQuestions === 0) {
        const subjectIdentifier = s.guidId ?? s.id ?? "";
        if (subjectIdentifier) {
          const rawExams = await fetchBackendSubjectExams(subjectIdentifier, sessionHeaders);
          if (rawExams.length > 0) {
            subCategories = rawExams.map((e, index) => {
              return {
                ...e,
                questionCount: e.questionCount || 0,
                order: index + 1,
              };
            });
          }
        }
      }

      if (subCategories.length > 0) {
        const breakdowns = await fetchMultipleExamsBreakdown(
          subCategories.map((sc) => sc.id),
          sessionHeaders,
          3
        );
        subCategories = subCategories.map((sc, index) => {
          const bd = breakdowns[index];
          if (bd && bd.total > 0 && (bd.easy > 0 || bd.medium > 0 || bd.hard > 0)) {
            return {
              ...sc,
              questionCount: bd.total,
              easyCount: bd.easy,
              mediumCount: bd.medium,
              hardCount: bd.hard,
            };
          }
          return sc;
        });
      }

      const calculatedQuestions = subCategories.reduce((sum, sc) => sum + sc.questionCount, 0);
      const questionCount = calculatedQuestions;
      const examCount = subCategories.length;
      const { easyPct, mediumPct, hardPct, easyCount, mediumCount, hardCount } = computeDifficultyPercentages(
        subCategories
      );

      const card: DashboardCourse = {
        id: toNumber(s.id, i + 1),
        guidId: s.guidId,
        backendSubjectGuid: s.guidId,
        examType,
        title,
        description: s.description,
        coursesCount: toNumber(s.coursesCount, 0),
        category: "subject",
        questionCount,
        examCount,
        doneCount: 0,
        easyPct,
        mediumPct,
        hardPct,
        easyCount,
        mediumCount,
        hardCount,
        order: getSubjectRank(title),
        subCategories,
      };

      return card;
    })
  );

  // Dynamic canonical clinical curriculum sorting
  subjectCards.sort((a, b) => compareSubjects(a.title, b.title));

  // Fetch real clientNeed categories from backend course if present (e.g. Course 30 "Client Needs" for NCLEX-RN)
  let clientNeedCards: DashboardCourse[] = [];
  const clientNeedCourse = courses.find((c) => /client\s*need/i.test(c.name ?? ""));
  if (clientNeedCourse) {
    const clientNeedSubjects = await fetchBackendSubjects(
      clientNeedCourse.id ?? clientNeedCourse.guidId ?? "",
      sessionHeaders
    );
    if (clientNeedSubjects.length > 0) {
      clientNeedCards = await Promise.all(
        clientNeedSubjects.map(async (s, i) => {
          const title = s.name?.trim() || `Client Need ${i + 1}`;
          const rawExams = await fetchBackendSubjectExams(s.guidId ?? s.id ?? "", sessionHeaders);
          let subCategories: DashboardSubCategory[] = rawExams.map((e, index) => ({
            ...e,
            order: index + 1,
          }));

          if (subCategories.length > 0) {
            const breakdowns = await fetchMultipleExamsBreakdown(
              subCategories.map((sc) => sc.id),
              sessionHeaders,
              3
            );
            subCategories = subCategories.map((sc, index) => {
              const bd = breakdowns[index];
              if (bd && bd.total > 0 && (bd.easy > 0 || bd.medium > 0 || bd.hard > 0)) {
                return {
                  ...sc,
                  questionCount: bd.total,
                  easyCount: bd.easy,
                  mediumCount: bd.medium,
                  hardCount: bd.hard,
                };
              }
              return sc;
            });
          }

          const calculatedQuestions = subCategories.reduce((sum, sc) => sum + sc.questionCount, 0);
          const questionCount = calculatedQuestions;
          const examCount = subCategories.length;
          const { easyPct, mediumPct, hardPct, easyCount, mediumCount, hardCount } = computeDifficultyPercentages(
            subCategories
          );

          return {
            id: toNumber(s.id, 100 + i),
            guidId: s.guidId,
            backendSubjectGuid: s.guidId,
            examType,
            title,
            description: s.description,
            coursesCount: toNumber(s.coursesCount, 0),
            category: "clientNeed" as const,
            questionCount,
            examCount,
            doneCount: 0,
            easyPct,
            mediumPct,
            hardPct,
            easyCount,
            mediumCount,
            hardCount,
            order: parseOrder(s.order ?? s.position ?? s.rank ?? s.sortOrder ?? s.displayOrder, subjectCards.length + i + 1),
            subCategories,
          };
        })
      );
      // Dynamic sorting strictly by backend order/rank/position
      clientNeedCards.sort((a, b) => a.order - b.order);
    }
  }

  // Pure dynamic data: if no clientNeed categories exist in backend, return empty list (no hardcoded fallbacks)
  return [...subjectCards, ...clientNeedCards];
}

// Non-NCLEX dashboards (HESI A2, ATI TEAS, RN/LPN Nursing): the program's
// COURSES ARE the domain cards (e.g. HESI "Math" / ATI "MATH" / RN "HESI Exams
// (RN)").  Each course may have subjects (topics/units) under it.  We fetch all
// courses for the matching program(s) and treat each as a card with its
// subjects as sub-categories.  RN & LPN span two programs (Nursing Exams +
// Exit Exams), so both are aggregated.
async function fetchBackendProgramCourseCards(
  examType: CourseExamType,
  programIds: string[],
  sessionHeaders: SessionHeaders = {}
): Promise<DashboardCourse[]> {
  const programCoursesArrays = await Promise.all(
    programIds.map((pId) => fetchBackendProgramCourses(pId, sessionHeaders))
  );
  const courses = programCoursesArrays.flat();
  if (courses.length === 0) return [];

  const validCourses = courses.filter((c) => {
    const title = c.name?.trim() || "";
    return title.length > 0;
  });

  const result: DashboardCourse[] = await Promise.all(
    validCourses.map(async (c, i) => {
      const title = (c.name?.trim() || `Subject ${i + 1}`)
        .replace(/rhem(?:p|pl|l)?ify/gi, "Examplify")
        .replace(/exemplify/gi, "Examplify")
        .replace(/rhenis\s*/gi, "")
        .trim();
      const courseId = String(c.id ?? c.guidId ?? "");

      let subCategories: DashboardSubCategory[] = [];
      if (courseId) {
        const subjects = await fetchBackendSubjects(courseId, sessionHeaders);
        subCategories = subjects.map((s, si) => {
          const subName = s.name?.trim() || `Topic ${si + 1}`;
          return {
            id: String(s.id ?? s.guidId ?? subName),
            title: subName,
            questionCount: toNumber(s.unitsCount, 0),
            usedCount: 0,
            order: si + 1,
          };
        });
      }

      return {
        id: toNumber(c.id, i + 1),
        guidId: c.guidId,
        examType,
        title,
        description: c.description,
        coursesCount: toNumber(c.coursesCount ?? c.subjectsCount, 0),
        category: "subject" as const,
        questionCount: subCategories.reduce((sum, sc) => sum + sc.questionCount, 0),
        examCount: 0,
        doneCount: 0,
        easyPct: 0,
        mediumPct: 0,
        hardPct: 0,
        order: parseOrder(c.order ?? c.position ?? c.rank ?? c.sortOrder ?? c.displayOrder, i + 1),
        subCategories,
      };
    })
  );

  result.sort((a, b) => a.order - b.order);

  return result;
}

// Primary (and only) path: the live "Study By Course" set on the panel is the
// SUBJECT list under the program's "Standalone Questions-…" course.  Returns []
// honestly when the backend has no matching program/course/subjects.
async function fetchBackendCourses(examType: CourseExamType, sessionHeaders: SessionHeaders = {}): Promise<DashboardCourse[]> {
  const progRe = PROGRAM_NAMES[examType];
  const programs = await fetchBackendPrograms(sessionHeaders);
  const matches = programs.filter(
    (p) => progRe.test(p.name ?? "") || progRe.test(p.programName ?? "")
  );
  const programIds = matches
    .map((p) => String(p.guidId ?? p.id ?? ""))
    .filter(Boolean);

  if (programIds.length === 0) {
    return [];
  }

  // NCLEX exposes its domain cards as the SUBJECTS of a single program course
  // ("Standalone Questions-…"); every other dashboard's domain cards are the
  // program's courses directly.
  if (examType === "nclex-rn" || examType === "nclex-pn") {
    return fetchBackendStandaloneSubjectsAsCourses(examType, programIds[0], sessionHeaders);
  }

  return fetchBackendProgramCourseCards(examType, programIds, sessionHeaders);
}

export async function GET(req: NextRequest) {
  const examType = req.nextUrl.searchParams.get("examType");

  if (!examType || !VALID_EXAM_TYPES.includes(examType as CourseExamType)) {
    return NextResponse.json(
      { error: "Query param 'examType' is required and must be one of: nclex-rn, nclex-pn, hesi-a2, ati-teas, rn-nursing, lpn-nursing" },
      { status: 400 }
    );
  }

  // Fast response cache check
  const now = Date.now();
  const cachedResponse = coursesResponseCache.get(examType);
  if (cachedResponse && now - cachedResponse.timestamp < CACHE_TTL_MS) {
    return NextResponse.json(cachedResponse.data, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  }

  // Extract session headers from the incoming request (or cookies) and forward
  // them to the backend so it can resolve the authenticated user context.
  let castoLine = req.headers.get("x-casto-line");
  let castoBadge = req.headers.get("x-casto-badge");

  if (!castoBadge) {
    castoBadge = req.cookies.get("skew_blanc_session_badge")?.value || null;
  }

  if (!castoLine && castoBadge) {
    const rawLine = req.cookies.get("skew_blanc_session_line")?.value;
    if (rawLine) {
      try {
        const parsed = JSON.parse(decodeURIComponent(rawLine));
        castoLine = parsed[castoBadge] || Object.values(parsed)[0] || null;
      } catch {
        try {
          const parsed = JSON.parse(rawLine);
          castoLine = parsed[castoBadge] || Object.values(parsed)[0] || null;
        } catch {
          castoLine = rawLine;
        }
      }
    }
  }

  const siteHeaders = await getSiteHeaders();
  const sessionHeaders: SessionHeaders = {
    ...siteHeaders,
    ...(castoLine ? { "x-casto-line": castoLine } : {}),
    ...(castoBadge ? { "x-casto-badge": castoBadge } : {}),
  };

  let courses: DashboardCourse[] = [];
  try {
    courses = await fetchBackendCourses(examType as CourseExamType, sessionHeaders);
    console.log(`🌿 [/api/courses] Fetched ${courses.length} courses from backend`);
    for (const c of courses) {
      console.log(`📊 [COURSE DIFFICULTY LOG]: "${c.title}" (${c.category}) => easy:${c.easyPct}% med:${c.mediumPct}% hard:${c.hardPct}% (easyC:${c.easyCount}, medC:${c.mediumCount}, hardC:${c.hardCount})`);
      if (c.subCategories && c.subCategories.length > 0) {
        for (const sc of c.subCategories.slice(0, 4)) {
          console.log(`   └─ sub "${sc.title}": diff=${sc.difficulty}, easyC=${sc.easyCount}, medC=${sc.mediumCount}, hardC=${sc.hardCount}, qCount=${sc.questionCount}`);
        }
      }
    }
  } catch (err) {
    console.error(`❌ [/api/courses] Backend fetch failed:`, err);
  }

  const calcStats = (target: DashboardCourse[]) => {
    const totalQuestions = target.reduce((sum, c) => {
      if (c.subCategories && c.subCategories.length > 0) {
        return sum + c.subCategories.reduce((s, sc) => s + sc.questionCount, 0);
      }
      return sum + c.questionCount;
    }, 0);
    const totalExams = target.reduce(
      (sum, c) => sum + (c.examCount || (c.subCategories && c.subCategories.length > 0 ? c.subCategories.length : 0)),
      0
    );
    const totalDomains = target.length;
    return { totalDomains, totalExams, totalQuestions };
  };

  const subjectCourses = courses.filter((c) => c.category === "subject");
  const clientNeedCourses = courses.filter((c) => c.category === "clientNeed");

  const subjectStats = calcStats(subjectCourses.length > 0 ? subjectCourses : courses);
  const clientNeedStats = calcStats(clientNeedCourses);

  const resultPayload = {
    examType,
    count: courses.length,
    courses,
    examBuilder: {
      ...subjectStats,
      subject: subjectStats,
      clientNeed: clientNeedStats,
    },
  };

  coursesResponseCache.set(examType, { data: resultPayload, timestamp: now });

  return NextResponse.json(resultPayload, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}