export type UserRole = "OWNER" | "RECEPTIONIST" | "STAFF";
export type UserStatus = "ACTIVE" | "INACTIVE";

export interface IUser {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type CustomerStatus = "ACTIVE" | "INACTIVE" | "VIP" | "BLOCKED";
export type WhatsAppConsentStatus = "CONSENTED" | "OPTED_OUT" | "PENDING";
export type WhatsAppConsentSource = "CRM_MANUAL" | "WEB_BOOKING" | "WHATSAPP_INBOUND" | "IMPORT";

export interface ICustomer {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  gender?: "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY";
  address?: string;
  notes?: string;
  tags?: string[];
  status: CustomerStatus;
  whatsappConsent: WhatsAppConsentStatus;
  whatsappConsentUpdatedAt?: Date;
  whatsappConsentSource?: WhatsAppConsentSource;
  totalVisits: number;
  totalSpend: number;
  lastVisitAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ServiceCategory =
  | "HAIRCUT"
  | "HAIR_COLOR"
  | "HAIR_SPA"
  | "FACIAL_SKINCARE"
  | "NAILS"
  | "MAKEUP_BRIDAL"
  | "MASSAGE_BODY"
  | "WAXING_THREADING"
  | "OTHER";

export interface IService {
  _id: string;
  name: string;
  category: ServiceCategory;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IWorkingHoursDay {
  day: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  isAvailable: boolean;
  startTime: string; // "10:00"
  endTime: string; // "19:00"
}

export interface IStaff {
  _id: string;
  userId?: string;
  name: string;
  phone: string;
  email?: string;
  role: string;
  specialties: string[]; // Service IDs
  workingHours: IWorkingHoursDay[];
  isActive: boolean;
  colorCode?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type AppointmentStatus =
  | "PENDING"
  | "CONFIRMED"
  | "IN_SERVICE"
  | "COMPLETED"
  | "CANCELLED"
  | "NO_SHOW";

export type AppointmentSource = "ONLINE_BOOKING" | "WALK_IN" | "PHONE_BOOKING";

export interface IAppointment {
  _id: string;
  bookingReference: string;
  customerId: string;
  serviceId: string;
  staffId?: string;
  date: string; // "YYYY-MM-DD"
  startTime: string; // "10:00"
  endTime: string; // "10:45"
  startAt: Date;
  endAt: Date;
  status: AppointmentStatus;
  source: AppointmentSource;
  price: number;
  notes?: string;
  confirmationSentAt?: Date;
  reminderSentAt?: Date;
  followupSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvoiceItem {
  description: string;
  serviceId?: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export type PaymentStatus = "PAID" | "PARTIALLY_PAID" | "UNPAID" | "REFUNDED" | "PENDING";
export type PaymentMethod = "UPI" | "CASH" | "CARD" | "ONLINE";

export interface IInvoicePayment {
  amount: number;
  method: PaymentMethod;
  note?: string;
  recordedAt: Date;
  recordedBy?: string;
}

export interface IInvoiceAudit {
  action: string;
  by: string;
  timestamp: Date;
  details?: string;
}

export interface IInvoice {
  _id: string;
  invoiceNumber: string;
  appointmentId?: string;
  customerId: string;
  items: IInvoiceItem[];
  subtotal: number;
  discount: number;
  discountType?: "FLAT" | "PERCENTAGE";
  discountValue?: number;
  taxRate?: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  balanceAmount: number;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  payments: IInvoicePayment[];
  auditLog: IInvoiceAudit[];
  notes?: string;
  secureAccessToken?: string;
  tokenRevokedAt?: Date;
  receiptSentAt?: Date;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type WhatsAppJobType =
  | "APPOINTMENT_REMINDER"
  | "SERVICE_FOLLOWUP"
  | "INVOICE_RECEIPT";

export type WhatsAppJobStatus =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export interface IWhatsAppScheduledJob {
  _id: string;
  jobType: WhatsAppJobType;
  appointmentId?: string;
  customerId: string;
  invoiceId?: string;
  recipientPhone: string;
  scheduledFor: Date;
  status: WhatsAppJobStatus;
  lockedAt?: Date;
  lockedBy?: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  metadata?: Record<string, any>;
  idempotencyKey?: string;
  executedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type WhatsAppMessageStatus =
  | "QUEUED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED";

export type WhatsAppMessageType = "TEMPLATE" | "TEXT";
export type WhatsAppDirection = "OUTBOUND" | "INBOUND";

export interface IWhatsAppMessageLog {
  _id: string;
  recipientPhone: string;
  customerId?: string;
  appointmentId?: string;
  invoiceId?: string;
  direction: WhatsAppDirection;
  messageType: WhatsAppMessageType;
  templateName?: string;
  templateLanguage?: string;
  parameters?: Record<string, any> | Array<any>;
  bodyText?: string;
  status: WhatsAppMessageStatus;
  metaMessageId?: string;
  error?: {
    code?: string;
    message?: string;
    details?: any;
  };
  retryCount: number;
  idempotencyKey?: string;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

