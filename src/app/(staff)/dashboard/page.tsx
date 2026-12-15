import { requireAccess } from "@/lib/auth/current";
import { OwnerDashboard } from "./owner";
import { AdminDashboard } from "./admin";
import { AcademicDashboard } from "./academic";

export const metadata = { title: "Overview" };

/**
 * Each management role lands on its own dashboard (role separation P1).
 * Mentors land on /today; ROUTE_ACCESS keeps them out of this page.
 */
export default async function DashboardPage() {
  const ctx = await requireAccess("/dashboard");
  if (ctx.workspace.role === "owner") return <OwnerDashboard ctx={ctx} />;
  if (ctx.workspace.role === "admin") return <AdminDashboard ctx={ctx} />;
  return <AcademicDashboard ctx={ctx} />;
}
