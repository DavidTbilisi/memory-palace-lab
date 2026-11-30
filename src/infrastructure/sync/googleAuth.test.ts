import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadGoogleAccount, saveGoogleAccount } from "../../domain/services/syncPreferences";
import { createGoogleAuth, GoogleSignInRequiredError, type GoogleAuthDeps } from "./googleAuth";

const CLIENT = { clientId: "client-1.apps.googleusercontent.com", clientSecret: "secret-1" };

function idToken(claims: Record<string, unknown>) {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replace(/=+$/, "");
  return `${part({ alg: "none" })}.${part(claims)}.sig`;
}

/** Plays Google: records the consent URL, answers the redirect, and serves the token endpoint. */
function fakeGoogle(options: { redirect?: (state: string) => string } = {}) {
  const tokenRequests: URLSearchParams[] = [];
  let consentUrl: URL | null = null;
  let resolveRedirect: (query: string) => void = () => {};
  let now = 1_000_000;
  let tokenResponse: (body: URLSearchParams) => { status: number; body: unknown } = (body) =>
    body.get("grant_type") === "authorization_code"
      ? {
          status: 200,
          body: {
            access_token: "access-1",
            expires_in: 3600,
            refresh_token: "refresh-1",
            id_token: idToken({ email: "me@example.com" }),
          },
        }
      : { status: 200, body: { access_token: `access-${tokenRequests.length}`, expires_in: 3600 } };

  const deps: GoogleAuthDeps = {
    client: CLIENT,
    async fetch(input, init) {
      expect(String(input)).toBe("https://oauth2.googleapis.com/token");
      const body = new URLSearchParams(String(init?.body));
      tokenRequests.push(body);
      const reply = tokenResponse(body);
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    },
    async listen() {
      return 53682;
    },
    accept() {
      return new Promise((resolve) => (resolveRedirect = resolve));
    },
    async openUrl(url) {
      consentUrl = new URL(url);
      const state = consentUrl.searchParams.get("state")!;
      resolveRedirect(options.redirect ? options.redirect(state) : `state=${state}&code=code-1`);
    },
    now: () => now,
  };
  return {
    deps,
    tokenRequests,
    consentUrl: () => consentUrl!,
    advance(ms: number) {
      now += ms;
    },
    respond(fn: typeof tokenResponse) {
      tokenResponse = fn;
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  saveGoogleAccount(null);
});

describe("Google sign-in", () => {
  it("asks only for the app folder, with PKCE, and keeps the refresh token", async () => {
    const google = fakeGoogle();
    const account = await createGoogleAuth(google.deps).signIn();

    const url = google.consentUrl();
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("scope")).toBe(
      "openid email https://www.googleapis.com/auth/drive.appdata",
    );
    expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:53682");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");

    const exchange = google.tokenRequests[0];
    expect(exchange.get("code")).toBe("code-1");
    expect(exchange.get("redirect_uri")).toBe("http://127.0.0.1:53682");
    // The verifier hashes to the challenge Google was shown.
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(exchange.get("code_verifier")!),
    );
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(url.searchParams.get("code_challenge")).toBe(challenge);

    expect(account).toEqual({ refreshToken: "refresh-1", email: "me@example.com" });
    expect(loadGoogleAccount()).toEqual(account);
  });

  it("waits until the app is on screen before exchanging the code", async () => {
    const google = fakeGoogle();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      const signingIn = createGoogleAuth(google.deps).signIn();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(google.tokenRequests).toHaveLength(0);

      visibility.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await expect(signingIn).resolves.toMatchObject({ refreshToken: "refresh-1" });
      expect(google.tokenRequests).toHaveLength(1);
    } finally {
      visibility.mockRestore();
    }
  });

  it("rejects a redirect that does not carry its own state", async () => {
    const google = fakeGoogle({ redirect: () => "state=forged&code=code-1" });
    await expect(createGoogleAuth(google.deps).signIn()).rejects.toThrow("interrupted");
    expect(google.tokenRequests).toHaveLength(0);
    expect(loadGoogleAccount()).toBeNull();
  });

  it("says plainly when the user declined", async () => {
    const google = fakeGoogle({ redirect: (state) => `state=${state}&error=access_denied` });
    await expect(createGoogleAuth(google.deps).signIn()).rejects.toThrow("cancelled");
  });

  it("reuses an access token until it is near expiry", async () => {
    const google = fakeGoogle();
    const auth = createGoogleAuth(google.deps);
    await auth.signIn();
    expect(await auth.accessToken()).toBe("access-1");
    google.advance(30 * 60 * 1000);
    expect(await auth.accessToken()).toBe("access-1");
    google.advance(30 * 60 * 1000);
    const refreshed = await auth.accessToken();
    expect(refreshed).not.toBe("access-1");
    expect(google.tokenRequests.at(-1)?.get("refresh_token")).toBe("refresh-1");
  });

  it("refreshes from the stored token after a restart", async () => {
    saveGoogleAccount({ refreshToken: "refresh-old", email: null });
    const google = fakeGoogle();
    expect(await createGoogleAuth(google.deps).accessToken()).toBeTruthy();
    expect(google.tokenRequests[0].get("refresh_token")).toBe("refresh-old");
  });

  it("forgets a refresh token Google has revoked, and asks to sign in again", async () => {
    saveGoogleAccount({ refreshToken: "refresh-dead", email: "me@example.com" });
    const google = fakeGoogle();
    google.respond(() => ({ status: 400, body: { error: "invalid_grant" } }));
    const auth = createGoogleAuth(google.deps);
    await expect(auth.accessToken()).rejects.toBeInstanceOf(GoogleSignInRequiredError);
    expect(loadGoogleAccount()).toBeNull();
  });

  it("cannot sign in from a build with no client configured", async () => {
    const google = fakeGoogle();
    const auth = createGoogleAuth({ ...google.deps, client: null });
    expect(auth.configured).toBe(false);
    await expect(auth.signIn()).rejects.toThrow("no Google sign-in configured");
  });
});
