# Build Tracker Template

A private web page that tracks what you build with Claude. It runs as an artifact on claude.ai, so you can open it on your computer and your phone.

<img src="docs/home.png" alt="The Home page with the sample plan" width="800">

- **Home** shows what waits for you: releases to check, questions to answer and the next batch.
- **Batches** groups the work. You start a batch, and later you accept it.
- **Releases** lists every piece of work, with its status, proof and what it waits for.
- **Questions** is where Claude asks and you answer.
- **Data sources** keeps one card for each tool your project uses: its links, login name, IDs, key names and end dates. It links to your password manager and never holds a password or key value.
- Each release has prompts that you copy into Claude Code. Its status is a menu at the top of the card.

One rule holds it together: Claude builds and adds proof, but **only you set a release to Done**. You start each batch, accept each release, then accept the batch.

## Start

You need a claude.ai account and a Claude session that can publish artifacts. Claude Code can.

1. Give Claude this folder, or the zip file.
2. Open [STARTER-PROMPT.md](STARTER-PROMPT.md), copy the prompt and paste it.
3. Claude asks for your project name and a few details, publishes the page and gives you the link.
4. Open the link. The page shows an invented sample plan, or the start screen if you asked Claude to leave the sample out.
5. When you are ready for your own plan, press **Remove the sample**, then **Copy the first prompt**, and paste it in Claude.

If you open `page/index.html` on your computer, you can look around, but nothing saves. Saving works only on the published page.

## What is in the folder

| File | What it is |
|---|---|
| `STARTER-PROMPT.md` | The prompt that publishes the page |
| `page/settings.js` | Your settings. The only file you need to change |
| `page/plan.js` | The sample plan |
| `page/prompts.js` | Fills in the prompt texts from the settings |
| `page/loader.js` | Loads and saves the data. The note at the top is the guide for Claude |
| `page/app.js`, `page/style.css`, `page/index.html` | The page itself |
| `docs/home.png` | The picture in this file |

## Data sources and your password manager

Press **Data sources**, then **Add source**. Each card can hold the start page, domain, login name, IDs, status, last check and the names of the keys, with what each key can do and when it ends.

Keep the secrets in a password manager, such as Bitwarden or 1Password. On the card, save only the link to the saved item. The page is not connected to your password manager.

The page refuses text that looks like a password, key or token, but it cannot find every one. Check what you type.

## Change the settings

Everything is in `page/settings.js`, with a note beside each part:

- project name, tracker link and repo address
- categories, sizes, types and the words for each status
- the commands that check your project, and your rules. These go into every prompt
- the builders. Claude is on. Codex and opencode are there, switched off. Set `on: true` to use one
- the prompt texts

Then ask Claude to publish the new `settings.js` to your tracker. Your saved data stays.

Two things to know:

- If you rename a status after you start, put the old name in `oldNames`. If you do not, saved releases show as the first status.
- The project name also names the backup file and the saved view on each device. Give each tracker its own name so they do not mix.

## Delete the sample

Press **Remove the sample** on Home. Or, before you publish, replace everything in `page/plan.js` with this line:

```js
window.PLAN = {sample: false, batches: [], releases: [], questions: []};
```

## How a Claude session reads and writes the tracker

The plan and the progress are in the database of the page, not in the files. Claude reads and writes them with its artifact database tools (`db_list`, `db_get` and `db_write`, or `read_db` and `write_db` in the built-in Artifact tool). It does not publish the page again for that.

| Document | What it holds | Fields |
|---|---|---|
| `plan/{id}` | One release | `title`, `short`, `order`, `category`, `size`, `type`, `dependencies` (list of ids), `added` (date), `fields`. Write `deleted: true` to hide a release |
| `progress/{id}` | Its state | `status`, `links` (such as `pr:12` or `issue:3`), `evidence`, `notes`, `urgent`, `check` |
| `questions/{id}` | One question | `num`, `title`, `text`, `why`, `release`, `options` (list of `key` and `text`), `recommended`, `askedAt`. You add `answer`, `answerText` and `answeredAt`. Claude adds `readAt` |
| `meta/runsheet` | The batches | `batches`: a list of `name`, `goal`, `ids`, `plannedAt`, `startedAt`, `acceptedAt`. Claude sets `plannedAt` when the questions of a batch are answered, and the batch shows **Planned** until you start it |
| `sources/{id}` | One data source | `name`, `order`, `start`, `domain`, `login`, `ids` (list of `label` and `value`), `keys` (list of `name`, `can`, `where` and `ends`), `manager` (a link), `state` (`connected`, `fix` or `off`), `lastCheck`, `loaded`, `notes`. Never a password, key value or token |
| `steps/{id}` | Prompt steps you ticked | Written by the page |
| `meta/settings`, `meta/seen` | The page's own memory | Written by the page |
| `meta/personal` | Your notes and reminders | Private. Claude does not read or write it |

Inside `plan/{id}`, `fields` can have: `Goal`, `Problem`, `Decided`, `Parts` (list), `How to check it`, `Files` (list), `Tests` (list) and `Branch`. Other names also show on the card.

Inside `progress/{id}`, `check` is the short box that you see first when you check a release: `where`, `first`, `do` (list of steps), `see` and `new`. If there is nothing to look at, use `none` with the reason.

An example of one release:

```json
{"title": "Add a login page", "short": "Login page", "order": 1, "category": "Features", "size": "M", "type": "Required",
 "dependencies": [], "added": "2026-01-15",
 "fields": {"Goal": "People can sign in.", "How to check it": "Sign in with the test account. Home opens.", "Parts": ["The form", "The check"]}}
```

The rules for Claude:

1. Read a document just before you change it, and send its version with the write (`ifVersion`). If the write is refused, read again and try again. This way you never erase the work of the owner or another session.
2. Use `merge`, so fields that you do not name stay. A batch list is one field: send the full list.
3. Use the exact status names from `settings.js`.
4. When a release is finished, add the PR, the test counts and the proof, and set it to "Needs your check".
5. Only the owner sets "Done", starts a batch, accepts a batch and answers questions. The owner does this on the page.

## Back up and restore

- **Back up:** More > Export backup. You get a file such as `my-project-build-tracker-backup-2026-01-15.json`. If your browser blocks the file, the page copies the backup instead. Paste it into a `.json` file.
- **Restore:** More > Import backup. The page asks before it changes anything, and warns you if the file is from another project. It replaces every card, batch, question, data source and note that is in the file. Cards that are not in the file stay.
- The backup includes your private notes. Keep the file private.

## Who can see it

A new artifact is private to you. If you share it, those people can read everything in it, **including My notes, My reminders and Data sources**. They cannot change anything, because only the owner can write.

Do not put passwords, keys or customer data in the tracker.

## License

[MIT](LICENSE). You can use, change and share it.
