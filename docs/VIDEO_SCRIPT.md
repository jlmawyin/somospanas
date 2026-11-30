# Video script — 3:00 maximum

Format: screen recording with the Napster avatar visible, English voice-over and English on-screen captions. Keep each shot moving; no slide deck. Times are targets.

**Before recording:** warm the guide once with a short video session, then reload. The first session after a pause takes about 35 seconds; a warm one about 5 seconds. This keeps the recorded greeting prompt and shows the product, not a cold start.

## 0:00–0:15 — Hook

**Show:** quick cuts of the three greetings — public on the root, creator in the interview, guest on a meetup subdomain — then the **Publish** and **I already paid** buttons.

**Say (EN):** “Group plans get lost in chat. Somos Panas gives every group its own space and every meetup its own address — with a Napster avatar that welcomes people by face and voice.”

## 0:15–0:45 — Public greeting with face and voice

**Show:** `https://somospanas.com` in English. Toggle day and night. Press **Meet Somos Panas**; the avatar appears with photo, voice and captions. Ask “What is Somos Panas?” and let it answer from knowledge.

**Say (EN):** “This is Elena, the default Somos Panas guide. She is not called ‘Pana’ — pana means friend in Ecuador. She introduces the product, answers questions and highlights the next step; I decide and press.”

## 0:45–1:30 — Creator greeting, one sentence, recommended avatar

**Show:** from the same window, say “I want to create a dinner on 12 December at 8 at my place, 10 people, 20 dollars each.” The draft fills several fields at once. Then show the optional **How to pay** text, private/participatory choice and the **Recommended for your meetup** badge from `recommendAvatarId`.

**Say (EN):** “The creator interview opens in the same window. One sentence is enough: she fills the date, place, headcount and share together. She asks how I get paid, whether the list is private or participatory, and recommends a host avatar from the catalog. I choose who receives my guests — or keep Elena.”

**Show:** review, then press **Publish** yourself.

**Say (EN):** “I review the invitation and press Publish myself. She never does it for me.”

## 1:30–2:05 — Guest greeting, How to pay and I already paid

**Show:** open `https://cumpledemaria.somospanas.com`. Start the guest avatar; it greets by the event name. Join, confirm attendance, open **How to pay** with the organizer’s plain-text methods, press **I already paid**. Cut to the organizer panel and press **Mark payment received**. If the meetup is participatory, show **Who is coming** with confirmed payments only.

**Say (EN):** “The guest gets a third greeting at the meetup’s own address. The organizer writes how to pay; the guest pays directly and presses I already paid. That is a notice, not a verified payment: the organizer presses Mark payment received. Somos Panas never touches the money or charges a fee.”

## 2:05–2:35 — Deferred greeting and reports

**Show:** the animated photo and notice while video connects, then the greeting once the face is visible. Open **Something wrong? Send a report**, show the statuses (`readyAudio`, `readyVideo`, `greeting.sent`) and the confirmation.

**Say (EN):** “With deferred video the server returns the greeting instead of speaking before the face exists. The web sends it when video is ready, when it fails, or after forty seconds. The first start measured about thirty-five seconds; warm, about five. A consented report sends the conversation and statuses, deleted after fourteen days.”

## 2:35–3:00 — Architecture and close

**Show:** the Mermaid flow: browser → Fastify → `POST /public/agents/{id}/connections` → single-use token → Napster Web SDK → implicit tools → UI. Then the 26-avatar catalog and the AI disclosure.

**Say (EN):** “The server keeps the Napster key and creates the connection; the browser gets only a short-lived token. Nine closed tools prepare the next step, and the person always makes the final click. Somos Panas was built by AI agents under Jorge’s direction.”
