'use client';

import { APP_NAME } from "@/lib/config/config";

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="bg-slate-50 dark:bg-[#0c1524] text-slate-600 dark:text-slate-400 border-t border-slate-200 dark:border-white/10 transition-colors">
      <div className="mx-auto w-full max-w-[1500px] px-4 sm:px-6 md:px-10 lg:px-14 xl:px-18 py-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3 text-[11px] text-navy/50 dark:text-white/50 text-center md:text-left">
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
