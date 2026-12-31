import { Injectable, Injector } from '@angular/core';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Observable, of, throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { APP_VERSION } from '../services/app-version';
import { Auth } from '../services/auth';
import { TokenStore } from '../services/token-store';

/** The origin of our own API. Third-party services (for example the pincode lookup) never get our token. */
const API_ORIGIN = (() => {
  try {
    return new URL(environment.apiUrl).origin;
  } catch {
    return '';
  }
})();

/** Renew the access token when it has less than this long to live, so a request is not sent with one about to expire. */
const RENEW_BEFORE_EXPIRY_SECONDS = 30;

/**
 * Sends the access token and the app version to our API, and keeps the login alive:
 * - the access token (kept in memory) is renewed with the refresh token shortly before it expires, or when the server
 *   answers 401, and the request is then sent again once;
 * - many requests that need a renewal at the same time share one renewal (see Auth.refreshAccessToken);
 * - when the renewal is refused the login is over and the app goes to the login page.
 */
@Injectable()
export class AuthInterceptor implements HttpInterceptor {
  // Looked up when needed: Auth uses HttpClient, which uses this interceptor.
  constructor(private injector: Injector, private tokens: TokenStore) {}

  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (!API_ORIGIN || !this.isOurApi(req.url)) {
      return next.handle(req);
    }

    const headers: Record<string, string> = { 'X-App-Version': APP_VERSION };
    if (this.tokens.isNative) {
      headers['X-Client-Type'] = 'native';
    }

    const path = new URL(req.url, window.location.origin).pathname;
    if (path.includes('/api/auth/')) {
      return this.handleAuthCall(req, next, headers, path);
    }

    const auth = this.injector.get(Auth);
    if (!auth.hasTokenSession()) {
      // Distributors have no login token. Pages that add their own Authorization header keep it.
      return next.handle(req.clone({ setHeaders: headers }));
    }

    const token$ = this.tokens.expiresWithin(RENEW_BEFORE_EXPIRY_SECONDS)
      ? auth.refreshAccessToken()
      : of(this.tokens.token as string);

    return token$.pipe(
      switchMap((token) =>
        this.send(req, next, headers, token).pipe(
          catchError((error: unknown) => {
            if (!this.isUnauthorized(error)) {
              return throwError(() => error);
            }
            // Someone else may already have renewed the token since this request was sent.
            const current = this.tokens.token;
            const renewed$ = current && current !== token ? of(current) : auth.refreshAccessToken();
            return renewed$.pipe(
              switchMap((fresh) => this.send(req, next, headers, fresh)),
              catchError((retryError: unknown) => throwError(() => retryError))
            );
          })
        )
      )
    );
  }

  /** Sign-in, renewal and sign-out: they carry the cookie, and are never renewed or retried themselves. */
  private handleAuthCall(
    req: HttpRequest<unknown>, next: HttpHandler, headers: Record<string, string>, path: string
  ): Observable<HttpEvent<unknown>> {
    const usesCookie = /\/auth\/(refresh|logout)$/.test(path);
    if (usesCookie) {
      // The server accepts the cookie only from calls that carry this header.
      headers['X-Requested-With'] = 'ims-web';
    }
    const token = this.tokens.token;
    if (token && !/\/auth\/(login|refresh)/.test(path) && !req.headers.has('Authorization')) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return next.handle(req.clone({ setHeaders: headers, withCredentials: true }));
  }

  private send(
    req: HttpRequest<unknown>, next: HttpHandler, headers: Record<string, string>, token: string
  ): Observable<HttpEvent<unknown>> {
    return next.handle(req.clone({ setHeaders: { ...headers, Authorization: `Bearer ${token}` } }));
  }

  private isUnauthorized(error: unknown): boolean {
    return error instanceof HttpErrorResponse && error.status === 401;
  }

  private isOurApi(url: string): boolean {
    try {
      return new URL(url, window.location.origin).origin === API_ORIGIN;
    } catch {
      return false;
    }
  }
}
