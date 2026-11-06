import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import { InvoicesView } from "@/components/crm/invoices-view";

export default async function InvoicesPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  return <InvoicesView userRole={user?.role} />;
}
