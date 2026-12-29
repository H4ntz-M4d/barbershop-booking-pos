# Completion Transaction

Alur `bookingOps.complete`: menyelesaikan layanan dan membuat tagihan dalam satu transaksi database (PAY-01, PAY-02, ADR-003).

```mermaid
flowchart TD
    A["bookingOps.complete"] --> B["Begin Database Transaction"]
    B --> C["Validate Booking = IN_PROGRESS"]
    C --> D["Update Booking = COMPLETED"]
    D --> E["Record actualEndAt"]
    E --> F["Create Payment = UNPAID"]
    F --> G{"All operations succeed?"}
    G -->|Yes| H["COMMIT"]
    G -->|No| I["ROLLBACK"]
    H --> J["Return Payment to POS"]
    I --> K["Return error and allow retry"]
```

Catatan:

- Langkah C dan D dilakukan sebagai satu conditional update (`updateMany` dengan syarat `status = IN_PROGRESS`). Jika tidak ada baris yang berubah, booking sudah diselesaikan oleh request lain.
- Operasi ini idempoten lewat status: memanggil ulang pada booking yang sudah `COMPLETED` mengembalikan Payment yang sama, tanpa tagihan kedua.
- `Payment.amount` disalin dari `Booking.priceSnapshot`.
