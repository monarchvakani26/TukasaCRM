import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { CustomersView } from "@/components/crm/customers-view";
import { AccessDeniedView } from "@/components/crm/access-denied";

export default async function CustomersPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER" && user?.role !== "RECEPTIONIST") {
    return (
      <AccessDeniedView
        resourceName="Customer Directory"
        requiredRoles={["OWNER", "RECEPTIONIST"]}
        currentRole={user?.role}
      />
    );
  }

  return <CustomersView userRole={user?.role} />;
}
