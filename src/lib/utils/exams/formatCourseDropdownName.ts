/**
 * Formats course dropdown display names directly from the backend course name
 * without hardcoded overrides or fallbacks.
 */

export function getCourseRank(courseName?: string | null): number {
  if (!courseName) return 999;
  const n = String(courseName).toLowerCase().replace(/rhenis\s*/gi, "").trim();

  // 1. ATI Exam-RN (starts!)
  if (/ati/i.test(n) && !/exit/i.test(n) && /\brn\b/i.test(n)) {
    return 1;
  }

  // 2. ATI Exam-LPN / ATI Exam-PN (followed by ATI Exam-LPN)
  if (/ati/i.test(n) && !/exit/i.test(n) && /(?:lpn|pn)\b/i.test(n)) {
    return 2;
  }

  // 3. HESI Exam RN (then HESI Exam RN)
  if ((/hesi/i.test(n) || /h-s/i.test(n)) && !/exit/i.test(n) && /\brn\b/i.test(n)) {
    return 3;
  }

  // 4. HESI EXAM PN / HESI Exam-LPN (then HESI EXAM PN)
  if ((/hesi/i.test(n) || /h-s/i.test(n)) && !/exit/i.test(n) && /(?:lpn|pn)\b/i.test(n)) {
    return 4;
  }

  // 5. ATI Exit Exams-RN
  if (/ati/i.test(n) && /exit/i.test(n) && /\brn\b/i.test(n)) {
    return 5;
  }

  // 6. ATI Exit Exams-LPN / PN
  if (/ati/i.test(n) && /exit/i.test(n) && /(?:lpn|pn)\b/i.test(n)) {
    return 6;
  }

  // 7. HESI Exit Exams-RN
  if ((/hesi/i.test(n) || /h-s/i.test(n)) && /exit/i.test(n) && /\brn\b/i.test(n)) {
    return 7;
  }

  // 8. HESI Exit Exams-PN / LPN
  if ((/hesi/i.test(n) || /h-s/i.test(n)) && /exit/i.test(n) && /(?:lpn|pn)\b/i.test(n)) {
    return 8;
  }

  // 9. Examplify Practice-RN
  if (/(?:examplify|exemplify)/i.test(n) && /\brn\b/i.test(n)) {
    return 9;
  }

  // 10. Examplify Practice-PN
  if (/(?:examplify|exemplify)/i.test(n) && /(?:lpn|pn)\b/i.test(n)) {
    return 10;
  }

  // 11. General Exams
  if (/general/i.test(n)) {
    return 11;
  }

  // 12. KAP-LAN Exams / Kaplan
  if (/kap-?lan/i.test(n)) {
    return 12;
  }

  // 13. Examplify Assessment / General Examplify
  if (/(?:examplify|exemplify)/i.test(n)) {
    return 13;
  }

  // 14. Comprehensive Exit Exams
  if (/exit/i.test(n)) {
    return 14;
  }

  return 20;
}

export function compareCourses(aName: string, bName: string): number {
  const dispA = formatCourseDropdownName(aName);
  const dispB = formatCourseDropdownName(bName);
  const rankA = getCourseRank(dispA);
  const rankB = getCourseRank(dispB);
  if (rankA !== rankB) return rankA - rankB;
  const isRnA = /\brn\b/i.test(dispA);
  const isRnB = /\brn\b/i.test(dispB);
  if (isRnA && !isRnB) return -1;
  if (!isRnA && isRnB) return 1;
  return dispA.localeCompare(dispB);
}

export function formatCourseDropdownName(rawName?: string | null): string {
  if (!rawName || typeof rawName !== "string") return "";
  return rawName.trim();
}

/**
 * Returns the backend course label for course toggle buttons
 * ("All" for the reset/all-courses control).
 */
export function formatCourseToggleLabel(rawName?: string | null): string {
  if (!rawName || typeof rawName !== "string") return "";
  const trimmed = rawName.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "all" || lower === "all courses" || lower === "course") return "All";
  return trimmed;
}

export default formatCourseDropdownName;
