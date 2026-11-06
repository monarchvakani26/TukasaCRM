import { z } from "zod";

/**
 * Public Booking API - Query parameters for fetching available slots
 */
export const GetSlotsQuerySchema = z.object({
  serviceId: z.string().min(1, "serviceId is required"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be in YYYY-MM-DD format"),
  staffId: z.string().optional(),
});

export type GetSlotsQuery = z.infer<typeof GetSlotsQuerySchema>;

/**
 * Public Booking API - Request payload for booking an appointment
 */
export const CreateBookingRequestSchema = z.object({
  serviceId: z.string().min(1, "Service selection is required"),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format"),
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "startTime must be HH:MM in 24h format"),
  customerName: z
    .string()
    .min(2, "Customer name must be at least 2 characters")
    .max(80, "Name is too long"),
  customerPhone: z
    .string()
    .min(10, "Phone number must be at least 10 digits")
    .max(15, "Phone number is too long"),
  customerEmail: z.string().email("Invalid email format").optional().or(z.literal("")),
  staffId: z.string().optional(),
  notes: z.string().max(500, "Notes cannot exceed 500 characters").optional(),
});

export type CreateBookingRequest = z.infer<typeof CreateBookingRequestSchema>;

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

