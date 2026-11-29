import { useId } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useFormatTanggal } from '@/hooks/useFormatTanggal';
import type { CatatanPengembalian as Catatan } from './types';

// Pola pemberitahuan sama dengan catatan perbaikan pengukuran (Pengukuran/Edit).
const kelasPeringatan = 'flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning-dark';

export default function CatatanPengembalian({ catatan }: { catatan: Catatan | null }) {
    const tanggal = useFormatTanggal();
    const judulId = useId();
    return <div role="note" aria-labelledby={judulId} className={kelasPeringatan}>
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {catatan ? <div className="min-w-0">
            <h2 id={judulId} className="font-semibold">{catatan.jenis === 'buka_kembali' ? 'Alasan dibuka kembali' : 'Catatan pengembalian'}</h2>
            <p className="mt-1 text-xs">Versi pengajuan {catatan.nomor_versi} · {catatan.pengembali} · {tanggal(catatan.waktu, { withTime: true })}</p>
            <p className="mt-2 whitespace-pre-wrap break-words">{catatan.alasan}</p>
        </div> : <p id={judulId}>Catatan pengembalian tidak tersedia</p>}
    </div>;
}
