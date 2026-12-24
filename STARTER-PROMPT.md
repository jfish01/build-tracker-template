# Starter prompt

Give Claude this folder (or the zip file). Then copy everything in the box and paste it.

```text
Set up my own Build Tracker from the Build Tracker Template folder that I gave you. If it is a zip file, unzip it first. Read README.md before you start.

1. Ask me these in one short message, with a suggested answer for each:
   - the project name
   - the repo address, if there is one
   - the commands for the quick check and the full check of my project
   - which builders to switch on (Claude is on; Codex and opencode are optional)
   - keep the sample plan to try the page, or start empty

2. Change only page/settings.js with my answers. If I want to start empty, replace all of page/plan.js with:
   window.PLAN = {sample: false, batches: [], releases: [], questions: []};
   Run node --check on both files.

3. Publish the files in the page folder as a new private artifact of mine, with index.html as the page. Give each file the same name, with no folder in front: index.html, style.css, settings.js, plan.js, prompts.js, loader.js, app.js. Do not publish README.md, LICENSE, the docs folder or this file.
   Title: my project name and "Build Tracker". Icon: checklist.

4. Give the page exactly these capabilities:
   {"db": {"rules": [{"path": "", "read": "view", "write": "owner"}]}, "downloads": {}}
   This means: people I share the page with can read it, and only I can change it. If your tool sets capabilities in a separate step, do that right after you publish.

5. Check it: read back the declared capabilities, and list the "progress" collection of the database. It must answer, and it is empty at the start. Do not write test data.

6. Put the link of the new page in trackerUrl in page/settings.js, and publish that file to the same artifact. Keep the other files and the capabilities.

7. Give me the link. Tell me in a few lines what you checked and what you could not check.

Rules that stay for every later session:
- The plan and the progress live in the database of the page. The note at the top of loader.js shows the format. Do not publish the page again to change them.
- Read a document just before you change it, and send its version (ifVersion).
- Never set a release to Done. Never start or accept a batch. Only I do that, on the page.
- Never write a password, key value or token in the tracker. A data source card holds only key names and a link to my password manager.
- Never read or write meta/personal. Those are my private notes.
- Do not share the page or make it public.
```

If Claude says it cannot publish an artifact, use Claude Code or the Claude desktop app, and check that artifacts are on in your claude.ai settings.
