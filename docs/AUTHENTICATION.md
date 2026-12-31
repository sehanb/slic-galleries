# Sign-in for the Admin Portal, Employee Uploads and open-competition participants

The .NET API (`AuthService`, `AuthController`) handles every sign-in; React only shows the forms
(`frontend/src/components/SignInPanel.jsx`). Sessions are separate HttpOnly cookies per portal (`admin`, `employee`,
`participant`); nothing about the session is kept in browser storage. Every protected request checks the caller's roles on
the server — `can()` in React only decides which buttons are shown.

| Portal | Login route | After sign-in |
|---|---|---|
| Admin | `/admin/login?next=…` | `next` when the person's roles allow that page, otherwise the dashboard |
| Employee Uploads | `/employee/login?next=…` | `next` — event and internal-competition QR links keep their destination (`/employee/upload?event=…`, `/employee/entry?competition=…`), otherwise the dashboard. A QR destination that is open or upcoming is previewed on the sign-in page |
| Open competition participant | on the competition page (`/submit/open-competition/<slug>`) | CAPTCHA, then a one-time code to the mobile number; a 2-hour participant session holding only the verified contact |

Employees and administrators sign in with **EPF number + password** (the existing employee authentication service) or
**"Don't have a password? Sign in with OTP"**: EPF number + registered e-mail or mobile; the code goes only to the contact on
record. Employees may tick "Keep me signed in" (30 days); admin sessions end after 30 minutes of inactivity.

## API

| Endpoint | |
|---|---|
| `POST /api/auth/password` | EPF + password (+ `remember` for the employee portal) |
| `POST /api/auth/otp/request`, `POST /api/auth/otp/verify` | employee / admin one-time code |
| `GET /api/auth/captcha`, `POST /api/auth/participant/otp/request`, `POST /api/auth/participant/verify` | open-competition participant |
| `GET /api/auth/session?portal=…`, `POST /api/auth/logout?portal=…` | who is signed in; sign out |

Codes: 6 digits, 5 minutes, limited attempts; only a hashed verifier is kept; a new code replaces the previous one; repeated
failed sign-ins are rate-limited ("Too many attempts. Please wait a few minutes and try again."). Codes are never logged.

## Not connected in this phase

The SLIC employee authentication service, e-mail and SMS delivery are **not connected**. Outside Development those calls
return 503 — nothing is simulated in production.

In the **Development** environment with `Auth:DevelopmentSignIn = true`, the API uses the made-up identities in
`dev/GALLERY_AUTH_DEV.json` (password `Test@2026`) and returns the one-time code in the response. The screens show it in a
panel marked **"Development code — no real SMS is sent"** (participants) or the development mailbox (employees /
administrators); it is never presented as a real e-mail or SMS.

`GALLERY_AUTH_DEV.json` is development-only: it contains no real employee details or production credentials (the
`.invalid` e-mail domain cannot receive mail) and must never be deployed.

| EPF | Role in the test data |
|---|---|
| 000101 (SAMPLE-RS) | System Administrator — both portals |
| 000102 (SAMPLE-DF) | Reviewer — admin (limited pages) and employee portal |
| 000103 (SAMPLE-TJ) | Manager and reviewer |
| 000201 | Ordinary employee — employee portal only, refused by the admin portal |
| 000202 | Inactive — always refused |
| 000203 / 000204 / 000205 | e-mail fails → SMS / SMS only / password only |

## Still required for production

1. Connect `POST /api/auth/password` to the existing employee authentication service, and the one-time codes to the approved
   corporate e-mail service (templates `emails/otp-code.html`, `emails/otp-code.txt`; subject *SLIC General Galleries –
   Verification Code*) and SMS gateway — credentials only in server configuration.
2. Validate EPF, contact, active status and roles against the HR employee master; return one generic error for every failure.
3. Replace the arithmetic CAPTCHA with the approved provider (token verified on the server before a code is sent).
4. Write sign-in events to the central audit store; agree the support contact shown on the sign-in screens.

## Employee sign-in: AD, Employee Details API and employee synchronization

One workflow serves the Admin and Employee portals (`AuthService` → `EmployeeSyncService`). It is used whenever the
`GALLERY_AUTH_DEV.json` test identities are off (`Auth:DevelopmentSignIn = false`).

| Step | Production mode | Development mode |
|---|---|---|
| Credentials | AD Login API (`AdAuthenticationService`) | `EmployeeAuthentication:DevelopmentCommonPassword` (never accepted in Production) |
| Employee details | Employee Details API, header `X-Api-Key` = `employeDetailsApiKey` from `GALLERY_SETTINGS`, `includePhoto=false` | same |
| Checks | `success`, `data.verified`, `data.person`, `employment.employeeNumber` = the entered number, `employment.isActive` (and `account` / `directory` `isActive` when given) | same |
| Mapping (`employment.costCenter`, trimmed, exact) | 1. active department by `department_name` → branch = Head Office; 2. active branch by `branch_name`, no department (names compared ignoring upper / lower case); 3. none → sign-in refused, cost centre shown | same |
| Synchronization | `GALLERY_EMPLOYEES` insert or update by `epf_no` = `employeeNumber` (`employee_name` = `displayName`, `email` = `userPrincipalName`, `mobile_no` = `telephone`, branch, department, `ACTIVE`) | same |
| Portal | Admin: an active `GALLERY_ADMIN_USERS` role, else `ADMIN_ACCESS_DENIED`; Employee: an active employee | same |

- A confirmed *not found / not verified / inactive* answer sets an existing employee `INACTIVE` (no row is created) and ends
  their open sessions on the next request. Timeouts, network errors, a rejected key, HTTP 5xx or an unreadable response answer
  `EMPLOYEE_API_UNAVAILABLE` and never change the status. An unmapped cost centre is not treated as a leaver.
- Error codes (`{ "error", "code" }`): `INVALID_CREDENTIALS`, `EMPLOYEE_NOT_FOUND`, `EMPLOYEE_INACTIVE`, `EMPLOYEE_NOT_VERIFIED`,
  `COST_CENTER_NOT_FOUND`, `HEAD_OFFICE_NOT_CONFIGURED`, `EMPLOYEE_API_UNAVAILABLE`, `DATABASE_UNAVAILABLE`, `ADMIN_ACCESS_DENIED`.
- Passwords, the common password, the API key, connection strings and API responses are never logged or stored.
- Employee API roles (`account.role`) are ignored; gallery roles come only from `GALLERY_ADMIN_USERS`.
- OTP sign-in is unchanged (development codes only).

### Configuration

`appsettings.json` is the only settings file: `ApplicationSettings:Mode` (`Development` or `Production`), `Auth:DevelopmentSignIn`
(`false`: the GALLERY_AUTH_DEV.json test identities are off; the regression runner turns them on for its own scratch run), `ConnectionStrings:OracleConnectionDev` / `OracleConnectionProd`,
`EmployeeAuthentication` (`AdLoginApiUrl`, `EmployeeDetailsApiUrl`, `DevelopmentCommonPassword`, `RequestTimeoutSeconds`).
`EmployeeDetailsApiUrl` is the address up to `people/`: the entered EPF number is added after it (`GET …/people/{epf}?includePhoto=false`, header `X-Api-Key`). `AdLoginApiUrl` is called with `POST` and the JSON body `{ "UserName": "<epf>", "Password": "<password>" }`: HTTP 2xx = accepted (unless the body has `"success": false`), 400 / 401 / 403 = wrong credentials, anything else = temporarily unavailable.

Put real values in user secrets or server environment variables, e.g. `ConnectionStrings__OracleConnectionProd`,
`EmployeeAuthentication__DevelopmentCommonPassword`. Start-up refuses only an unknown mode. Production mode = `OracleConnectionProd` + AD login; everything else works as in Development. In Production mode
`DevelopmentCommonPassword` is ignored even when it is set: only AD checks passwords. `OracleConnectionFactory` is the only code that picks the connection (no fallback from production to development).

### Pending integration

- **AD Login API response** — success is read from the HTTP status (see above); confirm how the API reports a wrong password.
- **Employee Details API** — confirm that `includePhoto=false` is accepted.
- **Oracle** — `OracleEmployeeStore` (parameterized SQL, `MERGE` on `epf_no`) covers sign-in synchronization; all gallery data is in Oracle.
- **Department cost-centre codes** — departments match on `department_name` (exact, case-insensitive), so each name must equal
  the HRIS cost centre (e.g. `ICT`).

## Oracle

Nothing about sign-in changes with the Oracle provider: AD and Employee Details API checks are the same, employee rows are
synchronised into `GALLERY_EMPLOYEES` (one array-bound MERGE for manager lists), and no password, one-time code or session
token is stored in Oracle. The development test identities are in `dev/GALLERY_AUTH_DEV.json` (`Auth:DevFile`; used only when
`Auth:DevelopmentSignIn` is on in Development / UAT; never deployed — the publish script refuses it) and are never imported
into Oracle. Production mode refuses the development common password and development sign-in at start-up. Sign-in endpoints are additionally limited to 60 requests per minute per client address.
