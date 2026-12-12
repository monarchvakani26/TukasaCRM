"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Calendar,
  Users,
  BadgePercent,
  Sparkles,
  UserCheck,
  Receipt,
  MessageSquare,
  X,
  Scissors,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { UserRole } from "@/types/models";
import { cn } from "@/lib/utils";

interface SidebarProps {
  userRole?: UserRole;
  isOpen?: boolean;
  onClose?: () => void;
}

const iconMap: Record<string, React.ElementType> = {
  LayoutDashboard,
  Calendar,
  Users,
  BadgePercent,
  Sparkles,
  UserCheck,
  Receipt,
  MessageSquare,
};

export function Sidebar({ userRole = "STAFF", isOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const filteredNav = siteConfig.navigation.filter((item) =>
    item.allowedRoles.includes(userRole)
  );

  return (
    <>
      {/* Mobile/Tablet Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={cn(
          "fixed top-0 bottom-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-card transition-transform duration-200 ease-in-out lg:static lg:translate-x-0",
          isOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        )}
      >
        {/* Salon Branding Header */}
        <div className="flex h-20 items-center justify-between border-b border-border/80 px-6">
          <Link
            href="/dashboard"
            onClick={onClose}
            className="flex items-center gap-3 transition-opacity hover:opacity-90"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Scissors className="h-6 w-6" />
            </div>
            <div>
              <span className="block font-serif text-lg font-bold tracking-tight text-foreground">
                TUKASA
              </span>
              <span className="block text-xs font-medium tracking-wider text-muted-foreground uppercase">
                Salon & Spa • Chembur
              </span>
            </div>
          </Link>

          {/* Close button for iPad & mobile drawers */}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted lg:hidden"
              aria-label="Close navigation"
            >
              <X className="h-6 w-6" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Salon Management
          </p>
          <nav className="space-y-1.5" aria-label="Main Navigation">
            {filteredNav.map((item) => {
              const Icon = iconMap[item.icon] || LayoutDashboard;
              const isActive =
                pathname === item.href || pathname.startsWith(`${item.href}/`);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onClose}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex min-h-[48px] items-center gap-3.5 rounded-xl px-4 py-3 text-base font-medium transition-all select-none",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm font-semibold"
                      : "text-foreground/80 hover:bg-muted hover:text-foreground active:scale-[0.98]"
                  )}
                >
                  <Icon
                    className={cn(
                      "h-5 w-5 shrink-0 transition-transform",
                      isActive ? "text-primary-foreground" : "text-muted-foreground"
                    )}
                  />
                  <span>{item.title}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Footer info */}
        <div className="border-t border-border/80 p-4">
          <div className="rounded-lg bg-salon-50 p-3 border border-salon-200/60 dark:bg-muted/40">
            <p className="text-xs font-semibold text-salon-900">Branch: Chembur, Mumbai</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Online Booking API v1 Active
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}

