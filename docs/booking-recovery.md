# Booking Recovery Policy v1.0

**Project:** Barbershop Booking & POS Platform  
**Milestone:** 0.2 — System Design  
**Status:** Approved — Domain Policy  
**Scope:** Penanganan booking terdampak oleh ketidaktersediaan barber.

## 1. General Principles

**BRP-01 — Emergency ScheduleException**

Admin dapat membuat ScheduleException untuk cuti atau keadaan darurat, termasuk pada hari yang sama, meskipun terdapat booking yang sudah dikonfirmasi.

**BRP-02 — Existing Bookings**

ScheduleException tidak otomatis membatalkan, memindahkan, atau mengubah status booking yang sudah dibuat.

**BRP-03 — Booking Disruption**

Sistem mengidentifikasi booking terdampak dan mencatat kebutuhan recovery. Booking tetap mempertahankan lifecycle status-nya selama belum ada tindakan penyelesaian.

**BRP-04 — New Booking Restriction**

Booking baru tidak boleh dibuat jika interval pelayanan bertabrakan dengan ScheduleException yang membuat barber tidak tersedia.

## 2. Recovery Actions

**BRP-05 — Reassign Barber**

Admin dapat menawarkan barber pengganti dengan persetujuan customer. Backend wajib memvalidasi eligibility, availability, dan tidak adanya konflik jadwal sebelum perubahan disimpan.

**BRP-06 — Reschedule**

Perubahan tanggal atau waktu memerlukan persetujuan customer serta validasi ulang terhadap seluruh scheduling rules.

**BRP-07 — Administrative Cancellation**

Admin berwenang membatalkan booking apabila barbershop tidak dapat memenuhi layanan, dengan ketentuan:

- Pelayanan belum dimulai.
- Alasan operasional dicatat.
- Upaya menghubungi customer telah dicatat.
- Pembatalan dilakukan melalui operasi backend yang terotorisasi.
- Pemberitahuan pembatalan kepada customer tetap diupayakan dan hasilnya dicatat.

Pembatalan operasional tidak memerlukan respons customer sebagai syarat mutlak ketika layanan benar-benar tidak dapat dipenuhi.

**BRP-08 — Customer Cancellation**

Aturan pembatalan mandiri customer tetap berlaku: hanya sebelum waktu mulai terjadwal.

Pembatalan administratif karena gangguan operasional merupakan pengecualian terotorisasi terhadap aturan tersebut.

## 3. Customer Communication

**BRP-09 — Consent**

Reassign dan reschedule memerlukan persetujuan customer.

**BRP-10 — Contact Attempts**

Setiap upaya komunikasi memiliki catatan minimal:

- Waktu komunikasi.
- Kanal komunikasi.
- Admin yang menghubungi.
- Hasil komunikasi.
- Persetujuan customer, apabila diperoleh.

**BRP-11 — Unreachable Customer**

Jika customer tidak dapat dihubungi, recovery tetap terbuka sampai Admin mengambil tindakan yang sah.

Jika layanan tidak dapat dipenuhi, Admin boleh membatalkan booking sesuai BRP-07.

**BRP-12 — Notification Outcome**

Sistem membedakan pemberitahuan yang belum dilakukan, telah diupayakan, berhasil dikirim, dan gagal dikirim apabila informasi tersebut tersedia.

Pemberitahuan tidak boleh dinyatakan diterima customer tanpa bukti yang memadai.

## 4. Booking Lifecycle

**BRP-13 — State Separation**

Booking lifecycle dan recovery lifecycle disimpan sebagai konsep yang terpisah.

Recovery status yang direncanakan:

- `OPEN`
- `WAITING_CUSTOMER`
- `RESOLVED`

Resolution type:

- `REASSIGNED`
- `RESCHEDULED`
- `CANCELLED`

**BRP-14 — No-Show Protection**

Customer tidak boleh ditandai NO_SHOW karena kegagalan operasional barbershop.

Customer yang sudah check-in tidak boleh dianggap NO_SHOW hanya karena pelayanan terlambat.

**BRP-15 — In-Progress Services**

Gangguan pada pelayanan yang telah dimulai harus ditangani secara manual oleh Admin. Sistem tidak otomatis menandai pelayanan selesai, membatalkan booking, atau melunasi pembayaran.

## 5. Data Integrity & Audit

**BRP-16 — Atomic Recovery**

Perubahan booking dan penyelesaian recovery harus tersimpan secara konsisten. Operasi yang gagal tidak boleh meninggalkan perubahan parsial.

**BRP-17 — Concurrency Validation**

Reassign dan reschedule harus memvalidasi ulang slot ketika perubahan benar-benar disimpan.

**BRP-18 — Audit Trail**

Sistem mencatat aktor, waktu, jenis tindakan, alasan, dan perubahan yang dilakukan terhadap booking.

**BRP-19 — Booking History**

Histori perubahan jadwal dan barber harus tetap dapat ditelusuri. Mengubah booking tidak berarti menghapus jejak jadwal sebelumnya.

## 6. Recovery Details (Addendum, Milestone 0.2)

**BRP-20 — One Event, Many Disruptions**

Satu ScheduleException (atau satu penonaktifan barber) adalah satu kejadian. Setiap booking terdampak mendapat disruption sendiri, karena setiap customer dihubungi, menyetujui, dan diselesaikan secara terpisah. Ketidaktersediaan sebagian hari dicatat dengan rentang waktu exception; booking di luar rentang itu tidak terdampak.

**BRP-21 — One Open Disruption per Booking**

Satu booking hanya boleh memiliki satu disruption terbuka. Penyebab tambahan untuk booking yang sama dicatat pada disruption yang sudah ada.

**BRP-22 — Email Notification (Admin-Triggered)**

Admin dapat mengirim email pemberitahuan kepada customer terdampak per disruption melalui outbox. Email tidak dikirim otomatis saat exception dibuat. Setiap pengiriman tercatat sebagai upaya kontak dengan kanal email, dan hasilnya mengikuti status outbox (BRP-12).

**BRP-23 — Consent Evidence**

Reassign dan reschedule wajib merujuk satu upaya kontak yang mencatat persetujuan customer untuk disruption tersebut.

**BRP-24 — Combined Change**

Reschedule boleh sekaligus mengganti barber. Perubahan waktu dan barber dicatat dalam satu baris `BookingChange`.

## 7. Out of Scope for MVP

- Automatic rescheduling.
- Automatic barber reassignment.
- WhatsApp/SMS notification gateway.
- Pemrosesan otomatis kompensasi customer.
- Transfer otomatis pelayanan yang sudah berjalan.

## 8. Approved Outcome

Booking Recovery Policy telah disepakati sebagai acuan domain untuk Scheduling, Booking, dan Admin Dashboard.

Detail persistence, transaksi, tRPC procedures, authorization, dan UI akan ditentukan pada fase desain teknis dan implementasi.
