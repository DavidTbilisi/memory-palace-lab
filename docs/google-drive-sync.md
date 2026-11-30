# Google Drive sync: one-time setup

"Sign in with Google" needs an OAuth client that belongs to you. Google does not let an app
borrow someone else's. This takes about 10 minutes, once. Nothing here costs money.

## 1. Create the client (Google Cloud console)

1. Open <https://console.cloud.google.com/> and create a project, e.g. **Memory Palace Lab**.
2. **APIs & Services → Library**: search **Google Drive API** and press **Enable**.
3. **Google Auth Platform → Branding**: give the app a name and your email. Publishing needs
   the **App domain** links too. The site deploys them from `public/`:
   - Application home page: `https://davidtbilisi.github.io/memory-palace-lab/about.html`
   - Application privacy policy link: `https://davidtbilisi.github.io/memory-palace-lab/privacy.html`
   - Authorized domains: `davidtbilisi.github.io`
4. **Audience**: choose **External**, then press **Publish app** so the status is
   **In production**.
   - In **Testing**, Google signs every device out after 7 days.
   - The app asks only for `drive.appdata`, `openid` and `email`, which Google rates
     non-sensitive. Expect at most a basic review, not a security assessment.
5. **Clients → Create client**: application type **Desktop app**. Copy the **Client ID** and
   **Client secret**.

## 2. Put it in the build

For builds on your own machine, create `.env.local` in the repo root (it is git-ignored):

```
VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
VITE_GOOGLE_CLIENT_SECRET=GOCSPX-...
```

Then `npm run tauri dev` or `npm run tauri build`.

For release builds from GitHub Actions, add the same two values as repository secrets named
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
(**Settings → Secrets and variables → Actions**). `release.yml` and `appimage.yml` pass them in.

Google says a desktop client's secret is not confidential: it ships inside every copy of the
app. It still stays out of this public repository so that nobody else's build can pose as
yours.

## 3. Connect

Settings → Sync → **Sign in with Google**, on each device, with the same account.

## What Google can see

- The vault lives in Drive's hidden *app data* folder. It does not show in drive.google.com,
  and the app cannot see any of your other files.
- Files are encrypted as with a folder vault. The key sits beside them in that folder, which
  is why there is no passphrase to forget. So the encryption hides palace content from a
  casual look, not from Google or from anyone who holds your Google account.
- To delete everything: drive.google.com → Settings → **Manage apps** → Memory Palace Lab →
  **Delete hidden app data**.
