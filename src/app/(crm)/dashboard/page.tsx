import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { DashboardView } from "@/components/crm/dashboard-view";

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return (
    <DashboardView
      userRole={user?.role || "STAFF"}
      userName={user?.name || "Staff Member"}
    />
  );
}
