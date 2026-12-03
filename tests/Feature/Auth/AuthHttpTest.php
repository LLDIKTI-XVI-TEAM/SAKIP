<?php

namespace Tests\Feature\Auth;

use App\Actions\Auth\BootstrapSuperadmin;
use App\Actions\Auth\ProvisionKeycloakUser;
use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Models\UserPermissionGrant;
use App\Services\Auth\KeycloakIdentityProvider;
use Database\Seeders\AccessCatalogSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class AuthHttpTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['services.keycloak' => ['base_url' => 'https://sso.test', 'realms' => 'sakip', 'client_id' => 'sakip', 'client_secret' => 'secret-canary', 'redirect' => 'https://sakip.test/auth/keycloak/callback', 'post_logout_redirect' => 'https://sakip.test/auth/logged-out']]);
        $this->seed(AccessCatalogSeeder::class);
    }

    public function test_guest_login_redirects_and_password_and_demo_endpoints_are_gone(): void
    {
        $this->get('/dashboard')->assertRedirect('/login');
        $response = $this->get('/login');
        $response->assertRedirectContains('https://sso.test/realms/sakip/protocol/openid-connect/auth');
        $this->get('/auth/logged-out')->assertHeader('Referrer-Policy', 'same-origin');
        $this->assertStringNotContainsString('secret-canary', $response->headers->get('Location'));
        $this->get('/login', ['X-Inertia' => 'true', 'X-Inertia-Version' => app(HandleInertiaRequests::class)->version(Request::create('/login'))])->assertStatus(409)
            ->assertHeader('X-Inertia-Location');
        $this->post('/login', ['email' => 'x@example.test', 'password' => 'canary'])->assertStatus(405);
        $this->post('/dev/switch-role/1')->assertNotFound();
    }

    public function test_local_loopback_alias_redirects_before_creating_oidc_state(): void
    {
        // Job backend CI tidak membangun aset; pastikan test juga mencakup versi aset kosong.
        $this->app->usePublicPath(storage_path('framework/testing/no-built-assets'));
        config(['app.asset_url' => null]);
        app()->instance('env', 'local');
        config(['services.keycloak.redirect' => 'http://localhost:8000/auth/keycloak/callback']);
        $this->get('http://127.0.0.1:8000/login?redirect_uri=https://attacker.test')
            ->assertRedirect('http://localhost:8000/login')
            ->assertSessionMissing('state')->assertSessionMissing('oidc_nonce')->assertSessionMissing('code_verifier');
        $this->get('http://127.0.0.1:8000/login', ['X-Inertia' => 'true', 'X-Inertia-Version' => (string) app(HandleInertiaRequests::class)->version(Request::create('/login'))])
            ->assertStatus(409)->assertHeader('X-Inertia-Location', 'http://localhost:8000/login');
        $this->get('http://localhost:8000/login')
            ->assertRedirectContains('https://sso.test/realms/sakip/protocol/openid-connect/auth')
            ->assertSessionHas('state')->assertSessionHas('oidc_nonce')->assertSessionHas('code_verifier');
    }

    public function test_loopback_normalization_does_not_change_production_login(): void
    {
        config(['services.keycloak.redirect' => 'https://localhost/auth/keycloak/callback']);
        app()->instance('env', 'production');
        $this->get('http://127.0.0.1/login')->assertRedirectContains('https://sso.test/realms/sakip/protocol/openid-connect/auth');
    }

    public function test_first_sso_login_is_active_without_role_and_has_no_business_access(): void
    {
        $this->mock(KeycloakIdentityProvider::class)->shouldReceive('identity')->once()->andReturn(['subject' => 'pending-canary', 'nama' => 'Pengguna Uji', 'email' => 'test@example.test']);
        $this->get('/auth/keycloak/callback')->assertRedirect('/auth/pending');
        $this->assertAuthenticated();
        $this->get('/dashboard')->assertRedirect('/auth/pending');
        $this->get('/akses/peran')->assertRedirect('/auth/pending');
        $this->post('/akses/peran/00000000-0000-4000-8000-000000000000', ['role_id' => '00000000-0000-4000-8000-000000000001', 'alasan' => 'Uji', 'expected_assignment' => null])->assertForbidden();
        $response = $this->get('/auth/pending');
        $response->assertInertia(fn (Assert $page) => $page->component('Auth/Pending')->where('pendingReason', 'role')->where('auth.user.status', 'aktif')->where('auth.user.nama', 'Pengguna Uji')->where('auth.can', fn ($can) => collect($can)->every(fn ($value) => $value === false))->missing('demo_users')->missing('auth.user.keycloak_id')->missing('auth.user.password'));
        $this->assertStringNotContainsString('pending-canary', $response->getContent());
    }

    public function test_active_without_role_lands_on_pending_role_but_explicit_recovery_stays_recovered(): void
    {
        $user = User::factory()->create(['keycloak_id' => 'no-role', 'status' => 'aktif']);
        $this->mock(KeycloakIdentityProvider::class)->shouldReceive('identity')->twice()->andReturn(['subject' => 'no-role', 'nama' => 'Fixture', 'email' => 'fixture@example.test']);
        $this->get('/auth/keycloak/callback')->assertRedirect('/auth/pending');
        $this->get('/auth/pending')->assertInertia(fn (Assert $page) => $page->component('Auth/Pending')->where('pendingReason', 'role')->where('auth.user.status', 'aktif')->where('auth.can', fn ($can) => collect($can)->every(fn ($value) => $value === false)));
        $this->get('/dashboard')->assertRedirect('/auth/pending');
        $this->withSession(['auth_recovery_requested' => true])->get('/auth/keycloak/callback')->assertRedirect('/auth/recovered');
        $this->assertSame(0, $user->roles()->count());
    }

    public function test_failed_callback_does_not_leak_provider_exception_or_create_session(): void
    {
        Log::spy();
        $this->mock(KeycloakIdentityProvider::class)->shouldReceive('identity')->andThrow(new \RuntimeException('token-secret-canary'));
        $this->get('/auth/keycloak/callback?code=code-secret-canary')->assertRedirect('/auth/error')->assertHeader('Referrer-Policy', 'no-referrer');
        $this->assertGuest();
        $this->assertDatabaseCount('users', 0);
        Log::shouldHaveReceived('warning')->once()->with('Autentikasi SSO gagal.', ['category' => \RuntimeException::class]);
    }

    public function test_activation_endpoints_and_capability_are_gone(): void
    {
        $provision = app(ProvisionKeycloakUser::class);
        $admin = $provision->handle(['subject' => 'admin', 'nama' => 'Admin Uji', 'email' => 'admin@example.test']);
        app(BootstrapSuperadmin::class)->handle($admin->id, 'Operator QA', 'Inisialisasi', 'qa-runtime');
        $target = $provision->handle(['subject' => 'target', 'nama' => 'Target Uji', 'email' => 'target@example.test']);
        $this->actingAs($admin->fresh());
        $this->get('/akses/aktivasi')->assertNotFound();
        $this->post('/akses/aktivasi/'.$target->id, ['alasan' => 'Disetujui'])->assertNotFound();
        $this->get('/akses/peran')->assertInertia(fn (Assert $page) => $page->missing('auth.can.aktivasi')->missing('can.aktivasi'));
    }

    public function test_live_deactivation_blocks_existing_session(): void
    {
        $target = app(ProvisionKeycloakUser::class)->handle(['subject' => 'target', 'nama' => 'Target Uji', 'email' => 'target@example.test']);
        $target->update(['status' => 'aktif']);
        $this->actingAs($target->fresh());
        $target->refresh()->update(['status' => 'nonaktif']);
        $this->get('/pengukuran')->assertRedirect('/auth/pending');
        $this->get('/auth/pending')->assertInertia(fn (Assert $page) => $page->component('Auth/Pending')->where('pendingReason', 'inactive')->where('auth.user.status', 'nonaktif'));
    }

    public function test_failed_callback_preserves_an_existing_identity_and_clears_oidc_state(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle(['subject' => 'existing', 'nama' => 'Sesi Uji', 'email' => 'existing@example.test']);
        $this->mock(KeycloakIdentityProvider::class)->shouldReceive('identity')->andThrow(new \RuntimeException('invalid-state'));
        $this->actingAs($user)->withSession(['state' => 'old', 'code_verifier' => 'old', 'oidc_nonce' => 'old', 'oidc_started_at' => time()])
            ->get('/auth/keycloak/callback')->assertRedirect('/auth/error')->assertSessionMissing('state')->assertSessionMissing('code_verifier')->assertSessionMissing('oidc_nonce');
        $this->assertAuthenticatedAs($user);
        $this->assertDatabaseCount('users', 1);
    }

    public function test_provider_configuration_failure_still_ends_the_local_session(): void
    {
        $user = app(ProvisionKeycloakUser::class)->handle(['subject' => 'local-logout', 'nama' => 'Logout Uji', 'email' => 'local@example.test']);
        config(['services.keycloak.base_url' => '']);
        $this->actingAs($user)->withSession(['_token' => 'old-csrf-token'])->post('/logout')->assertRedirect('/auth/logged-out');
        $this->assertGuest();
        $this->assertNotSame('old-csrf-token', session()->token());
    }

    public function test_return_only_reviewer_has_the_same_menu_capability_as_the_endpoint(): void
    {
        $user = User::factory()->create(['status' => 'aktif']);
        $user->roles()->attach(Role::where('kode', 'pegawai')->value('id'), [
            'id' => Str::uuid(), 'sumber_pemberian' => 'manual', 'diberikan_oleh' => $user->id, 'created_at' => now(),
        ]);
        foreach (['pengukuran:read', 'pengukuran:kembalikan'] as $code) {
            UserPermissionGrant::create([
                'user_id' => $user->id, 'permission_id' => Permission::where('kode', $code)->sole()->id,
                'unit_id' => null, 'alasan' => 'Delegasi reviu sintetis', 'diberikan_oleh' => $user->id,
            ]);
        }
        $this->actingAs($user)->get('/verifikasi')->assertOk()->assertInertia(fn (Assert $page) => $page->where('auth.can.verifikasi', true));
    }

    /** Antrean verifikasi mengotorisasi sebelum memvalidasi `page`: tanpa izin reviu selalu 403. */
    public function test_verifikasi_otorisasi_mendahului_validasi_halaman(): void
    {
        $tanpaIzin = User::factory()->create(['status' => 'aktif']);
        $tanpaIzin->roles()->attach(Role::where('kode', 'pegawai')->value('id'), [
            'id' => Str::uuid(), 'sumber_pemberian' => 'manual', 'diberikan_oleh' => $tanpaIzin->id, 'created_at' => now(),
        ]);
        $peninjau = User::factory()->create(['status' => 'aktif']);
        $peninjau->roles()->attach(Role::where('kode', 'pegawai')->value('id'), [
            'id' => Str::uuid(), 'sumber_pemberian' => 'manual', 'diberikan_oleh' => $peninjau->id, 'created_at' => now(),
        ]);
        foreach (['pengukuran:read', 'pengukuran:kembalikan'] as $code) {
            UserPermissionGrant::create([
                'user_id' => $peninjau->id, 'permission_id' => Permission::where('kode', $code)->sole()->id,
                'unit_id' => null, 'alasan' => 'Delegasi reviu sintetis', 'diberikan_oleh' => $peninjau->id,
            ]);
        }

        $this->actingAs($tanpaIzin)->get('/verifikasi?page=0')->assertForbidden();
        $this->actingAs($peninjau)->get('/verifikasi?page=0')->assertSessionHasErrors('page');
    }

    public function test_logout_is_local_first_and_landing_does_not_restart_sso(): void
    {
        $resolved = false;
        $this->app->bind(KeycloakIdentityProvider::class, function () use (&$resolved) {
            $resolved = true;
            throw new \LogicException('Provider tidak boleh di-resolve untuk logout lokal.');
        });
        $user = app(ProvisionKeycloakUser::class)->handle(['subject' => 'logout', 'nama' => 'Logout Uji', 'email' => 'logout@example.test']);
        $oldSession = session()->getId();
        $response = $this->actingAs($user)->withSession(['state' => 'old', 'code_verifier' => 'old', 'oidc_nonce' => 'old', 'oidc_started_at' => time(), '_token' => 'old-token'])->post('/logout', [], ['X-Inertia' => 'true']);
        $response->assertRedirect('/auth/logged-out')->assertHeaderMissing('X-Inertia-Location')->assertSessionMissing('state')->assertSessionMissing('code_verifier')->assertSessionMissing('oidc_nonce')->assertSessionMissing('oidc_started_at');
        $this->assertFalse($resolved);
        $this->assertNotSame($oldSession, session()->getId());
        $this->assertNotSame('old-token', session()->token());
        $this->assertGuest();
        $this->get('/auth/logged-out')->assertInertia(fn (Assert $page) => $page->component('Auth/LoggedOut')->where('auth.user', null));
        $this->get('/dashboard')->assertRedirect('/login');
    }

    public function test_sso_logout_ends_local_session_then_redirects_without_tokens_or_client_input(): void
    {
        foreach ([false, true] as $inertia) {
            $user = User::factory()->create();
            $response = $this->actingAs($user)->post('/logout/sso', ['redirect_uri' => 'https://attacker.test'], $inertia ? ['X-Inertia' => 'true'] : []);
            $this->assertGuest();
            $response->assertStatus($inertia ? 409 : 302);
            $url = $response->headers->get($inertia ? 'X-Inertia-Location' : 'Location');
            $this->assertStringStartsWith('https://sso.test/realms/sakip/protocol/openid-connect/logout?', $url);
            parse_str(parse_url($url, PHP_URL_QUERY), $query);
            $this->assertSame(['post_logout_redirect_uri' => 'https://sakip.test/auth/logged-out', 'client_id' => 'sakip'], $query);
        }
    }

    public function test_logout_get_is_rejected_and_sso_failure_remains_local_with_safe_warning(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->get('/logout')->assertStatus(405);
        $this->get('/logout/sso')->assertStatus(405);
        $this->assertAuthenticatedAs($user);
        config(['services.keycloak.post_logout_redirect' => 'https://attacker.test/auth/logged-out']);
        $this->post('/logout/sso')->assertRedirect('/auth/logged-out');
        $this->assertGuest();
        $this->assertSame('sso_unavailable', session('inertia.flash_data.logoutNotice'));
        $this->post('/logout')->assertRedirect('/auth/logged-out');
    }

    public function test_recovery_login_is_explicit_and_normal_login_clears_stale_marker(): void
    {
        $this->withSession(['auth_recovery_requested' => true, 'auth_recovery_retry' => true])
            ->get('/login?recovery=true&return_to=https://attacker.test')->assertRedirect()
            ->assertSessionMissing('auth_recovery_requested')->assertSessionMissing('auth_recovery_retry');
        $this->get('/login?recovery=1&outcome=saved&target=secret')->assertRedirect()->assertSessionHas('auth_recovery_requested', true);
        $this->get('/login')->assertRedirect()->assertSessionMissing('auth_recovery_requested');
    }

    public function test_recovery_callback_is_one_shot_and_does_not_require_dashboard_permission(): void
    {
        $user = User::factory()->create(['keycloak_id' => 'recovery-qa', 'status' => 'aktif']);
        $this->mock(KeycloakIdentityProvider::class)->shouldReceive('identity')->twice()
            ->andReturn(['subject' => 'recovery-qa', 'nama' => 'Recovery QA', 'email' => 'qa@example.test']);
        $this->withSession(['auth_recovery_requested' => true])->get('/auth/keycloak/callback')
            ->assertRedirect('/auth/recovered')->assertSessionMissing('auth_recovery_requested');
        $this->get('/auth/recovered')->assertOk()->assertInertia(fn (Assert $page) => $page->component('Auth/Recovered')->where('auth.can.dashboard', false));
        $this->get('/dashboard')->assertRedirect('/auth/pending');
        $this->get('/auth/keycloak/callback')->assertRedirect('/auth/pending');
        $this->assertAuthenticatedAs($user);
    }

    public function test_failed_recovery_only_leaves_one_read_presentation_and_normal_login_cleans_it(): void
    {
        $provider = $this->mock(KeycloakIdentityProvider::class);
        $provider->shouldReceive('identity')->andThrow(new \RuntimeException('safe-test'));
        $provider->shouldReceive('redirect')->andReturn(redirect('https://sso.test/login'));
        $this->withSession(['auth_recovery_requested' => true])->get('/auth/keycloak/callback')
            ->assertRedirect('/auth/error')->assertSessionMissing('auth_recovery_requested')->assertSessionHas('auth_recovery_retry', true);
        $this->get('/auth/error')->assertInertia(fn (Assert $page) => $page->where('recoveryRetry', true))->assertSessionMissing('auth_recovery_retry');
        $this->get('/auth/error')->assertInertia(fn (Assert $page) => $page->where('recoveryRetry', false));
        $this->withSession(['auth_recovery_retry' => true])->get('/login')->assertSessionMissing('auth_recovery_retry')->assertSessionMissing('auth_recovery_requested');
        $this->get('/login?recovery=1')->assertSessionHas('auth_recovery_requested', true);
    }

    public function test_provider_start_failure_and_inactive_recovery_do_not_leave_authoritative_marker(): void
    {
        $provider = $this->mock(KeycloakIdentityProvider::class);
        $provider->shouldReceive('redirect')->once()->andThrow(new \RuntimeException('start-test'));
        $this->get('/login?recovery=1')->assertRedirect('/auth/error')->assertSessionMissing('auth_recovery_requested')->assertSessionHas('auth_recovery_retry', true);
        // Akun SSO baru langsung aktif; pemulihan tidak aktif hanya terjadi pada akun yang dinonaktifkan.
        User::factory()->create(['keycloak_id' => 'pending-recovery', 'status' => 'nonaktif']);
        $provider->shouldReceive('identity')->once()->andReturn(['subject' => 'pending-recovery', 'nama' => 'QA', 'email' => 'qa@example.test']);
        $this->withSession(['auth_recovery_requested' => true])->get('/auth/keycloak/callback')->assertRedirect('/auth/pending')->assertSessionMissing('auth_recovery_requested');
        $this->assertSame('no_replay', session('inertia.flash_data.authRecoveryNotice'));
        $this->get('/auth/recovered')->assertRedirect('/auth/pending');
    }

    public function test_canonical_recovery_carries_only_literal_flag_and_logout_clears_it(): void
    {
        app()->instance('env', 'local');
        config(['services.keycloak.redirect' => 'http://localhost:8197/auth/keycloak/callback']);
        $this->withSession(['auth_recovery_requested' => true])->get('http://127.0.0.1:8197/login?recovery=1&return_to=https://attacker.test')
            ->assertRedirect('http://localhost:8197/login?recovery=1')->assertSessionMissing('auth_recovery_requested');
        app()->instance('env', 'testing');
        $this->withSession(['auth_recovery_requested' => true, 'auth_recovery_retry' => true])->post('/logout')
            ->assertSessionMissing('auth_recovery_requested')->assertSessionMissing('auth_recovery_retry');
    }

    public function test_failed_attempt_then_explicit_retry_consumes_new_marker_for_new_identity(): void
    {
        $other = User::factory()->create(['keycloak_id' => 'other-recovery-qa', 'status' => 'aktif']);
        $calls = 0;
        $provider = $this->mock(KeycloakIdentityProvider::class);
        $provider->shouldReceive('redirect')->andReturn(redirect('https://sso.test/login'));
        $provider->shouldReceive('identity')->andReturnUsing(function () use (&$calls) {
            if ($calls++ === 0) {
                throw new \RuntimeException('qa failure');
            }

            return ['subject' => 'other-recovery-qa', 'nama' => 'Other QA', 'email' => 'other@example.test'];
        });
        $this->withSession(['auth_recovery_requested' => true])->get('/auth/keycloak/callback')->assertRedirect('/auth/error');
        $this->get('/auth/error')->assertInertia(fn (Assert $page) => $page->where('recoveryRetry', true));
        $this->get('/login?recovery=1')->assertSessionHas('auth_recovery_requested', true);
        $this->get('/auth/keycloak/callback')->assertRedirect('/auth/recovered')->assertSessionMissing('auth_recovery_requested');
        $this->assertAuthenticatedAs($other);
        $this->get('/login')->assertSessionMissing('auth_recovery_requested');
        $this->get('/auth/keycloak/callback')->assertRedirect('/auth/pending');
    }
}
