"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

// The exit dashboards are not separate pages: /dashboards/rn-exit and
// /dashboards/lpn-exit redirect to the nursing dashboard with ?track=exit.
// So the link target and the active check both use the real destination.
const LINKS = [
  { label: "RN Nursing", path: "/dashboards/rn-nursing", isExit: false },
  { label: "PN Nursing", path: "/dashboards/lpn-nursing", isExit: false },
  { label: "RN Exit", path: "/dashboards/rn-nursing", isExit: true },
  { label: "PN Exit", path: "/dashboards/lpn-nursing", isExit: true },
];

export default function DashboardQuickLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname() || "";
  const track = useSearchParams()?.get("track") || "";
  const isExitPage = track === "exit";

  return (
    <div className="px-1 pt-1 pb-0.5">
      <div className="px-1 pb-1">
        <span className="text-[9px] font-bold tracking-widest uppercase text-slate-400 select-none">
          Dashboards
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1">
        {LINKS.map((btn) => {
          const active =
            (pathname === btn.path || pathname.startsWith(btn.path + "/")) &&
            isExitPage === btn.isExit;
          const href = btn.isExit ? `${btn.path}?track=exit` : btn.path;

          return (
            <Link key={btn.label} href={href} onClick={onNavigate}>
              <div
                className={`flex items-center justify-center rounded-md px-1.5 py-1.5 text-[10px] font-semibold border transition cursor-pointer ${
                  active
                    ? "bg-teal-600 text-white border-teal-600"
                    : "bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300"
                }`}
              >
                <span className="truncate leading-tight">{btn.label}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
