# Ink-Leaf

A diary you can type in, draw in and keep photos in. It looks and behaves like a real book: a cover with your name on it, pages you turn, a ribbon, and handwriting.

Everything stays in your browser. There is no account and no server.

## What you can do

- **Write** on any line, in four handwritings, four sizes and six inks. Make words bold, underlined, highlighted or crossed out. Words written in a hurry look hurried, and you can turn that off.
- **Draw** with a mouse, finger or stylus. There are shapes, four kinds of line and a thickness slider, and a shape drawn by hand can be made neat.
- **Add photos** and move, tilt, frame and caption them. Your words run around them.
- **Erase** just a part, or a whole line, shape or word at a touch.
- **Find your way** with a month tracker and an index that fill themselves, and a ribbon that marks your page.
- **Lock it** with a password.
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

**The diary lives only in the browser you write it in.** Clearing that browser's data erases it, and another browser, computer or address (even another port on localhost) starts with an empty one. Save a copy now and then from Settings, under Backup.

**The lock encrypts your writing, drawings, photos, captions and dates.** The name and the years on the cover stay readable. It locks again when you close the diary, reload the page or leave it alone for five minutes.

- Your password is never saved. It is turned into a key that opens the diary, and a wrong password makes a key that does not fit.
- When you set the lock you get a recovery code, shown only once. Write it on paper.
- **Without the password or the code, nobody can open the diary again.**
- Backups made while it is locked are encrypted too. Older ones are not, so delete those.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests. `npm run build` makes the version you can install as an app, and `npm run preview` opens it. Built and tested with Node 24.

## How it fits together

```mermaid
flowchart LR
  you([You]) --> book[Book<br/>cover, pages, photos]
  you --> controls[Controls<br/>tools, settings, lock]
  controls --> book
  book -->|what you wrote| diary[Diary<br/>loads and saves each day]
  diary <-->|only when a password is set| lock[Lock<br/>encrypts and decrypts]
  diary <--> store[(Browser storage)]
  diary <-->|save, restore| file[/Backup file/]
```

| Part | Folder |
| --- | --- |
| Book | `src/book` |
| Controls | `src/controls` |
| Diary, lock and backup | `src/diary` |

It is made with React, TypeScript and Vite. The handwriting, drawing and icons come from other people's work, named on the diary's last page.

## Next

Version 2: keeping the diary in Google Drive.

Made by Muzamil Ali.
