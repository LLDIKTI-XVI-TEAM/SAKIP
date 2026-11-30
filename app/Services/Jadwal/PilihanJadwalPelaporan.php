<?php

namespace App\Services\Jadwal;

use App\Models\JadwalTahunan;
use App\Models\PeriodeJadwal;
use Illuminate\Database\Eloquent\Builder;

class PilihanJadwalPelaporan
{
    /**
     * Jendela berjalan mengalahkan tahun kalender, termasuk pengisian TW IV lintas tahun.
     *
     * @param  Builder<JadwalTahunan>  $query
     */
    public function jadwal(Builder $query): ?JadwalTahunan
    {
        $tanggal = today(config('app.business_timezone'))->toDateString();
        $tahun = (int) substr($tanggal, 0, 4);

        return (clone $query)->where('status', 'aktif')->whereHas('periode', fn ($p) => $p
            ->where('pengisian_mulai', '<=', $tanggal)->where('pengisian_selesai', '>=', $tanggal))
            ->reorder()->orderByDesc('tahun')->orderBy('id')->first()
            ?? (clone $query)->reorder()->orderByRaw('CASE WHEN tahun = ? THEN 0 WHEN tahun < ? THEN 1 ELSE 2 END', [$tahun, $tahun])
                ->orderByRaw('ABS(tahun - ?)', [$tahun])->orderBy('id')->first();
    }

    /** Pemilihan hanya konteks baca; bukan izin pengisian atau perubahan jendela. */
    public function periode(?JadwalTahunan $jadwal): ?PeriodeJadwal
    {
        if ($jadwal === null) {
            return null;
        }
        $jadwal->loadMissing('periode.periode');
        $tanggal = today(config('app.business_timezone'))->toDateString();
        $periode = $jadwal->periode->sortBy('periode.urutan');
        $dimulai = $periode->filter(fn ($p) => $p->pengisian_mulai->toDateString() <= $tanggal);

        return ($jadwal->status === 'aktif' ? $dimulai->first(fn ($p) => $p->pengisian_selesai->toDateString() >= $tanggal) : null)
            ?? $dimulai->sortByDesc('pengisian_mulai')->first() ?? $periode->first();
    }

    /**
     * Metadata terbatas untuk memilih jadwal dan periode sebelum sekali Terapkan.
     *
     * @return list<array{id: string, nama: string, belum_dibuka: bool}>
     */
    public function pilihanPeriode(JadwalTahunan $jadwal): array
    {
        $jadwal->loadMissing('periode.periode');
        $tanggal = today(config('app.business_timezone'))->toDateString();

        return $jadwal->periode->sortBy('periode.urutan')->map(fn ($p) => [
            'id' => $p->periode_id, 'nama' => $p->periode->nama, 'belum_dibuka' => $p->pengisian_mulai->toDateString() > $tanggal,
        ])->values()->all();
    }
}
