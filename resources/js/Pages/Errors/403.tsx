import { Head, Link, usePage } from '@inertiajs/react';
import { ShieldAlert } from 'lucide-react';
import { AuthenticatedLayout } from '@/Layouts/AuthenticatedLayout';
import AuthShell from '@/Pages/Auth/AuthShell';
import type { SharedPageProps } from '@/types/auth';

export interface Error403Props {
    status?: number;
    message?: string;
}

const DEFAULT_FORBIDDEN_MESSAGE = 'Anda tidak memiliki akses ke halaman ini.';
const DEFAULT_SUPPORT_EMAIL = 'lldikti16@kemdikbud.go.id';

const ENGLISH_DEFAULT_MESSAGES = new Set([
    'this action is unauthorized',
    'forbidden',
    'access denied',
]);

function normalizeForbiddenMessage(message?: string): string {
    const trimmed = typeof message === 'string' ? message.trim() : '';
    if (trimmed === '') {
        return DEFAULT_FORBIDDEN_MESSAGE;
    }

    const normalized = trimmed.replace(/\.+$/, '').toLowerCase();
    return ENGLISH_DEFAULT_MESSAGES.has(normalized)
        ? DEFAULT_FORBIDDEN_MESSAGE
        : trimmed;
}

function resolveSupportEmail(rawEmail: unknown): string {
    if (typeof rawEmail !== 'string') {
        return DEFAULT_SUPPORT_EMAIL;
    }

    const trimmed = rawEmail.trim();
    return trimmed !== '' ? trimmed : DEFAULT_SUPPORT_EMAIL;
}

export default function Error403({ status = 403, message }: Error403Props) {
    const { props } = usePage<SharedPageProps>();
    const isAuthenticated = Boolean(props?.auth?.user);
    const canDashboard = isAuthenticated && Boolean(props?.auth?.can?.dashboard);
    const contactEmail = resolveSupportEmail(props?.pengaturan?.['instansi.surel']);
    const displayMessage = normalizeForbiddenMessage(message);

    const content = (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-danger/10">
                    <ShieldAlert className="h-6 w-6 text-danger-dark" aria-hidden="true" />
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1 text-xs font-semibold text-danger-dark">
                    <span>{status}</span>
                    <span aria-hidden="true">•</span>
                    <span>Akses Ditolak</span>
                </span>
            </div>

            <div>
                <h2
                    id="error-403-heading"
                    className="text-lg font-semibold leading-snug text-ink sm:text-xl break-words"
                >
                    {displayMessage}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                    Halaman ini memerlukan izin akses khusus. Jika Anda membutuhkan akses ke menu ini, hubungi administrator atau pengelola akses SAKIP.
                </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                {canDashboard && (
                    <Link
                        href="/dashboard"
                        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary shadow-xs transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                    >
                        Kembali ke Dashboard
                    </Link>
                )}
                <button
                    type="button"
                    onClick={() => {
                        if (typeof window !== 'undefined') {
                            window.history.back();
                        }
                    }}
                    className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-4 py-2.5 text-sm font-semibold shadow-xs transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 ${
                        canDashboard
                            ? 'border border-border bg-surface text-ink hover:bg-soft'
                            : 'bg-primary text-on-primary hover:bg-primary/90'
                    }`}
                >
                    Kembali ke Halaman Sebelumnya
                </button>
            </div>

            <div className="border-t border-border pt-4 text-xs text-muted">
                <p className="font-medium text-ink">Butuh bantuan akses?</p>
                <p className="mt-1 leading-relaxed">
                    Silakan hubungi administrator sistem atau pengelola akses SAKIP di unit kerja Anda untuk konfirmasi atau pengajuan hak akses.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <a
                        href={`mailto:${contactEmail}?subject=Bantuan%20Akses%20SAKIP`}
                        className="inline-flex min-h-11 items-center rounded-md font-semibold text-primary underline underline-offset-2 hover:text-primary/80 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
                    >
                        Bantuan Pengelola Akses SAKIP
                    </a>
                    <span aria-hidden="true" className="text-border">•</span>
                    <span className="select-all break-all text-muted">{contactEmail}</span>
                </div>
            </div>
        </div>
    );

    if (isAuthenticated) {
        return (
            <AuthenticatedLayout
                title="Akses Ditolak"
                breadcrumbs={[{ label: 'Akses Ditolak' }]}
            >
                <Head title="Akses Ditolak" />
                <section
                    aria-labelledby="error-403-heading"
                    className="mx-auto max-w-xl rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-8"
                >
                    {content}
                </section>
            </AuthenticatedLayout>
        );
    }

    return (
        <AuthShell title="Akses Ditolak">
            <div className="mt-4">
                {content}
            </div>
        </AuthShell>
    );
}
