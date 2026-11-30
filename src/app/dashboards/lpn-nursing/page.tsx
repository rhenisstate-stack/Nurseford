import { redirect } from "next/navigation";
import { CourseSubjectsPage } from "@/components/common/dashboards/subjects/CourseSubjectsPage";

export default async function LpnNursingHomePage({
  searchParams,
}: {
  searchParams?: Promise<{ course?: string; track?: string }>;
}) {
  const sp = searchParams ? await searchParams : undefined;
  const isExit = sp?.track === "exit";

  if (!isExit && !sp?.course) {
    redirect("/subjects?track=lpn");
  }

  const defaultSlug = isExit ? "exit-all-exams-lpn" : "ati-exams-lpn";
  const defaultId = isExit ? "all-exit" : "21";

  return (
    <CourseSubjectsPage
      panelSlug="lpn-nursing"
      courseSlug={sp?.course || defaultSlug}
      courseId={sp?.course ? "" : defaultId}
      livePanelSlug="lpn-nursing"
      showExamBuilder
    />
  );
}
