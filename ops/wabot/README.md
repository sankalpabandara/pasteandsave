# WhatsApp sticker bot

Answers sticker codes from pasteandsave.com/whatsapp-audio-sticker-maker in our
WhatsApp group with the finished sticker, sound included.

How it fits together:

1. The site cuts the clip, makes `sticker.webp` (animated, 512 square, with the
   PasteAndSave pack name) and `sound.ogg` (Opus, two passes), and files them
   under a code in `/var/lib/pasteandsave/stickers/codes/<code>/`
   (`src/lib/sticker-codes.ts`).
2. The visitor sends `PASTEANDSAVE=<code>` in the group.
3. This bot claims the folder, uploads both files and sends a sticker with
   sound, quoting the visitor's message. Wrong or used codes get a short reply.
4. Every minute it writes `bot-status.json` (ready, invite link). The site only
   hands out codes while that is fresh; otherwise it gives the MP4 alone.

It also delivers clips from pasteandsave.com/whatsapp-status-video-compressor.
Those are filed the same way, one code for all parts of a video (`1.mp4`,
`2.mp4` and so on, with the caption for the first in `meta.json`), and are only
ever sent in a private chat: in the group the bot refuses and leaves the code
unused. A part is deleted once it is sent, so after a failure the same code
goes on where it stopped. The
bot publishes its own number in `bot-status.json` so the page can open that
chat, which makes the number public. With `ANSWER_DIRECT=0` it does not, and
the page hides its WhatsApp button.

### The campaign's film

While the campaign in front of the Status compressor runs
(`docs/sri-lanka-campaign.md`), its visitors send `UNLOCK <16 hex digits>` in a
private chat. `campaign.mjs` answers with the steps and our film with its
caption, and once WhatsApp took the film, with a message of thanks.

- The codes are in `campaign/codes` in the shared folder. One works once. After
  a failure it is put back, so the same message works again.
- The film is in `campaign/film`, put there by the site. It is uploaded to
  WhatsApp once for everybody and again after 12 hours.
- What happened goes into the visit's file in `campaign/visits`, one line each.
  `VIDEO_SENT` means that WhatsApp's server took the film, `VIDEO_DELIVERED` that
  the phone said it has it. The site decides what that means for the visitor.
- A person gets a few films a day, counted in memory. `campaign/films.json` has
  the times of all films of the last 24 hours.
- `bot-status.json` says `campaign: true` and how many `films` went out. Without
  that, and while WhatsApp pauses the number's sending, people share the film
  straight from the page. So the site can be updated before the bot.
- After a restart the bot no longer knows which message belongs to which visit,
  and receipts that come late are lost. Visitors can go on all the same.

No number is written into these files, and the log has "someone" where
WhatsApp's library names a person. The library's own key files in the
session folder are named by number, and it needs them.

### What WhatsApp does to a clip

Whether WhatsApp leaves a forwarded clip alone on its way to Status depends on
the phone, the clip's size and its data rate, and it changes with updates. To
measure it, make test clips, each three or more seconds longer than the one
before, and put them under a code by hand: `codes/<10 hex digits>/1.mp4`,
`2.mp4` and so on, with this `meta.json`:

```json
{ "expiresAt": 1798779600000, "kind": "clip", "check": true, "caption": "",
  "clips": [{ "width": 1152, "height": 1920, "seconds": 10 }] }
```

Save the bot's number as a contact on the phone, send the code, and post the
clips to Status. For a day the bot compares that person's Status videos with
the clips, by file fingerprint, and says in the chat which came through
untouched. It looks at nobody else's Status. If it says nothing within a few
minutes, save the person's number on the bot's phone too and post one clip again.

### nginx

The site's upload address needs its own nginx block, or clips over 1 MB get a
413 (`/etc/nginx/conf.d/pasteandsave.conf`):

```nginx
location = /api/sticker/clip {
    client_max_body_size 52m;
    proxy_pass http://127.0.0.1:4100;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
}
```

Keep HTTP/2 off for the site. The page sends a clip over six connections at
once, because one alone is slow over a long way, and with HTTP/2 a browser puts
them all on one.

It runs as a linked device of a **spare** WhatsApp number. This is an
unofficial client, which WhatsApp's terms do not allow, and numbers used this
way can be banned. Never link the main number.

## Where things live on the server

| What | Where |
| --- | --- |
| Code (a copy of this folder) | `/opt/wabot` |
| WhatsApp session (secret, never commit) | `/var/lib/pasteandsave/wabot/auth` |
| Group list | `/var/lib/pasteandsave/wabot/state.json` |
| Latest pairing code while linking | `/var/lib/pasteandsave/wabot/wabot-pairing.json` |
| Shared with the site | `/var/lib/pasteandsave/stickers` |
| pm2 process | `pasteandsave-wabot` |

The site's auto deploy does not touch the bot. It is installed outside the app
folder on purpose, so its `node_modules` never sits inside the Next build.

## Install or update

```sh
rsync -a --delete --exclude node_modules --exclude ecosystem.config.cjs /opt/pasteandsave/ops/wabot/ /opt/wabot/
cd /opt/wabot && npm ci --omit=dev --ignore-scripts && npm test
pm2 restart pasteandsave-wabot || pm2 start ecosystem.config.cjs
pm2 save
```

`selftest.mjs` must print `ok`. It checks that sticker sound still encodes with
the installed Baileys, and that clips carry their size, length and streaming
data. The bot checks the sticker part at start and stays offline if it fails.
The connection tests run offline on Node 22.24 or newer and use a temporary
session. They check server ping support, recovery, linking and group readiness.

Baileys manages reconnects on one socket. Temporary network drops (408 and
428) keep the linked session. A 515 just after pairing is normal. For a 440,
find the other process using the session before restarting this one. A 401
means the device has been unlinked and needs approval on the phone. A PM2
process can be online in any of these states. Check the fresh `ready` flag
in the site's `bot-status.json` and the latest connection events.

## Linking the spare number (first time, or after a log out)

1. Create `/opt/wabot/ecosystem.config.cjs` from `ecosystem.example.cjs` with
   `BOT_NUMBER` set to the spare number, country code first, digits only.
2. Have the spare phone ready: WhatsApp, Linked devices, Link a device, then
   "Link with phone number instead".
3. Restart `pasteandsave-wabot` in PM2. Read the current code from the private
   `wabot-pairing.json` file listed above. It expires and is removed on connect.
4. When the log says `ready, group verified`, the site starts handing out codes.

After a confirmed 401, stop the bot, move the old auth directory aside in the
same protected location and let the bot create its own directory on startup.
Keep the group state. Use the phone to approve the new device.

`ops/health-watchdog.sh` looks every two minutes and sends an alert at once when
the number was removed, and after 15 minutes when the bot is away for another
reason. It repeats either one once a day at most.

## Groups

The bot uses a group it is admin of, named `PasteAndSave Stickers` (made by it,
or made by hand on the spare phone with that name). Near 1000 members it starts
`PasteAndSave Stickers 2` and the site switches to the new invite. Codes are
answered in every group in the list, and in direct chats unless
`ANSWER_DIRECT=0`.
