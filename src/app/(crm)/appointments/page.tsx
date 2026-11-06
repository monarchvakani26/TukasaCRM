import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "lucide-react";

export default function AppointmentsPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Appointments
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage online bookings, walk-ins, and schedule calendar.
          </p>
        </div>
        <Badge variant="outline">Milestone 2 Feature</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="p-3 bg-primary/10 rounded-xl text-primary">
              <Calendar className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Appointment Calendar & Dispatch</CardTitle>
              <p className="text-sm text-muted-foreground mt-0.5">
                Full calendar view, slot booking, and WhatsApp notifications are scheduled for Milestone 2.
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The database schemas and public booking APIs for customer reservations are fully implemented in Milestone 1. You can verify available appointment slots and test public bookings via the API endpoints.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

