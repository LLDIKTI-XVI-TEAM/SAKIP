<?php

namespace App\Services\Laporan;

use App\Actions\Laporan\HitungCapaianPeriode;
use App\Actions\Pengukuran\CalculatePengukuran;
use App\Actions\Pengukuran\EvaluateEvidence;
use App\Actions\Pengukuran\PresentPengukuran;
use App\Models\IndikatorKinerja;
use App\Models\JadwalSnapshot;
use App\Models\JadwalTahunan;
use App\Models\KinerjaSnapshot;
use App\Models\PengukuranKinerja;
use App\Models\PenugasanIndikator;
use App\Models\RekomendasiPimpinan;
use App\Models\RencanaAksiVersi;
use App\Models\StatusCapaian;
use App\Models\User;
use App\Services\Authorization\PermissionResolver;
use App\Services\Jadwal\PilihanJadwalPelaporan;
use Brick\Math\BigDecimal;
use Closure;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Pembaca rekap indikator per periode. Halaman rekap dan ekspornya berbagi query dasar, pemilihan versi pengukuran
 * resmi, dan proyeksi baris di sini, sehingga baris yang diizinkan pada masing-masing jalur selalu berisi sama.
 *
 * Dipanggil TampilkanRekapIndikatorPeriode (halaman, berpaginasi) dan EksporRekapIndikatorPeriode (seluruh baris lewat
 * callback); kedua Action itu pemilik use case-nya. Kelas ini hanya membaca di dalam satu transaksi, yang disetel
 * REPEATABLE READ, READ ONLY bila bukan transaksi bersarang, agar semua query melihat satu potret data. Di dalamnya
 * ia memeriksa ulang laporan:read (dan laporan:ekspor untuk jalur ekspor) pada aktor terbaru, menyaring unit yang
 * ditolak laporan:read sebelum paginasi dan, untuk ekspor, juga unit yang ditolak laporan:ekspor, serta menutup detail
 * kegiatan tanpa kegiatan:read. Action ekspor menulis baris ke sheet lewat callback selama pembacaan, lalu membentuk
 * berkas Excel di memori dan mencatat audit laporan.ekspor setelah pembacaan selesai.
 *
 * Realisasi dan narasi dibaca dari versi pengukuran yang disahkan; baris yang belum disahkan tidak memuat data draf.
 */
class PembacaRekapIndikatorPeriode
{
    public function __construct(
        private readonly PermissionResolver $izin,
        private readonly PresentPengukuran $present,
        private readonly CalculatePengukuran $hitung,
        private readonly HitungCapaianPeriode $capaian,
        private readonly EvaluateEvidence $bukti,
    ) {}

    /**
     * Query dan proyeksi yang sama melayani halaman serta seluruh baris ekspor.
     * Callback dikonsumsi di dalam satu potret baca; iterable tidak boleh lolos dari transaksi.
     *
     * @param  Closure(array): void|null  $terimaBaris
     */
    public function baca(User $actor, array $filter, ?Closure $terimaBaris = null): array
    {
        return DB::transaction(function () use ($actor, $filter, $terimaBaris): array {
            if (DB::transactionLevel() === 1) {
                DB::statement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
            }
            $actor = $actor->fresh();
            abort_unless($actor && $this->izin->allows($actor, 'laporan:read'), 403);
            $canExport = $this->izin->allows($actor, 'laporan:ekspor');
            abort_if($terimaBaris !== null && ! $canExport, 403);
            $pemilih = app(PilihanJadwalPelaporan::class);
            $jadwalQuery = JadwalTahunan::with(['renstra:id,nama', 'periode.periode'])->whereIn('status', ['aktif', 'ditutup']);
            $pilihan = (clone $jadwalQuery)->orderByDesc('tahun')->orderBy('id')->limit(100)->get();
            $jadwal = isset($filter['jadwal_id'])
                ? (clone $jadwalQuery)->findOrFail($filter['jadwal_id'])
                : $pemilih->jadwal((clone $jadwalQuery)->when(isset($filter['tahun']), fn ($q) => $q->where('tahun', $filter['tahun'])));
            if ($jadwal && ! $pilihan->contains('id', $jadwal->id)) {
                $pilihan->push($jadwal);
            }
            $periode = $jadwal ? $jadwal->periode()->with('periode')->get()->sortBy('periode.urutan')->values() : collect();
            if (isset($filter['periode_id'])) {
                abort_unless($periode->contains('periode_id', $filter['periode_id']), 422, 'Periode tidak termasuk jadwal terpilih.');
            }
            $base = $this->query($jadwal?->id)
                ->when(isset($filter['periode_id']), fn (Builder $q) => $q->where('p.id', $filter['periode_id']))
                ->orderBy('s.nama')->orderBy('s.indikator_id')->orderBy('p.urutan')->orderBy('p.id');
            $unit = DB::raw('COALESCE(rs.unit_id, s.unit_id)');
            $readQuery = (clone $base)->whereNotIn($unit, $this->izin->unitDitolak($actor, 'laporan:read'));
            $exportQuery = (clone $readQuery)->whereNotIn($unit, $this->izin->unitDitolak($actor, 'laporan:ekspor'));
            $adaData = $canExport && (clone $exportQuery)->exists();
            $dibatasi = false;
            $data = [];
            $pagination = null;
            if ($terimaBaris !== null) {
                if (! $adaData) {
                    throw ValidationException::withMessages(['ekspor' => 'Tidak ada data untuk diekspor']);
                }
                $dibatasi = (clone $base)->where(fn (Builder $q) => $q
                    ->whereIn($unit, $this->izin->unitDitolak($actor, 'laporan:read'))
                    ->orWhereIn($unit, $this->izin->unitDitolak($actor, 'laporan:ekspor')))->exists();
                $exportQuery->chunk(200, function (Collection $items) use ($actor, $jadwal, $terimaBaris): void {
                    foreach ($this->proyeksikan($items, $jadwal, $actor) as $baris) {
                        $terimaBaris($baris);
                    }
                });
            } else {
                $rows = $readQuery->paginate(20)->withQueryString();
                $data = $this->proyeksikan(collect($rows->items()), $jadwal, $actor);
                $pagination = Arr::only($rows->toArray(), ['links', 'from', 'to', 'total']);
            }

            return [
                'filters' => ['jadwal_id' => $jadwal?->id ?? '', 'periode_id' => $filter['periode_id'] ?? ''],
                'jadwal' => $jadwal ? [...$jadwal->only(['id', 'tahun', 'status']), 'renstra' => $jadwal->renstra->nama] : null,
                'pilihan_jadwal' => $pilihan->map(fn ($j) => ['id' => $j->id, 'label' => $j->tahun." \u{00B7} ".$j->renstra->nama,
                    'periode' => $pemilih->pilihanPeriode($j)])->all(),
                'pilihan_periode' => $periode->map(fn ($p) => ['id' => $p->periode_id, 'nama' => $p->periode->nama])->all(),
                'baris' => $data, 'pagination' => $pagination,
                'can' => ['ekspor' => $canExport], 'ada_data_ekspor' => $adaData, 'unit_dibatasi' => $dibatasi,
            ];
        });
    }

    /** Relasi dibaca per batch, dengan pasangan versi dan ACL kegiatan yang tetap sama. */
    private function proyeksikan(Collection $items, ?JadwalTahunan $jadwal, User $actor): array
    {
        $versions = KinerjaSnapshot::whereIn('id', $items->pluck('versi_id')->filter())->get()->keyBy('id');
        $statusCapaian = StatusCapaian::berlakuPerVersi($items->pluck('versi_id')->filter()->unique()->values()->all());
        $contexts = JadwalSnapshot::with(['unit:id,nama', 'komponen'])->whereIn('id', $items->pluck('snapshot_id')->merge($versions->pluck('jadwal_snapshot_id')))->get()->keyBy('id');
        $ids = $items->pluck('indikator_id')->unique()->all();
        $plans = RencanaAksiVersi::query()->join('rencana_aksi as ra', 'ra.id', '=', 'rencana_aksi_versi.rencana_aksi_id')
            ->where('ra.jadwal_tahunan_id', $jadwal?->id)->whereIn('ra.indikator_id', $ids)->whereNotNull('rencana_aksi_versi.disahkan_at')
            ->whereIn('rencana_aksi_versi.jadwal_snapshot_id', $contexts->modelKeys())
            ->whereNotExists(fn (Builder $q) => $q->selectRaw('1')->from('rencana_aksi_versi as baru')->whereColumn('baru.rencana_aksi_id', 'rencana_aksi_versi.rencana_aksi_id')
                ->whereColumn('baru.jadwal_snapshot_id', 'rencana_aksi_versi.jadwal_snapshot_id')->whereNotNull('baru.disahkan_at')->whereColumn('baru.nomor', '>', 'rencana_aksi_versi.nomor'))
            ->get(['rencana_aksi_versi.*', 'ra.indikator_id'])->keyBy(fn ($p) => $p->getAttribute('indikator_id').':'.$p->jadwal_snapshot_id);
        $paired = RencanaAksiVersi::whereIn('id', $versions->pluck('rencana_aksi_versi_id')->filter())->whereNotNull('disahkan_at')->get()->keyBy('id');
        $indicators = IndikatorKinerja::with('sasaranStrategis:id,kode,deskripsi')->whereIn('id', $ids)->get()->keyBy('id');
        $pics = PenugasanIndikator::effectiveOn(today(config('app.business_timezone'))->toDateString())->with('pic:id,nama')->whereIn('indikator_id', $ids)->get()->keyBy('indikator_id');
        $recommendations = RekomendasiPimpinan::whereIn('indikator_id', $ids)->where('tahun', $jadwal?->tahun)
            ->whereIn('periode_id', $items->pluck('periode_id'))->where('status', 'disetujui')
            ->distinct('indikator_id', 'periode_id')->orderBy('indikator_id')->orderBy('periode_id')->orderByDesc('disetujui_pada')->orderByDesc('id')
            ->get(['id', 'indikator_id', 'periode_id', 'isi', 'status', 'disetujui_pada', 'disetujui_oleh_role'])->keyBy(fn ($r) => $r->indikator_id.':'.$r->periode_id);
        $capabilities = $this->izin->decideManyForUnits($actor, ['kegiatan:read'], $items->pluck('unit_id')->unique()->all());

        return $items->map(function ($row) use ($versions, $contexts, $plans, $paired, $indicators, $pics, $recommendations, $capabilities, $statusCapaian): array {
            $version = $versions->get($row->versi_id);
            $context = $contexts->get($version?->jadwal_snapshot_id ?? $row->snapshot_id);
            $plan = $version ? $paired->get($version->rencana_aksi_versi_id) : $plans->get($row->indikator_id.':'.$context->id);
            // RA lain atau konteks baru tidak boleh mengisi target komponen histori yang tidak berpasangan.
            if ($plan && $plan->jadwal_snapshot_id !== $context->id) {
                $plan = null;
            }

            return $this->baris($row, $version, $context, $plan, $indicators->get($row->indikator_id),
                $pics->get($row->indikator_id)?->pic?->only(['id', 'nama']), $recommendations->get($row->indikator_id.':'.$row->periode_id),
                $capabilities[$row->unit_id]['kegiatan:read']['allowed'] ?? false, $statusCapaian->get($row->versi_id));
        })->all();
    }

    /** Kalender menentukan kewajiban; versi konteks dipilih per periode dan versi pengukuran sah per nomor. */
    private function query(?string $jadwalId): Builder
    {
        return DB::table('jadwal_snapshot as s')->join('periode as mulai', 'mulai.id', '=', 's.periode_mulai_id')
            ->join('jadwal_periode as jp', 'jp.jadwal_id', '=', 's.jadwal_id')->join('periode as p', 'p.id', '=', 'jp.periode_id')
            ->leftJoin('pengukuran_kinerjas as m', function ($join): void {
                $join->on('m.indikator_id', '=', 's.indikator_id')->on('m.periode_id', '=', 'p.id')
                    ->whereExists(fn (Builder $q) => $q->selectRaw('1')->from('jadwal_snapshot as ms')->whereColumn('ms.id', 'm.jadwal_snapshot_id')->whereColumn('ms.jadwal_id', 's.jadwal_id'));
            })
            ->leftJoin('pengukuran_versi as resmi', function ($join): void {
                $join->on('resmi.pengukuran_id', '=', 'm.id')->whereNotNull('resmi.disahkan_at')
                    ->whereNotExists(fn (Builder $q) => $q->selectRaw('1')->from('pengukuran_versi as baru')->whereColumn('baru.pengukuran_id', 'resmi.pengukuran_id')->whereNotNull('baru.disahkan_at')->whereColumn('baru.nomor', '>', 'resmi.nomor'));
            })
            ->leftJoin('jadwal_snapshot as rs', 'rs.id', '=', 'resmi.jadwal_snapshot_id')
            ->where('s.jadwal_id', $jadwalId)->whereColumn('p.urutan', '>=', 'mulai.urutan')
            ->whereNotExists(fn (Builder $q) => $q->selectRaw('1')->from('jadwal_snapshot as koreksi')->join('periode as efektif', 'efektif.id', '=', 'koreksi.periode_mulai_id')
                ->whereColumn('koreksi.jadwal_id', 's.jadwal_id')->whereColumn('koreksi.indikator_id', 's.indikator_id')->whereColumn('koreksi.nomor_versi', '>', 's.nomor_versi')->whereColumn('efektif.urutan', '<=', 'p.urutan'))
            ->select(['s.id as snapshot_id', 's.indikator_id', 'p.id as periode_id', 'p.nama as periode_nama', 'p.urutan as periode_urutan', 'resmi.id as versi_id'])
            ->selectRaw('COALESCE(rs.unit_id, s.unit_id) as unit_id');
    }

    /**
     * Status capaian tampil rekap (PRD §23, Q47 §47.3–§47.4, Q64 §64.1 butir 4–5): tiga kondisi Q47/Q-B tidak pernah
     * tertimpa status tersimpan, dan status hanya dibaca dari versi resmi yang sama dengan baris.
     *
     * @return array{status_capaian: string, ditetapkan_pada: string|null}
     */
    private function capaianTampil(?KinerjaSnapshot $version, bool $tanpaTarget, ?string $perhitungan, ?StatusCapaian $statusCapaian): array
    {
        if ($version === null) {
            return ['status_capaian' => 'Belum ditetapkan', 'ditetapkan_pada' => null];
        }
        if ($tanpaTarget || $perhitungan === 'belum_dapat_diukur') {
            return ['status_capaian' => 'Tidak dinilai', 'ditetapkan_pada' => null];
        }
        if ($perhitungan === 'tidak_dapat_dihitung') {
            return ['status_capaian' => 'Tidak dapat dihitung', 'ditetapkan_pada' => null];
        }

        return match ($statusCapaian?->status) {
            StatusCapaian::STATUS_TERCAPAI => ['status_capaian' => 'Tercapai', 'ditetapkan_pada' => $statusCapaian->created_at?->toIso8601String()],
            StatusCapaian::STATUS_BELUM_TERCAPAI => ['status_capaian' => 'Belum tercapai', 'ditetapkan_pada' => $statusCapaian->created_at?->toIso8601String()],
            default => ['status_capaian' => 'Belum ditetapkan', 'ditetapkan_pada' => null],
        };
    }

    /** Allowlist props menjaga data kerja, provenance izin, dan isi/path bukti tetap di server. */
    private function baris(object $row, ?KinerjaSnapshot $version, JadwalSnapshot $context, ?RencanaAksiVersi $plan, ?IndikatorKinerja $indicator, ?array $pic, ?RekomendasiPimpinan $recommendation, bool $canReadActivities, ?StatusCapaian $statusCapaian): array
    {
        $frozen = $version?->snapshot ?? [];
        $realisasi = $version ? $this->present->realisasiVersi($version) : null;
        $targetRa = collect($plan?->snapshot['target_periode'] ?? [])->firstWhere('periode_id', $row->periode_id);
        $target = $version ? ($frozen['target'] ?? null) : ($targetRa['nilai'] ?? null);
        $tanpaTarget = $version ? (bool) ($frozen['tanpa_target_periode'] ?? false) : ($targetRa['status_perhitungan'] ?? null) === 'tidak_ditargetkan';
        $meta = $version ? Arr::only($frozen['indikator'] ?? [], ['kode', 'nama', 'satuan', 'arah', 'definisi', 'tipe_perhitungan', 'presisi', 'desimal_tampilan'])
            : [...$context->only(['nama', 'satuan', 'arah', 'definisi', 'tipe_perhitungan', 'presisi', 'desimal_tampilan']), 'kode' => $indicator?->kode];
        $meta = ['id' => $row->indikator_id, 'kode' => null, 'nama' => null, 'satuan' => null, 'arah' => $context->arah, 'tipe_perhitungan' => $context->tipe_perhitungan, 'presisi' => $context->presisi, 'desimal_tampilan' => $context->desimal_tampilan, 'definisi' => null, ...$meta];
        $status = ! $version ? 'belum_disahkan' : match ($realisasi['status_perhitungan']) {
            'belum_dapat_diukur' => 'belum_dapat_diukur',
            'tidak_dapat_dihitung' => 'tidak_dapat_dihitung',
            'terhitung' => $tanpaTarget ? 'tanpa_target_periode' : 'disahkan',
            default => 'konteks_tidak_lengkap',
        };
        $nilai = ($realisasi['status_perhitungan'] ?? null) === 'terhitung' && $realisasi['nilai'] !== null ? (string) $realisasi['nilai'] : null;
        $keteranganCapaian = $version && $nilai !== null && ! $tanpaTarget && $target !== null && BigDecimal::of((string) $target)->isLessThanOrEqualTo('0')
            ? 'Tidak dihitung: target periode 0 atau negatif' : null;
        $pk = $version ? ($frozen['target_pk'] ?? $context->target) : $context->target;
        $sasaran = $version ? ($frozen['sasaran'] ?? null) : ($plan?->snapshot['sasaran'] ?? null);
        if (! $version && ! $plan) {
            $sasaran = $indicator?->sasaranStrategis?->only(['id', 'kode', 'deskripsi']);
        }
        $targetKomponen = collect($targetRa['komponen'] ?? [])->keyBy('komponen_id');
        $definitions = $version ? ($frozen['komponen'] ?? []) : $context->komponen->toArray();
        $capaian = $this->capaianTampil($version, $tanpaTarget, $realisasi['status_perhitungan'] ?? null, $statusCapaian);
        $components = array_map(fn (array $c) => [
            ...Arr::only($c, ['komponen_id', 'kode', 'label', 'peran', 'bobot']),
            'target' => isset($targetKomponen[$c['komponen_id']]['nilai']) ? (string) $targetKomponen[$c['komponen_id']]['nilai'] : null,
            'realisasi' => $version && isset($c['nilai']) ? (string) $c['nilai'] : null,
        ], $definitions);

        return [
            'id' => $row->indikator_id.':'.$row->periode_id,
            'versi' => $version ? ['id' => $version->id, 'nomor' => $version->nomor, 'disahkan_pada' => $version->disahkan_at->toIso8601String()] : null,
            'periode' => ['id' => $row->periode_id, 'nama' => $version ? ($frozen['periode']['nama'] ?? 'Tidak tercatat pada versi ini')
                : ($targetRa ? ($targetRa['periode_nama'] ?? 'Tidak tercatat pada versi ini') : $row->periode_nama), 'urutan' => $row->periode_urutan],
            'indikator' => $meta, 'sasaran' => $sasaran ? Arr::only($sasaran, ['id', 'kode', 'deskripsi']) : null,
            'unit' => ['id' => $context->unit_id, 'nama' => $version ? ($frozen['unit_kerja']['nama'] ?? null) : $context->unit?->nama],
            'pic' => $version ? (isset($frozen['pic']) ? Arr::only($frozen['pic'], ['id', 'nama']) : null) : $pic,
            'pic_saat_ini' => $pic,
            'baseline' => $context->baseline, 'target_pk' => $pk === null ? null : (string) $pk,
            'target_periode' => $target === null ? null : (string) $target, 'tanpa_target_periode' => $tanpaTarget,
            'nilai' => $nilai, 'status_perhitungan' => $realisasi['status_perhitungan'] ?? null, 'status_laporan' => $status,
            'capaian_persen' => $version && ! $tanpaTarget ? $this->capaian->handle($nilai, $target, $meta['arah']) : null,
            'keterangan_capaian' => $keteranganCapaian,
            'status_capaian' => $capaian['status_capaian'], 'ditetapkan_pada' => $capaian['ditetapkan_pada'],
            'selisih_target_pk' => $this->hitung->differenceFromPk($nilai, $pk),
            'alasan_tidak_dapat_dihitung' => $realisasi['alasan_tidak_dapat_dihitung'] ?? null,
            'komponen' => $components,
            'narasi' => $version ? $this->narasi($frozen) : null,
            'kegiatan' => $version && $canReadActivities && array_key_exists('klaim', $frozen) ? $this->kegiatan($frozen['klaim']) : null,
            'bukti' => $version ? $this->statusBukti($frozen) : null,
            'rekomendasi' => $recommendation ? ['id' => $recommendation->id, 'isi' => $recommendation->isi, 'disetujui_pada' => $recommendation->disetujui_pada->toIso8601String(), 'cadangan' => $recommendation->isCadangan()] : null,
            'rekomendasi_sebelumnya' => isset($frozen['rekomendasi_sebelumnya']) ? Arr::only($frozen['rekomendasi_sebelumnya'], ['isi', 'tahun']) : null,
            'can' => ['lihat_kegiatan' => $canReadActivities],
        ];
    }

    /**
     * Keadaan narasi ditentukan sekali di sini; halaman dan ekspor hanya memetakannya ke teks.
     * Kunci yang tidak dibekukan berbeda dari kunci kosong (pengajuan periode lampau boleh tanpa narasi).
     * Tindak lanjut mengikuti kunci rekomendasi_sebelumnya, yang baru dibekukan setelah narasi: tanpa kunci itu
     * tidak diketahui apakah tindak lanjut diwajibkan, dan tanpa rekomendasi sisa teks draf tidak ikut dikirim.
     *
     * @return array<string, array{keadaan: string, isi: string|null}>
     */
    private function narasi(array $frozen): array
    {
        $narasi = [];
        foreach (PengukuranKinerja::NARASI as $kunci) {
            $keadaan = match (true) {
                ! array_key_exists($kunci, $frozen) => 'tidak_tercatat',
                blank($frozen[$kunci]) => 'tidak_diisi',
                default => 'terisi',
            };
            $narasi[$kunci] = ['keadaan' => $keadaan, 'isi' => $keadaan === 'terisi' ? $frozen[$kunci] : null];
        }
        if (! array_key_exists('rekomendasi_sebelumnya', $frozen)) {
            $narasi['tindak_lanjut_rekomendasi'] = ['keadaan' => 'tidak_tercatat', 'isi' => null];
        } elseif ($frozen['rekomendasi_sebelumnya'] === null) {
            $narasi['tindak_lanjut_rekomendasi'] = ['keadaan' => 'tanpa_rekomendasi', 'isi' => null];
        }

        return $narasi;
    }

    /** Key hilang berbeda dari anggaran null atau nol; RA dan kegiatan hidup bukan fallback anggaran. */
    private function kegiatan(array $claims): array
    {
        return array_map(function (array $claim): array {
            $activity = $claim['kegiatan'] ?? [];

            return [
                'id' => $claim['id'] ?? $claim['kegiatan_id'] ?? null,
                ...Arr::only($activity, ['nama', 'tujuan', 'status', 'uraian_pelaksanaan', 'kendala', 'strategi_tindaklanjut']),
                'anggaran_tercatat' => array_key_exists('anggaran', $activity),
                'anggaran' => isset($activity['anggaran']) ? (string) $activity['anggaran'] : null,
                'kegiatan_bersama' => $claim['kegiatan_bersama'] ?? null,
                'sumber_klaim' => $claim['sumber_klaim'] ?? null,
            ];
        }, $claims);
    }

    /** Status memakai evaluasi yang dibekukan, tanpa membaca ulang persyaratan atau mengirim isi bukti. */
    private function statusBukti(array $frozen): array
    {
        $requirements = $frozen['persyaratan_bukti'] ?? null;
        if (! is_array($requirements)) {
            return ['status' => 'tidak_tercatat', 'histori_tidak_dapat_dipenuhi' => false];
        }
        $summary = $this->bukti->ringkasan($requirements);

        return ['status' => $summary['lengkap'] ? 'lengkap' : 'belum_lengkap', 'total' => $summary['total_wajib'], 'terpenuhi' => $summary['terpenuhi_wajib'],
            'histori_tidak_dapat_dipenuhi' => collect($requirements)->contains(fn ($r) => (bool) ($r['pemenuhan']['tidak_dapat_dipenuhi'] ?? false))];
    }
}
