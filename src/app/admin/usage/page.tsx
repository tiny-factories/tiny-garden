import { redirect } from "next/navigation";

/** Admin → Usage moved to Admin → Analytics. */
export default function UsageRedirect() {
  redirect("/admin/analytics");
}
