# Scheduling System — Design Specification v0.4

**Project:** Barbershop Booking & POS Platform  
**Milestone:** 0.2 — System Design  
**Status:** Working Draft — Scheduling Policies Approved  
**Menggantikan:** Scheduling System v0.3

> Perubahan dari v0.3: kebijakan jam tutup dan batas shift (SCH-08) disetujui — pelayanan terjadwal wajib selesai dalam jam operasional dan shift, sedangkan buffer boleh melewatinya. Penomoran SCH-08 sampai SCH-15 bergeser karena SCH-08 baru.

## 1. Business & Staff Scheduling

**SCH-01 — Business Operating Hours**

- Barbershop beroperasi setiap hari pukul 09.00–22.00.
- Seluruh interval pelayanan terjadwal harus berada dalam jam operasional.
- Buffer boleh melewati akhir jam operasional.
- Timezone bisnis: **Asia/Jakarta (UTC+07:00)**, lihat SCH-16.

**SCH-02 — Barber Work Schedule**

- Setiap barber memiliki jadwal kerja individual.
- Barber tidak harus bekerja selama seluruh jam operasional bisnis.
- Jadwal memiliki kemungkinan pengecualian, seperti cuti, libur, dan waktu istirahat.
- Seluruh interval pelayanan terjadwal harus berada dalam satu periode kerja barber yang tersedia.
- Buffer diperbolehkan melewati akhir shift atau periode kerja barber.

## 2. Booking Time Allocation

**SCH-03 — Booking Start Interval**

Customer dapat memilih waktu mulai dalam interval 15 menit, misalnya 09.00, 09.15, 09.30, dan 09.45.

**SCH-04 — Service Duration**

- Durasi pelayanan ditentukan berdasarkan konfigurasi layanan di database.
- Backend menghitung waktu selesai terjadwal.

`scheduledEndAt = scheduledStartAt + durationMinutes`

**SCH-05 — Service Buffer**

- Setiap layanan memiliki `bufferMinutes`.
- Default buffer: 15 menit.
- Admin dapat mengubah buffer setiap layanan.
- Rentang nilai yang diizinkan: **0–60 menit** (inklusif). Buffer boleh bernilai 0, tetapi tidak boleh negatif atau melebihi 60.
- Batas ini dijaga oleh validasi backend (Zod) dan CHECK constraint di database.
- Buffer tidak otomatis menambah harga layanan.

**SCH-06 — Reserved Interval**

Backend menghitung:

`reservedUntil = scheduledEndAt + bufferMinutes`

Interval yang diblokir:

`[scheduledStartAt, reservedUntil)`

Interval ini digunakan untuk availability dan pencegahan overlapping bookings.

**SCH-07 — Booking Snapshot**

Saat booking dibuat, sistem menyimpan snapshot:

- `durationMinutesSnapshot`
- `bufferMinutesSnapshot`
- `priceSnapshot`

Perubahan konfigurasi layanan tidak otomatis mengubah reservasi yang telah dibuat.

## 3. Closing Time & Shift Boundaries

**SCH-08 — Closing Time Policy (Approved)**

Booking valid apabila:

1. `scheduledStartAt` berada dalam jam operasional dan periode kerja barber.
2. `scheduledEndAt` tidak melewati akhir jam operasional.
3. `scheduledEndAt` tidak melewati akhir periode kerja barber.
4. `reservedUntil` boleh melewati akhir jam operasional maupun akhir shift barber.
5. Reserved interval tetap digunakan sepenuhnya untuk mendeteksi konflik booking.

Contoh: barber selesai shift pukul 22.00, Haircut 30 menit dimulai pukul 21.30 dengan buffer 15 menit. Maka `scheduledEndAt = 22.00` dan `reservedUntil = 22.15`. Booking diperbolehkan selama seluruh validasi lain terpenuhi.

Buffer yang melewati akhir shift tidak otomatis menjadi kewajiban overtime, karena merupakan alokasi cadangan, bukan waktu aktual pelayanan.

Business validation (NestJS) memeriksa `scheduledEndAt` terhadap jam tutup dan akhir periode kerja. Database tidak membatasi `reservedUntil` terhadap jam tutup.

## 4. Availability & Data Integrity

**SCH-09 — Availability Validation**

Sebuah booking hanya dapat dibuat jika:

1. Waktu mulai mengikuti interval 15 menit dan belum lewat.
2. Layanan dan barber aktif.
3. Barber dapat melayani layanan yang dipilih.
4. Interval pelayanan terjadwal sesuai dengan jam operasional dan jadwal kerja barber.
5. Reserved interval tidak overlap dengan booking lain yang masih memblokir slot.

**SCH-10 — Concurrency Protection**

- Backend melakukan availability validation.
- PostgreSQL menjadi lapisan terakhir untuk menjaga integritas overlap.
- Exclusion constraint dirancang berdasarkan kesamaan barber dan reserved interval.
- `CONFIRMED`, `IN_PROGRESS`, dan `COMPLETED` memblokir interval.
- `CANCELLED` dan `NO_SHOW` tidak memblokir interval.
- Detail SQL dan Prisma migration ditentukan pada tahap implementasi terkait.

## 5. Actual Service Tracking

**SCH-11 — Actual Time**

Sistem mencatat:

- `arrivedAt`: waktu check-in customer.
- `actualStartAt`: waktu pelayanan benar-benar dimulai.
- `actualEndAt`: waktu pelayanan selesai.

Timestamp aktual dicatat oleh backend berdasarkan tindakan staf yang berwenang.

**SCH-12 — Service Overrun**

- Pelayanan aktual dapat berlangsung melebihi estimasi maupun buffer.
- Actual time tidak otomatis mengubah scheduled time atau reserved interval.
- Keterlambatan tidak otomatis menggeser booking berikutnya.
- Dashboard staf dapat menampilkan keterlambatan operasional.
- Penanganan customer yang terdampak dilakukan secara manual oleh staf berwenang.

**SCH-13 — Early Completion**

Jika pelayanan selesai lebih cepat, reserved interval tidak otomatis dipersingkat.

## 6. Cancellation & No-Show

**SCH-14 — Cancellation**

Customer dapat membatalkan booking sebelum waktu mulai terjadwal. Booking yang dibatalkan melepaskan reserved interval.

**SCH-15 — No-Show**

- Toleransi keterlambatan adalah 15 menit setelah jadwal mulai.
- Status `NO_SHOW` ditetapkan secara manual oleh Barber (booking miliknya), Kasir, atau Admin.
- Operasi `bookingOps.markNoShow` baru diterima setelah toleransi habis (`now ≥ scheduledStartAt + 15 menit`); sebelum itu backend menolaknya. Layar kasir dan barber hanya menampilkan tombol No-show setelah batas tersebut. (Approved 25 Des 2026)
- Customer yang sudah check-in tidak boleh ditandai `NO_SHOW` hanya karena barber terlambat melayani.

## 7. Time Representation

**SCH-16 — Business Timezone (Approved)**

- Timezone bisnis adalah `Asia/Jakarta` (UTC+07:00, tanpa daylight saving time).
- Seluruh instant waktu (`scheduledStartAt`, `reservedUntil`, `actualStartAt`, `createdAt`, dan sejenisnya) disimpan sebagai `timestamptz`, yang secara internal tersimpan dalam UTC.
- Jam operasional (09.00–22.00) dan `WorkSchedule` (`startTime`, `endTime`) adalah waktu lokal yang ditafsirkan dalam `Asia/Jakarta`.
- Interval mulai 15 menit, penentuan hari (`dayOfWeek`), dan batas jam tutup dihitung pada waktu lokal `Asia/Jakarta`.
- Input API berupa timestamp ISO 8601 dengan offset eksplisit (misalnya `2026-11-20T10:00:00+07:00`); backend menormalkannya sebelum validasi.
- Tampilan frontend menggunakan `Asia/Jakarta`, bukan timezone perangkat pengguna.

## 8. Booking Window

**SCH-17 — Booking Horizon (Approved)**

Booking hanya dapat dibuat untuk tanggal paling jauh 30 hari ke depan, dihitung dari tanggal hari ini dalam Asia/Jakarta.

**SCH-18 — Minimum Lead Time (Approved)**

- Booking online harus dimulai paling cepat 30 menit dari waktu sekarang.
- Booking walk-in oleh kasir atau Admin dikecualikan; waktu mulainya cukup belum lewat.
- Slot yang kurang dari 30 menit dari sekarang tetap ditampilkan sebagai tidak tersedia di `availability.slots`.

## 9. Service Start & Schedule Changes

**SCH-19 — Early Start (Approved)**

- Pelayanan boleh dimulai paling cepat 15 menit sebelum `scheduledStartAt`, pada tanggal yang sama.
- Mulai lebih awal tidak mengubah scheduled time maupun reserved interval.
- Satu barber hanya boleh memiliki satu booking `IN_PROGRESS`, dijaga partial unique index di database.

**SCH-20 — In-Person Reschedule (Approved)**

- Kasir atau Admin dapat memindahkan jadwal booking `CONFIRMED` atas permintaan atau persetujuan customer, misalnya memajukan jadwal ketika customer datang jauh lebih awal dan barber kosong.
- Jadwal baru divalidasi dengan seluruh aturan slot, kecuali jeda minimum 30 menit (SCH-18). Batas 30 hari ke depan tetap berlaku.
- Setiap perubahan dicatat di `BookingChange`, dan customer yang memiliki email menerima pemberitahuan lewat outbox.
- Booking yang memiliki disruption terbuka dipindahkan lewat jalur recovery, bukan lewat operasi ini.

**SCH-21 — Weekly Schedule Change (Approved)**

- Admin dapat mengganti jadwal kerja mingguan barber kapan saja.
- Jadwal baru langsung berlaku untuk availability dan booking baru.
- Booking `CONFIRMED` yang sudah ada tetap berlaku walaupun jatuh di luar jadwal baru; barber tetap melayaninya. Tidak ada disruption yang dibuat.
- Sistem mengembalikan daftar booking yang jatuh di luar jadwal baru sebagai peringatan untuk Admin. Jika barber memang tidak bisa hadir, Admin membuat ScheduleException.

## 10. Pending Design Decisions

Tidak ada keputusan bisnis yang tertunda. Ketentuan check-in dan keterlambatan tercakup oleh SCH-11, SCH-15, SCH-19, dan SCH-20. Database constraints dan schema dirinci di Prisma Schema v0.1; penulisan migration dilakukan pada fase implementasi.
