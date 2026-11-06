import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { StaffView } from "@/components/crm/staff-view";

export default async function StaffPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <StaffView userRole={user?.role} />;
}
