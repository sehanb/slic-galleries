# Sign-in for the Admin Portal and Employee Uploads

Both portals use one shared sign-in with two methods:

- **Default: EPF number + password**, checked by the existing employee authentication service.
- **"Don't have a password? Sign in with OTP": EPF number + registered email or mobile number.** The code goes to the registered email first. It goes by SMS when there is no email, or when email delivery fails. Employees with both can switch between them. The code is never sent to an address the user typed.

Open Competition participants on `submit.html` do **not** use this. They keep their own CAPTCHA and OTP check in `js/submit/verify.js`.

| Portal | Login route | Page design | After sign-in |
|---|---|---|---|
| Admin | `admin.html#/login?next=…` | `js/admin/admin-login.js`, `css/auth-admin*.css` | `next` if the person's roles allow it, otherwise the Admin Dashboard |
| Employee Uploads | `portal.html#/login?next=…` | `js/portal-login.js`, `css/auth-employee*.css` | `next` (event and competition QR links keep it), otherwise the Dashboard |

The project uses hash routing, so `/admin/login` and `/portal/login` are served as `admin.html#/login` and `portal.html#/login`.

## Shared code (one implementation)

- `js/auth/auth.js` contains these services:
  - `AuthenticationService`: `requestOtp`, `resendOtp`, `verifyOtp`.
  - `SessionService`: session, watch, sign-out and revoke.
  - `AuthorizationService`: `isAdmin` and portal access.
  - Redirect validation (`safeNext`) and the audit trail.
  - All settings live in `AUTH.config`.
- `js/auth/auth-ui.js` contains the UI pieces:
  - `EmployeeIdentityForm`, `EmailOtpVerification`, `OtpInput` and the success state.
  - Shared styles are in `css/auth.css`.
- Email templates:
  - `emails/otp-code.html` (Outlook and Gmail safe);
  - `emails/otp-code.txt` (plain text).
  - Subject line: *SLIC General Galleries – Verification Code*.

## Settings (`AUTH.config`)

### Code and abuse protection

| Setting | Default |
|---|---|
| OTP length | 6 digits |
| Code validity | 5 minutes |
| Resend cooldown | 60 seconds |
| Verification attempts per code | 5 |
| Code requests per person | 5 per 15 minutes |
| Failed detail checks before a security check is required | 3 |

### Sessions by portal

| Setting | Employee Uploads | Admin |
|---|---|---|
| Standard session | 24 hours | 8 hours |
| "Keep me signed in" | Up to 30 days | Off (`allowRemember:false`) |
| Inactivity timeout | None | 30 minutes |

No remembered session can exceed `maxRememberDays: 30`.

### Prototype sign-in switch (`prototype`)

| Value | Effect |
|---|---|
| `'localhost'` (default) | Development sign-in works only on this computer. |
| `'on'` | Also works on a test server. |
| `'off'` | Production. There is no stand-in, and sign-in waits for the real API. |

**Never set `'on'` on the live site.**

## Temporary: any details sign in

`AUTH.config.prototype` is `'on'` and `acceptAnyDetails` is `true` for now. Any EPF number plus a valid-looking email address signs in to both portals as a System Administrator. The name shown is taken from the email address (`kamal.perera@...` shows as Kamal Perera). The code still appears in the on-screen Development mailbox. Set `acceptAnyDetails: false` and `prototype: 'off'` before go-live.

## Development test identities (prototype only)

These are in `data/GALLERY_AUTH_DEV.json`. They are made up for testing and are **not real employee details**. The `.invalid` domain cannot receive mail.

Do not deploy `data/GALLERY_AUTH_DEV.json` to production.

Every test password is `Test@2026`. Mobile numbers are fake, and no SMS is ever sent.

| EPF | Email | Mobile | Password | Tests |
|---|---|---|---|---|
| 000101 | ruwani.silva@slic-dev.invalid | 0700000101 | yes | System Administrator: both portals; switch email ⇄ SMS |
| 000102 | dilani.fernando@slic-dev.invalid | — | yes | Reviewer: admin, limited pages |
| 000103 | tharindu.jayasuriya@slic-dev.invalid | 0700000103 | yes | Manager and reviewer |
| 000201 | test.employee@slic-dev.invalid | 0700000201 | yes | Ordinary employee: Employee Uploads only, refused by Admin |
| 000202 | inactive.test@slic-dev.invalid | — | yes | Inactive account: always refused |
| 000203 | bounce.test@slic-dev.invalid | 0700000203 | no | Email delivery fails, so the code falls back to SMS |
| 000204 | — | 0700000204 | no | SMS only (no email on record) |
| 000205 | — | — | yes | No contact details: password sign-in only |

In prototype mode the code is not emailed or texted. It appears in a **Development mailbox / SMS** panel on the screen.

The code itself is never stored, logged or written to the console. Only a salted SHA-256 verifier is kept.

## Still required for production (backend)

1. **Sign-in API.** Build the endpoints listed at the top of `js/auth/auth.js`, plus `POST /api/auth/password` (EPF + password, through the existing employee authentication service) and channel switching (email ⇄ SMS). Then replace `devBackend` with `fetch()` calls. The UI does not change.
   - **SMS:** send through the approved SMS gateway. Keep its credentials on the server only.
2. **Employee master.** Validate against the HR employee master:
   - EPF, registered email, active status and admin roles must all come from the same record;
   - send the code only to that record's email;
   - return the same generic error for every failure.
3. **OTP on the server:**
   - generate codes with a CSPRNG;
   - store only a hashed verifier, bound to employee, portal, request, expiry and attempt count;
   - make each code single-use;
   - invalidate the previous code when a new one is issued;
   - enforce rate limits per EPF, per IP and per email delivery;
   - require CAPTCHA (the approved provider) when activity looks suspicious.
4. **Email.** Send through the approved corporate email service using the templates in `emails/`. Keep SMTP and API credentials only in backend configuration.
5. **Sessions:**
   - use HttpOnly, Secure, SameSite=Lax (or Strict) cookies, with CSRF tokens on state-changing requests;
   - keep nothing in `localStorage`;
   - enforce absolute and inactivity expiry, renewal within the maximum lifetime, logout, revocation, deactivation and role changes on every request.
   - Today the prototype keeps a session record in browser storage, and that is only a stand-in.
6. **Authorisation.** Every protected admin operation must check the caller's roles on the server. `ADM.can()` only decides what the screens show.
7. **Audit.** Write sign-in events to the central audit store. The prototype keeps them in `localStorage['slic.auth.audit']`. The events are:
   - code requested;
   - signed in;
   - failed verification;
   - session created;
   - signed out;
   - expired;
   - revoked;
   - unauthorised admin attempt.

   Never log codes.
8. **Support contact.** `AUTH.config.support` currently says "Contact your HR or Marketing administrator". Replace it with the approved support address once one is agreed.
