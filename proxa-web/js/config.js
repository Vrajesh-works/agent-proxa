// Public settings. The Google OAuth Client ID is meant to be public (it identifies the app, it is not a secret).
// Create it at Google Cloud Console > APIs & Services > Credentials > OAuth client ID > Web application,
// with Authorized JavaScript origins http://localhost:8080, https://vrajesh-works.github.io and https://proxafor.me.
// The extension trusts only localhost:8080 and proxafor.me (S12), never the shared github.io origin
// Leave it empty to run with the demo account only.
export const GOOGLE_CLIENT_ID = '';
