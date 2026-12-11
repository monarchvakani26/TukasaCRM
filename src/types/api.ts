import { z } from "zod";
import { isValidDateStr, minutesToTime } from "@/lib/booking/kolkata-time";

/**
 * Public Booking API - Query parameters for fetching available slots
 */
export const GetSlotsQuerySchema = z
  .object({
    serviceId: z.string().optional(),
    serviceIds: z.array(z.string().min(1)).max(8).optional(),
    addOnIds: z.array(z.string().min(1)).max(8).optional(),
    date: z
      .string()
      .refine(isValidDateStr, "date must be a valid YYYY-MM-DD date")
      .optional(),
    next: z.boolean().optional(),
    staffId: z.string().optional(),
  })
  .refine(
    (data) => Boolean(data.serviceId?.trim() || (data.serviceIds && data.serviceIds.length > 0)),
    { message: "serviceId or serviceIds is required" }
  )
  .refine((data) => Boolean(data.next || data.date), {
    message: "date is required unless next=1 is requested",
  });

export type GetSlotsQuery = z.infer<typeof GetSlotsQuerySchema>;

/**
 * Public Booking API - Request payload for booking an appointment
 */
export const CreateBookingRequestSchema = z
  .object({
    serviceId: z.string().min(1).max(80).optional(),
    serviceIds: z.array(z.string().min(1).max(80)).min(1).max(8).optional(),
    addOnIds: z.array(z.string().min(1).max(80)).max(8).optional(),
    date: z
      .string()
      .refine(isValidDateStr, "Date must be a valid YYYY-MM-DD calendar date"),
    startTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "startTime must be HH:MM in 24h format")
      .optional(),
    startMin: z.number().int().min(0).max(1439).optional(),
    customerName: z
      .string()
      .trim()
      .min(2, "Customer name must be at least 2 characters")
      .max(80, "Name is too long"),
    customerPhone: z
      .string()
      .trim()
      .min(10, "Phone number must be at least 10 digits")
      .max(20, "Phone number is too long"),
    customerEmail: z.string().trim().email("Invalid email format").optional().or(z.literal("")),
    staffId: z.string().trim().optional(),
    notes: z.string().trim().max(500, "Notes cannot exceed 500 characters").optional(),
    whatsappOptIn: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  })
  .refine(
    (data) => Boolean(data.serviceId?.trim() || (data.serviceIds && data.serviceIds.length > 0)),
    { message: "At least one service must be selected", path: ["serviceIds"] }
  )
  .refine(
    (data) => Boolean(data.startTime || typeof data.startMin === "number"),
    { message: "startTime (HH:MM) or startMin is required", path: ["startTime"] }
  )
  .transform((data) => ({
    ...data,
    startTime: data.startTime ?? minutesToTime(data.startMin!),
    staffId: data.staffId && data.staffId !== "any" ? data.staffId : undefined,
  }));

export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;

export const PublicCancelRequestSchema = z.object({
  token: z.string().trim().min(10).optional(),
});

export const PublicRescheduleRequestSchema = z
  .object({
    token: z.string().trim().min(10).optional(),
    date: z
      .string()
      .refine(isValidDateStr, "Date must be a valid YYYY-MM-DD calendar date"),
    startTime: z
      .string()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "startTime must be HH:MM in 24h format")
      .optional(),
    startMin: z.number().int().min(0).max(1439).optional(),
    staffId: z.string().trim().optional(),
  })
  .refine(
    (data) => Boolean(data.startTime || typeof data.startMin === "number"),
    { message: "startTime (HH:MM) or startMin is required", path: ["startTime"] }
  )
  .transform((data) => ({
    ...data,
    startTime: data.startTime ?? minutesToTime(data.startMin!),
    staffId: data.staffId && data.staffId !== "any" ? data.staffId : undefined,
  }));

/**
 * Public response format for safe booking confirmation
 */
export interface PublicBookingConfirmationResponse {
  success: boolean;
  message: string;
  data: {
    bookingReference: string;
    service: {
      name: string;
      durationMinutes: number;
      price: number;
    };
    staffName?: string;
    date: string;
    startTime: string;
    endTime: string;
    status: string;
    customerName: string; // Only first name or masked display
    salonLocation: string;
    contactPhone: string;
  };
}

/**
 * Standard API error structure
 */
export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/**
 * User Login validation schema
 */
export const LoginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export type LoginInput = z.infer<typeof LoginSchema>;

