# Somos Panas

**Somos Panas** gives every group of friends — *panas* — its own space to organize get-togethers, invite people and keep the plan clear. Each group gets a subdomain such as `tu-grupo.somospanas.com`; every meetup also gets its own address such as `cumpledemaria.somospanas.com`, with a numeric suffix when the name is already taken. A free address offers to create the meetup by conversation. The root portal doubles as the product presentation and supports day and night themes.

A **Napster avatar** welcomes people with a face and a voice. She introduces herself with her own name — Elena Navarro is the default — and never as “Pana”, which means “friend” in Ecuador. She explains the product, answers questions and guides the next step without taking the final action for the person. The homepage button **Meet Somos Panas** starts this introduction; from there, saying “I want to create” opens the creator interview in the same window.

## Try it on somospanas.com

1. Open **https://somospanas.com** and press **Meet Somos Panas** (or **Create your meetup**). Allow the microphone, or choose text mode.
2. Ask *“What is Somos Panas?”*; then say *“I want to create a dinner on 12 December at 8 at my place, 10 people, 20 dollars each.”* The guide fills several fields with `fill_event_draft`; review and press **Publish** yourself.
3. Keep the meetup **private** or make its guest list **participatory**. Add how you get paid in the optional **How to pay** field. After publishing, the guest link sits under the QR with a **Copy** button; the administrator link appears only as a button.
4. Open the meetup at its own subdomain (for example `https://cumpledemaria.somospanas.com`), join, and press **I already paid**. The organizer sees the notice and presses **Mark payment received**.
5. Press **Something wrong? Send a report** to send the consented diagnostic with the conversation; it is deleted after 14 days.

## The three visitors

| Visitor | Where they arrive | What the avatar does |
| --- | --- | --- |
| **Public** | `somospanas.com` | Introduces Somos Panas from **Meet Somos Panas**, offers public events, and opens the creator interview in the same window when asked. |
| **Creator** | The root interview | Asks one question at a time (type, date, time, place, headcount, share, how people pay, public/private, private/participatory list) and fills the draft with `fill_event_draft`. Several details in one sentence are filled together. The person reviews and publishes. |
| **Guest** | The meetup subdomain | Greets them by the event name, shows the organizer’s **How to pay** card and, after **I already paid**, explains that the organizer will confirm. The person presses the buttons. |

Visitor type is decided on the server from the host, the account session and the event access rules — never from a browser-provided role.

## The avatar catalog

`contenido/avatares.json` holds **26 eligible avatars** with a display name, gender, preview, voice and one to three closed tags. Each non-default avatar has its own Spanish and English Napster agents, created by `scripts/napster/setup.mjs --catalog`; the default uses `NAPSTER_AGENT_ID_ES` / `NAPSTER_AGENT_ID_EN`.

- `GET /api/avatars` returns only ready entries and never agent ids. It also returns `napsterTags`, ready for when Napster fills that field.
- `suggest_avatars {tag}` is creator-only. `recommendAvatarId` proposes the host avatar in catalog order: first the organizer’s tags, then Napster tags, then the default. Only the organizer chooses.
- The organizer’s chosen avatar receives the guests. If the organizer also has a ready photo avatar, the photo wins.
- A guest’s `avatarId` from the browser never changes the meetup avatar; the priority is organizer photo, meetup choice, default.

## How Napster is integrated

```text
Browser                    Fastify API                     Napster
   |  POST /api/avatar-session |                              |
   |-------------------------->| POST /public/agents/{id}/     |
   |                           |      connections              |
   |<--- token + handle -------|                              |
   |  Web SDK / WebSocket      |                              |
   |<=================== audio, video or text ===============>|
   |  implicit tool call ----->| validated in the browser     |
   |  final click: the person  |                              |
```

- The API key stays on the server. The browser receives only a short-lived single-use connection token and an opaque handle.
- Video sessions use **WebRTC** with `videoPolicy: "deferred"`; if video is unavailable, the client falls back to a **Napster text session over WebSocket**.
- With deferred video the API no longer sends `initialSpeech` on the video connection. It returns `greeting`; the web sends it as a system message with `trigger_response: true` when `readyVideo` arrives, when video fails, or after 40 seconds. The first session after a pause takes about 35 seconds and a warm one about 5 seconds; the UI shows an animated photo and a notice while it waits. The SDK and photo are preloaded without opening a session, and `agent.photoUrl` travels in `init`.
- A consented diagnostics panel records `readyAudio`, `readyVideo` and `greeting.sent`. **Send report** posts the conversation and statuses to `/api/avatar-reports`; reports are deleted after 14 days and have a global cap. The conversation is never written to the server log.
- The avatar uses **nine** implicit tools with closed argument lists: `list_open_events`, `open_event`, `start_new_space`, `show_on_screen`, `fill_event_draft`, `draft_reminder`, `show_event_details`, `open_avatar_settings` and `suggest_avatars`. The model never supplies URLs or selectors.
- The avatar UI shows captions, microphone states, deduplicated chat messages and “Powered by Napster”.
- The organizer can upload their own photo with explicit consent. Napster creates a v1 companion and, when it is ready, event-specific agents greet guests with that face. The photo is deleted from our database once the avatar is ready.
- After publish, the web sends the system message `published`; other system messages carry the deferred greeting and the same-window create notice. The avatar reminds the organizer to save the administrator QR and offers an optional recovery email.
- FAQ collections exist in Spanish and English; an optional Napster knowledge base uses the two Markdown files served at `/conocimiento/somospanas.{es,en}.md`.

See [docs/NAPSTER.md](docs/NAPSTER.md) for every endpoint and file.

## Payments

- New meetups created from the root use provider `none`. The organizer writes **how to pay** (plain text, up to 500 characters); the invitation shows it in a **How to pay** card. Each guest pays the organizer directly; **Somos Panas never touches the money or charges a fee**.
- After paying, the guest presses **I already paid**. This is a notice, not a verified payment. The organizer presses **Mark payment received**; only then does the group see **Payment confirmed**.
- The organizer can choose a **private** guest list (only they see it) or a **participatory** one, where joined guests see **Who is coming** with confirmed payments only, never “said they paid”.
- If the meetup has a verified recovery contact, the organizer receives a short email when a guest confirms attendance or first says they paid. The limit is 50 emails per meetup per 24 hours; the email contains no administrator key or administrator link.
- Historical base-project events keep their **PayPal Sandbox** records, but **fiestapay.somospanas.com** now redirects to **somospanas.com** and the product has no checkout or payment demo. No real money moves.
- Attendance and payment are separate states. The avatar never presses **I already paid**, **Mark payment received**, **Publish** or any other final control, and never charges, refunds or confirms a payment.

## Run it locally

Requirements: Node.js 24, npm and PostgreSQL 16.

```sh
npm ci
cp .env.example .env
# Set DATABASE_URL, PUBLIC_ORIGIN and the NAPSTER_* variables in .env.
npm run napster:diagnostico          # checks the Napster host and saves the avatar catalog
npm run napster:setup -- --companion <id> --voice <voice> --knowledge-base-url https://somospanas.com/conocimiento
npm run napster:setup -- --catalog   # creates the ES/EN agents for every catalog avatar
npm run dev
```

`npm run napster:setup -- --dry-run` prints the base plan without network calls; `--catalog --dry-run` does the same for the catalog. The web app runs at `http://localhost:5173`; the API runs on port 3000.

## Tests

```sh
npm run verificar
```

This validates `contenido/`, runs the Somos Panas map tests and then `npm run check` (lint, typecheck, full test suite and build). Integration tests need PostgreSQL 16 through `DATABASE_URL`; CI supplies it and the suite requires zero skipped tests.

## Relationship to FiestaPay

FiestaPay was the base project: fixed-share events, PayPal Sandbox, guests, RSVP and the legacy demo. **The entire Napster layer and the multi-tenant Somos Panas site — root portal, group spaces, meetup subdomains, site administration, the 26-avatar catalog, avatar sessions, tools, FAQ and knowledge — are new work built during Napster API Ignite.** **fiestapay.somospanas.com** now redirects to **somospanas.com**, and the judges’ tour stays on Somos Panas; there is no PayPal Sandbox demo.

## Documents

- [Napster integration](docs/NAPSTER.md)
- [Five-minute judge guide](docs/JUDGES.md)
- [Devpost draft](docs/DEVPOST_DRAFT.md)
- [Video script](docs/VIDEO_SCRIPT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [API contract](docs/API.md)
- [AI contribution disclosure](docs/AI_TOOLS.md)
