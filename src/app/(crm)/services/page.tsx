import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { ServicesView } from "@/components/crm/services-view";
import { AccessDeniedView } from "@/components/crm/access-denied";

export default async function ServicesPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER" && user?.role !== "RECEPTIONIST") {
    return (
      <AccessDeniedView
        resourceName="Salon Services Catalog"
        requiredRoles={["OWNER", "RECEPTIONIST"]}
        currentRole={user?.role}
      />
    );
  }

  return <ServicesView userRole={user?.role} />;
}
