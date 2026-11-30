<?php

namespace App\Services\Authorization;

/**
 * Katalog izin SAKIP sebagai konstanta: daftar kode, lingkup unit, izin sensitif,
 * dan keterangan baku. Dipisah dari Action agar satu sumber dipakai bersama oleh
 * resolver izin, preset peran, validasi form izin unit, dan halaman Manajemen Akses.
 *
 * Kelas ini hanya data: tidak membaca atau menulis database dan tidak memutuskan
 * izin. Penulisan katalog ke tabel `permissions`, beserta transaksi dan auditnya,
 * dimiliki Action SyncRolePermissionPresets (dipanggil AccessCatalogSeeder saat
 * rilis). Keputusan izin tetap di PermissionResolver.
 */
final class PermissionCatalog
{
    public const ACTIONS = [
        'renstra' => ['create', 'read', 'update', 'delete'],
        'sasaran' => ['create', 'update', 'delete'],
        'indikator' => ['create', 'read', 'update', 'delete'],
        'target' => ['update'],
        'pk' => ['create', 'update'],
        'regulasi' => ['create', 'read', 'update', 'delete'],
        'periode' => ['create', 'update'],
        'jadwal' => ['create', 'update', 'aktivasi', 'tutup', 'buka_kembali'],
        'penanggung_jawab' => ['update'],
        'rencana_aksi' => ['read', 'create', 'update', 'ajukan', 'verifikasi', 'kembalikan', 'sahkan', 'buka_kembali'],
        'kegiatan' => ['read', 'create', 'update', 'delete'],
        'komponen' => ['create', 'read', 'update', 'delete'],
        'jenis_berkas' => ['create', 'read', 'update', 'delete'],
        'berkas' => ['read', 'upload', 'delete'],
        'pengukuran' => ['create', 'update', 'read', 'verifikasi', 'kembalikan', 'sahkan', 'buka_kembali', 'setujui'],
        'status_capaian' => ['update'],
        'rekomendasi' => ['tetapkan'],
        'unit' => ['create', 'read', 'update', 'delete'],
        'pengguna' => ['read'],
        'akses' => ['update'],
        'delegasi' => ['update'],
        'dashboard' => ['read'],
        'laporan' => ['read', 'ekspor', 'unggah'],
        'audit' => ['read'],
        'pengaturan' => ['update'],
    ];

    public const UNIT_SCOPED = ['pengukuran:create', 'pengukuran:update', 'rencana_aksi:create', 'rencana_aksi:update', 'rencana_aksi:ajukan', 'kegiatan:create', 'kegiatan:update'];

    /** Tepat 7 permission lingkup unit yang sah diberikan melalui form/endpoint Grant Unit. */
    public const GRANTABLE_UNIT_PERMISSIONS = [
        'pengukuran:create',
        'pengukuran:update',
        'rencana_aksi:create',
        'rencana_aksi:update',
        'rencana_aksi:ajukan',
        'kegiatan:create',
        'kegiatan:update',
    ];

    /** Label singkat 7 izin unit untuk UI (Izin Unit, kesiapan kerja Penanggung Jawab), urut sama dengan GRANTABLE_UNIT_PERMISSIONS. */
    public const LABEL_IZIN_UNIT = [
        'pengukuran:create' => 'Mengisi pengukuran',
        'pengukuran:update' => 'Mengubah pengukuran',
        'rencana_aksi:create' => 'Menyusun rencana aksi',
        'rencana_aksi:update' => 'Mengubah rencana aksi',
        'rencana_aksi:ajukan' => 'Mengajukan rencana aksi',
        'kegiatan:create' => 'Membuat kegiatan',
        'kegiatan:update' => 'Mengubah kegiatan',
    ];

    /** Izin baca global yang detailnya dibatasi unit berizin (Q12, Q54 §54.1). */
    public const BACA_UNIT_BERIZIN = ['rencana_aksi:read', 'kegiatan:read'];

    public const SENSITIVE = ['penanggung_jawab:update', 'pengukuran:sahkan', 'pengukuran:buka_kembali', 'pengukuran:verifikasi', 'rencana_aksi:verifikasi', 'rencana_aksi:sahkan', 'rencana_aksi:buka_kembali', 'jadwal:aktivasi', 'jadwal:tutup', 'jadwal:buka_kembali', 'status_capaian:update', 'rekomendasi:tetapkan', 'komponen:update', 'komponen:delete', 'jenis_berkas:update', 'jenis_berkas:delete', 'regulasi:update', 'regulasi:delete', 'akses:update', 'pengaturan:update', 'berkas:delete', 'kegiatan:delete', 'unit:delete'];

    public const DESCRIPTION_OVERRIDES = [
        'akses:update' => 'Menetapkan peran pengguna dan mengelola pembatasan izin eksplisit.',
        'delegasi:update' => 'Memberikan dan mencabut grant izin tambahan per unit.',
        'rencana_aksi:read' => 'Membaca rencana aksi sesuai izin efektif dan aturan akses data.',
        'kegiatan:read' => 'Membaca kegiatan sesuai izin efektif dan aturan akses data.',
    ];

    public const DEFAULT_DESCRIPTIONS = [
        'pengukuran:create' => 'Membuat/mengisi pengukuran capaian indikator pada unit tertentu',
        'pengukuran:update' => 'Mengubah pengukuran capaian indikator pada unit tertentu',
        'rencana_aksi:create' => 'Membuat rencana aksi pada unit tertentu',
        'rencana_aksi:update' => 'Mengubah rencana aksi pada unit tertentu',
        'rencana_aksi:ajukan' => 'Mengajukan rencana aksi pada unit tertentu',
        'kegiatan:create' => 'Membuat kegiatan pada unit tertentu',
        'kegiatan:update' => 'Mengubah kegiatan pada unit tertentu',
        'pengguna:read' => 'Melihat data pengguna dan evaluasi izin',
        'unit:read' => 'Melihat master unit organisasi',
        'unit:create' => 'Menambah master unit organisasi',
        'unit:update' => 'Mengubah master unit organisasi',
        'unit:delete' => 'Menghapus master unit kosong (Superadmin)',
        'pengaturan:update' => 'Mengubah setelan aplikasi',
        'renstra:read' => 'Membaca data Renstra',
        'renstra:create' => 'Membuat draft Renstra',
        'renstra:update' => 'Mengubah Renstra',
        'renstra:delete' => 'Menghapus Renstra',
        'pengukuran:verifikasi' => 'Memverifikasi pengukuran capaian',
        'pengukuran:sahkan' => 'Mengesahkan pengukuran capaian',
        'pengukuran:buka_kembali' => 'Membuka kembali pengukuran yang telah disahkan',
        'rencana_aksi:verifikasi' => 'Memverifikasi rencana aksi',
        'rencana_aksi:sahkan' => 'Mengesahkan rencana aksi',
        'rencana_aksi:buka_kembali' => 'Membuka kembali rencana aksi',
        'kegiatan:delete' => 'Menghapus kegiatan',
        'komponen:read' => 'Melihat konfigurasi komponen indikator',
        'komponen:create' => 'Menambah komponen indikator',
        'komponen:update' => 'Mengubah komponen indikator',
        'komponen:delete' => 'Menghapus/menonaktifkan komponen indikator',
        'pk:create' => 'Mencatat Perjanjian Kinerja baru',
        'pk:update' => 'Mengubah dan melampirkan berkas Perjanjian Kinerja',
        'sasaran:create' => 'Menambah sasaran strategis',
        'sasaran:update' => 'Mengubah sasaran strategis',
        'sasaran:delete' => 'Menghapus sasaran strategis',
        'indikator:read' => 'Melihat sasaran strategis dan indikator kinerja',
        'indikator:create' => 'Menambah indikator kinerja',
        'indikator:update' => 'Mengubah indikator kinerja',
        'indikator:delete' => 'Mengarsipkan indikator kinerja',
        'target:update' => 'Mengubah target Renstra serta baseline dan target tahunan Perjanjian Kinerja',
        'penanggung_jawab:update' => 'Menetapkan dan mengganti penanggung jawab indikator',
        'regulasi:read' => 'Melihat dasar aturan',
        'regulasi:create' => 'Menambah dasar aturan',
        'regulasi:update' => 'Mengubah dasar aturan',
        'regulasi:delete' => 'Menghapus dasar aturan',
        'jenis_berkas:read' => 'Melihat persyaratan berkas bukti',
        'jenis_berkas:create' => 'Menambah persyaratan berkas bukti',
        'jenis_berkas:update' => 'Mengubah persyaratan berkas bukti',
        'jenis_berkas:delete' => 'Menghapus persyaratan berkas bukti',
        'periode:create' => 'Menambah periode pengukuran',
        'periode:update' => 'Mengubah periode pengukuran',
        'jadwal:create' => 'Membuat jadwal tahunan',
        'jadwal:update' => 'Mengubah jadwal tahunan, termasuk tanggal buka dan tutup pengisian',
        'jadwal:aktivasi' => 'Mengaktifkan jadwal tahunan',
        'jadwal:tutup' => 'Menutup jadwal tahunan',
        'jadwal:buka_kembali' => 'Membuka kembali jadwal tahunan yang sudah ditutup untuk sesi koreksi, serta menambah indikator ke jadwal aktif yang belum ditutup (perlu indikator:read)',
        'rencana_aksi:kembalikan' => 'Mengembalikan rencana aksi yang diajukan atau diverifikasi untuk diperbaiki',
        'pengukuran:read' => 'Melihat pengukuran capaian indikator',
        'pengukuran:kembalikan' => 'Mengembalikan pengukuran yang diajukan atau diverifikasi untuk diperbaiki',
        'pengukuran:setujui' => 'Menyetujui pengukuran yang telah disahkan (fase lanjutan, belum digunakan)',
        'status_capaian:update' => 'Menetapkan status capaian pada pengukuran yang telah disahkan',
        'rekomendasi:tetapkan' => 'Menyusun dan menetapkan Rekomendasi Pimpinan',
        'berkas:read' => 'Melihat dan mengunduh berkas lampiran dan bukti sesuai aturan lampiran tiap modul',
        'berkas:upload' => 'Mengunggah berkas lampiran dan bukti sesuai aturan lampiran tiap modul',
        'berkas:delete' => 'Menghapus berkas lampiran dan bukti sesuai aturan lampiran tiap modul',
        'dashboard:read' => 'Melihat Dashboard ringkasan capaian kinerja',
        'laporan:read' => 'Melihat rekap laporan kinerja',
        'laporan:ekspor' => 'Mengekspor rekap kinerja ke Excel dan mengunduh arsip PDF dokumen resmi',
        'laporan:unggah' => 'Mengunggah arsip PDF dokumen resmi bertanda tangan',
        'audit:read' => 'Melihat Jejak Audit perubahan data',
    ];

    /** Katalog kode tunggal; perubahan kode dilakukan melalui rilis dan seeder. @return list<string> */
    public static function codes(): array
    {
        $codes = [];
        foreach (self::ACTIONS as $entity => $actions) {
            foreach ($actions as $action) {
                $codes[] = $entity.':'.$action;
            }
        }

        return $codes;
    }
}
