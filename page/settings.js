'use strict';
/* Your settings. This is the only file you must change for a new project.
   Change the text between the quote marks. Keep the names on the left, because the page uses them. */
window.SETTINGS = {

  /* ---------- your project ---------- */
  project: 'My Project',          // Shows at the top. It also names the backup file and the saved view on each device.
  trackerUrl: '',                 // The claude.ai link of this page. Add it after the first publish, so prompts can point to it.
  repoUrl: '',                    // Example: 'https://github.com/your-name/your-repo'. Empty: PR numbers show without a link.
  prPath: '/pull/',               // GitHub. For GitLab use '/-/merge_requests/'.
  issuePath: '/issues/',          // GitHub. For GitLab use '/-/issues/'.
  mainBranch: 'main',
  remote: 'origin',

  /* ---------- lists ---------- */
  categories: ['Setup', 'Features', 'Look and help', 'Data', 'Testing', 'Other'],

  /* From small to large. */
  sizes: [
    {name: 'S', means: 'Small. One short session.'},
    {name: 'M', means: 'Medium. A few parts.'},
    {name: 'L', means: 'Large. Think about a split first.'}
  ],

  /* The first type counts in the progress bar on Home. A release with no type gets the last one. */
  types: [
    {name: 'Required', means: 'Needed before launch.'},
    {name: 'Later', means: 'After launch, or only if you need it.'}
  ],
  milestone: 'Before launch',     // The title above the progress bar.

  /* You can change name and means. Do not add, remove or change a key: each key has its own place in the flow.
     If you rename a status after you start, put the old name in oldNames, or saved releases show as the first status. */
  statuses: [
    {key: 'new', name: 'Not started', means: 'It can start when the releases it needs are done.', oldNames: []},
    {key: 'build', name: 'Building', means: 'Work is going on now.', oldNames: []},
    {key: 'check', name: 'Needs your check', means: 'Claude finished it and added the proof. You accept it or send it back.', oldNames: []},
    {key: 'done', name: 'Done', means: 'You accepted it. Only the owner sets this.', oldNames: []},
    {key: 'hold', name: 'On hold', means: 'Paused, or an idea for later.', oldNames: []}
  ],

  /* What the letters in a release code mean, for the "What the words mean" list. Example: {R: 'Release', F: 'Fix'} */
  codes: {R: 'Release', F: 'Fix'},

  /* ---------- checks: these go into every prompt ---------- */
  checks: {
    quick: '',                    // Command for a fast check. Example: 'npm test -- login'
    full: '',                     // Command for the full check. Example: 'npm run build && npm test'
    rules: [
      'Never change, skip or delete a test to make it pass.',
      'Use sample or test data only.',
      'Put no passwords, keys or customer data in code or in a prompt.',
      'Do not invent a result. No pasted output means not done.'
    ]
  },

  /* ---------- builders ----------
     on: true shows the builder on each card. The first one that is on is the default. With one builder on, the page shows no choice.
     flow 'request': one prompt. The builder plans, builds, tests and reviews.
     flow 'steps': small prompts (check, build and check each part, finish), and Claude reviews at the end. */
  builders: [
    {key: 'claude', name: 'Claude', on: true, flow: 'request', paste: 'Paste it in a Claude Code session in your project folder.'},
    {key: 'codex', name: 'Codex', on: false, flow: 'steps', command: 'codex', guide: 'AGENTS.md'},
    {key: 'opencode', name: 'opencode', on: false, flow: 'steps', command: 'opencode', guide: 'AGENTS.md'}
  ],

  /* ---------- prompt texts ----------
     Words in { } are filled in from the settings and the card. If a line has an empty { }, the page leaves that line out.
     For every prompt: {project} {repo} {tracker} {main} {remote} {quick} {full} {rules} {status_check} {status_done}
     For a release: {id} {title} {goal} {decided} {done_when} {files} {tests} {needs} {pr} {branch} {builder} {guide} {folder} {parts}
     For one part (build and check): {part} {n} {total} {commit_before}
     For a batch: {batch} {items} {result} */
  prompts: {
    plan: `Fill my Build Tracker for {project}.
Tracker: {tracker}
Repository: {repo}
Ask me what I want to build. Ask one short batch of questions, with a suggested answer for each.
Then propose batches and releases. A release is one piece that I can check by myself. Give each release a goal, a way to check it, a size, a type and what it needs first.
Show me the plan. After my yes, write it to the database of the tracker. Do not start to build.`,

    batch: `I approve the start of {batch} in {project}. Releases, in order: {items}.
Tracker: {tracker}
Repository: {repo}
Result to prove: {result}
Read each card in the tracker first. Ask me your questions for the whole batch once, then build. You can put questions on the Questions page.
Use one branch and one PR for each release, from the latest {main}. Before each merge, run: {full}
You may make small design choices. Stop and ask me before a big design choice, a deletion, a live connection, or a write to another tool.
When a release is finished, add its PR, test counts and proof to its card and set it to "{status_check}". I accept each release, then the batch. Never set a release to "{status_done}".
Rules:
{rules}`,

    request: `Build {id} {title} in {project}.
Tracker: {tracker}
Repository: {repo}
Read its card in the tracker first.
Use a new branch from the latest {main}. Never push straight to {main}.
Tell me your start plan (scope, files, tests, size) and wait for my go. Then build it, run this, and fix what fails: {full}
Open a PR and review the full change. Merge only inside a batch that I started. If not, stop before the merge.
On the card, add the PR, the test counts and the proof, and set it to "{status_check}". Never set it to "{status_done}".
Rules:
{rules}`,

    prepare: `{id} {title}
Step: check only. Change no file. This prompt is your task brief.
Read {guide} first, if it exists.
Folder: {folder}
Branch: {branch}

1. Confirm the folder and the branch. git status must be clean. Run: git fetch {remote}
2. Create the branch from {remote}/{main}, or switch to it if it exists.
3. Confirm that the work it needs is in {remote}/{main}: {needs}
4. Read the files below and make your plan for these parts:
{parts}

Goal: {goal}
Decided: {decided}
Files: {files}
Done when: {done_when}

Report: branch, last commit, your plan for each part, risks and open questions. Then stop.`,

    build: `{id} {title}
Step: build part {n} of {total}. This prompt is your task brief.
Read {guide} first, if it exists.
Folder: {folder}
Branch: {branch}

This part: {part}
Goal of the release: {goal}
Decided: {decided}
Files: {files}

Start: git status must be clean.
The last commit must be "{commit_before}".
Do this part only. Add or update a test for it. Then run: {quick}
Do not commit. A new chat checks this part first.

Stop and ask if you need another file, a design choice, a live connection or a weaker test, or if the same test fails after 2 fixes.
Do not merge. Never push to {main}.
Rules:
{rules}

Proof: paste git diff --stat and the end of each output, with the test counts. Then stop.`,

    check: `{id} {title}
Step: check part {n} of {total}. You did not write this code. Change no file.
Folder: {folder}
Branch: {branch}

The part: {part}
Files: {files}

Run git add -N . and read git diff, so that you also see new files. Then run: {quick}
Look for: work that is missing or outside the part, files outside the list, weaker tests, a new test that passes without the change, names or keys in code.
No problem: write PASS, commit the changed files as "{id} part {n}", and do not push.
A problem: write FAIL with the exact file and line. Do not fix it. Do not commit.
Rules:
{rules}

Proof: paste the end of each output, with the test counts. 0 tests is not a pass. Then stop.`,

    finish: `{id} {title}
Step: finish. Change no code.
Folder: {folder}
Branch: {branch}

Start: git status must be clean and the last commit must be "{id} part {total}".
Files: {files}
Done when: {done_when}

1. Run: git fetch {remote}
2. Compare git diff {remote}/{main}...HEAD --stat with the file list.
3. Run the full check. It must pass: {full}
4. Run: git push {remote} {branch}
5. Open a draft PR into {main} with the title "{id}: {title}". If a PR for this branch exists, update it. Do not open a second one.

Do not merge.
Rules:
{rules}

Proof: PR link, last commit and the end of the output, with the test counts. Then stop.`,

    review: `Review {id} {title}. {builder} built it on branch {branch}. I ask you to review it and merge it.
Its PR: {pr}
Tracker: {tracker}
Repository: {repo}

Goal: {goal}
Done when: {done_when}
Files it may change: {files}

1. Read the whole diff against the goal and the file list.
2. Look for: missing or extra work, weaker or deleted tests, tests that prove nothing, invented results, real data, names or keys.
3. Run this yourself. Do not trust the counts in the PR: {full}
4. Fix small problems on the same branch. For a big problem, stop and tell me.
5. Merge the PR only with 0 failures.
6. On the card, add the PR, the test counts and the proof, and set it to "{status_check}". Never set it to "{status_done}".
Rules:
{rules}`
  },

  /* Short prompts for a builder with flow 'steps', when it goes wrong. */
  helpers: [
    {id: 'h-resume', label: 'Continue after a stop or a new model', text: `We stopped in the middle of {id}. Do not start over. Do not switch the branch. Keep all changes. Edit nothing.
Folder: {folder}
The branch must be {branch}.
Run git status --short, git log -3 --oneline and git diff --stat, and paste the output.
Tell me the last committed part and what is changed but not committed. Then stop.`},
    {id: 'h-test', label: 'A test failed: is the app or the test wrong?', text: `Stop fixing {id}. Edit nothing. Run this and paste the output: {quick}
For each failed test give the file, the first error line, and whether this branch changed that test.
Then say in one line: the app is wrong, or the test is wrong, and the proof. A test is wrong only if it checks something that this task changes on purpose.
Do not guess. Then stop.`},
    {id: 'h-loop', label: 'It goes in circles or leaves the task', text: `Stop now. Edit no file. Run git status --short and git diff --stat, and paste the output.
The task is only {id} {title}.
Files: {files}
List your last 5 changes and why you made each one. Name each change that is outside the task or the files.
Say in 3 lines what the real cause is. If you do not know, say so. Then stop.`}
  ]
};
