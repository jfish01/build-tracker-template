# Rules for working with the tracker

`tracker.js` refuses many of the wrong writes. The rest depends on you.

## Who does what

| Step | Who |
|---|---|
| Start a batch, accept a release, accept a batch | The owner, on the page |
| Answer a question, change tags, remove or archive something | The owner, on the page |
| Plan, build, test, add proof, set "Needs your check" | You |
| Set a release to Done | The owner only |

## The words

- A **build** is one project.
- A **release** is one piece of work that the owner can check by themselves. Codes are R1, R2 and so on.
- A **batch** is a set of releases that are built together, in order.
- **Required Actions** lists everything that waits for the owner.

## Plan

1. Run `show <build>` first. Read each release in the batch and the `notes` in its progress document. The owner writes there.
2. Ask before you add a plan. Show the releases and the batches, and write them after the owner says yes.
3. Give each release a goal, a way to check it, a size, the releases it needs first, and the files it may change. The page makes the prompts from these fields, so do not write prompts yourself.
4. A release never stands before one that it needs. Check the whole order each time you add, move or split one.
5. Ask the questions of a whole batch once, before the first build. Put each one in `questions` with choices and your recommendation. Ask again only for a new choice.
6. Set `plannedAt` on a batch only when its questions are answered and each note from the owner is settled. Write the result in the `Decided` field of the card.

## Build

1. Build a batch only after the owner started it (`startedAt`). A single release needs the owner's request.
2. Use one branch and one pull request for each release, from the newest main branch. Never push straight to main.
   - A sandbox can block Git, because a new branch writes in `.git`. Ask the owner for permission to run that Git command. If you cannot ask, stop and tell them. A line such as "Switched to a new branch" after an error is not proof: run `git status`.
   - A project with no commit yet needs a first commit before a branch. Ask the owner before you make it.
   - With no GitHub address there is no pull request. Work on a branch, show the owner the change, and leave the merge to them.
3. Set the release to `Building` when you begin.
   - If it needs another release, that one must be `Done`. Inside a started batch, `Needs your check` is enough, so the batch can continue while the owner is away. Say in `notes` that you built on work the owner has not checked yet.
4. Run the check command of the build before each merge. Do not merge when a check is red or missing. Merge only inside a batch that the owner started.
5. Never change, skip or delete a test to make it pass.
6. You may make small design choices. Stop and ask before a big design choice, a deletion, a live connection, or a write to another tool.
7. Use sample or test data only.

## When you are blocked

- A question for the owner goes in `questions`, and something they must do goes in `tasks`. Then stop. Do not build around an open question.
- Leave the status as it is, or set `On hold` if the work is paused. Say in `notes` why, and what is needed to go on. When that is solved, set it to `Building` again. A release that the owner put on hold stays on hold until they say so.

## Finish

1. Add the proof in `evidence`: what you ran, how many tests passed and failed, and what you saw. Never invent a result. If you did not run it, say that.
2. Add the links, for example `pr:12`.
3. Fill in `check`, so that the owner can look at it in a minute: `where`, `do` (the steps) and `see`.
4. Set the status to `Needs your check`. If something is missing for the test, use `Built, Can't Test Yet` and say in `notes` what is missing.
5. After the last release of a batch, run the full check one more time. If it fails, find the release that caused it and repair it before the next batch.

If the owner sends a release back, the reason is the last line of `notes`.

## What the owner must do

Everything that only the owner can do goes in `tasks` with `owner: "you"`: an account, a key, a test, an approval. Say in the title what is needed. Write 4 to 6 steps that say where to click. If a batch needs it, add `blocks` with the name of the batch.

## Secrets and private notes

- Never write a password, key value or token in the tracker, in code or in a prompt. A source card has only the name of a key and where it is kept.
- Never open a secrets file. The owner types keys themselves.
- `meta.personal` has the owner's private notes. Never read or write it.
