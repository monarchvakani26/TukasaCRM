import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { CustomersView } from "@/components/crm/customers-view";

export default async function CustomersPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <CustomersView userRole={user?.role} />;
}
