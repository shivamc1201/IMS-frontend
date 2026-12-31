import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Platform } from '@ionic/angular';

import { environment } from '../../environments/environment';
import { Auth } from '../services/auth';
import { TokenStore } from '../services/token-store';
import { AuthInterceptor } from './auth.interceptor';

describe('AuthInterceptor and token refresh', () => {
  const api = environment.apiUrl;
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let auth: Auth;
  let tokens: TokenStore;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: Platform, useValue: { is: () => false } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(Auth);
    tokens = TestBed.inject(TokenStore);
  });

  afterEach(() => {
    ctrl.verify();
    localStorage.clear();
  });

  /** A staff login whose access token is still good. */
  function signedIn(expiresIn = 600): void {
    localStorage.setItem('auth_session', 'token');
    localStorage.setItem('auth_username', 'asha');
    tokens.setAccessToken('access-1', expiresIn);
  }

  /** What a page leaves behind after a reload: signed in, but nothing in memory. */
  function afterReload(): void {
    localStorage.setItem('auth_session', 'token');
    localStorage.setItem('auth_username', 'asha');
    tokens.clearAccessToken();
  }

  const refreshReply = (token: string) => ({ token, expiresIn: 600, type: 'Bearer' });

  it('sends the access token from memory, and the token is not in localStorage', () => {
    signedIn();

    http.get(`${api}/orders`).subscribe();

    const request = ctrl.expectOne(`${api}/orders`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer access-1');
    expect(request.request.headers.get('X-App-Version')).toBeTruthy();
    expect(Object.values(localStorage).some((v) => String(v).includes('access-1'))).toBeFalse();
    request.flush({});
  });

  it('does not renew a very short token on every call', () => {
    signedIn(20); // the window is capped at a third of its life
    http.get(`${api}/orders`).subscribe();
    ctrl.expectOne(`${api}/orders`).flush({});
  });

  it('never sends our token to another site', () => {
    signedIn();

    http.get('https://api.postalpincode.in/pincode/110001').subscribe();

    const request = ctrl.expectOne('https://api.postalpincode.in/pincode/110001');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({});
  });

  it('renews a token about to expire before sending the request', () => {
    signedIn(600);
    const later = Date.now() + 580_000; // 20 seconds of a 10-minute token left
    spyOn(Date, 'now').and.returnValue(later);
    let result: unknown;

    http.get(`${api}/orders`).subscribe((r) => (result = r));

    const refresh = ctrl.expectOne(`${api}/auth/refresh`);
    expect(refresh.request.method).toBe('POST');
    expect(refresh.request.withCredentials).toBeTrue();
    expect(refresh.request.headers.get('X-Requested-With')).toBe('ims-web');
    expect(refresh.request.headers.has('Authorization')).toBeFalse();
    refresh.flush(refreshReply('access-2'));

    const orders = ctrl.expectOne(`${api}/orders`);
    expect(orders.request.headers.get('Authorization')).toBe('Bearer access-2');
    orders.flush({ ok: true });
    expect(result).toEqual({ ok: true });
  });

  it('runs one refresh for many requests sent after a reload', () => {
    afterReload();
    const done: string[] = [];

    ['a', 'b', 'c', 'd'].forEach((name) => http.get(`${api}/${name}`).subscribe(() => done.push(name)));

    // one refresh, however many requests are waiting
    const refresh = ctrl.expectOne(`${api}/auth/refresh`);
    refresh.flush(refreshReply('access-2'));

    ['a', 'b', 'c', 'd'].forEach((name) => {
      const request = ctrl.expectOne(`${api}/${name}`);
      expect(request.request.headers.get('Authorization')).toBe('Bearer access-2');
      request.flush({});
    });
    expect(done.length).toBe(4);
  });

  it('on a 401 renews once, then sends the request again with the new token', () => {
    signedIn();
    let result: unknown;

    http.get(`${api}/orders`).subscribe((r) => (result = r));
    ctrl.expectOne(`${api}/orders`).flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });

    ctrl.expectOne(`${api}/auth/refresh`).flush(refreshReply('access-2'));

    const retry = ctrl.expectOne(`${api}/orders`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer access-2');
    retry.flush({ ok: true });
    expect(result).toEqual({ ok: true });
  });

  it('shares one renewal between requests that all get a 401', () => {
    signedIn();
    const done: string[] = [];

    ['a', 'b', 'c'].forEach((name) => http.get(`${api}/${name}`).subscribe(() => done.push(name)));
    ['a', 'b', 'c'].forEach((name) =>
      ctrl.expectOne(`${api}/${name}`).flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' })
    );

    ctrl.expectOne(`${api}/auth/refresh`).flush(refreshReply('access-2'));

    ['a', 'b', 'c'].forEach((name) => ctrl.expectOne(`${api}/${name}`).flush({}));
    expect(done.length).toBe(3);
  });

  it('does not retry a second time when the new token is also refused', () => {
    signedIn();
    let error: any;

    http.get(`${api}/orders`).subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${api}/orders`).flush({}, { status: 401, statusText: 'Unauthorized' });
    ctrl.expectOne(`${api}/auth/refresh`).flush(refreshReply('access-2'));
    ctrl.expectOne(`${api}/orders`).flush({}, { status: 401, statusText: 'Unauthorized' });

    expect(error.status).toBe(401);
  });

  it('ends the login and goes to the login page when the renewal is refused', () => {
    signedIn();
    let ended = 0;
    auth.sessionEnded$.subscribe(() => ended++);
    let error: any;

    http.get(`${api}/orders`).subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${api}/orders`).flush({}, { status: 401, statusText: 'Unauthorized' });
    ctrl.expectOne(`${api}/auth/refresh`).flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });

    expect(error.status).toBe(401);
    expect(ended).toBe(1);
    expect(auth.isLoggedIn()).toBeFalse();
    expect(tokens.token).toBeNull();
  });

  it('keeps the login when the renewal fails for a network or server reason', () => {
    afterReload();
    let ended = 0;
    auth.sessionEnded$.subscribe(() => ended++);
    let error: any;

    http.get(`${api}/orders`).subscribe({ error: (e) => (error = e) });
    ctrl.expectOne(`${api}/auth/refresh`).flush({}, { status: 503, statusText: 'Unavailable' });

    expect(error.status).toBe(503);
    expect(ended).toBe(0);
    expect(auth.isLoggedIn()).toBeTrue();
  });

  it('leaves distributors alone: no renewal, no token', () => {
    localStorage.setItem('auth_session', 'none');
    localStorage.setItem('auth_username', 'dist');

    http.get(`${api}/dealers`).subscribe();

    const request = ctrl.expectOne(`${api}/dealers`);
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush({});
  });

  it('login keeps the access token in memory only and records that it has a session', () => {
    auth.login('asha', 'secret-pw').subscribe();

    const login = ctrl.expectOne(`${api}/auth/login`);
    expect(login.request.withCredentials).toBeTrue();
    expect(login.request.headers.has('Authorization')).toBeFalse();
    login.flush({
      token: 'access-9', expiresIn: 600, type: 'Bearer', username: 'asha', userId: 7, roleType: 'ADMIN',
      features: [], featureNames: [], message: 'ok',
    });

    expect(tokens.token).toBe('access-9');
    expect(localStorage.getItem('auth_session')).toBe('token');
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(Object.values(localStorage).some((v) => String(v).includes('access-9'))).toBeFalse();
    expect(auth.isLoggedIn()).toBeTrue();
  });

  it('a distributor login stores no token and still counts as signed in', () => {
    auth.login('dist', 'secret-pw').subscribe();
    ctrl.expectOne(`${api}/auth/login`).flush({
      token: null, type: 'Bearer', username: 'dist', userId: 3, roleType: 'distributor',
      features: [], featureNames: [], message: 'ok',
    });

    expect(tokens.token).toBeNull();
    expect(localStorage.getItem('auth_session')).toBe('none');
    expect(auth.isLoggedIn()).toBeTrue();
    expect(auth.hasTokenSession()).toBeFalse();
  });

  it('logout calls the server with the cookie, and clears everything held here', () => {
    signedIn();

    auth.logoutApi().subscribe(() => auth.logout());

    const request = ctrl.expectOne(`${api}/auth/logout`);
    expect(request.request.withCredentials).toBeTrue();
    expect(request.request.headers.get('X-Requested-With')).toBe('ims-web');
    request.flush({});
    expect(tokens.token).toBeNull();
    expect(localStorage.length).toBe(0);
  });
});
