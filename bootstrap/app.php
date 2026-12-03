<?php

use App\Http\Middleware\AuthenticateWithRejectionMarker;
use App\Http\Middleware\EnsureUserIsActive;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\ProtectSessionResponses;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Session\TokenMismatchException;
use Inertia\Inertia;
use Symfony\Component\HttpKernel\Exception\HttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(web: __DIR__.'/../routes/web.php', commands: __DIR__.'/../routes/console.php', health: '/up')
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->web(append: [ProtectSessionResponses::class, HandleInertiaRequests::class]);
        $middleware->alias(['auth' => AuthenticateWithRejectionMarker::class, 'active' => EnsureUserIsActive::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Exception autentikasi/otorisasi melewati header middleware; Back tidak boleh memakai respons lama.
        $exceptions->respond(function ($response, Throwable $exception) {
            if ($exception instanceof AuthenticationException || $response->getStatusCode() === 403) {
                $response->headers->set('Cache-Control', 'no-store, private');
            }

            return $response;
        });
        $recovery = static function (Request $request, int $status, string $reason, bool $rejected) {
            return response()->json([
                'message' => $status === 401 ? 'Autentikasi diperlukan.' : 'Verifikasi keamanan permintaan gagal.',
                'recovery' => [
                    'reason' => $reason,
                    'rejected' => $rejected ? [
                        'method' => $request->method(),
                        'path' => $request->getPathInfo(),
                        'before_action' => true,
                    ] : null,
                ],
            ], $status, ['Cache-Control' => 'no-store, private']);
        };
        $exceptions->render(function (AuthenticationException $exception, Request $request) use ($recovery) {
            if ($request->header('X-Inertia')) {
                return $recovery($request, 401, 'authentication_required', $request->attributes->get(AuthenticateWithRejectionMarker::REJECTED) === true);
            }
        });
        $exceptions->render(function (HttpException $exception, Request $request) use ($recovery) {
            // TokenMismatch berasal dari middleware web sebelum Action; abort(419) tidak memiliki provenance ini.
            if ($request->header('X-Inertia') && $exception->getStatusCode() === 419
                && $exception->getPrevious() instanceof TokenMismatchException) {
                return $recovery($request, 419, 'csrf_mismatch', true);
            }

            if ($exception->getStatusCode() === 403) {
                $rawMessage = trim($exception->getMessage());
                $isDefaultOrEmpty = $rawMessage === ''
                    || in_array(rtrim(strtolower($rawMessage), '.'), [
                        'this action is unauthorized',
                        'forbidden',
                        'access denied',
                    ], true);

                $isApiOrJson = $request->is('api/*') || $request->expectsJson();
                $isSafeMethod = $request->isMethodSafe();

                $normalizedMessage = match (true) {
                    ! $isDefaultOrEmpty => $rawMessage,
                    $isSafeMethod && ! $isApiOrJson => 'Anda tidak memiliki akses ke halaman ini.',
                    default => 'Akses ditolak.',
                };

                if ($isApiOrJson) {
                    return response()->json([
                        'message' => $normalizedMessage,
                    ], 403, ['Cache-Control' => 'no-store, private']);
                }

                if ($request->header('X-Inertia') && in_array(strtoupper($request->method()), ['POST', 'PUT', 'PATCH', 'DELETE'], true)) {
                    return response()->json([
                        'message' => $normalizedMessage,
                    ], 403, ['Cache-Control' => 'no-store, private']);
                }

                if ($isSafeMethod) {
                    $response = Inertia::render('Errors/403', [
                        'status' => 403,
                        'message' => $normalizedMessage,
                    ])->toResponse($request)->setStatusCode(403);
                    $response->headers->set('Cache-Control', 'no-store, private');

                    return $response;
                }
            }
        });
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => $request->is('api/*') || $request->expectsJson());
        $exceptions->dontFlash(['password', 'password_confirmation', 'current_password', 'code', 'state', 'id_token', 'access_token', 'refresh_token', 'client_secret']);
    })->create();
