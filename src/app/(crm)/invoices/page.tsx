import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { InvoicesView } from "@/components/crm/invoices-view";
import { AccessDeniedView } from "@/components/crm/access-denied";

export default async function InvoicesPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER" && user?.role !== "RECEPTIONIST") {
    return (
      <AccessDeniedView
        resourceName="Billing & Invoices"
        requiredRoles={["OWNER", "RECEPTIONIST"]}
        currentRole={user?.role}
      />
    );
  }

  return <InvoicesView userRole={user?.role} />;
}
