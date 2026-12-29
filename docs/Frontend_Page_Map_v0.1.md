# Frontend Page Map v0.1

25 Des 2026 · @Hantz

Aplikasi Nuxt 4 punya 21 halaman: 4 untuk customer tanpa login dan 17 untuk staf. Semua 63 operasi di API Contract v0.1 dipanggil oleh minimal satu halaman, kecuali tiga yang memang tidak dipanggil langsung dari UI.

## Keputusan

| Topik | Keputusan | Alasan |
| --- | --- | --- |
| Mode rendering | Area publik SSR; area staf client-only, diatur lewat `routeRules` | Halaman publik cepat tampil dan bisa diindeks; area staf tidak butuh SEO dan login lewat cookie jadi jauh lebih sederhana tanpa SSR |
| Perangkat barber | Setiap barber memakai perangkatnya sendiri (HP atau tablet per meja), sehingga sesi 7 hari aman | Tidak ada tablet bersama |
| Kasir sebagai cadangan | Kasir juga boleh menjalankan check-in, mulai, selesai, dan no-show untuk semua barber | Barbershop kecil bisa menjalankan seluruh alur dari meja kasir, dan tetap jalan saat HP barber bermasalah |
| Navigasi multi-peran | Satu menu gabungan sesuai role; setelah login diarahkan ke area prioritas tertinggi: Admin, lalu Kasir, lalu Barber | User yang merangkap tidak perlu berganti peran |
| Halaman sukses booking | Sama dengan halaman akses (`/booking/akses#t=…`) dengan banner “Booking berhasil dibuat” | Aman saat di-refresh dan identik dengan link di email |

## Area publik

Empat halaman untuk customer tanpa login, dirender di server dan dirancang mobile-first.

| Rute | Isi | Operasi |
| --- | --- | --- |
| `/` | Beranda: daftar layanan dengan harga dan durasi, daftar barber, tombol “Booking sekarang” | `catalog.services.list`, `catalog.barbers.list` |
| `/booking` | Wizard 4 langkah dalam satu halaman: pilih layanan → pilih barber → pilih tanggal dan jam → isi data diri dan konfirmasi | `catalog.services.list`, `catalog.barbers.list`, `availability.slots`, `booking.create` |
| `/booking/akses` | Detail booking, unduh atau cetak, batalkan; juga halaman sukses setelah booking | `booking.accessByToken`, `booking.cancelByToken` |
| `/booking/cari` | Form untuk menempel token atau link akses, lalu diteruskan ke `/booking/akses` | — |

Catatan:

- Wizard menyimpan pending submission (input dan `idempotencyKey`) di `sessionStorage`, sehingga refresh di tengah pengiriman tidak membuat booking ganda.
- `/booking/akses` membaca token dari bagian setelah `#`, dan tidak boleh memuat script pihak ketiga yang bisa membaca `location.hash`.

## Area staf

Tujuh belas halaman untuk staf yang login, dirender di browser saja. Kasir dirancang untuk desktop atau tablet, barber untuk HP atau tablet, dan Admin untuk desktop.

| Rute | Peran | Isi | Operasi |
| --- | --- | --- | --- |
| `/login` | Semua staf | Login | `auth.login` |
| `/ganti-password` | Semua staf | Ganti password; satu-satunya halaman yang bisa dibuka selama `mustChangePassword` | `auth.changePassword` |
| `/barber` | Barber | Jadwal milik sendiri per tanggal: check-in, mulai, selesai, no-show | `bookingOps.list`, `checkIn`, `start`, `complete`, `markNoShow` |
| `/kasir` | Cashier | Antrean hari ini untuk semua barber: check-in, mulai, selesai, no-show, majukan jadwal, batalkan atas nama customer | `bookingOps.list`, `detail`, `checkIn`, `start`, `complete`, `markNoShow`, `reschedule`, `cancelOnBehalf` |
| `/kasir/walk-in` | Cashier | Booking untuk customer yang datang langsung | `catalog.*`, `availability.slots`, `bookingOps.createWalkIn` |
| `/kasir/tagihan` | Cashier | Daftar tagihan `UNPAID` dan `PENDING`, pencarian lewat kode booking | `pos.payments.list`, `pos.payments.findByBookingCode` |
| `/kasir/tagihan/[id]` | Cashier | Bayar Cash atau QRIS dengan status realtime, batalkan QRIS, rekonsiliasi | `pos.payments.detail`, `payment.recordCash`, `createQris`, `onAttemptUpdate`, `attemptStatus`, `cancelQris`, `reconcileAttempt` |
| `/kasir/tagihan/[id]/struk` | Cashier | Struk siap cetak | `pos.payments.detail` |
| `/admin` | Admin | Ringkasan hari ini dan disruption mendesak | `admin.reports.daily`, `recovery.disruptions.list` |
| `/admin/booking` | Admin | Semua booking lintas tanggal dan barber | `bookingOps.list`, `detail` |
| `/admin/recovery` | Admin | Disruption terbuka, dikelompokkan per kejadian | `recovery.disruptions.list`, `scheduleExceptions.list` |
| `/admin/recovery/[id]` | Admin | Kontak customer, kirim email, cari alternatif, selesaikan | `recovery.disruptions.detail`, `contactAttempts.record`, `notifyByEmail`, `alternatives`, `reassign`, `reschedule`, `cancel` |
| `/admin/jadwal` | Admin | Jadwal mingguan dan exception per barber | `admin.workSchedules.*`, `scheduleExceptions.*` |
| `/admin/layanan`, `/admin/barber`, `/admin/user` | Admin | Kelola layanan, barber beserta layanannya, dan akun staf | `admin.services.*`, `admin.barbers.*`, `admin.barberServices.*`, `admin.users.*` |
| `/admin/laporan` | Admin | Laporan harian dan konflik pembayaran | `admin.reports.daily`, `admin.reports.paymentConflicts` |

## Navigasi dan penjagaan akses

**Layout staf bersama.** Semua halaman staf memakai satu layout berisi menu dan tombol keluar. Saat aplikasi dibuka, layout memanggil `auth.me` untuk mengetahui nama, role, dan status `mustChangePassword`; tombol keluar memanggil `auth.logout`.

**Menu sesuai role.** Menu menampilkan area yang dimiliki user: Barber, Kasir, dan/atau Admin. Admin melihat semua area. Setelah login, user diarahkan ke area prioritas tertinggi.

| Role user | Halaman awal setelah login | Area di menu |
| --- | --- | --- |
| `[ADMIN]` | `/admin` | Admin, Kasir, Barber |
| `[CASHIER]` | `/kasir` | Kasir |
| `[BARBER]` | `/barber` | Barber |
| `[BARBER, CASHIER]` | `/kasir` | Kasir, Barber |

**Penjagaan di frontend hanya untuk kenyamanan.** Route middleware Nuxt mengarahkan user yang belum login ke `/login`, user dengan `mustChangePassword` ke `/ganti-password`, dan user tanpa role yang sesuai ke halaman awalnya. Penjaga sebenarnya tetap pengecekan role di backend pada setiap operasi.

**Refresh otomatis.** Saat sebuah operasi gagal karena access token kedaluwarsa, client tRPC memanggil `POST /auth/refresh` lalu mengulang request itu sekali. Jika refresh juga gagal, user diarahkan ke `/login`.

## Cakupan operasi API

Setiap operasi di API Contract v0.1 punya halaman pemanggil, kecuali tiga yang memang tidak dipanggil dari layar:

| Operasi | Dipanggil oleh |
| --- | --- |
| `POST /webhooks/midtrans` | Server Midtrans |
| `GET /health` | Platform deployment |
| `POST /auth/refresh` | Client tRPC secara otomatis, di balik layar |

`auth.me` dan `auth.logout` dipanggil oleh layout staf bersama, bukan oleh satu halaman tertentu.
