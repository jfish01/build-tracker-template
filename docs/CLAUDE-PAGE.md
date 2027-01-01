# Run the tracker as a private Claude page

This works on a phone and needs a claude.ai account. The data is in the page's own database, separate from `data/tracker.json`. Codex cannot use it, and `tracker.js` does not guard it, so follow [RULES.md](RULES.md) yourself.

1. Publish the files in `page/` as a new private artifact, with the same names and no folder in front: `index.html`, `style.css`, `shared.js`, `prompts.js`, `loader.js`, `overview.js`, `actions.js`, `app.js`. Title: Build Tracker. Icon: checklist. Publish nothing else.
2. Give it exactly these capabilities, right after you publish if your tool does that separately:
   `{"db": {"rules": [{"path": "", "read": "view", "write": "owner"}]}, "downloads": {}}`
3. Read the capabilities back, and list the collection `builds`. It must answer, and it is empty at the start. Do not write test data.
4. To bring in data from the computer, run `node tracker.js backup`. The person opens that file on the page with More > Open a backup.
5. Give the person the link.

Later sessions read and write with the artifact database tools. The note at the top of `loader.js` has the format. Read a document just before you write it, send its version, and use merge. Do not publish the page again to change data.

Keep the page private. Anyone who can open it can read all of its data, with the private notes.
