export type SalonDayHours = { open: string; close: string } | null;

export const siteConfig = {
  name: "Tukasa Salon CRM",
  shortName: "Tukasa CRM",
  salonName: "Tukasa Salon",
  branch: "Chembur, Mumbai",
  description: "Enterprise Salon Management System for Tukasa Salon, Chembur, Mumbai",
  version: "1.0.0",
  contact: {
    address:
      "Shop no. 3, Wing D, Hubtown Seasons, Opp. Jain Mandir, near Chembur Monorail Station, Postal Colony, Chembur, Mumbai 400071",
    shortAddress: "Hubtown Seasons, Postal Colony, Chembur, Mumbai 400071",
    phone: "+91 91361 12072",
    phones: ["+91 91361 12072", "+91 81082 71379"],
    whatsapp: "918108271379",
    email: "",
    mapsUrl:
      "https://www.google.com/maps/place/Tukasa+Salon/@19.0590892,72.8933245,17z/data=!3m1!4b1!4m6!3m5!1s0x3be7c94d4821866f:0x5557570582bbdd5a!8m2!3d19.0590841!4d72.8958994!16s%2Fg%2F11xdt1wgr3",
  },
  salonHours: {
    0: { open: "10:00", close: "19:00" }, // Sunday
    1: null, // Monday closed
    2: { open: "10:00", close: "20:00" }, // Tuesday
    3: { open: "10:00", close: "20:00" }, // Wednesday
    4: { open: "10:00", close: "20:00" }, // Thursday
    5: { open: "10:00", close: "20:00" }, // Friday
    6: { open: "10:00", close: "20:30" }, // Saturday
  } as Record<number, SalonDayHours>,
  bookingRules: {
    slotIntervalMin: 15,
    bufferMin: 10,
    bookingWindowDays: 14,
    minNoticeMin: 120,
    cancelCutoffMin: 120,
    maxActiveBookingsPerPhone: 3,
    capacity: 3,
    allowStylistChoice: false,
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
      title: "Memberships",
      href: "/memberships",
      icon: "BadgePercent",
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

