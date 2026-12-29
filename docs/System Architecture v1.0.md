# System Architecture v1.0

28 Des 2026 · @Hantz

Barbershop Booking & POS Platform berjalan sebagai satu frontend Nuxt 4 dan satu backend NestJS modular monolith dengan satu database PostgreSQL. Dua sistem luar terhubung ke backend: server SMTP untuk email dan Midtrans untuk QRIS. Versi ini menggantikan Architecture Diagram v0.1 dan merangkum ADR-001 sampai ADR-012.

## Diagram arsitektur

![Diagram: Semua aturan bisnis di NestJS; PostgreSQL penjaga terakhir integritas (arsitektur sistem · 1 frontend, 1 backend, 1 database, 2 sistem luar)](images/chart-e22b724b566726a6.png)

+ Browser customer · HP, tanpa akun, link token dari email
+ Browser staf · Kasir, Barber, Admin, cookie sesi
+ Nuxt 4 · apps/web
  + Halaman publik dirender di server (SSR)
  + Area staf client-only · tRPC client · subscription SSE
+ NestJS modular monolith · apps/api
  + tRPC router · 60 operasi, input divalidasi Zod
  + REST controller · webhook · /auth/refresh · /health
  + Modul domain (service NestJS) (highlighted)
    + Catalog · Availability · Booking · BookingOps
    + Payment · Recovery · Admin · Auth
  + Event bus in-process · Payment → subscription kasir
  + Outbox worker · tiap 10 detik · retry 1, 5, 30 menit
+ Midtrans Core API · buat, batal, cek QRIS · kirim webhook
+ Server SMTP · email ke customer
+ PostgreSQL
  + Data · exclusion constraint · partial unique index
  + EmailOutbox · IdempotencyRecord · RefreshToken
+ Browser customer → Nuxt 4 · apps/web
+ Browser staf → Nuxt 4 · apps/web
+ Nuxt 4 · apps/web → tRPC router: tRPC + SSE
+ tRPC router → Modul domain (service NestJS)
+ REST controller → Modul domain (service NestJS)
+ Midtrans Core API → REST controller
+ Modul domain (service NestJS) → Midtrans Core API: Core API
+ Modul domain (service NestJS) → Event bus in-process: emit
+ Outbox worker → Server SMTP
+ NestJS modular monolith · apps/api → PostgreSQL: Prisma

Panah menunjukkan arah panggilan. Midtrans dipanggil oleh modul Payment dan memanggil balik lewat webhook; SMTP hanya dipanggil oleh outbox worker.

## Komponen

Setiap komponen punya satu tanggung jawab utama. Aturan bisnis hanya tinggal di modul domain NestJS; komponen lain meneruskan, menyimpan, atau mengirim.

| Komponen | Tanggung jawab | ADR |
| --- | --- | --- |
| Browser customer | Wizard booking dan halaman akses booking dari HP, tanpa akun | 005, 011 |
| Browser staf | Area Kasir, Barber, dan Admin; sesi lewat cookie `HttpOnly` | 006 |
| Nuxt 4 (`apps/web`) | Halaman publik SSR, area staf client-only; tRPC client dan subscription SSE | 002, 010, 011 |
| tRPC router | 60 operasi untuk aplikasi sendiri; validasi input dengan Zod | 002 |
| REST controller | `POST /webhooks/midtrans`, `POST /auth/refresh`, `GET /health` | 002, 006, 009 |
| Modul domain | Catalog, Availability, Booking, BookingOps, Payment, Recovery, Admin, Auth; semua aturan bisnis dan transaksi | 001, 003 |
| Event bus in-process | Meneruskan perubahan status pembayaran ke subscription kasir | 010 |
| Outbox worker | Mengambil EmailOutbox setiap 10 detik dan mengirimnya ke SMTP, dengan retry 1, 5, dan 30 menit | 008 |
| PostgreSQL | Data, exclusion constraint dan partial unique index, outbox, idempotency record, refresh token | 003, 004, 007, 008 |
| Server SMTP | Mengirim email konfirmasi booking dan pemberitahuan perubahan | 008 |
| Midtrans Core API | Membuat, membatalkan, dan mengecek transaksi QRIS; mengirim webhook | 009 |
| `packages/shared` | Schema Zod, tipe, kode error, dan enum yang dipakai frontend dan backend | 012 |

Outbox worker dan event bus berjalan di dalam proses NestJS yang sama, sehingga MVP cukup satu deployment backend.

## Alur utama

**Booking online dan email akses**

1. Customer memilih layanan, barber, dan slot; Nuxt memanggil `availability.slots`.
2. Nuxt memanggil `booking.create` dengan `idempotencyKey`. Dalam satu transaksi, modul Booking menyimpan Booking, EmailOutbox (token terenkripsi), dan IdempotencyRecord. Exclusion constraint menolak slot yang bertabrakan.
3. Customer melihat halaman “Booking diterima” dengan kode booking.
4. Dalam 10 detik, outbox worker mengirim email berisi link `/booking/akses#t=<token>` lewat SMTP.
5. Saat link dibuka, Nuxt membaca token dari fragment di browser dan memanggil `booking.accessByToken`.

**Pembayaran QRIS dan status realtime**

1. Barber atau kasir memanggil `bookingOps.complete`: Booking menjadi `COMPLETED` dan Payment `UNPAID` dibuat dalam satu transaksi.
2. Kasir membuka halaman pembayaran; Nuxt berlangganan status Payment itu lewat SSE.
3. Kasir memilih QRIS. Modul Payment menyimpan PaymentAttempt, lalu memanggil Midtrans Core API di luar transaksi database dan menyimpan QR yang berlaku 15 menit.
4. Customer membayar. Midtrans memanggil `POST /webhooks/midtrans`; backend memverifikasi tanda tangan, lalu mengubah attempt menjadi `SUCCEEDED` dan Payment menjadi `PAID` dalam satu transaksi.
5. Modul Payment memancarkan event; subscription mengirim status `PAID` ke layar kasir, lalu kasir mencetak struk.

Pembayaran tunai melewati langkah 3 sampai 5: kasir mengonfirmasi uang diterima, dan Payment langsung `PAID`.

## Batas kepercayaan

- **Browser tidak dipercaya.** Harga, durasi, status, dan hak akses ditentukan backend; input yang tidak dikenal ditolak Zod.
- **Webhook dipercaya hanya setelah tanda tangannya cocok** dengan server key Midtrans.
- **Rahasia hanya ada di environment backend:** server key Midtrans, kredensial SMTP, kunci AES, dan secret JWT. Nuxt tidak memegang satu pun.
- **Penjagaan route di Nuxt hanya untuk kenyamanan;** setiap operasi tetap mengecek role di backend.

## Perubahan dari Architecture Diagram v0.1

| Bagian | v0.1 | v1.0 |
| --- | --- | --- |
| Modul domain | Auth, Catalog, Scheduling, Booking, Payment | Catalog, Availability, Booking, BookingOps, Payment, Recovery, Admin, Auth |
| REST | Webhook Midtrans dan “kebutuhan HTTP konvensional” | Tepat tiga endpoint: webhook, refresh token, health check |
| Email | Belum ada | Outbox di PostgreSQL + worker + SMTP |
| Realtime | Belum ada | tRPC subscription di atas SSE + event bus in-process |
| Rendering Nuxt | Belum ditentukan | SSR publik, client-only staf |
