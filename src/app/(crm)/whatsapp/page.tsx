import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { WhatsAppView } from "@/components/crm/whatsapp-view";

export const dynamic = "force-dynamic";

export default async function WhatsAppPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <WhatsAppView userRole={user?.role} />;
}

