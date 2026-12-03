import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Head, Link, router, useForm } from '@inertiajs/react';
import { AlertTriangle, ArrowLeft, ClipboardList, Info, Save } from 'lucide-react';
import { AuthenticatedLayout } from '@/Layouts/AuthenticatedLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/Components/Card';
import { Badge } from '@/Components/Badge';
import PindahUnit from './PindahUnit';
import { Button } from '@/Components/Button';
import { Textarea } from '@/Components/Textarea';
import { useFormatTanggal } from '@/hooks/useFormatTanggal';
import { arahLabel, tipePerhitunganLabel } from '@/lib/indikator';
import { useFormatNilai } from '@/Pages/Pengukuran/formatNilai';
import type { IndikatorArah, IndikatorTipePerhitungan } from '@/types/sasaran-indikator';
import AjukanPanel from './AjukanPanel';
import CatatanPengembalian from './CatatanPengembalian';
import BuktiPanel from './BuktiPanel';
import JudulLangkah from '@/Components/JudulLangkah';
import MatriksTarget from './MatriksTarget';
import TargetPreview from './TargetPreview';
import type { RencanaAksiBukti, RencanaAksiKegiatan, RencanaAksiShow } from './types';
import { dapatDisuntingPeriode, kunciSel, tanpaNolBelakang } from './types';

interface ShowProps {
    rencanaAksi: RencanaAksiShow;
    /** Null bila aktor tidak berhak melihat bukti; panel disembunyikan. */
    bukti?: RencanaAksiBukti | null;
    /** Null bila aktor tidak boleh membaca kegiatan unit ini; tombol halaman kegiatan disembunyikan. */
    kegiatan?: RencanaAksiKegiatan | null;
}

export default function RencanaAksiShow(props: ShowProps) {
    // Sertakan versi dalam key agar useForm remount saat Inertia
    // mengembalikan props versi baru pasca-simpan; tanpa ini expected_versi
    // tetap usang dan simpan ke-2 tanpa reload kena 409 palsu. Versi sama
    // (mis. validasi gagal) mempertahankan draf. Token snapshot ikut
    // dalam key agar token usang tak dipertahankan bila props disegarkan
    // dengan snapshot koreksi baru pada versi header yang sama. Lingkup
    // koreksi ikut dalam key agar perubahan scope tanpa bump versi tetap
    // me-remount formulir (input luar lingkup tak dipertahankan).
    const koreksiKey = props.rencanaAksi.koreksi.aktif
        ? `koreksi:${props.rencanaAksi.koreksi.periode_ids.slice().sort().join(',')}`
        : 'tanpa-koreksi';
    const terkunciKey = [...(props.rencanaAksi.periode_terkunci ?? [])].sort().join(',');
    return <RencanaAksiForm key={`${props.rencanaAksi.id}::${props.rencanaAksi.versi}::${props.rencanaAksi.expected_snapshot_id}::${props.rencanaAksi.expected_snapshot_versi}::${koreksiKey}::terkunci:${terkunciKey}`} {...props} />;
}

function RencanaAksiForm({ rencanaAksi, bukti, kegiatan }: ShowProps) {
    const formatNilai = useFormatNilai();
    const formatTanggal = useFormatTanggal();
    const manual = rencanaAksi.tipe_perhitungan === 'manual';
    const desimal = rencanaAksi.indikator.desimal_tampilan;
    const satuan = rencanaAksi.indikator.satuan;
    const errorSummary = useRef<HTMLUListElement>(null);
    const [requestError, setRequestError] = useState('');
    // Throttle menolak sebelum diproses, jadi hasilnya pasti tidak tersimpan:
    // cukup diberi tahu dan boleh langsung mencoba lagi.
    const [terlaluSering, setTerlaluSering] = useState(false);

    const periodeEfektif = useMemo(
        () => [...rencanaAksi.periode].sort((a, b) => a.urutan - b.urutan).filter((baris) => baris.efektif),
        [rencanaAksi.periode],
    );
    const komponenTerurut = useMemo(
        () => [...rencanaAksi.komponen].sort((a, b) => a.urutan - b.urutan || a.kode.localeCompare(b.kode)),
        [rencanaAksi.komponen],
    );

    // Periode terkunci (batas pengisian lewat) maupun di luar lingkup
    // koreksi hanya-baca dan tidak dikirim; validasi fail-closed tetap di
    // backend. Kunci tanggal juga berlaku dalam sesi koreksi (cermin
    // backend `penilaian()`).
    const koreksi = rencanaAksi.koreksi;
    const terkunci = useMemo(() => new Set(rencanaAksi.periode_terkunci ?? []), [rencanaAksi.periode_terkunci]);
    const bolehSunting = (periodeId: string): boolean => dapatDisuntingPeriode(koreksi, periodeId) && !terkunci.has(periodeId);
    const periodeDapatDisunting = useMemo(
        () => periodeEfektif.filter((baris) => bolehSunting(baris.id)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [periodeEfektif, koreksi.aktif, JSON.stringify(koreksi.periode_ids), JSON.stringify(rencanaAksi.periode_terkunci ?? [])],
    );

    const { nilaiAwal, keteranganAwal, urutanKirim } = useMemo(() => {
        const nilai: Record<string, string> = {};
        const keterangan: Record<string, string | null> = {};
        const order: { periode_id: string; komponen_id: string | null; key: string }[] = [];
        for (const baris of periodeEfektif) {
            const terkunci = !bolehSunting(baris.id);
            if (manual) {
                const sel = baris.nilai.find((cell) => cell.komponen_id === null) ?? baris.nilai[0];
                const key = kunciSel(baris.id, null);
                nilai[key] = sel?.nilai === null || sel?.nilai === undefined ? '' : tanpaNolBelakang(sel.nilai);
                keterangan[key] = sel?.keterangan ?? null;
                // Periode di luar lingkup koreksi tidak dikirim agar
                // koreksi parsial (mis. 1 dari 4) tersimpan via UI.
                if (!terkunci) {
                    order.push({ periode_id: baris.id, komponen_id: null, key });
                }
            } else {
                for (const item of komponenTerurut) {
                    const sel = baris.nilai.find((cell) => cell.komponen_id === item.komponen_id);
                    const key = kunciSel(baris.id, item.komponen_id);
                    nilai[key] = sel?.nilai === null || sel?.nilai === undefined ? '' : tanpaNolBelakang(sel.nilai);
                    keterangan[key] = sel?.keterangan ?? null;
                    if (!terkunci) {
                        order.push({ periode_id: baris.id, komponen_id: item.komponen_id, key });
                    }
                }
            }
        }
        return { nilaiAwal: nilai, keteranganAwal: keterangan, urutanKirim: order };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [periodeEfektif, komponenTerurut, manual, koreksi.aktif, JSON.stringify(koreksi.periode_ids), JSON.stringify(rencanaAksi.periode_terkunci ?? [])]);

    const { data, setData, transform, post, processing, errors } = useForm({
        expected_versi: rencanaAksi.expected_versi,
        // Token konkurensi snapshot dikembalikan apa adanya (tanpa
        // logika formula di React); server menolak 409 bila snapshot
        // terbaru berubah sejak payload dibaca.
        expected_snapshot_id: rencanaAksi.expected_snapshot_id,
        expected_snapshot_versi: rencanaAksi.expected_snapshot_versi,
        uraian: rencanaAksi.uraian ?? '',
        alasan_deviasi_pk: rencanaAksi.alasan_deviasi_pk ?? '',
        nilai: nilaiAwal,
    });

    const fieldErrors = errors as Record<string, string | undefined>;
    const konflik = fieldErrors.expected_versi ?? fieldErrors.expected_snapshot_id;
    const canUpdate = rencanaAksi.can.update;
    const formDisabled = !canUpdate || processing;
    const kosong = periodeEfektif.length === 0 || (!manual && komponenTerurut.length === 0);
    // Koreksi aktif dengan lingkup menyisakan sebagian periode — hanya
    // yang tercakup yang dikirim; bila tak ada yang tercakup, simpan
    // dinonaktifkan (backend menolak targets kosong).
    const terkunciSemua = !kosong && periodeDapatDisunting.length === 0;

    const indeksKirim = useMemo(() => {
        const map = new Map<string, number>();
        urutanKirim.forEach((item, index) => map.set(item.key, index));
        return map;
    }, [urutanKirim]);

    const galatSel = (periodeId: string, komponenId: string | null): string | undefined => {
        const key = kunciSel(periodeId, komponenId);
        const index = indeksKirim.get(key);
        if (index === undefined) {
            return undefined;
        }
        return (
            fieldErrors[`targets.${index}.nilai`] ??
            fieldErrors[`targets.${index}.komponen_id`] ??
            fieldErrors[`targets.${index}.periode_id`] ??
            fieldErrors[`targets.${index}.keterangan`]
        );
    };

    const kotor = useMemo(() => {
        if (data.uraian !== (rencanaAksi.uraian ?? '')) {
            return true;
        }
        if (data.alasan_deviasi_pk !== (rencanaAksi.alasan_deviasi_pk ?? '')) {
            return true;
        }
        return urutanKirim.some((item) => (data.nilai[item.key] ?? '') !== (nilaiAwal[item.key] ?? ''));
    }, [data.uraian, data.alasan_deviasi_pk, data.nilai, nilaiAwal, urutanKirim, rencanaAksi.uraian, rencanaAksi.alasan_deviasi_pk]);

    const ringkasanGalat = useMemo(() => Object.entries(fieldErrors).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0), [fieldErrors]);

    const handleNilai = (periodeId: string, komponenId: string | null, value: string): void => {
        const key = kunciSel(periodeId, komponenId);
        setData('nilai', { ...data.nilai, [key]: value });
        if (requestError !== '') {
            setRequestError('');
        }
    };

    const submit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault();
        if (formDisabled || kosong || terkunciSemua || requestError !== '') {
            return;
        }
        setRequestError('');
        setTerlaluSering(false);
        const targets = urutanKirim.map((item) => ({
            periode_id: item.periode_id,
            komponen_id: item.komponen_id,
            nilai: (data.nilai[item.key] ?? '') === '' ? null : data.nilai[item.key],
            keterangan: keteranganAwal[item.key] ?? null,
        }));
        transform(() => ({
            expected_versi: data.expected_versi,
            expected_snapshot_id: data.expected_snapshot_id,
            expected_snapshot_versi: data.expected_snapshot_versi,
            uraian: data.uraian,
            alasan_deviasi_pk: data.alasan_deviasi_pk,
            targets,
        }));
        post(`/rencana-aksi/${rencanaAksi.id}/target`, {
            preserveScroll: true,
            onError: () => {
                requestAnimationFrame(() => errorSummary.current?.focus());
            },
            onCancel: () => {
                setRequestError('Permintaan dibatalkan. Hasil penyimpanan belum diketahui; periksa data terbaru sebelum mencoba kembali.');
            },
            onNetworkError: () => {
                setRequestError('Koneksi terputus. Hasil penyimpanan belum diketahui; periksa status rencana aksi sebelum mencoba kembali.');
                return false;
            },
            onHttpException: (response) => {
                if (response.status === 429) {
                    setTerlaluSering(true);
                } else if (response.status === 403) {
                    setRequestError('Izin penyimpanan ditolak. Periksa akses sebelum mencoba kembali.');
                } else {
                    setRequestError('Hasil penyimpanan belum dapat dipastikan. Periksa data terbaru sebelum mencoba kembali.');
                }
                return false;
            },
        });
    };

    const muatUlang = (): void => {
        router.get(`/rencana-aksi/${rencanaAksi.id}`, {}, { preserveScroll: false, preserveState: false });
    };

    const deviasi = rencanaAksi.deviasi_pk;
    // Status yang masih dapat disunting (cermin `RencanaAksi::STATUS_DAPAT_DISUNTING`):
    // kartu kesiapan tampil di sini, status lain menampilkan banner versi beku.
    const dapatDiajukan = rencanaAksi.status_alur === 'draft' || rencanaAksi.status_alur === 'dikembalikan';

    // Pratinjau reaktif server-side (tanpa persistensi, tanpa formula di
    // React). Dibangun dari nilai formulir saat ini untuk periode yang
    // dikirim (di luar lingkup koreksi tak ikut), dipanggil debounce oleh
    // `TargetPreview` mengikuti pola `CalculationPreview` pengukuran.
    // Versi header + token snapshot halaman ikut dikirim ke preview
    // agar konteks usang ditolak 409 — yang ditampilkan = yang dipakai
    // simpan.
    const targetsPreview = useMemo(
        () =>
            urutanKirim.map((item) => ({
                periode_id: item.periode_id,
                komponen_id: item.komponen_id,
                nilai: (data.nilai[item.key] ?? '') === '' ? null : data.nilai[item.key],
            })),
        [urutanKirim, data.nilai],
    );
    const namaPeriode = (periodeId: string): string =>
        rencanaAksi.periode.find((baris) => baris.id === periodeId)?.nama ?? 'Periode';
    // Urutan kartu mengikuti alur kerja; nomor langkah hanya untuk penyunting selama RA dapat diajukan.
    const langkah = ['target', 'uraian', ...(bukti ? ['bukti'] : []), ...(dapatDiajukan ? ['ajukan'] : [])];
    const nomor = (bagian: string): number | undefined => (dapatDiajukan && canUpdate ? langkah.indexOf(bagian) + 1 : undefined);

    const infoVersi = !dapatDiajukan && rencanaAksi.versi_pengajuan !== null;
    const infoHanyaBaca = !canUpdate && !terkunciSemua;
    const infoKoreksi = koreksi.aktif && !terkunciSemua;
    const infoTerkunci = !koreksi.aktif && terkunci.size > 0 && !terkunciSemua;
    const kelasInfo = 'flex items-start gap-2.5 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-sm text-info-dark';
    const kelasPeringatan = 'flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning-dark';

    return (
        <AuthenticatedLayout
            title={`Rencana Aksi ${rencanaAksi.indikator.kode} · ${rencanaAksi.tahun}`}
            breadcrumbs={[{ label: 'Rencana Aksi', href: '/rencana-aksi' }, { label: `${rencanaAksi.indikator.kode} · ${rencanaAksi.tahun}` }]}
        >
            <Head title={`Rencana Aksi ${rencanaAksi.indikator.kode}`} />
            <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link href="/rencana-aksi" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-primary/20">
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        Kembali ke daftar
                    </Link>
                    {/* Kegiatan dikelola di halaman kegiatan RA (Q74 §74.1); `kegiatan` null bila aktor tidak boleh membacanya. */}
                    {kegiatan && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {kotor && <p className="text-xs text-muted">Simpan atau buang perubahan target sebelum membuka halaman kegiatan.</p>}
                            <Link
                                href={`/rencana-aksi/${rencanaAksi.id}/kegiatan`}
                                aria-disabled={kotor}
                                onBefore={() => !kotor}
                                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-soft focus:outline-none focus:ring-2 focus:ring-primary/25${kotor ? ' pointer-events-none opacity-50' : ''}`}
                            >
                                <ClipboardList className="h-4 w-4" aria-hidden="true" />
                                Buka halaman kegiatan
                            </Link>
                        </div>
                    )}
                </div>

                {rencanaAksi.can.pindah_unit && <PindahUnit id={rencanaAksi.id} versi={rencanaAksi.expected_versi} tujuan={rencanaAksi.unit_tujuan_pindah ?? 'unit indikator'} />}

                <Card>
                    <CardHeader>
                        <div className="min-w-0 flex-1 space-y-1.5">
                            <CardTitle className="break-words">
                                {rencanaAksi.indikator.kode} · {rencanaAksi.indikator.nama}
                            </CardTitle>
                            {/* `versi` adalah token konkurensi header, bukan nomor pengajuan; tidak ditampilkan. */}
                            <p className="text-xs text-muted">Tahun {rencanaAksi.tahun}</p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {rencanaAksi.indikator.dinilai_tahunan && <Badge variant="secondary">Dinilai tahunan</Badge>}
                            <Badge status={rencanaAksi.status_alur} />
                        </div>
                    </CardHeader>
                    <CardContent>
                        {/* Enam data dalam baris penuh: siapa dan kapan, lalu cara menilai. */}
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 text-sm lg:grid-cols-3">
                            <div>
                                <dt className="text-muted">Unit penanggung jawab</dt>
                                <dd className="mt-1 font-medium">{rencanaAksi.unit?.nama ?? '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-muted">Penanggung jawab</dt>
                                <dd className="mt-1 font-medium">{rencanaAksi.penanggung_jawab?.nama ?? '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-muted">Penutupan jadwal</dt>
                                <dd className="mt-1 font-medium">{rencanaAksi.jadwal.penutupan ? formatTanggal(rencanaAksi.jadwal.penutupan) : '—'}</dd>
                            </div>
                            <div>
                                <dt className="text-muted">Cara hitung</dt>
                                <dd className="mt-1 font-medium">
                                    {tipePerhitunganLabel[rencanaAksi.tipe_perhitungan as IndikatorTipePerhitungan] ?? rencanaAksi.tipe_perhitungan}
                                </dd>
                            </div>
                            <div>
                                <dt className="text-muted">Arah</dt>
                                <dd className="mt-1 font-medium">{arahLabel[rencanaAksi.indikator.arah as IndikatorArah] ?? rencanaAksi.indikator.arah}</dd>
                            </div>
                            <div>
                                <dt className="text-muted">Target PK tahunan</dt>
                                <dd className="mt-1 font-medium">
                                    {rencanaAksi.target_pk === null ? 'Belum tersedia' : `${formatNilai(rencanaAksi.target_pk, desimal)} ${satuan}`}
                                </dd>
                            </div>
                        </dl>
                    </CardContent>
                </Card>

                {rencanaAksi.status_alur === 'dikembalikan' && <CatatanPengembalian catatan={rencanaAksi.catatan_pengembalian} />}
                {(infoVersi || infoHanyaBaca || infoKoreksi || infoTerkunci) && (
                    <section aria-label="Pemberitahuan" className="space-y-2">
                        {/* Status beku: isi yang direviu adalah versi pengajuan, bukan draf hidup. */}
                        {infoVersi && rencanaAksi.versi_pengajuan && (
                            <div role="status" className={kelasInfo}>
                                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <p>
                                    Diajukan sebagai versi {rencanaAksi.versi_pengajuan.nomor} oleh {rencanaAksi.versi_pengajuan.diajukan_oleh ?? '—'} pada{' '}
                                    {formatTanggal(rencanaAksi.versi_pengajuan.diajukan_at)}.
                                    {rencanaAksi.status_alur === 'diajukan' ? ' Menunggu verifikasi Tim Perencanaan.' : ''}
                                </p>
                            </div>
                        )}
                        {infoHanyaBaca && (
                            <div className={kelasInfo}>
                                <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <p>Formulir hanya dapat dibaca sesuai status dan izin akses Anda.</p>
                            </div>
                        )}
                        {infoKoreksi && (
                            <div role="note" className={kelasPeringatan}>
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <p>
                                    Sesi koreksi aktif: hanya {periodeDapatDisunting.length} dari {periodeEfektif.length} periode dalam lingkup yang dapat
                                    disunting; baris lain dikunci dan tidak dikirim.
                                </p>
                            </div>
                        )}
                        {infoTerkunci && (
                            <div role="note" className={kelasPeringatan}>
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                                <p>
                                    Hanya {periodeDapatDisunting.length} dari {periodeEfektif.length} periode yang dapat
                                    disunting; periode terkunci hanya-baca dan tidak dikirim.
                                </p>
                            </div>
                        )}
                    </section>
                )}

                <form onSubmit={submit} className="space-y-6" aria-busy={processing}>
                    {ringkasanGalat.length > 0 && (
                        <ul ref={errorSummary} tabIndex={-1} id="rencana-aksi-errors" role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger">
                            {ringkasanGalat.map(([field, message]) => (
                                <li key={field}>{message}</li>
                            ))}
                        </ul>
                    )}
                    {konflik && (
                        <div role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm">
                            <p className="font-semibold text-danger">Data telah berubah di server</p>
                            <p className="mt-1 text-danger">{konflik}</p>
                            <Button type="button" variant="outline" onClick={muatUlang} disabled={processing} className="mt-3">
                                Muat ulang data terbaru
                            </Button>
                        </div>
                    )}
                    {requestError !== '' && (
                        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/10 p-4 text-sm text-danger">{requestError}</p>
                    )}

                    <Card role="region" aria-labelledby="ra-langkah-target">
                        <CardHeader>
                            <JudulLangkah id="ra-langkah-target" nomor={nomor('target')}>Target per periode</JudulLangkah>
                        </CardHeader>
                        {kosong ? (
                            <CardContent>
                                <p className="rounded-lg border border-border bg-soft p-4 text-sm text-muted">
                                    {manual && periodeEfektif.length === 0
                                        ? 'Tidak ada periode efektif untuk indikator ini pada tahun berjalan.'
                                        : 'Definisi komponen efektif belum tersedia untuk indikator nonmanual.'}
                                </p>
                            </CardContent>
                        ) : (
                            <>
                                {/* Saat semua periode terkunci, nilai tersimpan tetap terbaca; hanya petunjuk isian yang diganti. */}
                                {(terkunciSemua || canUpdate || koreksi.aktif || terkunci.size > 0 || kotor) && (
                                    <p className="px-6 pt-4 pb-3 text-sm text-muted">
                                        {terkunciSemua
                                            ? koreksi.aktif
                                                ? 'Tidak ada periode yang dapat dikoreksi.'
                                                : 'Semua periode terkunci.'
                                            : canUpdate
                                              ? 'Isi target setiap periode yang berlaku. Pratinjau di bawah tabel menghitung perubahan sebelum disimpan.'
                                              : null}
                                        {!terkunciSemua && (koreksi.aktif || terkunci.size > 0) ? ' Baris yang dikunci hanya-baca dan tidak dikirim.' : ''}
                                        {!terkunciSemua && kotor ? ' Perubahan input belum mengubah hasil ini; simpan untuk memperbarui.' : ''}
                                    </p>
                                )}
                                <MatriksTarget
                                        tipePerhitungan={rencanaAksi.tipe_perhitungan}
                                        komponen={komponenTerurut}
                                        periode={[...rencanaAksi.periode].sort((a, b) => a.urutan - b.urutan)}
                                        tahun={rencanaAksi.tahun}
                                        desimalTampilan={desimal}
                                        satuan={satuan}
                                        disabled={formDisabled || kosong || terkunciSemua}
                                        dapatDisunting={bolehSunting}
                                        periodeTerkunci={terkunci}
                                        formatTanggal={formatTanggal}
                                        values={data.nilai}
                                        onValueChange={handleNilai}
                                        galatSel={galatSel}
                                    formatNilai={formatNilai}
                                />
                                {canUpdate && !terkunciSemua && (
                                    <div className="border-t border-border p-6">
                                        <TargetPreview
                                            id={rencanaAksi.id}
                                            targets={targetsPreview}
                                            alasanDeviasi={data.alasan_deviasi_pk}
                                            satuan={satuan}
                                            desimalTampilan={desimal}
                                            komponen={komponenTerurut}
                                            namaPeriode={namaPeriode}
                                            expectedVersi={rencanaAksi.expected_versi}
                                            expectedSnapshotId={rencanaAksi.expected_snapshot_id}
                                            expectedSnapshotVersi={rencanaAksi.expected_snapshot_versi}
                                            disabled={formDisabled || kosong || terkunciSemua}
                                        />
                                    </div>
                                )}
                            </>
                        )}
                    </Card>

                    <Card role="region" aria-labelledby="ra-langkah-uraian">
                        <CardHeader>
                            <JudulLangkah id="ra-langkah-uraian" nomor={nomor('uraian')}>Uraian dan alasan deviasi</JudulLangkah>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {/* Catatan deviasi diletakkan di samping kolom alasannya agar tindakan dan informasinya berdekatan. */}
                            {!deviasi.dapat_dinilai ? (
                                <p className="text-sm text-muted">Deviasi belum dapat dinilai; skor periode terakhir atau target PK belum tersedia.</p>
                            ) : deviasi.ada ? (
                                <div role="note" className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning-dark">
                                    <p className="font-semibold">Skor periode terakhir berbeda dari target PK</p>
                                    <p className="mt-1">
                                        Skor {deviasi.skor_periode_terakhir !== null ? `${formatNilai(deviasi.skor_periode_terakhir, desimal)} ${satuan}` : '—'}
                                        {' vs '}
                                        target PK {deviasi.target_pk !== null ? `${formatNilai(deviasi.target_pk, desimal)} ${satuan}` : '—'}.
                                        Isi alasan deviasi di bawah; peringatan ini tidak memblokir penyimpanan.
                                    </p>
                                    {!deviasi.alasan_terisi && (
                                        <p className="mt-2">Alasan belum terisi; lengkapi sebelum pengajuan.</p>
                                    )}
                                </div>
                            ) : (
                                <p className="text-sm text-muted">
                                    Skor periode terakhir setara dengan target PK
                                    {deviasi.skor_periode_terakhir !== null ? ` (${formatNilai(deviasi.skor_periode_terakhir, desimal)} ${satuan})` : ''};
                                    alasan deviasi tidak diperlukan.
                                </p>
                            )}
                            <Textarea
                                name="uraian"
                                label="Uraian rencana aksi"
                                value={data.uraian}
                                onChange={(event) => {
                                    setData('uraian', event.target.value);
                                    if (requestError !== '') {
                                        setRequestError('');
                                    }
                                }}
                                disabled={formDisabled}
                                helperText="Ringkasan pendekatan pencapaian target per periode."
                                error={fieldErrors.uraian}
                                aria-invalid={fieldErrors.uraian ? true : undefined}
                                aria-describedby={fieldErrors.uraian ? 'rencana-aksi-errors' : undefined}
                            />
                            <Textarea
                                name="alasan_deviasi_pk"
                                label="Alasan deviasi terhadap target PK"
                                value={data.alasan_deviasi_pk}
                                onChange={(event) => {
                                    setData('alasan_deviasi_pk', event.target.value);
                                    if (requestError !== '') {
                                        setRequestError('');
                                    }
                                }}
                                disabled={formDisabled}
                                helperText={
                                    deviasi.alasan_diperlukan
                                        ? 'Skor terakhir menyimpang dari target PK; alasan diperlukan sebelum pengajuan dan disimpan di sini.'
                                        : 'Diisi bila skor terakhir menyimpang dari target PK; penegakan wajib milik gerbang pengajuan.'
                                }
                                error={fieldErrors.alasan_deviasi_pk}
                                aria-invalid={fieldErrors.alasan_deviasi_pk ? true : undefined}
                                aria-describedby={fieldErrors.alasan_deviasi_pk ? 'rencana-aksi-errors' : undefined}
                            />
                        </CardContent>
                        {/* Uraian dan alasan disimpan bersama target, jadi tombolnya di kaki kartu isian terakhir. */}
                        {canUpdate && !kosong && !terkunciSemua && (
                            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-6 py-4">
                                {terlaluSering && (
                                    <p role="alert" className="text-sm text-danger">Terlalu sering menyimpan. Coba lagi sebentar.</p>
                                )}
                                <Button type="submit" variant="primary" size="sm" isLoading={processing} disabled={processing || requestError !== ''}>
                                    <Save className="h-4 w-4" aria-hidden="true" />
                                    Simpan Target
                                </Button>
                            </div>
                        )}
                    </Card>
                </form>

                {/* Di luar form target agar form modal bukti tidak bersarang. */}
                {bukti && <BuktiPanel rencanaAksiId={rencanaAksi.id} bukti={bukti} nomor={nomor('bukti')} />}

                {/* Paling akhir karena syaratnya merangkum target, uraian, kegiatan, dan bukti; memakai data tersimpan dan form sendiri. */}
                {dapatDiajukan && (
                    <AjukanPanel
                        rencanaAksiId={rencanaAksi.id}
                        expectedVersi={rencanaAksi.expected_versi}
                        pengajuan={rencanaAksi.pengajuan}
                        canSubmit={rencanaAksi.can.submit}
                        kotor={kotor}
                        onMuatUlang={muatUlang}
                        nomor={nomor('ajukan')}
                    />
                )}
            </div>
        </AuthenticatedLayout>
    );
}
