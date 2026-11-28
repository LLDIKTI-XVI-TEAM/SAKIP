<?php

namespace Tests\Feature\RencanaAksi;

use App\Actions\RencanaAksi\KembalikanRencanaAksi;
use App\Models\AuditLog;
use App\Models\RencanaAksiVersi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesRencanaAksiFixture;
use Tests\TestCase;

class CatatanPengembalianTest extends TestCase
{
    use CreatesRencanaAksiFixture, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->setUpRencanaAksiFixture();
    }

    public function test_catatan_aman_tampil_pic_lalu_mengikuti_versi_revisi_dan_histori(): void
    {
        $v1 = $this->createRencanaAksiSubmission();
        $reviewer = $this->createUserWithRole('perencanaan');
        app(KembalikanRencanaAksi::class)->handle($reviewer, $this->rencanaAksi->id,
            ['expected_versi' => 1, 'versi_pengajuan_id' => $v1->id, 'alasan' => "Perjelas target.\nLengkapi uraian."]);
        $pic = $this->createPicPegawai();
        $this->actingAs($pic)->get('/rencana-aksi/'.$this->rencanaAksi->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian.alasan', "Perjelas target.\nLengkapi uraian.")
            ->where('rencanaAksi.catatan_pengembalian.pengembali', $reviewer->nama)
            ->where('rencanaAksi.catatan_pengembalian.nomor_versi', 1)
            ->missing('rencanaAksi.catatan_pengembalian.dasar_izin')->missing('rencanaAksi.catatan_pengembalian.nilai_baru'));
        $v2 = $this->versiBerikutnya($v1);
        $this->actingAs($reviewer)->get('/rencana-aksi/'.$this->rencanaAksi->id.'/review')->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian.nomor_versi', 1));
        AuditLog::create(['actor_type' => 'user', 'sumber' => 'manual', 'actor_id' => $reviewer->id, 'waktu' => now()->addMinute(), 'tindakan' => 'rencana_aksi.kembalikan',
            'objek_tipe' => 'rencana_aksi', 'objek_id' => $this->rencanaAksi->id,
            'nilai_baru' => ['versi_pengajuan_id' => $v2->id], 'alasan' => 'Perbaiki versi dua.']);
        $this->rencanaAksi->refresh()->update(['status_alur' => 'dikembalikan']);
        $this->actingAs($pic)->get('/rencana-aksi/'.$this->rencanaAksi->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian.nomor_versi', 2)->where('rencanaAksi.catatan_pengembalian.alasan', 'Perbaiki versi dua.'));
        $this->actingAs($reviewer);
        $this->get('/rencana-aksi/'.$this->rencanaAksi->id.'/review?versi='.$v1->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian.nomor_versi', 1)
            ->where('rencanaAksi.catatan_pengembalian.alasan', "Perjelas target.\nLengkapi uraian."));
        $lain = $this->createUserWithRole('pegawai');
        $this->denyPermission($lain, 'rencana_aksi:read', $this->unit->id);
        $this->actingAs($lain)->get('/rencana-aksi/'.$this->rencanaAksi->id.'/review')->assertForbidden();
    }

    public function test_buka_kembali_dan_data_historis_tanpa_catatan_tidak_memakai_audit_versi_lain(): void
    {
        $v1 = $this->createRencanaAksiSubmission();
        $this->rencanaAksi->update(['status_alur' => 'dikembalikan']);
        $this->actingAs($this->actor)->get('/rencana-aksi/'.$this->rencanaAksi->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian', null));
        AuditLog::create(['actor_type' => 'user', 'sumber' => 'manual', 'actor_id' => $this->actor->id, 'waktu' => now(), 'tindakan' => 'rencana_aksi.buka_kembali',
            'objek_tipe' => 'rencana_aksi', 'objek_id' => $this->rencanaAksi->id,
            'nilai_baru' => ['versi_pengajuan_id' => $v1->id], 'alasan' => 'Koreksi resmi.']);
        $this->get('/rencana-aksi/'.$this->rencanaAksi->id.'/review')->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.catatan_pengembalian.jenis', 'buka_kembali')->where('rencanaAksi.catatan_pengembalian.alasan', 'Koreksi resmi.'));
        $this->denyPermission($this->actor, 'rencana_aksi:ajukan', $this->unit->id);
        $this->get('/rencana-aksi/'.$this->rencanaAksi->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.can.submit', false)->where('rencanaAksi.pengajuan.petunjuk_akses', 'Hubungi pengelola akses untuk memeriksa kewenangan pengajuan Anda.'));
        $this->actingAs($this->createUserWithRole('perencanaan'))->get('/rencana-aksi/'.$this->rencanaAksi->id)->assertOk()->assertInertia(fn ($p) => $p
            ->where('rencanaAksi.pengajuan.petunjuk_akses', null));
    }

    private function versiBerikutnya(RencanaAksiVersi $asal): RencanaAksiVersi
    {
        $v = $this->rencanaAksi->versions()->create([...$asal->only(['jadwal_snapshot_id', 'diajukan_by', 'jalur_pengajuan', 'dasar_izin_pengajuan', 'snapshot']),
            'nomor' => 2, 'diajukan_at' => now()->addSecond()]);
        $this->rencanaAksi->refresh()->update(['status_alur' => 'diajukan']);

        return $v;
    }
}
