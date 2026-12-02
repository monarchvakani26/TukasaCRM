import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { WhatsAppView } from "@/components/crm/whatsapp-view";
import { AccessDeniedView } from "@/components/crm/access-denied";

export const dynamic = "force-dynamic";

export default async function WhatsAppPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  if (user?.role !== "OWNER" && user?.role !== "RECEPTIONIST") {
    return (
      <AccessDeniedView
        resourceName="WhatsApp Cloud Console"
        requiredRoles={["OWNER", "RECEPTIONIST"]}
        currentRole={user?.role}
      />
    );
  }

  return <WhatsAppView userRole={user?.role} />;
}

