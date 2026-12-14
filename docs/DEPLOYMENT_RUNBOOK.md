# Deployment Runbook

How the production deployment is set up, verified, and rolled back (M6.4, TD-050, TD-026, TD-027). The decision to use Render, the environment checklist, and the costs are in `TECHNICAL_DECISIONS.md` TD-050. This document holds the steps and the findings record. Backups and the restore test are in `BACKUP_AND_RESTORE.md` (M6.5).

**Rules for every step.** No secret goes into the repository, this document, a command line, a screenshot, or a log. Passwords are typed only into the operations tool's hidden prompt. Replace `<domain>` with the production address.

## 1. Status of the findings

A result is written here only after it was observed on the production host. `Not run` means nobody has run the check yet, and it is not a pass.

| #   | Check                                      | Section | Result  | Date | Notes |
| --- | ------------------------------------------ | ------- | ------- | ---- | ----- |
| 1   | Deploy from `main` after CI passes         | 3       | Not run |      |       |
| 2   | Node version in the build log is 24        | 3       | Not run |      |       |
| 3   | `argon2` installs on the host (or TD-026)  | 3       | Not run |      |       |
| 4   | Missing variable stops startup, then fixed | 4       | Not run |      |       |
| 5   | Owner account created                      | 5       | Not run |      |       |
| 6   | HTTPS, HSTS, headers, no CSP violations    | 6       | Not run |      |       |
| 7   | Sign-in, renewal, expiry, sign-out, change | 7       | Not run |      |       |
| 8   | Cookie attributes                          | 7       | Not run |      |       |
| 9   | Cross-origin write refused                 | 8       | Not run |      |       |
| 10  | Real visitor address is rate limited       | 9       | Not run |      |       |
| 11  | Logs visible, request IDs, retention       | 10      | Not run |      |       |
| 12  | Graceful stop on deploy                    | 11      | Not run |      |       |
| 13  | Hashing time on the host                   | 12      | Not run |      |       |
| 14  | Rollback tested once                       | 13      | Not run |      |       |
| 15  | Site not indexed                           | 14      | Not run |      |       |

Checked in the repository before the first deploy (a development machine with Node 22.23.5, not Node 24, and no database, so these show the code and the build, not the host):

- The Render build command ran in a clean copy with `NODE_ENV=production`. It succeeded with `npm ci --include=dev` and failed without it (`Cannot find type definition file for 'node'`), because production mode skips the compiler and the bundler. `render.yaml` uses the flag.
- With a complete configuration the built server starts and reaches the database step. With `ACCESS_TOKEN_SECRET` removed it logs `invalid_configuration` with the variable name only, and exits with code 1.
- Every page answer of the server carries `X-Robots-Tag: noindex` (section 14).

## 2. Open items found while preparing

- **No health endpoint.** `render.yaml` sets no `healthCheckPath`, so Render checks that the port accepts connections. A path would be redirected by the https rule (the platform's check sends no forwarded protocol). Decide in M6.4 whether the port check is enough, and record it.
- **Operations tool needs a terminal.** It exits with code 9 when its input is not a terminal. Check that the Render shell gives one (section 5). The fallback is to run it on the owner's machine with the production `DATABASE_URL`, which needs the machine's address in the Atlas access list for the time of the run.
- **Region.** `render.yaml` names a region. It must match the Atlas cluster region (TD-050, A7), and a Render service cannot be moved.
- **Logs.** 7 days on a Hobby workspace against 30 required (TD-050 deviation, owner to confirm).

## 3. Deployment from `main`

1. In the Render dashboard create a Blueprint from the repository. It reads `render.yaml` at the root.
2. Type the eight `sync: false` values when asked: `SITE_URL` (`https://<domain>`), `DATABASE_URL`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, and the four Cloudinary values. Generate each secret with `openssl rand -hex 32`, one per purpose, different from development.
3. Render builds with the command in `render.yaml` and starts `npm --prefix server start`. The service deploys a commit of `main` only after its required checks pass (`autoDeployTrigger: checksPass`).
4. In the build log confirm: the Node version is 24.x, `argon2` installed (a prebuilt binary or a compile), and both builds finished.
5. If `argon2` cannot be installed and cannot be fixed, stop. The scrypt fallback of TD-026 is a code change and a decision of the owner. Do not switch silently.
6. Add the custom domain in Render, set the DNS records it names, and wait for the certificate.

## 4. Missing variable check

1. Open the service's environment settings and remove `ACCESS_TOKEN_SECRET` (keep its value somewhere safe first, in the password manager).
2. Trigger a deploy. Expected: the deploy fails, and the log has one `fatal` entry `invalid_configuration` with `variables: ["ACCESS_TOKEN_SECRET"]` and no value. The previous instance keeps serving.
3. Restore the variable, deploy again, and confirm the log shows `server_listening`.

## 5. Owner account

1. Open a Render shell on the service. Confirm it is a terminal.
2. Run `npm --prefix server run ops:start -- create-owner`.
3. Answer the prompts. The password is typed twice, hidden. Never put it in a command, a file, or the chat.
4. Expected: exit code 0 and one `owner_created` audit entry with no email and no password. Exit 9 means no terminal (section 2).

## 6. Transport, headers, and the content security policy

Run from any machine:

```sh
curl -sI http://<domain>/ | head -5          # redirects to https
curl -sI https://<domain>/                   # headers below
curl -sI https://<domain>/admin/sign-in      # also noindex
curl -si https://<domain>/api/v1/random      # JSON 404, no-store
```

Expected on the https answer: `strict-transport-security` (one year), `content-security-policy`, `x-content-type-options: nosniff`, the frame and referrer rules the pipeline sets, and `x-robots-tag: noindex`. In a real browser open the site and `/admin/sign-in` with the developer console open. Expected: a valid certificate and no violation reports.

## 7. Authentication and cookies

On `https://<domain>/admin/sign-in`, with the developer tools open (Application, Cookies):

| Step                  | Expected                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------------- |
| Sign in               | Account area opens. Two cookies appear: `access_credential` and `renewal_credential`     |
| Reload the page       | The session is restored without a new sign-in                                            |
| Wait past 15 minutes  | The next request renews the access credential without a visible sign-out                 |
| Inactivity or maximum | After 2 hours without use, or 24 hours in all, the next action ends the session (TD-016) |
| Password change       | Succeeds. Other sessions end. Sign in again with the new password                        |
| Sign out              | Both cookies are removed. A reload shows the sign-in page                                |

Cookie attributes to record for both cookies: `Secure` set, `HttpOnly` set, `SameSite=Strict`, `Path`, and `Domain` (expected: no `Domain` attribute, so the cookie belongs to the exact host). Record the actual values, not only a pass.

## 8. Origin check

From a different origin, send a data-changing request with the browser's cookies. The simplest way is a page on another address, or the developer console of an unrelated site:

```js
fetch('https://<domain>/api/v1/auth/logout', { method: 'POST', credentials: 'include' });
```

Expected: `403 FORBIDDEN` from the cross-site check (TD-030, API_DESIGN.md Section 16), no cookie cleared, the session still valid, and a `cross_site_request_refused` entry in the log. Also send the request with `curl -X POST -H 'Origin: https://other.example' ...` and record the status and the error code. Record the method, the expected result, and the actual result here.

## 9. Trusted proxy

`TRUST_PROXY_HOPS=1` is a starting value (TD-050, A4). Prove it:

1. From a device with a known public address, send repeated wrong sign-in requests until the limit answers (10 in 15 minutes).
2. Send one request from a second device on a different network. It must not be limited by the first device's count. If it is, every visitor shares one address: the value is too low.
3. Send a request with a forged `X-Forwarded-For: 203.0.113.9` header from the first device. The count must still follow the first device. If the forged address is used, the value is too high.
4. Record the number of steps that gave the correct result. If it is not 1, change `TRUST_PROXY_HOPS` and record the reason.

Use a dummy email for these requests. The sign-in log entry has no email.

## 10. Logs

In the Render logs confirm: entries appear as JSON lines, each request entry has a request identifier, the identifier matches the `x-request-id` response header of a request you made, and no entry holds a password, a hash, a credential, a connection string, or an email address. Search the logs for `password`, `mongodb`, and the first characters of a test secret. Record the retention shown for the workspace.

## 11. Restart behavior

1. Open a slow request in a loop (`curl` against a client file on repeat) and trigger a deploy.
2. Expected in the old instance's log: `shutdown_started` with reason `SIGTERM`, then `shutdown_completed` with exit code 0, before Render's wait ends.
3. Expected from the loop: no connection reset for a request that began before the signal.
4. Record the events and times, and whether two instances overlapped (TD-050).

## 12. Password hashing time

In a Render shell, from the `server` folder, run this after the build. It uses a sample text, never a real password, and prints times only:

```sh
node --input-type=module -e "
import { hashPassword, verifyPassword } from './dist/utils/password-protection.js';
const sample = 'timing-sample-' + 'x'.repeat(16);
const ms = (s) => Number(process.hrtime.bigint() - s) / 1e6;
const pick = (l, q) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.ceil(q * l.length) - 1)];
const h = [], v = [];
let stored = await hashPassword(sample);
for (let i = 0; i < 20; i++) {
  let t = process.hrtime.bigint(); stored = await hashPassword(sample); h.push(ms(t));
  t = process.hrtime.bigint();
  if (!(await verifyPassword(stored, sample)).isValid) throw new Error('verification failed');
  v.push(ms(t));
}
const r = (l) => ({ min: Math.round(pick(l, 0)), median: Math.round(pick(l, 0.5)), p95: Math.round(pick(l, 0.95)), max: Math.round(pick(l, 1)) });
console.log(JSON.stringify({ node: process.version, hashMs: r(h), verifyMs: r(v), rssMb: Math.round(process.memoryUsage().rss / 1048576) }));
"
```

Compare with the target: a few hundred milliseconds (TD-026). The development reference is a median of 189 ms (TD-026, Node 22). Also confirm the process stays within the instance's 512 MB (TD-050) while one sign-in runs. If the median is far below the target, record it and propose a higher pass count in TD-026. Never lower the memory, passes, or lanes to fit the host without a recorded reason.

## 13. Rollback

Use when a deploy is bad and the cause is not understood yet.

1. In Render, open the service's Events and find the last good deploy.
2. Roll back to it. Render redeploys that build with the current environment settings.
3. If the cause was a setting, restore the previous value (the old value is kept in the password manager before every change) and deploy again.
4. If the cause is in the code, revert the commit on `main` through a pull request. Do not push directly (branch protection). Because `main` deploys after checks, the revert redeploys by itself.
5. Verify: the domain answers over https, the sign-in page loads, the owner can sign in, and the log shows `server_listening` and no `fatal` entries.

Test it once before the milestone is closed: deploy a harmless change, roll back to the previous deploy, run step 5, and record the time it took.

## 14. Public pages and indexing

Every public address answers with the neutral placeholder pages of the client, and every page answer carries `X-Robots-Tag: noindex` until the launch switch of M13.1 (N-11, TD-051). There is no `robots.txt` on purpose: a crawler that may not fetch a page never sees its `noindex`. Verify with `curl -sI https://<domain>/about` and with a search for `site:<domain>` after a few days.

## 15. After the checks

Fill the status table, record real values in sections 1 and 7 to 12, update TD-050 and TD-026 where a finding changed an assumption, and report the open risks. Do not tick a roadmap box that was not observed.
