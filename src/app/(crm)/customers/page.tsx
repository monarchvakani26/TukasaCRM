import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Users } from "lucide-react";

export default function CustomersPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Customer Directory
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Salon clients, visit histories, and bulk import management.
          </p>
        </div>
        <Badge variant="outline">Milestone 2 Feature</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-salon-gold/15 rounded-xl text-salon-800">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Customer Management & 2,000+ Contact Importer</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Mongoose schema, phone normalization, and text indexes are ready in Milestone 1.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The Customer model is indexed with text search over name and phone numbers to smoothly accommodate the client&apos;s 2,000+ existing contacts. The bulk import interface and customer profile editor will be delivered in Milestone 2.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

