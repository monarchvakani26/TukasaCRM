import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { AccessDeniedView } from "@/components/crm/access-denied";
import { MembershipsView } from "@/components/crm/memberships-view";

export const dynamic = "force-dynamic";

export default async function MembershipsPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER" && user?.role !== "RECEPTIONIST") {
    return (
      <AccessDeniedView
        resourceName="Memberships & Benefits"
        requiredRoles={["OWNER", "RECEPTIONIST"]}
        currentRole={user?.role}
      />
    );
  }

  return <MembershipsView userRole={user?.role} />;
}
