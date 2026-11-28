import { useFormatTanggal } from '@/hooks/useFormatTanggal';
import type { CatatanPengembalian as Catatan } from './types';

export default function CatatanPengembalian({ catatan }: { catatan: Catatan | null }) {
    const tanggal = useFormatTanggal();
    return <section aria-label="Catatan perbaikan Rencana Aksi" className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning-dark">
        {catatan ? <>
            <h2 className="font-semibold">{catatan.jenis === 'buka_kembali' ? 'Alasan dibuka kembali' : 'Catatan pengembalian'}</h2>
            <p className="mt-1 text-xs">Versi pengajuan {catatan.nomor_versi} · {catatan.pengembali} · {tanggal(catatan.waktu, { withTime: true })}</p>
            <p className="mt-2 whitespace-pre-wrap break-words">{catatan.alasan}</p>
        </> : <p>Catatan pengembalian tidak tersedia</p>}
    </section>;
}
