import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth/auth";
import {
  Calendar,
  IndianRupee,
  Users,
  UserCheck,
  Clock,
  Sparkles,
  AlertTriangle,
  PlusCircle,
  Receipt,
  CheckCircle2,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";

// Clearly labeled mock data for Milestone 1 demonstration
const MOCK_TODAY_METRICS = {
  totalAppointments: 14,
  completedAppointments: 5,
  inServiceAppointments: 2,
  upcomingAppointments: 7,
  estimatedRevenue: 28450,
  activeStaffCount: 4,
  newCustomersToday: 5,
};

const MOCK_TODAY_SCHEDULE = [
  {
    id: "apt-1",
    reference: "TK-847291",
    customerName: "Pooja Sharma",
    customerPhone: "+91 98160 12345",
    serviceName: "Bridal Glow Facial & Cleanup",
    staffName: "Priya Verma",
    time: "10:30 AM",
    duration: "60 mins",
    price: 3500,
    status: "COMPLETED",
    source: "ONLINE_BOOKING",
  },
  {
    id: "apt-2",
    reference: "TK-294810",
    customerName: "Rohit Thakur",
    customerPhone: "+91 94180 56789",
    serviceName: "Men's Luxury Haircut & Beard Sculpt",
    staffName: "Aman Sharma",
    time: "11:45 AM",
    duration: "45 mins",
    price: 850,
    status: "COMPLETED",
    source: "WALK_IN",
  },
  {
    id: "apt-3",
    reference: "TK-591024",
    customerName: "Simran Kaur",
    customerPhone: "+91 98055 33445",
    serviceName: "Balayage Hair Color & Olaplex Spa",
    staffName: "Neha Chandel",
    time: "01:00 PM",
    duration: "150 mins",
    price: 6800,
    status: "IN_SERVICE",
    source: "ONLINE_BOOKING",
  },
  {
    id: "apt-4",
    reference: "TK-118943",
    customerName: "Kavita Chauhan",
    customerPhone: "+91 98170 99887",
    serviceName: "Keratin Smooth Treatment",
    staffName: "Priya Verma",
    time: "02:30 PM",
    duration: "120 mins",
    price: 5500,
    status: "CONFIRMED",
    source: "PHONE_BOOKING",
  },
  {
    id: "apt-5",
    reference: "TK-774102",
    customerName: "Vikas Kapoor",
    customerPhone: "+91 98820 44112",
    serviceName: "Classic Haircut & Head Massage",
    staffName: "Aman Sharma",
    time: "03:15 PM",
    duration: "45 mins",
    price: 700,
    status: "CONFIRMED",
    source: "ONLINE_BOOKING",
  },
  {
    id: "apt-6",
    reference: "TK-992015",
    customerName: "Ananya Gupta",
    customerPhone: "+91 94590 88221",
    serviceName: "O3+ Bridal Brightening Facial",
    staffName: "Neha Chandel",
    time: "04:30 PM",
    duration: "75 mins",
    price: 3200,
    status: "PENDING",
    source: "ONLINE_BOOKING",
  },
];

export default async function DashboardPage() {
  const session = await getServerSession(authOptions);
  const user = session?.user;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "COMPLETED":
        return <Badge variant="success">Completed</Badge>;
      case "IN_SERVICE":
        return <Badge variant="info">In Service</Badge>;
      case "CONFIRMED":
        return <Badge variant="default">Confirmed</Badge>;
      case "PENDING":
        return <Badge variant="warning">Pending Confirmation</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      {/* Prominent Mock Data Notification as required */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900 shadow-sm dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-200">
        <div className="flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="text-sm">
            <span className="font-semibold uppercase tracking-wider text-xs bg-amber-200/80 px-2 py-0.5 rounded text-amber-900 mr-2">
              Milestone 1 Preview
            </span>
            <strong>Simulated Operational Data:</strong> The dashboard metrics
            and appointments shown below are clearly labelled mock records
            illustrating salon workflows. Real-time live synchronization with
            MongoDB will be activated in Milestone 2.
          </div>
        </div>
      </div>

      {/* Greeting and Quick Actions Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Welcome back, {user?.name || "Salon Team"}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Role: <span className="font-medium text-foreground">{user?.role}</span> •
            Today&apos;s appointments overview for Tukasa Solan branch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button size="touch" variant="default" className="gap-2 shadow-sm">
            <PlusCircle className="h-5 w-5" />
            <span>New Appointment</span>
          </Button>
          <Button size="touch" variant="outline" className="gap-2">
            <Receipt className="h-5 w-5" />
            <span>Quick Invoice</span>
          </Button>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
        {/* Card 1: Today's Appointments */}
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Today&apos;s Appointments
            </CardTitle>
            <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <Calendar className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {MOCK_TODAY_METRICS.totalAppointments}
            </div>
            <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
              <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {MOCK_TODAY_METRICS.completedAppointments} Done
              </span>
              <span>•</span>
              <span className="text-sky-600 font-medium">
                {MOCK_TODAY_METRICS.inServiceAppointments} In Chair
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Projected Revenue */}
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Projected Today&apos;s Revenue
            </CardTitle>
            <div className="h-9 w-9 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600">
              <IndianRupee className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {formatCurrency(MOCK_TODAY_METRICS.estimatedRevenue)}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Across completed & scheduled services
            </p>
          </CardContent>
        </Card>

        {/* Card 3: Guests Today */}
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Clients Expected Today
            </CardTitle>
            <div className="h-9 w-9 rounded-lg bg-salon-gold/15 flex items-center justify-center text-salon-800">
              <Users className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              12 Guests
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Includes {MOCK_TODAY_METRICS.newCustomersToday} first-time clients
            </p>
          </CardContent>
        </Card>

        {/* Card 4: Staff on Duty */}
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Stylists on Duty
            </CardTitle>
            <div className="h-9 w-9 rounded-lg bg-salon-200 flex items-center justify-center text-salon-900">
              <UserCheck className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {MOCK_TODAY_METRICS.activeStaffCount} Stylists
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Solan branch operational at full capacity
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Today's Appointments Table Card */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-lg md:text-xl font-bold">
              Today&apos;s Appointments Schedule
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              Live schedule queue. Optimized for fast touch check-ins on iPad.
            </p>
          </div>
          <Badge variant="secondary" className="self-start md:self-auto font-normal">
            Refreshes automatically • 6 Bookings Listed
          </Badge>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  <th className="py-3.5 px-4 md:px-6">Time & Ref</th>
                  <th className="py-3.5 px-4 md:px-6">Customer</th>
                  <th className="py-3.5 px-4 md:px-6">Service</th>
                  <th className="py-3.5 px-4 md:px-6">Stylist</th>
                  <th className="py-3.5 px-4 md:px-6">Price</th>
                  <th className="py-3.5 px-4 md:px-6">Status</th>
                  <th className="py-3.5 px-4 md:px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 text-sm">
                {MOCK_TODAY_SCHEDULE.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                      <div className="flex items-center gap-2 font-medium text-foreground">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <span>{item.time}</span>
                      </div>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {item.reference}
                      </span>
                    </td>

                    <td className="py-4 px-4 md:px-6">
                      <p className="font-semibold text-foreground">
                        {item.customerName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.customerPhone}
                      </p>
                    </td>

                    <td className="py-4 px-4 md:px-6">
                      <p className="font-medium text-foreground">
                        {item.serviceName}
                      </p>
                      <span className="text-xs text-muted-foreground">
                        {item.duration}
                      </span>
                    </td>

                    <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                      <span className="inline-flex items-center rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                        {item.staffName}
                      </span>
                    </td>

                    <td className="py-4 px-4 md:px-6 whitespace-nowrap font-semibold text-foreground">
                      {formatCurrency(item.price)}
                    </td>

                    <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                      {getStatusBadge(item.status)}
                    </td>

                    <td className="py-4 px-4 md:px-6 whitespace-nowrap text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 px-3 text-xs"
                      >
                        Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Integration Status for Public Booking Website */}
      <Card className="border-border/80 bg-salon-50/50 dark:bg-card">
        <CardHeader>
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-salon-gold" />
            <CardTitle className="text-base font-semibold">
              Public Booking API Integration Status
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="text-xs text-muted-foreground">API Version</p>
              <p className="font-semibold mt-0.5">v1 (REST / JSON)</p>
              <p className="text-xs text-emerald-600 mt-1 font-medium">
                ● Active for Daksh&apos;s Website
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="text-xs text-muted-foreground">Concurrency Engine</p>
              <p className="font-semibold mt-0.5">Collision-Safe Reservation</p>
              <p className="text-xs text-emerald-600 mt-1 font-medium">
                ● Double-Booking Prevention Active
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="text-xs text-muted-foreground">Security & Protection</p>
              <p className="font-semibold mt-0.5">CORS & Rate Limited</p>
              <p className="text-xs text-emerald-600 mt-1 font-medium">
                ● Zero PII Exposure Enforced
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

