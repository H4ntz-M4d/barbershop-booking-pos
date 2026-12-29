# Integrated Conceptual ERD v0.8

**Project:** Barbershop Booking & POS Platform
**Milestone:** 0.2 — System Design
**Menggantikan:** ERD v0.7

> Perubahan dari v0.7, diselaraskan dengan Prisma Schema v0.1:
> - `Booking`: `code` (BRB-XXXXXX), snapshot durasi dan buffer (SCH-07), `arrivedAt` (SCH-11), `cancelledAt`, `cancelledBy`, `cancellationReason`, `createdAt`.
> - Relasi baru `User → Booking : cancels`.
> - `BookingDisruption.cause`: `SCHEDULE_EXCEPTION` atau `BARBER_DEACTIVATED` (BRP-20).
> - `RecoveryContactAttempt.note`.

```mermaid
erDiagram
    User ||--o| Barber : has_profile
    User ||--o{ RefreshToken : sessions

    Barber ||--o{ BarberService : assigned
    Service ||--o{ BarberService : offered

    Barber ||--o{ WorkSchedule : works
    Barber ||--o{ ScheduleException : unavailable
    User ||--o{ ScheduleException : creates

    Barber ||--o{ Booking : handles
    Service ||--o{ Booking : selected
    User ||--o{ Booking : creates_walk_in
    User ||--o{ Booking : cancels

    ScheduleException |o--o{ BookingDisruption : triggers
    Booking ||--o{ BookingDisruption : affected

    BookingDisruption ||--o{ RecoveryContactAttempt : tracks
    User ||--o{ RecoveryContactAttempt : performs

    Booking ||--o{ BookingChange : history
    User ||--o{ BookingChange : performs
    Barber ||--o{ BookingChange : assigned_from
    Barber ||--o{ BookingChange : assigned_to
    BookingDisruption |o--o| BookingChange : resolved_by

    Booking ||--o{ EmailOutbox : notifies
    RecoveryContactAttempt |o--o| EmailOutbox : sent_via
    Booking ||--o{ IdempotencyRecord : replays

    Booking ||--o| Payment : generates_on_completion
    Payment ||--o{ PaymentAttempt : has
    User ||--o{ PaymentAttempt : initiates

    User {
      uuid id PK
      string email UK
      string passwordHash "Argon2id"
      string name
      string roles "daftar: ADMIN, BARBER, CASHIER"
      boolean mustChangePassword
      datetime tempPasswordExpiresAt "nullable"
      boolean isActive
    }

    RefreshToken {
      uuid id PK
      uuid userId FK
      string tokenHash UK "SHA-256"
      datetime expiresAt "7 hari, sliding"
      datetime revokedAt "nullable"
      uuid replacedById FK "nullable, rotasi"
      datetime createdAt
    }

    Barber {
      uuid id PK
      uuid userId FK
      string displayName "nama yang tampil ke customer"
      boolean isActive
    }

    Service {
      uuid id PK
      string name
      int price
      int durationMinutes
      int bufferMinutes "0-60, default 15"
      boolean isActive
    }

    BarberService {
      uuid barberId PK,FK
      uuid serviceId PK,FK
      boolean isActive
    }

    WorkSchedule {
      uuid id PK
      uuid barberId FK
      int dayOfWeek
      time startTime
      time endTime
    }

    ScheduleException {
      uuid id PK
      uuid barberId FK
      uuid createdBy FK
      datetime startAt
      datetime endAt
      string reasonCategory
      string status "ACTIVE atau CANCELLED"
      datetime cancelledAt
    }

    Booking {
      uuid id PK
      string code UK "BRB-XXXXXX, Crockford Base32"
      uuid barberId FK
      uuid serviceId FK
      string customerName
      string source "ONLINE atau WALK_IN"
      uuid createdBy FK "nullable, staf pembuat walk-in"
      string customerPhone "wajib jika source = ONLINE"
      string customerEmail "wajib jika source = ONLINE"
      string accessTokenHash "nullable, ada jika email tersedia atau source = ONLINE"
      int priceSnapshot
      int durationMinutesSnapshot
      int bufferMinutesSnapshot
      datetime scheduledStartAt
      datetime scheduledEndAt
      datetime reservedUntil
      datetime arrivedAt "check-in"
      datetime actualStartAt
      datetime actualEndAt
      string status "CONFIRMED, IN_PROGRESS, COMPLETED, CANCELLED, NO_SHOW"
      datetime cancelledAt
      uuid cancelledBy FK "nullable, null = customer"
      string cancellationReason
      datetime createdAt
    }

    BookingDisruption {
      uuid id PK
      uuid bookingId FK
      string cause "SCHEDULE_EXCEPTION atau BARBER_DEACTIVATED"
      uuid exceptionId FK "nullable, wajib jika cause = SCHEDULE_EXCEPTION"
      string status "OPEN, WAITING_CUSTOMER, RESOLVED"
      string resolutionType "REASSIGNED, RESCHEDULED, CANCELLED"
      datetime resolvedAt
    }

    BookingChange {
      uuid id PK
      uuid bookingId FK
      uuid actorId FK
      uuid disruptionId FK "nullable"
      string reason
      uuid oldBarberId FK
      uuid newBarberId FK
      datetime oldScheduledStartAt
      datetime newScheduledStartAt
      datetime oldScheduledEndAt
      datetime newScheduledEndAt
      datetime oldReservedUntil
      datetime newReservedUntil
      datetime createdAt
    }

    EmailOutbox {
      uuid id PK
      uuid bookingId FK
      string recipient
      string template
      string encryptedToken "nullable, dihapus setelah SENT atau FAILED"
      string status "PENDING, SENT, FAILED"
      int attempts
      datetime nextAttemptAt
      string lastError
      datetime createdAt
      datetime sentAt
    }

    IdempotencyRecord {
      string key PK "UUID dari client"
      string operation "misalnya booking.create"
      string requestHash "SHA-256 input yang dinormalisasi"
      uuid bookingId FK "nullable"
      string encryptedResponse "dihapus saat kedaluwarsa"
      datetime createdAt
      datetime expiresAt
    }

    RecoveryContactAttempt {
      uuid id PK
      uuid disruptionId FK
      uuid performedBy FK
      string channel "PHONE, WHATSAPP, EMAIL, IN_PERSON"
      string outcome
      boolean customerConsent
      string note "nullable"
      uuid emailOutboxId FK "nullable, untuk kanal EMAIL"
      datetime attemptedAt
    }

    Payment {
      uuid id PK
      uuid bookingId FK,UK
      int amount
      string currency
      string status "UNPAID, PENDING, PAID"
      datetime createdAt
      datetime paidAt
    }

    PaymentAttempt {
      uuid id PK
      uuid paymentId FK
      uuid cashierId FK
      string method "QRIS atau CASH"
      string status
      string providerOrderId UK "QRIS, misalnya BRB-7K3Q9M-Q1"
      string providerTransactionId
      string qrString "QRIS"
      datetime expiresAt "QRIS, 15 menit"
      int amountReceived "Cash"
      int changeAmount "Cash"
      string idempotencyKey
      datetime createdAt
      datetime completedAt
    }
```
