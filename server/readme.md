# Ink-Leaf server

Keeps diaries for their owners. The app seals everything before sending it. The server checks who is asking, and stores or returns what is theirs. It cannot open a diary, unless its owner turned on [getting back in by email](#getting-back-in).

```mermaid
flowchart LR
  app[Ink-Leaf in the browser<br/>seals and opens] -- sealed diary, login cookie --> nginx[nginx<br/>HTTPS]
  nginx --> server[This server<br/>who are you, is it yours, not too often]
  server --> mongo[(MongoDB<br/>sealed things only)]
  server -- a code --> mail[Mail service<br/>SMTP]
```

## Who knows what

| | The app, while open | The server and MongoDB |
| --- | --- | --- |
| Password, recovery code | yes | never |
| Writing, photos, recordings, dates | yes | sealed |
| Username, email if given, how much is stored, and when | yes | yes |

The password is used twice, each time with a different salt. One result opens the diary and stays in the app. The other is the **proof** that is sent to log in, and it opens nothing.

## A new password does not touch the diary

Everything in the diary is sealed with one random **secret**, which never changes. The password does not seal the diary, it only opens a small **box** with that secret in it. A new password means a new box around the same secret, so nothing has to be sealed again, however large the diary is, and nothing can get stuck halfway.

## Getting back in

There can be three boxes, all with the same secret in them.

| Box | Opened by | Who could open it |
| --- | --- | --- |
| Password | what you remember | only you |
| Recovery code | what you wrote on paper | only you |
| Email, only if you turn it on | a code sent to your address, good for 15 minutes | you, **anyone who can read your email, and whoever runs the server** |

Each way ends with a new password, and every other device is logged out. After the email way a letter says that it happened.

The key to the email box is made from `RECOVERY_KEY`, which is in the settings and not in MongoDB. A stolen database or backup therefore opens nothing by itself. Someone who has both the database and the settings can open the diaries of those who turned it on, and the app should say so before they do. For everybody else, a diary stays closed for good without its password and its code.

## What it can do

| Ask | For |
| --- | --- |
| `POST /api/register` | New account |
| `POST /api/login/salt`, `POST /api/login` | Log in |
| `POST /api/recover/salt`, `/recover/open`, `/recover` | New password with the recovery code |
| `POST /api/me/email`, `/me/email/confirm`, `/me/email/delete` | Turn the email way in on or off |
| `POST /api/recover/email`, `/recover/email/open`, `/recover/email/finish` | New password with a code by email |
| `GET /api/me` | Am I still logged in? Also makes the login last longer |
| `PUT /api/me/password`, `PUT /api/me/code` | New password, new recovery code |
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
| Letters | 5 an hour for one account or to one address, 10 from one place |
| Tries at one emailed code | 10 |
| New accounts, from one address | 10 an hour |
| Reading and writing, per account | 600 a minute |
| One thing | 15 MB |
| One account | `QUOTA_MB`, 500 by default |

Someone who keeps guessing at a name can stop its owner from logging in for up to an hour. Devices that are already logged in do not notice.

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
   For email, use the SMTP details of a mail service. Port 587 or 465 is best, because many VM providers block port 25. Leave `SMTP_HOST` empty to do without email.
4. **Keep it running.**
   ```
   sudo cp /opt/ink-leaf/server/deploy/ink-leaf.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now ink-leaf
   ```
5. **nginx.** Start from `deploy/nginx.conf` and put in your own address and certificate. Keep its `X-Forwarded-For` line as it is, because the limits depend on it.
6. Open `https://your-address/api/health`. It should say `{"ok":true}`. If not, look at `journalctl -u ink-leaf`.

**Make backups** with `mongodump`. They are sealed as well, but losing them loses the diaries. Keep a copy of `RECOVERY_KEY` too, but **somewhere else**: together they open the diaries of those who use the email way in.

## Try it on your own computer

```
cd server
python -m venv venv
venv/Scripts/pip install -r requirements-dev.txt
```

On Linux and Mac it is `venv/bin/pip`. Make a `.env` with `JWT_SECRET`, `ORIGINS=http://localhost:5180` and `LOCAL=true`, and start it with `uvicorn inkleaf.main:build --factory` from that folder. All the calls can then be tried at http://127.0.0.1:8000/api/docs.

`pytest` runs the tests. They need a real MongoDB, by default at `mongodb://127.0.0.1:27017`, or wherever `TEST_MONGO_URL` says. They use a database of their own and remove it afterwards.
