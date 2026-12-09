"use client";

import React from "react";
import { useFlexPageClasp } from "@/lib/contexts/panel/layout/utils/FlexPageClasp";
import { APP_NAME } from "@/lib/config/config";

export default function DashboardFooter() {
  const { leftWidth, rightWidth } = useFlexPageClasp();
  const currentYear = new Date().getFullYear();

  return (
    <footer
      className="border-t border-[var(--text-color)]/10 transition-all duration-300 ease-in-out text-[var(--text-color)]"
      style={{
        marginLeft: leftWidth,
        marginRight: rightWidth,
        backgroundColor: "var(--content-bg)",
      }}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 md:px-8 py-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-2.5 text-[11px] opacity-60 text-center md:text-left">
          <p>
            &copy; {currentYear} {APP_NAME}. All rights reserved.
          </p>
          <p className="max-w-md">
            PubNurse is an independent test-preparation resource and is not affiliated with, endorsed by, or sponsored by NCSBN, ATI, Elsevier, or Examplify.
          </p>
        </div>
      </div>
    </footer>
  );
}
