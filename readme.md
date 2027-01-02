# Ink-Leaf

A diary you can type in, draw in, speak to and keep photos in. It looks and behaves like a real book: a cover with your name on it, pages you turn, a ribbon, and handwriting.

It works without an account, and then everything stays in your browser. With the small server that comes along you can add your email, and open the same diary on any device.

## What you can do

- **Write** on any line, in four handwritings, four sizes and six inks. Make words bold, underlined, highlighted or crossed out. Words written in a hurry look hurried, and you can turn that off.
- **Draw** with a mouse, finger or stylus. There are shapes, four kinds of line and a thickness slider, and a shape drawn by hand can be made neat.
- **Add photos** and move, tilt, frame and caption them. Your words run around them.
- **Record your voice** for up to half an hour at a time, and keep writing while you talk. The recording lies on the page as a slip of paper: press it to listen, tap its line to jump, give it a name, or move it.
- **Erase** just a part, or a whole line, shape or word at a touch.
- **Find your way** with a month tracker and an index that fill themselves, and a ribbon that marks your page.
- **Open it anywhere** with your email, and **lock it** with a password.
- **Make it yours** with your name on the cover and two sets of colours, each with a dark version.

The first time, write your name on the cover and press Enter. To change it later, open Settings.

## Keys

| Keys | What they do |
| --- | --- |
| `Page Up`, `Page Down` | Turn the page |
| `Esc` | Switch between writing and just reading |
| `Ctrl+Z`, `Ctrl+Shift+Z` | Undo, redo |
| `Ctrl+B`, `Ctrl+U` | Bold, underline |
| `Ctrl+Shift+H`, `Ctrl+Shift+X` | Highlight, cross out |
| `Ctrl+Shift+>`, `Ctrl+Shift+<` | Larger, smaller words |

## Keeping it safe

**Without an account the diary lives only in the browser you write it in.** Clearing that browser's data erases it, and another browser, computer or address (even another port on localhost) starts with an empty one. Save a copy now and then from Settings, under Backup.

**While you run it with `npm run dev`, the diary is also kept in a file**, `Ink-Leaf-diary/ink-leaf.json`, in the folder next to this one. It is written a moment after every change, and a browser that is missing something takes it from there. Recordings have files of their own in `Ink-Leaf-diary/voice`. Settings shows where the file is and when it was last written. The installed version has no such file.

**With an account it is also on the server, encrypted.** The first time you write, a strip offers to add your email. You type the code you get, and can then choose a password. Nothing is sent before that.

- Everything is encrypted in the browser before it leaves. Your name on the cover goes along encrypted too.
- Writing goes on without internet, and is sent once there is some. When two devices wrote on the same day without knowing of each other, both are kept: one behind the other.
- **Forgot the password?** One code by email opens the diary, and you can choose a new one.
- Your password is never saved or sent. Still, whoever runs the server could open a diary, because that is what makes the code by email possible. See [who could open it](server/readme.md#who-could-open-it).

**With a password the diary locks** when you close it, reload the page or leave it alone for five minutes. Backups and the file are then encrypted as well. Older backups are not, so delete those.

A diary that was locked before there were accounts keeps its code on paper, until you add your email.

## Run it

```
npm install
npm run dev
```

Then open http://localhost:5180. Always use the same address, because a diary belongs to it.

`npm test` runs the tests. `npm run build` makes the version you can install as an app, and `npm run preview` opens it. Built and tested with Node 24.

## Server

The server in `server` keeps the diaries of people with an account. It runs on a machine of your own, next to MongoDB. Without it the app works all the same, and simply offers no account. See [its own readme](server/readme.md) for how to set it up.

## How it fits together

```mermaid
flowchart LR
  you([You]) --> book[Book<br/>cover, pages, photos, voice]
  you --> controls[Controls<br/>tools, settings, lock]
  controls --> book
  book -->|what you wrote| diary[Diary<br/>loads and saves each day]
  diary <-->|once there is an account| lock[Lock<br/>encrypts and decrypts]
  diary <--> account[Account<br/>email, password, keeps devices the same]
  account <-->|encrypted| server[(Server)]
  diary <--> store[(Browser storage)]
  diary <-->|save, restore| file[/Backup file/]
  diary <-->|after every change, with npm run dev| folder[/File next to the project/]
```

| Part | Folder |
| --- | --- |
| Book | `src/book` |
| Controls | `src/controls` |
| Diary, lock and backup | `src/diary` |
| Account | `src/account` |
| Server | `server` |

It is made with React, TypeScript and Vite. The handwriting, drawing and icons come from other people's work, named on the diary's last page.

Made by Muzamil Ali.
