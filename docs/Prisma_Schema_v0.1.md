# Prisma Schema v0.1 — Barbershop Booking & POS

Diturunkan dari Integrated Conceptual ERD v0.7. PostgreSQL, semua waktu `timestamptz` (ADR-004).

```prisma
generator client {
  provider = "prisma-client"
  output   = "../src/generated/prisma"
}

// URL koneksi ada di prisma.config.ts (Prisma 7+), bukan di sini.
datasource db {
  provider = "postgresql"
}

// ───────────── Enum ─────────────

enum Role {
  ADMIN
  CASHIER
  BARBER
}

enum BookingSource {
  ONLINE
  WALK_IN
}

enum BookingStatus {
  CONFIRMED
  IN_PROGRESS
  COMPLETED
  CANCELLED
  NO_SHOW
}

enum ExceptionStatus {
  ACTIVE
  CANCELLED
}

enum DisruptionCause {
  SCHEDULE_EXCEPTION
  BARBER_DEACTIVATED
}

enum DisruptionStatus {
  OPEN
  WAITING_CUSTOMER
  RESOLVED
}

enum ResolutionType {
  REASSIGNED
  RESCHEDULED
  CANCELLED
}

enum ContactChannel {
  PHONE
  WHATSAPP
  EMAIL
  IN_PERSON
}

enum OutboxStatus {
  PENDING
  SENT
  FAILED
}

enum PaymentStatus {
  UNPAID
  PENDING
  PAID
}

enum PaymentMethod {
  QRIS
  CASH
}

enum AttemptStatus {
  INITIATING
  PENDING
  CANCELLING
  VERIFYING
  CANCELLED
  EXPIRED
  FAILED
  SUCCEEDED
}

// ───────────── Identity & Auth ─────────────

model User {
  id                    String    @id @default(uuid()) @db.Uuid
  email                 String    @unique
  passwordHash          String // Argon2id
  name                  String
  roles                 Role[]
  mustChangePassword    Boolean   @default(false)
  tempPasswordExpiresAt DateTime? @db.Timestamptz(6)
  isActive              Boolean   @default(true)
  createdAt             DateTime  @default(now()) @db.Timestamptz(6)
  updatedAt             DateTime  @updatedAt @db.Timestamptz(6)

  barber             Barber?
  refreshTokens      RefreshToken[]
  createdExceptions  ScheduleException[]      @relation("ExceptionCreator")
  walkInBookings     Booking[]                @relation("WalkInCreator")
  cancelledBookings  Booking[]                @relation("BookingCanceller")
  bookingChanges     BookingChange[]
  contactAttempts    RecoveryContactAttempt[]
  paymentAttempts    PaymentAttempt[]
}

model RefreshToken {
  id           String    @id @default(uuid()) @db.Uuid
  userId       String    @db.Uuid
  tokenHash    String    @unique // SHA-256
  expiresAt    DateTime  @db.Timestamptz(6) // 7 hari, sliding
  revokedAt    DateTime? @db.Timestamptz(6)
  replacedById String?   @unique @db.Uuid
  createdAt    DateTime  @default(now()) @db.Timestamptz(6)

  user       User          @relation(fields: [userId], references: [id])
  replacedBy RefreshToken? @relation("Rotation", fields: [replacedById], references: [id])
  replaces   RefreshToken? @relation("Rotation")

  @@index([userId])
}

// ───────────── Catalog & Schedule ─────────────

model Barber {
  id          String  @id @default(uuid()) @db.Uuid
  userId      String  @unique @db.Uuid
  displayName String
  isActive    Boolean @default(true)

  user          User                @relation(fields: [userId], references: [id])
  services      BarberService[]
  workSchedules WorkSchedule[]
  exceptions    ScheduleException[]
  bookings      Booking[]
  changesFrom   BookingChange[]     @relation("ChangeOldBarber")
  changesTo     BookingChange[]     @relation("ChangeNewBarber")
}

model Service {
  id              String  @id @default(uuid()) @db.Uuid
  name            String
  price           Int // Rupiah
  durationMinutes Int
  bufferMinutes   Int     @default(15) // CHECK 0–60
  isActive        Boolean @default(true)

  barbers  BarberService[]
  bookings Booking[]
}

model BarberService {
  barberId  String  @db.Uuid
  serviceId String  @db.Uuid
  isActive  Boolean @default(true)

  barber  Barber  @relation(fields: [barberId], references: [id])
  service Service @relation(fields: [serviceId], references: [id])

  @@id([barberId, serviceId])
}

model WorkSchedule {
  id        String   @id @default(uuid()) @db.Uuid
  barberId  String   @db.Uuid
  dayOfWeek Int // 0 = Minggu … 6 = Sabtu, Asia/Jakarta
  startTime DateTime @db.Time(0)
  endTime   DateTime @db.Time(0)

  barber Barber @relation(fields: [barberId], references: [id])

  @@index([barberId, dayOfWeek])
}

model ScheduleException {
  id             String          @id @default(uuid()) @db.Uuid
  barberId       String          @db.Uuid
  createdBy      String          @db.Uuid
  startAt        DateTime        @db.Timestamptz(6)
  endAt          DateTime        @db.Timestamptz(6)
  reasonCategory String
  status         ExceptionStatus @default(ACTIVE)
  cancelledAt    DateTime?       @db.Timestamptz(6)
  createdAt      DateTime        @default(now()) @db.Timestamptz(6)

  barber      Barber              @relation(fields: [barberId], references: [id])
  creator     User                @relation("ExceptionCreator", fields: [createdBy], references: [id])
  disruptions BookingDisruption[]

  @@index([barberId, startAt])
}

// ───────────── Booking ─────────────

model Booking {
  id                      String        @id @default(uuid()) @db.Uuid
  code                    String        @unique // BRB-XXXXXX, Crockford Base32
  barberId                String        @db.Uuid
  serviceId               String        @db.Uuid
  source                  BookingSource
  createdBy               String?       @db.Uuid // staf pembuat walk-in
  customerName            String?
  customerPhone           String? // wajib jika ONLINE
  customerEmail           String? // wajib jika ONLINE
  accessTokenHash         String?       @unique // SHA-256
  priceSnapshot           Int
  durationMinutesSnapshot Int
  bufferMinutesSnapshot   Int
  scheduledStartAt        DateTime      @db.Timestamptz(6)
  scheduledEndAt          DateTime      @db.Timestamptz(6)
  reservedUntil           DateTime      @db.Timestamptz(6)
  arrivedAt               DateTime?     @db.Timestamptz(6)
  actualStartAt           DateTime?     @db.Timestamptz(6)
  actualEndAt             DateTime?     @db.Timestamptz(6)
  status                  BookingStatus @default(CONFIRMED)
  cancelledAt             DateTime?     @db.Timestamptz(6)
  cancelledBy             String?       @db.Uuid // null = dibatalkan customer
  cancellationReason      String?
  createdAt               DateTime      @default(now()) @db.Timestamptz(6)
  updatedAt               DateTime      @updatedAt @db.Timestamptz(6)

  barber             Barber              @relation(fields: [barberId], references: [id])
  service            Service             @relation(fields: [serviceId], references: [id])
  creator            User?               @relation("WalkInCreator", fields: [createdBy], references: [id])
  canceller          User?               @relation("BookingCanceller", fields: [cancelledBy], references: [id])
  disruptions        BookingDisruption[]
  changes            BookingChange[]
  emails             EmailOutbox[]
  idempotencyRecords IdempotencyRecord[]
  payment            Payment?

  @@index([barberId, scheduledStartAt])
  @@index([status, scheduledStartAt])
}

model BookingDisruption {
  id             String           @id @default(uuid()) @db.Uuid
  bookingId      String           @db.Uuid
  cause          DisruptionCause
  exceptionId    String?          @db.Uuid // wajib jika SCHEDULE_EXCEPTION
  status         DisruptionStatus @default(OPEN)
  resolutionType ResolutionType?
  resolvedAt     DateTime?        @db.Timestamptz(6)
  createdAt      DateTime         @default(now()) @db.Timestamptz(6)

  booking         Booking                  @relation(fields: [bookingId], references: [id])
  exception       ScheduleException?       @relation(fields: [exceptionId], references: [id])
  contactAttempts RecoveryContactAttempt[]
  change          BookingChange?

  @@index([bookingId])
}

model BookingChange {
  id                  String   @id @default(uuid()) @db.Uuid
  bookingId           String   @db.Uuid
  actorId             String   @db.Uuid
  disruptionId        String?  @unique @db.Uuid
  reason              String
  oldBarberId         String   @db.Uuid
  newBarberId         String   @db.Uuid
  oldScheduledStartAt DateTime @db.Timestamptz(6)
  newScheduledStartAt DateTime @db.Timestamptz(6)
  oldScheduledEndAt   DateTime @db.Timestamptz(6)
  newScheduledEndAt   DateTime @db.Timestamptz(6)
  oldReservedUntil    DateTime @db.Timestamptz(6)
  newReservedUntil    DateTime @db.Timestamptz(6)
  createdAt           DateTime @default(now()) @db.Timestamptz(6)

  booking    Booking            @relation(fields: [bookingId], references: [id])
  actor      User               @relation(fields: [actorId], references: [id])
  disruption BookingDisruption? @relation(fields: [disruptionId], references: [id])
  oldBarber  Barber             @relation("ChangeOldBarber", fields: [oldBarberId], references: [id])
  newBarber  Barber             @relation("ChangeNewBarber", fields: [newBarberId], references: [id])

  @@index([bookingId])
}

model RecoveryContactAttempt {
  id              String         @id @default(uuid()) @db.Uuid
  disruptionId    String         @db.Uuid
  performedBy     String         @db.Uuid
  channel         ContactChannel
  outcome         String
  customerConsent Boolean        @default(false)
  note            String?
  emailOutboxId   String?        @unique @db.Uuid
  attemptedAt     DateTime       @default(now()) @db.Timestamptz(6)

  disruption BookingDisruption @relation(fields: [disruptionId], references: [id])
  performer  User              @relation(fields: [performedBy], references: [id])
  email      EmailOutbox?      @relation(fields: [emailOutboxId], references: [id])

  @@index([disruptionId])
}

// ───────────── Reliability ─────────────

model EmailOutbox {
  id             String       @id @default(uuid()) @db.Uuid
  bookingId      String       @db.Uuid
  recipient      String
  template       String
  encryptedToken String? // AES-256-GCM, dihapus setelah SENT atau FAILED
  status         OutboxStatus @default(PENDING)
  attempts       Int          @default(0)
  nextAttemptAt  DateTime     @default(now()) @db.Timestamptz(6)
  lastError      String?
  createdAt      DateTime     @default(now()) @db.Timestamptz(6)
  sentAt         DateTime?    @db.Timestamptz(6)

  booking        Booking                 @relation(fields: [bookingId], references: [id])
  contactAttempt RecoveryContactAttempt?

  @@index([status, nextAttemptAt])
}

model IdempotencyRecord {
  key               String   @id @db.Uuid // dari client
  operation         String // misalnya "booking.create"
  requestHash       String // SHA-256 input ternormalisasi
  bookingId         String?  @db.Uuid
  encryptedResponse String?
  createdAt         DateTime @default(now()) @db.Timestamptz(6)
  expiresAt         DateTime @db.Timestamptz(6) // +10 menit

  booking Booking? @relation(fields: [bookingId], references: [id])

  @@index([expiresAt])
}

// ───────────── Payment ─────────────

model Payment {
  id        String        @id @default(uuid()) @db.Uuid
  bookingId String        @unique @db.Uuid
  amount    Int // dari Booking.priceSnapshot
  currency  String        @default("IDR")
  status    PaymentStatus @default(UNPAID)
  createdAt DateTime      @default(now()) @db.Timestamptz(6)
  paidAt    DateTime?     @db.Timestamptz(6)

  booking  Booking          @relation(fields: [bookingId], references: [id])
  attempts PaymentAttempt[]
}

model PaymentAttempt {
  id                    String        @id @default(uuid()) @db.Uuid
  paymentId             String        @db.Uuid
  cashierId             String        @db.Uuid
  method                PaymentMethod
  status                AttemptStatus
  providerOrderId       String?       @unique // QRIS: BRB-7K3Q9M-Q1
  providerTransactionId String?
  qrString              String?
  expiresAt             DateTime?     @db.Timestamptz(6) // QRIS: +15 menit
  amountReceived        Int? // CASH
  changeAmount          Int? // CASH
  idempotencyKey        String?
  createdAt             DateTime      @default(now()) @db.Timestamptz(6)
  completedAt           DateTime?     @db.Timestamptz(6)

  payment Payment @relation(fields: [paymentId], references: [id])
  cashier User    @relation(fields: [cashierId], references: [id])

  @@index([paymentId])
}
```

## Constraint yang ditulis di migration SQL

Prisma belum bisa menyatakan constraint berikut di schema, jadi ditambahkan manual di file migration (ADR-003).

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Anti double booking per barber
ALTER TABLE "Booking" ADD CONSTRAINT booking_no_overlap
  EXCLUDE USING gist (
    "barberId" WITH =,
    tstzrange("scheduledStartAt", "reservedUntil", '[)') WITH &&
  ) WHERE (status IN ('CONFIRMED', 'IN_PROGRESS', 'COMPLETED'));

-- Satu pelayanan berjalan per barber
CREATE UNIQUE INDEX booking_one_in_progress
  ON "Booking" ("barberId") WHERE status = 'IN_PROGRESS';

-- Satu attempt aktif per tagihan
CREATE UNIQUE INDEX payment_one_active_attempt
  ON "PaymentAttempt" ("paymentId")
  WHERE status IN ('INITIATING', 'PENDING', 'CANCELLING', 'VERIFYING');

-- Satu disruption terbuka per booking
CREATE UNIQUE INDEX disruption_one_open
  ON "BookingDisruption" ("bookingId") WHERE status <> 'RESOLVED';

-- Batas buffer 0–60 menit
ALTER TABLE "Service" ADD CONSTRAINT service_buffer_range
  CHECK ("bufferMinutes" BETWEEN 0 AND 60);

-- Kontak wajib untuk booking online
ALTER TABLE "Booking" ADD CONSTRAINT booking_online_contact
  CHECK (source <> 'ONLINE' OR ("customerPhone" IS NOT NULL AND "customerEmail" IS NOT NULL));
```

## Catatan

- Kolom yang ditambahkan dari ERD v0.7: `Booking.code`, snapshot durasi dan buffer (SCH-07), `arrivedAt` (SCH-11), metadata pembatalan, `RecoveryContactAttempt.note`, serta `createdAt`/`updatedAt`.
- `DisruptionCause` mengikuti BRP-20 dan API Contract: exception jadwal atau penonaktifan barber.
