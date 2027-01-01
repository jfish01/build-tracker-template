# Build Tracker: instructions for the AI session

This folder is a finished tool, not a project to develop. It is a page on the person's own computer that plans and tracks what they build with AI. You build and add proof. The person starts batches, accepts work and answers questions on the page. You both use one data file, `data/tracker.json`, and you reach it only through `tracker.js`.

If the person says "install this", "set this up" or gives you the zip or the Git link, do the setup below.

## Setup

1. Put the folder in a place that stays, such as `build-tracker` in the person's home folder or beside their projects. A temporary folder is wrong, because the data lives in it. Unzip it or clone it there first. If it is there already with a `data` folder, do not replace it: see "Update" below.
2. Run `node --version`. Version 18 or newer is necessary. If Node.js is missing, ask the person before you install it (https://nodejs.org). Nothing else is installed.
3. In this folder, run one of these. Use the AI that is running now.
   - Codex: `node tracker.js setup --lead codex`
   - Claude: `node tracker.js setup --lead claude`
   The setup opens a page at `http://localhost:4780`. In a sandbox, opening a local port can be blocked. Then ask the person for permission to run this same command outside the sandbox. Do not turn the sandbox off for everything.
4. Every line of the check must say `OK`. If one says `WRONG`, repair it and run the setup again.
5. Give the person the link. Then ask, in one message, what they want to track: the name, the goal in one line, the project folder and the GitHub address if there is one. Or they press "Show an example" on the page to look around first.
6. With their answer, run:
   - `node tracker.js new-build --name "..." --goal "..." --type app --folder "..." --repo "..." --check "..."`. The type is `app`, `website`, `document` or `other`. `--check` is the command that tests the project. Leave out what they do not have.
   - `node tracker.js connect "<project folder>" --build <id>`. This adds a short block to `AGENTS.md` and `CLAUDE.md` in the project, so later sessions know the tracker and its rules. Tell the person before you do it, because it changes files in their project.
7. Finish with a short report: the link, what the check said, where the data is, and that `Start Build Tracker` in this folder opens the page after a restart of the computer.

Do not add invented releases, questions or tasks to a new build. Do not run `setup` in the cloud for a person who wants the page on their own computer: say that the session must run on their computer.

## Daily work

Read [docs/RULES.md](docs/RULES.md) before you plan, build or write a card, and [docs/DATA.md](docs/DATA.md) before your first write. `node tracker.js help` lists every command. Run one tracker command at a time: a long line with many commands often needs an extra permission.

If your work folder is another project, your sandbox can block writes to this folder. In Codex, start with `codex --add-dir "<this folder>"`. In Claude Code, use `/add-dir <this folder>`.

## Never

- Edit `data/` by hand, or send requests to the page's server. The page acts for the owner. You are not the owner.
- Look for a way around a line that says `Refused`. Tell the person what it said.
- Change files in `page/`, `lib/` or `tracker.js` unless the person asks to change the tool itself. If they do, run `node --test test/tracker.test.js` after the change.
- Commit or share `data/`. It is in `.gitignore`.

## Update

Save a copy first: `node tracker.js backup`. Stop the page with `node tracker.js stop`. Then run `git pull`, or copy the new files over the old ones and leave `data/` alone. Run the setup again.

If the person moves this folder, stop the page first. After the move, run the setup and then `connect` again for each project, because the projects hold the full path.

The first Build Tracker Template kept one project in a Claude page. In that page, use More > Export backup. Then run `node tracker.js import <file.json>`. It becomes a new build.

## Private Claude page

A person with a claude.ai account can run the same page as a private artifact, to use it on a phone. Only Claude can read or write that copy. Do this only if they ask: [docs/CLAUDE-PAGE.md](docs/CLAUDE-PAGE.md).
