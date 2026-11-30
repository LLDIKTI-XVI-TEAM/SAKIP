import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import Error403 from '@/Pages/Errors/403';

const DEFAULT_EMAIL = 'sakip@lldikti16.kemdikbud.go.id';

const pageState = vi.hoisted(() => ({
    props: {
        auth: {
            user: null as { id: string; nama: string; email: string; status: 'aktif' | 'nonaktif'; role: string | null } | null,
            can: { dashboard: true },
        },
        flash: {},
        pengaturan: {
            'instansi.surel': 'sakip@lldikti16.kemdikbud.go.id' as string | null,
        },
    },
    flash: {},
    url: '/restricted-page',
}));

vi.mock('@inertiajs/react', async (importOriginal) => {
    const original = await importOriginal<typeof import('@inertiajs/react')>();
    return {
        ...original,
        Head: () => null,
        Link: ({ children, href, className }: { children: import('react').ReactNode; href: string; className?: string }) => (
            <a href={href} className={className}>{children}</a>
        ),
        usePage: () => pageState,
    };
});

beforeAll(() => {
    Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: true,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    pageState.props.auth.user = null;
    pageState.props.auth.can.dashboard = true;
    pageState.props.pengaturan['instansi.surel'] = DEFAULT_EMAIL;
});

describe('Komponen Halaman 403', () => {
    it('menggunakan AuthenticatedLayout tanpa duplikasi heading saat pengguna terautentikasi memiliki sesi', async () => {
        pageState.props.auth.user = {
            id: 'user-1',
            nama: 'Pegawai SAKIP',
            email: 'pegawai@lldikti16.test',
            status: 'aktif',
            role: 'pegawai',
        };

        const user = userEvent.setup();
        const historyBackSpy = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);

        render(<Error403 />);

        // Hanya satu heading "Akses Ditolak" (h1 dari AuthenticatedLayout), h2 kartu menampilkan pesan akses informatif
        expect(screen.getAllByRole('heading', { name: 'Akses Ditolak' })).toHaveLength(1);
        expect(screen.getByRole('heading', { level: 1, name: 'Akses Ditolak' })).toBeTruthy();
        expect(
            screen.getByRole('heading', { level: 2, name: 'Anda tidak memiliki akses ke halaman ini.' })
        ).toBeTruthy();

        // Lencana status 403 menggunakan token kontras text-danger-dark di atas bg-danger/10
        const statusCode = screen.getByText('403');
        const statusBadge = statusCode.closest('span.inline-flex');
        expect(statusBadge?.className).toContain('text-danger-dark');
        expect(statusBadge?.className).not.toMatch(/\btext-danger\b(?!-dark)/);

        // Teks penjelasan bantuan berbahasa Indonesia baku
        expect(
            screen.getByText(/Halaman ini memerlukan izin akses khusus. Jika Anda membutuhkan akses ke menu ini, hubungi administrator atau pengelola akses SAKIP./)
        ).toBeTruthy();

        // Tombol Kembali ke Dashboard
        const dashboardLink = screen.getByRole('link', { name: 'Kembali ke Dashboard' });
        expect(dashboardLink.getAttribute('href')).toBe('/dashboard');

        // Tombol Kembali ke Halaman Sebelumnya
        const backButton = screen.getByRole('button', { name: 'Kembali ke Halaman Sebelumnya' });
        await user.click(backButton);
        expect(historyBackSpy).toHaveBeenCalled();

        // Tautan bantuan pengelola akses dan surel kontak
        const helpLink = screen.getByRole('link', { name: 'Bantuan Pengelola Akses SAKIP' });
        expect(helpLink.getAttribute('href')).toContain(`mailto:${DEFAULT_EMAIL}`);
        expect(screen.getByText(DEFAULT_EMAIL)).toBeTruthy();
    });

    it('menggunakan AuthShell saat pengguna guest (auth.user bernilai null) dan menyembunyikan tautan Dashboard', () => {
        pageState.props.auth.user = null;
        pageState.props.auth.can.dashboard = false;

        render(<Error403 message="Akses khusus administrator." />);

        expect(screen.getByRole('heading', { level: 1, name: 'Akses Ditolak' })).toBeTruthy();
        expect(screen.getByRole('heading', { level: 2, name: 'Akses khusus administrator.' })).toBeTruthy();

        const statusBadge = screen.getByText('403').closest('span.inline-flex');
        expect(statusBadge?.className).toContain('text-danger-dark');

        expect(screen.queryByRole('link', { name: 'Kembali ke Dashboard' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Kembali ke Halaman Sebelumnya' })).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Bantuan Pengelola Akses SAKIP' }).getAttribute('href')).toContain(
            `mailto:${DEFAULT_EMAIL}`
        );
    });

    it('menyembunyikan tautan Dashboard saat pengguna terautentikasi memiliki auth.can.dashboard bernilai false', () => {
        pageState.props.auth.user = {
            id: 'user-no-dash',
            nama: 'Pegawai Terbatas',
            email: 'terbatas@lldikti16.test',
            status: 'aktif',
            role: 'pegawai',
        };
        pageState.props.auth.can.dashboard = false;

        render(<Error403 />);

        expect(screen.queryByRole('link', { name: 'Kembali ke Dashboard' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Kembali ke Halaman Sebelumnya' })).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Bantuan Pengelola Akses SAKIP' }).getAttribute('href')).toContain(
            `mailto:${DEFAULT_EMAIL}`
        );
    });

    it('tetap merender tautan mailto fallback saat pengaturan instansi.surel bernilai null atau string kosong', () => {
        pageState.props.auth.user = {
            id: 'user-2',
            nama: 'Pegawai',
            email: 'pegawai@lldikti16.test',
            status: 'aktif',
            role: 'pegawai',
        };
        pageState.props.auth.can.dashboard = true;

        pageState.props.pengaturan['instansi.surel'] = null;
        render(<Error403 />);

        let helpLink = screen.getByRole('link', { name: 'Bantuan Pengelola Akses SAKIP' });
        expect(helpLink.getAttribute('href')).toContain('mailto:lldikti16@kemdikbud.go.id');
        expect(screen.getByText('lldikti16@kemdikbud.go.id')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Kembali ke Dashboard' })).toBeTruthy();

        cleanup();
        pageState.props.auth.user = null;
        pageState.props.auth.can.dashboard = false;
        pageState.props.pengaturan['instansi.surel'] = '';
        render(<Error403 />);

        helpLink = screen.getByRole('link', { name: 'Bantuan Pengelola Akses SAKIP' });
        expect(helpLink.getAttribute('href')).toContain('mailto:lldikti16@kemdikbud.go.id');
        expect(screen.getByText('lldikti16@kemdikbud.go.id')).toBeTruthy();
        expect(screen.queryByRole('link', { name: 'Kembali ke Dashboard' })).toBeNull();
        expect(screen.getByRole('button', { name: 'Kembali ke Halaman Sebelumnya' })).toBeTruthy();
    });

    it('menormalkan pesan bawaan berbahasa Inggris dan mempertahankan pesan Policy spesifik', () => {
        pageState.props.auth.user = {
            id: 'user-3',
            nama: 'Admin',
            email: 'admin@lldikti16.test',
            status: 'aktif',
            role: 'admin',
        };

        render(<Error403 message="This action is unauthorized." />);
        expect(screen.queryByText(/This action is unauthorized/i)).toBeNull();
        expect(
            screen.getByRole('heading', { level: 2, name: 'Anda tidak memiliki akses ke halaman ini.' })
        ).toBeTruthy();

        cleanup();
        render(<Error403 message="Forbidden" />);
        expect(screen.queryByText(/Forbidden/i)).toBeNull();
        expect(
            screen.getByRole('heading', { level: 2, name: 'Anda tidak memiliki akses ke halaman ini.' })
        ).toBeTruthy();

        cleanup();
        render(<Error403 status={403} message="Izin ditolak untuk modul ini." />);
        expect(screen.getByText('403')).toBeTruthy();
        expect(screen.getByRole('heading', { level: 2, name: 'Izin ditolak untuk modul ini.' })).toBeTruthy();
    });
});
