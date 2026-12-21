# Design Spec — Keep It Going (גיוס המונים) Page
> Created: 2026-03-27. Status: implemented.
> **Note:** The page was renamed during implementation. Route is `/ken-ze-oved`, component is `KenZeOvedPage.jsx`, content file is `kenZeOved.content.js`.

---

## 1. Purpose

A standalone fundraising page for Kfar Hirur / Joz ve Loz (ג'וז ולוז).

People arrive via a direct shared link (WhatsApp, social). The page's job:
1. Make them feel the story
2. Get them to donate or show up
3. Make them want to pass it on

This is NOT the archive, NOT the timeline. Those live elsewhere. This page is focused.

---

## 2. The Story (Framing)

**Not just the war.** Six years of COVID + wars. Every time they fell, they got back up. But it accumulates.

"Pay what you want" has been the model since day one — at the restaurant. This fundraiser is the same ask, extended outward: give what you can.

The community started in 2015 with a beach cleanup project in Atlit (Project 24 — Shai Kenigsberg + Naor Levi). That grew into Kfar Hirur, which runs Joz ve Loz — a collective restaurant in Florentine, Tel Aviv, operating on a pay-what-you-feel model for 6+ years.

---

## 3. Page Route

`/ken-ze-oved` — implemented as `KenZeOvedPage.jsx` in `src/pages/kenZeOved/`.

---

## 4. Page Structure (top to bottom)

### Block 1 — Story Header
- Large heading (right-aligned, not centered)
- 3–4 sentences: who we are, 6 years of falling and rising, where we are now
- Tone: direct, human, not NGO, not pleading

### Block 2 — Short video
The short film appears when a video URL is available.

### Block 3 — Fundraising total and actions
The live “גייסנו עד עכשיו” total appears above two buttons. The first opens the Grow payment page in §8. The second opens Ontopo for reservations.

### Block 4 — Long Emotional Text
- Full story, longer form
- Content authored separately, pulled from content layer
- `max-width: 65ch`, right-aligned body text

### Block 5 — Stories
The optional long video and three story links follow the text.

### Blocks 6–8 — Transparency, donation and sharing
The financial transparency section stays hidden until the content is ready. A second donation button opens the same Grow page. Visitors can share via WhatsApp, Facebook or Instagram, or copy the page link.

---

## 5. Visual System

Follows project taste rules (`DESIGN_VARIANCE: 8`, `MOTION_INTENSITY: 6`, `VISUAL_DENSITY: 4`).

- **Font:** Alef (already loaded)
- **Colors:** exclusively `var(--...)` tokens from `globals.css` — no hardcoded values
- **Layout:** right-aligned, asymmetric — no centered hero
- **Mobile-first:** this pass is mobile baseline only. Desktop is a separate pass.
- **Viewport:** `min-h-[100dvh]`, no `h-screen`

### Motion
- Buttons: `scale(0.98)` on `:active`, subtle magnetic pull on hover (Framer Motion `useMotionValue`)
- Blocks: staggered `fadeInUp` on scroll entry
- No `useState` for continuous animations — `useMotionValue` / `useTransform` only

---

## 6. Content Layer

Editable text comes from `page_content`. The fundraising total comes directly from Grow donations and has no manual editor field.

The editor uses `src/data/pageContent/kenZeOved.schema.js` for the current list of fields. Copy can be shared or split between Naor and Shay.

---

## 7. Architecture

Follows existing project architecture exactly:

- **Page:** `src/pages/kenZeOved/KenZeOvedPage.jsx` — owns structure and composition only
- **Resolver:** `src/pages/kenZeOved/resolveKenZeOvedPageData.js` — assembles content payload from locale and mode
- **CSS:** `src/pages/kenZeOved/KenZeOvedPage.css` — component-scoped styles
- **Static labels:** `src/content/site/he/kenZeOved.content.js` + `en/` equivalent

No new folders. No new global providers. No new app state.

---

## 8. Payment Link

`https://pay.grow.link/668e556e129d64d2d124e380300a1133-MzIyODgxNw`

Lives in `src/data/fundraising/checkout.js`, not hardcoded in a component.

### Live total and donor list (Grow webhook) — added 2026-12-21

- Grow account webhook "כפר הירעור – מונה גיוס קבוע" ("update after transaction", JSON, account-wide — Grow has no per-page filter) posts to `/api/grow/after-transaction` (`api/grow/after-transaction.js`).
- Payload (confirmed with real ₪1 payments): `webhookKey`, `transactionCode`, `paymentSum` (string), `paymentDate` (dd/mm/yy), `paymentDesc` (= page name "גיוס המונים"), `paymentSource`, payer name/phone/email/card/IP. No page ID, no signature.
- `public.kh_grow_record_donation` checks `webhookKey` against `kh_grow_private.settings.webhook_key` (set in the DB, not in git), keeps only "גיוס המונים", and stores amount, date, transaction code (dedupe key) and donor name/phone/email in `kh_grow_private.donations`. Card data and IP are never stored.
- Page total: `public.kh_grow_donation_total()` via `useFundraisingTotal` (in shekels, refreshed every minute while visible).
- Donor list: `/admin/donations` (admins only, RPC `kh_grow_donations_admin`), with CSV export — for thank-yous only, never published. Retention and disclosure are in the privacy policy (2 years after the campaign ends).
- If the Grow page is renamed or the webhook key changes, update the check in the DB function / settings row.

---

## 9. What's Explicitly Out of Scope

- Desktop layout — separate pass
- Financial transparency data — placeholder only, filled later
- Timeline / archive — lives on a different page
- Community platform / sign-up features — future

---

## 10. Open Questions (for later)

- What's the WhatsApp pre-filled message text?
- Who writes the long emotional text?
