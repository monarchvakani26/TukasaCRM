import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Sparkles } from "lucide-react";

export default function ServicesPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Salon Services
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Service catalog, categories, pricing, and treatment durations.
          </p>
        </div>
        <Badge variant="outline">Milestone 2 Feature</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-primary/10 rounded-xl text-primary">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Salon Service Catalog</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Public service catalog is served live via <code>/api/v1/public/services</code> for Daksh&apos;s website.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Service models support duration minutes, buffer times, categories (Haircut, Skincare, Spa, Nails, Bridal, etc.), and active flags. The CRM management UI will arrive in Milestone 2.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

