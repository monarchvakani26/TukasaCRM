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
export type MarketingChannelConsentStatus = "UNKNOWN" | "CONSENTED" | "OPTED_OUT";
export type WhatsAppConsentSource = "CRM_MANUAL" | "WEB_BOOKING" | "WHATSAPP_INBOUND" | "IMPORT";

export type ConsentEvidenceType =
  | "WRITTEN_FORM"
  | "DIGITAL_CHECKBOX"
  | "INBOUND_KEYWORD"
  | "VERIFIED_VERBAL";

export interface IConsentEvidence {
  evidenceType: ConsentEvidenceType;
  referenceId: string; // Mandatory reference ID (form #, receipt #, or message ID)
  notes?: string;
  recordedBy: string; // User ID who documented/verified consent
  verifiedVerbalDetails?: {
    verifiedBy: string;
    verifiedAt: Date;
    context: string;
  };
  recordedAt: Date;
}

export interface IConsentAuditEntry {
  previousStatus: WhatsAppConsentStatus;
  newStatus: WhatsAppConsentStatus;
  source: WhatsAppConsentSource;
  evidenceType?: ConsentEvidenceType;
  referenceId?: string;
  notes?: string;
  verifiedVerbalDetails?: {
    verifiedBy: string;
    verifiedAt: Date;
    context: string;
  };
  performedBy: string; // User ID or system actor e.g. "WHATSAPP_INBOUND"
  performedByName?: string;
  timestamp: Date;
}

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
  emailConsent?: MarketingChannelConsentStatus;
  emailConsentUpdatedAt?: Date;
  emailConsentSource?: WhatsAppConsentSource;
  consentEvidence?: IConsentEvidence;
  consentAuditLog?: IConsentAuditEntry[];
  totalVisits: number;
  totalSpend: number;
  lastVisitAt?: Date;
  birthday?: {
    day: number;
    month: number;
    year?: number;
  };
  birthdayDate?: Date;
  lastServiceAtByCategory?: Record<string, Date>;
  serviceCategories?: string[];
  lastServiceCategory?: string;
  marketingCooldownUntil?: Date;
  lastMarketingMessageAt?: Date;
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

export type WebsiteCategoryId = "hair" | "beauty" | "makeup" | "nails";
export type ServiceItemKind = "SERVICE" | "ADDON";

export interface IService {
  _id: string;
  slug?: string;
  name: string;
  category: ServiceCategory;
  websiteCategoryId?: WebsiteCategoryId;
  group?: string;
  label?: string;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  priceFrom?: boolean;
  signature?: boolean;
  itemKind?: ServiceItemKind;
  addOnCategoryIds?: WebsiteCategoryId[];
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

export interface IAppointmentServiceItem {
  serviceId: string;
  slug?: string;
  name: string;
  category?: ServiceCategory;
  durationMinutes: number;
  bufferTimeMinutes?: number;
  price: number;
  priceFrom?: boolean;
}

export interface IAppointmentAddOnItem {
  serviceId?: string;
  slug?: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface IAppointment {
  _id: string;
  bookingReference: string;
  customerId: string;
  serviceId: string;
  services?: IAppointmentServiceItem[];
  addOns?: IAppointmentAddOnItem[];
  serviceDurationMinutes?: number;
  bufferTimeMinutes?: number;
  totalDurationMinutes?: number;
  totalAmount?: number;
  occupiedEndAt?: Date;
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
  idempotencyKey?: string;
  whatsappOptIn?: boolean;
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

export type CampaignStatus =
  | "DRAFT"
  | "SCHEDULED"
  | "PROCESSING"
  | "PAUSED"
  | "COMPLETED"
  | "CANCELLED";

export type CampaignAudienceMode =
  | "ALL_ELIGIBLE"
  | "ACTIVE_MEMBERS"
  | "EXPIRING_MEMBERS"
  | "CUSTOM";

export interface ICampaignAuditEntry {
  action:
    | "CREATED"
    | "EDITED"
    | "APPROVED"
    | "ACTIVATED"
    | "PAUSED"
    | "RESUMED"
    | "CANCELLED"
    | "AUTO_HALTED"
    | "COMPLETED";
  performedBy: string;
  timestamp: Date;
  details?: string;
}

export interface IAudienceFilter {
  segmentId?: string;
  audienceMode?: CampaignAudienceMode;
  membershipPlanIds?: string[];
  expiringWithinDays?: number;
  lastVisitWithinDays?: number;
  serviceIds?: string[];
  recency?: "ALL" | "LAST_30_DAYS" | "INACTIVE_30" | "INACTIVE_45" | "INACTIVE_60" | "INACTIVE_90";
  minVisits?: number;
  maxVisits?: number;
  minSpend?: number;
  maxSpend?: number;
  serviceCategories?: string[];
  birthdayMonth?: number;
  gender?: string;
  tags?: string[];
}

export interface IWhatsAppCampaign {
  _id: string;
  name: string;
  description?: string;
  offerTitle?: string;
  offerDescription?: string;
  messageContent?: string;
  campaignStartDate?: Date;
  campaignEndDate?: Date;
  audienceMode?: CampaignAudienceMode;
  adminApproved?: boolean;
  approvedBy?: string;
  approvedAt?: Date;
  rateLimitPerSecond?: number;
  templateName: string;
  templateLanguage: string;
  templateParameters: Record<string, string>;
  audienceFilter: IAudienceFilter;
  status: CampaignStatus;
  isImmutable?: boolean;
  targetCount: number;
  eligibleCount: number;
  excludedCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  optOutCount: number;
  reconciliationRequiredCount?: number;
  scheduledFor?: Date;
  startedAt?: Date;
  completedAt?: Date;
  pausedAt?: Date;
  errorThresholdHit?: boolean;
  lastError?: string;
  creationIdempotencyKey?: string;
  auditLog?: ICampaignAuditEntry[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export type RecipientDeliveryStatus =
  | "PENDING"
  | "PROCESSING"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED"
  | "SKIPPED"
  | "RECONCILIATION_REQUIRED";

export interface IWhatsAppCampaignRecipient {
  _id: string;
  campaignId: string;
  customerId: string;
  recipientPhone: string;
  recipientName: string;
  status: RecipientDeliveryStatus;
  metaMessageId?: string;
  messageLogId?: string;
  idempotencyKey: string;
  lockedAt?: Date;
  lockedBy?: string;
  attempts?: number;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  error?: string;
  errorCode?: string;
  skipReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISavedAudienceSegment {
  _id: string;
  name: string;
  description?: string;
  criteria: IAudienceFilter & { consentStatus: "CONSENTED" };
  cachedTotalCount: number;
  cachedEligibleCount: number;
  lastCalculatedAt: Date;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export type RetentionRuleType =
  | "SERVICE_REMINDER_30"
  | "SERVICE_REMINDER_45"
  | "SERVICE_REMINDER_60"
  | "BIRTHDAY_GREETING"
  | "INACTIVE_WINBACK_90";

export interface IRetentionRule {
  _id: string;
  name: string;
  type: RetentionRuleType;
  serviceCategory?: string;
  intervalDays: number;
  templateName: string;
  templateParameters: Record<string, string>;
  isActive: boolean;
  cooldownDays: number;
  executionTimeIST?: string;
  lastRunAt?: Date;
  nextRunAt?: Date;
  totalTriggeredCount: number;
  totalSentCount: number;
  lastExecutionStats?: {
    eligibleCount: number;
    excludedCount: number;
    queuedCount: number;
    failedCount: number;
    campaignId?: string;
    executedAt: Date;
  };
  executionHistory?: any[];
  createdAt: Date;
  updatedAt: Date;
}

