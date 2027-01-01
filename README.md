# Build Tracker

Plan and track what you build with Codex or Claude, on a page that both of you use. The AI builds and adds proof. You decide what starts and what counts as done.

<img src="docs/home.png" alt="The Home page of the example build" width="800">

## Install

You need [Node.js](https://nodejs.org) 18 or newer, and Codex or Claude Code running on your own computer. The tracker has no other packages.

Give your AI session this link, or the zip file, and paste:

```text
Install Build Tracker from https://github.com/jfish01/build-tracker-template on this computer.
Put it in a folder that stays, read its AGENTS.md, and follow the setup there.
```

It runs the setup, checks it, gives you the link of your page and asks what you want to track. If Codex asks for permission to open a local page, that is the tracker starting.

To install it by hand, unzip the folder and run `node tracker.js setup --lead codex` (or `--lead claude`) in it.

After you restart your computer, open **Start Build Tracker** in the folder: the `.cmd` file on Windows, the `.command` file on a Mac.

## What you get

- **Overview** shows every build, what to do first, and your ideas for later.
- **Required Actions** lists everything that waits for you, with steps. What blocks a build comes first.
- **Batches** and **Releases** hold the work, as a list or a board, with status, proof, tags and what each piece waits for.
- **Questions** is where the AI asks. You pick an answer on the page.
- **Tasks**, **Sources** and **Audit** cover your own to-dos, the tools you use, and problems found in a test.
- Each release has prompts to copy for Codex, Claude and opencode, made from its card.

Press **Show an example** on the first page to try it with invented data.

## The rules it keeps

Only you can set a release to Done, start or accept a batch, and answer a question. The AI uses a command, `tracker.js`, that refuses to do these things. It also refuses "Needs your check" without proof, a release placed before one it needs, text that looks like a password or key, and your private notes.

This prevents mistakes, but it is not a security lock. An AI with full access to your computer could still edit the file. The full list for the AI is in [docs/RULES.md](docs/RULES.md).

## Your data

Everything is in `data/tracker.json` in this folder. The page is open only to your own computer, and nothing is sent anywhere by the tracker. Your AI service does see what your AI session reads.

- A copy is made on each day that you change something, in `data/backups`. The last 14 stay.
- **More > Save a backup** makes one file with everything, including your private notes. Keep it private.
- Do not put passwords, keys or customer data in the tracker.

## Update, or move from the first version

To update, ask your AI session: "Update Build Tracker. Follow the Update part of its AGENTS.md." Your data stays.

The first version was a Claude page with one project. Open it, use **More > Export backup**, then open that file here with **More > Open a backup**. It becomes a new build. If you renamed the status words in the old version, those releases show as Not started, with the old word in their notes. Your own prompt texts and builder settings from `settings.js` do not move.

## Use it on a phone

If you have a claude.ai account, Claude can publish the same page as a private artifact. Codex cannot read that copy. See [docs/CLAUDE-PAGE.md](docs/CLAUDE-PAGE.md).

## Problems

Run `node tracker.js check`. It says what is wrong. `node tracker.js help` lists every command.

## License

[MIT](LICENSE)
