"use client";

import { signOut } from "next-auth/react";
import { Menu, LogOut, ShieldCheck, User } from "lucide-react";
import { UserRole } from "@/types/models";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface HeaderProps {
  userName?: string;
  userRole?: UserRole;
  onOpenSidebar: () => void;
}

export function Header({
  userName = "Staff Member",
  userRole = "STAFF",
  onOpenSidebar,
}: HeaderProps) {
  const roleBadges: Record<UserRole, { label: string; variant: "default" | "success" | "warning" | "info" }> = {
    OWNER: { label: "Salon Owner", variant: "default" },
    RECEPTIONIST: { label: "Front Desk / Reception", variant: "info" },
    STAFF: { label: "Stylist / Staff", variant: "secondary" as any },
  };

  const badgeInfo = roleBadges[userRole] || {
    label: userRole,
    variant: "default",
  };

  const todayStr = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());

  return (
    <header className="sticky top-0 z-30 flex h-20 items-center justify-between border-b border-border/80 bg-card/95 px-4 md:px-8 backdrop-blur-md">
      <div className="flex items-center gap-3">
        {/* iPad & Mobile Drawer Trigger */}
        <button
          type="button"
          onClick={onOpenSidebar}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted active:scale-95 lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-6 w-6" />
        </button>

        <div>
          <h1 className="text-lg md:text-xl font-bold tracking-tight text-foreground">
            Tukasa Salon
          </h1>
          <p className="text-xs text-muted-foreground hidden sm:block">
            {todayStr} • Operations Console
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {/* User Profile Badge */}
        <div className="flex items-center gap-2.5 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <User className="h-4 w-4" />
          </div>
          <div className="text-left hidden sm:block">
            <p className="text-xs font-semibold leading-tight text-foreground">
              {userName}
            </p>
            <div className="mt-0.5">
              <Badge variant={badgeInfo.variant} className="text-[10px] py-0 px-1.5 h-4 font-normal">
                {badgeInfo.label}
              </Badge>
            </div>
          </div>
        </div>

        {/* Sign Out Button */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="h-10 px-3 text-muted-foreground hover:text-destructive hover:border-destructive/40"
          title="Sign out of CRM"
        >
          <LogOut className="h-4 w-4 sm:mr-1.5" />
          <span className="hidden sm:inline">Logout</span>
        </Button>
      </div>
    </header>
  );
}

