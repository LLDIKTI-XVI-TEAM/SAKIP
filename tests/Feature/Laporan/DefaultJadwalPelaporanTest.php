<?php

namespace Tests\Feature\Laporan;

use App\Models\JadwalTahunan;
use App\Models\Periode;
use App\Models\PeriodeJadwal;
use App\Services\Jadwal\PilihanJadwalPelaporan;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\Concerns\CreatesPengukuranFixture;
use Tests\TestCase;

class DefaultJadwalPelaporanTest extends TestCase
{
    use CreatesPengukuranFixture, RefreshDatabase;

    public function test_ketiga_halaman_memilih_jendela_berjalan_dan_menghormati_pilihan_eksplisit(): void
    {
        $depan = $this->jadwalTahun(2027);
        $this->actingAs($this->actor);
        foreach (['/rekomendasi', '/laporan/rekap', '/laporan/dokumen-resmi'] as $url) {
            $this->get($url)->assertOk()->assertInertia(fn ($p) => $p->where('filters.jadwal_id', $this->jadwal->id));
        }
        $this->get('/laporan/rekap?jadwal_id='.$depan->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('filters.jadwal_id', $depan->id)->where('filters.periode_id', '')
            ->has('pilihan_jadwal.0.periode', 1));
        $this->get('/laporan/dokumen-resmi?jadwal_id='.$depan->id.'&jenis=triwulan')->assertOk()
            ->assertInertia(fn ($p) => $p->where('filters.jadwal_id', $depan->id)->where('pilihan_periode.0.belum_dibuka', true));
    }

    public function test_prioritas_lintas_tahun_dan_fallback_tidak_memilih_draf(): void
    {
        $depan = $this->jadwalTahun(2027);
        $this->travelTo(now()->setDate(2027, 1, 5));
        $akhir = Periode::create(['nama' => 'Triwulan IV', 'urutan' => 4, 'aktif' => true, 'is_nilai_akhir' => true,
            'bulan_mulai' => 10, 'hari_mulai' => 1, 'bulan_selesai' => 12, 'hari_selesai' => 31]);
        $lintasTahun = PeriodeJadwal::create(['jadwal_id' => $this->jadwal->id, 'periode_id' => $akhir->id,
            'pengisian_mulai' => '2026-12-01', 'pengisian_selesai' => '2027-01-10']);
        $this->jadwal->update(['penutupan' => '2027-03-31']);
        $pemilih = app(PilihanJadwalPelaporan::class);
        $query = JadwalTahunan::whereIn('status', ['aktif', 'ditutup']);
        $this->assertSame($this->jadwal->id, $pemilih->jadwal($query)->id);
        $this->travelTo(now()->setDate(2027, 3, 5));
        $lintasTahun->update(['pengisian_selesai' => '2027-03-10']);
        $this->assertSame($depan->id, $pemilih->jadwal($query)->id);
        $this->travelTo(now()->setDate(2027, 3, 20));
        $this->assertSame($depan->id, $pemilih->jadwal($query)->id);
        $depan->update(['status' => 'draft']);
        $this->assertSame($this->jadwal->id, $pemilih->jadwal($query)->id);
        $this->travelTo(now()->setDate(2025, 1, 1));
        $this->assertSame($this->jadwal->id, $pemilih->jadwal($query)->id);
        $this->assertNull($pemilih->jadwal((clone $query)->where('tahun', 2040)));
    }

    public function test_periode_default_mengikuti_jendela_lalu_terakhir_dimulai_dan_pertama(): void
    {
        $p2 = Periode::create(['nama' => 'Triwulan II', 'urutan' => 2, 'aktif' => true, 'is_nilai_akhir' => false]);
        PeriodeJadwal::create(['jadwal_id' => $this->jadwal->id, 'periode_id' => $p2->id,
            'pengisian_mulai' => '2026-06-01', 'pengisian_selesai' => '2026-06-30']);
        $this->actingAs($this->actor);
        foreach (['2026-06-15' => $p2->id, '2026-07-01' => $p2->id, '2026-01-01' => $this->pengukuran->periode_id] as $tanggal => $id) {
            $this->travelTo(Carbon::parse($tanggal, config('app.business_timezone')));
            foreach (['/rekomendasi', '/laporan/dokumen-resmi?jenis=triwulan'] as $url) {
                $this->get($url)->assertOk()->assertInertia(fn ($p) => $p->where('filters.periode_id', $id));
            }
            $this->get('/laporan/rekap')->assertOk()->assertInertia(fn ($p) => $p->where('filters.periode_id', ''));
        }
    }

    private function jadwalTahun(int $tahun): JadwalTahunan
    {
        $jadwal = JadwalTahunan::create(['renstra_id' => $this->jadwal->renstra_id, 'tahun' => $tahun,
            'penutupan' => $tahun.'-12-31', 'status' => 'aktif']);
        PeriodeJadwal::create(['jadwal_id' => $jadwal->id, 'periode_id' => $this->pengukuran->periode_id,
            'pengisian_mulai' => $tahun.'-03-01', 'pengisian_selesai' => $tahun.'-03-15']);

        return $jadwal;
    }
}
