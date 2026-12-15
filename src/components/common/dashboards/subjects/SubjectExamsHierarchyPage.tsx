"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useFlexPageClasp } from "@/lib/contexts/panel/layout/utils/FlexPageClasp";
import { strataService } from "@/lib/services/nexus/strata/strataService";
import { renderSystemSessionHeaders } from "@/lib/services/partial/helper/systemSessionHeaders";
import { useNominalStrataExams, type StrataItem } from "@/lib/hooks/nexus/strata/assessment/learning/exams/nominal/useNominalStrataExams";
import { ArrowLeft, BookOpen, Calendar, Check, ChevronLeft, ChevronRight, FileQuestion, Flame, GraduationCap, Loader2, Lock, Play, RefreshCw, School, Search, Sun, X } from "lucide-react";
import { useRelativeStrataPrograms } from "@/lib/hooks/nexus/strata/learning/programs/relative/useRelativeStrataPrograms";
import { NclexCustomTestPopup } from "@/components/common/dashboards/nclex/NclexDashboardSections";
import { useRelativeStrataAssessmentResults } from "@/lib/hooks/nexus/strata/assessment/results/relative/useRelativeStrataAssessmentResults";
import { useExamCourses, type DashboardCourse, type DashboardSubCategory } from "@/lib/hooks/home/useExamCourses";
import { extractExamYear } from "@/lib/utils/exams/extractExamYear";
import { resolveExamSeason } from "@/lib/utils/exams/resolveExamSeason";
import { resolveExamSchool } from "@/lib/utils/exams/resolveExamSchool";
import { getPreviousDayFormatted } from "@/lib/utils/exams/examDateUtils";
import { registerSearchExams } from "@/lib/services/search/searchRegistry";
import { formatCourseDropdownName, formatCourseToggleLabel, compareCourses } from "@/lib/utils/exams/formatCourseDropdownName";
import { formatProgramDropdownName, getProgramRank, CANONICAL_PROGRAM_ORDER } from "@/lib/utils/exams/formatProgramDropdownName";
import { useExamAccessGuard } from "@/components/common/dashboards/modals/useExamAccessGuard";

const PER_PAGE = 100;

type LoadStatus = "idle" | "loading" | "ready" | "error";

/**
 * Full-page exam hierarchy for a single subject under a course, e.g. rendered
 * at /dashboards/{panel}/exams/{courseSlug}/{courseId}/exams/{subjectId}.
 *
 * Fetches the subject's exams via strata "Exam / NominalFetch" and renders each
 * card with Practice / Review / Exam mode buttons that launch the shared
 * live-panel exam player.
 */
interface SubjectExamsHierarchyCacheItem {
  exams: (StrataItem & { modes?: string[] })[];
  courseName?: string;
  subjectName?: string;
  showCustomTestButton?: boolean;
  hideSeason?: boolean;
}
type SubCategoryExtras = DashboardSubCategory & {
  examCount?: number;
  subCategories?: DashboardSubCategory[];
};

type ExamWithParentNames = StrataItem & {
  subjectName?: string;
  courseName?: string;
  school?: string | null;
  schoolName?: string | null;
  institution?: string | null;
  institutionName?: string | null;
};

interface ExamQuestionCountSource {
  questionsCount?: number | null;
  questionCount?: number | null;
  totalQuestions?: number | null;
  targetQuestions?: unknown;
  resources?: unknown;
}

const subjectExamsHierarchyClientCache = new Map<string, SubjectExamsHierarchyCacheItem>();
let allSubjectsCourseLookupPromise: Promise<Map<string, string>> | null = null;
let allSubjectsCourseLookupCache: Map<string, string> | null = null;

const isBackendGuid = (value: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(value || "").trim()
  );

function fetchAllSubjectsCourseLookup(): Promise<Map<string, string>> {
  if (allSubjectsCourseLookupCache) {
    return Promise.resolve(allSubjectsCourseLookupCache);
  }
  if (allSubjectsCourseLookupPromise) {
    return allSubjectsCourseLookupPromise;
  }
  allSubjectsCourseLookupPromise = fetch("/api/exams/all-subjects", { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const map = new Map<string, string>();
      const list = Array.isArray(data?.subjects) ? data.subjects : [];
      for (const s of list) {
        const cName = typeof s?.courseName === "string" ? s.courseName.trim() : "";
        if (!cName) continue;
        if (s?.id !== undefined && s?.id !== null) {
          map.set(String(s.id).trim().toLowerCase(), cName);
        }
        if (s?.guidId) {
          map.set(String(s.guidId).trim().toLowerCase(), cName);
        }
      }
      if (map.size > 0) {
        allSubjectsCourseLookupCache = map;
      }
      return map;
    })
    .catch(() => new Map<string, string>())
    .finally(() => {
      allSubjectsCourseLookupPromise = null;
    });

  return allSubjectsCourseLookupPromise;
}

const COURSE_TAG_STYLES: Record<string, string> = {
  ati: "bg-red-300/35 text-red-700 border-red-200/80 dark:bg-red-950/55 dark:text-red-300 dark:border-red-800/60",
  hesi: "bg-yellow-300/35 text-yellow-800 border-yellow-200/80 dark:bg-yellow-950/55 dark:text-yellow-300 dark:border-yellow-800/60",
  kaplan: "bg-green-300/35 text-green-800 border-green-200/80 dark:bg-green-950/55 dark:text-green-300 dark:border-green-800/60",
  examplify: "bg-blue-300/35 text-blue-700 border-blue-200/90 dark:bg-blue-950/55 dark:text-blue-300 dark:border-blue-800/60",
  general: "bg-purple-300/35 text-purple-700 border-purple-200/80 dark:bg-purple-950/55 dark:text-purple-300 dark:border-purple-800/60",
  unknown: "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

function extractExamQuestionCount(e: ExamQuestionCountSource): number {
  if (typeof e.questionsCount === "number" && e.questionsCount > 0) return e.questionsCount;
  if (typeof e.questionCount === "number" && e.questionCount > 0) return e.questionCount;
  if (typeof e.totalQuestions === "number" && e.totalQuestions > 0) return e.totalQuestions;
  if (e.targetQuestions) {
    try {
      const parsed = typeof e.targetQuestions === "string" ? JSON.parse(e.targetQuestions) : e.targetQuestions;
      if (typeof parsed?.total === "number" && parsed.total > 0) return parsed.total;
      if (Array.isArray(parsed?.ids) && parsed.ids.length > 0) return parsed.ids.length;
    } catch { }
  }
  if (e.resources) {
    try {
      const parsed = typeof e.resources === "string" ? JSON.parse(e.resources) : e.resources;
      if (typeof parsed?.question_count === "number" && parsed.question_count > 0) return parsed.question_count;
      if (typeof parsed?.questionCount === "number" && parsed.questionCount > 0) return parsed.questionCount;
    } catch { }
  }
  return 0;
}

const cleanSubjectStr = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

const NEW_BADGE_DAYS = 14;
const isNewExam = (createdAt?: string | Date | null) => {
  if (!createdAt) return false;
  const t = new Date(createdAt).getTime();
  if (isNaN(t)) return false;
  const age = Date.now() - t;
  return age >= 0 && age <= NEW_BADGE_DAYS * 24 * 60 * 60 * 1000;
};

export function SubjectExamsHierarchyPage({
  panelSlug,
  livePanelSlug,
  panelLabel,
  courseSlug,
  courseId,
  subjectId,
}: {
  panelSlug: string;
  livePanelSlug: string;
  panelLabel: string;
  courseSlug: string;
  courseId: string;
  subjectId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const subjectName = searchParams?.get("subjectName") ?? "";
  const mergedIdsParam = searchParams?.get("mergedIds") ?? "";
  const { leftWidth } = useFlexPageClasp();

  const targetSubjectIds = useMemo(() => {
    if (mergedIdsParam) {
      const ids = mergedIdsParam.split(",").map((s) => s.trim()).filter(Boolean);
      if (ids.length > 0) return Array.from(new Set(ids));
    }
    return [subjectId];
  }, [mergedIdsParam, subjectId]);

  const isMerged = targetSubjectIds.length > 1;
  const isCombined = searchParams?.get("combined") === "true";
  const cacheKey = `${panelSlug}:${courseId}:${targetSubjectIds.slice().sort().join("_")}`;
  const cached = subjectExamsHierarchyClientCache.get(cacheKey);

  const [exams, setExams] = useState<(StrataItem & { modes?: string[] })[]>(() => cached?.exams ?? []);
  const [dynamicCourseName, setDynamicCourseName] = useState<string>(() => cached?.courseName ?? "");
  const [dynamicSubjectName, setDynamicSubjectName] = useState<string>(() => cached?.subjectName ?? "");
  const [showCustomTest, setShowCustomTest] = useState(() => cached?.showCustomTestButton ?? false);
  const [hideSeason, setHideSeason] = useState(() => cached?.hideSeason ?? false);
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [status, setStatus] = useState<LoadStatus>(() => (cached?.exams?.length ? "ready" : "idle"));
  const [currentPage, setCurrentPage] = useState(1);
  const [reloadTrigger, setReloadTrigger] = useState(0);

  // Client-side search and filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>(
    () => searchParams?.get("course") || "all"
  );
  const currentCourseRef = useRef<string>(selectedCourseFilter);
  currentCourseRef.current = selectedCourseFilter;
  const handleCourseChangeRef = useRef<((selectedTitle: string) => Promise<void> | void) | undefined>(undefined);

  const [selectedYear, setSelectedYear] = useState<string>(
    () => searchParams?.get("year") || "all"
  );
  const [selectedSeason, setSelectedSeason] = useState<string>(
    () => searchParams?.get("season") || "all"
  );
  const [selectedSchool, setSelectedSchool] = useState<string>(
    () => searchParams?.get("school") || "all"
  );
  const [selectedProgramFilter, setSelectedProgramFilter] = useState<string>(
    () => searchParams?.get("program") || "all"
  );

  useEffect(() => {
    const c = searchParams?.get("course");
    const nextCourse = c && c !== "all" ? c : "all";
    setSelectedCourseFilter(nextCourse);
    currentCourseRef.current = nextCourse;

    const s = searchParams?.get("school");
    setSelectedSchool(s && s !== "all" ? s : "all");

    const y = searchParams?.get("year");
    setSelectedYear(y && y !== "all" ? y : "all");

    const sn = searchParams?.get("season");
    setSelectedSeason(sn && sn !== "all" ? sn : "all");

    const p = searchParams?.get("program");
    setSelectedProgramFilter(p && p !== "all" ? p : "all");
  }, [searchParams]);

  useEffect(() => {
    const handleCourseChangeEvt = (e: Event) => {
      const custom = e as CustomEvent<{ course: string }>;
      if (custom.detail?.course !== undefined) {
        const nextCourse = custom.detail.course;
        if (currentCourseRef.current.toLowerCase() !== nextCourse.toLowerCase()) {
          currentCourseRef.current = nextCourse;
          setSelectedCourseFilter(nextCourse);
          handleCourseChangeRef.current?.(nextCourse);
        }
      }
    };
    const handleSchoolChange = (e: Event) => {
      const custom = e as CustomEvent<{ school: string }>;
      if (custom.detail?.school !== undefined) {
        setSelectedSchool(custom.detail.school);
      }
    };
    const handleYearChange = (e: Event) => {
      const custom = e as CustomEvent<{ year: string }>;
      if (custom.detail?.year !== undefined) {
        setSelectedYear(custom.detail.year);
      }
    };
    const handleSeasonChange = (e: Event) => {
      const custom = e as CustomEvent<{ season: string }>;
      if (custom.detail?.season !== undefined) {
        setSelectedSeason(custom.detail.season);
      }
    };

    window.addEventListener("pubnurse-course-change", handleCourseChangeEvt);
    window.addEventListener("pubnurse-school-change", handleSchoolChange);
    window.addEventListener("pubnurse-year-change", handleYearChange);
    window.addEventListener("pubnurse-season-change", handleSeasonChange);

    return () => {
      window.removeEventListener("pubnurse-course-change", handleCourseChangeEvt);
      window.removeEventListener("pubnurse-school-change", handleSchoolChange);
      window.removeEventListener("pubnurse-year-change", handleYearChange);
      window.removeEventListener("pubnurse-season-change", handleSeasonChange);
    };
  }, []);

  const applyCourse = (crs: string) => {
    currentCourseRef.current = crs;
    setSelectedCourseFilter(crs);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pubnurse-course-change", { detail: { course: crs } }));
      const currentUrl = new URL(window.location.href);
      if (crs === "all" || crs === "All Courses") currentUrl.searchParams.delete("course");
      else currentUrl.searchParams.set("course", crs);
      window.history.replaceState({}, "", currentUrl.toString());
    }
  };

  const applyYear = (yr: string) => {
    setSelectedYear(yr);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pubnurse-year-change", { detail: { year: yr } }));
      const currentUrl = new URL(window.location.href);
      if (yr === "all") currentUrl.searchParams.delete("year");
      else currentUrl.searchParams.set("year", yr);
      window.history.replaceState({}, "", currentUrl.toString());
    }
  };

  const applySeason = (sn: string) => {
    setSelectedSeason(sn);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pubnurse-season-change", { detail: { season: sn } }));
      const currentUrl = new URL(window.location.href);
      if (sn === "all") currentUrl.searchParams.delete("season");
      else currentUrl.searchParams.set("season", sn);
      window.history.replaceState({}, "", currentUrl.toString());
    }
  };

  const applySchool = (sch: string) => {
    setSelectedSchool(sch);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pubnurse-school-change", { detail: { school: sch } }));
      const currentUrl = new URL(window.location.href);
      if (sch === "all") currentUrl.searchParams.delete("school");
      else currentUrl.searchParams.set("school", sch);
      window.history.replaceState({}, "", currentUrl.toString());
    }
  };

  const applyProgram = (prog: string) => {
    setSelectedProgramFilter(prog);
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (prog === "all" || prog === "All Programmes" || prog === "Programme") currentUrl.searchParams.delete("program");
      else currentUrl.searchParams.set("program", prog);
      window.history.replaceState({}, "", currentUrl.toString());
    }
  };

  const normalizedExamType =
    panelSlug === "hesi-a2"
      ? "hesi-a2"
      : panelSlug === "ati-teas"
        ? "ati-teas"
        : panelSlug === "rn-nursing"
          ? "rn-nursing"
          : panelSlug === "lpn-nursing"
            ? "lpn-nursing"
            : panelSlug === "nclex-pn"
              ? "nclex-pn"
              : "nclex-rn";

  const { courses: primaryCourses } = useExamCourses(normalizedExamType);
  const { courses: crossCourses } = useExamCourses(
    normalizedExamType === "rn-nursing" ? "lpn-nursing" : "rn-nursing"
  );
  const dashboardCourses = useMemo(() => {
    return [...(primaryCourses || []), ...(crossCourses || [])];
  }, [primaryCourses, crossCourses]);

  // ─── Access guard ───
  const { programs } = useRelativeStrataPrograms();
  const currentExamListUrl =
    typeof window !== "undefined"
      ? window.location.pathname + window.location.search
      : undefined;
  const { guard, modal: accessModal } = useExamAccessGuard(panelSlug, panelLabel, currentExamListUrl);
  const openBuilder = () => guard(true, () => setIsBuilderOpen(true));

  const matchingDashboardCourse = useMemo(() => {
    if (!dashboardCourses || dashboardCourses.length === 0) return null;
    const targetSubId = String(subjectId).trim().toLowerCase();
    const targetTitle = cleanSubjectStr(dynamicSubjectName || subjectName);

    // 1. Direct match on top-level course
    const direct = dashboardCourses.find((c) => {
      const cGuid = String(c.backendSubjectGuid || c.guidId || "").toLowerCase();
      const cId = String(c.id).toLowerCase();
      if (cGuid && (cGuid === targetSubId || cId === targetSubId)) return true;
      const cTitle = cleanSubjectStr(c.title);
      if (targetTitle && cTitle) {
        if (cTitle === targetTitle) return true;
        if (cTitle.includes(targetTitle) || targetTitle.includes(cTitle)) return true;
      }
      return false;
    });
    if (direct) return direct;

    // 2. Search inside subCategories of all courses
    for (const c of dashboardCourses) {
      for (const sc of c.subCategories || []) {
        const scId = String(sc.id).toLowerCase();
        const scTitle = cleanSubjectStr(sc.title);
        const matchesId = scId === targetSubId;
        const matchesTitle = targetTitle && scTitle && (scTitle === targetTitle || scTitle.includes(targetTitle) || targetTitle.includes(scTitle));
        if (matchesId || matchesTitle) {
          return {
            id: Number(sc.id) || c.id,
            guidId: String(sc.id),
            backendSubjectGuid: String(sc.id),
            examType: c.examType,
            title: sc.title,
            category: c.category,
            questionCount: sc.questionCount,
            examCount: (sc as SubCategoryExtras).examCount ?? 0,
            doneCount: sc.usedCount ?? 0,
            easyPct: c.easyPct,
            mediumPct: c.mediumPct,
            hardPct: c.hardPct,
            order: sc.order,
            subCategories: (sc as SubCategoryExtras).subCategories || [],
          };
        }
      }
    }

    return null;
  }, [dashboardCourses, subjectId, dynamicSubjectName, subjectName]);

  useEffect(() => {
    if (exams.length > 0) {
      registerSearchExams(
        panelSlug,
        subjectId,
        dynamicSubjectName || cached?.subjectName || subjectName,
        exams
      );
    }
  }, [panelSlug, subjectId, dynamicSubjectName, cached?.subjectName, subjectName, exams]);

  const formattedUpdateDate = useMemo(() => {
    let latest: Date | null = null;
    for (const e of exams) {
      const dt = e.updatedAt || e.createdAt;
      if (dt) {
        const d = new Date(dt);
        if (!isNaN(d.getTime()) && (!latest || d > latest)) {
          latest = d;
        }
      }
    }
    if (latest) {
      return latest.toLocaleDateString("en-US", {
        month: "2-digit",
        day: "2-digit",
        year: "2-digit",
      });
    }
    return getPreviousDayFormatted();
  }, [exams]);

  const { filteredExamResults: allResults } = useRelativeStrataAssessmentResults({
    page: 1,
    perPage: 200,
    sortColumn: null,
    sortDirection: "asc",
  });

  const { filteredExams: nominalExams } = useNominalStrataExams({
    parentIdentifier: subjectId,
    dynamicLearningStrataName: "subject",
    page: 1,
    perPage: 100,
    allowEmptyParent: false,
  });

  const completedExamIds = useMemo(() => {
    const completedSet = new Set<string>();

    allResults.forEach((r) => {
      const hasScore = r.percentageScore != null || r.score != null;
      const isCompleted =
        hasScore ||
        r.status === "Completed" ||
        r.status === "Finished";

      if (isCompleted) {
        if (r.examGuidId) completedSet.add(r.examGuidId);
        if (r.examId) completedSet.add(String(r.examId));
      }
    });

    nominalExams.forEach((ne) => {
      const actions = ne.examActions ?? [];
      const hasCompleted = actions.some((a) => a.status === "Completed" || a.status === "Finished");
      if (hasCompleted) {
        if (ne.guidId) completedSet.add(ne.guidId);
        if (ne.id) completedSet.add(String(ne.id));
      }
    });

    return completedSet;
  }, [allResults, nominalExams]);

  const [subjectCourseMap, setSubjectCourseMap] = useState<Map<string, string>>(
    () => allSubjectsCourseLookupCache ?? new Map()
  );

  useEffect(() => {
    let cancelled = false;
    fetchAllSubjectsCourseLookup().then((map) => {
      if (!cancelled && map.size > 0) {
        setSubjectCourseMap(map);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const getCourseTitleForSubId = useCallback(
    (sId: string): string => {
      const cleanId = String(sId || "").trim().toLowerCase();
      if (!cleanId) return "";
      const fromLookup = subjectCourseMap.get(cleanId);
      if (fromLookup) return fromLookup;
      if (!Array.isArray(dashboardCourses)) return "";
      for (const c of dashboardCourses) {
        if (
          c.subCategories?.some(
            (sc) =>
              String(sc.id).toLowerCase() === cleanId ||
              (Boolean((sc as any).guidId) && String((sc as any).guidId).toLowerCase() === cleanId)
          )
        ) {
          return c.title;
        }
      }
      return "";
    },
    [dashboardCourses, subjectCourseMap]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [subjectId]);

  useEffect(() => {
    if (!subjectId) return;

    let cancelled = false;
    if (!subjectExamsHierarchyClientCache.has(cacheKey)) {
      setStatus("loading");
      setExams([]);
    }
    setSearchQuery("");
    const initialSchool = searchParams?.get("school") || "all";
    const initialYear = searchParams?.get("year") || "all";
    const initialSeason = searchParams?.get("season") || "all";
    setSelectedYear(initialYear);
    setSelectedSeason(initialSeason);
    setSelectedSchool(initialSchool);

    const loadExams = async () => {
      try {
        // Fetch nominal exams across all targetSubjectIds (supports single or merged subjects)
        const fetchExamsForSubject = async (subId: string): Promise<StrataItem[]> => {
          const cleanSubId = String(subId || "").trim();
          if (!cleanSubId) return [];

          const courseForSub =
            getCourseTitleForSubId(cleanSubId) ||
            (cleanSubId === subjectId && courseName !== "All Nursing Subjects" ? courseName : "");
          const result = await strataService<{
            items?: StrataItem[];
            skewTotal?: number;
            skewTotalPages?: number;
          }>("Exam", "NominalFetch", {
            identifier: cleanSubId,
            dynamicPage: 1,
            dynamicPerPage: PER_PAGE,
            dynamicSearch: "",
            dynamicSortColumn: "updatedAt",
            dynamicSortDirection: "desc",
            dynamicLearningStrataName: "subject",
          });

          if (result?.error) {
            console.warn(`[SubjectExamsHierarchyPage] Error fetching exams for ${cleanSubId}:`, result.error);
            throw new Error(result.error);
          }

          const rawList =
            result?.data?.items ||
            (result?.data as any)?.Items ||
            (result?.data as any)?.results ||
            (result?.data as any)?.Results ||
            [];
          const items = [...rawList];
          const totalPages =
            result?.data?.skewTotalPages ??
            (result?.data as any)?.totalPages ??
            1;
          const totalExpected =
            result?.data?.skewTotal ??
            (result?.data as any)?.totalResults ??
            (result?.data as any)?.total ??
            0;

          if (totalPages > 1 && items.length < totalExpected) {
            const remainingPagePromises = [];
            for (let p = 2; p <= totalPages; p++) {
              remainingPagePromises.push(
                strataService<{ items?: StrataItem[] }>("Exam", "NominalFetch", {
                  identifier: cleanSubId,
                  dynamicPage: p,
                  dynamicPerPage: PER_PAGE,
                  dynamicSearch: "",
                  dynamicSortColumn: "updatedAt",
                  dynamicSortDirection: "desc",
                  dynamicLearningStrataName: "subject",
                })
              );
            }
            const additionalResults = await Promise.allSettled(remainingPagePromises);
            for (const res of additionalResults) {
              if (res.status === "fulfilled" && res.value?.data) {
                const pageItems =
                  res.value.data.items ||
                  (res.value.data as any).Items ||
                  (res.value.data as any).results ||
                  (res.value.data as any).Results ||
                  [];
                if (Array.isArray(pageItems) && pageItems.length > 0) {
                  items.push(...pageItems);
                }
              } else if (res.status === "rejected") {
                console.warn(`[SubjectExamsHierarchyPage] Failed to fetch page for ${cleanSubId}:`, res.reason);
              }
            }
          }

          items.forEach((item: any) => {
            if (!item.courseName && courseForSub) {
              item.courseName = courseForSub;
            }
            if (!item.subjectGuidId) {
              item.subjectGuidId = cleanSubId;
            }
          });

          return items;
        };

        const allResults = await Promise.allSettled(targetSubjectIds.map(fetchExamsForSubject));
        if (cancelled) return;

        const rawItems = allResults.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
        const currentCached = subjectExamsHierarchyClientCache.get(cacheKey);
        const anyFailed = allResults.some((r) => r.status === "rejected");
        const allFailed = allResults.length > 0 && allResults.every((r) => r.status === "rejected");

        if (rawItems.length === 0 && (anyFailed || allFailed)) {
          if (currentCached?.exams && currentCached.exams.length > 0) {
            console.warn("[SubjectExamsHierarchyPage] Refresh failed; retaining cached exams");
            setStatus("ready");
            return;
          }
          setStatus("error");
          return;
        }

        // Deduplicate in case overlapping items occur across pages or courses
        const seenExamIds = new Set<string>();
        const uniqueItems = rawItems.filter((e) => {
          const key = e.guidId || (e.id !== undefined && e.id !== null ? `${(e as any).subjectGuidId || ''}_${e.id}` : "");
          if (!key) return true;
          if (seenExamIds.has(key)) return false;
          seenExamIds.add(key);
          return true;
        });

        const firstItem = rawItems[0] as ExamWithParentNames | undefined;
        const rawSubName = subjectName || firstItem?.subjectName || currentCached?.subjectName || "Examinations";
        const resolvedSubName = rawSubName
          .replace(/rhem(?:p|pl|l)?ify/gi, "Examplify")
          .replace(/rhenis\s*/gi, "")
          .trim();
        const resolvedCourseName = isCombined
          ? "All Nursing Subjects"
          : isMerged
          ? (panelSlug === "lpn-nursing" ? "LPN Nursing Exams" : "RN Nursing Exams")
          : (firstItem?.courseName || currentCached?.courseName || courseName || "").trim();

        const sortedExams = [...uniqueItems].sort((a, b) => {
          const yrB = extractExamYear(b.title, resolvedSubName, b.year, b.createdAt) ?? 0;
          const yrA = extractExamYear(a.title, resolvedSubName, a.year, a.createdAt) ?? 0;
          if (yrB !== yrA) return yrB - yrA;

          const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
          const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
          if (timeB !== timeA) return timeB - timeA;

          return (Number(b.id) || 0) - (Number(a.id) || 0);
        });

        subjectExamsHierarchyClientCache.set(cacheKey, {
          exams: sortedExams,
          courseName: resolvedCourseName,
          subjectName: resolvedSubName,
          showCustomTestButton: false,
          hideSeason: false,
        });

        if (resolvedSubName) setDynamicSubjectName(resolvedSubName);
        if (resolvedCourseName) setDynamicCourseName(resolvedCourseName);
        setExams(sortedExams);
        registerSearchExams(panelSlug, subjectId, resolvedSubName, sortedExams);
        setStatus("ready");
      } catch (err) {
        console.error("[SubjectExamsHierarchyPage] Failed to load exams:", err);
        if (!cancelled) setStatus("error");
      }
    };

    loadExams();

    return () => {
      cancelled = true;
    };
  }, [panelSlug, courseId, subjectId, subjectName, cacheKey, mergedIdsParam, isCombined, isMerged, reloadTrigger]);

  const launchExam = (examTarget: (StrataItem & { modes?: string[] }) | string, mode: string) => {
    const targetObj = typeof examTarget === "string" ? exams.find((e) => e.guidId === examTarget || String(e.id) === examTarget) : examTarget;
    const idToUse = typeof examTarget === "string" ? examTarget : (examTarget.guidId ?? String(examTarget.id));
    let effectivePanel = livePanelSlug;
    if (targetObj) {
      const pName = ((targetObj as any).programName || (targetObj as ExamWithParentNames).courseName || targetObj.title || "").toLowerCase();
      if (/lpn|pn\b/i.test(pName)) {
        effectivePanel = "lpn-nursing";
      } else if (/rn\b/i.test(pName)) {
        effectivePanel = "rn-nursing";
      }
    }
    router.push(`/web/${effectivePanel}/vista/exam/generic?mode=${mode}&identifier=${idToUse}`);
  };

  const startExam = (examTarget: (StrataItem & { modes?: string[] }) | string, mode: string) => {
    const targetObj =
      typeof examTarget === "string"
        ? exams.find((e) => e.guidId === examTarget || String(e.id) === examTarget)
        : examTarget;
    const idToUse = typeof examTarget === "string" ? examTarget : (examTarget.guidId ?? String(examTarget.id));
    let effectivePanel = livePanelSlug;
    if (targetObj) {
      const pName = ((targetObj as any).programName || (targetObj as ExamWithParentNames).courseName || targetObj.title || "").toLowerCase();
      if (/lpn|pn\b/i.test(pName)) {
        effectivePanel = "lpn-nursing";
      } else if (/rn\b/i.test(pName)) {
        effectivePanel = "rn-nursing";
      }
    }
    const questionsUrl = `/web/${effectivePanel}/vista/exam/generic?mode=${mode}&identifier=${idToUse}`;
    const gateTarget = targetObj;
    guard(gateTarget?.accessType !== "Public", () => launchExam(examTarget, mode), questionsUrl);
  };

  const rawCourseName =
    dynamicCourseName ||
    courseSlug
      .split("-")
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join(" ")
      .trim() ||
    `Course ${courseId}`;
  const courseName = isCombined
    ? "All Nursing Subjects"
    : isMerged
    ? (panelSlug === "lpn-nursing" ? "LPN Nursing Exams" : "RN Nursing Exams")
    : formatCourseDropdownName(rawCourseName);

  const currentSubjectTitle = (dynamicSubjectName || subjectName || "Examinations")
    .replace(/rhem(?:p|pl|l)?ify/gi, "Examplify")
    .replace(/rhenis\s*/gi, "")
    .trim();
  const backHref = isCombined || isMerged ? "/subjects" : `/dashboards/${panelSlug}/exams/${courseSlug}/${courseId}`;

  const customCoursesForBuilder: DashboardCourse[] = useMemo(() => {
    const subCategoriesMap = new Map<string, DashboardSubCategory>();

    if (matchingDashboardCourse?.subCategories?.length) {
      for (const sc of matchingDashboardCourse.subCategories) {
        subCategoriesMap.set(sc.id, sc);
        subCategoriesMap.set(cleanSubjectStr(sc.title), sc);
      }
    }

    const mappedFromExams: DashboardSubCategory[] = exams.map((e, index) => {
      const keyId = String(e.guidId || e.id);
      const titleKey = cleanSubjectStr(e.title);
      const matched = subCategoriesMap.get(keyId) || subCategoriesMap.get(titleKey);

      const qCount =
        matched?.questionCount && matched.questionCount > 0
          ? matched.questionCount
          : e.questionsCount && e.questionsCount > 0
            ? e.questionsCount
            : extractExamQuestionCount(e);

      return {
        id: keyId,
        title: e.title,
        questionCount: qCount,
        usedCount: matched?.usedCount ?? 0,
        order: index + 1,
        difficulty: matched?.difficulty ?? e.difficulty ?? null,
        easyCount: matched?.easyCount,
        mediumCount: matched?.mediumCount,
        hardCount: matched?.hardCount,
      };
    });

    let finalSubs: DashboardSubCategory[] = [];
    if (mappedFromExams.length > 0) {
      finalSubs = [...mappedFromExams];
      if (matchingDashboardCourse?.subCategories?.length) {
        const existingIds = new Set(finalSubs.map((s) => s.id));
        const existingTitles = new Set(finalSubs.map((s) => cleanSubjectStr(s.title)));
        for (const sc of matchingDashboardCourse.subCategories) {
          if (!existingIds.has(sc.id) && !existingTitles.has(cleanSubjectStr(sc.title))) {
            finalSubs.push(sc);
          }
        }
      }
    } else {
      finalSubs = matchingDashboardCourse?.subCategories || [];
    }

    const totalQuestions = finalSubs.reduce((sum, sc) => sum + sc.questionCount, 0);

    let easyTotal = 0;
    let medTotal = 0;
    let hardTotal = 0;
    for (const sc of finalSubs) {
      if (sc.easyCount) easyTotal += sc.easyCount;
      if (sc.mediumCount) medTotal += sc.mediumCount;
      if (sc.hardCount) hardTotal += sc.hardCount;
    }
    const catTotal = easyTotal + medTotal + hardTotal;
    const easyPct = catTotal > 0 ? Math.round((easyTotal / catTotal) * 100) : (matchingDashboardCourse?.easyPct ?? 33);
    const mediumPct = catTotal > 0 ? Math.round((medTotal / catTotal) * 100) : (matchingDashboardCourse?.mediumPct ?? 34);
    const hardPct = catTotal > 0 ? Math.round((hardTotal / catTotal) * 100) : (matchingDashboardCourse?.hardPct ?? 33);

    return [
      {
        id: Number(subjectId) || matchingDashboardCourse?.id || 1,
        guidId: String(subjectId),
        backendSubjectGuid: matchingDashboardCourse?.backendSubjectGuid || String(subjectId),
        examType: panelSlug,
        title: currentSubjectTitle || matchingDashboardCourse?.title || "Examinations",
        category: "subject",
        questionCount: totalQuestions || matchingDashboardCourse?.questionCount || 0,
        examCount: finalSubs.length,
        doneCount: matchingDashboardCourse?.doneCount || 0,
        easyPct,
        mediumPct,
        hardPct,
        order: 1,
        subCategories: finalSubs,
      },
    ];
  }, [matchingDashboardCourse, exams, subjectId, panelSlug, currentSubjectTitle]);

  // Unique years dynamically fetched from exams for this subject
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    exams.forEach((e) => {
      const yr = extractExamYear(e.title, currentSubjectTitle, e.year);
      if (yr) years.add(String(yr));
    });
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [exams, currentSubjectTitle]);

  // Split availableYears into vertical columns of up to 3 items each
  const yearColumns = useMemo(() => {
    const cols: string[][] = [];
    for (let i = 0; i < availableYears.length; i += 3) {
      cols.push(availableYears.slice(i, i + 3));
    }
    return cols;
  }, [availableYears]);

  const availableSeasons = useMemo(() => {
    const seasons = new Set<string>();
    exams.forEach((e) => {
      const resolved = resolveExamSeason(e.season, e.title, e.description);
      if (resolved) seasons.add(resolved);
      else if (e.season) seasons.add(e.season);
    });
    const order = ["Fall", "Spring", "Summer", "Winter"];
    return Array.from(seasons).sort((a, b) => {
      const idxA = order.indexOf(a);
      const idxB = order.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [exams]);

  const availableSchools = useMemo(() => {
    const schools = new Set<string>();
    const effectiveCourseName = dynamicCourseName || courseSlug;
    exams.forEach((e) => {
      const examWithCourse = {
        ...(e as ExamWithParentNames),
        courseName: (e as ExamWithParentNames).courseName || effectiveCourseName,
      };
      const resolved = resolveExamSchool(examWithCourse);
      if (resolved) schools.add(resolved);
    });
    return Array.from(schools).sort((a, b) => a.localeCompare(b));
  }, [exams, dynamicCourseName, courseSlug]);

  // Programme filter options (canonical order, deduplicated & normalized, excluding NCLEX)
  const availableProgramOptions = useMemo(() => {
    const set = new Set<string>();
    CANONICAL_PROGRAM_ORDER.forEach((p) => set.add(p));
    if (Array.isArray(programs)) {
      programs.forEach((p) => {
        if (p?.name && !/nclex/i.test(p.name)) {
          const formatted = formatProgramDropdownName(p.name);
          if (formatted && !/nclex/i.test(formatted)) {
            set.add(formatted);
          }
        }
      });
    }
    return Array.from(set)
      .filter((p) => !/nclex/i.test(p))
      .sort((a, b) => {
        const rankA = getProgramRank(a);
        const rankB = getProgramRank(b);
        if (rankA !== rankB) return rankA - rankB;
        return a.localeCompare(b);
      });
  }, [programs]);

  const selectedProgramValue = useMemo(() => {
    if (selectedProgramFilter && selectedProgramFilter !== "all" && selectedProgramFilter !== "All Programmes" && selectedProgramFilter !== "Programme") {
      return formatProgramDropdownName(selectedProgramFilter);
    }
    return "all";
  }, [selectedProgramFilter]);

  const handleProgramChange = async (prog: string) => {
    if (!prog || prog === "all" || prog === "All Programmes" || prog === "Programme") {
      applyProgram("all");
      return;
    }

    // 1. If on merged/combined subject (exams across programs are already in memory),
    // filter in-place immediately without navigating away or triggering login gates!
    if (isMerged || isCombined) {
      applyProgram(prog);
      return;
    }

    // 2. If already on the matching program panel, filter in-place
    const isTargetLpn = /lpn|pn\b/i.test(prog);
    const isTargetRn = /\brn\b/i.test(prog) && !isTargetLpn;
    const targetPanel = isTargetLpn ? "lpn-nursing" : isTargetRn ? "rn-nursing" : "";

    if (!targetPanel || targetPanel === panelSlug) {
      applyProgram(prog);
      return;
    }

    // 3. If switching across programs on a single-program page, navigate to the SAME subject in the target program's exam hierarchy
    try {
      const res = await fetch(`/api/exams/${targetPanel}/subjects`, {
        headers: { ...renderSystemSessionHeaders() },
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const list: any[] = Array.isArray(data?.subjects) ? data.subjects : [];
        const normalizeStr = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        const targetClean = normalizeStr(dynamicSubjectName || subjectName || currentSubjectTitle);

        const matched = list.find((s) => {
          const sc = normalizeStr(s.name || s.title);
          return (
            sc === targetClean ||
            sc.includes(targetClean) ||
            targetClean.includes(sc) ||
            (sc.includes("surg") && targetClean.includes("surg")) ||
            (sc.includes("pediatric") && targetClean.includes("pediatric")) ||
            (sc.includes("pharm") && targetClean.includes("pharm")) ||
            (sc.includes("maternal") && targetClean.includes("maternal")) ||
            (sc.includes("mental") && targetClean.includes("mental"))
          );
        });

        if (matched && matched.targetHref) {
          router.push(matched.targetHref);
          return;
        }
      }
    } catch (err) {
      console.warn("[SubjectExamsHierarchyPage] Program subject switch error:", err);
    }

    // Fallback: filter in-place so user is NEVER redirected to gated dashboard roots
    applyProgram(prog);
  };

  // Course filter options
  const availableCourseOptions = useMemo(() => {
    const list: { title: string; slug: string; id: string }[] = [];
    const seen = new Set<string>();

    const toSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

    // 1. Include courses present in the loaded exams (crucial for merged subjects!)
    exams.forEach((e) => {
      const subKey = String((e as any).subjectGuidId || (e as any).subjectId || "");
      const cn = (e as ExamWithParentNames).courseName || getCourseTitleForSubId(subKey);
      if (cn && !/nclex/i.test(cn) && !seen.has(cn.toLowerCase())) {
        const s = toSlug(cn);
        // Prefer the stable backend course ID. A slug is only a display/navigation
        // fallback and must never be compared with exam.courseGuidId.
        const backendCourseId = String((e as any).courseGuidId || (e as any).courseId || "").trim();
        list.push({ title: cn, slug: s, id: backendCourseId || s });
        seen.add(cn.toLowerCase());
        seen.add(s.toLowerCase());
      }
    });

    // 2. Include current route course if single-course
    if (courseName && courseId && !isMerged && !/nclex/i.test(courseName)) {
      const curSlug = courseSlug || toSlug(courseName);
      if (!seen.has(courseName.toLowerCase())) {
        list.push({ title: courseName, slug: curSlug, id: courseId });
        seen.add(courseName.toLowerCase());
        seen.add(curSlug.toLowerCase());
      }
    }

    // 3. Include dynamic dashboard courses for single-course pages only (no hardcoded fallback courses).
    if (!isMerged && !isCombined) {
      if (Array.isArray(dashboardCourses)) {
        const oppositeExamType =
          normalizedExamType === "rn-nursing"
            ? "lpn-nursing"
            : normalizedExamType === "lpn-nursing"
              ? "rn-nursing"
              : null;
        dashboardCourses
          .filter((c) => !oppositeExamType || c.examType !== oppositeExamType)
          .forEach((c) => {
            if (c.title && !/nclex/i.test(c.title) && !seen.has(c.title.toLowerCase())) {
              const s = toSlug(c.title);
              const cid = c.guidId || String(c.id);
              list.push({ title: c.title, slug: s, id: cid });
              seen.add(c.title.toLowerCase());
              seen.add(s.toLowerCase());
            }
          });
      }
    }

    return list.sort((a, b) => compareCourses(a.title, b.title));
  }, [dashboardCourses, courseName, courseId, courseSlug, exams, isMerged, isCombined, normalizedExamType, getCourseTitleForSubId]);

  const selectedCourseValue = useMemo(() => {
    if (selectedCourseFilter && selectedCourseFilter !== "all" && selectedCourseFilter !== "All Courses") {
      return selectedCourseFilter;
    }
    if (isMerged || isCombined) return "all";
    return courseId || courseName || "all";
  }, [selectedCourseFilter, isMerged, isCombined, courseId, courseName]);

  const selectedCourseOption = useMemo(() => {
    if (!selectedCourseFilter || selectedCourseFilter === "all" || selectedCourseFilter === "All Courses") return null;
    const needle = selectedCourseFilter.trim().toLowerCase();
    if (!needle) return null;
    return (
      availableCourseOptions.find((c) => String(c.id).toLowerCase() === needle) ||
      availableCourseOptions.find((c) => c.title.toLowerCase() === needle) ||
      availableCourseOptions.find((c) => c.slug.toLowerCase() === needle) ||
      null
    );
  }, [selectedCourseFilter, availableCourseOptions]);

  // Dynamic course toggle buttons matching subject-level courses (ATI, HESI, Examplify, General)
  const courseToggles = useMemo(() => {
    const isCurrentExit =
      courseSlug?.toLowerCase().includes("exit") ||
      courseName?.toLowerCase().includes("exit") ||
      searchParams?.get("track") === "exit";

    let filtered = availableCourseOptions;
    if (!isCurrentExit) {
      const nonExit = availableCourseOptions.filter((c) => !c.title.toLowerCase().includes("exit"));
      if (nonExit.length > 0) {
        filtered = nonExit;
      }
    } else {
      const exitOnly = availableCourseOptions.filter((c) => c.title.toLowerCase().includes("exit"));
      if (exitOnly.length > 0) {
        filtered = exitOnly;
      }
    }

    const seenKeys = new Set<string>();
    const result: { title: string; slug: string; id: string; label: string; cleanTitle: string }[] = [];

    for (const c of filtered) {
      const label = formatCourseToggleLabel(c.title);
      const cleanTitle = formatCourseDropdownName(c.title) || c.title;
      const key = String(c.id || c.slug || c.title || "").trim().toLowerCase();
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      result.push({ ...c, label, cleanTitle });
    }

    return result;
  }, [availableCourseOptions, courseSlug, courseName, searchParams]);

  const isCourseActive = (course: { id: string; title: string; slug: string }): boolean => {
    if (!selectedCourseValue || selectedCourseValue === "all" || selectedCourseValue === "All Courses") {
      return false;
    }
    const s = selectedCourseValue.toLowerCase().trim();
    const id = String(course.id || "").toLowerCase().trim();
    const t = String(course.title || "").toLowerCase().trim();
    const slug = String(course.slug || "").toLowerCase().trim();
    if (s === id || s === t || s === slug) return true;

    // Legacy fallback for old name-based URLs/state.
    const isAti = (v: string) => v.includes("ati") || v.includes("a-t");
    const isHesi = (v: string) => v.includes("hesi") || v.includes("h-s");
    const isExamplify = (v: string) => v.includes("exemplify") || v.includes("examplify") || v.includes("rhem");
    const isKaplan = (v: string) => v.includes("kaplan") || v.includes("kap-lan");
    const isGeneral = (v: string) => v.includes("general");

    if (isAti(s) && isAti(t) && !s.includes("exit") && !t.includes("exit")) return true;
    if (isHesi(s) && isHesi(t) && !s.includes("exit") && !t.includes("exit")) return true;
    if (isExamplify(s) && isExamplify(t) && !s.includes("exit") && !t.includes("exit")) return true;
    if (isKaplan(s) && isKaplan(t)) return true;
    if (isGeneral(s) && isGeneral(t)) return true;

    return false;
  };

  const handleCourseChange = async (selectedTitle: string) => {
    // 1. If selecting "All Courses" or "all":
    if (!selectedTitle || selectedTitle === "all" || selectedTitle === "All Courses") {
      applyCourse("all");
      return;
    }

    const toSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

    // Resolve by stable ID/slug/title
    const needle = selectedTitle.trim().toLowerCase();
    const found = availableCourseOptions.find(
      (c) =>
        String(c.id).toLowerCase() === needle ||
        c.title.toLowerCase() === needle ||
        c.slug.toLowerCase() === needle
    );
    const selectedCourseName = found?.title || selectedTitle;

    // Keep the stable backend course ID in state/URL whenever the data provides one.
    // Names are display-only because the backend can rename courses at any time.
    const stableSelection = found?.id && isBackendGuid(found.id) ? String(found.id) : selectedCourseName;

    // 2. If on a merged or combined subject (exams from all courses are loaded in memory),
    // filter in-place immediately without navigating away!
    if (isMerged || isCombined) {
      applyCourse(stableSelection);
      return;
    }

    // 3. If on a single course and selecting current course:
    if (found?.id && String(found.id) === String(courseId)) {
      applyCourse(stableSelection);
      return;
    }
    if (courseName && courseName.toLowerCase() === selectedCourseName.toLowerCase()) {
      applyCourse(selectedCourseName);
      return;
    }

    const normalizeForCourseMatch = (s?: string) =>
      (s || "")
        .toLowerCase()
        .replace(/\b(rn|lpn|exams?)\b/gi, "")
        .replace(/[^a-z0-9]/g, "");

    const targetClean = normalizeForCourseMatch(dynamicSubjectName || subjectName || currentSubjectTitle);

    const isAti = (v: string) => v.includes("ati") || v.includes("a-t");
    const isHesi = (v: string) => v.includes("hesi") || v.includes("h-s");
    const isExamplify = (v: string) => v.includes("exemplify") || v.includes("examplify") || v.includes("rhem");
    const isKaplan = (v: string) => v.includes("kaplan") || v.includes("kap-lan");
    const isGeneral = (v: string) => v.includes("general");

    // Check dashboardCourses in-memory
    const foundCourse = dashboardCourses?.find(
      (c) =>
        c.title.toLowerCase() === selectedTitle.toLowerCase() ||
        (found && (c.guidId === found.id || String(c.id) === found.id)) ||
        (isAti(selectedTitle.toLowerCase()) && isAti(c.title.toLowerCase()) && !c.title.toLowerCase().includes("exit")) ||
        (isHesi(selectedTitle.toLowerCase()) && isHesi(c.title.toLowerCase()) && !c.title.toLowerCase().includes("exit")) ||
        (isExamplify(selectedTitle.toLowerCase()) && isExamplify(c.title.toLowerCase()) && !c.title.toLowerCase().includes("exit")) ||
        (isKaplan(selectedTitle.toLowerCase()) && isKaplan(c.title.toLowerCase())) ||
        (isGeneral(selectedTitle.toLowerCase()) && isGeneral(c.title.toLowerCase()))
    );

    if (foundCourse && Array.isArray(foundCourse.subCategories)) {
      const matchingSub = foundCourse.subCategories.find((sc) => {
        const scClean = normalizeForCourseMatch(sc.title);
        return (
          scClean === targetClean ||
          scClean.includes(targetClean) ||
          targetClean.includes(scClean) ||
          (scClean.includes("pediatric") && targetClean.includes("pediatric")) ||
          (scClean.includes("maternal") && targetClean.includes("maternal")) ||
          (scClean.includes("mental") && targetClean.includes("mental")) ||
          (scClean.includes("surg") && targetClean.includes("surg")) ||
          (scClean.includes("pharm") && targetClean.includes("pharm")) ||
          (scClean.includes("fund") && targetClean.includes("fund")) ||
          (scClean.includes("lead") && targetClean.includes("lead")) ||
          (scClean.includes("comm") && targetClean.includes("comm"))
        );
      });

      if (matchingSub) {
        const cSlug = (foundCourse as any).slug || toSlug(foundCourse.title);
        const cId = foundCourse.guidId || String(foundCourse.id);
        const subId = (matchingSub as any).guidId || String(matchingSub.id);
        router.push(
          `/dashboards/${panelSlug}/exams/${cSlug}/${cId}/exams/${subId}?subjectName=${encodeURIComponent(
            matchingSub.title
          )}`
        );
        return;
      }
    }

    // Fallback: fetch subjects for this course from API to find matching subject
    const lookupId = foundCourse?.guidId || String(foundCourse?.id || "") || found?.id;
    if (lookupId) {
      try {
        const res = await fetch(`/api/exams/${panelSlug}/subjects/${lookupId}`, {
          headers: { ...renderSystemSessionHeaders() },
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          const subs: any[] = Array.isArray(data?.subjects) ? data.subjects : [];
          const matched = subs.find((s) => {
            const sClean = normalizeForCourseMatch(s.name || s.title);
            return (
              sClean === targetClean ||
              sClean.includes(targetClean) ||
              targetClean.includes(sClean) ||
              (sClean.includes("pediatric") && targetClean.includes("pediatric")) ||
              (sClean.includes("maternal") && targetClean.includes("maternal")) ||
              (sClean.includes("mental") && targetClean.includes("mental")) ||
              (sClean.includes("surg") && targetClean.includes("surg")) ||
              (sClean.includes("pharm") && targetClean.includes("pharm")) ||
              (sClean.includes("fund") && targetClean.includes("fund")) ||
              (sClean.includes("lead") && targetClean.includes("lead")) ||
              (sClean.includes("comm") && targetClean.includes("comm"))
            );
          });
          if (matched) {
            const subId = matched.guidId || String(matched.id);
            const cSlug = (foundCourse as any)?.slug || found?.slug || toSlug(selectedTitle);
            router.push(
              `/dashboards/${panelSlug}/exams/${cSlug}/${lookupId}/exams/${subId}?subjectName=${encodeURIComponent(
                matched.name || matched.title
              )}`
            );
            return;
          }
        }
      } catch (e) {
        console.warn("[SubjectExamsHierarchyPage] Fallback subject lookup error:", e);
      }
    }

    // If matching subject doesn't exist under that course, filter in-place so user is never redirected away
    applyCourse(stableSelection);
  };
  handleCourseChangeRef.current = handleCourseChange;

  // Synchronize dynamically resolved subject courses, schools, years, and seasons with the global Navbar dropdowns
  useEffect(() => {
    if (typeof window !== "undefined" && availableCourseOptions.length > 0) {
      window.dispatchEvent(
        new CustomEvent("pubnurse-available-courses-update", {
          detail: { courses: availableCourseOptions.map((c) => c.title) },
        })
      );
    }
  }, [availableCourseOptions]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("pubnurse-available-schools-update", {
          detail: { schools: availableSchools },
        })
      );
    }
  }, [availableSchools]);

  useEffect(() => {
    if (typeof window !== "undefined" && availableYears.length > 0) {
      window.dispatchEvent(
        new CustomEvent("pubnurse-available-years-update", {
          detail: { years: availableYears },
        })
      );
    }
  }, [availableYears]);

  useEffect(() => {
    if (typeof window !== "undefined" && availableSeasons.length > 0) {
      window.dispatchEvent(
        new CustomEvent("pubnurse-available-seasons-update", {
          detail: { seasons: availableSeasons },
        })
      );
    }
  }, [availableSeasons]);

  // Answer on-demand requests from Navbar when it mounts or re-renders
  useEffect(() => {
    const handleRequest = () => {
      if (typeof window !== "undefined") {
        if (availableCourseOptions.length > 0) {
          window.dispatchEvent(
            new CustomEvent("pubnurse-available-courses-update", {
              detail: { courses: availableCourseOptions.map((c) => c.title) },
            })
          );
        }
        window.dispatchEvent(
          new CustomEvent("pubnurse-available-schools-update", {
            detail: { schools: availableSchools },
          })
        );
        if (availableYears.length > 0) {
          window.dispatchEvent(
            new CustomEvent("pubnurse-available-years-update", {
              detail: { years: availableYears },
            })
          );
        }
        if (availableSeasons.length > 0) {
          window.dispatchEvent(
            new CustomEvent("pubnurse-available-seasons-update", {
              detail: { seasons: availableSeasons },
            })
          );
        }
      }
    };
    window.addEventListener("pubnurse-request-available-schools", handleRequest);
    return () => {
      window.removeEventListener("pubnurse-request-available-schools", handleRequest);
    };
  }, [availableSchools, availableYears, availableSeasons, availableCourseOptions]);

  // Auto-reset school filter to 'all' if the selected school doesn't exist under this subject's exams
  useEffect(() => {
    if (
      selectedSchool !== "all" &&
      availableSchools.length > 0 &&
      !availableSchools.includes(selectedSchool)
    ) {
      setSelectedSchool("all");
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("pubnurse-school-change", { detail: { school: "all" } })
        );
        const currentUrl = new URL(window.location.href);
        currentUrl.searchParams.delete("school");
        window.history.replaceState({}, "", currentUrl.toString());
      }
    }
  }, [availableSchools, selectedSchool]);

  // Filtered exams
  const getExamCourseClassification = useCallback((
    examTitle: string,
    examCourse: string
  ): "ati" | "hesi" | "examplify" | "general" | "kaplan" | "unknown" => {
    const t = (examTitle || "").toLowerCase();
    const c = (examCourse || "").toLowerCase();

    // 1. Explicit indicators (most specific first!)
    // If title or course has "examplify", "exemplify", or "rhem", it is definitively Examplify!
    if (
      t.includes("examplify") ||
      t.includes("exemplify") ||
      t.includes("rhem") ||
      c.includes("examplify") ||
      c.includes("exemplify") ||
      c.includes("rhem")
    ) {
      return "examplify";
    }

    // If title or course has "hesi" or "h-s", it is definitively HESI!
    if (t.includes("hesi") || /\bh-s\b/i.test(t) || c.includes("hesi") || /\bh-s\b/i.test(c)) {
      return "hesi";
    }

    // If title or course has "kaplan" or "kap-lan", it is definitively Kaplan!
    if (t.includes("kaplan") || t.includes("kap-lan") || c.includes("kaplan") || c.includes("kap-lan")) {
      return "kaplan";
    }

    // If title or course has "general", it is General!
    if (t.includes("general") || c.includes("general")) {
      return "general";
    }

    // If title or course has "ati" or "a-t", or course is ATI Exam-RN/LPN, it is ATI!
    if (t.includes("ati") || /\ba-t\b/i.test(t) || c.includes("ati") || /\ba-t\b/i.test(c)) {
      return "ati";
    }

    return "unknown";
  }, []);

  const resolveExamCourseTag = useCallback(
    (exam: StrataItem): { label: string; styleClass: string } | null => {
      const subId = String((exam as { subjectGuidId?: string; subjectId?: string | number }).subjectGuidId || (exam as { subjectId?: string | number }).subjectId || "");
      const rawCourse =
        (exam as ExamWithParentNames).courseName ||
        getCourseTitleForSubId(subId) ||
        (!isMerged && !isCombined ? courseName : "") ||
        "";

      const classification = getExamCourseClassification(exam.title || "", rawCourse);
      const isExitItem = /exit/i.test(`${rawCourse} ${exam.title || ""}`);

      if (classification === "ati") {
        return { label: isExitItem ? "ATI Exit" : "ATI", styleClass: COURSE_TAG_STYLES.ati };
      }
      if (classification === "hesi") {
        return { label: isExitItem ? "HESI Exit" : "HESI", styleClass: COURSE_TAG_STYLES.hesi };
      }
      if (classification === "kaplan") {
        return { label: "KAP-LAN", styleClass: COURSE_TAG_STYLES.kaplan };
      }
      if (classification === "examplify") {
        return { label: isExitItem ? "Examplify Exit" : "Examplify", styleClass: COURSE_TAG_STYLES.examplify };
      }
      if (classification === "general") {
        return { label: "General", styleClass: COURSE_TAG_STYLES.general };
      }

      if (rawCourse && !/^(?:rn nursing exams|lpn nursing exams|all nursing subjects)$/i.test(rawCourse.trim())) {
        const label = formatCourseToggleLabel(rawCourse);
        if (label) {
          return { label, styleClass: COURSE_TAG_STYLES.unknown };
        }
      }
      return null;
    },
    [getCourseTitleForSubId, getExamCourseClassification, isMerged, isCombined, courseName]
  );

  const getTargetCourseType = useCallback((
    target: string
  ): "all" | "ati" | "hesi" | "examplify" | "general" | "kaplan" | "other" => {
    const lower = (target || "").toLowerCase().trim();
    if (!lower || lower === "all" || lower === "all courses" || lower === "course") return "all";
    if (lower.includes("ati") || /\ba-t\b/i.test(lower)) return "ati";
    if (lower.includes("hesi") || /\bh-s\b/i.test(lower)) return "hesi";
    if (lower.includes("exemplify") || lower.includes("examplify") || lower.includes("rhem")) return "examplify";
    if (lower.includes("general")) return "general";
    if (lower.includes("kaplan") || lower.includes("kap-lan")) return "kaplan";
    return "other";
  }, []);

  const filteredExams = useMemo(() => {
    return exams.filter((exam) => {
      const yrNum = extractExamYear(exam.title, currentSubjectTitle, exam.year);
      const examYr = yrNum ? String(yrNum) : "";
      const examSeason = resolveExamSeason(exam.season, exam.title, exam.description) || exam.season;
      const examSchool = resolveExamSchool({
        ...(exam as ExamWithParentNames),
        courseName: (exam as ExamWithParentNames).courseName || dynamicCourseName || courseSlug,
      });
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchTitle = exam.title?.toLowerCase().includes(q);
        const matchYear = examYr ? examYr.includes(q) : false;
        const matchSeason = examSeason ? examSeason.toLowerCase().includes(q) : false;
        const matchSchool = examSchool ? examSchool.toLowerCase().includes(q) : false;
        const resolvedCourseLabel = resolveExamCourseTag(exam)?.label.toLowerCase() || "";
        const rawCourseStr = String(
          (exam as ExamWithParentNames).courseName ||
            getCourseTitleForSubId(String((exam as { subjectGuidId?: string; subjectId?: string | number }).subjectGuidId || (exam as { subjectId?: string | number }).subjectId || "")) ||
            ""
        ).toLowerCase();
        const matchCourse = resolvedCourseLabel.includes(q) || rawCourseStr.includes(q);
        if (!matchTitle && !matchYear && !matchSeason && !matchSchool && !matchCourse) return false;
      }
      if (selectedYear !== "all") {
        if (examYr !== selectedYear) return false;
      }
      if (selectedSeason !== "all") {
        if (!examSeason || examSeason.toLowerCase() !== selectedSeason.toLowerCase()) return false;
      }
      if (selectedSchool !== "all") {
        if (!examSchool || examSchool.toLowerCase() !== selectedSchool.toLowerCase()) return false;
      }

      // Programme filter check
      if (
        selectedProgramFilter &&
        selectedProgramFilter !== "all" &&
        selectedProgramFilter !== "All Programmes" &&
        selectedProgramFilter !== "Programme"
      ) {
        const progLower = selectedProgramFilter.toLowerCase();
        const examProg = String((exam as any).programName || "").toLowerCase();
        const examCourse = String(
          (exam as ExamWithParentNames).courseName ||
            getCourseTitleForSubId(String((exam as any).subjectGuidId || (exam as any).subjectId || "")) ||
            ""
        ).toLowerCase();
        const examTitle = String(exam.title || "").toLowerCase();
        const combined = `${examProg} ${examCourse} ${examTitle}`;

        const isExitTarget = /exit/i.test(progLower);
        const isLpnTarget = /lpn|pn\b/i.test(progLower);
        const isRnTarget = /\brn\b/i.test(progLower) && !isLpnTarget;

        const examIsExit = /exit/i.test(combined);
        const examIsLpn = /lpn|pn\b/i.test(combined);
        const examIsRn = /\brn\b/i.test(combined) && !examIsLpn;

        if (isExitTarget) {
          if (!examIsExit) return false;
          if (isLpnTarget && !examIsLpn) return false;
          if (isRnTarget && !examIsRn) return false;
        } else {
          if (isLpnTarget && !examIsLpn) return false;
          if (isRnTarget && !examIsRn) return false;
        }
      }

      // Course filter check (supports renamed/custom backend course names, including exits)
      if (selectedCourseValue && selectedCourseValue !== "all") {
        const examCourseId = String((exam as any).courseGuidId || (exam as any).courseId || "").trim();
        const examCourseName =
          (exam as ExamWithParentNames).courseName ||
          getCourseTitleForSubId(String((exam as any).subjectGuidId || (exam as any).subjectId || "")) ||
          "";
        const examTitle = exam.title || "";
        const selectedRaw = String(selectedCourseValue || "").trim();
        const selectedId = String(selectedCourseOption?.id || "").trim();
        const selectedName = String(selectedCourseOption?.title || selectedRaw).trim();
        const selectedSlug = String(selectedCourseOption?.slug || "").trim().toLowerCase();
        const selectedTypeSource = selectedCourseOption?.title || (!/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(selectedRaw) ? selectedRaw : "");
        const targetType = getTargetCourseType(selectedTypeSource);
        const isKnownFamily = targetType === "ati" || targetType === "hesi" || targetType === "examplify" || targetType === "general" || targetType === "kaplan";

        const normalizeName = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const namesMatch = (a: string, b: string) => {
          const na = normalizeName(a);
          const nb = normalizeName(b);
          if (!na || !nb) return false;
          return na === nb || na.includes(nb) || nb.includes(na);
        };

        const examCourseSlug = (examCourseName || "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "");
        const examClassification = getExamCourseClassification(examTitle, examCourseName);
        const isSelectedOpaqueId = !selectedCourseOption && isBackendGuid(selectedRaw);

        // 1) Exact course ID match ONLY when both sides are real backend GUIDs.
        // A slug like "ati-exams-rn" is NOT a course ID; treating it as one caused
        // every exam to be filtered out on merged subject pages (GUID !== slug).
        if (isBackendGuid(selectedId) && isBackendGuid(examCourseId)) {
          if (examCourseId.toLowerCase() !== selectedId.toLowerCase()) return false;
        } else if (isBackendGuid(examCourseId) && isBackendGuid(selectedRaw) && examCourseId.toLowerCase() === selectedRaw.toLowerCase()) {
          // exact raw GUID match
        } else if (isBackendGuid(examCourseId) && isSelectedOpaqueId && examCourseId.toLowerCase() !== selectedRaw.toLowerCase()) {
          return false;
        } else if (isSelectedOpaqueId && !examCourseId) {
          // Unresolved course ID with no exam course ID to compare against: keep (avoid false empty state)
        } else {
          // 2) Known course families (ATI/HESI/Examplify/General/Kaplan) use type matching
          if (isKnownFamily) {
            if (examClassification !== "unknown") {
              if (examClassification !== targetType) return false;
            } else if (examCourseName) {
              // Unknown classification but we do have a course name: require a name/slug signal
              const hasNameSignal = namesMatch(examCourseName, selectedName) || (selectedSlug && examCourseSlug && (examCourseSlug === selectedSlug || examCourseSlug.includes(selectedSlug) || selectedSlug.includes(examCourseSlug)));
              if (!hasNameSignal) return false;
            }
            // If classification is unknown and no course name/id is available, keep the exam (cannot prove mismatch)
          } else if (examCourseName) {
            // 3) Custom/backend-named courses (e.g. "Murkomen", "Regular RN Exams", exits with custom names)
            // Match by actual backend course name/slug identity, not keyword buckets.
            const matchedByName = namesMatch(examCourseName, selectedName);
            const matchedBySlug = !!(selectedSlug && examCourseSlug && (examCourseSlug === selectedSlug || examCourseSlug.includes(selectedSlug) || selectedSlug.includes(examCourseSlug)));
            if (!matchedByName && !matchedBySlug) return false;
          }
          // 4) No exam course id/name available -> keep (avoid false "No exams match your filters")
        }
      }

      return true;
    }).sort((a, b) => {
      const yrB = extractExamYear(b.title, currentSubjectTitle, b.year, b.createdAt) ?? 0;
      const yrA = extractExamYear(a.title, currentSubjectTitle, a.year, a.createdAt) ?? 0;
      if (yrB !== yrA) return yrB - yrA;

      const timeB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      const timeA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      if (timeB !== timeA) return timeB - timeA;

      return (Number(b.id) || 0) - (Number(a.id) || 0);
    });
  }, [
    exams,
    searchQuery,
    selectedProgramFilter,
    selectedCourseFilter,
    selectedCourseValue,
    selectedCourseOption,
    selectedYear,
    selectedSeason,
    selectedSchool,
    currentSubjectTitle,
    dynamicCourseName,
    courseSlug,
    getCourseTitleForSubId,
    resolveExamCourseTag,
    getExamCourseClassification,
    getTargetCourseType,
  ]);
  const [isNoMatchesModalOpen, setIsNoMatchesModalOpen] = useState(false);

const hasActiveFilters =
  searchQuery.trim() !== "" ||
  selectedCourseFilter !== "all" ||
  selectedSchool !== "all" ||
  selectedYear !== "all" ||
  selectedSeason !== "all" ||
  selectedProgramFilter !== "all";

const handleResetAllFilters = useCallback(() => {
  setSearchQuery("");
  applyCourse("all");
  applySchool("all");
  applyYear("all");
  applySeason("all");
  applyProgram("all");
  setCurrentPage(1);
  setIsNoMatchesModalOpen(false);
}, []);

useEffect(() => {
  if (status === "ready" && exams.length > 0 && hasActiveFilters && filteredExams.length === 0) {
    setIsNoMatchesModalOpen(true);
  } else if (filteredExams.length > 0 || !hasActiveFilters) {
    setIsNoMatchesModalOpen(false);
  }
}, [status, exams.length, hasActiveFilters, filteredExams.length]);

  const [perPage, setPerPage] = useState<number>(100);

  // Reset pagination to page 1 on filter or search change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    selectedProgramFilter,
    selectedCourseFilter,
    selectedCourseValue,
    selectedYear,
    selectedSeason,
    selectedSchool,
    perPage,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredExams.length / perPage));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const paginatedExams = useMemo(() => {
    const start = (safePage - 1) * perPage;
    return filteredExams.slice(start, start + perPage);
  }, [filteredExams, safePage, perPage]);

  const startIndex = (safePage - 1) * perPage;
  const endIndex = Math.min(filteredExams.length, startIndex + perPage);

  const getVisiblePages = (current: number, total: number, windowSize = 2) => {
    const pages: (number | "ellipsis")[] = [];
    const start = Math.max(2, current - windowSize);
    const end = Math.min(total - 1, current + windowSize);

    pages.push(1);
    if (start > 2) pages.push("ellipsis");
    for (let i = start; i <= end; i++) pages.push(i);
    if (end < total - 1) pages.push("ellipsis");
    if (total > 1) pages.push(total);

    return pages;
  };

  const handlePageChange = (newPage: number) => {
    setCurrentPage(newPage);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div
      className="flex-1 flex flex-col pt-14 pb-8 md:pb-12 transition-all duration-300 ease-in-out overflow-x-hidden"
      style={{
        marginLeft: leftWidth,
        backgroundColor: "var(--content-bg)",
        color: "var(--text-color)",
      }}
    >
      <div className="p-3 md:p-5 lg:p-6 space-y-3.5 sm:space-y-4 w-full max-w-7xl mx-auto flex-1 flex flex-col">
        {/* Top Breadcrumb & Action Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 pb-1">
          <div className="flex items-center gap-1.5 sm:gap-2 text-sm sm:text-base text-slate-600 dark:text-white/70 min-w-0 max-w-full overflow-hidden whitespace-nowrap">
            <Link
              href={isCombined ? "/subjects" : `/dashboards/${panelSlug}`}
              className="hover:text-slate-950 dark:hover:text-white transition-colors font-medium shrink-0"
            >
              {isCombined ? "All Nursing" : panelLabel}
            </Link>
            <span className="text-slate-400 dark:text-white/40 font-normal shrink-0">/</span>
            <Link
              href={backHref}
              className="hover:text-slate-950 dark:hover:text-white transition-colors font-medium shrink-0 max-w-[130px] sm:max-w-none truncate"
              title={courseName}
            >
              {courseName}
            </Link>
            <span className="text-slate-400 dark:text-white/40 font-normal shrink-0">/</span>
            <span
              className="text-slate-950 dark:text-white font-semibold truncate min-w-0"
              title={currentSubjectTitle}
            >
              {currentSubjectTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1E293B] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors shadow-2xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Back to</span> {courseName}
            </Link>
          </div>
        </div>

        {/* Filter Toolbar (Pill style matching subjects catalog) */}
        <div className="flex items-center gap-2 flex-wrap mb-2">
          {/* Programme Filter */}
          <div className="relative inline-flex items-center">
            <GraduationCap className="w-3.5 h-3.5 absolute left-2.5 text-slate-400 pointer-events-none" />
            <select
              value={selectedProgramValue}
              onChange={(e) => handleProgramChange(e.target.value)}
              className="pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer appearance-none focus:outline-none max-w-[140px] sm:max-w-[160px] truncate shadow-2xs"
              title="Programme"
            >
              <option value="all">Programme</option>
              {availableProgramOptions.map((prog) => (
                <option key={prog} value={prog}>
                  {prog}
                </option>
              ))}
            </select>
          </div>

          {/* Course Toggle Buttons */}
          {courseToggles.length > 0 && (
            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 shadow-2xs gap-0.5">
              {(isMerged || isCombined || selectedCourseValue === "all") && (
                <button
                  type="button"
                  onClick={() => handleCourseChange("all")}
                  className={`px-2 sm:px-3 py-0.5 sm:py-1 rounded-lg text-[10px] min-[360px]:text-[10.5px] sm:text-xs font-semibold transition-all cursor-pointer ${
                    selectedCourseValue === "all"
                      ? "bg-white dark:bg-[#1E293B] text-teal-700 dark:text-[#2FD9C4] font-bold shadow-xs border border-slate-200/80 dark:border-slate-700"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                  title="Show exams from all courses"
                >
                  All
                </button>
              )}
              {courseToggles.map((c) => {
                const isSelected = isCourseActive(c);
                return (
                  <button
                    key={c.id || c.title}
                    type="button"
                    onClick={() => handleCourseChange(c.id || c.title)}
                    className={`px-2 sm:px-3 py-0.5 sm:py-1 rounded-lg text-[10px] min-[360px]:text-[10.5px] sm:text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? "bg-white dark:bg-[#1E293B] text-teal-700 dark:text-[#2FD9C4] font-bold shadow-xs border border-slate-200/80 dark:border-slate-700"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                    title={c.cleanTitle || formatCourseDropdownName(c.title) || c.title}
                  >
                    {c.cleanTitle || c.title}
                  </button>
                );
              })}
            </div>
          )}

          {/* School Filter */}
          {availableSchools.length > 0 && (
            <div className="relative inline-flex items-center">
              <School className="w-3.5 h-3.5 absolute left-2.5 text-slate-400 pointer-events-none" />
              <select
                value={selectedSchool}
                onChange={(e) => applySchool(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer appearance-none focus:outline-none max-w-[160px] truncate shadow-2xs"
              >
                <option value="all">All Schools</option>
                {availableSchools.map((sch) => (
                  <option key={sch} value={sch}>{sch}</option>
                ))}
              </select>
            </div>
          )}

          {/* Year Filter */}
          {availableYears.length > 0 && (
            <div className="relative inline-flex items-center">
              <Calendar className="w-3.5 h-3.5 absolute left-2.5 text-slate-400 pointer-events-none" />
              <select
                value={selectedYear}
                onChange={(e) => applyYear(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer appearance-none focus:outline-none shadow-2xs"
              >
                <option value="all">All Years</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>
            </div>
          )}

          {/* Season Filter */}
          {!hideSeason && availableSeasons.length > 0 && (
            <div className="relative inline-flex items-center">
              <Sun className="w-3.5 h-3.5 absolute left-2.5 text-slate-400 pointer-events-none" />
              <select
                value={selectedSeason}
                onChange={(e) => applySeason(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer appearance-none focus:outline-none shadow-2xs"
              >
                <option value="all">All Seasons</option>
                {availableSeasons.map((sn) => (
                  <option key={sn} value={sn}>{sn}</option>
                ))}
              </select>
            </div>
          )}

          {/* Reset Filters */}
          {(selectedYear !== "all" ||
            selectedSeason !== "all" ||
            selectedSchool !== "all" ||
            (selectedProgramFilter && selectedProgramFilter !== "all" && selectedProgramFilter !== "Programme") ||
            (selectedCourseFilter && selectedCourseFilter !== "all" && selectedCourseFilter !== "All Courses") ||
            searchQuery) && (
            <button
              type="button"
              onClick={() => {
                applyYear("all");
                applySeason("all");
                applySchool("all");
                applyProgram("all");
                applyCourse("all");
                setSearchQuery("");
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50/80 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-900/50 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Exam Cards */}
        {status === "loading" || status === "idle" ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[var(--card-bg,#15273e)] px-5 py-12 space-y-3 shadow-md">
            <Loader2 className="w-6 h-6 text-teal-600 dark:text-[#2FD9C4] animate-spin" />
            <p className="text-sm text-slate-600 dark:text-white/50 font-medium">Loading exams…</p>
          </div>
        ) : status === "error" ? (
          <div className="rounded-2xl border border-red-400/40 bg-red-50 dark:bg-red-950/20 px-5 py-10 text-center space-y-3">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              Couldn&rsquo;t load exams right now.
            </p>
            <button
              type="button"
              onClick={() => {
                subjectExamsHierarchyClientCache.delete(cacheKey);
                setStatus("loading");
                setReloadTrigger((v) => v + 1);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors cursor-pointer shadow-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : filteredExams.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[var(--card-bg,#15273e)] px-5 py-10 text-center shadow-md space-y-3">
            <FileQuestion className="w-10 h-10 text-slate-400 dark:text-white/30 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-white/60">
              {exams.length === 0 ? "No exams available yet — check back soon." : "No exams match your filters."}
            </p>
            {exams.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  applyYear("all");
                  applySeason("all");
                  applySchool("all");
                  applyProgram("all");
                  applyCourse("all");
                  setSearchQuery("");
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold text-teal-700 dark:text-[#2FD9C4] bg-teal-50 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/40 border border-teal-200 dark:border-teal-800 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Clear All Filters</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Pagination summary row & Per Page selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-600 dark:text-white/60">
              <div>
                Showing <span className="font-bold text-slate-900 dark:text-white">{startIndex + 1}</span>–<span className="font-bold text-slate-900 dark:text-white">{endIndex}</span> of <span className="font-bold text-slate-900 dark:text-white">{filteredExams.length}</span> exams
              </div>

              <div className="flex items-center gap-2">
                <span className="font-medium">Per page:</span>
                <select
                  value={perPage}
                  onChange={(e) => {
                    setPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 text-slate-900 dark:text-white font-medium text-xs outline-none focus:border-blue-500 cursor-pointer"
                >
                  <option value={50} className="dark:bg-[#15273e]">50</option>
                  <option value={100} className="dark:bg-[#15273e]">100</option>
                  <option value={200} className="dark:bg-[#15273e]">200</option>
                  <option value={500} className="dark:bg-[#15273e]">All</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5">
              {paginatedExams.map((exam) => {
                const examId = exam.guidId ?? String(exam.id);
                const hasFreeAccess = exam.accessType === "Free";
                const allowedModes = exam.modes || ["Practice", "Review", "Exam"];

                const examIdStr = String(exam.id ?? "");
                const examGuid = exam.guidId ? String(exam.guidId) : "";
                const examTitleKey = exam.title ? exam.title.trim().toLowerCase() : "";

                const nominalMatch = nominalExams.find(
                  (ne) =>
                    (examGuid && (ne.guidId === examGuid || String(ne.id) === examGuid)) ||
                    (examIdStr && (String(ne.id) === examIdStr || ne.guidId === examIdStr)) ||
                    (examTitleKey && ne.title && ne.title.trim().toLowerCase() === examTitleKey)
                );

                const actions = exam.examActions?.length
                  ? exam.examActions
                  : (nominalMatch?.examActions ?? []);
                const hasCompletedAction = actions.some((a) => a.status === "Completed" || a.status === "Finished");
                const hasResultCompleted =
                  (examGuid ? completedExamIds.has(examGuid) : false) ||
                  (examIdStr ? completedExamIds.has(examIdStr) : false) ||
                  (examId ? completedExamIds.has(String(examId)) : false) ||
                  exam.status === "Completed";
                const isCompleted = hasCompletedAction || hasResultCompleted;
                const showNew = isNewExam(exam.createdAt);

                const matchingSub = matchingDashboardCourse?.subCategories?.find(
                  (sc) =>
                    sc.id === examGuid ||
                    sc.id === examIdStr ||
                    sc.id === examId ||
                    cleanSubjectStr(sc.title) === cleanSubjectStr(exam.title)
                );
                const resolvedQCount =
                  typeof exam.questionsCount === "number"
                    ? exam.questionsCount
                    : typeof (exam as any).questionCount === "number"
                      ? (exam as any).questionCount
                      : matchingSub?.questionCount !== undefined && matchingSub.questionCount !== null
                        ? matchingSub.questionCount
                        : extractExamQuestionCount(exam);

                const examYr = extractExamYear(exam.title, currentSubjectTitle, exam.year);
                const resolvedSeason = resolveExamSeason(exam.season, exam.title, exam.description) || exam.season;
                const courseTag = resolveExamCourseTag(exam);

                return (
                  <div
                    key={examId}
                    className="group relative overflow-hidden rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200/80 dark:border-slate-800 hover:border-teal-500/60 hover:shadow-md flex flex-col justify-between p-3 sm:p-3.5 transition-all duration-200 shadow-2xs text-left"
                  >
                    {showNew && (
                      <div className="absolute top-0 right-0 w-16 h-16 pointer-events-none overflow-hidden z-10">
                        <div className="absolute transform rotate-45 bg-blue-600 dark:bg-blue-500 text-white font-extrabold text-[8px] sm:text-[9px] uppercase tracking-wider py-0.5 right-[-34px] top-[14px] w-[110px] text-center shadow-xs">
                          NEW
                        </div>
                      </div>
                    )}

                    {/* Top Badges */}
                    <div className={`flex items-center justify-between gap-1.5 mb-1.5 ${showNew ? "pr-8" : ""}`}>
                      <div className="flex items-center gap-1 min-w-0 flex-wrap">
                        {(resolvedSeason || examYr || !courseTag) && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60 truncate">
                            {resolvedSeason ? `${resolvedSeason} ` : ""}{examYr ? `${examYr}` : courseName}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0 ml-auto">
                        {courseTag && (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${courseTag.styleClass}`}
                          >
                            {courseTag.label}
                          </span>
                        )}
                        {isCombined && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                              /lpn|pn\b/i.test((exam as any).programName || (exam as ExamWithParentNames).courseName || exam.title || "")
                                ? "bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-sky-300"
                                : "bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300"
                            }`}
                          >
                            {/lpn|pn\b/i.test((exam as any).programName || (exam as ExamWithParentNames).courseName || exam.title || "") ? "LPN" : "RN"}
                          </span>
                        )}
                        {isCompleted ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                            <Check className="w-2.5 h-2.5" />
                            Done
                          </span>
                        ) : hasFreeAccess ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/60">
                            Free
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Card Title */}
                    <div className="my-auto py-1">
                      <h3 className="font-semibold sm:font-bold text-xs sm:text-sm text-navy dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors line-clamp-2 leading-snug">
                        {(exam.title || "").replace(/rhenis\s*/gi, "").trim()}
                      </h3>
                    </div>

                    {/* Bottom Row */}
                    <div className="w-full pt-2 mt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80 gap-2">
                      {/* Question Count Tag (Bottom Left) */}
                      <div className="flex items-center shrink-0">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60">
                          <FileQuestion className="w-2.5 h-2.5 text-teal-600 dark:text-[#2FD9C4]" />
                          <span>{resolvedQCount ?? 0} {resolvedQCount === 1 ? "Question" : "Questions"}</span>
                        </span>
                      </div>

                      {/* Action Buttons (Bottom Right) */}
                      <div className="flex items-center gap-1.5 ml-auto">
                        {allowedModes.includes("Practice") && (
                          <button
                            type="button"
                            onClick={() => startExam(exam, "Practice")}
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-teal-200/90 dark:border-teal-700/60 bg-teal-50/80 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 hover:border-teal-300 shadow-2xs transition-all cursor-pointer"
                            title="Tutor Mode (Immediate Feedback & Rationales)"
                          >
                            Tutor
                          </button>
                        )}
                        {allowedModes.includes("Exam") && (
                          <button
                            type="button"
                            onClick={() => startExam(exam, "Exam")}
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-blue-200/90 dark:border-blue-700/60 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 hover:border-blue-300 shadow-2xs transition-all cursor-pointer"
                            title="Exam Mode (Simulation)"
                          >
                            Exam
                          </button>
                        )}
                        {allowedModes.includes("Review") && (
                          <button
                            type="button"
                            onClick={() => startExam(exam, "Review")}
                            className="px-2 py-0.5 rounded-md text-[11px] font-semibold border border-purple-200/90 dark:border-purple-700/60 bg-purple-50/80 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-900/50 hover:border-purple-300 shadow-2xs transition-all cursor-pointer"
                            title="Review Mode (Study)"
                          >
                            Review
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-white/10">
                <div className="text-xs text-slate-600 dark:text-white/60">
                  Page <span className="font-bold text-slate-900 dark:text-white">{currentPage}</span> of <span className="font-bold text-slate-900 dark:text-white">{totalPages}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => handlePageChange(currentPage - 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 text-xs font-semibold text-slate-700 dark:text-white/80 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>

                  <div className="flex items-center gap-1">
                    {getVisiblePages(currentPage, totalPages).map((p, i) =>
                      p === "ellipsis" ? (
                        <span key={`ell-${i}`} className="px-2 text-xs text-slate-400 select-none">
                          …
                        </span>
                      ) : (
                        <button
                          key={p}
                          type="button"
                          onClick={() => handlePageChange(p)}
                          className={`min-w-8 h-8 px-2 rounded-lg text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-[0.96] ${p === currentPage
                            ? "border border-teal-500/80 dark:border-teal-400/60 bg-teal-500/25 dark:bg-teal-500/30 text-teal-800 dark:text-teal-300 shadow-2xs"
                            : "border border-slate-300/80 dark:border-white/15 bg-white/60 dark:bg-white/5 text-slate-700 dark:text-white/80 hover:bg-slate-100 dark:hover:bg-white/10"
                            }`}
                        >
                          {p}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => handlePageChange(currentPage + 1)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 text-xs font-semibold text-slate-700 dark:text-white/80 hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {accessModal}

      <NclexCustomTestPopup
        isOpen={isBuilderOpen}
        onClose={() => setIsBuilderOpen(false)}
        panelSlug={panelSlug}
        livePanelSlug={livePanelSlug}
        title={`${currentSubjectTitle.toUpperCase()} EXAM BUILDER`}
        builderMode="questions"
        customCourses={customCoursesForBuilder}
        examType={normalizedExamType}
        initialCategory="subject"
      />
      {isNoMatchesModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="no-exams-modal-title"
        >
          <div className="relative w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setIsNoMatchesModalOpen(false)}
              aria-label="Close popup"
              className="absolute right-3.5 top-3.5 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
            
            </button>

            

            <h3
              id="no-exams-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              No exams match your filters.
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Try adjusting your course, school, year, or season filters, or reset them below.
            </p>

            <button
              type="button"
              onClick={handleResetAllFilters}
             className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-500 opacity-50 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-green-600 active:scale-[0.99] cursor-pointer"
            >
              <span aria-hidden="true"></span>
              <span>Reset</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}