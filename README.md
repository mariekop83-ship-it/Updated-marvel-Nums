# Marvel Nums

Virtual numbers and instant OTP platform. React + Vite frontend, Express backend, Upstash Redis database.

## What changed in v2
- **Upstash Redis** replaces the JSON file, so data survives every Render deploy.
- **Real pages with their own URLs**: `/`, `/services`, `/how-it-works`, `/faq`, `/login`, `/signup`, `/dashboard`, `/buy`, `/numbers`, `/orders`, `/wallet`, `/profile`.
- **Google sign-in**, email verification and password reset.
- **Resend** emails: welcome/verify, reset, deposit received/approved/declined, password changed.
- **Cloudinary** receipt storage (images are no longer stored in the database).
- **Security**: scrypt-hashed passwords, signed session tokens, rate limits, no default admin password, admin sessions expire after 12 hours.

## Set-up (about 20 minutes)

### 1. Upstash (database)
1. Create a free Redis database at console.upstash.com.
2. Open it and copy **UPSTASH_REDIS_REST_URL** and **UPSTASH_REDIS_REST_TOKEN** from the REST API section.

### 2. Google sign-in
1. Google Cloud Console -> APIs & Services -> OAuth consent screen: set the app name and your support email.
2. Credentials -> Create credentials -> OAuth client ID -> **Web application**.
3. Authorized JavaScript origins: `https://your-domain.com` (and `http://localhost:3000` for testing). No redirect URI is needed.
4. Copy the Client ID into **GOOGLE_CLIENT_ID**.

### 3. Resend (email)
1. Create an API key at resend.com and add it as **RESEND_API_KEY**.
2. Add and verify your domain, then set **EMAIL_FROM**, for example `Marvel Nums <no-reply@yourdomain.com>`.
   Until the domain is verified, Resend only lets you send to your own address.

### 3b. Cloudinary
Copy cloud name, API key and API secret from the Cloudinary dashboard into the three **CLOUDINARY_*** variables.

### 4. Deploy on Render
1. Push this folder to a GitHub repo.
2. Render -> New -> **Blueprint** and pick the repo (it reads `render.yaml`). Or create a Web Service manually:
   - Build command: `npm install --include=dev && npm run build`
   - Start command: `npm start`
   - Health check path: `/api/health`
3. Fill in the environment variables listed in `.env.example`.
   - `APP_URL` must be your final public address, because email links use it.
   - `ADMIN_PATH` is the secret address of your admin panel, for example `/panel-7f3k9x2q`.
4. Run **one instance only**. The server keeps data in memory and writes changes to Upstash.

### 5. First login to the admin panel
Open `https://your-domain.com/<ADMIN_PATH>` (or click the copyright line in the footer 6 times) and sign in with `ADMIN_PASSWORD`.
Then add your real payment methods under Payment Methods. There are no placeholder bank accounts.

## Local development
```
cp .env.example .env     # fill in the values
npm install
npm run dev              # http://localhost:3000
```
Without Upstash variables the app falls back to a local JSON file for development only.

## Online payments (Paystack, Flutterwave, Kora, Monnify)

1. Open **Admin → Online Payments**, paste each provider's keys, switch it on, and save.
2. Copy the **Webhook URL** shown on each card into that provider's dashboard (instructions are on the card).
3. Set `PUBLIC_URL` to your live address so providers send customers back to your wallet page.
4. Test with the provider's **test keys** first. For Monnify, tick *Test mode* while testing.

A wallet is credited only after the server asks the provider whether the payment really succeeded. Returning from checkout, webhooks and the "Check now" button all use that same check, and a payment can only ever be credited once.
