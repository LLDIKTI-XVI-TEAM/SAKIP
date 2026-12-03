<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" class="h-full bg-page">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    {{-- Tema gelap dipasang sebelum CSS dimuat agar tidak berkedip --}}
    <script>try { if (localStorage.getItem('sakip-tema') === 'gelap') document.documentElement.dataset.tema = 'gelap'; } catch (e) {}</script>
    <title>403 - Akses Ditolak | {{ app(\App\Services\Pengaturan\PengaturanService::class)->get('aplikasi.nama', config('app.name', 'SAKIP LLDIKTI XVI')) }}</title>
    <meta name="app-name" content="{{ app(\App\Services\Pengaturan\PengaturanService::class)->get('aplikasi.nama', config('app.name', 'SAKIP LLDIKTI XVI')) }}">
    <link rel="icon" type="image/png" sizes="150x150" href="/img/dikti16-favicon-blue-150x150.png">

    <!-- Google Fonts Poppins -->
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap" rel="stylesheet">

    <!-- Styles -->
    @vite(['resources/css/app.css'])
</head>
<body class="h-full bg-page font-sans text-ink antialiased">
    @php
        $rawMessage = trim(($exception ?? null)?->getMessage() ?? '');
        $isDefaultOrEmpty = $rawMessage === ''
            || in_array(rtrim(strtolower($rawMessage), '.'), [
                'this action is unauthorized',
                'forbidden',
                'access denied',
            ], true);
        $displayMessage = $isDefaultOrEmpty ? 'Anda tidak memiliki akses ke halaman ini.' : $rawMessage;
        $rawSurel = app(\App\Services\Pengaturan\PengaturanService::class)->get('instansi.surel', 'lldikti16@kemdikbud.go.id');
        $surelBantuan = is_string($rawSurel) && trim($rawSurel) !== '' ? trim($rawSurel) : 'lldikti16@kemdikbud.go.id';
    @endphp

    <main class="flex min-h-screen items-center justify-center p-4 sm:p-8">
        <div class="w-full max-w-lg">
            <header class="mb-6 text-center">
                <img src="/img/dikti16-favicon-blue-150x150.png" width="64" height="64" alt="Logo LLDIKTI XVI" class="mx-auto mb-4 h-16 w-16 object-contain">
                <p class="text-xl font-bold text-primary">{{ app(\App\Services\Pengaturan\PengaturanService::class)->get('aplikasi.nama', config('app.name', 'SAKIP LLDIKTI XVI')) }}</p>
                <p class="mt-2 text-sm text-muted">Sistem Akuntabilitas Kinerja Instansi Pemerintah</p>
            </header>
            <section class="rounded-xl border border-border bg-surface p-6 shadow-sm sm:p-8" aria-labelledby="error-title">
                <div class="mb-4 inline-flex items-center rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1 text-xs font-semibold text-danger-dark">
                    HTTP 403
                </div>
                <h1 id="error-title" class="text-xl font-semibold text-ink">403 - Akses Ditolak</h1>
                <p class="mb-6 mt-3 text-sm leading-relaxed text-muted" role="alert">
                    {{ $displayMessage }}
                </p>
                <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <a href="{{ route('dashboard') }}" class="inline-flex justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-on-primary hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 shadow-xs">
                        Kembali ke Dashboard
                    </a>
                    <a href="mailto:{{ $surelBantuan }}?subject=Bantuan%20Akses%20SAKIP" class="inline-flex justify-center rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-soft focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 shadow-xs">
                        Bantuan Pengelola Akses SAKIP
                    </a>
                </div>
            </section>
        </div>
    </main>
</body>
</html>
