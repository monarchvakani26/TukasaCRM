import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Receipt } from "lucide-react";

export default function InvoicesPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Billing & Invoices
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Customer checkout, payment collection, and PDF receipts.
          </p>
        </div>
        <Badge variant="outline">Milestone 2 Feature</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-emerald-500/10 rounded-xl text-emerald-600">
              <Receipt className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Invoice Generation & Payment Tracking</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Mongoose invoice schemas with line items, tax, discounts, and payment methods are prepared.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The Invoice model supports UPI, Cash, Card, and Online payment tracking, linked to appointments and customer records. React PDF receipt generation and printing will be introduced in Milestone 3.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

