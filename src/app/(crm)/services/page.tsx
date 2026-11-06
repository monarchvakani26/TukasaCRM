import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { ServicesView } from "@/components/crm/services-view";

export default async function ServicesPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <ServicesView userRole={user?.role} />;
}
