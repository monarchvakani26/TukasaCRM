import Link from "next/link";
import { ShieldAlert, ArrowLeft, Calendar } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

interface AccessDeniedViewProps {
  resourceName: string;
  requiredRoles: string[];
  currentRole?: string;
}

export function AccessDeniedView({
  resourceName,
  requiredRoles,
  currentRole,
}: AccessDeniedViewProps) {
  return (
    <div className="py-12 px-4 flex items-center justify-center">
      <Card className="w-full max-w-lg border-destructive/30 bg-card shadow-sm">
        <CardContent className="p-6 sm:p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <ShieldAlert className="h-7 w-7" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-destructive">
              403 • Access Restricted
            </p>
            <h2 className="font-serif text-2xl font-bold text-foreground">
              Unauthorized Access to {resourceName}
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Your current account role (
              <span className="font-semibold text-foreground">
                {currentRole || "UNKNOWN"}
              </span>
              ) does not have permission to open{" "}
              <span className="font-medium text-foreground">{resourceName}</span>.
              Access is restricted to{" "}
              <span className="font-semibold text-foreground">
                {requiredRoles.join(" or ")}
              </span>{" "}
              accounts.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/dashboard"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Return to Dashboard</span>
            </Link>

            <Link
              href="/appointments"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
            >
              <Calendar className="h-4 w-4" />
              <span>Appointments Schedule</span>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
