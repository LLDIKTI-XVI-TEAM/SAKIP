<?php

namespace App\Services\RencanaAksi;

use App\Models\AuditLog;
use App\Models\RencanaAksi;
use App\Models\RencanaAksiVersi;

class CatatanPengembalian
{
    /**
     * Pemanggil wajib mengotorisasi baca RA/versi; hanya proyeksi catatan, bukan akses audit umum.
     *
     * @return array<string, mixed>|null
     */
    public function baca(RencanaAksi $header, ?RencanaAksiVersi $versi): ?array
    {
        if ($versi === null) {
            return null;
        }
        $audit = AuditLog::with('actor:id,nama')->where('objek_tipe', 'rencana_aksi')->where('objek_id', $header->id)
            ->whereIn('tindakan', ['rencana_aksi.kembalikan', 'rencana_aksi.buka_kembali'])
            ->where('nilai_baru->versi_pengajuan_id', $versi->id)->orderByDesc('waktu')->orderByDesc('id')
            ->first(['id', 'actor_id', 'waktu', 'tindakan', 'alasan']);
        if ($audit === null || ! is_string($audit->alasan) || trim($audit->alasan) === '') {
            return null;
        }

        return ['jenis' => $audit->tindakan === 'rencana_aksi.buka_kembali' ? 'buka_kembali' : 'kembalikan',
            'alasan' => $audit->alasan, 'pengembali' => $audit->actor?->nama ?? 'Pengguna',
            'waktu' => $audit->waktu->toIso8601String(), 'nomor_versi' => $versi->nomor];
    }
}
