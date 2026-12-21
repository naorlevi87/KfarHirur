# Development Log

---

## 2026-12-21

**Built / changed:**
- Grow (Meshulam) fundraising integration rebuilt simply, from real data: a ₪1 test payment showed the actual "update after transaction" webhook payload (JSON; `webhookKey`, `transactionCode`, `paymentSum`, `paymentDate`, `paymentDesc` = page name, payer details; no page ID, no signature)
- Live receiver `api/grow/after-transaction.js` for the existing Grow hook "כפר הירעור – מונה גיוס קבוע": DB checks the webhook key, keeps only "גיוס המונים", stores amount/date/transaction code + donor name/phone/email (never card/IP) in `kh_grow_private.donations`; the ken-ze-oved "גייסנו עד עכשיו" line reads the live total. Verified end-to-end with a real ₪1 (counted)
- `/admin/donations` donor list for thank-yous (admin-only RPC, CSV export); privacy policy updated to disclose donor data, Grow as processor, 2-year retention
- Fixed: logged-out users on `/admin`, `/profile` etc. got a blank page instead of a redirect to `/login` (AuthContext role loader)
- Removed ChatGPT's parallel, never-enabled Grow receiver code (~3,000 lines: `server/grow/`, other `api/grow/*` endpoints, scripts, tests, docs) and its two dependencies

**Open / deferred:**
- ChatGPT's Grow DB objects (8 extra tables in `kh_grow_private`, `kh_grow_gateway` schema, `kh_grow_*_v1` functions, role `kh_grow_ingest`, 2 Vault secrets) left in place by decision — unused and harmless
- Refunds are not deducted automatically; Grow's refund notification format is unknown
- Only one agent should push Grow code to `main` — ChatGPT and Claude worked on it in parallel today and collided

---

## 2026-04-05

**Built / changed:**
- Admin pages wrapped in MainLayout (SiteHeader + HamburgerMenu visible in admin)
- HamburgerMenu: open/close animation, opens below header, z-index above preview card, `inert` replacing `aria-hidden`
- Timeline pan clamped (canvas always covers 70% viewport), manual pointer handlers replacing Framer Motion drag
- Timeline node tap: only zooms when needed to reveal next tier, not on every tap
- Timeline state resets on menu navigation, animations preserved for expand/close (`state.menuNav` key pattern)
- `useTimelineItems` module-level cache — remounts within same session skip Supabase fetch
- `clampPan` consolidated to `timelineUtils.js` (was duplicated in 3 places)
- Hint string moved to content layer (`timelineUi.hint`)
- Dead files removed: `TimelineItemView.jsx`, `AdminPage.jsx`, `AdminPage.css`
- `timelineItems` export removed from content file (superseded by Supabase)
- Docs restructured: renamed to `architecture.md` / `workflow.md` / `voice.md`, TIMELINE.md moved to `docs/features/timeline.md`, obsolete plans and specs deleted
- End-of-day cleanup command rewritten: cleaner structure, added accessibility check, build check, daily log
- `architecture.md` updated: `/privacy`, `/profile`, `AuthModal`, `ProfilePage`, embed block types, `ProtectedRoute` patterns — all were missing
- 4 lint errors fixed (`setState` in effects — eslint-disable with comment)

**Open / deferred:**
- `docs/features/ken-ze-oved.md` has open questions: "תבואו אלינו" destination, video content, financial transparency data
- Shay (`sknic83@gmail.com`) still needs to create account and be granted admin role via `user_roles`
