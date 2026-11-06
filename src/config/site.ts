export const siteConfig = {
  name: "Tukasa Salon CRM",
  shortName: "Tukasa CRM",
  description: "Enterprise Salon Management System for Tukasa Salon",
  version: "1.0.0",
  contact: {
    address: "Tukasa Salon, Solan, Himachal Pradesh",
    phone: "+91 98000 00000",
    email: "support@tukasa.salon",
  },
  roles: {
    OWNER: "OWNER",
    RECEPTIONIST: "RECEPTIONIST",
    STAFF: "STAFF",
  } as const,
  navigation: [
    {
      title: "Dashboard",
      href: "/dashboard",
      icon: "LayoutDashboard",
      allowedRoles: ["OWNER", "RECEPTIONIST", "STAFF"],
    },
    {
      title: "Appointments",
      href: "/appointments",
      icon: "Calendar",
      allowedRoles: ["OWNER", "RECEPTIONIST", "STAFF"],
    },
    {
      title: "Customers",
      href: "/customers",
      icon: "Users",
      allowedRoles: ["OWNER", "RECEPTIONIST"],
    },
    {
      title: "Services",
      href: "/services",
      icon: "Sparkles",
      allowedRoles: ["OWNER", "RECEPTIONIST"],
    },
    {
      title: "Staff Members",
      href: "/staff",
      icon: "UserCheck",
      allowedRoles: ["OWNER"],
    },
    {
      title: "Billing & Invoices",
      href: "/invoices",
      icon: "Receipt",
      allowedRoles: ["OWNER", "RECEPTIONIST"],
    },
    {
      title: "WhatsApp Cloud",
      href: "/whatsapp",
      icon: "MessageSquare",
      allowedRoles: ["OWNER", "RECEPTIONIST"],
    },
  ],
  appointmentStatuses: [
    { value: "PENDING", label: "Pending Confirmation", color: "amber" },
    { value: "CONFIRMED", label: "Confirmed", color: "blue" },
    { value: "IN_SERVICE", label: "In Service", color: "purple" },
    { value: "COMPLETED", label: "Completed", color: "emerald" },
    { value: "CANCELLED", label: "Cancelled", color: "rose" },
    { value: "NO_SHOW", label: "No Show", color: "gray" },
  ] as const,
  paymentMethods: [
    { value: "UPI", label: "UPI / QR Code" },
    { value: "CASH", label: "Cash" },
    { value: "CARD", label: "Credit/Debit Card" },
    { value: "ONLINE", label: "Online Gateway" },
  ] as const,
};

export type UserRole = (typeof siteConfig.roles)[keyof typeof siteConfig.roles];

