# Payment Domain & State Machine — Specification v0.3

**Project:** Barbershop Booking & POS Platform  
**Milestone:** 0.2 — System Design  
**Status:** Approved — Milestone 0.2 ditutup 29 Desember 2026

## 1. Payment Lifecycle

**PAY-01 — Payment Eligibility**

Pembayaran hanya dapat dilakukan setelah booking berstatus `COMPLETED`.

**PAY-02 — Invoice Amount**

Nominal tagihan diperoleh dari `priceSnapshot` booking dan disimpan dalam satuan Rupiah sebagai integer. Frontend tidak boleh menentukan nominal tagihan.

**PAY-03 — Payment Status**

Status tagihan:

- `UNPAID`: Belum lunas, tidak ada attempt aktif.
- `PENDING`: Terdapat attempt aktif atau proses verifikasi yang belum selesai.
- `PAID`: Tagihan telah dilunasi secara sah.

**PAY-04 — Payment Attempts**

Satu Payment dapat memiliki beberapa PaymentAttempt, tetapi hanya satu attempt yang boleh aktif pada satu waktu.

**PAY-05 — Successful Payment**

Payment menjadi `PAID` apabila:

- Kasir berwenang mengonfirmasi bahwa pembayaran Cash telah diterima; atau
- Backend memverifikasi pembayaran QRIS berhasil melalui Midtrans.

**PAY-23 — Payment Outside Operating Hours (Approved)**

- Jam operasional (09.00–22.00) hanya membatasi pembuatan booking, bukan penyelesaian layanan atau pemrosesan pembayaran.
- Booking boleh menjadi `COMPLETED` dan Payment boleh diproses setelah jam tutup, selama Payment berstatus `UNPAID` atau `PENDING`.
- Payment `UNPAID` tidak kedaluwarsa otomatis. Tagihan yang belum dibayar tetap tampil di POS sampai ditindaklanjuti.
- Laporan harian mengelompokkan pembayaran berdasarkan tanggal `paidAt` dalam timezone `Asia/Jakarta`.

## 2. Payment Method Switching

**PAY-06 — QRIS to Cash (Approved)**

Kasir dapat meminta pergantian dari QRIS menjadi Cash.

**PAY-07 — Cancellation Process**

Sistem harus:

1. Memeriksa status Payment dan attempt aktif.
2. Mencegah pembuatan attempt pembayaran lain selama proses pembatalan.
3. Meminta pembatalan transaksi QRIS melalui Midtrans jika masih memenuhi syarat.
4. Memverifikasi status akhir QRIS.
5. Membuka pilihan Cash hanya setelah QRIS dipastikan batal, kedaluwarsa, atau gagal secara final.

**PAY-08 — QRIS Already Settled**

Jika QRIS telah `settlement`, Payment harus dicatat sebagai `PAID` melalui QRIS. Cash tidak boleh diterima sebagai pelunasan kedua.

**PAY-09 — Uncertain Provider Status**

Jika status QRIS tidak dapat dipastikan, Payment tetap `PENDING` dan attempt masuk proses verifikasi. Pergantian metode diblokir sampai hasilnya jelas.

**PAY-10 — Cancellation Failure**

Kegagalan Cancel API tidak secara otomatis berarti transaksi QRIS berhasil ataupun gagal. Sistem harus memeriksa status otoritatif transaksi.

## 3. Data Integrity

**PAY-11 — Idempotency**

Request Cash, QRIS, dan webhook berulang tidak boleh menyebabkan pencatatan pelunasan ganda.

**PAY-12 — Unique Provider Reference**

Setiap QRIS attempt memiliki `providerOrderId` yang unik.

**PAY-13 — Concurrency Protection**

Operasi pencatatan pembayaran, pergantian metode, dan pemrosesan webhook harus mempertimbangkan perubahan status bersamaan.

**PAY-14 — Atomic Local Updates**

Pembaruan Payment, PaymentAttempt, dan catatan pembayaran terkait harus konsisten dalam database transaction.

**PAY-15 — External API Boundary**

Panggilan ke Midtrans bukan bagian dari transaksi PostgreSQL. Kegagalan jaringan harus ditangani melalui persisted state, retry yang aman, dan rekonsiliasi.

## 4. Security

**PAY-16 — Cashier Authorization**

Hanya pengguna dengan permission yang sesuai yang boleh mencatat Cash atau meminta pergantian metode.

**PAY-17 — Midtrans Verification**

Webhook harus diverifikasi, termasuk signature, provider reference, dan nominal transaksi.

**PAY-18 — Payment Integrity**

Status atau nominal pembayaran yang dikirim frontend tidak dapat digunakan sebagai bukti pembayaran berhasil.

**PAY-19 — Audit Trail**

Sistem mencatat siapa yang melakukan operasi, waktu tindakan, metode pembayaran, dan perubahan status penting.

## 5. Recovery & Reconciliation

**PAY-20 — Duplicate or Delayed Webhook**

Webhook yang berulang atau terlambat harus diproses secara idempotent tanpa menurunkan status pembayaran secara tidak sah.

**PAY-21 — Uncertain Status**

Attempt dengan hasil tidak pasti harus dapat direkonsiliasi melalui Midtrans Status API.

**PAY-22 — Unexpected Settlement**

Jika ditemukan pembayaran Midtrans yang berhasil ketika sistem telah mencatat pembayaran lain, transaksi tidak boleh diabaikan atau dianggap otomatis terselesaikan. Sistem harus mencatat konflik keuangan untuk investigasi dan kemungkinan refund.

## 6. POS Operations

**PAY-24 — QRIS Expiry (Approved)**

QRIS attempt berlaku 15 menit sejak dibuat, dikirim ke Midtrans sebagai custom expiry. Durasi ini memberi ruang untuk HP, jaringan, atau aplikasi pembayaran customer yang lambat.

**PAY-25 — Cash Tendered & Change (Approved)**

Pembayaran Cash mencatat uang yang diterima (`amountReceived`, harus ≥ nominal tagihan) dan kembalian yang dihitung backend (`changeAmount`). Data ini dipakai untuk struk dan pencocokan laci kas.

**PAY-26 — Realtime Payment Status (Approved)**

Layar kasir menerima perubahan status attempt secara realtime melalui tRPC subscription di atas Server-Sent Events (SSE). Setelah koneksi tersambung kembali, layar mengambil status terkini lewat query agar tidak ada perubahan yang terlewat.

**PAY-27 — Printable Receipt (Approved)**

Kasir dapat mencetak struk dari browser setelah Payment `PAID`. Data struk diambil dari detail tagihan; tidak ada struk email di MVP.

## 7. MVP Boundaries

Termasuk:

- Cash payment.
- QRIS payment.
- QRIS cancellation.
- Pergantian QRIS ke Cash.
- Payment status verification.
- Webhook processing.
- Idempotency dan rekonsiliasi dasar.

Belum termasuk:

- Refund otomatis.
- Split payment.
- Partial payment.
- Payment installments.
- Automatic financial settlement reporting.

**Seluruh kebijakan pembayaran telah disetujui.** Database constraint dirinci di Prisma Schema v0.1 (partial unique index satu attempt aktif per Payment), dan operasinya di API Contract v0.1 modul Payment & POS.
