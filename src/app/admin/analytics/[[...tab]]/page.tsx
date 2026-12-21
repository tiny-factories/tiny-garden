import { notFound } from "next/navigation";
import { AnalyticsDashboard } from "@/components/analytics/dashboard";
import { ANALYTICS_TABS, type AnalyticsTab } from "@/components/analytics/tabs";

export const metadata = { title: "Analytics · Admin" };

export default async function AnalyticsPage({ params }: { params: Promise<{ tab?: string[] }> }) {
  const { tab = [] } = await params;
  if (tab.length > 1) notFound();
  const id = (tab[0] ?? "overview") as AnalyticsTab;
  if (!ANALYTICS_TABS.some((t) => t.id === id)) notFound();
  return <AnalyticsDashboard tab={id} />;
}
