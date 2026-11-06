import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserCheck } from "lucide-react";

export default function StaffPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Staff Members
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Stylist profiles, working hours, and specialty assignments.
          </p>
        </div>
        <Badge variant="outline">Owner Only • Milestone 2</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-secondary rounded-xl text-secondary-foreground">
              <UserCheck className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Stylist & Staff Management</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Staff schedules, working shifts, and commission rates are tracked in the Staff Mongoose model.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Staff working hours and specialty services are already evaluated by the slot calculation engine in the public booking API. Interactive management will be unlocked in Milestone 2.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

