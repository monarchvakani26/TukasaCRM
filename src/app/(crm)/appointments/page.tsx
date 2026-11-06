import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { AppointmentsView } from "@/components/crm/appointments-view";

export default async function AppointmentsPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <AppointmentsView userRole={user?.role} />;
}
