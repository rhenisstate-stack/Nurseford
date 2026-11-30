"use client";

import { useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function RedirectInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const q = searchParams ? searchParams.toString() : "";
    router.replace(`/web/lpn-nursing/vista/exam/generic${q ? `?${q}` : ""}`);
  }, [router, searchParams]);

  return (
    <div className="flex h-screen items-center justify-center bg-gray-50 text-gray-500 text-sm">
      Redirecting to LPN Nursing Exam Runner...
    </div>
  );
}

export default function GenericExamPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center bg-gray-50 text-gray-500 text-sm">Loading LPN Exam Runner...</div>}>
      <RedirectInner />
    </Suspense>
  );
}
