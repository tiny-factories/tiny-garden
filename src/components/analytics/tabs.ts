/** Admin → Analytics tabs (shared by the server page and the client dashboard). */
export const ANALYTICS_TABS = [
  { id: "overview", label: "Overview" },
  { id: "growth", label: "Growth" },
  { id: "traffic", label: "Traffic" },
  { id: "costs", label: "Costs" },
  { id: "storage", label: "Storage" },
  { id: "builds", label: "Builds" },
] as const;

export type AnalyticsTab = (typeof ANALYTICS_TABS)[number]["id"];

export const tabHref = (id: AnalyticsTab) =>
  id === "overview" ? "/admin/analytics" : `/admin/analytics/${id}`;
