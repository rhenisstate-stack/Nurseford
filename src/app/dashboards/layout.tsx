import PubNurseAI from "@/components/ai/PubNurseAI";

export default function DashboardsRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <PubNurseAI />
    </>
  );
}

