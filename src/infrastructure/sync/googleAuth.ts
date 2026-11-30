import { toBase64 } from "../../domain/sync/vaultCrypto";
import {
  loadGoogleAccount,
  saveGoogleAccount,
  type GoogleAccount,
} from "../../domain/services/syncPreferences";

/**
 * "Sign in with Google" for the Drive vault, desktop flavour: the system browser, a loopback
 * redirect caught by src-tauri/src/oauth.rs, and PKCE — Google's recommended flow for
 * installed apps. The only Drive scope is `drive.appdata`: the app can see the hidden folder
 * it creates and nothing else in the user's Drive.
 *
 * The client id and secret come from the build (`VITE_GOOGLE_CLIENT_ID`,
 * `VITE_GOOGLE_CLIENT_SECRET`; see docs/google-drive-sync.md). Google treats a desktop
 * client's secret as public — it ships inside every copy of the app — but it still stays
 * out of this public repository.
 */

export const GOOGLE_DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
/** Refresh this long before Google's stated expiry, so a slow sync never carries a dead token. */
const EXPIRY_MARGIN_MS = 60_000;

export type GoogleClient = { clientId: string; clientSecret: string };

export class GoogleSignInRequiredError extends Error {}

export type GoogleAuthDeps = {
  client: GoogleClient | null;
  fetch: typeof fetch;
  /** Binds the loopback listener; returns its port. */
  listen(): Promise<number>;
  /** Resolves with the redirect's query string. */
  accept(): Promise<string>;
  openUrl(url: string): Promise<void>;
  now(): number;
};

export type GoogleAuth = {
  configured: boolean;
  signIn(): Promise<GoogleAccount>;
  /** A live access token, refreshed when near expiry or when `force` says the last one failed. */
  accessToken(force?: boolean): Promise<string>;
  signOut(): void;
};

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

function base64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/** The email claim of an ID token. It came straight from Google over TLS, so it is not re-verified. */
function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split(".")[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const email = (JSON.parse(json) as { email?: unknown }).email;
    return typeof email === "string" ? email : null;
  } catch {
    return null;
  }
}

/**
 * Resolves once the app is on screen. The redirect reaches the loopback listener while the
 * browser is in front, and a phone may cut a background app off the internet (Xiaomi does
 * within ~30 s), so the code is only exchanged once the user is back in the app.
 */
function untilVisible(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState === "visible") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onChange = () => {
      if (document.visibilityState !== "visible") return;
      document.removeEventListener("visibilitychange", onChange);
      resolve();
    };
    document.addEventListener("visibilitychange", onChange);
  });
}

export function createGoogleAuth(deps: GoogleAuthDeps): GoogleAuth {
  let access: { token: string; expiresAt: number } | null = null;

  async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
    const client = deps.client;
    if (!client) throw new Error("This build has no Google sign-in configured.");
    const response = await deps.fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.clientId,
        client_secret: client.clientSecret,
        ...params,
      }).toString(),
    });
    let body: TokenResponse;
    try {
      body = (await response.json()) as TokenResponse;
    } catch {
      body = {};
    }
    if (!response.ok || !body.access_token) {
      if (body.error === "invalid_grant") {
        // Revoked, expired, or the password changed. The stored token will never work again.
        saveGoogleAccount(null);
        access = null;
        throw new GoogleSignInRequiredError("Google sign-in has expired. Sign in again.");
      }
      throw new Error(
        `Google sign-in failed (${response.status}): ${body.error_description ?? body.error ?? "no details"}`,
      );
    }
    access = {
      token: body.access_token,
      expiresAt: deps.now() + (body.expires_in ?? 3600) * 1000,
    };
    return body;
  }

  return {
    configured: deps.client !== null,

    async signIn() {
      const client = deps.client;
      if (!client) throw new Error("This build has no Google sign-in configured.");
      const verifier = randomToken();
      const state = randomToken();
      const port = await deps.listen();
      const redirectUri = `http://127.0.0.1:${port}`;
      const url = new URL(AUTH_URL);
      url.search = new URLSearchParams({
        client_id: client.clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: `openid email ${GOOGLE_DRIVE_SCOPE}`,
        code_challenge: await challengeFor(verifier),
        code_challenge_method: "S256",
        state,
        // Without both, Google returns a refresh token only on the very first consent.
        access_type: "offline",
        prompt: "consent",
      }).toString();
      const redirect = deps.accept();
      // If the browser never opens, the listener times out later; that rejection is not news.
      redirect.catch(() => undefined);
      await deps.openUrl(url.toString());

      const query = new URLSearchParams(await redirect);
      if (query.get("state") !== state) throw new Error("Google sign-in was interrupted. Try again.");
      const error = query.get("error");
      if (error) {
        throw new Error(
          error === "access_denied" ? "Google sign-in was cancelled." : `Google sign-in failed: ${error}`,
        );
      }
      const code = query.get("code");
      if (!code) throw new Error("Google sign-in returned no code. Try again.");

      await untilVisible();
      const body = await requestToken({
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      });
      if (!body.refresh_token) throw new Error("Google did not grant offline access. Try again.");
      const account: GoogleAccount = {
        refreshToken: body.refresh_token,
        email: emailFromIdToken(body.id_token),
      };
      saveGoogleAccount(account);
      return account;
    },

    async accessToken(force = false) {
      if (!force && access && access.expiresAt - EXPIRY_MARGIN_MS > deps.now()) return access.token;
      const account = loadGoogleAccount();
      if (!account) throw new GoogleSignInRequiredError("Sign in with Google to sync.");
      const body = await requestToken({
        refresh_token: account.refreshToken,
        grant_type: "refresh_token",
      });
      return body.access_token!;
    },

    signOut() {
      access = null;
      saveGoogleAccount(null);
    },
  };
}

function clientFromBuild(): GoogleClient | null {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  const clientSecret = (import.meta.env.VITE_GOOGLE_CLIENT_SECRET as string | undefined)?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

let shared: GoogleAuth | null = null;

/** The app's one Google session, over the Tauri HTTP plugin and the loopback commands. */
export function getGoogleAuth(): GoogleAuth {
  shared ??= createGoogleAuth({
    client: clientFromBuild(),
    fetch: async (input, init) => (await import("@tauri-apps/plugin-http")).fetch(input, init),
    listen: async () => (await import("@tauri-apps/api/core")).invoke<number>("oauth_listen"),
    accept: async () => (await import("@tauri-apps/api/core")).invoke<string>("oauth_accept"),
    openUrl: async (url) => (await import("@tauri-apps/plugin-opener")).openUrl(url),
    now: () => Date.now(),
  });
  return shared;
}

/** Test hook. */
export function setGoogleAuth(auth: GoogleAuth | null) {
  shared = auth;
}
