# Barbershop Booking \& POS Platform

**Product Requirements Document (PRD)**

- **Version:** 0.1
- **Date:** 17 November 2026
- **Status:** Approved — Milestone 0.1
- **Project Type:** Single-Business Booking \& Point of Sale Platform

## 1\. Product Overview

Aplikasi web untuk mengelola reservasi layanan barbershop, jadwal barber, operasional pelayanan, serta pembayaran di kasir melalui Cash dan Midtrans QRIS.

**Problem Statement**

Barbershop membutuhkan sistem terintegrasi untuk mengurangi konflik reservasi, mempermudah pengelolaan jadwal staf, dan memastikan pembayaran pelanggan tercatat secara akurat.

**Product Goal**

Menyediakan pengalaman booking mandiri bagi customer sekaligus sistem operasional terpusat bagi barber, cashier, dan admin.

## 2\. Target Users

| Role | Tanggung Jawab |
| --- | --- |
| Customer (Guest) | Melihat layanan, memilih barber dan jadwal, membuat serta membatalkan booking sesuai aturan |
| Barber | Melihat jadwal dan memperbarui status pelayanan |
| Cashier | Mencari booking, melihat tagihan, dan memproses pembayaran |
| Admin | Mengelola layanan, harga, barber, jadwal, booking, dan laporan |

Customer tidak wajib membuat akun. Pengguna internal menggunakan authentication dan role-based authorization.

## 3\. Business Rules — Approved

**BR-01 — Jam Operasional**

- Barbershop beroperasi setiap hari pukul **09.00–22.00**.
- Seluruh durasi layanan harus berada dalam jam operasional.
- Availability harus memperhitungkan jadwal individual barber, booking aktif, serta pengecualian jadwal.

**BR-02 — Booking**

- Customer memilih satu layanan dan satu barber untuk setiap booking.
- Setiap booking memiliki kode identifikasi.
- Booking yang dikonfirmasi memblokir interval pelayanan barber terkait.
- Booking aktif yang memiliki interval waktu saling overlap untuk barber yang sama harus dicegah, termasuk pada permintaan concurrent.

**BR-03 — Pembatalan**

- Customer dapat membatalkan booking hanya jika waktu saat pembatalan lebih awal daripada waktu mulai terjadwal.
- Pada atau setelah waktu mulai terjadwal, pembatalan mandiri ditolak.
- Booking yang berhasil dibatalkan melepaskan slot reservasi.
- Mekanisme otorisasi pembatalan tanpa akun akan dirancang dengan aman.

**BR-04 — Pelayanan**

- Barber dapat memperbarui progres pelayanan sesuai kewenangan.
- Booking dan pembayaran mempunyai lifecycle yang terpisah.
- Layanan selesai tidak otomatis berarti pembayaran lunas.

**BR-05 — Pembayaran**

- Pembayaran dilakukan setelah pelayanan selesai.
- Cashier dapat memproses Cash atau Midtrans QRIS.
- Nominal tagihan berasal dari data booking yang tersimpan, bukan nominal yang bebas ditentukan frontend.
- Cash dinyatakan lunas setelah penerimaan uang dikonfirmasi kasir berwenang.
- QRIS dinyatakan lunas hanya setelah status pembayaran diverifikasi melalui Midtrans.
- Notifikasi pembayaran harus diproses secara idempotent.

## 4\. MVP Scope

**In Scope**

1. Public service catalog dan informasi harga.
2. Manajemen layanan dan barber.
3. Staff scheduling dan availability.
4. Guest booking dan pembatalan sesuai aturan.
5. Authentication dan authorization pengguna internal.
6. Backoffice management.
7. Cashier POS dan pencarian booking.
8. Cash payment.
9. Midtrans QRIS payment dan webhook.
10. Riwayat transaksi dan laporan sederhana.

**Out of Scope**

- Multi-tenant dan multi-cabang.
- Customer account dan loyalty program.
- Pembayaran online saat membuat booking.
- Booking beberapa layanan dalam satu reservasi.
- Subscription billing.
- Native mobile application.
- Sinkronisasi kalender eksternal.

## 5\. High-Level User Flow

**Customer:** Pilih layanan → Pilih barber → Pilih tanggal dan slot → Konfirmasi booking → Terima kode booking.

**Barber:** Lihat jadwal → Mulai pelayanan → Selesaikan pelayanan.

**Cashier:** Cari booking → Periksa tagihan → Pilih Cash atau QRIS → Verifikasi pembayaran → Catat transaksi lunas.

**Admin:** Kelola layanan, staf, jadwal, reservasi, dan laporan.

## 6\. Acceptance Criteria

| ID | Acceptance Criteria |
| --- | --- |
| AC-01 | Booking di luar jam operasional ditolak |
| AC-02 | Layanan yang melewati pukul 22.00 ditolak |
| AC-03 | Slot di luar jadwal barber tidak tersedia |
| AC-04 | Booking aktif dengan interval bertabrakan untuk barber yang sama dicegah |
| AC-05 | Pembatalan sebelum waktu terjadwal berhasil |
| AC-06 | Pembatalan pada atau setelah waktu terjadwal ditolak |
| AC-07 | Booking yang dibatalkan melepaskan slot |
| AC-08 | Kasir dapat menampilkan tagihan booking yang selesai dilayani |
| AC-09 | Cash payment tercatat setelah konfirmasi penerimaan uang |
| AC-10 | QRIS payment tidak dinyatakan lunas saat masih pending |
| AC-11 | Notifikasi Midtrans yang berulang tidak menggandakan pembayaran |
| AC-12 | Pengguna tanpa permission tidak dapat mengakses operasi administratif |

## 7\. Technology \& Architecture Decisions

- **Frontend:** Vue 3, Nuxt 4, Nuxt UI, Tailwind CSS.
- **Backend:** NestJS dengan hybrid tRPC dan RESTful API.
- **Database:** PostgreSQL.
- **ORM:** Prisma.
- **Language:** TypeScript strict.
- **Repository:** pnpm workspaces + Turborepo.
- **Payment Gateway:** Midtrans QRIS.
- **Architecture:** Modular Monolith.

NestJS menjadi pemilik business logic. tRPC digunakan terutama untuk komunikasi frontend–backend, sedangkan REST digunakan untuk integrasi eksternal seperti Midtrans webhook.

API contract disusun terlebih dahulu; implementasi business API dilakukan setelah Frontend Foundation, menggunakan kebutuhan UI dan aturan bisnis yang disepakati.

## 8\. Pending Design Decisions

Hal-hal berikut sengaja belum dikunci dan akan diputuskan pada tahap desain yang relevan:

- Timezone bisnis dan representasi waktu.
- Detail status booking, no-show, dan payment state machine.
- Mekanisme token pembatalan guest booking.
- Pengecualian jam kerja dan jadwal istirahat barber.
- Strategi autentikasi JWT, cookie, dan session.
- Integrasi adapter tRPC dengan NestJS.
- Detail schema database, ERD, dan API contracts.
- Strategi concurrency control dan payment recovery.

Keputusan tersebut tidak menghalangi penutupan Milestone 0.1.

## 9\. Milestone Sign-off

**Milestone 0.1 — Completed**

Problem statement, product goals, personas, MVP scope, core business flow, business rules awal, dan acceptance criteria telah disepakati.

Dokumen ini menjadi baseline PRD v0.1. Perubahan berikutnya harus dicatat sebagai revisi agar keputusan produk tetap konsisten.

## 10\. Revision Log

**R-01 — Booking Access & Confirmation Email** (16 Desember 2026, Milestone 0.2)

- **In Scope bertambah:** email konfirmasi booking, halaman lihat detail booking dengan token, dan unduhan detail booking.
- **Customer flow menjadi:** Pilih layanan → Pilih barber → Pilih tanggal dan slot → Isi nama, nomor HP, dan email → Konfirmasi booking → Terima detail booking dan link akses (halaman konfirmasi + email).
- `customerEmail` wajib untuk booking online.
- Mekanisme otorisasi pembatalan tanpa akun (BR-03) diputuskan: token akses booking, dirinci di Booking Access Token Policy v1.0.
- WhatsApp/SMS gateway tetap di luar scope MVP.

**R-02 — Operasional Staf & Penutupan Desain** (29 Desember 2026, Milestone 0.2)

- **Walk-in:** Kasir atau Admin dapat membuat booking untuk customer yang datang langsung (`source = WALK_IN`). Nama, nomor HP, dan email opsional; jeda minimum 30 menit tidak berlaku.
- **BR-04 diperluas:** selain Barber (untuk booking miliknya), Kasir dan Admin dapat melakukan check-in, memulai, menyelesaikan, dan menandai no-show untuk semua barber.
- **No-show:** baru dapat ditandai 15 menit setelah jadwal mulai (SCH-15).
- **Reschedule di tempat:** Kasir atau Admin dapat memindahkan jadwal atas persetujuan customer (SCH-20).
- **Nomor HP wajib** untuk booking online, bersama email.
- **Akun staf:** tidak ada lupa password mandiri; Admin membuat password sementara (ADR — Staff Authentication Strategy).
- **Pending Design Decisions (§8) terjawab:** timezone → Scheduling v0.4 (SCH-16); status booking, no-show, dan payment → Scheduling v0.4 dan Payment domain & state machine; token pembatalan → Booking Access Token Policy v1.0; pengecualian jadwal → Booking Recovery Policy; autentikasi → ADR — Staff Authentication Strategy; adapter tRPC → ADR-002 (detail pemasangan di Fase 1); schema, ERD, dan API → Prisma Schema v0.1, ERD v0.8, API Contract v0.1; concurrency dan payment recovery → ADR-003 dan ADR-009.