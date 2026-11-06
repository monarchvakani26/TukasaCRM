# Tukasa Salon - Public Booking Website API Contract (v1)

**Audience:** Customer-Facing Booking Website Engineering Team (Lead: Daksh)  
**Host CRM Base URL:** `http://localhost:3000` (Local) / `https://crm.tukasa.salon` (Production)  
**API Version:** `v1`  
**Security Boundary:** The customer website communicates **strictly over HTTPS/JSON REST APIs**. The website **must never connect directly to MongoDB or receive database credentials**.

---

## 1. Security & Integration Overview

### 1.1 Allowed Origins & CORS
All endpoints support CORS. In production, requests are allowed only from configured origins (e.g. `https://tukasa.salon`, `https://book.tukasa.salon`). In local development, `http://localhost:3000` and `http://localhost:3001` are allowed.

### 1.2 Rate Limiting Policy
Rate limits are enforced automatically per client IP:
- **Read Endpoints (`/services`, `/slots`, `/bookings/:ref`)**: 60–100 requests per minute.
- **Booking Creation (`POST /bookings`)**: 20 requests per 15 minutes.
When rate limits are hit, the API responds with HTTP `429 Too Many Requests` and headers:
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset` (Unix timestamp)

### 1.3 Concurrency & Anti-Double-Booking Guarantee
The CRM backend enforces concurrency protection:
1. Slot evaluation checks existing bookings with statuses `PENDING`, `CONFIRMED`, `IN_SERVICE`.
2. On `POST /bookings`, overlapping window conflict verification rejects colliding requests with HTTP `409 Conflict` (`code: "SLOT_ALREADY_BOOKED"`).
3. If two website users attempt to book the exact same slot simultaneously, the first request succeeds (201 Created) and the second receives a clean 409 error instructing the user to pick an adjacent slot.

### 1.4 Customer Privacy (Zero PII Exposure)
Public endpoints return **only safe public information**. Private notes, full customer phone numbers, complete address books, and internal staff data are never returned to the booking website.

---

## 2. API Endpoints

### 2.1 GET Available Services
Retrieves the list of active salon services with duration, pricing, and category.

- **URL:** `/api/v1/public/services`
- **Method:** `GET`
- **Authentication:** None (Public)

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "services": [
      {
        "id": "6724a1b8c9d01e23f4567890",
        "name": "Luxury Haircut & Styling",
        "category": "HAIRCUT",
        "durationMinutes": 45,
        "bufferTimeMinutes": 10,
        "price": 850,
        "description": "Precision haircut, scalp wash, conditioning and blow-dry style."
      },
      {
        "id": "6724a1b8c9d01e23f4567891",
        "name": "Bridal Glow Radiance Facial",
        "category": "FACIAL_SKINCARE",
        "durationMinutes": 60,
        "bufferTimeMinutes": 15,
        "price": 3200,
        "description": "Deep cleansing and brightening facial treatment."
      }
    ],
    "count": 2
  }
}
```

---

### 2.2 GET Available Appointment Slots
Calculates valid time slots for a specified service on a given date.

- **URL:** `/api/v1/public/slots`
- **Method:** `GET`
- **Authentication:** None (Public)
- **Query Parameters:**
  | Parameter | Type | Required | Description | Example |
  | :--- | :--- | :--- | :--- | :--- |
  | `serviceId` | String | **Yes** | Service MongoDB ID from `/services` | `6724a1b8c9d01e23f4567890` |
  | `date` | String | **Yes** | Date in `YYYY-MM-DD` format | `2026-11-10` |
  | `staffId` | String | No | Optional specific stylist preference | `6724a1b8c9d01e23f4567899` |

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "date": "2026-11-10",
    "serviceId": "6724a1b8c9d01e23f4567890",
    "serviceName": "Luxury Haircut & Styling",
    "durationMinutes": 45,
    "availableSlots": [
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "14:00",
      "15:00",
      "16:30",
      "17:00"
    ],
    "totalAvailable": 8
  }
}
```

#### Error Response (`400 Bad Request - Past Date`)
```json
{
  "success": false,
  "error": {
    "code": "INVALID_DATE",
    "message": "Cannot book appointments for past dates"
  }
}
```

---

### 2.3 POST Appointment Booking
Creates a confirmed appointment reservation. Automatically resolves or links the customer's phone number in the salon CRM.

- **URL:** `/api/v1/public/bookings`
- **Method:** `POST`
- **Headers:** `Content-Type: application/json`
- **Authentication:** None (Public)

#### Request Body
```json
{
  "serviceId": "6724a1b8c9d01e23f4567890",
  "date": "2026-11-10",
  "startTime": "11:00",
  "customerName": "Pooja Sharma",
  "customerPhone": "9816012345",
  "customerEmail": "pooja.sharma@example.com",
  "staffId": "6724a1b8c9d01e23f4567899",
  "notes": "Prefers mild organic shampoo."
}
```

#### Field Specifications:
- `serviceId`: String (required).
- `date`: `YYYY-MM-DD` string (required, cannot be in past).
- `startTime`: `HH:MM` in 24-hour format, e.g. `"11:00"` or `"15:30"` (required).
- `customerName`: String, 2 to 80 chars (required).
- `customerPhone`: 10-digit mobile number, e.g. `"9816012345"` (required).
- `customerEmail`: Valid email format (optional).
- `staffId`: String (optional, defaults to any available stylist).
- `notes`: String up to 500 chars (optional).

#### Success Response (`201 Created`)
```json
{
  "success": true,
  "data": {
    "bookingReference": "TK-847291",
    "status": "CONFIRMED",
    "service": {
      "id": "6724a1b8c9d01e23f4567890",
      "name": "Luxury Haircut & Styling",
      "durationMinutes": 45,
      "price": 850
    },
    "staffName": "Priya Verma",
    "date": "2026-11-10",
    "startTime": "11:00",
    "endTime": "11:45",
    "salonLocation": "Tukasa Salon, Solan, Himachal Pradesh",
    "contactPhone": "+91 98000 00000",
    "instructions": "Please arrive 10 minutes prior to your scheduled time at Tukasa Salon."
  }
}
```

#### Collision Error Response (`409 Conflict`)
Occurs if another user took the slot right before submission:
```json
{
  "success": false,
  "error": {
    "code": "SLOT_ALREADY_BOOKED",
    "message": "The requested time slot has just been reserved by another client. Please select another slot.",
    "details": {
      "conflictingDate": "2026-11-10",
      "conflictingStartTime": "11:00"
    }
  }
}
```

---

### 2.4 GET Booking Confirmation by Public Reference
Retrieves safe confirmation data for receipt/status display on the website using only the public reference code (`TK-XXXXXX`).

- **URL:** `/api/v1/public/bookings/:reference`
- **Method:** `GET`
- **Example:** `/api/v1/public/bookings/TK-847291`
- **Authentication:** None (Public)

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "bookingReference": "TK-847291",
    "status": "CONFIRMED",
    "date": "2026-11-10",
    "startTime": "11:00",
    "endTime": "11:45",
    "service": {
      "name": "Luxury Haircut & Styling",
      "durationMinutes": 45,
      "price": 850
    },
    "staffName": "Priya Verma",
    "customerFirstName": "Pooja",
    "salonLocation": "Tukasa Salon, Solan, Himachal Pradesh",
    "contactPhone": "+91 98000 00000",
    "contactEmail": "support@tukasa.salon"
  }
}
```

#### Error Response (`404 Not Found`)
```json
{
  "success": false,
  "error": {
    "code": "BOOKING_NOT_FOUND",
    "message": "No appointment found with the provided booking reference"
  }
}
```

---

## 3. Recommended Frontend Integration Workflow for Daksh

1. **Step 1: Display Services**
   - Call `GET /api/v1/public/services`.
   - Group services by `category` (e.g. Haircut, Skincare, Spa, Bridal).
   - Display name, duration, and price in INR (₹).

2. **Step 2: Select Date & Available Slot**
   - User chooses a date from a date picker (disable dates before today).
   - Call `GET /api/v1/public/slots?serviceId={id}&date={YYYY-MM-DD}`.
   - Render slot pills. Empty array indicates salon is fully booked for that date.

3. **Step 3: Collect Client Info & Submit Booking**
   - Input: Full Name, 10-digit Phone, optional Email, optional Notes.
   - Send `POST /api/v1/public/bookings`.
   - On `201 Created`: Redirect user to `/booking-confirmed?ref=TK-XXXXXX`.
   - On `409 Conflict`: Show friendly toast *"This slot was just taken. Please pick another available time."* and re-fetch slots.

4. **Step 4: Booking Confirmation & Share Page**
   - If user visits `/booking-confirmed?ref=TK-XXXXXX`, call `GET /api/v1/public/bookings/TK-XXXXXX` to show verified confirmation details.

