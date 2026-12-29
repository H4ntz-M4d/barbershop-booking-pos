# Architecture Decision Records v1.0

25 Des 2026 · @Hantz

Dua belas keputusan arsitektur Barbershop Booking & POS Platform yang diambil selama Milestone 0.2 dicatat di sini. Setiap ADR berisi konteks, opsi yang dipertimbangkan, keputusan, dan konsekuensinya. Aturan bisnis yang rinci tetap tinggal di dokumen sumbernya; ADR hanya menjelaskan mengapa bentuk sistemnya seperti ini.

ADR-001 sampai ADR-012 berstatus **Disetujui** per 25 Desember 2026. ADR-013 berstatus Diusulkan: opsional, dikerjakan setelah proyek selesai. Keputusan yang berubah nanti tidak menimpa ADR lama: ADR baru dibuat dan ADR lama ditandai *Digantikan oleh ADR-xxx*.

| ADR | Keputusan | Dokumen terkait |
| --- | --- | --- |
| 001 | Modular monolith di NestJS | System Architecture Diagram |
| 002 | tRPC untuk aplikasi, REST hanya untuk 3 endpoint | API Contract v0.1 |
| 003 | PostgreSQL menjadi penjaga terakhir integritas jadwal | Scheduling v0.4, ERD v0.7 |
| 004 | Waktu disimpan `timestamptz`, ditafsirkan di Asia/Jakarta | Scheduling v0.4 (SCH-16) |
| 005 | Guest mengakses booking lewat token di URL fragment | Booking Access Token Policy v1.0 |
| 006 | Staf memakai access JWT + refresh token berotasi | ADR — Staff Authentication Strategy |
| 007 | `booking.create` dilindungi idempotency record | API Contract v0.1 |
| 008 | Email dikirim lewat transactional outbox | ERD v0.7 (EmailOutbox) |
| 009 | Payment dipisah dari PaymentAttempt; webhook sebagai sumber kebenaran | Payment domain & state machine |
| 010 | Status pembayaran realtime lewat tRPC subscription di atas SSE | API Contract v0.1 |
| 011 | Halaman publik SSR, area staf client-only | Frontend Page Map v0.1 |
| 012 | Monorepo pnpm workspaces + Turborepo | Rencana Fase 1 |
| 013 | *(Opsional, pasca-proyek)* Belajar message broker di sandbox, lalu job queue Redis + BullMQ | ADR-008 |

## ADR-001 — Modular monolith

**Keputusan:** backend dibangun sebagai satu aplikasi NestJS yang dibagi menjadi modul berbatas jelas: Catalog, Availability, Booking, BookingOps, Payment, Recovery, Admin, dan Auth. Semuanya memakai satu database PostgreSQL.

**Konteks.** Proyek ini satu bisnis, satu cabang, dikerjakan satu developer, dan menjadi proyek belajar. Booking dan pembayaran butuh transaksi yang konsisten: misalnya `complete` mengubah status booking dan membuat tagihan dalam satu transaksi.

**Opsi yang dipertimbangkan.**

- **Microservices.** Setiap domain punya service dan database sendiri. Ditolak: transaksi lintas domain menjadi saga, deployment dan observability berlipat, tanpa kebutuhan skala yang membenarkannya.
- **Monolith tanpa batas modul.** Paling cepat di awal, tetapi controller dan service cenderung saling memanggil sembarangan.
- **Modular monolith (dipilih).** Satu proses dan satu transaksi database, dengan batas modul yang bisa dipecah kelak bila perlu.

**Konsekuensi.**

- Satu modul hanya memanggil modul lain lewat service publiknya, tidak membaca tabel modul lain secara langsung.
- Satu deployment, satu pool koneksi, satu migration history.
- Bila suatu saat realtime atau worker perlu dipisah, batas modul sudah ada; event in-process diganti LISTEN/NOTIFY atau message broker.

## ADR-002 — Transport hybrid tRPC + REST

**Keputusan:** frontend Nuxt berbicara dengan backend lewat tRPC. REST hanya dipakai untuk tiga endpoint: `POST /webhooks/midtrans`, `POST /auth/refresh`, dan `GET /health`. Dari 63 operasi di API Contract v0.1, 60 adalah tRPC.

**Konteks.** Frontend dan backend sama-sama TypeScript dalam satu monorepo. Ada pihak luar yang tidak bisa memakai tRPC: Midtrans mengirim webhook HTTP biasa, dan platform deployment memanggil health check. Refresh token disimpan di cookie dengan `Path=/auth/refresh`, sehingga butuh URL yang tetap.

**Opsi yang dipertimbangkan.**

- **REST penuh + OpenAPI.** Standar dan mudah dikonsumsi pihak luar, tetapi tipe frontend harus di-generate dan rawan tertinggal.
- **tRPC penuh.** Tidak bisa menerima webhook dari Midtrans.
- **Hybrid (dipilih).** Tipe end-to-end untuk aplikasi sendiri, REST di titik yang memang dipanggil pihak luar atau butuh path tetap.

**Konsekuensi.**

- Input setiap prosedur divalidasi Zod di backend dan menolak field yang tidak dikenal.
- Logika bisnis tinggal di service NestJS; router tRPC dan controller REST hanya lapisan transport tipis.
- Kalau kelak ada aplikasi mobile atau partner, perlu ditambah REST publik atau OpenAPI; itu di luar MVP.

## ADR-003 — Integritas jadwal dijaga PostgreSQL

**Keputusan:** backend memvalidasi ketersediaan slot, tetapi database adalah penjaga terakhir. Tiga mekanisme dipakai:

1. **Exclusion constraint** pada `Booking` untuk barber yang sama dan interval `[scheduledStartAt, reservedUntil)`, hanya untuk status yang memblokir (`CONFIRMED`, `IN_PROGRESS`, `COMPLETED`).
2. **Partial unique index**: satu booking `IN_PROGRESS` per barber, satu PaymentAttempt aktif per Payment, satu disruption terbuka per booking.
3. **Conditional update** untuk transisi status: `updateMany` dengan syarat status lama, lalu cek jumlah baris yang berubah.

**Konteks.** Dua customer bisa menekan “Konfirmasi booking” untuk slot yang sama pada detik yang sama. Pemeriksaan di aplikasi saja selalu punya celah antara “cek” dan “tulis”.

**Opsi yang dipertimbangkan.**

- **Cek di aplikasi saja.** Lolos uji manual, gagal saat request bersamaan.
- **Lock baris atau `SERIALIZABLE`.** Benar, tetapi lebih sulit dipahami dan bisa memicu retry massal.
- **Constraint database + cek aplikasi (dipilih).** Aplikasi memberi pesan yang ramah; database menjamin tidak ada dua booking yang tumpang tindih.

**Konsekuensi.**

- Butuh extension `btree_gist` dan migration SQL manual, karena Prisma belum bisa menuliskan exclusion constraint di schema.
- Pelanggaran constraint diterjemahkan backend menjadi error `SLOT_UNAVAILABLE`, bukan error 500.
- Slot tersedia dihitung saat diminta, tidak disimpan sebagai tabel.

## ADR-004 — Waktu: `timestamptz` + Asia/Jakarta

**Keputusan:** setiap titik waktu disimpan sebagai `timestamptz` (UTC di dalam database). Jam operasional, jadwal kerja barber, interval 15 menit, dan pergantian hari dihitung di zona `Asia/Jakarta`. API menerima ISO 8601 dengan offset eksplisit, misalnya `2026-11-20T10:00:00+07:00`.

**Konteks.** Server deployment bisa berjalan di UTC, sementara HP customer bisa berada di zona lain. Tanpa aturan tegas, booking pukul 21.45 bisa tergeser ke hari berikutnya dalam perhitungan `dayOfWeek`.

**Opsi yang dipertimbangkan.**

- **`timestamp` tanpa zona, dianggap waktu lokal.** Sederhana, tetapi ambigu begitu ada server atau perangkat di zona lain.
- **Zona perangkat pengguna.** Tampilan bisa berbeda antara HP customer dan layar kasir.
- **`timestamptz` + zona bisnis tetap (dipilih).** Satu sumber kebenaran, tanpa daylight saving.

**Konsekuensi.**

- Backend memakai satu helper waktu untuk semua konversi; tidak ada `new Date()` yang ditafsirkan sembarangan.
- Frontend selalu menampilkan waktu dalam Asia/Jakarta, bukan zona perangkat.
- Jika kelak ada cabang di zona lain, zona disimpan per cabang dan ADR ini diganti.

## ADR-005 — Akses guest dengan booking access token

**Keputusan:** customer tidak membuat akun. Setiap booking online mendapat token acak 32 byte (43 karakter base64url). Database hanya menyimpan hash SHA-256-nya. Token dikirim lewat email sebagai link `/booking/akses#t=<token>`, lalu frontend mengirimnya ke `booking.accessByToken` lewat POST. Link berlaku sampai 30 hari setelah jadwal mulai.

**Konteks.** Customer perlu melihat detail booking tanpa login, tetapi kode booking `BRB-XXXXXX` terlalu pendek untuk dijadikan kunci akses dan sering diucapkan di kasir.

**Opsi yang dipertimbangkan.**

- **Kode booking + No. HP.** Mudah ditebak oleh orang yang mengenal customer.
- **Akun customer.** Menambah registrasi, reset password, dan beban dukungan untuk bisnis satu cabang.
- **Token acak di URL fragment (dipilih).** Tidak bisa ditebak; fragment `#` tidak terkirim ke server, tidak tercatat di log akses, dan tidak bocor lewat header `Referer`.

**Konsekuensi.**

- Token asli tidak bisa ditampilkan ulang dari database; salinan terenkripsinya hanya ada di antrean email (ADR-008) dan di idempotency record (ADR-007).
- Email customer wajib untuk booking online.
- Rincian aturan: Booking Access Token Policy v1.0 (BAT-01 sampai BAT-13).

## ADR-006 — Autentikasi staf

**Keputusan:** staf (Admin, Kasir, Barber) login dengan email dan password Argon2id. Backend menerbitkan access JWT 15 menit dan refresh token acak 32 byte (hash SHA-256 di database) yang berlaku 7 hari bergeser, dirotasi di setiap refresh, dengan deteksi pemakaian ulang. Keduanya disimpan di cookie `HttpOnly`, `Secure`, `SameSite=Lax`.

**Konteks.** Staf memakai HP pribadi dan komputer kasir. Sesi harus bisa dicabut, dan token tidak boleh terbaca JavaScript.

**Opsi yang dipertimbangkan.** Sesi di database dengan session ID; JWT tunggal berumur panjang; access + refresh token (dipilih). Perbandingan lengkapnya ada di dokumen *ADR — Staff Authentication Strategy*.

**Konsekuensi.**

- Role disimpan sebagai array; satu user bisa Kasir sekaligus Barber, dan menunya digabung.
- Tidak ada lupa password mandiri. Admin membuat password sementara (berlaku 24 jam, wajib diganti); admin terakhir dipulihkan lewat CLI dan tidak bisa dinonaktifkan.
- CSRF ditahan `SameSite` dan pemeriksaan header `Origin`.
- Role selalu dicek di backend; penjagaan route di frontend hanya untuk kenyamanan.

## ADR-007 — Idempotency record

**Keputusan:** `booking.create` wajib membawa `idempotencyKey` (UUID yang dibuat frontend per percobaan submit). Backend menyimpan `IdempotencyRecord` selama 10 menit, berisi key unik, `requestHash` dari input, dan respons terenkripsi (AES-256-GCM, termasuk token akses). Request ulang dengan key dan input yang sama mendapat respons yang sama; key sama dengan input berbeda ditolak `IDEMPOTENCY_KEY_REUSED`.

**Konteks.** Koneksi HP bisa putus tepat setelah booking tersimpan. Customer menekan tombol lagi, padahal booking pertama sudah ada. Tanpa perlindungan, retry itu gagal `SLOT_UNAVAILABLE` (slotnya sudah dipakai booking sendiri) atau, untuk slot lain, membuat booking ganda.

**Opsi yang dipertimbangkan.**

- **Tanpa idempotensi, mengandalkan exclusion constraint.** Customer melihat pesan gagal padahal booking-nya berhasil, dan tidak mendapat token.
- **Deduplikasi dari email + slot.** Menolak orang yang memang memesan dua slot untuk teman.
- **Idempotency key per submit (dipilih).** Retry aman, pemesanan untuk orang lain tetap bebas.

**Konsekuensi.**

- Frontend menyimpan key bersama input yang sedang dikirim; key baru dibuat hanya ketika input berubah atau booking berhasil.
- Butuh tabel tambahan dan job pembersih record kedaluwarsa.
- Operasi lain cukup idempoten lewat status (conditional update, ADR-003); `complete` yang diulang tidak membuat tagihan kedua.

## ADR-008 — Transactional outbox untuk email

**Keputusan:** email tidak dikirim di dalam request. Request menulis baris `EmailOutbox` di transaksi yang sama dengan perubahan datanya; worker mengirimnya ke SMTP.

1. `booking.create` menyimpan Booking dan EmailOutbox (berisi token terenkripsi AES-256-GCM) dalam satu transaksi.
2. Worker berjalan setiap 10 detik, mengambil baris tertunda dengan `FOR UPDATE SKIP LOCKED`.
3. Pengiriman gagal dicoba ulang dengan jeda 1, 5, lalu 30 menit; setelah itu ditandai gagal untuk ditinjau Admin.
4. Setelah terkirim, salinan token di baris outbox dihapus.

**Konteks.** Mengirim email langsung di request membuat dua masalah: SMTP lambat membuat customer menunggu, dan bila SMTP gagal setelah booking tersimpan, email hilang tanpa jejak. Token tidak bisa dibuat ulang dari hash-nya (ADR-005).

**Opsi yang dipertimbangkan.**

- **Kirim langsung di request.** Sederhana, tetapi email bisa hilang.
- **Message broker (Redis, RabbitMQ).** Andal, tetapi menambah infrastruktur, dan penulisan ke broker tidak satu transaksi dengan database.
- **Outbox di PostgreSQL (dipilih).** Booking dan email tersimpan bersama atau tidak sama sekali.

**Konsekuensi.**

- Pengiriman bersifat *at-least-once*: dalam kasus langka email bisa terkirim dua kali, tidak pernah nol kali.
- Email konfirmasi tiba beberapa detik setelah booking, bukan seketika.
- Pola yang sama dipakai untuk pemberitahuan reschedule dan recovery.

## ADR-009 — Pembayaran: Payment, PaymentAttempt, dan webhook

**Keputusan:** satu booking yang selesai menghasilkan satu `Payment` (tagihan). Setiap usaha membayar adalah `PaymentAttempt` (QRIS atau Tunai), dengan paling banyak satu attempt aktif per Payment (partial unique index). Untuk QRIS, status lunas hanya ditetapkan dari webhook Midtrans yang tanda tangannya valid.

**Konteks.** QR bisa kedaluwarsa (15 menit), customer bisa batal lalu bayar tunai, dan Midtrans bisa mengirim notifikasi yang sama lebih dari sekali. Booking dan pembayaran punya lifecycle terpisah: layanan selesai tidak berarti lunas.

**Opsi yang dipertimbangkan.**

- **Satu tabel Payment dengan kolom status.** Riwayat QR yang kedaluwarsa atau dibatalkan hilang.
- **Frontend melaporkan “sudah bayar”.** Bisa dipalsukan.
- **Payment + PaymentAttempt, webhook sebagai sumber kebenaran (dipilih).** Riwayat lengkap, dan lunas hanya dari bukti server ke server.

**Konsekuensi.**

- Webhook diverifikasi dengan `SHA512(order_id + status_code + gross_amount + server_key)` dan dibandingkan memakai `timingSafeEqual`.
- `providerOrderId` berformat `BRB-7K3Q9M-Q1`, `-Q2`, dan seterusnya per attempt; notifikasi ganda tidak mengubah apa pun (idempoten lewat status).
- Tunai mencatat `amountReceived` dan `changeAmount`, dan langsung lunas saat kasir mengonfirmasi.
- Rincian state machine: dokumen *Payment domain & state machine* (PAY-01 sampai PAY-27).

## ADR-010 — Status realtime lewat SSE

**Keputusan:** layar pembayaran kasir menerima perubahan status lewat tRPC subscription yang berjalan di atas Server-Sent Events (`httpSubscriptionLink`). Di backend, modul Payment memancarkan event in-process setelah webhook diproses; subscription meneruskannya ke kasir yang sedang membuka Payment itu.

**Konteks.** Saat customer memindai QR, kasir perlu melihat “Lunas” tanpa menekan refresh. Arah datanya satu arah: server ke browser.

**Opsi yang dipertimbangkan.**

- **Polling setiap beberapa detik.** Paling sederhana, tetapi boros request dan ada jeda.
- **WebSocket.** Dua arah, padahal tidak dibutuhkan; butuh upgrade koneksi dan penanganan proxy tersendiri.
- **SSE (dipilih).** HTTP biasa, reconnect otomatis di browser, didukung langsung oleh tRPC v11.

**Konsekuensi.**

- Event in-process hanya bekerja selama backend berjalan sebagai satu instance. Bila diskalakan ke beberapa instance, event dialirkan lewat PostgreSQL `LISTEN/NOTIFY`.
- Saat tersambung ulang, client mengambil status terbaru lewat query biasa, sehingga event yang terlewat tidak masalah.
- Proxy di depan backend tidak boleh mem-buffer respons SSE.

## ADR-011 — Rendering Nuxt: SSR publik, client-only staf

**Keputusan:** satu aplikasi Nuxt 4 dengan mode rendering per area lewat `routeRules`. Empat halaman publik, termasuk wizard booking dan `/booking/akses`, dirender di server. Tujuh belas halaman staf memakai `ssr: false`.

**Konteks.** Halaman publik dibuka customer lewat link atau pencarian, sering dari HP dengan koneksi lambat, jadi tampilan pertama harus cepat dan bisa diindeks. Halaman staf berada di balik login, bergantung pada cookie sesi, dan penuh interaksi realtime.

**Opsi yang dipertimbangkan.**

- **SSR untuk semua.** Halaman staf ikut diproses server tanpa manfaat SEO, dan cookie sesi harus diteruskan dari server Nuxt ke backend di setiap render.
- **SPA untuk semua.** Halaman publik kosong sampai JavaScript selesai dimuat.
- **Hybrid per area (dipilih).** Masing-masing area mendapat mode yang sesuai.

**Konsekuensi.**

- Halaman `/booking/akses` membaca token dari URL fragment di browser, karena fragment tidak terkirim ke server; isinya dimuat di client setelah halaman tampil.
- Komponen publik harus aman dirender di server (tidak memakai `window` saat setup).
- Dua aplikasi terpisah tidak diperlukan; satu build, satu deployment frontend.

## ADR-012 — Monorepo pnpm + Turborepo

**Keputusan:** mulai Fase 1, kode tinggal di satu repository dengan pnpm workspaces dan Turborepo:

- `apps/web` — Nuxt 4
- `apps/api` — NestJS
- `packages/shared` — schema Zod, tipe, dan konstanta bersama (kode error, enum status)

Frontend mengimpor tipe router tRPC dari `apps/api` secara type-only.

**Konteks.** tRPC (ADR-002) memberi tipe end-to-end hanya bila frontend bisa mengimpor tipe router backend. Skema validasi yang sama juga dipakai di form frontend dan input backend.

**Opsi yang dipertimbangkan.**

- **Dua repository terpisah.** Tipe harus dipublikasikan sebagai package, dan perubahan kontrak butuh dua pull request.
- **Monorepo pnpm saja.** Bisa, tetapi build dan test seluruh workspace berjalan ulang setiap kali.
- **pnpm + Turborepo (dipilih).** Satu perubahan kontrak dalam satu commit, dengan cache build per package.

**Konsekuensi.**

- Perubahan di `packages/shared` langsung memicu type-check di frontend dan backend.
- CI menjalankan `turbo run lint typecheck test` hanya pada package yang terdampak.
- Repository belum dibuat; struktur ini dieksekusi di Fase 1 setelah Milestone 0.2 ditutup.

## ADR-013 — Message broker (opsional, pasca-proyek)

**Status:** Diusulkan, 28 Desember 2026. Tidak masuk MVP dan tidak menghalangi milestone mana pun; dikerjakan hanya setelah proyek selesai.

**Keputusan:** MVP tetap memakai outbox di PostgreSQL (ADR-008) tanpa message broker. Setelah proyek selesai, broker dipelajari dalam dua tahap:

1. **Sandbox terpisah.** Mini project di luar repository ini: producer NestJS, RabbitMQ, dan consumer untuk mencoba ack, retry, dan dead-letter queue; lalu Kafka untuk membandingkan model antrean dengan log yang bisa dibaca ulang.
2. **Milestone lanjutan di proyek ini.** Job queue Redis + BullMQ untuk pekerjaan latar belakang baru, misalnya pengingat booking H-1. Outbox tetap ada; sebuah relay memindahkan isinya ke antrean.

**Konteks.** Volume satu cabang kecil, dan worker outbox setiap 10 detik sudah cukup. Broker juga tidak menghapus kebutuhan outbox: menulis ke database lalu ke broker tanpa satu transaksi tetap bisa kehilangan pesan (*dual-write problem*).

**Opsi yang dipertimbangkan.**

- **Pasang broker sekarang.** Ditolak: menambah service, monitoring, dan titik gagal sebelum fitur inti selesai.
- **Tidak pernah memakai broker.** Ditolak sebagai tujuan belajar: topik ini relevan untuk sistem yang lebih besar.
- **Sandbox, lalu Redis + BullMQ setelah proyek selesai (dipilih).**

**Konsekuensi.**

- Tidak ada perubahan pada desain MVP, schema, maupun API Contract.
- Saat tahap 2 dikerjakan, ADR ini diperbarui menjadi Disetujui dan ADR-008 diberi catatan relay ke antrean.
- Tanda bahwa tahap 2 layak dimulai: ada beberapa jenis pekerjaan latar belakang, backend berjalan lebih dari satu instance, atau satu event perlu dibaca beberapa consumer.
