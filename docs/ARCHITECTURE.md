# Architecture

The same-origin React interface calls a Fastify API backed by PostgreSQL. Cloudflare fronts the Nginx virtual host on Contabo. The database has no published port. API and database run in independent containers with persistent storage isolated from other applications.

```mermaid
flowchart LR
  Browser[Browser / React SPA] --> CF[Cloudflare HTTPS]
  CF --> Nginx[Nginx virtual host]
  Nginx --> API[Fastify API]
  API --> DB[(PostgreSQL)]
  API --> Napster[Napster Omniagent]
  Browser -->|short-lived token| Napster
```

## Napster connection flow

```mermaid
flowchart LR
  SPA[Web SPA] -->|POST /api/avatar-session| API[Fastify API]
  API -->|"POST /public/agents/{id}/connections"| Napster[Napster API]
  Napster -->|single-use token + connection id| API
  API -->|token, handle, visitor, lang, agent, avatar| SPA
  API -.->|connection id kept server-side| API
  SPA -->|Web SDK init getToken| SDK[Napster Web SDK]
  SDK <-->|WebRTC or WebSocket| Napster
  Napster -->|implicit tool call| SPA
  SPA -->|closed-list validation + UI action| UI[UI]
  UI -->|final click by the person| Person[Person]
```

The server creates the connection with `X-Api-Key`; the browser never sees the key. Video uses WebRTC with `videoPolicy: "deferred"`; text uses WebSocket with `modality: "text"`. The Web SDK receives only a short-lived single-use token. Implicit tool calls are validated against closed schemas and per-visitor allowlists before the UI highlights or fills anything. The person always performs the final action; the avatar never publishes, pays, confirms, deletes or sends messages.

With deferred video, `POST /api/avatar-session` no longer sends `initialSpeech` over the video connection. It returns a `greeting` string instead. The web opens the session, preloads the SDK and the photo without opening a session, and passes `agent.photoUrl` in `init`. When `readyVideo` arrives it sends the greeting as a system message with `trigger_response: true`; it uses the same path when video fails or after 40 seconds, so a cold start does not lose the introduction. Measured starts are about 35 seconds after a pause and about 5 seconds warm. The UI shows an animated photo and a notice while the connection is pending.

The client also keeps a consented diagnostic history (`readyAudio`, `readyVideo`, `greeting.sent`, tool and error codes). **Send report** posts the visible conversation and that history to `POST /api/avatar-reports`; the API stores it in `avatar_reports` (migration 0019), applies a per-IP rate limit plus a global row/byte cap, and never writes the conversation to the server log. Reports are deleted after 14 days.

## Hosts, data and access

`classifyHost` separates root, legacy, site and event hosts; `GET /api/host-info` confirms the effective kind. A site without a tenant row can resolve to an event subdomain or to a free address. Event hosts expose only that event’s public/organizer API plus sessions and the public catalog. A reserved address shows the not-found page.

Sessions use an opaque HttpOnly cookie; only its hash is stored. Organizer access requires a separate secret link and the `X-Fiesta-Admin-Key` header. The server stores only the key digest and compares fixed-length digests in constant time. Group sites use their own host and cookie; the site admin role is checked from `memberships`. Private group events are hidden on the root and legacy hosts except from their own site admin.

Each meetup gets a unique `events.subdomain`, generated from the title or requested as `preferredSubdomain`, with numeric suffixes inside the creation transaction and a UNIQUE retry. `events.avatar_id` stores the catalog avatar chosen by the organizer. The guest session priority is: ready organizer photo, event avatar, default.

Money is integer USD cents calculated on the server. RSVP, payment notices and organizer confirmation are separate concepts. Event-row locks serialize capacity changes. PayPal request IDs and unique ledger entries provide retry convergence. Historical base-project events keep their PayPal Sandbox records, but the old FiestaPay host now redirects to **somospanas.com** and there is no checkout in the product. New root meetups use provider `none`: the organizer writes plain-text payment methods (migration 0020), the guest sees **How to pay** and presses **I already paid** (`paid_declared_at`), and the organizer presses **Mark payment received** (`paid_confirmed_at`). A private guest list shows nobody to guests; a participatory list shows joined guests only confirmed payments. If the meetup has a verified recovery contact, the organizer gets a short email on the first “yes” and the first payment notice, capped at 50 per meetup per 24 hours and never containing the administrator key or link. Somos Panas never touches the money or charges a fee.

## Avatar catalog and photo

`contenido/avatares.json` holds 26 avatars with `displayName`, tags, voice and one ES/EN agent pair each. `setup.mjs --catalog` copies the base agent configuration and creates the 50 catalog agents. The default avatar uses the base `NAPSTER_AGENT_ID_ES` / `NAPSTER_AGENT_ID_EN`. An optional `suggest_avatars {tag}` tool highlights catalog matches; `recommendAvatarId` proposes the host in catalog order — first the organizer’s tags, then `napsterTags` from Napster (empty today), then the default — and only the organizer chooses. `GET /api/avatars` exposes `napsterTags` for that future data.

The organizer can attach a photo avatar. The browser sends a base64 JPEG/PNG with `consent:true`; the API validates magic bytes and size, stores the image temporarily in `event_avatars`, and exposes it at `/media/avatar/{random-token}` for Napster to fetch. Napster creates a v1 companion; the API polls its status at most every 10 seconds, then copies the base agent configuration into two event agents and clears the image bytes. The photo avatar wins over the catalog choice for guests. A delete removes both agents and the row. The current envelope is 2 base agents + 50 catalog agents + 30 photo agents = 82 of 100.

Microphone use requires explicit consent and a click. The server keeps no microphone audio. Event and guest data follow the access rules in `apps/api/src/domain/access.ts`; the avatar session applies the same gate as the event page.
