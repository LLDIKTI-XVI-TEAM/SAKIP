<?php

namespace Tests\Feature\RencanaAksi;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Support\RencanaAksiFixtures;
use Tests\TestCase;

/**
 * Q92 butir 1 (#279): pengajuan Rencana Aksi membekukan sasaran strategis dari
 * master saat submit (Data Model §2.34), yang dibaca dokumen resmi ISS-10.05.
 */
class RencanaAksiSnapshotSasaranTest extends TestCase
{
    use RefreshDatabase, RencanaAksiFixtures;

    public function test_pengajuan_membekukan_sasaran_dari_master_dan_tidak_mengikuti_perubahan_sesudahnya(): void
    {
        $fixture = $this->buatFixtureManual();
        $fixture['jadwal']->update(['activated_at' => '2026-02-15 09:00:00']);
        $header = $this->drafManual($fixture);
        $fixture['sasaran']->update(['kode' => 'S-CANARY-RA-279', 'deskripsi' => 'Sasaran canary RA']);

        $this->actingAs($fixture['pic'])->post("/rencana-aksi/{$header->id}/ajukan", ['expected_versi' => $header->fresh()->versi])->assertSessionHasNoErrors();
        $fixture['sasaran']->update(['kode' => 'S-BERUBAH', 'deskripsi' => 'Sasaran setelah submit']);

        $snapshot = json_decode(DB::table('rencana_aksi_versi')->where('rencana_aksi_id', $header->id)->orderByDesc('nomor')->value('snapshot'), true);
        $this->assertEquals(['id' => $fixture['sasaran']->id, 'kode' => 'S-CANARY-RA-279', 'deskripsi' => 'Sasaran canary RA'], $snapshot['sasaran']);
    }
}
