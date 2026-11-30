# API contract (Somos Panas)

Fastify serves JSON under `/api`. The public origin is `somospanas.com`, group sites use `<slug>.somospanas.com`, and every meetup has `https://<subdomain>.somospanas.com`. `fiestapay.somospanas.com` is no longer a site: it is a meetup address when chosen, and otherwise its pages redirect to the root while its historical API and webhook keep working. Mutations require an allowed browser origin.

## Host discovery (NAP-S2)

- `GET /api/host-info` on every host returns exactly one of `{kind:'root'}`, `{kind:'legacy'}`, `{kind:'site',slug}`, `{kind:'event',slug,subdomain}`, `{kind:'free',label}` or `{kind:'reserved',label}`.
- On an event host, `/api` only exposes that event's public/organizer routes, plus `/api/host-info`, `/api/capabilities`, `/api/avatar-session*`, `/api/avatar-reports` and `/api/avatars`. Another event slug returns 404.
- A free or reserved host serves the SPA and `/api/host-info`; no other API route is exposed.
- Exactly on `fiestapay.somospanas.com`, GET/HEAD pages answer `302` to `https://somospanas.com` unless a meetup already uses the `fiestapay` subdomain, in which case the host resolves as that event. `/e/<slug>` with a subdomain goes to the meetup address. `/api`, `/api/paypal/webhook` and `/media/avatar` are not redirected. There is no environment flag; `localhost` in development/tests remains the internal legacy host without redirect.

## Accounts and sites

- `POST /api/accounts/register`, `POST /api/accounts/verify`, `POST /api/accounts/login`, `POST /api/accounts/logout`, `GET /api/accounts/me`.
- `POST /api/sites` (root, verified account): `{slug, displayName}` -> `{site, handoff}`.
- `POST /api/sites/handoff` (site host): redeems the one-use handoff code.
- `GET /api/site/profile`, `GET /api/site/settings`, `PUT /api/site/settings` (site admin).
- `PATCH /api/site/events/:slug/visibility` (site admin): `{visibility}`.
- `GET /api/site/events/:slug` (site admin): private event of that site.

## Public directory and events

- `GET /api/portal/events` (root): public events only.
- `POST /api/events` (root) accepts optional `avatarId` from the ready catalog; unknown or unready ids return `400 avatar_unknown`. `PUT /api/events/:slug/avatar-choice` body `{avatarId|null}` with `X-Fiesta-Admin-Key` changes the avatar that receives guests; `null` restores the default.
- `POST /api/events` (root) also accepts optional `preferredSubdomain`; the server assigns `subdomain` (with suffix 2, 3… when reserved or taken) and returns `subdomain`/`publicUrl` in the event and dashboard. New root meetups use provider `none`: quote/order/capture answer 409 and attendance still works. The legacy host keeps `paypal_sandbox`.
- `POST /api/events` and `PUT /api/events/:slug` accept `paymentMethods` (plain text, trimmed, max 500; empty becomes `null`) and `guestList` (`private` default on create, or `participants`). Omitted `guestList` on update keeps the stored mode. Event responses include `paymentMethods` and `guestList`.
- `GET /api/events/:slug`, `POST /api/events/:slug/join`, `POST /api/events/:slug/rsvp`, `POST /api/events/:slug/unlock`.
- `POST /api/events/:slug/paid` (guest session, event host): requires a `yes` RSVP for that meetup and provider `none`; sets `paid_declared_at` once (idempotent) and returns `{guest}`. A PayPal meetup returns `409 {error:'paid_not_available'}`; no session returns 403.
- `POST /api/events/:slug/guests/:guestId/paid-confirm` (organizer, `X-Fiesta-Admin-Key`; same authorization as block/remove): body `{confirmed: boolean}` sets or clears `paid_confirmed_at`, returns `{guest}` and writes an audit entry.
- `GET /api/events/:slug/guest-list` (organizer or joined guest): only when `guestList` is `participants`, otherwise `403 {error:'guest_list_private'}`; a non-participant gets `403 {error:'not_participant'}`. Returns `{guests:[{name, companions, paidConfirmed}]}` with only `yes` guests, excluding removed or blocked people and never exposing ids, sessions or `paid_declared_at`.
- `GET /api/events/:slug/dashboard` includes `paidDeclaredAt` and `paidConfirmedAt` per guest.
- `POST /api/events/:slug/quote`, `POST /api/events/:slug/orders`, `POST /api/orders/:orderId/capture`, `GET /api/orders/:orderId`.
- `POST /api/events/:slug/confirm`, `POST /api/events/:slug/close`, `POST /api/demo`, `POST /api/demo/reset`.
- `POST /api/paypal/webhook` verifies the PayPal signature before applying a capture or refund.
- Moderation and recovery routes remain limited to the organizer and keep the existing event access checks.

## Napster avatar

- `POST /api/avatar-session` body `{lang, intent?, eventSlug?, avatarId?, mode?}` -> `{token, handle, visitor, lang, agent, avatar?, socketUrl?, greeting?}`.
  - `avatarId` must be a ready catalog id; unknown ids return `400 avatar_unknown`. On an event host the event comes from the Host and any other `eventSlug` is 404.
  - Guest priority: ready organizer photo, then `events.avatar_id`, then the default. A client `avatarId` never changes a guest's avatar.
  - The response `avatar` is `{id, firstName, previewUrl}`; for an event photo it is `{id:'event', firstName, previewUrl:null}`.
  - `mode:'video'` (default) creates a WebRTC connection and returns `greeting` (the text formerly sent as `initialSpeech`) without sending `initialSpeech` on the connection. The web sends `greeting` as a system message with `trigger_response: true` on `readyVideo`, `video_failed` or after 40 seconds. `mode:'text'` keeps `initialSpeech` on the connection and returns no `greeting`; it also returns the server-decoded socket URL.
  - The server decides `visitor` from the host, account and event access rules. It returns only the short-lived single-use token and an opaque handle.
  - When the event has a ready custom avatar, `agent` is `"custom"`; otherwise `"default"`.
- `POST /api/avatar-session/end` body `{handle}` -> 204, idempotent.
- `GET /api/avatars` returns ready catalog entries `{id, firstName, displayName, gender, previewUrl, loopUrl, tags, napsterTags, default}` without agent ids; it is public on root, legacy, site and event hosts.
- `suggest_avatars` is creator-only and takes `{tag}` from the closed `AVATAR_TAGS` list; the web highlights matches, `recommendAvatarId` proposes the host (organizer tags, then `napsterTags`, then default) and the person chooses. It is one of nine implicit tools with closed schemas.
- `POST /api/avatar-reports` accepts a consented `diagnostic` or `report` body with `visitor`, `page`, `lang`, `agent?`, `events[]` and, for reports, `transcript[]`/`note?`. The response is `{ok:true, ref}`; the body limit is 64 KB, the route is rate-limited, the global storage cap returns 429, and the conversation is never written to the server log. Reports are deleted after 14 days.
- `GET /api/capabilities` reports `paypal`, `paymentProvider`, `avatar` and `email`; it never announces an unconfigured provider.

## Organizer photo avatar

These routes require `X-Fiesta-Admin-Key` for the event.

- `POST /api/events/:slug/avatar` body `{consent:true, firstName, photo}` where `photo` is a JPEG/PNG data URL. The route accepts up to 7 MB of JSON and 5 MB of decoded image, stores it temporarily and starts a Napster companion v1. Response `{status, firstName, ready}`.
- `GET /api/events/:slug/avatar` returns `{status, firstName, ready}`. While `generating`, it checks Napster at most once every 10 seconds; when ready it creates the event's two agents, clears the photo and returns `ready`.
- `DELETE /api/events/:slug/avatar` deletes the event agents and the row, returning to the general avatar.
- `GET /media/avatar/:token` serves the JPEG/PNG only while it exists, with `Cache-Control: no-store`; afterwards it returns 404.
- The custom-avatar cap is 15 events; exceeding it returns `409 avatar_limit`.

## Shared shapes and limits

Amounts are integer cents computed on the server. The quote and order contracts live in `packages/shared`. Tests use fake payment and avatar adapters; browser input cannot select them. Missing PayPal or Napster configuration keeps the manual flows available and reports the corresponding capability as false.
