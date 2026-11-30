# Five-minute judge guide

You need a browser with a microphone for the avatar. If the microphone is unavailable, every avatar flow also works in **text mode**. There are no credentials to type.

## 1. Public visitor — 1 minute

1. Open **https://somospanas.com** in English or Spanish. Point out the day/night toggle.
2. Press **Meet Somos Panas**. The Napster avatar introduces Somos Panas with a face and a voice and offers public events or creating a meetup.
3. Ask: *“What is Somos Panas?”* or *“Show me the public events.”* The avatar answers from its FAQ/knowledge and can highlight an allowed control.
4. Say *“I want to create a dinner”*. The creator interview opens in the **same window**, without changing pages.
5. Point out the live captions, the animated photo while video connects, and “Powered by Napster”. The avatar explains and highlights; it never presses, publishes or pays.

## 2. Creator — 1.5 minutes

1. From the greeting, say *“A dinner on 12 December at 8 at my place, 10 people, 20 dollars each.”* Several details are filled together with `fill_event_draft`; the avatar asks only for what is missing.
2. Answer the short interview: type, date, time, place, headcount and share; then the optional **How to pay** text, public/private visibility, and a **private** or **participatory** guest list.
3. After the type, the avatar calls `suggest_avatars` with a tag. The catalog marks one avatar **Recommended for your meetup** using `recommendAvatarId`; choose one or keep the current avatar. Only the organizer chooses.
4. Review the invitation and press **Publish** yourself. The avatar never publishes.
5. After publish, the avatar receives the system message `published`. It reminds you to save the **administrator QR** and offers an optional recovery email. The final screen shows the meetup address, the guest link with **Copy** under the QR, and the administrator link only as a button.
6. Optional wow moment: open **Your avatar with your photo**, upload a photo with consent and enter a first name. Napster generates a v1 companion; when ready, guests are received by that face and the photo is deleted from our database. If generation is pending, the selected catalog avatar remains available.

## 3. Guest — 1.5 minutes

1. Open a meetup address such as `https://cumpledemaria.somospanas.com`. The root of that subdomain is the invitation.
2. Start the avatar. It greets the guest by the event name (and the site name) because the server passes `eventTitle` and `siteName` in `externalClientProfile`.
3. Join and confirm attendance. In a **participatory** meetup the person is told before joining that their name will be visible to the group.
4. Open **How to pay**: it shows the organizer’s plain-text methods and an **I already paid** button. Press it; the message explains that the organizer will confirm. The group never sees “said they paid”, only **Payment confirmed**.
5. In the organizer panel, show **Mark payment received** (and **Remove confirmation**). In a participatory meetup, show **Who is coming**, which lists only confirmed payments and no guest ids.
6. Historical base-project events keep their **PayPal Sandbox** records only; there is no checkout or PayPal demo in the product, and **fiestapay.somospanas.com** now redirects to **https://somospanas.com**. No real money moves.

## 4. Diagnosis, text mode and limits — 30 seconds

- Choose **I prefer to read** / **Prefiero leer** to open the Napster text session over WebSocket. Same avatar, same tools, no microphone.
- Press **Something wrong? Send a report** to send the consented conversation and statuses (`readyAudio`, `readyVideo`, `greeting.sent`). Reports are deleted after 14 days, have a global cap, and the conversation is never written to server logs.
- The first video session after a pause takes about **35 seconds**; a warm one about **5 seconds**. With deferred video the greeting waits until the face is visible or falls back after **40 seconds**.
- Napster allows **5 concurrent WebRTC sessions** per organization. At capacity the API returns `409 avatar_busy`; the client falls back to text mode instead of blocking the demo.
- Connection creation is serialized to **1 per second**; a `429` honors `Retry-After`. A `403` means no credits.
- A free address such as `https://libre.somospanas.com` shows **This address is free** and the button **Create it by chatting**, which opens the root interview with the suggested subdomain.
- The API key never reaches the browser. The organization uses **82 of 100 agents**: 2 base + 25 catalog avatars × 2 + 15 event photos × 2.

## Demo data

The old **/demo** page now redirects to **somospanas.com**. To try the product, use the public flow above; no real cards, emails or judge data are used.
