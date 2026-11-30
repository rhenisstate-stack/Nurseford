import { redirect } from "next/navigation";
import { CourseSubjectsPage } from "@/components/common/dashboards/subjects/CourseSubjectsPage";

export default async function RnNursingHomePage({
  searchParams,
}: {
  searchParams?: Promise<{ course?: string; track?: string }>;
}) {
  const sp = searchParams ? await searchParams : undefined;
  const isExit = sp?.track === "exit";

  if (!isExit && !sp?.course) {
    redirect("/subjects?track=rn");
  }

  const defaultSlug = isExit ? "exit-all-exams-rn" : "ati-exams-rn";
  const defaultId = isExit ? "all-exit" : "34";

  return (
    <CourseSubjectsPage
      panelSlug="rn-nursing"
      courseSlug={sp?.course || defaultSlug}
      courseId={sp?.course ? "" : defaultId}
      livePanelSlug="rn-nursing"
      showExamBuilder
    />
  );
}
