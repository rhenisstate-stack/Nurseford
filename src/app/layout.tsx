// This is the root layout
import './globals.css';
import localFont from 'next/font/local';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LeftSidebarProvider } from '@/lib/contexts/panel/layout/includes/sidebar/LeftSidebarContext';
import { RightSidebarProvider } from '@/lib/contexts/panel/layout/includes/sidebar/RightSidebarContext';
import { ThemeProvider } from '@/lib/contexts/panel/layout/theme/PanelThemeContext';
import { CoursesFilterProvider } from '@/lib/contexts/courses/CoursesFilterContext';
import InstallAppBanner from '@/components/common/pwa/InstallAppBanner';
import { APP_NAME, SEO } from '@/lib/config/config';

// Self-hosted Outfit so builds never depend on Google Fonts at build time.
// (next/font/google intermittently crashes builds with
//  "Cannot read properties of null (reading '1')" — vercel/next.js#99114.)
const outfit = localFont({
  src: [
    { path: '../../public/fonts/outfit/Outfit-400.woff2', weight: '400', style: 'normal' },
    { path: '../../public/fonts/outfit/Outfit-500.woff2', weight: '500', style: 'normal' },
    { path: '../../public/fonts/outfit/Outfit-600.woff2', weight: '600', style: 'normal' },
    { path: '../../public/fonts/outfit/Outfit-700.woff2', weight: '700', style: 'normal' },
  ],
  display: 'swap',
});

const siteUrl = SEO.siteUrl || "https://pubnurse.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${APP_NAME} – RN & LPN Nursing Exam Prep & Exit Q-Bank`,
    template: `%s | ${APP_NAME}`,
  },
  description: `${APP_NAME} is a premier online platform for nursing exam preparation: RN Nursing, LPN Nursing, and RN/LPN Exit Exam Q-Banks.`,
  applicationName: APP_NAME,
  manifest: '/manifest.webmanifest',
  robots: { index: true, follow: true },
  openGraph: {
    siteName: APP_NAME,
    type: 'website',
    url: siteUrl,
    title: APP_NAME,
    description: `${APP_NAME} is a premier online platform for nursing exam preparation: RN Nursing, LPN Nursing, and RN/LPN Exit Exam Q-Banks.`,
    images: ['/logo/logo.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: APP_NAME,
    description: `${APP_NAME} is a premier online platform for nursing exam preparation: RN Nursing, LPN Nursing, and RN/LPN Exit Exam Q-Banks.`,
    images: ['/logo/logo.png'],
  },
  icons: {
    icon: '/logo/logo.png',
    shortcut: '/logo/logo.png',
    apple: '/apple-touch-icon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className="light"
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var pathname = window.location.pathname || '';
                  var isExam = pathname.indexOf('/vista/exam') !== -1;
                  if (isExam) {
                    var storedExam = localStorage.getItem('examTheme');
                    var examTheme = storedExam ? JSON.parse(storedExam) : null;
                    var examMode = examTheme && examTheme.global && examTheme.global !== 'default' ? examTheme.global : 'light';
                    if (examMode === 'system') {
                      examMode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                    }
                    if (examMode === 'dark') {
                      document.documentElement.classList.remove('light');
                      document.documentElement.classList.add('dark');
                      document.documentElement.style.setProperty('--content-bg', '#000f25');
                      document.documentElement.style.setProperty('--text-color', '#ffffff');
                    } else {
                      document.documentElement.classList.remove('dark');
                      document.documentElement.classList.add('light');
                      document.documentElement.style.setProperty('--content-bg', '#ffffff');
                      document.documentElement.style.setProperty('--text-color', '#0f172a');
                    }
                  } else {
                    var stored = localStorage.getItem('theme');
                    var theme = stored ? JSON.parse(stored) : null;
                    var mode = theme && theme.global && theme.global !== 'default' ? theme.global : 'light';
                    if (mode === 'system') {
                      mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
                    }
                    if (mode === 'dark') {
                      document.documentElement.classList.remove('light');
                      document.documentElement.classList.add('dark');
                      document.documentElement.style.setProperty('--card-bg', '#15273e');
                      document.documentElement.style.setProperty('--card-border', 'rgba(255, 255, 255, 0.1)');
                      document.documentElement.style.setProperty('--content-bg', '#000f25');
                      document.documentElement.style.setProperty('--navbar-bg', '#000f25');
                      document.documentElement.style.setProperty('--leftSidebar-bg', '#000f25');
                      document.documentElement.style.setProperty('--rightSidebar-bg', '#000f25');
                      document.documentElement.style.setProperty('--text-color', '#ffffff');
                    } else {
                      document.documentElement.classList.remove('dark');
                      document.documentElement.classList.add('light');
                      document.documentElement.style.setProperty('--card-bg', '#EEF3FE');
                      document.documentElement.style.setProperty('--card-border', 'rgba(0, 0, 0, 0.5)');
                      document.documentElement.style.setProperty('--content-bg', '#f8fafc');
                      document.documentElement.style.setProperty('--navbar-bg', '#ffffff');
                      document.documentElement.style.setProperty('--leftSidebar-bg', '#f8fafc');
                      document.documentElement.style.setProperty('--rightSidebar-bg', '#f1f5f9');
                      document.documentElement.style.setProperty('--text-color', '#0f172a');
                    }
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body
        className={`${outfit.className} transition-colors duration-300`}
        style={{
          backgroundColor: "var(--content-bg, #f8fafc)",
          color: "var(--text-color, #0f172a)",
        }}
      >
        <ThemeProvider>
          <LeftSidebarProvider>
            <RightSidebarProvider>
              <Suspense fallback={null}>
                <CoursesFilterProvider>
                  {children}
                  <InstallAppBanner />
                </CoursesFilterProvider>
              </Suspense>
            </RightSidebarProvider>
          </LeftSidebarProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
