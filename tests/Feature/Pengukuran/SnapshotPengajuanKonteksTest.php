<?php

namespace Tests\Feature\Pengukuran;

use App\Models\Kegiatan;
use App\Models\KlaimKegiatan;
use App\Models\RencanaAksi;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Concerns\CreatesPengukuranFixture;
use Tests\TestCase;

/**
 * Q92 (#279): pengajuan pengukuran membekukan sasaran, anggaran kegiatan, dan
 * penanda kegiatan bersama dalam bentuk yang dibaca rekap dan ekspor
 * (Data Model §2.20a; fixture pembaca RekapIndikatorPeriodeTest).
 */
class SnapshotPengajuanKonteksTest extends TestCase
{
    use CreatesPengukuranFixture, RefreshDatabase;

    public function test_sasaran_dibekukan_dari_master_saat_pengajuan_dan_tidak_mengikuti_perubahan_sesudahnya(): void
    {
        $sasaran = $this->pengukuran->indikator->sasaranStrategis;
        $sasaran->update(['kode' => 'S-CANARY-279', 'deskripsi' => 'Sasaran canary saat pengajuan']);

        $this->ajukan($this->actor);
        $sasaran->update(['kode' => 'S-BERUBAH', 'deskripsi' => 'Sasaran setelah pengajuan']);

        $this->assertEquals(['id' => $sasaran->id, 'kode' => 'S-CANARY-279', 'deskripsi' => 'Sasaran canary saat pengajuan'], $this->snapshotMentah()['sasaran']);
    }

    public function test_anggaran_kegiatan_selalu_ditulis_dan_nol_dibedakan_dari_kosong(): void
    {
        $this->kegiatan('Kegiatan nol', 0);
        $this->kegiatan('Kegiatan kosong', null);
        $this->kegiatan('Kegiatan beranggaran', 5000000);

        $this->ajukan($this->actor);

        $kegiatan = collect($this->snapshotMentah()['klaim'])->mapWithKeys(fn (array $klaim) => [$klaim['kegiatan']['nama'] => $klaim['kegiatan']]);
        $this->assertCount(3, $kegiatan);
        $kegiatan->each(fn (array $item) => $this->assertArrayHasKey('anggaran', $item));
        $this->assertSame('0', $kegiatan['Kegiatan nol']['anggaran']);
        $this->assertNull($kegiatan['Kegiatan kosong']['anggaran']);
        $this->assertSame('5000000', $kegiatan['Kegiatan beranggaran']['anggaran']);
    }

    public function test_penanda_kegiatan_bersama_dihitung_saat_pengajuan_lalu_dibekukan(): void
    {
        $bersama = $this->kegiatan('Kegiatan bersama', 1000000);
        $tunggal = $this->kegiatan('Kegiatan tunggal', 2000000);
        $lain = $this->rencanaAksiIkuLain();
        $this->klaim($lain, $bersama);

        $this->ajukan($this->actor);
        // Klaim IKU lain sesudah pengajuan tidak mengubah penanda yang sudah dibekukan.
        $this->klaim($lain, $tunggal);

        $penanda = collect($this->snapshotMentah()['klaim'])->mapWithKeys(fn (array $klaim) => [$klaim['kegiatan']['nama'] => $klaim['kegiatan_bersama']]);
        $this->assertSame(['Kegiatan bersama' => true, 'Kegiatan tunggal' => false], $penanda->sortKeys()->all());
    }

    public function test_versi_hasil_pengajuan_disahkan_tampil_lengkap_di_rekap_dan_ekspor(): void
    {
        $this->pengukuran->indikator->sasaranStrategis->update(['kode' => 'S-REKAP-279', 'deskripsi' => 'Sasaran rekap 279']);
        $this->kegiatan('Kegiatan rekap', 5000000);
        $perencana = $this->userWithRole('perencanaan');

        $this->ajukan($perencana);
        foreach (['verifikasi', 'sahkan'] as $perintah) {
            $this->actingAs($perencana)->post('/verifikasi/'.$this->pengukuran->id.'/'.$perintah, ['versi' => $this->pengukuran->fresh()->versi])->assertSessionHasNoErrors();
        }
        $this->assertSame('disahkan', $this->pengukuran->fresh()->status_alur);
        // Rekap membaca sasaran beku, bukan master yang berubah sesudah pengajuan.
        $this->pengukuran->indikator->sasaranStrategis->update(['kode' => 'S-MASTER-BARU', 'deskripsi' => 'Sasaran master baru']);

        $url = '/laporan/rekap?'.http_build_query(['jadwal_id' => $this->jadwal->id]);
        $this->actingAs($this->actor)->get($url)->assertOk()->assertInertia(fn ($page) => $page
            ->where('baris.0.sasaran.kode', 'S-REKAP-279')->where('baris.0.sasaran.deskripsi', 'Sasaran rekap 279')
            ->where('baris.0.kegiatan.0.anggaran_tercatat', true)->where('baris.0.kegiatan.0.anggaran', '5000000')
            ->where('baris.0.kegiatan.0.kegiatan_bersama', false));

        $response = $this->actingAs($this->actor)->get(str_replace('/rekap?', '/rekap/ekspor?', $url))->assertOk();
        $path = tempnam(sys_get_temp_dir(), 'rekap-279-');
        try {
            file_put_contents($path, $response->streamedContent());
            $book = IOFactory::load($path);
        } finally {
            unlink($path);
        }
        $rekap = $this->isiSheet($book->getSheetByName('Rekap')->toArray(null, false, false));
        $kegiatan = $this->isiSheet($book->getSheetByName('Kegiatan')->toArray(null, false, false));
        $book->disconnectWorksheets();
        $this->assertSame(['S-REKAP-279', 'Sasaran rekap 279'], [$rekap[0]['Kode Sasaran'], $rekap[0]['Sasaran']]);
        // Rupiah dalam batas presisi aman ditulis sebagai sel angka.
        $this->assertSame(['Kegiatan rekap', 5000000, 'Tidak'], [$kegiatan[0]['Kegiatan'], $kegiatan[0]['Anggaran (Rp)'], $kegiatan[0]['Kegiatan Bersama']]);
    }

    private function ajukan(User $pengaju): void
    {
        $this->actingAs($pengaju)->post('/pengukuran/'.$this->pengukuran->id, ['versi' => $this->pengukuran->fresh()->versi, 'action' => 'ajukan', 'nilai' => 85])
            ->assertSessionHasNoErrors();
        $this->assertSame('diajukan', $this->pengukuran->fresh()->status_alur);
    }

    /** Dibaca mentah dari tabel agar yang diuji adalah isi tersimpan, bukan cast model. */
    private function snapshotMentah(): array
    {
        return json_decode(DB::table('pengukuran_versi')->where('pengukuran_id', $this->pengukuran->id)->orderByDesc('nomor')->value('snapshot'), true);
    }

    private function kegiatan(string $nama, ?int $anggaran): Kegiatan
    {
        $kegiatan = Kegiatan::create(['unit_id' => $this->unit->id, 'tahun' => 2026, 'periode_id' => $this->pengukuran->periode_id,
            'nama' => $nama, 'anggaran' => $anggaran, 'created_by' => $this->actor->id]);
        $this->klaim($this->plan, $kegiatan);

        return $kegiatan;
    }

    private function klaim(RencanaAksi $header, Kegiatan $kegiatan): void
    {
        KlaimKegiatan::create(['rencana_aksi_id' => $header->id, 'kegiatan_id' => $kegiatan->id, 'arah_dampak' => 'menambah',
            'sumber_klaim' => 'rencana_aksi', 'created_by' => $this->actor->id, 'created_at' => now()]);
    }

    private function rencanaAksiIkuLain(): RencanaAksi
    {
        $indikator = $this->pengukuran->indikator->replicate();
        $indikator->kode = 'I-UJI-LAIN';
        $indikator->save();

        return RencanaAksi::create(['indikator_id' => $indikator->id, 'tahun' => 2026, 'unit_id' => $this->unit->id, 'jadwal_tahunan_id' => $this->jadwal->id,
            'penanggung_jawab_id' => $this->actor->id, 'status_alur' => RencanaAksi::STATUS_DRAFT, 'versi' => 1, 'created_by' => $this->actor->id]);
    }

    private function isiSheet(array $rows): array
    {
        return array_map(fn ($row) => array_combine($rows[7], $row), array_slice($rows, 8));
    }
}
