import type { ReactNode } from 'react';
import type { Page, PendingVisit } from '@inertiajs/core';
import { router } from '@inertiajs/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Review from '@/Pages/RencanaAksi/Review';
import type { ReviewRencanaAksi } from '@/Pages/RencanaAksi/review-types';

vi.mock('@inertiajs/react', async (importOriginal) => ({
    ...await importOriginal<typeof import('@inertiajs/react')>(),
    Head: () => null,
    usePage: () => ({ props: {} }),
}));
vi.mock('@/Layouts/AuthenticatedLayout', () => ({
    AuthenticatedLayout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } });
});
afterAll(() => {
    for (const [name, descriptor] of [['showModal', originalShowModal], ['close', originalClose]] as const) {
        if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
        else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    }
});
beforeEach(() => {
    vi.spyOn(router, 'post').mockImplementation(() => undefined);
    vi.spyOn(router, 'get').mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const pagination = { current_page: 1, last_page: 1, total: 1, prev_page_url: null, next_page_url: null };
const rencanaAksi: ReviewRencanaAksi = {
    id: 'ra-1', tahun: 2026, status_alur: 'diajukan', expected_versi: 7,
    versi_pengajuan: { id: 'versi-2', nomor: 2, diajukan_at: '2026-10-01T01:00:00Z', jalur_pengajuan: 'pic', pengaju: { id: 'user-1', nama: 'Pengaju Lama' } },
    indikator: { kode: 'IKU-1', nama: 'Label indikator dibekukan', satuan: '%', desimal_tampilan: 2 },
    unit_kerja: { id: 'unit-1', nama: 'Unit versi pengajuan' }, pic: { id: 'user-1', nama: 'PJ saat pengajuan' },
    uraian: 'Substansi versi pengajuan', alasan_deviasi_pk: null,
    target_periode: [{ periode_id: 'p-1', periode_nama: 'Triwulan I', periode_urutan: 1, periode_tanggal: { bulan_mulai: 1, hari_mulai: 1, bulan_selesai: 3, hari_selesai: 31 }, nilai: '10.25', status_perhitungan: null, keterangan: null, komponen: [] }],
    klaim: [{ id: 'klaim-1', periode_nama: 'Triwulan I', nama: 'Bimtek beku', status: 'rencana', komponen: null, arah_dampak: 'menambah', catatan: 'Catatan beku', anggaran: '1500000' }],
    anggaran_kegiatan: { total: '1500000', belum_diisi: 1, per_periode: { 'p-1': { total: '1500000', belum_diisi: 1 } } },
    bukti_dukungs: [{ id: 'bukti-1', mode: 'file', nama_asli: 'versi-dua.pdf', tautan: null, isi_teks: null, download_url: '/rencana-aksi/ra-1/versi/versi-2/bukti/bukti-1/unduh' }],
    can: { verifikasi: true, kembalikan: true, sahkan: false, buka_kembali: false, evidence: true, kegiatan: true }, businessErrors: { verifikasi: [], kembalikan: [], sahkan: [], buka_kembali: [] }, pengesahan: null,
    dibuka_kembali: false, catatan_pengembalian: null, catatan_pengembalian_diperlukan: false,
    histori: [{ id: 'versi-1', nomor: 1, diajukan_at: '2026-09-01T01:00:00Z', jalur_pengajuan: 'pic' }, { id: 'versi-2', nomor: 2, diajukan_at: '2026-10-01T01:00:00Z', jalur_pengajuan: 'pic' }], pagination,
};
const renderReview = (override: Partial<ReviewRencanaAksi> = {}) => render(<Review rencanaAksi={{ ...rencanaAksi, ...override }} />);
const page = (props: Record<string, unknown> = {}): Page => ({ component: 'RencanaAksi/Review', url: '/rencana-aksi/ra-1/review', version: null, clearHistory: false, encryptHistory: false, rescuedProps: [], rememberedState: {}, flash: {}, props: { errors: {}, ...props } });

describe('Review Rencana Aksi', () => {
    it('memuat arahan versi sebelumnya dan membedakan buka kembali serta catatan yang tidak tersedia', () => {
        const { rerender } = renderReview({ catatan_pengembalian_diperlukan: true, catatan_pengembalian: {
            jenis: 'buka_kembali', alasan: 'Sesuaikan target.\nJelaskan perubahan.', pengembali: 'Perencanaan uji', waktu: '2026-09-20T01:00:00Z', nomor_versi: 1,
        } });
        expect(screen.getByRole('heading', { name: 'Alasan dibuka kembali' })).toBeTruthy();
        // Pola pemberitahuan pengukuran: note dinamai judul yang terlihat, ikon dekoratif.
        const catatan = screen.getByRole('note', { name: 'Alasan dibuka kembali' });
        expect(catatan.className).toContain('px-4 py-3');
        expect(catatan.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
        expect(screen.getByText(/Versi pengajuan 1 · Perencanaan uji/)).toBeTruthy();
        expect(screen.getByText(/Sesuaikan target/).className).toContain('whitespace-pre-wrap');
        rerender(<Review rencanaAksi={{ ...rencanaAksi, catatan_pengembalian_diperlukan: true, catatan_pengembalian: null }} />);
        expect(screen.getByRole('note', { name: 'Catatan pengembalian tidak tersedia' })).toBeTruthy();
    });
    it('menampilkan keterangan target dan komponen serta menjelaskan berkas yang tidak dapat diunduh', () => {
        renderReview({
            target_periode: [{ ...rencanaAksi.target_periode[0], keterangan: 'Penjelasan target manual.', komponen: [{ komponen_id: 'k-1', kode: 'n', label: 'Pembilang', nilai: '1', keterangan: 'Penjelasan komponen beku.' }] }],
            bukti_dukungs: [{ ...rencanaAksi.bukti_dukungs[0], download_url: null }],
        });
        expect(screen.getByText('Penjelasan target manual.')).toBeTruthy();
        expect(screen.getByText('Penjelasan komponen beku.')).toBeTruthy();
        expect(screen.getByText('Berkas ini sudah tidak berlaku pada rencana aksi; unduhan tidak tersedia.')).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Unduh file' })).toBeNull();
    });
    it('menampilkan substansi beku, provenance, histori, dan unduhan versi yang dikirim server', () => {
        renderReview();
        expect(screen.getByText('Substansi versi pengajuan')).toBeTruthy();
        expect(screen.getByText('Unit versi pengajuan')).toBeTruthy();
        expect(screen.getByText('Pengaju Lama')).toBeTruthy();
        expect(screen.getByText('10,25 %')).toBeTruthy();
        expect(screen.getByText('1 Jan–31 Mar 2026')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Lihat versi' }).getAttribute('href')).toBe('/rencana-aksi/ra-1/review?versi=versi-1');
        expect(screen.getByRole('link', { name: 'Unduh file' }).getAttribute('href')).toBe(rencanaAksi.bukti_dukungs[0].download_url);
        expect(screen.getByText('Bimtek beku')).toBeTruthy();
        expect(screen.getByText('Catatan beku')).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
    });
    it('menampilkan anggaran klaim dan total yang dibekukan saat pengajuan beserta penanda belum diisi', () => {
        renderReview();
        expect(within(screen.getByText('Bimtek beku').closest('tr')!).getByText(/^Rp\s?1\.500\.000$/)).toBeTruthy();
        expect(screen.getByText(/Total anggaran saat pengajuan:/).textContent).toMatch(/Rp\s?1\.500\.000 \(1 kegiatan belum diisi\)/);
    });
    it('tidak menampilkan total untuk versi yang dibentuk sebelum total dibekukan', () => {
        renderReview({ anggaran_kegiatan: null });
        expect(screen.queryByText(/Total anggaran saat pengajuan/)).toBeNull();
    });
    it('menyembunyikan klaim beku bila aktor tidak boleh membaca kegiatan unit', () => {
        renderReview({ klaim: null, can: { ...rencanaAksi.can, kegiatan: false } });
        expect(screen.queryByText(/Kegiatan yang diklaim/)).toBeNull();
        expect(screen.queryByText('Bimtek beku')).toBeNull();
    });
    it('memformat target dan komponen sesuai desimal dan satuan indikator beku', () => {
        renderReview({ target_periode: [
            { periode_id: 'p-1', periode_nama: 'Triwulan I', periode_urutan: 1, periode_tanggal: { bulan_mulai: 1, hari_mulai: 1, bulan_selesai: 3, hari_selesai: 31 }, nilai: '74.000000000000', status_perhitungan: 'terhitung', keterangan: null,
                komponen: [{ komponen_id: 'k-1', kode: 'n', label: 'Pembilang', nilai: '37.000000000000', keterangan: null }] },
            { periode_id: 'p-2', periode_nama: 'Triwulan II', periode_urutan: 2, periode_tanggal: { bulan_mulai: 4, hari_mulai: 1, bulan_selesai: 6, hari_selesai: 30 }, nilai: null, status_perhitungan: 'tidak_dapat_dihitung', keterangan: null, komponen: [] },
        ] });
        expect(screen.getByText('74,00 %')).toBeTruthy();
        expect(screen.getByText('37,00')).toBeTruthy();
        expect(screen.getByText('Tidak dapat dihitung')).toBeTruthy();
        expect(screen.getByText('1 Apr–30 Jun 2026')).toBeTruthy();
        expect(screen.queryByText(/000000/)).toBeNull();
    });

    it('tidak merender rentang bila tanggal periode belum diatur', () => {
        renderReview({ target_periode: [{ ...rencanaAksi.target_periode[0], periode_tanggal: null }] });
        expect(screen.queryByText('1 Jan–31 Mar 2026')).toBeNull();
        expect(screen.getAllByText('Triwulan I').length).toBeGreaterThan(0);
    });

    it('capability server menyembunyikan aksi/bukti dan alasan bisnis tetap terbaca', () => {
        renderReview({ can: { verifikasi: false, kembalikan: false, sahkan: false, buka_kembali: false, evidence: false, kegiatan: true }, businessErrors: { verifikasi: ['Indikator telah diarsipkan.'], kembalikan: ['Unit konteks rencana aksi nonaktif.'], sahkan: [], buka_kembali: [] } });
        expect(screen.queryByRole('button', { name: 'Verifikasi' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Kembalikan untuk revisi' })).toBeNull();
        expect(screen.queryByRole('link', { name: 'Unduh file' })).toBeNull();
        expect(screen.getByText('Indikator telah diarsipkan.')).toBeTruthy();
        expect(screen.getByText('Unit konteks rencana aksi nonaktif.')).toBeTruthy();
        expect(screen.getByText('Substansi versi pengajuan')).toBeTruthy();
    });

    it('verifikasi memakai konfirmasi tanpa alasan dan mengirim token header serta versi pengajuan', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        const dialog = screen.getByRole('dialog', { name: 'Verifikasi rencana aksi' });
        expect(within(dialog).queryByRole('textbox')).toBeNull();
        await user.click(within(dialog).getByRole('button', { name: 'Konfirmasi verifikasi' }));
        expect(router.post).toHaveBeenCalledTimes(1);
        expect(vi.mocked(router.post).mock.calls[0].slice(0, 2)).toEqual(['/rencana-aksi/ra-1/verifikasi', { expected_versi: 7, versi_pengajuan_id: 'versi-2' }]);
    });

    it('pengesahan memakai konfirmasi dan mengirim token header serta versi pengajuan', async () => {
        const user = userEvent.setup();
        renderReview({ status_alur: 'diverifikasi', can: { verifikasi: false, kembalikan: true, sahkan: true, buka_kembali: false, evidence: true, kegiatan: true } });
        expect(screen.queryByRole('button', { name: 'Verifikasi' })).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Sahkan' }));
        const dialog = screen.getByRole('dialog', { name: 'Sahkan rencana aksi' });
        expect(within(dialog).queryByRole('textbox')).toBeNull();
        await user.click(within(dialog).getByRole('button', { name: 'Konfirmasi pengesahan' }));
        expect(router.post).toHaveBeenCalledTimes(1);
        expect(vi.mocked(router.post).mock.calls[0].slice(0, 2)).toEqual(['/rencana-aksi/ra-1/sahkan', { expected_versi: 7, versi_pengajuan_id: 'versi-2' }]);
    });

    it('tautan kembali membawa filter status rencana aksi yang ditinjau', () => {
        const { unmount } = renderReview({ status_alur: 'disahkan' });
        expect(screen.getByRole('link', { name: 'Kembali ke daftar rencana aksi' }).getAttribute('href')).toBe('/rencana-aksi?status=disahkan');
        unmount();

        renderReview({ status_alur: 'diajukan' });
        expect(screen.getByRole('link', { name: 'Kembali ke daftar rencana aksi' }).getAttribute('href')).toBe('/rencana-aksi?status=diajukan');
    });

    it('menampilkan pengesah dan penanda self-approval pada versi yang disahkan', () => {
        renderReview({ status_alur: 'disahkan', can: { verifikasi: false, kembalikan: false, sahkan: false, buka_kembali: false, evidence: true, kegiatan: true },
            pengesahan: { oleh: 'Perencana Pengesah', pada: '2026-10-12T05:00:00Z', self_approval: true } });
        expect(screen.getByText(/Disahkan oleh Perencana Pengesah/)).toBeTruthy();
        expect(screen.getByText('Persetujuan sendiri (jalur Perencanaan)')).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Sahkan' })).toBeNull();
    });

    it('alasan pengesahan hanya tampil pada tahap diverifikasi', () => {
        const businessErrors = { verifikasi: [], kembalikan: [], sahkan: ['F1: pengaju melalui jalur PIC tidak boleh memverifikasi atau mengesahkan pengajuannya sendiri.'], buka_kembali: [] };
        const { unmount } = renderReview({ businessErrors });
        expect(screen.queryByText('Pengesahan tidak tersedia')).toBeNull();
        unmount();
        renderReview({ status_alur: 'diverifikasi', businessErrors });
        expect(screen.getByText('Pengesahan tidak tersedia')).toBeTruthy();
    });

    it('submit keyboard tetap mengirim intent verifikasi', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        screen.getByRole('button', { name: 'Konfirmasi verifikasi' }).focus();
        await user.keyboard('{Enter}');
        expect(vi.mocked(router.post).mock.calls[0][0]).toBe('/rencana-aksi/ra-1/verifikasi');
    });

    it('pengembalian wajib alasan; validasi server mempertahankan modal, alasan, dan binding galat', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Kembalikan untuk revisi' }));
        const dialog = screen.getByRole('dialog', { name: 'Kembalikan rencana aksi' });
        expect((within(dialog).getByRole('button', { name: 'Konfirmasi pengembalian' }) as HTMLButtonElement).disabled).toBe(true);
        await user.type(within(dialog).getByRole('textbox', { name: /Alasan perubahan/ }), 'A');
        expect((within(dialog).getByRole('button', { name: 'Konfirmasi pengembalian' }) as HTMLButtonElement).disabled).toBe(false);
        await user.clear(within(dialog).getByRole('textbox', { name: /Alasan perubahan/ }));
        await user.type(within(dialog).getByRole('textbox', { name: /Alasan perubahan/ }), 'Perbaiki target periode kedua');
        await user.click(within(dialog).getByRole('button', { name: 'Konfirmasi pengembalian' }));
        const [, data, options] = vi.mocked(router.post).mock.calls[0];
        expect(data).toEqual({ expected_versi: 7, versi_pengajuan_id: 'versi-2', alasan: 'Perbaiki target periode kedua' });
        act(() => { options?.onError?.({ alasan: 'Alasan mengandung karakter yang tidak diizinkan.' }); });
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Perbaiki target periode kedua');
        expect(screen.getByRole('textbox').getAttribute('aria-invalid')).toBe('true');
        expect(screen.getByText('Alasan mengandung karakter yang tidak diizinkan.')).toBeTruthy();
        expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('pending menonaktifkan kedua aksi dan melindungi modal dari dismissal', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        await user.click(screen.getByRole('button', { name: 'Konfirmasi verifikasi' }));
        const options = vi.mocked(router.post).mock.calls[0][2];
        act(() => { options?.onStart?.({} as PendingVisit); });
        expect((screen.getByRole('button', { name: 'Verifikasi' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Kembalikan untuk revisi' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Batal' }) as HTMLButtonElement).disabled).toBe(true);
        await user.keyboard('{Escape}');
        expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('konflik versi dari validation props tetap menampilkan alasan dan token yang ditinjau', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Kembalikan untuk revisi' }));
        await user.type(screen.getByRole('textbox'), 'Perbaiki uraian');
        await user.click(screen.getByRole('button', { name: 'Konfirmasi pengembalian' }));
        act(() => { vi.mocked(router.post).mock.calls[0][2]?.onError?.({ expected_versi: 'Versi sudah berubah. Muat ulang halaman.' }); });
        expect(screen.getByText('Versi sudah berubah. Muat ulang halaman.')).toBeTruthy();
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Perbaiki uraian');
        expect((screen.getByRole('button', { name: 'Konfirmasi pengembalian' }) as HTMLButtonElement).disabled).toBe(true);
        expect(screen.getByRole('button', { name: 'Periksa status terbaru' })).toBeTruthy();
        expect(vi.mocked(router.post).mock.calls[0][1]).toMatchObject({ expected_versi: 7, versi_pengajuan_id: 'versi-2' });
    });

    it.each([403, 409, 500])('galat HTTP %s mempertahankan alasan dan meminta pembacaan ulang sebelum retry', async (status) => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Kembalikan untuk revisi' }));
        await user.type(screen.getByRole('textbox'), 'Perbaiki uraian');
        await user.click(screen.getByRole('button', { name: 'Konfirmasi pengembalian' }));
        const options = vi.mocked(router.post).mock.calls[0][2];
        act(() => { options?.onHttpException?.({ status, data: {}, headers: {} }); });
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Perbaiki uraian');
        expect((screen.getByRole('button', { name: 'Konfirmasi pengembalian' }) as HTMLButtonElement).disabled).toBe(true);
        await user.click(screen.getByRole('button', { name: 'Batal' }));
        expect(screen.queryByRole('dialog')).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Periksa status terbaru' }));
        expect(router.get).toHaveBeenCalledWith('/rencana-aksi/ra-1/review', {}, { preserveState: false, preserveScroll: true });
        expect(router.post).toHaveBeenCalledTimes(1);
    });

    it('sesi kedaluwarsa tidak mengulang mutasi dan mempertahankan input', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Kembalikan untuk revisi' }));
        await user.type(screen.getByRole('textbox'), 'Perbaiki uraian');
        await user.click(screen.getByRole('button', { name: 'Konfirmasi pengembalian' }));
        const options = vi.mocked(router.post).mock.calls[0][2];
        act(() => { options?.onHttpException?.({ status: 419, data: {}, headers: {} }); });
        expect(screen.getByText('Verifikasi keamanan diperlukan')).toBeTruthy();
        expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Perbaiki uraian');
        expect((screen.getByRole('button', { name: 'Konfirmasi pengembalian' }) as HTMLButtonElement).disabled).toBe(true);
        expect(router.post).toHaveBeenCalledTimes(1);
    });

    it('redirect sukses tanpa status otoritatif tidak menutup modal', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        await user.click(screen.getByRole('button', { name: 'Konfirmasi verifikasi' }));
        act(() => { vi.mocked(router.post).mock.calls[0][2]?.onSuccess?.(page()); });
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(screen.getByText(/Hasil tindakan belum terkonfirmasi/)).toBeTruthy();
    });

    it('hasil server yang memastikan status dan versi baru menutup modal', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        await user.click(screen.getByRole('button', { name: 'Konfirmasi verifikasi' }));
        act(() => { vi.mocked(router.post).mock.calls[0][2]?.onSuccess?.(page({ rencanaAksi: { ...rencanaAksi, status_alur: 'diverifikasi', expected_versi: 8 } })); });
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('putus koneksi mempertahankan modal dan tidak mengirim ulang otomatis', async () => {
        const user = userEvent.setup();
        renderReview();
        await user.click(screen.getByRole('button', { name: 'Verifikasi' }));
        await user.click(screen.getByRole('button', { name: 'Konfirmasi verifikasi' }));
        act(() => { vi.mocked(router.post).mock.calls[0][2]?.onNetworkError?.(new Error('Koneksi terputus')); });
        expect(screen.getByText(/Koneksi terputus/)).toBeTruthy();
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(router.post).toHaveBeenCalledTimes(1);
    });
});
