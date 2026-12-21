import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const REFRESH_KEY = 'ims_refresh_token';

/**
 * Where the sign-in tokens live.
 *
 * - The access token is kept in memory only. It is gone when the tab closes or reloads, and a new one is fetched
 *   with the refresh token. It is never written to localStorage or sessionStorage.
 * - In a browser the refresh token is in an HttpOnly cookie that scripts cannot read, so this class never sees it.
 * - In the Android app the refresh token is kept in the device's secure storage (Android Keystore), because a
 *   WebView cannot be relied on to keep a cookie.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private accessToken: string | null = null;
  private expiresAtMs = 0;
  private lifetimeMs = 0;

  readonly isNative = Capacitor.isNativePlatform();

  get token(): string | null {
    return this.accessToken;
  }

  setAccessToken(token: string | null | undefined, expiresInSeconds?: number): void {
    this.accessToken = token && token !== 'null' && token !== 'undefined' ? token : null;
    // Counted from now on this device's clock, so a wrong clock cannot make a fresh token look old.
    this.lifetimeMs = (expiresInSeconds ?? 0) * 1000;
    this.expiresAtMs = this.accessToken ? Date.now() + this.lifetimeMs : 0;
  }

  /**
   * True when there is no token, or it stops working within the given number of seconds.
   * The window never exceeds a third of the token's own life, so a very short token is not renewed on every call.
   */
  expiresWithin(seconds: number): boolean {
    if (!this.accessToken) {
      return true;
    }
    const window = Math.min(seconds * 1000, this.lifetimeMs / 3);
    return this.expiresAtMs - Date.now() < window;
  }

  clearAccessToken(): void {
    this.accessToken = null;
    this.expiresAtMs = 0;
    this.lifetimeMs = 0;
  }

  // ---- Android only ----

  async loadRefreshToken(): Promise<string | null> {
    if (!this.isNative) {
      return null;
    }
    try {
      const value = await SecureStorage.get(REFRESH_KEY);
      return typeof value === 'string' && value ? value : null;
    } catch {
      return null;
    }
  }

  async saveRefreshToken(token: string): Promise<void> {
    if (!this.isNative) {
      return;
    }
    await SecureStorage.set(REFRESH_KEY, token);
  }

  async clearRefreshToken(): Promise<void> {
    if (!this.isNative) {
      return;
    }
    try {
      await SecureStorage.remove(REFRESH_KEY);
    } catch {
      // nothing stored
    }
  }
}
