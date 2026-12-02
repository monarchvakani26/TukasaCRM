import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { StaffView } from "@/components/crm/staff-view";
import { AccessDeniedView } from "@/components/crm/access-denied";

export default async function StaffPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER") {
    return (
      <AccessDeniedView
        resourceName="Staff Administration"
        requiredRoles={["OWNER"]}
        currentRole={user?.role}
      />
    );
  }

  return <StaffView userRole={user?.role} />;
}
