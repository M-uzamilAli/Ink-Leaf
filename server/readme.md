# Ink-Leaf server

Keeps diaries for their owners. The app seals everything before sending it. The server checks who is asking, and stores or returns what is theirs. MongoDB never holds anything that opens a diary. Whoever runs the server could open one, see [who could open it](#who-could-open-it).

```mermaid
flowchart LR
  app[Ink-Leaf in the browser<br/>seals and opens] -- sealed diary, login cookie --> nginx[nginx<br/>HTTPS]
  nginx --> server[This server<br/>who are you, is it yours, not too often]
  server --> mongo[(MongoDB<br/>sealed things only)]
  server -- a code --> mail[Mail service<br/>SMTP]
```

## From no password to a password

Everything in a diary is sealed with one random **secret**, made in the app. It never changes. What changes is the **box** the secret is kept in, and who has the key to it.

```mermaid
flowchart LR
  a[Just begun<br/>the browser's cookie is enough] -- confirm an email address --> b[Reachable<br/>a code by email opens it on any device]
  b -- choose a password --> c[Locked<br/>needs the password]
  c -- forgot it: a code by email --> c
  c -- take the password off --> b
```

1. **Just begun.** Nothing is asked. The server lends the app a key, the app shuts the secret away with it, and the diary is sealed from the first word. Until there is an address, **clearing the browser's data means losing the way in**.
2. **Reachable.** One address belongs to one diary.
3. **Locked.** Only possible with a confirmed address, so a forgotten password never means a lost diary. The app puts the same secret in a second box that the password opens. From then on the server hands out its own key only to someone with a code from that address, no longer to anyone with the cookie.

**A new password does not touch the diary.** It only means a new box around the same secret, so nothing has to be sealed again, however large the diary is, and nothing can get stuck halfway.

## Who could open it

| Box | Opened by | Made |
| --- | --- | --- |
| The server's | a key made from `RECOVERY_KEY` | at the beginning, and always there |
| Password | what you remember | with the password |
| Recovery code | what you wrote on paper, for when the address is lost too | with the password |

- **Someone who steals the database or a backup** cannot open anything. `RECOVERY_KEY` is in the settings, not in MongoDB.
- **Someone who can read your email** can get in, as with most websites. After a password was replaced by email, a letter says so.
- **Whoever runs the server** has both the database and the key, and could open any diary. That is the price of nobody ever losing theirs. Do not promise people otherwise.

The password itself never reaches the server. It is used twice, each time with a different salt. One result opens the box and stays in the app. The other is the **proof** that is sent to log in, and it opens nothing.

## What it can do

| Ask | For |
| --- | --- |
| `POST /api/start`, then `PUT /api/me/box` | Begin a diary |
| `GET /api/me` | How things stand, and the boxes. Also makes the login last longer |
| `POST /api/me/email`, `/me/email/confirm` | Give an address, or another one |
| `POST /api/me/password` | The first password |
| `PUT /api/me/password`, `PUT /api/me/code` | New password, new recovery code |
| `POST /api/me/password/delete` | Take the password off |
| `POST /api/login/salt`, `/login` | Log in with the password |
| `POST /api/email`, `/email/open` | Get in with a code by email |
| `POST /api/email/finish` | With a password: choose a new one |
| `POST /api/recover/salt`, `/recover/open`, `/recover` | New password with the code on paper |
| `POST /api/logout`, `POST /api/logout/everywhere` | Log out |
| `POST /api/me/delete` | Delete the account and its diary |
| `GET /api/things` | List of everything, without what is in it |
| `GET`, `PUT`, `DELETE /api/things/{name}` | One day, photo, recording or the bookmark |
| `GET /api/health` | Is it up? |

A thing is sent as raw bytes: 12 bytes of `iv`, then the sealed data. `X-Kind` is `day`, `photo`, `voice` or `mark`. `X-About` is the sealed description, in base64, made the same way.

**Two devices never overwrite each other.** Each thing has an `ETag` that changes when it does. Send `If-None-Match: *` for something new, and `If-Match` with the last `ETag` you saw for a change. If another device was quicker the answer is `412`, and the app has to fetch the newer one first.

## Limits

| What | How often |
| --- | --- |
| Logging in or recovering, from one address | 20 in 15 minutes |
| Guesses at one account, from anywhere | 30 an hour, cleared by a right one |
| Letters | 5 an hour to one address, 10 from one place |
| Tries at one emailed code | 10 |
| New diaries, from one address | 10 an hour |
| Reading and writing, per account | 600 a minute |
| One thing | 15 MB |
| One account | `QUOTA_MB`, 500 by default |

Someone who keeps guessing at an address can stop its owner from logging in for up to an hour. Devices that are already logged in do not notice.

## Put it on a VM

You need Python 3.12 or newer, MongoDB and nginx. These steps are for Ubuntu, with the project in `/opt/ink-leaf`.

1. **MongoDB.** Keep it listening on `127.0.0.1` only, with its port closed in the firewall. In `mongosh`, make a user that can reach this one database, then turn on `authorization` in `/etc/mongod.conf`:
   ```
   use inkleaf
   db.createUser({ user: "inkleaf", pwd: passwordPrompt(), roles: ["readWrite"] })
   ```
2. **The server.**
   ```
   sudo useradd --system inkleaf
   sudo python3 -m venv /opt/ink-leaf/venv
   sudo /opt/ink-leaf/venv/bin/pip install -r /opt/ink-leaf/server/requirements.txt
   ```
3. **Settings.** Copy `example.env` to `/etc/ink-leaf.env`, fill it in, and run `sudo chmod 600 /etc/ink-leaf.env`.
   For email, use the SMTP details of a mail service. Port 587 or 465 is best, because many VM providers block port 25. Without `SMTP_HOST` nobody can confirm an address, and so nobody can set a password.
4. **Keep it running.**
   ```
   sudo cp /opt/ink-leaf/server/deploy/ink-leaf.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now ink-leaf
   ```
5. **nginx.** Start from `deploy/nginx.conf` and put in your own address and certificate. Keep its `X-Forwarded-For` line as it is, because the limits depend on it.
6. Open `https://your-address/api/health`. It should say `{"ok":true}`. If not, look at `journalctl -u ink-leaf`.

**Make backups** with `mongodump`. They are sealed as well, but losing them loses the diaries. Keep a copy of `RECOVERY_KEY` too, but **somewhere else**: together they open every diary.

## Try it on your own computer

```
cd server
python -m venv venv
venv/Scripts/pip install -r requirements-dev.txt
```

On Linux and Mac it is `venv/bin/pip`. Make a `.env` with `JWT_SECRET`, `RECOVERY_KEY`, `ORIGINS=http://localhost:5180` and `LOCAL=true`, and start it with `uvicorn inkleaf.main:build --factory` from that folder. All the calls can then be tried at http://127.0.0.1:8000/api/docs.

`pytest` runs the tests. They need a real MongoDB, by default at `mongodb://127.0.0.1:27017`, or wherever `TEST_MONGO_URL` says. They use a database of their own and remove it afterwards.
