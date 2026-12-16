"use client";

import Link from "next/link";
import DashboardQuickLinks from "@/components/common/dashboards/DashboardQuickLinks";
import {
  LayoutDashboard,
  Home,
  TrendingUp,
  FileCheck2,
  Crown,
  BadgeCheck,
  UserCog,
  Headphones,
  MessageCircleQuestion,
  MessagesSquare,
  X,
  Zap,
  ArrowRight,
} from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLeftSidebar } from "@/lib/contexts/panel/layout/includes/sidebar/LeftSidebarContext";
import { APP_TITLE } from "@/lib/config/config";
import SidebarUserProfile from "@/components/common/user/SidebarUserProfile";
import PerformanceIndexGauge from "@/components/common/dashboards/PerformanceIndexGauge";

const DASHBOARD_BTNS = [
  { label: "RN Nursing", href: "/dashboards/rn-nursing" },
  { label: "PN Nursing", href: "/dashboards/lpn-nursing" },
  { label: "RN Exit", href: "/dashboards/rn-exit" },
  { label: "PN Exit", href: "/dashboards/lpn-exit" },
];

export default function CoursesLeftSidebar() {
  const { isOpened, close, isMobile = false } = useLeftSidebar();
  const pathname = usePathname() || "";
  const searchParams = useSearchParams();
  const track = searchParams?.get("track") || "";

  const isLpn =
    pathname.includes("lpn") ||
    pathname.includes("nclex-pn") ||
    track === "lpn" ||
    track === "exit";

  const vistaPath = isLpn
    ? "/dashboards/lpn-nursing/vista"
    : "/dashboards/rn-nursing/vista";

  const handleItemClick = () => {
    if (isMobile) {
      close();
    }
  };

  const navItem =
    "group flex items-center py-1.5 px-2 rounded-lg transition hover:bg-slate-100/90 dark:hover:bg-slate-800/70 select-none cursor-pointer";
  const iconWrap = (cls: string) =>
    `flex items-center justify-center w-6 h-6 rounded-md ${cls} group-hover:scale-105 transition-transform shrink-0`;
  const labelCls =
    "ml-2.5 font-semibold tracking-tight text-slate-800 dark:text-slate-100 group-hover:text-teal-700 dark:group-hover:text-teal-300 transition-colors text-[11px] sm:text-xs";

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobile && isOpened && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs transition-opacity lg:hidden"
          onClick={close}
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-[57px] sm:top-[61px] left-0 bottom-0 z-40 flex flex-col w-64
          transition-transform duration-300 ease-in-out
          bg-white dark:bg-[#0f172a] border-r border-slate-200/90 dark:border-slate-800 shadow-sm
          ${isOpened ? "translate-x-0" : "-translate-x-full pointer-events-none"}`}
      >
        {/* Header inside sidebar */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 dark:border-slate-800/80">
          <Link
            href="/"
            onClick={isMobile ? close : undefined}
            className="text-sm font-bold text-navy dark:text-white hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
          >
            {APP_TITLE}
          </Link>
          <button
            onClick={close}
            aria-label="Close sidebar"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Nav Items */}
        <nav className="flex-1 overflow-y-auto space-y-0.5 p-2 pb-3 left-sidebar-scroll">
          {/* Return to Dashboard */}
          <Link href={isLpn ? "/subjects?track=lpn" : "/subjects?track=rn"} onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-teal-500/10 text-teal-600 dark:text-teal-400")}>
                <LayoutDashboard className="w-3.5 h-3.5" />
              </span>
              <span className="ml-2.5 font-bold tracking-tight text-teal-700 dark:text-teal-300 text-[11px] sm:text-xs">
                Dashboard
              </span>
            </div>
          </Link>

          {/* Return Home */}
          <Link href="/" onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-slate-500/10 text-slate-700 dark:text-slate-300")}>
                <Home className="w-3.5 h-3.5" />
              </span>
              <span className="ml-2.5 font-medium tracking-tight text-slate-600 dark:text-slate-400 text-[11px] sm:text-xs">
                Return Home
              </span>
            </div>
          </Link>

          <DashboardQuickLinks onNavigate={handleItemClick} />

          {/* Quick Practice Hero Button */}
          <div className="py-1">
            <Link
              href="/pages/sample-questions"
              onClick={handleItemClick}
              className="group relative flex items-center justify-between gap-2 w-full px-2.5 py-2 rounded-lg bg-gradient-to-r from-teal-600 via-teal-700 to-sky-700 hover:from-teal-500 hover:to-sky-600 text-white shadow-xs hover:shadow-md transition-all duration-200 active:scale-[0.98]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex items-center justify-center w-6 h-6 rounded-md bg-white/20 text-white shrink-0 group-hover:scale-105 transition-transform">
                  <Zap className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
                </span>
                <div className="text-left min-w-0">
                  <div className="text-[11px] font-bold leading-tight truncate">Quick Practice</div>
                  <div className="text-[9px] text-teal-100/90 leading-tight truncate">Daily Practice Drill</div>
                </div>
              </div>
              <ArrowRight className="w-3 h-3 text-white/80 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          </div>

          <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

          {/* MY ACCOUNT DATA MANAGEMENT */}
          <div className="px-2 py-0.5">
            <span className="text-[9px] font-bold tracking-widest uppercase text-slate-400 select-none">
              My Account Data Management
            </span>
          </div>

          <Link href={`${vistaPath}/stats/progress`} onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>My Progress</span>
            </div>
          </Link>

          <Link href={`${vistaPath}/stats/reports`} onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-indigo-500/10 text-indigo-600 dark:text-indigo-400")}>
                <FileCheck2 className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>My Reports</span>
            </div>
          </Link>

          <Link href={`${vistaPath}/subscriptions/items`} onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
                <Crown className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>Subscription Packages</span>
            </div>
          </Link>

          <Link href={`${vistaPath}/subscriptions/packages`} onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-teal-500/10 text-teal-600 dark:text-teal-400")}>
                <BadgeCheck className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>My Subscriptions</span>
            </div>
          </Link>

          <Link href="/community" onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}>
                <MessagesSquare className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>PubNurse Community</span>
            </div>
          </Link>

          <Link
            href={isLpn ? "/dashboards/lpn-nursing/auth/account/edit" : "/dashboards/rn-nursing/auth/account/edit"}
            onClick={handleItemClick}
          >
            <div className={navItem}>
              <span className={iconWrap("bg-sky-500/10 text-sky-600 dark:text-sky-400")}>
                <UserCog className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>Account Settings</span>
            </div>
          </Link>

          <Link href="/pages/contact-us" onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-violet-500/10 text-violet-600 dark:text-violet-400")}>
                <Headphones className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>Contact Us</span>
            </div>
          </Link>

          <Link href="/pages/contact-us" onClick={handleItemClick}>
            <div className={navItem}>
              <span className={iconWrap("bg-rose-500/10 text-rose-600 dark:text-rose-400")}>
                <MessageCircleQuestion className="w-3.5 h-3.5" />
              </span>
              <span className={labelCls}>Need Help / Assistance</span>
            </div>
          </Link>

          <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

          {/* Syringe Performance Index Gauge at the bottom */}
          <div className="my-1 px-1">
            <PerformanceIndexGauge
              bare
              scope="all"
              className="w-full bg-transparent"
            />
          </div>
        </nav>

        {/* Profile Dropdown Below All Other Components */}
        <div className="sm:hidden mt-auto shrink-0 border-t border-slate-200/80 dark:border-slate-800">
          <SidebarUserProfile panelSlug="rn-nursing" onClose={close} />
        </div>
      </aside>
    </>
  );
}
