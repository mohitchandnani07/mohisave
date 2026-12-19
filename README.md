# MohiSave – Instagram Video Downloader

**Tagline:** *Save Your Moments, Your Way.*

MohiSave is a modern, mobile-first Progressive Web App (PWA) and Express.js backend designed to help creators and users preview and save Instagram Reels and videos they own or are authorized to access—without scraping, bypassing login walls, or displaying fake download options.

---

## Features

- **Purple, Pink & Blue Glassmorphism UI** with Light & Dark mode toggle, smooth transitions, loading skeletons, and toast notifications.
- **Mobile App Experience (PWA):** Installable on Android & iOS Home Screens (`manifest.webmanifest`, service worker `sw.js`, custom SVG/PNG icons, startup splash screen, bottom mobile navigation, Web Share API, and Copy URL actions).
- **Authorized Media Sources Only:**
  1. **Official Instagram API with Instagram Login (OAuth 2.0)** — Creators with Business or Creator accounts can sign in and download their own Reels & video posts (`graph.instagram.com`).
  2. **Official Instagram Graph API User Token** — Securely encrypted inside an `HttpOnly` AES-256-GCM session cookie.
  3. **Official Meta oEmbed Read API** — Verifies public post/Reel embed availability and renders permitted previews.
  4. **Optional Licensed Media API Adapter** — Configure `AUTHORIZED_MEDIA_API_URL` + `AUTHORIZED_MEDIA_API_KEY` if you operate a licensed media endpoint.
- **Real Media Probing:** Checks real HTTP `HEAD` headers and parses MP4 ISO BMFF headers (`moov`/`tkhd`/`mvhd`) in pure JavaScript so only verified resolutions and actual byte sizes are ever displayed.
- **Smart Download Manager:** Real-time progress percentage, speed indicator (`MB/s`), HTTP `Range` pause & resume (when supported by origin), retry on failure, and native browser save fallback.
- **Six Complete Pages:** `index.html`, `about.html`, `how-it-works.html`, `privacy.html`, `contact.html`, and `terms.html`.
- **Security & Production Guardrails:** Helmet CSP, CORS policy, IP rate limiting, HMAC-signed ephemeral download tokens (preventing open proxy / SSRF), private IP blocking, file size caps, and automatic temporary file cleanup.

---

## Folder Structure

```text
├── public/
│   ├── index.html, about.html, how-it-works.html, privacy.html, contact.html, terms.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── assets/
│   │   ├── css/styles.css
│   │   └── icons/ (logo.svg, favicon.svg, PNG icons & splash-screen.png)
│   └── js/ (app.js, download-manager.js, home.js, contact.js)
├── src/
│   ├── app.js, server.js
│   ├── config/env.js
│   ├── middleware/ (rateLimiter.js, security.js, errorHandler.js)
│   ├── routes/ (authRoutes.js, mediaRoutes.js, contactRoutes.js, healthRoutes.js)
│   ├── services/ (instagramUrlService.js, instagramOAuthService.js, metaOEmbedService.js,
│   │              authorizedProviderService.js, mediaProbeService.js, downloadTokenService.js, tempStorageService.js)
│   └── utils/ (httpClient.js, mp4Metadata.js, sessionCookie.js)
├── scripts/generate-icons.js
├── test/
├── .env.example
├── Dockerfile
├── render.yaml
└── railway.json
```

---

## Quick Local Setup

1. **Install Node.js 18.18+ (Node 20 or 22 LTS recommended).**
2. **Install dependencies and generate PNG icons:**
   ```bash
   npm install
   npm run generate-icons
   ```
3. **Create `.env` from `.env.example`:**
   ```bash
   cp .env.example .env
   ```
   Generate a strong `SESSION_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
4. **Run tests:**
   ```bash
   npm test
   ```
5. **Start the server:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

---

## Configuring Authorized Instagram / Meta APIs

1. **Official Instagram Login (Creator/Business Accounts):**
   - Create an app in the [Meta for Developers Dashboard](https://developers.facebook.com/) and enable **Instagram API with Instagram Login**.
   - Add `<YOUR_PUBLIC_HTTPS_URL>/api/auth/instagram/callback` as a Valid OAuth Redirect URI.
   - Set `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, and `PUBLIC_URL` in `.env`.
2. **Meta oEmbed Read (Public Previews):**
   - Enable **Meta oEmbed Read** on your Meta App and set `META_OEMBED_TOKEN` (or `META_APP_ID` + `META_CLIENT_TOKEN`).
3. **Licensed Media Provider (Optional):**
   - Set `AUTHORIZED_MEDIA_API_URL` and `AUTHORIZED_MEDIA_API_KEY` (plus `AUTHORIZED_MEDIA_API_HOST` if required).

---

## Public HTTPS Hosting Instructions (Mobile Access)

MohiSave is pre-configured with `app.set('trust proxy', 1)`, `HOST=0.0.0.0`, dynamic `PUBLIC_URL` detection, and a `/api/health` endpoint so phones can connect over a public HTTPS URL.

### Option 1: Deploy on Render (1-Click Blueprint)
1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repo (`render.yaml` is already included).
3. Set `PUBLIC_URL` to your Render HTTPS URL (e.g., `https://mohisave.onrender.com`) and add your Meta/Instagram env vars.
4. Open the `https://...` URL on your phone and tap **Add to Home Screen**!

### Option 2: Deploy on Railway
1. Connect your GitHub repo in Railway (`railway.json` is included).
2. Add environment variables (`SESSION_SECRET`, `PUBLIC_URL`, and Meta/Instagram keys).
3. Railway provisions a public `https://*.up.railway.app` domain automatically.

### Option 3: Docker / Cloud VPS with HTTPS (Nginx + Certbot)
1. Build and run with Docker:
   ```bash
   docker build -t mohisave .
   docker run -d -p 3000:3000 --env-file .env --name mohisave mohisave
   ```
2. Reverse proxy port `3000` behind Nginx or Caddy with Let's Encrypt TLS (`https://yourdomain.com`), forwarding `X-Forwarded-Proto` and `X-Forwarded-Host` headers.

---

## Disclaimer

MohiSave only supports content you own or are authorized to save. It never bypasses private-account restrictions, login gates, or platform access controls.
