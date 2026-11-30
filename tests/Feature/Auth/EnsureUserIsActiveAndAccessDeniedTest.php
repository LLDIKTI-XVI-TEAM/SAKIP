<?php

namespace Tests\Feature\Auth;

use App\Actions\Auth\ProvisionKeycloakUser;
use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Pengaturan;
use App\Models\Renstra;
use App\Models\Role;
use App\Models\Unit;
use App\Models\User;
use Database\Seeders\AccessCatalogSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class EnsureUserIsActiveAndAccessDeniedTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(AccessCatalogSeeder::class);
    }

    protected function assignRole(User $user, string $kode): void
    {
        $role = Role::where('kode', $kode)->firstOrFail();
        $user->roles()->attach($role->id, [
            'id' => (string) Str::uuid(),
            'sumber_pemberian' => 'manual',
            'diberikan_oleh' => $user->id,
            'created_at' => now(),
        ]);
    }

    public function test_active_user_without_role_is_redirected_to_auth_pending_on_get_requests(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-no-role',
            'nama' => 'Tanpa Peran',
            'email' => 'no-role@example.test',
        ]);

        $this->assertSame('aktif', $user->status);
        $this->assertSame(0, $user->roles()->count());

        foreach (['/dashboard', '/regulasi', '/pengukuran', '/notifikasi', '/akses/peran'] as $path) {
            $this->actingAs($user)->get($path)->assertRedirect(route('auth.pending'));
        }
    }

    public function test_active_user_with_inactive_role_is_redirected_to_auth_pending(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-inactive-role',
            'nama' => 'Peran Nonaktif',
            'email' => 'inactive-role@example.test',
        ]);
        $this->assignRole($user, 'pegawai');
        Role::where('kode', 'pegawai')->update(['aktif' => false]);

        $this->actingAs($user)->get('/dashboard')->assertRedirect(route('auth.pending'));
        $this->actingAs($user)->get('/auth/pending')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Auth/Pending')
            ->where('pendingReason', 'role')
        );
    }

    public function test_active_user_without_role_returns_403_on_json_get_and_non_safe_requests(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-no-role-post',
            'nama' => 'Tanpa Peran Post',
            'email' => 'no-role-post@example.test',
        ]);

        $this->actingAs($user)->getJson('/penanggung-jawab/opsi/pengguna?q=Calon')
            ->assertStatus(403)
            ->assertJson(['message' => 'Akses ditolak.']);

        $response = $this->actingAs($user)->post('/periode', [
            'tahun_mulai' => 2025,
            'tahun_selesai' => 2029,
        ], ['X-Inertia' => 'true']);

        $response->assertStatus(403);
        $response->assertJson([
            'message' => 'Akses ditolak.',
        ]);
    }

    public function test_active_user_without_role_can_logout(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-no-role-logout',
            'nama' => 'Tanpa Peran Logout',
            'email' => 'no-role-logout@example.test',
        ]);

        $this->actingAs($user)->post('/logout')->assertRedirect('/auth/logged-out');
        $this->assertGuest();
    }

    public function test_active_user_without_role_can_access_auth_pending_and_auth_recovered(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-pending-access',
            'nama' => 'Akses Pending',
            'email' => 'pending-access@example.test',
        ]);

        $responsePending = $this->actingAs($user)->get('/auth/pending');
        $responsePending->assertOk();
        $responsePending->assertInertia(fn (Assert $page) => $page
            ->component('Auth/Pending')
            ->where('pendingReason', 'role')
        );

        $responseRecovered = $this->actingAs($user)->get('/auth/recovered');
        $responseRecovered->assertOk();
        $responseRecovered->assertInertia(fn (Assert $page) => $page
            ->component('Auth/Recovered')
        );
    }

    public function test_active_user_with_active_role_can_access_dashboard(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'active-with-role',
            'nama' => 'Pengguna Berperan',
            'email' => 'with-role@example.test',
        ]);

        $this->assignRole($user, 'pegawai');

        $response = $this->actingAs($user)->get('/dashboard');
        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page->component('Dashboard/Index'));
    }

    public function test_inactive_user_is_redirected_to_auth_pending_on_get(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'inactive-user',
            'nama' => 'Akun Nonaktif',
            'email' => 'inactive@example.test',
        ]);
        $user->update(['status' => 'nonaktif']);

        $response = $this->actingAs($user)->get('/dashboard');
        $response->assertRedirect(route('auth.pending'));

        $pendingResponse = $this->actingAs($user)->get('/auth/pending');
        $pendingResponse->assertOk();
        $pendingResponse->assertInertia(fn (Assert $page) => $page
            ->component('Auth/Pending')
            ->where('pendingReason', 'inactive')
        );
    }

    public function test_inactive_user_with_inertia_non_safe_request_aborts_403(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'inactive-mutation',
            'nama' => 'Mutasi Nonaktif',
            'email' => 'inactive-mutation@example.test',
        ]);
        $user->update(['status' => 'nonaktif']);

        $response = $this->actingAs($user)->post('/periode', [], ['X-Inertia' => 'true']);
        $response->assertStatus(403);
        $response->assertJson([
            'message' => 'Akun tidak aktif. Periksa status akun sebelum melanjutkan.',
        ]);
    }

    public function test_forbidden_get_request_renders_403_page_with_indonesian_message(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-unauthorized',
            'nama' => 'Pegawai Biasa',
            'email' => 'pegawai@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        // Pegawai tidak memiliki akses ke manajemen deny
        $response = $this->actingAs($user)->get('/akses/deny');

        $response->assertStatus(403);
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Errors/403')
            ->where('status', 403)
            ->where('message', 'Anda tidak memiliki akses ke halaman ini.')
        );
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
    }

    public function test_default_english_authorization_and_abort_messages_are_normalized_on_get_403(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-english-403',
            'nama' => 'Pegawai Normalisasi',
            'email' => 'pegawai-en@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        // PeriodePolicy::viewAny memakai Response::deny() yang melempar AuthorizationException("This action is unauthorized.")
        $periodeResponse = $this->actingAs($user)->get('/periode');
        $periodeResponse->assertStatus(403);
        $periodeResponse->assertInertia(fn (Assert $page) => $page
            ->component('Errors/403')
            ->where('status', 403)
            ->where('message', 'Anda tidak memiliki akses ke halaman ini.')
        );
        $periodeResponse->assertDontSee('This action is unauthorized');

        Route::middleware('web')->get('/_test/forbidden-english', fn () => abort(403, 'Forbidden'));
        $abortResponse = $this->actingAs($user)->get('/_test/forbidden-english');
        $abortResponse->assertStatus(403);
        $abortResponse->assertInertia(fn (Assert $page) => $page
            ->component('Errors/403')
            ->where('status', 403)
            ->where('message', 'Anda tidak memiliki akses ke halaman ini.')
        );
        $abortResponse->assertDontSee('Forbidden');
    }

    public function test_specific_policy_message_is_preserved_on_get_403(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-specific-get-403',
            'nama' => 'Pegawai Specific GET',
            'email' => 'pegawai-spec-get@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        $renstra = Renstra::create([
            'kode' => 'RENSTRA-403',
            'nama' => 'Renstra Uji 403',
            'tahun_mulai' => 2025,
            'tahun_selesai' => 2029,
            'status' => Renstra::STATUS_DRAFT,
            'created_by' => $user->id,
        ]);

        $response = $this->actingAs($user)->get("/renstra/{$renstra->id}/edit");
        $response->assertStatus(403);
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Errors/403')
            ->where('status', 403)
            ->where('message', 'Anda tidak memiliki izin yang efektif untuk melakukan tindakan ini.')
        );
    }

    public function test_inertia_get_visit_to_forbidden_page_returns_inertia_403_with_no_store_header(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-inertia-get-403',
            'nama' => 'Pegawai Inertia GET',
            'email' => 'pegawai-inertia-get@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        $version = (string) app(HandleInertiaRequests::class)->version(Request::create('/akses/deny'));
        $response = $this->actingAs($user)->get('/akses/deny', [
            'X-Inertia' => 'true',
            'X-Inertia-Version' => $version,
        ]);

        $response->assertStatus(403);
        $response->assertHeader('X-Inertia', 'true');
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
        $response->assertJsonPath('component', 'Errors/403');
        $response->assertJsonPath('props.status', 403);
        $response->assertJsonPath('props.message', 'Anda tidak memiliki akses ke halaman ini.');
    }

    public function test_forbidden_non_get_inertia_request_returns_json_403_with_indonesian_message(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-unauthorized-post',
            'nama' => 'Pegawai Coba Post',
            'email' => 'pegawai-post@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        // Pegawai tidak memiliki hak simpan periode
        $response = $this->actingAs($user)->post('/periode', [
            'tahun_mulai' => 2025,
            'tahun_selesai' => 2029,
        ], ['X-Inertia' => 'true']);

        $response->assertStatus(403);
        $response->assertJson([
            'message' => 'Akses ditolak.',
        ]);
    }

    public function test_forbidden_inertia_mutation_preserves_specific_policy_message(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-specific-delete-403',
            'nama' => 'Pegawai Specific Delete',
            'email' => 'pegawai-spec-del@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        $unit = Unit::create(['nama' => 'Unit Uji 403', 'created_by' => $user->id]);

        $response = $this->actingAs($user)->delete("/unit/{$unit->id}", [
            'alasan' => 'Percobaan hapus unit tanpa hak superadmin.',
        ], ['X-Inertia' => 'true']);

        $response->assertStatus(403);
        $response->assertJson([
            'message' => 'Hanya peran Superadmin yang berwenang menghapus unit organisasi.',
        ]);
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
    }

    public function test_forbidden_api_request_returns_json_403_with_indonesian_message(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle([
            'subject' => 'pegawai-unauthorized-api',
            'nama' => 'Pegawai Coba API',
            'email' => 'pegawai-api@example.test',
        ]);
        $this->assignRole($user, 'pegawai');

        // Pegawai tidak berhak membaca opsi pengguna penanggung jawab
        $response = $this->actingAs($user)->getJson('/penanggung-jawab/opsi/pengguna?q=Calon');

        $response->assertStatus(403);
        $response->assertJson([
            'message' => 'Akses ditolak.',
        ]);
    }

    public function test_blade_fallback_403_view_renders_correctly(): void
    {
        $viewDefault = view('errors.403', [
            'exception' => new HttpException(403, 'This action is unauthorized.'),
        ])->render();

        $this->assertStringContainsString('403 - Akses Ditolak', $viewDefault);
        $this->assertStringContainsString('Anda tidak memiliki akses ke halaman ini.', $viewDefault);
        $this->assertStringContainsString(route('dashboard'), $viewDefault);
        $this->assertStringContainsString('Bantuan Pengelola Akses SAKIP', $viewDefault);
        $this->assertStringContainsString('border-danger/30 bg-danger/10', $viewDefault);
        $this->assertStringContainsString('text-danger-dark', $viewDefault);
        $this->assertStringNotContainsString('bg-amber-50', $viewDefault);
        $this->assertStringNotContainsString('This action is unauthorized', $viewDefault);

        $customMessage = 'Hak akses khusus diperlukan untuk tindakan ini.';
        $viewCustom = view('errors.403', [
            'exception' => new HttpException(403, $customMessage),
        ])->render();

        $this->assertStringContainsString('403 - Akses Ditolak', $viewCustom);
        $this->assertStringContainsString($customMessage, $viewCustom);

        foreach ([null, '', '   '] as $emptyEmail) {
            Pengaturan::updateOrCreate(
                ['kunci' => 'instansi.surel'],
                ['nilai' => $emptyEmail, 'tipe' => 'string', 'grup' => 'instansi']
            );
            Cache::flush();

            $viewFallbackEmail = view('errors.403', [
                'exception' => new HttpException(403, 'This action is unauthorized.'),
            ])->render();

            $this->assertStringContainsString('mailto:lldikti16@kemdikbud.go.id?subject=Bantuan%20Akses%20SAKIP', $viewFallbackEmail);
            $this->assertStringNotContainsString('mailto:?subject=', $viewFallbackEmail);
        }
    }
}
