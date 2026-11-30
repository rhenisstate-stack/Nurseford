"use client";

import { useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useCurrentSystemUser } from "@/lib/hooks/users/account/current/useCurrentSystemUser";
import NavbarSubscriptionTag from "@/components/common/navbar/NavbarSubscriptionTag";

export function CourseSchoolNavbarDropdowns() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const track = searchParams?.get("track") || "";
  const { user, authenticated, loading } = useCurrentSystemUser();
  const signedIn = !loading && authenticated && !!user;

  // Extract panel from pathname or track param
  const panelSlug = useMemo(() => {
    const match = pathname?.match(/\/dashboards\/([^/]+)/);
    if (match) return match[1];
    if (pathname?.includes("lpn") || pathname?.includes("nclex-pn") || track === "lpn" || track === "exit") {
      return "lpn-nursing";
    }
    return "rn-nursing";
  }, [pathname, track]);

  return (
    <div className="flex items-center shrink-0">
      <NavbarSubscriptionTag signedIn={signedIn} panelSlug={panelSlug} />
    </div>
  );
}

export default CourseSchoolNavbarDropdowns;
