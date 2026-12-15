// One-time helper: turns a Google OAuth client into a Gmail API refresh token for the sending
// account. Run it on a machine with a browser, signed in as the account that will send mail.
//
//   GMAIL_OAUTH_CLIENT_ID=... GMAIL_OAUTH_CLIENT_SECRET=... node scripts/gmail-oauth-setup.mjs
//
// It prints a consent URL, waits for Google to redirect back to http://localhost:53682, exchanges
// the code, and prints the refresh token. The token is a secret: put it in the deployment's
// environment as GMAIL_OAUTH_REFRESH_TOKEN and never commit it.
//
// Requires an OAuth client of type "Desktop app" with the Gmail API enabled on its project.
import http from 'node:http';
import crypto from 'node:crypto';

const clientId = process.env.GMAIL_OAUTH_CLIENT_ID;
const clientSecret = process.env.GMAIL_OAUTH_CLIENT_SECRET;
const port = Number(process.env.OAUTH_PORT || 53682);
const redirectUri = `http://localhost:${port}`;
const scope = 'https://www.googleapis.com/auth/gmail.send';

if (!clientId || !clientSecret) {
  console.error('Set GMAIL_OAUTH_CLIENT_ID and GMAIL_OAUTH_CLIENT_SECRET first.');
  process.exit(1);
}

const state = crypto.randomBytes(16).toString('hex');
const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: 'code',
  scope,
  access_type: 'offline',
  prompt: 'consent',
  state,
})}`;

console.log('\n1. Open this URL in a browser signed in as the sending Gmail account:\n');
console.log(authUrl);
console.log(`\n2. Approve access. Google will send you back to ${redirectUri} automatically.\n`);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', redirectUri);
  if (!url.searchParams.get('code') && !url.searchParams.get('error')) {
    res.writeHead(404).end();
    return;
  }
  if (url.searchParams.get('state') !== state) {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end('State mismatch. Start again.');
    return;
  }
  const error = url.searchParams.get('error');
  if (error) {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end(`Google returned: ${error}`);
    console.error(`\nGoogle returned: ${error}`);
    server.close(() => process.exit(1));
    return;
  }
  const code = url.searchParams.get('code')!;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  const body = (await tokenRes.json()) as { refresh_token?: string; error?: string; error_description?: string };
  if (!tokenRes.ok || !body.refresh_token) {
    res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Token exchange failed. See the terminal.');
    console.error('\nToken exchange failed:', body.error, body.error_description ?? '');
    console.error('If the response has no refresh_token, remove the app from the account\'s third-party access page and run again.');
    server.close(() => process.exit(1));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' }).end('Done. You can close this tab and return to the terminal.');
  console.log('\nRefresh token (store as GMAIL_OAUTH_REFRESH_TOKEN, then delete this terminal output):\n');
  console.log(body.refresh_token);
  console.log('');
  server.close(() => process.exit(0));
});

server.listen(port, () => console.log(`Waiting for Google to redirect to ${redirectUri} ...`));
setTimeout(() => {
  console.error('\nTimed out after 10 minutes. Start again.');
  server.close(() => process.exit(1));
}, 10 * 60_000).unref();
