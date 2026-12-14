import type { Metadata } from "next";
import { APP_NAME } from "@/lib/config/config";

export const metadata: Metadata = {
  title: `PubNurse Community | ${APP_NAME}`,
  description:
    "Ask nursing exam questions, share answers, and discuss RN, LPN, and exit exam preparation with the PubNurse community.",
  alternates: {
    canonical: "/community",
  },
  openGraph: {
    title: `PubNurse Community | ${APP_NAME}`,
    description:
      "Ask questions, share answers, and discuss nursing exam preparation with the PubNurse community.",
    url: "/community",
  },
};

export default function CommunityLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
