# Alur Pembayaran Kasir

Alur tagihan dari layanan selesai sampai lunas, lewat Cash atau QRIS (Payment domain & state machine, PAY-03 sampai PAY-09).

```mermaid
flowchart TD
  A["Booking COMPLETED"] --> B["Payment UNPAID dibuat"]
  B --> C["Masuk daftar tagihan POS"]
  C --> D{"Pilih metode pembayaran"}
  D -->|Cash| E["Kasir menerima uang"]
  E --> F["Record Cash Attempt"]
  F --> G["Payment PAID"]
  D -->|QRIS| H["Create QRIS Attempt"]
  H --> I["Payment PENDING"]
  I --> J{"Hasil QRIS"}
  J -->|Settlement| G
  J -->|Expire / Cancel / Failed| K["Payment UNPAID"]
  K --> C
```

Catatan:

- Hanya satu attempt aktif per Payment (PAY-04), dijaga partial unique index.
- Status QRIS `PAID` hanya dari webhook Midtrans yang tanda tangannya valid (PAY-17), dan status realtime dikirim ke layar kasir lewat SSE (PAY-26).
- QRIS berlaku 15 menit (PAY-24). Pergantian ke Cash menunggu QRIS dipastikan batal atau kedaluwarsa (PAY-07).
