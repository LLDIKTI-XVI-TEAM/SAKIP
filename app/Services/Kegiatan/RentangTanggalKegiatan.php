<?php

namespace App\Services\Kegiatan;

use App\Models\Periode;
use Illuminate\Validation\ValidationException;

/**
 * Tanggal kegiatan wajib di dalam rentang tanggal periode kegiatan pada tahun kegiatan (Q70 §70.1 butir 3):
 * tanggal realisasi (Q74 §74.2 butir 3) dan tanggal rencana yang terisi (Q95). Batas inklusif.
 * Pemanggil mengunci periode lebih dahulu.
 */
class RentangTanggalKegiatan
{
    public function pastikan(Periode $periode, int $tahun, string $tanggal, string $field, string $label): void
    {
        $rentang = $periode->rentangPadaTahun($tahun)
            ?? throw ValidationException::withMessages([$field => "Tanggal periode {$periode->nama} belum diatur di Master Periode."]);
        if ($tanggal < $rentang['mulai'] || $tanggal > $rentang['selesai']) {
            throw ValidationException::withMessages([$field => "{$label} harus di dalam rentang {$periode->nama} {$tahun} ({$rentang['mulai']} sampai {$rentang['selesai']})."]);
        }
    }
}
