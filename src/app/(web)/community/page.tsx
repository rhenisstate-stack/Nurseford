"use client";

import CoursesLeftSidebar from "@/app/(web)/includes/sidebar/CoursesLeftSidebar";
import CommunityChat from "@/components/common/community/CommunityChat";
import { useLeftSidebar } from "@/lib/contexts/panel/layout/includes/sidebar/LeftSidebarContext";

export default function CommunityPage() {
  const { isOpened: isSidebarOpened } = useLeftSidebar();

  return (
    <>
      <CoursesLeftSidebar />

      <div
        className={`min-h-screen pt-18 pb-16 transition-all duration-300 ease-in-out sm:pt-20 ${
          isSidebarOpened ? "lg:pl-64" : "pl-0"
        }`}
        style={{ backgroundColor: "var(--content-bg)" }}
      >
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 md:px-10">
          <div className="mb-5 pt-2">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">
              Community
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
              Learn together
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
              Post a question, share what worked, or reply to another learner.
              Messages from everyone in the community appear here.
            </p>
          </div>

          <CommunityChat />
        </div>
      </div>
    </>
  );
}
