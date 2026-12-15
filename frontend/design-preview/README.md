# Eventora — visual direction study

Two isolated public-homepage concepts retained as design references. The user selected **Afterhours** and authorized its first implementation checkpoint on 2026-12-15. The actual application homepage and public navbar/footer now use that direction; see [the implementation record](../../docs/PROGRESS.md). These preview files remain separate from production routes and data.

Open `index.html` directly, or from this directory run `python -m http.server 5181 --bind 127.0.0.1` and visit `http://127.0.0.1:5181`. Select a concept and Desktop, Phone (390 px), or 320 px. Also resize the browser normally. Google Fonts are optional network resources; local serif/sans fallbacks remain usable.

`concepts.html` is the editable fragment. `index.html` embeds a copy for a self-contained runnable review. Keep both synchronized if revising the proposals.

## Open House

Warm, editorial, and community-oriented. Forest ink `#173D32`, warm paper `#FAF8F0`, citron `#D7EF80`, and lilac poster accents. Instrument Serif for expressive display headings, DM Sans for controls and readable operational text. A split hero, original abstract poster artwork, category links, and three event cards make discovery feel approachable. Forms and dashboards would use the same forest/paper identity, quieter sans headings, clearer grouping, and compact tables; large serif display type stays on customer/editorial surfaces.

## Afterhours

Energetic and typographic. Midnight plum `#25173E`, violet `#5A36CD`, acid citron `#D9F76B`, and pale neutral surfaces. Space Grotesk headings with DM Sans body and controls. A centered full-width hero and ticket-like event rows create a distinct rhythm. Operational screens would retain the pale surfaces, violet actions, status colors, and structured rows, with the expressive dark stage reserved for public/customer moments.

## Preview boundaries

- Cards contain explicit placeholders: no fabricated events, dates, prices, availability, endorsements, or statistics. Artwork is original decorative SVG/CSS poster/fallback exploration, not a photograph or real event cover.
- Status badges are labeled component examples, not live order states. QR presentation and scanner behavior are outside this checkpoint.
- The public homepage and event endpoint were unavailable during inspection. Existing-screen observations are based on source; no live app state is reproduced here.
- Existing destinations are retained for Home, Events, categories, Log in, Sign up, and organization lookup. In this guest preview, Create organization follows the current registration entry point (`/register`); the existing authenticated creation route remains `/organizations/new`.
- Card detail links show the existing `/events/:eventId` route pattern; actual event IDs will be bound during approved integration.
- Clicking a product link shows its destination locally. The organization lookup demonstrates its existing `/o/:slug` destination. Nothing navigates into the application, submits to an API, creates data, or performs payments.
- Mobile navigation uses native keyboard-accessible disclosure; Escape closes it and returns focus. Focus styles, non-color status labels, reduced-motion handling, and contained responsive layouts are included. This is not a full WCAG certification.
- Use the actual React/CSS Modules stack when integrating a selected direction. No UI framework, dependency, production token, or application component has been added or replaced.

## Proposed rollout after selection

1. Agree the direction; establish scoped tokens and shared controls; implement homepage and navbar with actual data and existing role visibility.
2. Discovery, event detail, public organization pages; then auth/account and organization setup forms.
3. Checkout, orders, tickets; retain current fields, actions, validation, state meanings, and QR behavior.
4. Organizer management, reports, review workspace, scanner and super-admin surfaces; then support, notifications, and remaining error/empty states.

Each checkpoint should review dependent shared-component screens, desktop/mobile rendering, keyboard access, contrast, existing route/data behavior, console errors, and relevant existing type/lint/build checks. Functional findings remain separate scoped tasks.

## Verification completed for these isolated concepts

- Both concepts were rendered in the browser at 1280 px desktop, 768 px tablet, and 390/320 px phone widths. Measured document scroll width did not exceed client width at the checked sizes. Desktop and phone JPG captures are provided; `captures.html` displays them together.
- Native mobile menu keyboard activation, Escape closure, and visible keyboard focus were checked. The preview-only organization form showed `/o/preview-society` without leaving the preview or making an API submission.
- Measured primary-button text contrast was 11.88:1 (Open House) and 14.22:1 (Afterhours); sample status text contrast was 6.45:1–7.18:1. These checks do not certify every component or state against WCAG.
- The prototype browser reported no captured console warnings or errors during review. Fonts loaded in the inspected browser.
- Production route functionality, authenticated role variations, live data, payments, camera/QR behavior, and backend workflows were not exercised. No application tests or builds were run for these standalone HTML/CSS previews.
