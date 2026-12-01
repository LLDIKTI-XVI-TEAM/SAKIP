import { useState, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Rekap from '@/Pages/Laporan/Rekap';
import type { BarisRekap, RekapProps } from '@/types/laporan';
import { getSidebarNavEntries } from '@/lib/navigation/sidebarNavigation';

const request = vi.hoisted(() => ({ get: vi.fn(), processing: false, errors: {} as Record<string, string> }));
const page = vi.hoisted(() => ({ pengaturan: {} as Record<string, string> }));
vi.mock('@inertiajs/react', () => ({
    Head: () => null,
    Link: ({ children, href, className }: { children: ReactNode; href: string; className?: string }) => <a href={href} className={className}>{children}</a>,
    usePage: () => ({ props: page }),
    useForm: (initial: RekapProps['filters']) => {
        const [data, setData] = useState(initial);
        return { data, setData: (key: keyof RekapProps['filters'] | RekapProps['filters'], value?: string) => setData(typeof key === 'string' ? { ...data, [key]: value ?? '' } : key), ...request };
    },
}));
vi.mock('@/Layouts/AuthenticatedLayout', () => ({ AuthenticatedLayout: ({ children, title }: { children: ReactNode; title: string }) => <main><h1>{title}</h1>{children}</main> }));

beforeEach(() => { request.get.mockReset(); request.processing = false; request.errors = {}; page.pengaturan = {}; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function row(overrides: Partial<BarisRekap> = {}): BarisRekap {
    return {
        id: 'i1:p1', versi: { id: 'v1', nomor: 1, disahkan_pada: '2026-03-15T09:00:00+08:00' },
        periode: { id: 'p1', nama: 'Triwulan I', urutan: 1 },
        indikator: { id: 'i1', kode: 'IKU 1.1', nama: 'Indikator resmi yang diuji', satuan: 'poin', arah: 'naik_baik', tipe_perhitungan: 'manual', presisi: 2, desimal_tampilan: 2, definisi: 'Definisi beku' },
        sasaran: { id: 's1', kode: 'S1', deskripsi: 'Sasaran resmi' }, unit: { id: 'u1', nama: 'Unit Perencanaan' },
        pic: { id: 'a1', nama: 'PIC historis' }, pic_saat_ini: { id: 'a2', nama: 'PIC saat ini' },
        baseline: '10', target_pk: '70', target_periode: '20', tanpa_target_periode: false,
        nilai: '30', status_perhitungan: 'terhitung', status_laporan: 'disahkan', capaian_persen: '150.00',
        keterangan_capaian: null, status_capaian: 'Belum ditetapkan',
        selisih_target_pk: '-40', alasan_tidak_dapat_dihitung: null, komponen: [],
        narasi: {
            progres_kegiatan: { keadaan: 'terisi', isi: 'Progres resmi' }, kendala_masalah: { keadaan: 'terisi', isi: 'Kendala resmi' },
            strategi_tindak_lanjut: { keadaan: 'terisi', isi: 'Strategi resmi' }, tindak_lanjut_rekomendasi: { keadaan: 'terisi', isi: 'Tindak lanjut resmi' },
        },
        kegiatan: [], bukti: { status: 'lengkap', total: 1, terpenuhi: 1, histori_tidak_dapat_dipenuhi: false },
        rekomendasi: { id: 'r1', isi: 'Rekomendasi disetujui', disetujui_pada: '2026-03-16T09:00:00+08:00', cadangan: false }, rekomendasi_sebelumnya: null,
        can: { lihat_kegiatan: true }, ...overrides,
    };
}

function props(rows: BarisRekap[] = [row()]): RekapProps {
    return { filters: { jadwal_id: 'j1', periode_id: 'p1' }, jadwal: { id: 'j1', tahun: 2026, status: 'aktif', renstra: 'Renstra Uji' },
        pilihan_jadwal: [{ id: 'j1', label: '2026 · Renstra Uji', periode: [{ id: 'p1', nama: 'Triwulan I', belum_dibuka: false }] }, { id: 'j2', label: '2025 · Renstra Uji', periode: [{ id: 'p2', nama: 'Triwulan II', belum_dibuka: false }] }], pilihan_periode: [{ id: 'p1', nama: 'Triwulan I' }],
        can: { ekspor: true }, ada_data_ekspor: rows.length > 0,
        baris: rows, pagination: { links: [], from: rows.length ? 1 : null, to: rows.length || null, total: rows.length } };
}

it('membatasi tombol ekspor pada capability, data tersedia, dan filter yang sudah diterapkan', () => {
    const view = render(<Rekap {...props()} can={{ ekspor: false }} />);
    expect(screen.queryByRole('button', { name: 'Unduh Excel' })).toBeNull();
    view.rerender(<Rekap {...props()} ada_data_ekspor={false} />);
    expect(screen.getByRole('button', { name: 'Unduh Excel' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Tidak ada data untuk diekspor')).toBeTruthy();
    view.rerender(<Rekap {...props()} />);
    fireEvent.change(screen.getByLabelText('Tahun / jadwal'), { target: { value: 'j2' } });
    expect(screen.getByRole('button', { name: 'Unduh Excel' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Terapkan filter terlebih dahulu untuk mengunduh Excel.')).toBeTruthy();
});

it('mengunduh berkas di luar Inertia dengan filter aktif dan mencegah permintaan ganda', async () => {
    let finish: (response: Response) => void = () => { throw new Error('Permintaan belum dimulai'); };
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:rekap'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<Rekap {...props()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unduh Excel' }));
    expect(screen.getByRole('button', { name: 'Menyiapkan Excel…' }).hasAttribute('disabled')).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/laporan/rekap/ekspor?jadwal_id=j1&periode_id=p1', expect.objectContaining({ headers: { Accept: 'application/json' }, credentials: 'same-origin' }));
    await act(async () => { finish(new Response('fixture-transport', { headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })); });
    expect(click).toHaveBeenCalledTimes(1);
    expect(request.get).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Unduh Excel' }).hasAttribute('disabled')).toBe(false);
});

it.each([
    [403, 'Anda tidak memiliki izin untuk mengekspor laporan ini. Muat ulang halaman untuk memeriksa akses Anda.'],
    [422, 'Tidak ada data untuk diekspor'],
    [401, 'Sesi Anda berakhir. Muat ulang halaman dan masuk kembali.'],
])('menampilkan kegagalan unduhan %s tanpa menyimpan respons sebagai berkas', async (status, message) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ errors: { ekspor: ['Tidak ada data untuk diekspor'] } }), { status, headers: { 'Content-Type': 'application/json' } })));
    render(<Rekap {...props()} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Unduh Excel' })); });
    expect(screen.getByRole('alert').textContent).toContain(message);
    expect(screen.getByRole('button', { name: 'Unduh Excel' }).hasAttribute('disabled')).toBe(false);
});

it.each([
    { status_capaian: 'Tercapai', kelas: 'bg-success/10' },
    { status_capaian: 'Belum tercapai', kelas: 'bg-danger/10' },
    { status_capaian: 'Belum ditetapkan', kelas: 'bg-soft' },
    { status_capaian: 'Tidak dinilai', kelas: 'bg-info/10' },
    { status_capaian: 'Tidak dapat dihitung', kelas: 'bg-secondary/15' },
])('menampilkan badge status capaian narasi server "$status_capaian" dengan varian yang sesuai', ({ status_capaian, kelas }) => {
    render(<Rekap {...props([row({ status_capaian })])} />);

    const sel = screen.getByText('Status capaian').parentElement!;
    const badge = within(sel).getByText(status_capaian, { selector: 'span' });
    expect(badge.classList.contains(kelas)).toBe(true);
    expect(badge.textContent).toBe(status_capaian);
});

it.each([
    { zona: 'UTC', format: 'Y-m-d', hasil: '2026-10-21' },
    { zona: 'Asia/Jayapura', format: 'd F Y', hasil: '22 Oktober 2026' },
])('tanggal pengesahan mengikuti preferensi format dan zona waktu $zona / $format', ({ zona, format, hasil }) => {
    page.pengaturan = { 'tampilan.zona_waktu': zona, 'tampilan.format_tanggal': format };
    const data = row({ versi: { id: 'v1', nomor: 1, disahkan_pada: '2026-10-21T16:30:00Z' } });

    render(<Rekap {...props([data])} />);

    expect(screen.getByText(`Versi pengajuan 1 · disahkan ${hasil}`)).toBeTruthy();
});

it('menampilkan rekap berkomponen dengan dua kegiatan, rekomendasi dan histori bukti sesuai Plan 8.3', () => {
    const data = row({
        komponen: [
            { komponen_id: 'c1', kode: 'A', label: 'Komponen A', peran: 'penjumlah', bobot: '1.000000000000', target: '8', realisasi: '12' },
            { komponen_id: 'c2', kode: 'B', label: 'Komponen B', peran: 'penjumlah', bobot: '1', target: '12', realisasi: '18' },
        ],
        kegiatan: [
            { id: 'k1', nama: 'Pendampingan terlaksana', status: 'terlaksana', anggaran_tercatat: true, anggaran: '15000000', kegiatan_bersama: false, sumber_klaim: 'rencana_aksi' },
            { id: 'k2', nama: 'Koordinasi tidak terlaksana', status: 'tidak_terlaksana', kendala: 'Peserta belum tersedia', anggaran_tercatat: true, anggaran: '0', kegiatan_bersama: false, sumber_klaim: 'pengukuran' },
        ],
        bukti: { status: 'lengkap', total: 1, terpenuhi: 1, histori_tidak_dapat_dipenuhi: true },
    });
    data.indikator = { ...data.indikator, tipe_perhitungan: 'penjumlahan' };
    render(<Rekap {...props([data])} />);
    expect(screen.getByRole('table', { name: 'Matriks rekapitulasi indikator dan periode' })).toBeTruthy();
    expect(screen.getByText('20,00 poin')).toBeTruthy();
    expect(screen.getByText('70,00 poin')).toBeTruthy();
    expect(screen.getByText('30,00 poin')).toBeTruthy();
    expect(screen.getByText('150,00%')).toBeTruthy();
    expect(screen.getByText('−40,00 poin').className).toContain('text-danger-dark');
    expect(screen.getByText('di bawah target')).toBeTruthy();
    expect(screen.getByText('PIC historis')).toBeTruthy();
    expect(screen.getByText('PIC saat ini', { selector: 'dd' })).toBeTruthy();
    const rincianTrigger = screen.getByText('Analisis, kegiatan & rekomendasi');
    expect(rincianTrigger.closest('details')?.open).toBe(false);
    fireEvent.click(rincianTrigger);
    expect(rincianTrigger.closest('details')?.open).toBe(true);
    expect(screen.getByRole('heading', { level: 3, name: 'Analisis pengukuran' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Kegiatan & anggaran' })).toBeTruthy();
    expect(screen.getByText('Progres resmi')).toBeTruthy();
    expect(screen.getByText('Rekomendasi disetujui')).toBeTruthy();
    const komponenTrigger = screen.getByText('Komponen (2)');
    fireEvent.click(komponenTrigger);
    expect(komponenTrigger.closest('details')?.open).toBe(true);
    const komponenA = within(screen.getByText('A · Komponen A').parentElement!);
    expect(komponenA.getByText('Penjumlah · bobot 1')).toBeTruthy();
    expect(komponenA.getByText('Target: 8,00')).toBeTruthy();
    expect(komponenA.getByText('Realisasi: 12,00')).toBeTruthy();
    const komponenB = within(screen.getByText('B · Komponen B').parentElement!);
    expect(komponenB.getByText('Target: 12,00')).toBeTruthy();
    expect(komponenB.getByText('Realisasi: 18,00')).toBeTruthy();
    expect(screen.getByText('Pendampingan terlaksana')).toBeTruthy();
    const tidakTerlaksana = within(screen.getByText('Koordinasi tidak terlaksana').closest('li')!);
    expect(tidakTerlaksana.getByText('Tidak terlaksana').className).toContain('bg-danger/10');
    expect(screen.getByText('Terlaksana', { exact: true }).className).toContain('bg-success/10');
    expect(screen.getByText(/^Rp\s*15\.000\.000$/)).toBeTruthy();
    const catatanTrigger = tidakTerlaksana.getByText('Catatan kegiatan');
    fireEvent.click(catatanTrigger);
    expect(catatanTrigger.closest('details')?.open).toBe(true);
    expect(tidakTerlaksana.getByText('Peserta belum tersedia')).toBeTruthy();
    expect(screen.getByText('Histori: tidak dapat dipenuhi')).toBeTruthy();
});

it.each([
    { locale: 'id_ID', bobot: '0,123456789012' },
    { locale: 'en_US', bobot: '0.123456789012' },
])('format bobot mengikuti $locale tanpa menghilangkan presisi snapshot dan peran historis', ({ locale, bobot }) => {
    page.pengaturan = { 'tampilan.format_angka': locale };
    render(<Rekap {...props([row({ komponen: [
        { komponen_id: 'c1', kode: 'A', label: 'Komponen A', peran: 'pembilang', bobot: '0.123456789012', target: '8', realisasi: '12' },
        { komponen_id: 'c2', kode: 'B', label: 'Komponen B', peran: 'peran_lama', bobot: '1.000000000000', target: null, realisasi: null },
    ] })])} />);
    fireEvent.click(screen.getByText('Komponen (2)'));
    expect(screen.getByText(`Pembilang · bobot ${bobot}`)).toBeTruthy();
    expect(screen.getByText('peran_lama · bobot 1')).toBeTruthy();
});

it('menampilkan alasan penyebut nol dan histori bukti tanpa mengubahnya menjadi nol', () => {
    render(<Rekap {...props([row({ nilai: null, status_perhitungan: 'tidak_dapat_dihitung', status_laporan: 'tidak_dapat_dihitung', capaian_persen: null, selisih_target_pk: null,
        alasan_tidak_dapat_dihitung: 'Penyebut nol resmi', bukti: { status: 'lengkap', total: 1, terpenuhi: 1, histori_tidak_dapat_dipenuhi: true } })])} />);
    expect(screen.getAllByText('Tidak dapat dihitung').length).toBeGreaterThan(0);
    expect(screen.getByText('Penyebut nol resmi')).toBeTruthy();
    expect(screen.getByText('Histori: tidak dapat dipenuhi')).toBeTruthy();
    expect(screen.queryByText('0,00%')).toBeNull();
});

it('mempertahankan penanda server belum dapat diukur saat periode juga tanpa target', () => {
    render(<Rekap {...props([row({ nilai: null, target_periode: null, tanpa_target_periode: true, status_laporan: 'belum_dapat_diukur', status_perhitungan: 'belum_dapat_diukur', capaian_persen: null, selisih_target_pk: null })])} />);
    expect(screen.getAllByText('Belum dapat diukur').length).toBeGreaterThan(0);
    expect(screen.getByText('Tanpa target periode')).toBeTruthy();
    expect(screen.queryByText('0,00%')).toBeNull();
});

it('membedakan key anggaran hilang, nilai null, dan nol faktual', () => {
    render(<Rekap {...props([row({ kegiatan: [
        { id: 'k1', nama: 'Kegiatan lama', status: 'status_lama', anggaran_tercatat: false, anggaran: null, kegiatan_bersama: null, sumber_klaim: null },
        { id: 'k2', nama: 'Kegiatan belum diisi', anggaran_tercatat: true, anggaran: null, kegiatan_bersama: false, sumber_klaim: 'pengukuran' },
        { id: 'k3', nama: 'Kegiatan tanpa anggaran', anggaran_tercatat: true, anggaran: '0', kegiatan_bersama: true, sumber_klaim: 'rencana_aksi' },
        { id: 'k4', nama: 'Kegiatan anggaran besar', anggaran_tercatat: true, anggaran: '9007199254740993', kegiatan_bersama: false, sumber_klaim: 'rencana_aksi' },
    ] })])} />);
    expect(within(screen.getByText('Kegiatan lama').closest('li')!).getAllByText('Tidak tercatat pada versi ini').length).toBeGreaterThan(0);
    expect(within(screen.getByText('Kegiatan belum diisi').closest('li')!).getByText('Belum diisi')).toBeTruthy();
    expect(screen.getByText('status_lama').className).toContain('bg-soft');
    expect(screen.getByText(/^Rp\s*0$/)).toBeTruthy();
    expect(screen.getByText(/^Rp\s*9\.007\.199\.254\.740\.993$/)).toBeTruthy();
    expect(screen.getByText('Kegiatan bersama')).toBeTruthy();
});

it('menutup detail kegiatan menurut capability dan membedakan baris belum disahkan', () => {
    render(<Rekap {...props([row({ can: { lihat_kegiatan: false }, kegiatan: [{ id: 'k1', nama: 'CANARY-KEGIATAN', anggaran: '5000000', anggaran_tercatat: true, kegiatan_bersama: false, sumber_klaim: null }] })])} />);
    expect(screen.getByText('Detail kegiatan dibatasi sesuai akses unit.')).toBeTruthy();
    expect(screen.queryByText('CANARY-KEGIATAN')).toBeNull();
    cleanup();
    render(<Rekap {...props([row({ versi: null, status_laporan: 'belum_disahkan', nilai: null, capaian_persen: null, selisih_target_pk: null, narasi: null, kegiatan: null, bukti: null })])} />);
    expect(within(screen.getByText('Capaian terhadap target periode').parentElement!).getByText('Belum disahkan')).toBeTruthy();
    expect(within(screen.getByText('Selisih terhadap target PK').parentElement!).getByText('Belum disahkan')).toBeTruthy();
    expect(screen.getAllByText('Belum disahkan').length).toBeGreaterThan(1);
    expect(within(screen.getByRole('heading', { level: 3, name: 'Analisis pengukuran' }).parentElement!).getByText('Belum disahkan')).toBeTruthy();
    expect(screen.queryByText('0,00%')).toBeNull();
});

it.each([
    ['terisi', 'Tindak lanjut resmi', 'Tindak lanjut resmi'],
    ['tidak_diisi', null, 'Tidak diisi'],
    ['tidak_tercatat', null, 'Tidak tercatat pada versi ini'],
    ['tanpa_rekomendasi', null, 'Tidak ada rekomendasi periode sebelumnya'],
] as const)('memetakan keadaan narasi dari server ke teks: tindak lanjut %s', (keadaan, isiTindakLanjut, teks) => {
    // Tindak lanjut hanya terisi atau tidak diisi bila ada rekomendasi; arahannya sengaja berbeda dari jawabannya.
    const adaRekomendasi = keadaan === 'terisi' || keadaan === 'tidak_diisi';
    render(<Rekap {...props([row({ rekomendasi_sebelumnya: adaRekomendasi ? { isi: 'Arahan periode sebelumnya', tahun: 2025 } : null, narasi: {
        progres_kegiatan: { keadaan: 'terisi', isi: 'Progres resmi' }, kendala_masalah: { keadaan: 'tidak_diisi', isi: null },
        strategi_tindak_lanjut: { keadaan: 'tidak_tercatat', isi: null }, tindak_lanjut_rekomendasi: { keadaan, isi: isiTindakLanjut },
    } })])} />);
    const isi = (label: string) => within(screen.getByText(label).parentElement!);
    expect(isi('Progres kegiatan').getByText('Progres resmi')).toBeTruthy();
    expect(isi('Kendala / masalah').getByText('Tidak diisi')).toBeTruthy();
    expect(isi('Strategi tindak lanjut').getByText('Tidak tercatat pada versi ini')).toBeTruthy();
    expect(isi('Tindak lanjut rekomendasi').getByText(teks)).toBeTruthy();
});

it('mengirim filter GET tanpa page lama, mereset periode saat jadwal berganti, dan menampilkan kegagalan jaringan', () => {
    render(<Rekap {...props()} />);
    fireEvent.change(screen.getByLabelText('Tahun / jadwal'), { target: { value: 'j2' } });
    expect((screen.getByLabelText('Periode') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Periode') as HTMLSelectElement).disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Periode'), { target: { value: 'p2' } });
    expect((screen.getByLabelText('Periode') as HTMLSelectElement).value).toBe('p2');
    fireEvent.submit(screen.getByRole('form', { name: 'Filter rekapitulasi' }));
    expect(request.get).toHaveBeenCalledWith('/laporan/rekap', expect.objectContaining({ preserveState: false }));
    act(() => { request.get.mock.calls[0][1].onNetworkError(); });
    expect(screen.getByRole('alert').textContent).toContain('Periksa koneksi');
});

it('menampilkan kondisi kosong dan pending serta membatasi menu pada capability laporan', () => {
    request.processing = true;
    render(<Rekap {...props([])} />);
    expect(screen.getByRole('status').textContent).toContain('Belum ada indikator');
    expect((screen.getByRole('button', { name: 'Terapkan' }) as HTMLButtonElement).disabled).toBe(true);
    const allowed = getSidebarNavEntries({ laporan_read: true });
    const group = allowed.find((entry) => entry.type === 'group' && entry.group.id === 'pelaksanaan-evaluasi');
    expect(group?.type === 'group' && group.group.children.some((item) => item.href === '/laporan/rekap')).toBe(true);
    expect(getSidebarNavEntries({ laporan_read: false }).some((entry) => entry.type === 'group' && entry.group.children.some((item) => item.href === '/laporan/rekap'))).toBe(false);
});

it('tidak menampilkan jadwal lain sebagai pilihan aktif ketika tahun yang diminta belum memiliki jadwal', () => {
    render(<Rekap {...props([])} filters={{ jadwal_id: '', periode_id: '' }} jadwal={null} />);
    expect((screen.getByLabelText('Tahun / jadwal') as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('status').textContent).toContain('Belum ada jadwal');
    expect((screen.getByRole('button', { name: 'Terapkan' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Tahun / jadwal'), { target: { value: 'j1' } });
    expect((screen.getByRole('button', { name: 'Terapkan' }) as HTMLButtonElement).disabled).toBe(false);
});

it.each([
    { arah: 'naik_baik' as const, selisih: '40', teks: '+40,00 poin', warna: 'text-success-dark', posisi: 'di atas target' },
    { arah: 'turun_baik' as const, selisih: '-40', teks: '−40,00 poin', warna: 'text-success-dark', posisi: 'di bawah target' },
    { arah: 'turun_baik' as const, selisih: '40', teks: '+40,00 poin', warna: 'text-danger-dark', posisi: 'di atas target' },
    { arah: 'turun_baik' as const, selisih: '-0.001', teks: '0,00 poin', warna: 'text-muted', posisi: 'sama dengan target' },
])('menampilkan selisih PK bertanda dan makna aksesibel untuk $arah / $selisih', ({ arah, selisih, teks, warna, posisi }) => {
    const data = row({ selisih_target_pk: selisih });
    data.indikator = { ...data.indikator, arah };
    render(<Rekap {...props([data])} />);
    expect(screen.getByText(teks).className).toContain(warna);
    expect(screen.getByText(posisi)).toBeTruthy();
});
