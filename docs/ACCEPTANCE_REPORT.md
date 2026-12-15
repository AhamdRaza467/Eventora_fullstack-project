# Eventora — Browser Acceptance Testing Report (Checkpoint 4)

**Date:** 2026-12-13  
**Frontend Under Test:** Vite dev server (`http://localhost:5173`)  
**Backend Under Test:** NestJS `dist/main.js` (`http://localhost:3000/api/v1`) running against `eventora_test` (`PAYMENT_PROVIDER=mock`, SMTP → Mailpit `localhost:1025` / web `http://localhost:8025`)  
**Database Isolation:** Verified `eventora` development/production database untouched; testing ran exclusively against `eventora_test`.

---

## 1. Executive Summary

| Journey | Status | Coverage Summary |
| --- | --- | --- |
| **1. Public & Customer** | **PASSED** | Full Chromium flow (`fd48300a-c23f-49c8-b9a7-13bab802a48d`): homepage, category/search/empty filters, event detail, `/o/:slug`, 404 page, registration → negative OTP → Mailpit OTP → login → session reload → RBAC redirect, checkout validation, mock failure (`Expired`), mock success (`Paid` + QR), `/tickets`, `/notifications`, `/support` order thread creation, sign out. |
| **2. Organization Admin** | **PASSED** | Full Chromium flow (`1790da20-5ea4-4671-800a-5afdcd812092`): `/organizations`, org creation (`QA Builders Guild`), workspace switcher, add/validate admin, draft creation, publish preconditions, over-capacity rejection (`409`), publish, immutable field locks + venue edit, scanner assign/revoke/negative check, event orders, reports/buyers (no email PII), needs-review view, support inbox reply + `IN_PROGRESS`/`RESOLVED` transitions. |
| **3. Scanner** | **PASSED** | Full Chromium flow (`ebb93189-462b-4551-8eae-0f8a634a6921`): role-aware `Scanner` link visibility, `/scanner` list + live window badges, single-event lookup, QR PNG image upload (`VALID`), manual fallback (`ALREADY_USED`, `INVALID`, `WRONG_EVENT`, outside-window `NOT_ELIGIBLE`, unassigned `404` + `NOT_ASSIGNED`). |
| **4. Super Admin** | **PASSED** | Full Chromium flow (`78178d84-732d-4677-93a9-65067f7e0392`): `Super Admin` visibility, `/admin/organizations` list & filters, `Suspend` → verified blocked org event/ticket/scanner UI + `409 ORGANIZATION_SUSPENDED` checkout block + active scanner check-in still allowed (`VALID`) → `Reactivate` restoration verified on `/scanners`. |

*(Responsive guest checks at `1280x800` and `375x812` across `/`, `/events`, `/login`, and mobile drawer `#mobile-nav-drawer` also passed in Checkpoint 3.)*

---

## 2. Test Data Used (`eventora_test` Only)

| Account / Entity | Role / Details | Provisioning Method |
| --- | --- | --- |
| `superadmin@eventora.local` (`QA Super Admin`) | `SUPER_ADMIN` | `backend/scripts/seed-super-admin.mjs` (`--env-file=.env.test`) |
| `demo.organizer@eventora.local` (`Demo Organizer`) | `ORG_ADMIN` of `Eventora Campus Society` & `QA Builders Guild` | `seed-demo.mjs` + Journey 2 UI |
| `demo.customer@eventora.local` (`Demo Customer`, roll `BSCS-2026-101`) | Customer | `seed-demo.mjs` |
| `demo.scanner@eventora.local` (`Demo Scanner`) | Active scanner on `Eventora Campus Summit` & `QA Live Gate Workshop` | `seed-demo.mjs` + Journey 2 UI |
| `qa.buyer@eventora.local` (`QA Browser Buyer`, roll `BSCS-2026-999`) | Registered customer; added `ORG_ADMIN` on `QA Builders Guild`; revoked scanner history on `QA Live Gate Workshop` | Journey 1 `/register` + Mailpit OTP `344462` + Journey 2 UI |
| `Eventora Campus Society` (`33bad563-26dd-4f59-9e86-b1412916f319`) | Slug `eventora-campus-society`, event `Eventora Campus Summit` (`36a6254c-8841-459f-b34a-44ecab0578e2`, future start) | `seed-demo.mjs` |
| `QA Builders Guild` (`dc9ffc7b-8250-4f8b-9c9e-40ac5475b7cd`) | Slug `qa-builders-guild`, event `QA Live Gate Workshop` (`2dd07eb9-13ad-4d2b-9109-2894d0a158cf`, `SEMINAR`, open check-in window, `Workshop Pass` PKR `500` × `10`, venue `Lab 204 Annex`) | Journey 2 UI |
| Customer Orders / Tickets / Support | `qa.buyer` orders `36cc99ef-...` (`Expired`) & `34eac83a-...` (`Paid`, Ticket `56400385-...`, Support `24dc1849-...`); `demo.customer` order `b9befd23-2e76-4887-b578-b6e0c48d7f63` (`Paid` `Workshop Pass` × 2: `Gate Guest One` `85b12393-...`, `Gate Guest Two` `62978e3f-...`) | Journeys 1 & 3 prep |

---

## 3. Detailed Journey Results

### Journey 1 — Public & Customer (`PASSED`)
Verified via Chromium (`fd48300a-c23f-49c8-b9a7-13bab802a48d`, `BROWSER_HOST_FACTS`: `http://localhost:5173`, `blocked_origins: none`):
- Homepage featured events/orgs + guest nav hiding (`Scanner`/`My Orders`/`Super Admin` absent).
- Category link (`/events?category=TECHNOLOGY`), search (`Summit`), empty filter (`NonExistentXYZ`), `Clear`, event detail tiers, `/o/eventora-campus-society`, `/qa-missing-route` 404.
- Register → invalid OTP `000000` (`400 INVALID_OTP`) → Mailpit OTP `344462` → Login → `/account` reload persistence → `/admin/organizations` unauthorized redirect to `/account` → Sign out.
- Checkout empty attendee validation → mock payment failure (`36cc99ef-...` immediately `Expired` / `"Closed Without Payment"`) → `VIP Pass` mock payment success (`34eac83a-...` immediately `Paid` + `Active Pass` QR without reload) → `/tickets/56400385-...` → `/notifications` (`2` unread) → direct `/support` order selector & thread `24dc1849-...`.

### Journey 2 — Organization Admin (`PASSED`)
Verified via Chromium (`1790da20-5ea4-4671-800a-5afdcd812092`, `BROWSER_HOST_FACTS`: `http://localhost:5173`, `blocked_origins: none`):
- Signed in as `demo.organizer@eventora.local`; confirmed `Scanner` & `Super Admin` hidden.
- Created `QA Builders Guild` (`/o/qa-builders-guild`), tested `.workspaceToolbar` switching with `Eventora Campus Society`.
- Tested invalid admin email (`nonexistent.qa@eventora.local` → `404 USER_NOT_FOUND`) and added `qa.buyer@eventora.local` as `Organization Admin`.
- Created draft `QA Live Gate Workshop` (`Lab 204`, `2026-12-13T03:20`–`07:00`, capacity `10`): verified publish failure before ticket types (`409 NO_TICKET_TYPES`), over-capacity ticket failure (`qty=25` → `409 CAPACITY_EXCEEDED`), added `Workshop Pass` (`PKR 500`, qty `10`), published (`200`), confirmed `Title`/`Category`/`Cover`/`Description` disabled while updating `Venue` → `Lab 204 Annex`.
- Verified scanners: nonexistent email (`404`), assigned `demo.scanner@eventora.local` (`Active`), assigned & revoked `qa.buyer@eventora.local` (`Revoked` history preserved).
- Verified `Eventora Campus Society` event orders (`Paid`/`Expired`), reports/buyers (`PKR 6,500`, `3` sold, `0.00%` attendance prior to Journey 3, NO purchaser email column), `Needs-Review Orders` (`Queue Clear`), and Support Inbox reply + `IN_PROGRESS` → `RESOLVED` transitions on thread `24dc1849-...`.

### Journey 3 — Scanner (`PASSED`)
Verified via Chromium (`ebb93189-462b-4551-8eae-0f8a634a6921`, `BROWSER_HOST_FACTS`: `http://localhost:5173`, `blocked_origins: none`):
- Signed in as `demo.scanner@eventora.local`; confirmed `Scanner` link visible in Menu (`Super Admin` hidden).
- `/scanner` listed `QA Live Gate Workshop` (`"Scan Window Open"`) and `Eventora Campus Summit` (`"Window opens 2h before start"`).
- `/scanner/2dd07eb9-...` (`QA Live Gate Workshop`):
  - **QR Image Upload (`qa-gate-ticket-1.png`):** `VALID` (`Valid Ticket — Checked In`, `Gate Guest One`, `Workshop Pass`, `BSCS-2026-101`, `POST /checkin/scan` → `200`).
  - **Duplicate Manual Scan:** `ALREADY_USED` (`Previously scanned ...`, `Checked in by Demo Scanner`, `200`).
  - **Tampered Input:** `INVALID` (`Signature mismatch or unrecognized ticket credential`, no PII, `200`).
  - **Summit Ticket on Workshop Event:** `WRONG_EVENT` (`This valid ticket belongs to a different Eventora event`, no PII, `200`).
- `/scanner/36a6254c-...` (`Eventora Campus Summit`): outside 2h window badge `"Window opens 2h before start"`; manual scan → `NOT_ELIGIBLE` (`200`).
- `/scanner/11111111-1111-4111-8111-111111111111`: `GET /scanner/events/:eventId` → `404 ASSIGNMENT_NOT_FOUND` + warning banner; manual scan → `NOT_ASSIGNED` (`200`).

### Journey 4 — Super Admin (`PASSED`)
Verified via Chromium (`78178d84-732d-4677-93a9-65067f7e0392`, `BROWSER_HOST_FACTS`: `http://localhost:5173`, `blocked_origins: none`):
- Signed in as `superadmin@eventora.local`; confirmed `Super Admin` header tag/nav + footer link visible (`Scanner` hidden).
- `/admin/organizations`: listed both orgs (`Active`, `1` event each), tested `Suspended`/`Active`/`All` filters, clicked `Suspend` on `QA Builders Guild` (`200`, badge `Suspended`).
- **Verified Suspension Rules Across Roles:**
  - `demo.organizer`: Org overview, Manage Events, and Event Manage pages all displayed `"Organization Suspended"` banner with creation/edits disabled (`Cancel Event`, `Event Orders`, `Scanners`, `Reports & Buyers` stayed readable/accessible). `EventScannersPage` displayed `"Organization Suspended"`, preserved historical assignments, and disabled email input, `Assign Scanner`, and `Revoke` buttons.
  - `qa.buyer`: Checkout on `QA Live Gate Workshop` returned **`409 ORGANIZATION_SUSPENDED`** with inline banner.
  - `demo.scanner`: Scanning reserved `Gate Guest Two` ticket (`62978e3f-...`) on suspended `QA Live Gate Workshop` returned **`200 VALID`** (`Valid Ticket — Checked In`), proving existing check-in continues per `FR-ADMIN-06`.
- **Restoration:** `superadmin` reactivated `QA Builders Guild` (`200`, status `Active`); `demo.organizer` confirmed `"Organization Suspended"` banner cleared and assign/revoke inputs re-enabled.

---

## 4. Bugs & UI/UX Observations Found (Zero Edits Made)

### Critical / High Functional Bugs
- **None observed** across Journeys 1–4.

### Medium / Low Bugs & UI/UX Observations (Updated After Checkpoint 5)
1. **Stale post-logout `from` redirect across accounts (Medium — Routing UX, observed in Journey 3) — RESOLVED in Checkpoint 5:** When `demo.organizer` signed out from `/organizations/33bad563-.../support/24dc1849-...` and `demo.scanner` subsequently signed in at `/login`, the app previously redirected `demo.scanner` to the organizer's prior support route (`404`). Fixed in `AuthProvider`, `RouteGuards`, `LoginPage`, `AccountPage`, `Layout`, and `auth-redirect.utils.ts` via `suppressNextFromCapture`, `previousUserEmail`, and `resolvePostLoginPath()` while preserving same-session guest checkout/protected redirects.
2. **Header nav collapses to drawer at ~853px CSS / Windows 150% DPI (`1280x800` window) (Low — Responsive UX, observed in Journeys 2 & 3) — RESOLVED in Checkpoint 5:** Moved mobile drawer breakpoint in `Layout.module.css` from `max-width: 900px` to `max-width: 767px` and tuned responsive compact header spacing (`<= 1120px`) so `853px` CSS (`1280px` at 150% DPI) renders inline desktop navigation while `375px` preserves `#mobile-nav-drawer`.
3. **Table horizontal scrolling / right-edge clip inside containers at `1280x800` (`AdminOrganizationsPage`, `EventScannersPage`, Journeys 2 & 4) — RESOLVED in Checkpoint 5:** Updated `AdminOrganizations.module.css` and `Checkin.module.css` with wrapped text cells (`overflow-wrap: anywhere`), compact responsive cell padding, and non-clipping `width: 1%; white-space: nowrap` right-aligned action cells.
4. **Raw uppercase result code badges on Check-in Result Card (`ScannerEventScanPage.tsx`, Journey 3) — RESOLVED in Checkpoint 5:** Added `CHECKIN_SCAN_RESULT_LABELS` and `formatCheckinScanResult()` in `status-labels.ts` and updated `ScannerEventScanPage.tsx` (`Valid Pass`, `Already Used`, `Invalid QR`, `Wrong Event`, `Not Eligible`, `Not Assigned`) while keeping internal `CheckinScanResult` enum handling intact.
5. **Minor Customer UI Details (Journey 1) — PARTIALLY RESOLVED in Checkpoint 5:**
   - Filter reset button renamed from `Clear` to `Reset` (`EventsDiscoveryPage.tsx`) — **Resolved**.
   - `/support` order dropdown now includes ticket tier name when available (`MySupportPage.tsx`) — **Resolved**.
   - `QrCodeCanvas` renders a base64 PNG `<img>` rather than `<canvas>` — **Deferred / Minor** (functional visual QR display already confirmed).

---

## 5. Browser Console & Network Diagnostics

- **Runtime/Console Errors:** `0` uncaught JS/React console errors across all 4 journeys.
- **Network Statuses:** All valid flows returned `200`/`201`. Only expected/intentional non-2xx responses occurred: initial guest `/auth/refresh` (`401`), negative tests (`400 INVALID_OTP`, `404 USER_NOT_FOUND` ×2, `409 NO_TICKET_TYPES`, `409 CAPACITY_EXCEEDED`, `404 ASSIGNMENT_NOT_FOUND`, `409 ORGANIZATION_SUSPENDED`), plus the `404` from the stale multi-account redirect in Journey 3 noted in §4.1.

---

## 6. Remaining Acceptance Gaps

1. **`REVIEW_REQUIRED` / Manual Refund Browser Flow:** The `Needs-Review Orders` queue rendered cleanly as empty; interactive `Issue Tickets`, `Start Manual Refund`, and `Mark Refund Completed` UI buttons were not triggered live in Chromium because no order entered `REVIEW_REQUIRED` during normal mock flows (verified in backend PostgreSQL E2E tests).
2. **Live Camera Stream QR Scan:** QR image PNG upload (`html5-qrcode`) and manual QR entry were verified; live physical webcam streaming (`Start Camera Scan`) could not be exercised in headless Chromium.
3. **Live JazzCash Sandbox Transactions:** Intentionally skipped per Checkpoint 4 rules (`MockPaymentProvider` only); live JazzCash Sandbox awaits vendor credentials and `V1`–`V8` verification.

---

## 7. Checkpoint 5 — Re-Verification Results

Verified in Chromium (`797a86b2-dc0b-460f-9250-3d319464cbef`, `BROWSER_HOST_FACTS`: `http://localhost:5173`, `blocked_origins: none`, `0` console errors, `0` unexpected failed HTTP requests) plus frontend build, lint, and Node unit assertions:
- **Multi-account redirect isolation:** Signed in as `demo.organizer` on `/organizations/.../support/...`, signed out, and signed in as `demo.scanner` → landed on `/account` (`404` absent).
- **Same-session guest redirect preserved:** Visited `/events/2dd07eb9-.../checkout` unauthenticated → redirected to `/login`, signed in as `qa.buyer` → returned to `/events/2dd07eb9-.../checkout`.
- **Responsive header & tables (`1280x800`, `853x600`, `375x812`):** Inline desktop navigation stayed visible on `/admin/organizations` and `QA Builders Guild` Scanners page at both `1280x800` and `853x600` (150% DPI equivalent), `Suspend` / `Revoke` / `History kept` actions fit without horizontal clipping or page overflow, and `375x812` mobile retained `#mobile-nav-drawer` with `0` horizontal overflow.
- **UI consistency:** Tampered QR scan rendered `Invalid QR` badge in both Latest Scan Result and Recent Session Scans; `/events` filter reset button reads `Reset` and clears active query text; `/support` order selector displays ticket tier names (`VIP Pass`, `Standard Pass`).
