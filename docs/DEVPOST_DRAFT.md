# Devpost submission draft

## Somos Panas — a Napster avatar that hosts your group

**The problem.** Group plans die in scattered chats. “Let’s do dinner” gets buried, and the money question arrives too late. Event tools feel like forms: they do not welcome people, explain the next step or help the organizer collect a share without pretending to be a payment company.

**What it does.** Somos Panas gives every group of friends a space on a subdomain, and every meetup its own address, such as `cumpledemaria.somospanas.com`, with a numeric suffix when the name is taken. The homepage presents **Meet Somos Panas**: a Napster avatar introduces the product with a face and a voice, then answers questions from FAQ and knowledge. Saying “I want to create” — or pressing **Create your meetup** — opens the creator interview in the same window. One sentence such as “a dinner on 12 December at 8 at my place, 10 people, 20 dollars each” fills several fields through `fill_event_draft`; the avatar asks only for what is missing, suggests a host avatar by tag, and the person reviews and presses **Publish**. After the `published` system message it reminds the organizer to save the administrator QR.

For the share, the organizer writes plain-text payment methods. The guest sees **How to pay** and presses **I already paid**; the organizer presses **Mark payment received**. Somos Panas never touches the money or charges a fee, and the avatar never presses a final button. A private guest list shows nothing to guests; a participatory one shows **Who is coming** with confirmed payments only. A verified organizer contact receives a short notice email on the first “yes” and the first payment notice, capped at 50 per meetup per day and never containing the administrator key or link.

**How it uses the Napster API.** The Fastify server creates sessions with `POST /public/agents/{id}/connections` and `X-Api-Key`; the browser receives only a single-use token and an opaque handle. Video runs through the Napster Web SDK with `videoPolicy: "deferred"` and `agent.photoUrl` in `init`. Because the server returns the greeting instead of sending `initialSpeech`, the web sends it as a system message when the face is visible, when video fails or after 40 seconds. The first session after a pause measured about 35 seconds; a warm one about 5 seconds, with an animated photo and notice while it waits. Nine implicit tools with closed schemas cover events, drafts, reminders and on-screen highlights. Spanish and English FAQ collections and two knowledge files ground the answers. The catalog has 26 avatars with ES/EN agents; an organizer can also create a consented photo avatar through Napster companions. Consented reports post statuses and conversation to `/api/avatar-reports`, retained 14 days and never logged.

**Built with AI agents under the direction of Jorge.** Claude acted as director; Muse and DeepSeek Harness built the web and server under his direction. The runtime AI in the product is Napster.

<!-- Summary word count (excluding headings): 475 words. -->

