# Domain Integrity Review v1.0 & Conceptual ERD v0.7

16 Des 2026 · @Hantz

## Status dan konteks

Domain Integrity Review v1.0 selesai dengan lima keputusan (DI-01 sampai DI-05), dan Conceptual ERD naik dari v0.6 ke v0.7. Dokumen ini bagian dari Fase 0, Milestone 0.2 (System Design), yang tetap berstatus In Progress sampai ditutup secara eksplisit.

- **Proyek:** Barbershop Booking & POS Platform
- **Dasar:** Integrated Conceptual ERD v0.6, Booking Recovery Policy v1.0, Payment Domain v0.3, Scheduling System v0.4
- **Belum ada:** kode, migration, atau commit. Semua aturan di sini masih tingkat konseptual dan akan diterjemahkan ke logical design.

## Ringkasan keputusan

Dua skenario ternyata sudah dijamin oleh state machine; tiga lainnya menambah aturan dan struktur baru.

| ID | Skenario | Keputusan | Dampak ke ERD |
| --- | --- | --- | --- |
| DI-01 | Booking dibatalkan setelah Payment terbentuk | Tidak mungkin lewat alur normal: `COMPLETED` terminal, `CANCELLED` hanya dari `CONFIRMED` | Tidak ada; aturan transisi dipertegas |
| DI-02 | Service atau Barber dihapus | Hard delete hanya jika belum terhubung data historis; setelah itu hanya `isActive = false` | `Service.isActive` ditambah; FK historis restrict, FK konfigurasi cascade |
| DI-03 | Barber dinonaktifkan saat punya booking mendatang | Booking tidak dibatalkan otomatis; disruption dibuat dalam transaksi yang sama | `BookingDisruption.cause`; `exceptionId` opsional |
| DI-04 | Payment `PAID` tanpa Booking `COMPLETED` | Invariant struktural: Payment hanya lahir di transaksi completion | Tidak ada; larangan membuka kembali `COMPLETED` |
| DI-05 | Reassign atau reschedule menimpa histori | Tabel histori bertipe kuat, append-only | Entitas baru `BookingChange` |

## Rincian keputusan

### DI-01: Pembatalan setelah Payment

Kombinasi Booking `CANCELLED` dengan Payment tidak bisa terjadi, karena Payment hanya ada setelah `COMPLETED`.

- `CANCELLED` hanya dapat dicapai dari `CONFIRMED`.
- `COMPLETED` adalah status terminal; tidak ada transisi keluar darinya.
- Pembatalan tidak pernah menjadi pengganti refund. Refund di luar scope MVP.

### DI-02: Penghapusan Service dan Barber

Hard delete diizinkan hanya selama record belum direferensikan data historis. Setelah itu, `isActive = false` menjadi satu-satunya cara menghapus.

| Jenis relasi | Entitas | Perilaku saat hard delete |
| --- | --- | --- |
| Historis | `Booking`, `BookingChange`, `BookingDisruption` (lewat Booking), `ScheduleException` | Menghalangi penghapusan (restrict) |
| Konfigurasi | `BarberService`, `WorkSchedule` | Ikut terhapus (cascade) |

- **Layanan NestJS** memeriksa keterkaitan lebih dulu dan mengembalikan pesan yang jelas, misalnya "Barber sudah memiliki riwayat booking, nonaktifkan saja."
- **PostgreSQL** menjadi penjaga terakhir lewat foreign key restrict, termasuk saat penghapusan bersamaan dengan booking baru yang masuk.
- **Nonaktif tidak sama dengan batal.** Service atau Barber nonaktif menghentikan booking baru; booking `CONFIRMED` yang ada tetap berlaku, kecuali ditangani lewat DI-03.
- **Tampilan:** katalog publik dan dropdown Admin memfilter `isActive`; detail booking historis tetap menampilkan data nonaktif.

* **Hard delete `Barber` hanya menghapus profil barber.** Akun `User` miliknya tetap ada; menonaktifkan atau menghapus akun itu adalah tindakan terpisah di manajemen user.

### DI-03: Barber dinonaktifkan dengan booking mendatang

Penonaktifan barber dan cuti darurat adalah dua penyebab gangguan berbeda dengan satu proses recovery yang sama.

1. Barber hilang dari availability, dan booking baru ditolak.
2. Booking `CONFIRMED` mendatang tidak dibatalkan otomatis.
3. Sistem membuat `BookingDisruption` dengan `cause = BARBER_DEACTIVATED` untuk tiap booking terdampak.
4. Admin menangani lewat reassign, reschedule, atau pembatalan administratif sesuai Booking Recovery Policy v1.0 (BRP-05 sampai BRP-07).

- Booking `IN_PROGRESS` tidak dipindahkan dan mengikuti BRP-15 (penanganan manual). Booking `COMPLETED` tidak tersentuh.
- Penonaktifan barber dan pembuatan disruption berada dalam satu transaksi database.

### DI-04: Payment tanpa Booking selesai

Payment `PAID` tanpa Booking `COMPLETED` tidak mungkin terjadi, karena Payment hanya dibuat di dalam transaksi completion.

- Koreksi administratif yang membuka kembali `COMPLETED` dilarang selama Payment tidak berstatus `UNPAID`.

### DI-05: Histori reassign dan reschedule

Setiap reassign atau reschedule menulis satu baris `BookingChange` berisi nilai lama dan baru, aktor, alasan, dan waktu.

- Ditulis dalam transaksi yang sama dengan perubahan Booking.
- Append-only: baris tidak pernah diubah atau dihapus.
- Reassign sekaligus reschedule tercatat sebagai satu baris; jenis perubahan diturunkan dari field yang berbeda, tanpa field `changeType`.
- Audit log generik untuk tindakan lain ditunda sampai benar-benar dibutuhkan.

## Perubahan dari v0.6 ke v0.7

Empat entitas berubah dan satu entitas baru ditambahkan; entitas lain tetap seperti v0.6.

| Entitas | Perubahan | Sumber |
| --- | --- | --- |
| `Service` | Tambah `isActive` (belum ada di v0.6) | DI-02 |
| `Barber` | `isActive` tetap; kini satu-satunya cara menghapus setelah ada data historis | DI-02 |
| `BookingDisruption` | Tambah `cause` (`SCHEDULE_EXCEPTION` atau `BARBER_DEACTIVATED`); `exceptionId` menjadi opsional | DI-03 |
| `Booking` | Tambah customerEmail dan accessTokenHash (Booking Access Token Policy v1.0); `COMPLETED` dinyatakan terminal | DI-01, DI-04 |
| `BookingChange` (baru) | Histori reassign dan reschedule: nilai lama dan baru, aktor, alasan, disruption terkait | DI-05 |

`BookingChange` menyimpan juga `oldScheduledEndAt` dan `newScheduledEndAt`, karena `Booking` di v0.6 memiliki `scheduledEndAt` selain `reservedUntil`.

Relasi baru:

- Satu `Booking` memiliki nol atau banyak `BookingChange`.
- Satu `BookingDisruption` dapat diselesaikan oleh nol atau satu `BookingChange`.
- Satu `User` (Admin) melakukan nol atau banyak `BookingChange`.
- Relasi `ScheduleException` ke `BookingDisruption` menjadi opsional.

## Conceptual ERD v0.7

Diagram ini menggantikan Integrated Conceptual ERD v0.6 secara utuh.

```mermaid
erDiagram
    User ||--o| Barber : has_profile

    Barber ||--o{ BarberService : assigned
    Service ||--o{ BarberService : offered

    Barber ||--o{ WorkSchedule : works
    Barber ||--o{ ScheduleException : unavailable
    User ||--o{ ScheduleException : creates

    Barber ||--o{ Booking : handles
    Service ||--o{ Booking : selected

    ScheduleException |o--o{ BookingDisruption : triggers
    Booking ||--o{ BookingDisruption : affected

    BookingDisruption ||--o{ RecoveryContactAttempt : tracks
    User ||--o{ RecoveryContactAttempt : performs

    Booking ||--o{ BookingChange : history
    User ||--o{ BookingChange : performs
    Barber ||--o{ BookingChange : assigned_from
    Barber ||--o{ BookingChange : assigned_to
    BookingDisruption |o--o| BookingChange : resolved_by

    Booking ||--o| Payment : generates_on_completion
    Payment ||--o{ PaymentAttempt : has
    User ||--o{ PaymentAttempt : initiates

    User {
      uuid id PK
      string role
      boolean isActive
    }

    Barber {
      uuid id PK
      uuid userId FK
      boolean isActive
    }

    Service {
      uuid id PK
      string name
      int price
      int durationMinutes
      int bufferMinutes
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
    }

    Booking {
      uuid id PK
      uuid barberId FK
      uuid serviceId FK
      string customerName
      string customerPhone
      string customerEmail
      string accessTokenHash
      int priceSnapshot
      datetime scheduledStartAt
      datetime scheduledEndAt
      datetime reservedUntil
      datetime actualStartAt
      datetime actualEndAt
      string status
    }

    BookingDisruption {
      uuid id PK
      uuid bookingId FK
      string cause
      uuid exceptionId FK "nullable, wajib jika cause = SCHEDULE_EXCEPTION"
      string status
      string resolutionType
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

    RecoveryContactAttempt {
      uuid id PK
      uuid disruptionId FK
      uuid performedBy FK
      string channel
      string outcome
      datetime attemptedAt
    }

    Payment {
      uuid id PK
      uuid bookingId FK,UK
      int amount
      string currency
      string status
      datetime createdAt
      datetime paidAt
    }

    PaymentAttempt {
      uuid id PK
      uuid paymentId FK
      uuid cashierId FK
      string method
      string status
      string providerOrderId
      string providerTransactionId
      datetime createdAt
      datetime completedAt
    }
```

## Catatan untuk logical design

Aturan berikut baru dirinci saat ERD diterjemahkan ke skema Prisma dan PostgreSQL.

- **CHECK constraint** pada `BookingDisruption`: `exceptionId` terisi jika dan hanya jika `cause = SCHEDULE_EXCEPTION`.
- **Perilaku foreign key:** `onDelete: Restrict` untuk relasi historis ke `Service` dan `Barber`; `onDelete: Cascade` untuk `BarberService` dan `WorkSchedule`.
- **Append-only `BookingChange`:** ditegakkan di layer aplikasi untuk MVP; penguatan di tingkat database dievaluasi kemudian.
- **Transaksi:** penonaktifan barber dan pembuatan disruption, serta perubahan Booking dan penulisan `BookingChange`, masing-masing dalam satu transaksi.

## Item terbuka

- [x] Sinkronkan Scheduling System ke v0.4 (SCH-08 sudah diputuskan).
- [x] Koreksi dokumen rekonstruksi: BRP-07, kontrak `booking.create`, dan batas waktu selesai terjadwal.
- [ ] Timezone bisnis dikunci: Asia/Jakarta (SCH-16 di Scheduling v0.4).
- [ ] Batas dikunci 0–60 menit, default 15, untuk `bufferMinutes`.
- [ ] Pembayaran setelah jam tutup diizinkan; POS tidak dibatasi jam operasional (PAY-23).
- [ ] Token akses guest diputuskan (Booking Access Token Policy v1.0, PRD revisi R-01); autentikasi staf diputuskan: access JWT 15 menit + refresh token dirotasi, keduanya di cookie HttpOnly (ADR Staff Authentication Strategy).
- [ ] Finalisasi System Architecture Diagram (masih v0.1).
- [ ] Lengkapi API Contract tRPC dan REST, termasuk operasi recovery, lifecycle booking, dan Admin.
- [ ] Susun Frontend Page Map dan wireframe awal.
- [ ] Tulis Architecture Decision Records (ADR).
