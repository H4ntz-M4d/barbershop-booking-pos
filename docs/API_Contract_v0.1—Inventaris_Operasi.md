# API Contract v0.1 — Inventaris Operasi

17 Des 2026 · @Hantz

Inventaris ini mendaftar 63 operasi dalam 7 modul: 60 procedure tRPC dan 3 endpoint REST. Tujuannya memastikan tidak ada alur bisnis yang terlewat sebelum input, output, dan error setiap operasi dirinci per modul.

## Konvensi

- **Transport:** tRPC untuk semua interaksi aplikasi Nuxt; REST hanya untuk pihak luar (webhook Midtrans) dan kebutuhan HTTP khusus (refresh cookie, health check).
- **Penamaan:** `modul.subjek.aksi` dalam camelCase, misalnya `admin.services.create`. Query untuk membaca, mutation untuk mengubah data.
- **Validasi:** setiap input divalidasi Zod dengan mode strict, sehingga field yang tidak dikenal ditolak, bukan dibuang diam-diam.
- **Waktu:** input dan output memakai ISO 8601 dengan offset; tanggal kalender (misalnya pilihan hari booking) memakai `YYYY-MM-DD` dalam Asia/Jakarta (SCH-16).
- **Uang:** Rupiah sebagai integer (PAY-02).
- **Error:** `TRPCError` dengan kode standar (`BAD_REQUEST`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `TOO_MANY_REQUESTS`) ditambah `reason` domain yang stabil, misalnya `SLOT_UNAVAILABLE` atau `BOOKING_ALREADY_STARTED`. Error tak terduga (`INTERNAL_SERVER_ERROR`) dan error protokol, misalnya procedure yang tidak ada, memakai `reason: null`; frontend menampilkan pesan umum, dan detail error tak terduga hanya dicatat di log server.
- **Idempotensi:** mutation yang membuat booking atau menyentuh pembayaran menerima `idempotencyKey` (PAY-11).

### Level akses

| Level | Siapa | Cara membuktikan |
| --- | --- | --- |
| Public | Siapa saja | Tidak ada; dibatasi rate limit |
| Guest | Pemegang token akses booking | Token di input (BAT-01) |
| Staff | Semua user internal aktif | Access JWT di cookie (ADR Auth) |
| Barber | User dengan role Barber | Staff + role; hanya booking miliknya |
| Cashier | User dengan role Cashier | Staff + role |
| Admin | User dengan role Admin | Staff + role |
| Midtrans | Server Midtrans | Signature webhook (PAY-17) |

Admin dapat menjalankan semua operasi Barber dan Cashier.

## 1. Auth

Lima operasi menangani sesi staf; refresh sengaja memakai REST agar cookie refresh token bisa dibatasi ke satu path.

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `auth.login` | tRPC mutation | Public | Verifikasi email dan password, set cookie access dan refresh | ADR Auth |
| `POST /auth/refresh` | REST | Pemegang refresh cookie | Rotasi refresh token, terbitkan access token baru | ADR Auth (rotasi, reuse detection) |
| `auth.logout` | tRPC mutation | Staff | Cabut refresh token sesi ini, hapus cookie | ADR Auth |
| `auth.me` | tRPC query | Staff | Profil, daftar role, status akun, dan kewajiban ganti password | ADR Auth |
| `auth.changePassword` | tRPC mutation | Staff | Ganti password sendiri dengan password lama; cabut sesi lain | ADR Auth |

## 2. Catalog & Availability

Tiga query publik mendukung langkah customer memilih layanan, barber, lalu slot; semuanya hanya menampilkan data aktif.

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `catalog.services.list` | tRPC query | Public | Layanan aktif dengan harga dan durasi | DI-02 |
| `catalog.barbers.list` | tRPC query | Public | Barber aktif, opsional difilter `serviceId` lewat BarberService aktif | DI-02, DI-03 |
| `availability.slots` | tRPC query | Public | Waktu mulai yang tersedia untuk `serviceId` + `barberId` + tanggal | SCH-03, SCH-08, SCH-09, SCH-16, BRP-04 |

Slot yang ditampilkan bersifat informatif. Ketersediaan tetap divalidasi ulang saat `booking.create` (SCH-10).

## 3. Booking guest

Tiga operasi melayani customer tanpa akun; token akses dikirim di body request, tidak pernah di path URL yang tercatat di log.

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `booking.create` | tRPC mutation | Public | Buat booking `CONFIRMED`; balikan detail, kode booking, dan link akses (token plaintext sekali); email dikirim setelah commit | SCH-07, SCH-09, SCH-10, BAT-01, BAT-05, BAT-06 |
| `booking.accessByToken` | tRPC mutation | Guest | Balikan detail booking, termasuk data untuk unduhan; dibuat mutation agar token selalu dikirim di body POST | BAT-03, BAT-07, BAT-08 |
| `booking.cancelByToken` | tRPC mutation | Guest | Batalkan booking `CONFIRMED` sebelum `scheduledStartAt`; slot dilepas | SCH-14, BAT-03 |

Input `booking.create`: `serviceId`, `barberId`, `startAt`, `customerName`, `customerPhone`, `customerEmail`. Harga, status, dan waktu selesai selalu dihitung backend.

Link akses di email membuka halaman frontend; halaman itu memanggil `booking.accessByToken`, sehingga token tidak menjadi bagian dari URL API.

Catatan teknis: query tRPC secara default dikirim lewat GET dengan input di query string, sehingga token bisa tercatat di log server. Karena itu operasi baca dengan token dibuat sebagai mutation. File unduhan detail booking dibuat di browser dari data `booking.accessByToken` (cetak atau simpan sebagai PDF), tanpa endpoint khusus.

## 4. Operasional booking staf

Sembilan operasi membuat booking walk-in, memindahkan jadwal, dan menggerakkan booking melalui state machine `CONFIRMED → IN_PROGRESS → COMPLETED` atau `NO_SHOW`; setiap transisi memakai conditional update agar dua klik bersamaan tidak menggandakan efek.

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `bookingOps.list` | tRPC query | Barber (miliknya), Cashier, Admin | Daftar booking per tanggal, barber, dan status | SCH-16 |
| `bookingOps.detail` | tRPC query | Barber (miliknya), Cashier, Admin | Detail booking, termasuk riwayat `BookingChange` dan disruption | DI-05, BRP-19 |
| `bookingOps.createWalkIn` | tRPC mutation | Cashier, Admin | Buat booking `source = WALK_IN`; nama wajib, HP dan email opsional; semua aturan scheduling tetap berlaku kecuali jeda 30 menit | SCH-03, SCH-08, SCH-09, SCH-10, SCH-18, BAT-06 |
| `bookingOps.reschedule` | tRPC mutation | Cashier, Admin | Pindahkan jadwal booking `CONFIRMED` atas permintaan customer; tulis `BookingChange` | SCH-20, DI-05 |
| `bookingOps.checkIn` | tRPC mutation | Barber, Cashier, Admin | Catat `arrivedAt` | SCH-11, SCH-15 |
| `bookingOps.start` | tRPC mutation | Barber (miliknya), Cashier, Admin | `CONFIRMED → IN_PROGRESS`, paling cepat 15 menit sebelum jadwal; catat `actualStartAt` | SCH-11, SCH-19 |
| `bookingOps.complete` | tRPC mutation | Barber (miliknya), Cashier, Admin | `IN_PROGRESS → COMPLETED`, catat `actualEndAt`, buat Payment `UNPAID` dalam satu transaksi; idempoten lewat status | Completion Transaction, PAY-01, PAY-02, PAY-23 |
| `bookingOps.markNoShow` | tRPC mutation | Barber (miliknya), Cashier, Admin | `CONFIRMED → NO_SHOW` setelah toleransi 15 menit, hanya jika belum check-in | SCH-15, BRP-14 |
| `bookingOps.cancelOnBehalf` | tRPC mutation | Cashier, Admin | Batalkan atas nama customer yang kehilangan token atau tidak punya token, sebelum jadwal mulai | BAT-10, SCH-14 |

Tidak ada operasi yang mengubah `COMPLETED` (DI-01, DI-04).

## 5. Recovery & ScheduleException

Sebelas operasi khusus Admin menangani gangguan jadwal dari awal sampai disruption selesai; setiap penyelesaian menulis perubahan booking, `BookingChange`, dan status disruption dalam satu transaksi (BRP-16).

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `scheduleExceptions.list` | tRPC query | Admin | Daftar exception per barber dan rentang tanggal, dengan ringkasan disruption | BRP-20 |
| `scheduleExceptions.create` | tRPC mutation | Admin | Buat exception; satu disruption per booking terdampak (`cause = SCHEDULE_EXCEPTION`) | BRP-01, BRP-02, BRP-03, BRP-20, BRP-21 |
| `scheduleExceptions.cancel` | tRPC mutation | Admin | Tandai `CANCELLED` sebelum `endAt` lewat; disruption terbuka ditutup otomatis | BRP-16 |
| `recovery.disruptions.list` | tRPC query | Admin | Disruption terbuka dan riwayatnya, bisa dikelompokkan per kejadian | BRP-13, BRP-20 |
| `recovery.disruptions.detail` | tRPC query | Admin | Detail disruption, booking, dan upaya kontak | BRP-10 |
| `recovery.contactAttempts.record` | tRPC mutation | Admin | Catat kanal, hasil, dan persetujuan customer | BRP-10, BRP-12 |
| `recovery.notifyByEmail` | tRPC mutation | Admin | Kirim email pemberitahuan lewat outbox; tercatat sebagai upaya kontak | BRP-22 |
| `recovery.alternatives` | tRPC query | Admin | Barber pengganti yang eligible dan slot reschedule yang valid | BRP-05, BRP-06 |
| `recovery.reassign` | tRPC mutation | Admin | Pindah barber di jam yang sama, dengan bukti persetujuan | BRP-05, BRP-17, BRP-23, DI-05 |
| `recovery.reschedule` | tRPC mutation | Admin | Ubah waktu, opsional sekaligus barber, dengan bukti persetujuan | BRP-06, BRP-17, BRP-23, BRP-24, DI-05 |
| `recovery.cancel` | tRPC mutation | Admin | Pembatalan administratif, alasan dan upaya kontak wajib tercatat | BRP-07, BRP-11 |

Disruption karena barber dinonaktifkan (`cause = BARBER_DEACTIVATED`) dibuat oleh `admin.barbers.setActive` di modul 7, lalu ditangani lewat operasi yang sama.

## 6. Payment & POS

Sembilan operasi tRPC untuk kasir dan satu webhook REST mencakup Cash, QRIS, pergantian metode, dan rekonsiliasi; tidak ada operasi yang menerima nominal atau status lunas dari frontend (PAY-18).

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `pos.payments.list` | tRPC query | Cashier, Admin | Tagihan `UNPAID` dan `PENDING`, tanpa batas jam operasional | PAY-03, PAY-23 |
| `pos.payments.findByBookingCode` | tRPC query | Cashier, Admin | Cari tagihan lewat kode booking | PRD flow Cashier |
| `pos.payments.detail` | tRPC query | Cashier, Admin | Tagihan, booking, riwayat attempt, dan data struk | PAY-04, PAY-27 |
| `payment.recordCash` | tRPC mutation | Cashier, Admin | Catat uang diterima dan kembalian; Payment `PAID`; idempoten | PAY-05, PAY-11, PAY-16, PAY-25 |
| `payment.createQris` | tRPC mutation | Cashier, Admin | Simpan attempt dulu, lalu minta QRIS 15 menit ke Midtrans; balikan data QR | PAY-04, PAY-12, PAY-15, PAY-24 |
| `payment.attemptStatus` | tRPC query | Cashier, Admin | Status attempt saat ini; dipakai saat layar dibuka ulang atau koneksi realtime tersambung kembali | PAY-03 |
| `payment.onAttemptUpdate` | tRPC subscription (SSE) | Cashier, Admin | Kirim perubahan status attempt ke layar kasir secara realtime | PAY-26 |
| `payment.cancelQris` | tRPC mutation | Cashier, Admin | Batalkan QRIS pending untuk pindah ke Cash | PAY-06, PAY-07, PAY-10 |
| `payment.reconcileAttempt` | tRPC mutation | Cashier, Admin | Periksa status otoritatif lewat Midtrans Status API untuk attempt yang tidak pasti | PAY-09, PAY-21 |
| `POST /webhooks/midtrans` | REST | Midtrans | Terima notifikasi; verifikasi signature, reference, dan nominal; proses idempoten | PAY-17, PAY-20, PAY-22 |

Panggilan ke Midtrans selalu di luar transaksi database (PAY-15).

## 7. Admin management

Dua puluh satu operasi khusus Admin mengelola data master dan laporan; penghapusan selalu tunduk pada DI-02, sehingga record yang sudah punya data historis hanya bisa dinonaktifkan.

| Operasi | Transport | Akses | Fungsi | Aturan |
| --- | --- | --- | --- | --- |
| `admin.services.list` | tRPC query | Admin | Semua layanan, termasuk nonaktif | DI-02 |
| `admin.services.create` | tRPC mutation | Admin | Buat layanan; buffer default 15 menit | SCH-05 |
| `admin.services.update` | tRPC mutation | Admin | Ubah nama, harga, durasi, buffer (0–60); booking lama tetap memakai snapshot | SCH-05, SCH-07 |
| `admin.services.setActive` | tRPC mutation | Admin | Aktif atau nonaktifkan layanan | DI-02 |
| `admin.services.delete` | tRPC mutation | Admin | Hapus permanen hanya jika belum dipakai data historis | DI-02 |
| `admin.barbers.list` | tRPC query | Admin | Semua barber, termasuk nonaktif | DI-02 |
| `admin.barbers.create` | tRPC mutation | Admin | Buat profil barber untuk `User` yang sudah ada | ERD v0.7 |
| `admin.barbers.update` | tRPC mutation | Admin | Ubah nama tampilan barber | — |
| `admin.barbers.setActive` | tRPC mutation | Admin | Nonaktifkan barber; buat disruption untuk booking mendatang dalam transaksi yang sama | DI-03 |
| `admin.barbers.delete` | tRPC mutation | Admin | Hapus profil saja (bukan `User`), hanya jika belum dipakai data historis | DI-02 |
| `admin.barberServices.list` | tRPC query | Admin | Layanan yang dapat dikerjakan seorang barber | — |
| `admin.barberServices.set` | tRPC mutation | Admin | Tambah, aktifkan, atau nonaktifkan assignment; booking `CONFIRMED` tidak dibatalkan | Kebijakan BarberService |
| `admin.workSchedules.list` | tRPC query | Admin | Jadwal mingguan seorang barber | SCH-02 |
| `admin.workSchedules.replace` | tRPC mutation | Admin | Ganti jadwal mingguan; berlaku untuk booking baru, booking yang sudah ada tetap dilayani | SCH-02, SCH-21 |
| `admin.users.list` | tRPC query | Admin | Semua user internal | — |
| `admin.users.create` | tRPC mutation | Admin | Buat akun dengan satu atau beberapa role dan password sementara | ADR Auth |
| `admin.users.update` | tRPC mutation | Admin | Ubah nama dan daftar role; Admin terakhir tidak bisa diturunkan | ADR Auth |
| `admin.users.setActive` | tRPC mutation | Admin | Nonaktifkan akun dan cabut semua sesi; profil barber ikut dinonaktifkan (DI-03) | ADR Auth, DI-03 |
| `admin.users.resetPassword` | tRPC mutation | Admin | Terbitkan password sementara, wajib diganti saat login, dan cabut sesi aktif | ADR Auth |
| `admin.reports.daily` | tRPC query | Admin | Ringkasan booking, pendapatan per metode, barber, dan layanan, serta kas per tanggal | PAY-23 |
| `admin.reports.paymentConflicts` | tRPC query | Admin | Konflik keuangan yang perlu investigasi, misalnya settlement tak terduga | PAY-22 |

Infrastruktur: `GET /health` (REST, Public) untuk pemeriksaan status aplikasi dan koneksi database saat deployment.

## 8. Cakupan acceptance criteria

Semua 12 acceptance criteria PRD v0.1 dan revisi R-01 memiliki operasi yang mewujudkannya.

| Kriteria | Operasi |
| --- | --- |
| AC-01 Booking di luar jam operasional ditolak | `availability.slots`, `booking.create` |
| AC-02 Layanan melewati 22.00 ditolak | `availability.slots`, `booking.create` |
| AC-03 Slot di luar jadwal barber tidak tersedia | `availability.slots`, `booking.create` |
| AC-04 Booking bertabrakan dicegah | `booking.create`, `recovery.reassign`, `recovery.reschedule` (+ exclusion constraint) |
| AC-05 Pembatalan sebelum jadwal berhasil | `booking.cancelByToken` |
| AC-06 Pembatalan pada/setelah jadwal ditolak | `booking.cancelByToken` |
| AC-07 Pembatalan melepas slot | `booking.cancelByToken`, `bookingOps.cancelOnBehalf`, `recovery.cancel` |
| AC-08 Kasir melihat tagihan | `pos.payments.list`, `pos.payments.findByBookingCode`, `pos.payments.detail` |
| AC-09 Cash tercatat setelah konfirmasi | `payment.recordCash` |
| AC-10 QRIS pending tidak dianggap lunas | `payment.createQris`, `payment.attemptStatus`, `POST /webhooks/midtrans` |
| AC-11 Notifikasi Midtrans berulang tidak menggandakan | `POST /webhooks/midtrans` |
| AC-12 Tanpa permission tidak bisa akses operasi admin | Level akses semua operasi `admin.*`, `recovery.*`, `bookingOps.*`, `pos.*`, `payment.*` |
| R-01 Email konfirmasi, lihat detail dengan token, unduhan | `booking.create`, `booking.accessByToken` |

## 9. Pertanyaan terbuka

Lima keputusan perlu dikunci sebelum kontrak dirinci; nomor 1 menyentuh kebijakan yang sudah disetujui.

1. **Retry email vs hash token.** Diputuskan: antrean email (outbox) di PostgreSQL menyimpan salinan token terenkripsi sampai email terkirim atau gagal permanen (BAT-11).
2. **Cara mengirim token.** Diputuskan: operasi baca menjadi mutation `booking.accessByToken`.
3. **Unduhan detail booking.** Diputuskan: dibuat di browser dari data `booking.accessByToken`, tanpa endpoint dan library PDF di server.
4. **Booking walk-in oleh staf.** Diputuskan: kasir dan Admin bisa membuat booking walk-in; nama wajib, HP dan email opsional, dibedakan lewat field source.
5. **Membatalkan ScheduleException.** Diputuskan: exception ditandai CANCELLED, disruption terbuka ditutup otomatis, disruption yang sudah selesai tidak diubah.

# Detail kontrak — Booking guest

Modul ini berisi tiga operasi publik untuk customer tanpa akun. Semuanya memakai aturan bersama di bawah, dan tidak ada yang menerima harga, status, atau waktu selesai dari frontend.

## Aturan bersama

**Kode booking.** Usulan format: `BRB-` diikuti 6 karakter Crockford Base32 (tanpa huruf mirip angka seperti I, L, O, U), misalnya `BRB-7K3Q9M`. Kode ini unik dan dipakai kasir untuk mencari tagihan, tetapi bukan bukti hak akses.

**Link akses.** Token diletakkan di *fragment* URL, setelah tanda `#`:

```
https://<domain>/booking/akses#t=<token>
```

Browser tidak pernah mengirim bagian setelah `#` ke server, sehingga token tidak tercatat di log server, log proxy, maupun header `Referer`. Halaman frontend membaca token dari fragment, lalu mengirimnya di body `booking.accessByToken`.

**Format token.** 32 byte acak, base64url, panjang tepat 43 karakter. Input yang tidak sesuai format ditolak sebelum menyentuh database.

**Rate limit.** Diterapkan per alamat IP. Usulan angka awal: `booking.create` 10 request per menit, `booking.accessByToken` dan `booking.cancelByToken` 20 request per menit. Angka final disetel saat implementasi.

**Error.** Setiap error memakai `TRPCError` dengan field `reason` yang stabil, sehingga frontend menampilkan pesan berdasarkan `reason`, bukan teks pesan.

| `reason` | Kode tRPC | Dipakai oleh |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Semua operasi |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Semua operasi |
| `BOOKING_ACCESS_INVALID` | `NOT_FOUND` | `accessByToken`, `cancelByToken` |

## booking.create

Membuat booking online berstatus `CONFIRMED`. Akses: Public. Transport: tRPC mutation.

### Input

```ts
z.object({
  idempotencyKey: z.string().uuid(), // UUID v4 acak, dibuat frontend sekali per percobaan submit
  serviceId: z.string().uuid(),
  barberId: z.string().uuid(),
  startAt: z.string().datetime({ offset: true }), // contoh: 2026-12-20T10:00:00+07:00
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim(), // dinormalisasi ke +628xxxxxxxxx
  customerEmail: z.string().trim().toLowerCase().email().max(254),
}).strict()
```

Nomor HP menerima format `08…`, `628…`, atau `+628…`, lalu dinormalisasi ke `+628` diikuti 7–11 digit. Format lain ditolak dengan `VALIDATION_ERROR`.

### Output

```ts
{
  booking: {
    code: string;              // BRB-7K3Q9M
    status: 'CONFIRMED';
    service: { name: string; durationMinutes: number };
    barber: { name: string };
    scheduledStartAt: string;  // ISO 8601, offset +07:00
    scheduledEndAt: string;
    price: number;             // Rupiah, integer
    customerName: string;
  };
  access: {
    url: string;               // https://<domain>/booking/akses#t=<token>
    viewableUntil: string;     // scheduledStartAt + 30 hari
  };
  email: { status: 'QUEUED' };
}
```

Token hanya muncul di respons ini. Respons berikutnya dari operasi mana pun tidak pernah memuat token lagi.

### Urutan validasi

1. Skema Zod (format dan field yang tidak dikenal).
2. Layanan ada dan aktif.
3. Barber ada dan aktif.
4. Assignment BarberService aktif.
5. `startAt` jatuh pada kelipatan 15 menit waktu Asia/Jakarta, paling cepat 30 menit dari sekarang, dan paling jauh 30 hari ke depan (SCH-17, SCH-18).
6. Interval pelayanan `[startAt, scheduledEndAt)` berada dalam 09.00–22.00.
7. Interval pelayanan berada dalam satu periode `WorkSchedule` barber dan tidak bertabrakan dengan ScheduleException berstatus `ACTIVE`.
8. Reserved interval `[startAt, reservedUntil)` tidak overlap dengan booking `CONFIRMED`, `IN_PROGRESS`, atau `COMPLETED` milik barber yang sama.

Langkah 8 hanya pemeriksaan awal untuk pesan yang jelas. Exclusion constraint PostgreSQL tetap menjadi penjaga terakhir saat dua request datang bersamaan (SCH-10).

### Efek samping (satu transaksi database)

1. Hitung `scheduledEndAt`, `reservedUntil`, dan snapshot harga, durasi, serta buffer dari data layanan.
2. Buat kode booking unik dan token akses; simpan hash SHA-256 token.
3. Simpan `Booking` dengan `status = CONFIRMED` dan `source = ONLINE`.
4. Simpan `EmailOutbox` berstatus `PENDING` dengan token terenkripsi (BAT-11).
5. Commit. Jika exclusion constraint menolak, seluruh transaksi batal dan respons menjadi `SLOT_UNAVAILABLE`.

Email tidak dikirim di dalam request ini; worker outbox yang mengirimnya.

### Idempotensi

Request dengan `idempotencyKey` yang sama selalu menghasilkan respons yang sama, termasuk token yang sama.

1. Saat booking pertama kali dibuat, transaksi yang sama juga menyimpan `IdempotencyRecord`: key, sidik jari input (hash SHA-256 dari input yang sudah dinormalisasi, tanpa key), `bookingId`, respons lengkap yang dienkripsi AES-256-GCM, dan `expiresAt` 10 menit.
2. Request berikutnya dengan key yang sama dan sidik jari yang sama: respons tersimpan didekripsi dan dikembalikan apa adanya, tanpa membuat booking baru.
3. Key yang sama dengan sidik jari berbeda ditolak `IDEMPOTENCY_KEY_REUSED`.
4. Dua request dengan key yang sama yang datang bersamaan dijaga unique index pada key: request kedua menunggu yang pertama selesai, lalu mendapat respons tersimpan.
5. Record yang kedaluwarsa dihapus oleh job terjadwal, sehingga salinan token terenkripsi ikut hilang.

**Aturan frontend.** Customer tidak pernah melihat atau menyimpan key ini; frontend yang mengelolanya.

- Key baru dibuat saat customer menekan tombol konfirmasi untuk satu set input.
- Percobaan ulang untuk input yang sama, baik otomatis setelah gangguan jaringan maupun klik ulang, memakai key yang sama.
- Key disimpan di `sessionStorage` bersama input yang dikirim, sebagai satu pending submission. Jika halaman dimuat ulang dan pending submission masih ada, frontend mengisi ulang form dan mengirim ulang request yang sama dengan key yang sama, lalu menghapusnya setelah respons diterima.
- Key dihapus setelah booking berhasil, atau saat customer mengubah salah satu input. Booking berikutnya, termasuk untuk orang lain, selalu memakai key baru.

### Error

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Langkah 1 gagal |
| `SERVICE_UNAVAILABLE` | `BAD_REQUEST` | Layanan tidak ada atau nonaktif |
| `BARBER_UNAVAILABLE` | `BAD_REQUEST` | Barber tidak ada atau nonaktif |
| `BARBER_SERVICE_NOT_ELIGIBLE` | `BAD_REQUEST` | Barber tidak melayani layanan ini |
| `INVALID_START_TIME` | `BAD_REQUEST` | Bukan kelipatan 15 menit, kurang dari 30 menit dari sekarang, atau lebih dari 30 hari ke depan |
| `OUTSIDE_OPERATING_HOURS` | `BAD_REQUEST` | Pelayanan keluar dari 09.00–22.00 |
| `OUTSIDE_BARBER_SCHEDULE` | `BAD_REQUEST` | Di luar shift barber atau bertabrakan dengan exception |
| `SLOT_UNAVAILABLE` | `CONFLICT` | Overlap dengan booking lain, termasuk penolakan exclusion constraint |
| `IDEMPOTENCY_KEY_REUSED` | `CONFLICT` | Key yang sama dipakai dengan input berbeda |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Melebihi batas request |

Layanan atau barber yang tidak ada diperlakukan sama dengan yang nonaktif, supaya endpoint publik tidak membocorkan data internal.

## booking.accessByToken

Mengembalikan detail booking milik pemegang token. Akses: Guest. Transport: tRPC mutation, meskipun tidak mengubah data, supaya token selalu dikirim di body POST.

### Input

```ts
z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
}).strict()
```

### Output

```ts
{
  booking: {
    code: string;
    status: 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
    service: { name: string; durationMinutes: number };
    barber: { name: string };        // barber saat ini, termasuk setelah reassign
    scheduledStartAt: string;
    scheduledEndAt: string;
    price: number;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    createdAt: string;
    cancelledAt: string | null;
  };
  cancellation: {
    allowed: boolean;                // true hanya jika CONFIRMED dan sebelum scheduledStartAt
    deadline: string;                // = scheduledStartAt
  };
  access: { viewableUntil: string }; // scheduledStartAt + 30 hari
}
```

Data ini juga menjadi sumber file unduhan yang dibuat di browser (BAT-07).

### Logika

1. Hash token dengan SHA-256, lalu cari booking lewat index `accessTokenHash`.
2. Jika tidak ditemukan, atau waktu sekarang melewati `scheduledStartAt + 30 hari`, kembalikan `BOOKING_ACCESS_INVALID`.
3. Kedua kondisi di langkah 2 menghasilkan respons yang identik, sehingga penyerang tidak bisa membedakan token salah dari token kedaluwarsa.

Operasi ini tidak mengubah data.

### Error

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format token salah |
| `BOOKING_ACCESS_INVALID` | `NOT_FOUND` | Token tidak cocok atau masa lihat habis |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Melebihi batas request |

## booking.cancelByToken

Membatalkan booking oleh customer sendiri. Akses: Guest. Transport: tRPC mutation.

### Input

```ts
z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  reason: z.string().trim().max(200).optional(),
}).strict()
```

### Output

```ts
{
  booking: {
    code: string;
    status: 'CANCELLED';
    cancelledAt: string;
  };
}
```

### Logika (satu transaksi database)

1. Cari booking lewat hash token, sama seperti `booking.accessByToken`.
2. Jika booking sudah `CANCELLED`, kembalikan keadaan saat ini tanpa error. Klik ganda atau request ulang tidak menghasilkan error yang membingungkan.
3. Jalankan conditional update: ubah ke `CANCELLED` hanya jika `status = CONFIRMED` dan `scheduledStartAt` masih di masa depan. Catat `cancelledAt`, pelaku `CUSTOMER`, dan alasan bila ada.
4. Jika update tidak mengenai baris mana pun, tentukan penyebabnya: status bukan `CONFIRMED` menjadi `BOOKING_NOT_CANCELLABLE`, waktu mulai sudah lewat menjadi `CANCELLATION_WINDOW_CLOSED`.
5. Jika booking punya disruption yang masih terbuka, tutup disruption itu dengan resolusi `CANCELLED` dalam transaksi yang sama.
6. Simpan `EmailOutbox` berisi email konfirmasi pembatalan, tanpa token, dalam transaksi yang sama.

Slot otomatis kembali tersedia karena status `CANCELLED` tidak lagi memblokir interval (SCH-10). Pemeriksaan waktu memakai jam database, bukan jam dari request.

### Error

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |
| `BOOKING_ACCESS_INVALID` | `NOT_FOUND` | Token tidak cocok atau masa lihat habis |
| `BOOKING_NOT_CANCELLABLE` | `CONFLICT` | Status `IN_PROGRESS`, `COMPLETED`, atau `NO_SHOW` |
| `CANCELLATION_WINDOW_CLOSED` | `CONFLICT` | Pada atau setelah `scheduledStartAt` (AC-06) |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Melebihi batas request |

## Pertanyaan terbuka

Semua pertanyaan modul ini sudah diputuskan.

1. **Format kode booking.** Diputuskan: `BRB-` diikuti 6 karakter Crockford Base32, tanpa inisial barber; nama barber ditampilkan di samping kode di POS dan dashboard.
2. **Email konfirmasi pembatalan.** Diputuskan: dikirim lewat outbox tanpa token.
3. **Request `booking.create` yang terkirim dua kali.** Diputuskan: memakai `idempotencyKey` dengan respons terenkripsi yang disimpan 10 menit (lihat bagian Idempotensi).

# Detail kontrak — Catalog & Availability

Modul ini berisi tiga query publik untuk langkah pertama customer: memilih layanan, barber, lalu jam. Slot tidak disimpan di database; slot dihitung saat diminta dari data layanan, jadwal kerja, exception, dan booking.

## Aturan bersama

**Jendela booking.** Tanggal yang boleh dipilih adalah hari ini sampai 30 hari ke depan, dalam Asia/Jakarta (SCH-17). Booking online dimulai paling cepat 30 menit dari sekarang (SCH-18); walk-in dikecualikan.

**Satu validator untuk semua.** Pemeriksaan slot ditulis sebagai satu fungsi di NestJS (misalnya `SlotRules`) yang dipakai bersama oleh `availability.slots`, `booking.create`, `bookingOps.createWalkIn`, `recovery.reassign`, dan `recovery.reschedule`. Dengan begitu slot yang ditampilkan tidak pernah memakai aturan yang berbeda dari validasi saat booking.

**Data hanya yang aktif.** Layanan, barber, dan assignment BarberService yang nonaktif tidak pernah muncul. Layanan atau barber yang tidak ada diperlakukan sama dengan yang nonaktif.

**Tanpa login.** Ketiga operasi bersifat Public dan dibatasi rate limit per IP.

## catalog.services.list

Menampilkan layanan aktif. Akses: Public. Transport: tRPC query.

```ts
// Input
z.object({}).strict()

// Output
{
  services: {
    id: string;
    name: string;
    price: number;            // Rupiah, integer
    durationMinutes: number;
  }[];                        // urut berdasarkan nama
}
```

`bufferMinutes` sengaja tidak dikembalikan, karena buffer adalah urusan internal penjadwalan dan tidak relevan bagi customer.

## catalog.barbers.list

Menampilkan barber aktif, opsional hanya yang melayani satu layanan. Akses: Public. Transport: tRPC query.

```ts
// Input
z.object({
  serviceId: z.string().uuid().optional(),
}).strict()

// Output
{
  barbers: {
    id: string;
    displayName: string;
  }[];                        // urut berdasarkan nama
}
```

Dengan `serviceId`, hanya barber yang assignment BarberService-nya aktif yang dikembalikan. Layanan yang tidak ada atau nonaktif menghasilkan daftar kosong, bukan error.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Melebihi batas request |

## availability.slots

Mengembalikan semua kandidat waktu mulai untuk satu layanan, barber, dan tanggal, masing-masing dengan status tersedia atau tidak. Akses: Public. Transport: tRPC query.

### Input

```ts
z.object({
  serviceId: z.string().uuid(),
  barberId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // tanggal lokal Asia/Jakarta
}).strict()
```

### Output

```ts
{
  date: string;                 // 2026-12-21
  timezone: 'Asia/Jakarta';
  slots: {
    startAt: string;            // ISO 8601, offset +07:00
    endAt: string;              // selesai pelayanan, tanpa buffer
    available: boolean;
  }[];                          // urut berdasarkan startAt
}
```

Slot yang tidak tersedia ditampilkan tanpa alasan. Customer melihat jam itu penuh, tetapi tidak bisa membedakan apakah sudah dibooking orang lain, di luar shift, atau barber berhalangan.

### Logika

1. Validasi input, tanggal dalam jendela hari ini sampai 30 hari ke depan, serta layanan, barber, dan assignment aktif.
2. Ambil sekali jalan: periode `WorkSchedule` barber untuk hari itu, ScheduleException `ACTIVE` yang menyentuh tanggal itu, dan booking `CONFIRMED`, `IN_PROGRESS`, atau `COMPLETED` milik barber di tanggal itu.
3. Bangkitkan kandidat setiap 15 menit mulai 09.00, sampai waktu mulai terakhir yang pelayanannya masih selesai paling lambat 22.00. Kandidat yang melewati 22.00 tidak pernah ditampilkan.
4. Tandai setiap kandidat `available = false` jika salah satu berlaku:
   - pelayanan tidak muat dalam satu periode kerja barber;
   - pelayanan bertabrakan dengan exception `ACTIVE`;
   - reserved interval overlap dengan booking yang memblokir;
   - waktu mulai kurang dari 30 menit dari sekarang.
5. Hari tanpa jadwal kerja tetap mengembalikan semua kandidat, seluruhnya `available = false`.

Slot yang ditampilkan bukan janji. `booking.create` memvalidasi ulang dengan aturan yang sama, dan frontend harus siap menerima `SLOT_UNAVAILABLE` lalu memuat ulang daftar slot.

### Contoh

Andi bekerja Senin 09.00–12.00 dan 13.00–17.00. Layanan Haircut 30 menit dengan buffer 15 menit. Andi sudah punya booking pukul 10.00 (reserved 10.00–10.45).

| Kandidat | Pelayanan | Reserved | `available` | Alasan internal |
| --- | --- | --- | --- | --- |
| 09.00 | 09.00–09.30 | 09.00–09.45 | true | — |
| 09.15 | 09.15–09.45 | 09.15–10.00 | true | Bersentuhan dengan 10.00 bukan overlap |
| 09.30 | 09.30–10.00 | 09.30–10.15 | false | Buffer overlap booking 10.00 |
| 10.00–10.30 | — | — | false | Overlap booking 10.00 |
| 10.45 | 10.45–11.15 | 10.45–11.30 | true | — |
| 11.30 | 11.30–12.00 | 11.30–12.15 | true | Buffer boleh melewati akhir shift (SCH-08) |
| 11.45–12.45 | — | — | false | Di luar periode kerja |
| 13.00 | 13.00–13.30 | 13.00–13.45 | true | Periode kerja kedua |
| 21.30 | 21.30–22.00 | — | false | Di luar shift Andi; kandidat terakhir Haircut |

### Error

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |
| `DATE_OUT_OF_RANGE` | `BAD_REQUEST` | Tanggal sebelum hari ini atau lebih dari 30 hari ke depan |
| `SERVICE_UNAVAILABLE` | `BAD_REQUEST` | Layanan tidak ada atau nonaktif |
| `BARBER_UNAVAILABLE` | `BAD_REQUEST` | Barber tidak ada atau nonaktif |
| `BARBER_SERVICE_NOT_ELIGIBLE` | `BAD_REQUEST` | Barber tidak melayani layanan ini |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Melebihi batas request |

## Catatan untuk logical design

Kontrak ini mengungkap dua celah di ERD v0.7 dan dua kebutuhan index.

- **`Barber.displayName`:** nama yang tampil ke customer belum ada di ERD; ditambahkan ke ERD v0.7.
- **`User` untuk login:** `email`, `passwordHash` (Argon2id), dan `name` belum tertulis di ERD konseptual; ditambahkan ke ERD v0.7.
- **Index `Booking (barberId, scheduledStartAt)`:** dipakai setiap kali slot dihitung, selain exclusion constraint untuk anti-overlap.
- **Index `WorkSchedule (barberId, dayOfWeek)`:** dipakai untuk mengambil periode kerja satu hari.

# Detail kontrak — Operasional booking staf

Sembilan operasi untuk staf menangani booking setelah dibuat: dari kedatangan customer, pelayanan, sampai tagihan terbentuk. Semua memerlukan login staf (ADR Auth).

## Aturan bersama

**Conditional update.** Setiap perubahan status ditulis dengan syarat status di klausa `WHERE`, misalnya `updateMany({ where: { id, status: 'CONFIRMED' } })`. Jika tidak ada baris yang berubah, backend membaca ulang booking untuk menentukan `reason` yang tepat. Pengecekan status di kode lalu update terpisah tidak dipakai, karena membuka race condition.

**Idempoten lewat status.** Request ulang yang menemukan booking sudah berada di status tujuan mengembalikan keadaan saat ini tanpa error, misalnya `complete` kedua mengembalikan Payment yang sama.

**Satu layanan per barber.** Partial unique index `Booking(barberId) WHERE status = 'IN_PROGRESS'` dijaga database (SCH-19). Pelanggarannya menjadi `BARBER_BUSY`.

**Waktu.** Semua syarat waktu (hari ini, 15 menit sebelum jadwal, toleransi no-show) dihitung dengan jam database dalam Asia/Jakarta, bukan jam perangkat.

**Akses Barber.** User dengan role Barber hanya melihat dan mengubah booking miliknya sendiri. Filter `barberId` dari Barber diabaikan dan diganti dengan ID barber miliknya.

### Error umum

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `UNAUTHENTICATED` | `UNAUTHORIZED` | Tidak ada sesi staf yang valid |
| `FORBIDDEN_ROLE` | `FORBIDDEN` | Role tidak boleh menjalankan operasi ini, atau Barber mengakses booking orang lain |
| `BOOKING_NOT_FOUND` | `NOT_FOUND` | Booking tidak ada |
| `INVALID_STATUS` | `CONFLICT` | Status booking tidak mengizinkan transisi ini |
| `BOOKING_HAS_OPEN_DISRUPTION` | `CONFLICT` | Booking sedang dalam recovery; gunakan operasi `recovery.*` |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |

## bookingOps.list

Daftar booking untuk layar barber, kasir, dan Admin. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC query.

```ts
// Input
z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),   // tanggal lokal Asia/Jakarta
  barberId: z.string().uuid().optional(),           // diabaikan untuk role Barber
  status: z.array(z.enum(['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'])).optional(),
}).strict()

// Output
{
  bookings: {
    id: string;
    code: string;
    status: BookingStatus;
    source: 'ONLINE' | 'WALK_IN';
    service: { name: string; durationMinutes: number };
    barber: { id: string; displayName: string };
    customerName: string;
    customerPhone: string | null;
    scheduledStartAt: string;
    scheduledEndAt: string;
    arrivedAt: string | null;
    actualStartAt: string | null;
    actualEndAt: string | null;
    hasOpenDisruption: boolean;
    actions: {                       // dihitung backend untuk user yang meminta
      checkIn: boolean;
      start: boolean;
      complete: boolean;
      markNoShow: boolean;
      reschedule: boolean;
      cancel: boolean;
    };
  }[];                               // urut berdasarkan scheduledStartAt
}
```

`actions` membuat frontend cukup menampilkan atau menyembunyikan tombol tanpa menulis ulang aturan bisnis. Backend tetap memvalidasi ulang setiap aksi saat dijalankan.

## bookingOps.detail

Detail satu booking. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC query.

```ts
// Input
z.object({ bookingId: z.string().uuid() }).strict()

// Output: semua field bookingOps.list, ditambah
{
  customerEmail: string | null;
  price: number;
  cancelledAt: string | null;
  cancellationReason: string | null;
  changes: {                         // riwayat BookingChange, terbaru di atas
    createdAt: string;
    actor: { name: string };
    reason: string;
    oldBarber: string; newBarber: string;
    oldScheduledStartAt: string; newScheduledStartAt: string;
  }[];
  disruptions: { id: string; cause: string; status: string; resolutionType: string | null }[];
  payment: { id: string; amount: number; status: 'UNPAID' | 'PENDING' | 'PAID' } | null;
}
```

## bookingOps.createWalkIn

Membuat booking untuk customer yang datang langsung. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({
  idempotencyKey: z.string().uuid(),
  serviceId: z.string().uuid(),
  barberId: z.string().uuid(),
  startAt: z.string().datetime({ offset: true }),
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim().optional(),        // dinormalisasi ke +628…
  customerEmail: z.string().trim().toLowerCase().email().max(254).optional(),
}).strict()

// Output
{
  booking: { id: string; code: string; status: 'CONFIRMED'; scheduledStartAt: string; scheduledEndAt: string; price: number };
  access: { url: string; viewableUntil: string } | null;   // hanya jika email diisi
  email: { status: 'QUEUED' } | null;
}
```

- Validasi memakai `SlotRules` yang sama dengan `booking.create`, kecuali jeda minimum 30 menit (SCH-18). `startAt` tetap harus kelipatan 15 menit dan belum lewat.
- Customer yang datang pukul 10.07 dicatat di slot terdekat, 10.15; barber boleh langsung mulai karena masih dalam 15 menit sebelum jadwal (SCH-19).
- Token akses dan email hanya dibuat jika email diisi. Tanpa email, pembatalan dilakukan staf lewat `bookingOps.cancelOnBehalf`.
- Idempotensi sama dengan `booking.create`, termasuk `IdempotencyRecord` 10 menit.
- Error: semua error `booking.create` kecuali `RATE_LIMITED`, ditambah error umum.

## bookingOps.reschedule

Memindahkan jadwal booking atas permintaan customer, misalnya memajukan jadwal saat customer datang jauh lebih awal. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({
  bookingId: z.string().uuid(),
  newStartAt: z.string().datetime({ offset: true }),
  reason: z.string().trim().min(3).max(200),
  customerConsent: z.literal(true),     // staf mengonfirmasi customer setuju
}).strict()

// Output
{
  booking: { id: string; code: string; scheduledStartAt: string; scheduledEndAt: string };
  previous: { scheduledStartAt: string };
}
```

Logika (satu transaksi):

1. Booking harus `CONFIRMED` dan tidak punya disruption terbuka.
2. Validasi `newStartAt` dengan `SlotRules`, tanpa jeda 30 menit, dengan booking ini sendiri dikecualikan dari pemeriksaan overlap. Tanpa pengecualian itu, memindahkan 10.00 ke 09.45 akan dianggap bentrok dengan dirinya sendiri.
3. Conditional update jadwal, dengan syarat status masih `CONFIRMED` dan `scheduledStartAt` masih nilai lama.
4. Tulis `BookingChange` berisi jadwal lama, jadwal baru, pelaku, dan alasan.
5. Jika booking punya email, simpan `EmailOutbox` pemberitahuan perubahan jadwal, tanpa token baru.
6. Commit; penolakan exclusion constraint menjadi `SLOT_UNAVAILABLE`.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `INVALID_START_TIME` | `BAD_REQUEST` | Bukan kelipatan 15 menit, sudah lewat, atau lebih dari 30 hari ke depan |
| `OUTSIDE_OPERATING_HOURS` | `BAD_REQUEST` | Pelayanan keluar dari 09.00–22.00 |
| `OUTSIDE_BARBER_SCHEDULE` | `BAD_REQUEST` | Di luar shift barber atau bertabrakan dengan exception |
| `SLOT_UNAVAILABLE` | `CONFLICT` | Overlap dengan booking lain |
| `BOOKING_CHANGED` | `CONFLICT` | Booking diubah orang lain di tengah proses; muat ulang lalu coba lagi |

## bookingOps.checkIn

Mencatat kedatangan customer. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({ bookingId: z.string().uuid() }).strict()
// Output
{ booking: { id: string; status: 'CONFIRMED'; arrivedAt: string } }
```

- Syarat: status `CONFIRMED` dan tanggal jadwal adalah hari ini.
- Status tidak berubah; yang diisi hanya `arrivedAt` dan staf yang mencatat.
- Sudah check-in: kembalikan `arrivedAt` yang ada tanpa error.
- Error khusus: `BOOKING_NOT_TODAY` (`CONFLICT`).

## bookingOps.start

Memulai pelayanan. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({ bookingId: z.string().uuid() }).strict()
// Output
{ booking: { id: string; status: 'IN_PROGRESS'; actualStartAt: string; arrivedAt: string } }
```

- Syarat: status `CONFIRMED`, tanggal jadwal hari ini, waktu sekarang paling cepat 15 menit sebelum `scheduledStartAt` (SCH-19), dan barber tidak sedang melayani booking lain.
- Mengisi `actualStartAt`, serta `arrivedAt` jika masih kosong.
- Sudah `IN_PROGRESS`: kembalikan keadaan saat ini tanpa error.
- Customer yang datang lebih awal dari 15 menit dimajukan dulu lewat `bookingOps.reschedule`.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `BOOKING_NOT_TODAY` | `CONFLICT` | Jadwal bukan hari ini |
| `TOO_EARLY_TO_START` | `CONFLICT` | Lebih dari 15 menit sebelum jadwal; gunakan reschedule |
| `BARBER_BUSY` | `CONFLICT` | Barber masih punya booking `IN_PROGRESS`; selesaikan dulu |

## bookingOps.complete

Menyelesaikan pelayanan dan membuat tagihan. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({ bookingId: z.string().uuid() }).strict()
// Output
{
  booking: { id: string; status: 'COMPLETED'; actualEndAt: string };
  payment: { id: string; amount: number; status: 'UNPAID' | 'PENDING' | 'PAID' };
}
```

Logika (satu transaksi, sesuai Completion Transaction):

1. Conditional update `IN_PROGRESS → COMPLETED`, isi `actualEndAt`.
2. Buat Payment `UNPAID` dengan `amount = priceSnapshot`; unique `Payment.bookingId` mencegah tagihan ganda.
3. Commit. Jika gagal, seluruhnya rollback dan aman dicoba ulang.
4. Sudah `COMPLETED`: kembalikan booking dan Payment yang ada, dengan status Payment terkini.

Layanan yang selesai setelah 22.00 tetap bisa diselesaikan; jam operasional tidak membatasi operasi ini (PAY-23).

## bookingOps.markNoShow

Menandai customer yang tidak datang; baru diterima 15 menit setelah jadwal mulai (SCH-15), sebelum itu ditolak. Akses: Barber (miliknya), Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({ bookingId: z.string().uuid() }).strict()
// Output
{ booking: { id: string; status: 'NO_SHOW' } }
```

- Syarat: status `CONFIRMED`, waktu sekarang paling cepat 15 menit setelah `scheduledStartAt`, dan `arrivedAt` masih kosong (SCH-15).
- Booking dengan disruption terbuka tidak bisa ditandai no-show, karena ketidakhadiran bisa disebabkan gangguan dari barbershop sendiri (BRP-14).
- Sudah `NO_SHOW`: kembalikan keadaan saat ini tanpa error.
- Slot otomatis kembali tersedia karena `NO_SHOW` tidak memblokir interval.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `NO_SHOW_TOO_EARLY` | `CONFLICT` | Toleransi 15 menit belum lewat |
| `CUSTOMER_ALREADY_ARRIVED` | `CONFLICT` | Customer sudah check-in |

## bookingOps.cancelOnBehalf

Membatalkan atas nama customer yang tidak bisa memakai token. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(3).max(200),
}).strict()
// Output
{ booking: { id: string; status: 'CANCELLED'; cancelledAt: string } }
```

Logika (satu transaksi):

1. Conditional update ke `CANCELLED`, hanya jika `CONFIRMED` dan `scheduledStartAt` masih di masa depan. Setelah jadwal lewat, jalurnya adalah `markNoShow`.
2. Catat pelaku staf dan alasan.
3. Tutup disruption terbuka dengan resolusi `CANCELLED`.
4. Jika booking punya email, simpan `EmailOutbox` konfirmasi pembatalan tanpa token (BAT-12).
5. Sudah `CANCELLED`: kembalikan keadaan saat ini tanpa error.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `CANCELLATION_WINDOW_CLOSED` | `CONFLICT` | Pada atau setelah jadwal mulai; gunakan `markNoShow` |

# Detail kontrak — Payment & POS

Modul ini mengubah tagihan `UNPAID` menjadi `PAID` lewat Cash atau QRIS, tanpa pernah mencatat pelunasan dua kali. Sembilan procedure tRPC untuk Cashier dan Admin, ditambah satu webhook REST untuk Midtrans.

## Aturan bersama

**Satu attempt aktif per tagihan.** Partial unique index `PaymentAttempt(paymentId) WHERE status IN ('INITIATING', 'PENDING', 'CANCELLING', 'VERIFYING')` menjamin tidak ada dua percobaan pembayaran berjalan bersamaan (PAY-04). Pelanggarannya menjadi `ATTEMPT_IN_PROGRESS`.

**Order ID Midtrans.** Setiap attempt QRIS memakai `providerOrderId` unik berformat kode booking diikuti nomor percobaan, misalnya `BRB-7K3Q9M-Q1`, `BRB-7K3Q9M-Q2` (PAY-12).

**Nominal.** Selalu dari `Payment.amount` (integer Rupiah), tidak pernah dari frontend. Nominal dari Midtrans berupa string seperti `"50000.00"` dan diubah ke integer sebelum dibandingkan.

**Batas transaksi.** Panggilan ke Midtrans selalu di luar transaksi database (PAY-15). Attempt disimpan sebelum Midtrans dipanggil, supaya transaksi di Midtrans selalu punya catatan di sistem kita.

**Idempotensi.** `payment.recordCash` dan `payment.createQris` menerima `idempotencyKey` (UUID dari frontend) dan memakai `IdempotencyRecord` yang sama dengan `booking.create`.

### Pemetaan status Midtrans

| `transaction_status` Midtrans | Status attempt | Status Payment |
| --- | --- | --- |
| `pending` | `PENDING` | `PENDING` |
| `settlement` | `SUCCEEDED` | `PAID` |
| `expire` | `EXPIRED` | `UNPAID` |
| `cancel` | `CANCELLED` | `UNPAID` |
| `deny`, `failure` | `FAILED` | `UNPAID` |
| Tidak diketahui atau tidak bisa dihubungi | `VERIFYING` | `PENDING` |

Status final (`SUCCEEDED`, `EXPIRED`, `CANCELLED`, `FAILED`) tidak pernah diubah lagi. Notifikasi yang datang terlambat dengan status lebih awal diabaikan (PAY-20).

### Error umum

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `PAYMENT_NOT_FOUND` | `NOT_FOUND` | Tagihan tidak ada |
| `PAYMENT_ALREADY_PAID` | `CONFLICT` | Tagihan sudah `PAID` |
| `ATTEMPT_IN_PROGRESS` | `CONFLICT` | Masih ada attempt aktif; selesaikan atau batalkan dulu |
| `FORBIDDEN_ROLE` | `FORBIDDEN` | Bukan Cashier atau Admin |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |

## Query POS

Tiga query untuk layar kasir. Akses: Cashier, Admin. Transport: tRPC query.

```ts
// pos.payments.list
input:  z.object({ status: z.array(z.enum(['UNPAID', 'PENDING'])).optional() }).strict()
output: {
  payments: {
    id: string;
    amount: number;
    status: 'UNPAID' | 'PENDING';
    booking: { code: string; customerName: string; service: string; barber: string; actualEndAt: string };
  }[];                                  // terlama di atas
}

// pos.payments.findByBookingCode
input:  z.object({ code: z.string().trim().toUpperCase().regex(/^BRB-[0-9A-HJKMNP-TV-Z]{6}$/) }).strict()
output: { payment: { id: string; amount: number; status: PaymentStatus } | null; bookingStatus: BookingStatus }

// pos.payments.detail
input:  z.object({ paymentId: z.string().uuid() }).strict()
output: {
  payment: { id: string; amount: number; status: PaymentStatus; paidAt: string | null };
  booking: { code: string; customerName: string; service: string; barber: string; actualStartAt: string; actualEndAt: string };
  attempts: { id: string; method: 'CASH' | 'QRIS'; status: AttemptStatus; createdAt: string; completedAt: string | null }[];
  receipt: {                              // null selama belum PAID
    method: 'CASH' | 'QRIS';
    amountReceived: number | null;      // Cash
    changeAmount: number | null;        // Cash
    providerTransactionId: string | null; // QRIS
    cashier: { name: string };
    paidAt: string;
  } | null;
}
```

- `pos.payments.list` tidak dibatasi jam operasional (PAY-23).
- `findByBookingCode` mengembalikan `payment: null` jika booking belum selesai dilayani, disertai status booking agar kasir tahu alasannya.
- Struk dicetak dari browser memakai data `receipt` (PAY-27). Nama dan alamat barbershop diambil dari konfigurasi aplikasi.

## payment.recordCash

Mencatat pembayaran tunai. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({
  idempotencyKey: z.string().uuid(),
  paymentId: z.string().uuid(),
  amountReceived: z.number().int().positive(),   // Rupiah
}).strict()

// Output
{
  payment: { id: string; status: 'PAID'; paidAt: string };
  attempt: { id: string; method: 'CASH'; amountReceived: number; changeAmount: number };
}
```

Logika (satu transaksi):

1. Tolak jika `amountReceived` lebih kecil dari `Payment.amount`.
2. Conditional update Payment `UNPAID → PAID`, dengan syarat tidak ada attempt aktif.
3. Buat `PaymentAttempt` Cash berstatus `SUCCEEDED`, dengan `changeAmount = amountReceived − amount` dan kasir yang mencatat.
4. Simpan `IdempotencyRecord`, lalu commit.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `INSUFFICIENT_CASH` | `BAD_REQUEST` | Uang diterima kurang dari tagihan |
| `ATTEMPT_IN_PROGRESS` | `CONFLICT` | Masih ada QRIS aktif; batalkan dulu lewat `payment.cancelQris` |
| `PAYMENT_ALREADY_PAID` | `CONFLICT` | Sudah lunas, termasuk lewat QRIS |
| `IDEMPOTENCY_KEY_REUSED` | `CONFLICT` | Key yang sama dengan input berbeda |

## payment.createQris

Membuat percobaan pembayaran QRIS. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
// Input
z.object({
  idempotencyKey: z.string().uuid(),
  paymentId: z.string().uuid(),
}).strict()

// Output
{
  attempt: {
    id: string;
    status: 'PENDING' | 'VERIFYING';
    providerOrderId: string;      // BRB-7K3Q9M-Q1
    qrString: string | null;      // dirender menjadi gambar QR di frontend
    expiresAt: string | null;     // 15 menit sejak dibuat
  };
}
```

Logika:

1. **Transaksi pertama:** Payment harus `UNPAID` tanpa attempt aktif. Buat attempt `INITIATING` dengan `providerOrderId` baru, ubah Payment ke `PENDING`, simpan `IdempotencyRecord`, commit.
2. **Panggil Midtrans Core API** (charge QRIS) dengan `order_id`, `gross_amount` dari tagihan, dan custom expiry 15 menit (PAY-24). Di luar transaksi.
3. **Transaksi kedua, berhasil:** simpan `qrString`, `providerTransactionId`, dan `expiresAt`; attempt menjadi `PENDING`.
4. **Transaksi kedua, timeout atau error:** attempt menjadi `VERIFYING`, lalu backend langsung mencoba rekonsiliasi lewat Status API. Timeout tidak pernah dianggap gagal.
5. Kirim event ke `payment.onAttemptUpdate` setelah setiap commit.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `ATTEMPT_IN_PROGRESS` | `CONFLICT` | Masih ada attempt aktif |
| `PAYMENT_ALREADY_PAID` | `CONFLICT` | Sudah lunas |
| `PROVIDER_UNAVAILABLE` | `SERVICE_UNAVAILABLE` | Midtrans menolak charge dengan jelas; attempt menjadi `FAILED`, Payment kembali `UNPAID`, Cash bisa dipakai |

## payment.attemptStatus

Status attempt saat ini. Akses: Cashier, Admin. Transport: tRPC query.

```ts
input:  z.object({ attemptId: z.string().uuid() }).strict()
output: { attempt: { id: string; status: AttemptStatus; expiresAt: string | null }; paymentStatus: PaymentStatus }
```

Dipakai saat layar kasir dibuka ulang dan setiap kali koneksi realtime tersambung kembali, supaya tidak ada perubahan yang terlewat.

## payment.onAttemptUpdate

Mengirim perubahan status attempt ke layar kasir secara realtime. Akses: Cashier, Admin. Transport: **tRPC subscription di atas Server-Sent Events (SSE)** (PAY-26).

```ts
input: z.object({ attemptId: z.string().uuid() }).strict()
// setiap event
{ attemptId: string; status: AttemptStatus; paymentStatus: PaymentStatus; occurredAt: string }
```

- **Kenapa SSE, bukan WebSocket:** arah datanya hanya server ke browser, sehingga SSE cukup. SSE berjalan di atas HTTP biasa, otomatis tersambung ulang, membawa cookie sesi staf tanpa konfigurasi tambahan, dan didukung tRPC lewat `httpSubscriptionLink`.
- **Sumber event:** setiap commit yang mengubah attempt (webhook, rekonsiliasi, pembatalan, charge) memancarkan event `attempt.updated` di dalam proses NestJS. Subscription meneruskannya ke browser yang sedang menonton attempt itu.
- **Event dikirim setelah commit**, tidak pernah sebelumnya, supaya layar tidak menampilkan status yang kemudian di-rollback.
- **Stream ditutup** setelah attempt mencapai status final.
- **Batasan MVP:** event emitter di dalam proses hanya bekerja dengan satu instance backend. Jika nanti backend dijalankan lebih dari satu instance, event dipindahkan ke PostgreSQL `LISTEN/NOTIFY` atau Redis pub/sub.

## payment.cancelQris

Membatalkan QRIS pending untuk berpindah ke Cash. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
input:  z.object({ attemptId: z.string().uuid() }).strict()
output: { attempt: { id: string; status: AttemptStatus }; paymentStatus: PaymentStatus }
```

1. Conditional update attempt `PENDING → CANCELLING`; Cash diblokir selama proses (PAY-07).
2. Panggil Cancel API Midtrans, lalu verifikasi lewat Status API (PAY-10).
3. Hasil batal, kedaluwarsa, atau gagal: attempt final dan Payment `UNPAID`, Cash terbuka.
4. Hasil `settlement`: attempt `SUCCEEDED`, Payment `PAID` lewat QRIS (PAY-08).
5. Hasil tidak pasti: attempt `VERIFYING`, Payment tetap `PENDING` (PAY-09).

## payment.reconcileAttempt

Menanyakan status otoritatif ke Midtrans untuk attempt yang tidak pasti. Akses: Cashier, Admin. Transport: tRPC mutation.

```ts
input:  z.object({ attemptId: z.string().uuid() }).strict()
output: { attempt: { id: string; status: AttemptStatus }; paymentStatus: PaymentStatus }
```

Memanggil Midtrans Status API dengan `providerOrderId`, lalu menerapkan pemetaan status yang sama seperti webhook. Aman dipanggil berkali-kali. Tombolnya muncul di layar kasir untuk attempt `VERIFYING`, dan job terjadwal juga menjalankannya untuk attempt yang tertahan.

## POST /webhooks/midtrans

Menerima notifikasi status transaksi dari Midtrans. Akses: Midtrans, dibuktikan dengan signature. Transport: REST controller NestJS, tanpa JWT.

### Logika

1. **Verifikasi signature:** hitung SHA-512 dari `order_id + status_code + gross_amount + server key`, lalu bandingkan dengan `signature_key` memakai `crypto.timingSafeEqual`. Tidak cocok: balas `401`, tidak ada yang diproses.
2. **Cocokkan data:** `order_id` harus sesuai `providerOrderId` sebuah attempt, dan `gross_amount` (diubah ke integer) harus sama dengan `Payment.amount` (PAY-17). Tidak cocok: catat sebagai konflik untuk investigasi.
3. **Terapkan pemetaan status** dalam satu transaksi: conditional update attempt dan Payment (PAY-14). Status final tidak pernah diturunkan; notifikasi berulang tidak mengubah apa pun (PAY-20).
4. **Settlement untuk Payment yang sudah `PAID` lewat attempt lain** dicatat sebagai konflik keuangan, tidak diabaikan (PAY-22).
5. **Commit, pancarkan `attempt.updated`, lalu balas `200`.** Jika commit gagal, balas `5xx` supaya Midtrans mengirim ulang.

### Respons

| Kondisi | HTTP |
| --- | --- |
| Diproses, termasuk notifikasi duplikat | `200` |
| Signature tidak valid | `401` |
| `order_id` tidak dikenal | `200`, dicatat untuk investigasi, supaya Midtrans tidak mengulang tanpa henti |
| Gagal menyimpan | `500` |

Payload webhook disimpan apa adanya di log aplikasi untuk audit (PAY-19), dengan `signature_key` disensor.

# Detail kontrak — Recovery & ScheduleException

Sebelas operasi khusus Admin menangani hari ketika barber tidak bisa melayani booking yang sudah ada, dari mencatat ketidakhadiran sampai setiap booking terdampak selesai. Aturan bisnisnya ada di Booking Recovery Policy v1.0 (BRP-01 sampai BRP-24).

## Model dan aturan bersama

**Satu kejadian, banyak disruption (BRP-20).** Kejadian dicatat sekali sebagai ScheduleException, misalnya “Andi sakit, Senin 09.00–22.00”. Setiap booking yang terdampak mendapat disruption sendiri, karena setiap customer dihubungi, menyetujui, dan diselesaikan dengan cara berbeda.

| Kejadian | ScheduleException | Disruption yang terbentuk |
| --- | --- | --- |
| Andi sakit seharian; booking 09.00, 13.00, 16.00 | Senin 09.00–22.00 | 3 (semua booking) |
| Andi ada keperluan pagi sampai siang | Senin 09.00–14.00 | 2 (09.00 dan 13.00); booking 16.00 tidak terdampak |
| Andi keluar dua kali, 09.00–10.00 dan 13.00–14.00 | Dua exception terpisah | 2 (09.00 dan 13.00) |

Booking dianggap terdampak jika **interval pelayanannya** bersinggungan dengan rentang exception, termasuk sebagian. Booking 14.45–15.15 ikut terdampak oleh exception yang mulai 15.00.

**Satu disruption terbuka per booking (BRP-21).** Jika booking yang sudah punya disruption terbuka terkena penyebab kedua, penyebabnya dicatat di disruption yang sama.

**Status disruption.** `OPEN` saat dibuat; `WAITING_CUSTOMER` setelah upaya kontak yang tidak terhubung; `RESOLVED` dengan `resolutionType` `REASSIGNED`, `RESCHEDULED`, `CANCELLED`, atau `EXCEPTION_CANCELLED`.

**Bukti persetujuan (BRP-23).** `recovery.reassign` dan `recovery.reschedule` wajib menyertakan `consentContactAttemptId`: upaya kontak milik disruption yang sama, dengan `customerConsent = true`.

**Atomik dan divalidasi ulang.** Setiap penyelesaian menulis perubahan booking, `BookingChange`, dan status disruption dalam satu transaksi (BRP-16), dengan `SlotRules` dan exclusion constraint yang sama seperti `booking.create` (BRP-17).

### Error umum

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `DISRUPTION_NOT_FOUND` | `NOT_FOUND` | Disruption tidak ada |
| `DISRUPTION_ALREADY_RESOLVED` | `CONFLICT` | Disruption sudah `RESOLVED` |
| `CONSENT_REQUIRED` | `BAD_REQUEST` | Upaya kontak yang dirujuk tidak ada, milik disruption lain, atau tidak mencatat persetujuan |
| `FORBIDDEN_ROLE` | `FORBIDDEN` | Bukan Admin |

## scheduleExceptions.list

Akses: Admin. Transport: tRPC query.

```ts
input:  z.object({
  barberId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  includeCancelled: z.boolean().default(false),
}).strict()
output: {
  exceptions: {
    id: string;
    barber: { id: string; displayName: string };
    startAt: string; endAt: string;
    reasonCategory: 'SICK' | 'PERSONAL' | 'LEAVE' | 'OTHER';
    status: 'ACTIVE' | 'CANCELLED';
    createdBy: { name: string };
    disruptions: { total: number; open: number; resolved: number };   // ringkasan per kejadian
  }[];
}
```

Ringkasan `disruptions` membuat Admin langsung melihat, misalnya, “Andi sakit: 3 booking terdampak, 1 selesai, 2 terbuka”.

## scheduleExceptions.create

Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({
  barberId: z.string().uuid(),
  startAt: z.string().datetime({ offset: true }),
  endAt: z.string().datetime({ offset: true }),
  reasonCategory: z.enum(['SICK', 'PERSONAL', 'LEAVE', 'OTHER']),
  note: z.string().trim().max(200).optional(),
}).strict()
output: {
  exception: { id: string; startAt: string; endAt: string };
  affected: { bookingId: string; code: string; customerName: string; scheduledStartAt: string; disruptionId: string }[];
  inProgress: { bookingId: string; code: string }[];      // ditangani manual (BRP-15)
}
```

Logika (satu transaksi):

1. Validasi `endAt > startAt` dan barber ada.
2. Simpan exception `ACTIVE`.
3. Cari booking `CONFIRMED` milik barber yang interval pelayanannya bersinggungan dengan `[startAt, endAt)`.
4. Untuk setiap booking: buat disruption `OPEN` dengan `cause = SCHEDULE_EXCEPTION`, atau tambahkan penyebab ke disruption terbuka yang sudah ada (BRP-21).
5. Booking `IN_PROGRESS` yang bersinggungan hanya dilaporkan di `inProgress`.
6. Commit. Sejak saat itu slot barber di rentang tersebut tertutup untuk booking baru (BRP-04).

Tidak ada email yang terkirim otomatis (BRP-22).

## scheduleExceptions.cancel

Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({ exceptionId: z.string().uuid(), reason: z.string().trim().min(3).max(200) }).strict()
output: { exception: { id: string; status: 'CANCELLED' }; closedDisruptions: number }
```

- Hanya bisa sebelum `endAt` lewat.
- Disruption terbuka dari exception ini ditutup dengan `resolutionType = EXCEPTION_CANCELLED`; booking-nya tetap `CONFIRMED` di barber dan jam semula.
- Disruption yang sudah `RESOLVED` tidak diubah.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `INVALID_TIME_RANGE` | `BAD_REQUEST` | `endAt` tidak setelah `startAt` |
| `EXCEPTION_ALREADY_ENDED` | `CONFLICT` | Membatalkan exception yang sudah lewat |

## recovery.disruptions.list

Akses: Admin. Transport: tRPC query.

```ts
input:  z.object({
  status: z.array(z.enum(['OPEN', 'WAITING_CUSTOMER', 'RESOLVED'])).default(['OPEN', 'WAITING_CUSTOMER']),
  exceptionId: z.string().uuid().optional(),     // tampilkan satu kejadian saja
}).strict()
output: {
  disruptions: {
    id: string;
    status: 'OPEN' | 'WAITING_CUSTOMER' | 'RESOLVED';
    cause: 'SCHEDULE_EXCEPTION' | 'BARBER_DEACTIVATED';
    exceptionId: string | null;
    booking: { id: string; code: string; customerName: string; customerPhone: string | null; hasEmail: boolean; service: string; barber: string; scheduledStartAt: string };
    lastContact: { channel: string; outcome: string; attemptedAt: string } | null;
    urgent: boolean;                 // jadwal booking kurang dari 2 jam lagi dan belum selesai
  }[];                               // jadwal booking terdekat di atas
}
```

Frontend bisa mengelompokkan hasilnya per `exceptionId`, sehingga satu kejadian tampil sebagai satu kartu berisi beberapa booking.

## recovery.disruptions.detail

Akses: Admin. Transport: tRPC query.

```ts
input:  z.object({ disruptionId: z.string().uuid() }).strict()
output: {
  disruption: { id: string; status: string; cause: string; resolutionType: string | null; resolvedAt: string | null };
  exception: { id: string; startAt: string; endAt: string; reasonCategory: string } | null;
  booking: { /* sama dengan bookingOps.detail */ };
  contactAttempts: {
    id: string; channel: 'PHONE' | 'WHATSAPP' | 'EMAIL' | 'IN_PERSON';
    outcome: string; customerConsent: boolean; note: string | null;
    performedBy: { name: string }; attemptedAt: string;
    emailStatus: 'PENDING' | 'SENT' | 'FAILED' | null;   // hanya kanal EMAIL
  }[];
}
```

## recovery.contactAttempts.record

Mencatat satu upaya menghubungi customer. Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({
  disruptionId: z.string().uuid(),
  channel: z.enum(['PHONE', 'WHATSAPP', 'IN_PERSON']),        // EMAIL lewat recovery.notifyByEmail
  outcome: z.enum(['CONNECTED', 'NO_ANSWER', 'WRONG_NUMBER', 'MESSAGE_SENT']),
  customerConsent: z.boolean().default(false),
  consentDetail: z.string().trim().max(200).optional(),          // misalnya "setuju pindah ke Rudi 10.00"
  note: z.string().trim().max(500).optional(),
}).strict()
output: { contactAttempt: { id: string }; disruptionStatus: 'OPEN' | 'WAITING_CUSTOMER' }
```

- `customerConsent = true` hanya boleh bersama `outcome = CONNECTED` atau kanal `IN_PERSON`.
- `NO_ANSWER`, `WRONG_NUMBER`, atau `MESSAGE_SENT` mengubah disruption menjadi `WAITING_CUSTOMER`; `CONNECTED` mengembalikannya ke `OPEN`.

## recovery.notifyByEmail

Mengirim email pemberitahuan kepada customer terdampak. Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({ disruptionId: z.string().uuid(), message: z.string().trim().max(500).optional() }).strict()
output: { contactAttempt: { id: string; channel: 'EMAIL' }; email: { status: 'QUEUED' } }
```

- Hanya untuk booking yang punya email; selain itu `CUSTOMER_HAS_NO_EMAIL` (`BAD_REQUEST`).
- Dalam satu transaksi: simpan `EmailOutbox` (tanpa token baru, link akses lama tetap berlaku) dan `RecoveryContactAttempt` kanal `EMAIL` yang merujuk baris outbox itu.
- Status upaya kontak mengikuti status outbox: `PENDING`, `SENT`, atau `FAILED`. `SENT` berarti diterima server email, bukan bukti dibaca customer (BRP-12).
- Email bukan bukti persetujuan; persetujuan tetap dicatat lewat `recovery.contactAttempts.record`.

## recovery.alternatives

Pilihan penyelesaian untuk satu disruption. Akses: Admin. Transport: tRPC query.

```ts
input:  z.object({
  disruptionId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),   // tanggal untuk mencari slot reschedule
}).strict()
output: {
  sameTimeBarbers: { barberId: string; displayName: string }[];     // bisa melayani di jam yang sama
  rescheduleSlots: { barberId: string; displayName: string; startAt: string }[];  // slot tersedia pada tanggal
}
```

Dihitung dengan `SlotRules`, termasuk barber asli jika exception-nya hanya sebagian hari. Hasilnya informatif; validasi akhir terjadi saat menyimpan.

## recovery.reassign

Memindahkan booking ke barber lain di jam yang sama. Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({
  disruptionId: z.string().uuid(),
  newBarberId: z.string().uuid(),
  consentContactAttemptId: z.string().uuid(),
}).strict()
output: { booking: { id: string; barber: { displayName: string }; scheduledStartAt: string }; disruption: { status: 'RESOLVED'; resolutionType: 'REASSIGNED' } }
```

## recovery.reschedule

Memindahkan waktu, opsional sekaligus barber (BRP-24). Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({
  disruptionId: z.string().uuid(),
  newStartAt: z.string().datetime({ offset: true }),
  newBarberId: z.string().uuid().optional(),      // kosong = barber tetap
  consentContactAttemptId: z.string().uuid(),
}).strict()
output: { booking: { id: string; barber: { displayName: string }; scheduledStartAt: string }; disruption: { status: 'RESOLVED'; resolutionType: 'RESCHEDULED' } }
```

Logika reassign dan reschedule (satu transaksi):

1. Disruption belum `RESOLVED`; booking masih `CONFIRMED`.
2. Upaya kontak yang dirujuk milik disruption ini dan mencatat `customerConsent = true` (BRP-23).
3. Validasi jadwal baru dengan `SlotRules`: barber aktif dan melayani layanan ini, slot dalam jam kerja, tanpa exception `ACTIVE`, tanpa overlap; booking ini sendiri dikecualikan dari pemeriksaan overlap. Jeda 30 menit tidak berlaku.
4. Conditional update booking, tulis `BookingChange` (pelaku, alasan dari disruption, nilai lama dan baru), lalu ubah disruption ke `RESOLVED`.
5. Jika booking punya email, simpan `EmailOutbox` pemberitahuan perubahan jadwal.
6. Commit; penolakan exclusion constraint menjadi `SLOT_UNAVAILABLE` dan disruption tetap terbuka.

## recovery.cancel

Pembatalan administratif (BRP-07). Akses: Admin. Transport: tRPC mutation.

```ts
input:  z.object({ disruptionId: z.string().uuid(), reason: z.string().trim().min(3).max(200) }).strict()
output: { booking: { id: string; status: 'CANCELLED'; cancelledAt: string }; disruption: { status: 'RESOLVED'; resolutionType: 'CANCELLED' } }
```

1. Booking masih `CONFIRMED` (pelayanan belum dimulai). Pembatalan boleh dilakukan setelah jadwal mulai, karena ini pengecualian terotorisasi (BRP-08).
2. Minimal satu upaya kontak sudah tercatat, apa pun hasilnya; respons customer tidak wajib (BRP-07, BRP-11).
3. Dalam satu transaksi: booking `CANCELLED` dengan pelaku Admin dan alasan operasional, disruption `RESOLVED`, dan `EmailOutbox` konfirmasi pembatalan jika ada email (BAT-12).

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `SLOT_UNAVAILABLE` | `CONFLICT` | Jadwal atau barber baru sudah terisi |
| `BARBER_SERVICE_NOT_ELIGIBLE` | `BAD_REQUEST` | Barber baru tidak melayani layanan ini |
| `OUTSIDE_BARBER_SCHEDULE` | `BAD_REQUEST` | Di luar shift barber baru atau bertabrakan dengan exception |
| `CONTACT_ATTEMPT_REQUIRED` | `BAD_REQUEST` | Pembatalan tanpa upaya kontak yang tercatat |
| `INVALID_STATUS` | `CONFLICT` | Booking sudah tidak `CONFIRMED` |

# Detail kontrak — Admin management

Dua puluh satu operasi khusus Admin mengelola data master dan laporan. Semuanya memerlukan role Admin yang dicek terhadap data terbaru di database, bukan hanya isi token.

## Aturan bersama

**Efek ke booking yang sudah ada.** Perubahan data master tidak pernah mengubah booking secara diam-diam:

| Perubahan | Efek ke booking yang sudah ada | Aturan |
| --- | --- | --- |
| Harga, durasi, atau buffer layanan | Tidak ada; booking memakai snapshot | SCH-07 |
| Layanan atau assignment dinonaktifkan | Tidak ada; hanya booking baru yang diblokir | DI-02 |
| Jadwal kerja mingguan diganti | Tidak ada; booking tetap dilayani, Admin menerima daftar peringatan | SCH-21 |
| Barber atau user barber dinonaktifkan | Disruption untuk setiap booking mendatang | DI-03 |

**Penghapusan.** Hanya record yang belum dipakai data historis yang bisa dihapus permanen; selebihnya dinonaktifkan (DI-02). Penghapusan yang ditolak menghasilkan `HAS_HISTORY` beserta saran untuk menonaktifkan.

**Audit.** Setiap mutation mencatat aktor, waktu, operasi, dan perubahan pentingnya (BRP-18, PAY-19).

### Error umum

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `FORBIDDEN_ROLE` | `FORBIDDEN` | Bukan Admin |
| `NOT_FOUND` | `NOT_FOUND` | Record tidak ada |
| `HAS_HISTORY` | `CONFLICT` | Hapus permanen ditolak karena sudah dipakai data historis |
| `DUPLICATE` | `CONFLICT` | Nama layanan atau email user sudah dipakai |
| `VALIDATION_ERROR` | `BAD_REQUEST` | Format input salah |

## Layanan

```ts
// admin.services.list (query)
input:  z.object({ includeInactive: z.boolean().default(true) }).strict()
output: { services: { id: string; name: string; price: number; durationMinutes: number; bufferMinutes: number; isActive: boolean; hasHistory: boolean }[] }

// admin.services.create (mutation)
input: z.object({
  name: z.string().trim().min(2).max(80),
  price: z.number().int().positive(),                 // Rupiah
  durationMinutes: z.number().int().min(5).max(240),
  bufferMinutes: z.number().int().min(0).max(60).default(15),
}).strict()

// admin.services.update (mutation): semua field create opsional + serviceId
// admin.services.setActive (mutation): { serviceId, isActive }
// admin.services.delete (mutation): { serviceId }  → HAS_HISTORY jika sudah dipakai
```

`hasHistory` memberi tahu UI apakah tombol hapus atau hanya nonaktifkan yang ditampilkan.

## Barber dan assignment layanan

```ts
// admin.barbers.list (query)
output: { barbers: { id: string; userId: string; displayName: string; isActive: boolean; hasHistory: boolean; services: string[] }[] }

// admin.barbers.create (mutation)
input: z.object({ userId: z.string().uuid(), displayName: z.string().trim().min(2).max(60) }).strict()
// User harus aktif, punya role BARBER, dan belum punya profil barber

// admin.barbers.update (mutation): { barberId, displayName }

// admin.barbers.setActive (mutation)
input:  z.object({ barberId: z.string().uuid(), isActive: z.boolean() }).strict()
output: { barber: { id: string; isActive: boolean }; disruptionsCreated: number }   // DI-03

// admin.barbers.delete (mutation): { barberId } → hanya profil, User tetap ada

// admin.barberServices.list (query): { barberId } → { services: { serviceId, name, isActive }[] }
// admin.barberServices.set (mutation)
input: z.object({ barberId: z.string().uuid(), serviceId: z.string().uuid(), isActive: z.boolean() }).strict()
```

Menonaktifkan assignment hanya memblokir booking baru; booking `CONFIRMED` untuk kombinasi itu tetap berlaku.

## Jadwal kerja

```ts
// admin.workSchedules.list (query): { barberId }
output: { periods: { dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6 | 7; startTime: string; endTime: string }[] }   // "09:00", Senin = 1

// admin.workSchedules.replace (mutation)
input: z.object({
  barberId: z.string().uuid(),
  periods: z.array(z.object({
    dayOfWeek: z.number().int().min(1).max(7),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })).max(28),
}).strict()
output: {
  periods: { dayOfWeek: number; startTime: string; endTime: string }[];
  outsideNewSchedule: { bookingId: string; code: string; customerName: string; scheduledStartAt: string }[];
}
```

- Setiap periode harus berada dalam 09.00–22.00, dengan `endTime` setelah `startTime`; periode di hari yang sama tidak boleh tumpang tindih.
- Seluruh jadwal diganti dalam satu transaksi, sehingga tidak pernah ada keadaan setengah lama setengah baru.
- Jadwal baru langsung berlaku untuk availability dan booking baru. Booking `CONFIRMED` mendatang yang jatuh di luar jadwal baru tetap berlaku dan dilayani (SCH-21), serta dikembalikan di `outsideNewSchedule` sebagai peringatan. Jika barber memang tidak bisa hadir, Admin membuat ScheduleException.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `INVALID_PERIOD` | `BAD_REQUEST` | Di luar jam operasional atau `endTime` tidak setelah `startTime` |
| `OVERLAPPING_PERIODS` | `BAD_REQUEST` | Dua periode di hari yang sama bertumpuk |
| `USER_NOT_BARBER` | `BAD_REQUEST` | User tidak aktif, tidak punya role BARBER, atau sudah punya profil |

## User

```ts
// admin.users.list (query)
output: { users: { id: string; name: string; email: string; roles: Role[]; isActive: boolean; mustChangePassword: boolean; hasBarberProfile: boolean }[] }

// admin.users.create (mutation)
input:  z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  roles: z.array(z.enum(['ADMIN', 'BARBER', 'CASHIER'])).min(1),
}).strict()
output: { user: { id: string }; temporaryPassword: string }   // ditampilkan sekali, berlaku 24 jam

// admin.users.update (mutation): { userId, name?, roles? }
// admin.users.setActive (mutation): { userId, isActive } → { disruptionsCreated: number }
// admin.users.resetPassword (mutation): { userId } → { temporaryPassword: string }
```

- **Password sementara** dibuat acak oleh sistem, bukan diketik Admin, dan hanya muncul sekali di respons. User ditandai `mustChangePassword`.
- **Admin terakhir** tidak bisa dinonaktifkan atau dicabut role Admin-nya (`LAST_ADMIN`).
- **Menonaktifkan user** mencabut semua refresh token. Jika user punya profil barber aktif, profil itu ikut dinonaktifkan dan disruption dibuat untuk booking mendatang, dalam transaksi yang sama (DI-03).
- **Mencabut role BARBER** dari user yang profil barbernya aktif ditolak (`BARBER_PROFILE_ACTIVE`); nonaktifkan profil barbernya dulu.
- **Reset password** untuk akun sendiri ditolak (`USE_CHANGE_PASSWORD`). Reset mencabut semua sesi akun target dan tercatat di audit log.

## Laporan

```ts
// admin.reports.daily (query)
input:  z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict()
output: {
  date: string;                                   // Asia/Jakarta
  bookings: {
    byStatus: { completed: number; cancelled: number; noShow: number; confirmed: number; inProgress: number };
    bySource: { online: number; walkIn: number };
  };
  revenue: {
    total: number;
    byMethod: { cash: number; qris: number };
    byBarber: { barberId: string; displayName: string; amount: number; count: number }[];
    byService: { serviceId: string; name: string; amount: number; count: number }[];   // terlaris di atas
  };
  cashDrawer: { expected: number };              // total Cash PAID hari itu
  outstanding: { unpaid: number; pending: number; amount: number };
}

// admin.reports.paymentConflicts (query)
input:  z.object({ from: z.string(), to: z.string() }).strict()
output: { conflicts: { id: string; type: 'UNEXPECTED_SETTLEMENT' | 'AMOUNT_MISMATCH' | 'UNKNOWN_ORDER'; providerOrderId: string; detail: string; detectedAt: string }[] }
```

- **Pendapatan** dihitung dari Payment `PAID` berdasarkan tanggal `paidAt` dalam Asia/Jakarta (PAY-23). Booking dihitung berdasarkan tanggal `scheduledStartAt`.
- **`byService`** menampilkan jumlah transaksi dan pendapatan per layanan, diurutkan dari yang paling sering dipakai, untuk melihat layanan mana yang paling populer.
- **`cashDrawer.expected`** adalah total nominal Cash yang lunas hari itu, dipakai untuk mencocokkan isi laci kas di akhir hari.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `LAST_ADMIN` | `CONFLICT` | Menonaktifkan atau mencabut role Admin terakhir |
| `BARBER_PROFILE_ACTIVE` | `CONFLICT` | Mencabut role BARBER selagi profil barber aktif |
| `USE_CHANGE_PASSWORD` | `BAD_REQUEST` | Admin me-reset password akunnya sendiri |

# Detail kontrak — Auth

Lima operasi menangani sesi staf: login, perpanjangan sesi, logout, profil, dan ganti password. Detail keputusannya ada di ADR Staff Authentication Strategy.

## Aturan bersama

| Aspek | Ketentuan |
| --- | --- |
| Access token | JWT 15 menit berisi `sub`, `jti`, `exp`; cookie `HttpOnly`, `Secure`, `SameSite=Lax` |
| Refresh token | Nilai acak 32 byte, hash SHA-256 di tabel `RefreshToken`; 7 hari, diperpanjang setiap rotasi; cookie dengan `Path=/auth/refresh` |
| Reuse detection | Refresh token lama yang dipakai lagi mencabut seluruh sesi user itu |
| Password | Argon2id; minimal 10 karakter |
| Password sementara | Acak, berlaku 24 jam; selama `mustChangePassword`, hanya `auth.me`, `auth.changePassword`, dan `auth.logout` yang bisa diakses (`PASSWORD_CHANGE_REQUIRED`) |
| Role | `roles` berupa daftar; Admin mencakup semua izin; dicek terhadap data terbaru untuk operasi sensitif |
| CSRF | `SameSite=Lax` ditambah pemeriksaan header `Origin` pada setiap mutation |
| Rate limit | Login: per email dan IP, misalnya 5 gagal per 15 menit; ganti password: per user |
| Lupa password | Tidak ada fitur mandiri di MVP; staf meminta reset ke Admin. Admin tunggal yang lupa password dipulihkan lewat perintah CLI di server |

## auth.login

Akses: Public. Transport: tRPC mutation.

```ts
input:  z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }).strict()
output: { user: { id: string; name: string; roles: Role[]; mustChangePassword: boolean } }
// access dan refresh token dikirim sebagai cookie, tidak di body
```

- Email tidak terdaftar, password salah, dan akun nonaktif menghasilkan respons yang sama, `INVALID_CREDENTIALS`, supaya penyerang tidak bisa menebak email mana yang terdaftar.
- Password sementara yang kedaluwarsa menghasilkan `TEMP_PASSWORD_EXPIRED`; user meminta reset baru ke Admin.

## POST /auth/refresh

Akses: pemegang refresh cookie. Transport: REST, karena cookie refresh dibatasi ke path ini.

1. Hash refresh token dari cookie, cari di `RefreshToken`.
2. Tidak ada, kedaluwarsa, atau user nonaktif: `401` dan cookie dihapus.
3. Token sudah dirotasi sebelumnya (`replacedById` terisi): reuse terdeteksi, cabut semua sesi user, `401`.
4. Selain itu, dalam satu transaksi: buat refresh token baru (7 hari dari sekarang), tandai yang lama `replacedById`, terbitkan access token baru, set kedua cookie, `204`.

Frontend memanggil endpoint ini otomatis saat menerima `UNAUTHORIZED` karena access token kedaluwarsa, termasuk dari server Nuxt saat SSR, lalu mengulang request semula sekali.

## auth.logout

Akses: Staff. Transport: tRPC mutation. Mencabut refresh token sesi ini dan menghapus kedua cookie. Selalu berhasil, termasuk jika sesi sudah tidak berlaku.

## auth.me

Akses: Staff. Transport: tRPC query.

```ts
output: { user: { id: string; name: string; email: string; roles: Role[]; mustChangePassword: boolean; barber: { id: string; displayName: string } | null } }
```

Dibaca dari database, sehingga perubahan role atau nonaktif langsung terlihat tanpa menunggu token kedaluwarsa.

## auth.changePassword

Akses: Staff, termasuk user yang `mustChangePassword`. Transport: tRPC mutation.

```ts
input:  z.object({
  currentPassword: z.string().min(1).max(200),   // atau password sementara
  newPassword: z.string().min(10).max(200),
}).strict()
output: { success: true }
```

- **Hanya untuk akun sendiri.** ID user diambil dari sesi, tidak pernah dari input, sehingga tidak ada cara mengganti password orang lain lewat operasi ini.
- Wajib menyertakan password saat ini, sehingga sesi yang tertinggal terbuka di perangkat lain tidak cukup untuk mengambil alih akun.
- Password baru tidak boleh sama dengan password lama.
- Setelah berhasil: hapus `mustChangePassword`, cabut semua refresh token lain, dan pertahankan sesi saat ini.

| `reason` | Kode tRPC | Kondisi |
| --- | --- | --- |
| `INVALID_CREDENTIALS` | `UNAUTHORIZED` | Email atau password salah, atau akun nonaktif |
| `TEMP_PASSWORD_EXPIRED` | `UNAUTHORIZED` | Password sementara lewat 24 jam |
| `PASSWORD_CHANGE_REQUIRED` | `FORBIDDEN` | Mengakses operasi lain sebelum mengganti password sementara |
| `WRONG_CURRENT_PASSWORD` | `BAD_REQUEST` | Password saat ini salah |
| `PASSWORD_REUSED` | `BAD_REQUEST` | Password baru sama dengan yang lama |
| `RATE_LIMITED` | `TOO_MANY_REQUESTS` | Terlalu banyak percobaan |
