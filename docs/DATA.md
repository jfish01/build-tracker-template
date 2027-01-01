# The form of the data

## Commands

```
node tracker.js show                      all builds
node tracker.js show garden               the state of one build
node tracker.js list builds/garden/data/questions.
node tracker.js get builds/garden/data/plan.R1
```

Send the fields to `write` as JSON on its input. This works in PowerShell:

```powershell
@'
{"fields": {"Decided": "The page is blue."}}
'@ | node tracker.js write builds/garden/data/plan.R1 --version 12
```

PowerShell can also break the quote marks in a long `node -e "..."` command. Send the script on the input in the same way: `@' ... '@ | node -`.

And this on a Mac or Linux:

```sh
node tracker.js write builds/garden/data/plan.R1 --version 12 <<'EOF'
{"fields": {"Decided": "The page is blue."}}
EOF
```

- `get` gives the document and its version. `write` needs that version. If somebody changed the document after you read it, the write is refused: read it again and make your change on the newest version.
- For a new document, leave out `--version`.
- `write` adds your fields to the document. Fields that you do not name stay. A list is replaced as a whole, so send all of it. `null` removes a field.
- For long text you can use `--file fields.json`. Put that file in the temporary folder of the computer and delete it after the write. Leave no files in the tracker or in the project.
- The tool writes the times itself: `added`, `addedAt`, `askedAt`, `readAt` and `plannedAt`. For `readAt` and `plannedAt`, send `true`.

## Paths

`builds/{build}` has the settings of a build. All its other data is at `builds/{build}/data/{kind}.{id}`. Ideas are at `ideas/{id}`. Ids have letters, digits and `-`. Dates are `YYYY-MM-DD`, and times are ISO, such as `2026-01-31T09:00:00Z`.

| Path | Fields |
|---|---|
| `builds/{build}` | `name`, `goal`, `type` (app, website, document, other), `repo`, `folder`, `check`, `categories` (list), `tabs` (questions, sources, audit) |
| `plan.{id}` | One release: `title`, `short`, `category`, `size` (S, M, L), `gate` (Required, Later), `dependencies` (list of ids), `order` (number), `added` (date), `fields` |
| `progress.{id}` | Its state: `status`, `links` (such as `pr:12`, `issue:3`), `evidence`, `notes`, `urgent`, `check` |
| `meta.runsheet` | `batches`: a list of `name`, `goal`, `ids` (in order), `plannedAt`. The owner adds `startedAt` and `acceptedAt` |
| `questions.{id}` | `num`, `title`, `text`, `why`, `release`, `group` (planning, fix, feature), `options` (list of `key`, `text`), `recommended`, `askedAt`. The owner adds `answer`, `answerText`, `answeredAt`. You add `readAt` after you read it |
| `tasks.{id}` | `title`, `why`, `steps` (list of `text`, `done`, and optional `link` {`label`, `url`} and `copy` [texts]), `links`, `doneWhen`, `owner` (`you` = the owner, `claude` = the AI), `due`, `high`, `status` (todo, doing, waiting, done), `type` (Account or key, Test, Decision, Approval, Other), `release`, `blocks` (a batch name), `after` (task ids), `notes` (list of `at`, `by`, `text`), `addedAt`, `addedBy` |
| `sources.{id}` | `name`, `start`, `domain`, `login`, `ids` (list of `label`, `value`), `keys` (list of `name`, `can`, `where`, `ends`), `manager` (a link), `state` (connected, fix, off), `lastCheck`, `loaded`, `notes` |
| `audit.{id}` | A finding: `title`, `rate` (must, later, drop), `area`, `kind` (fix, simplify, add), `size`, `found`, `effect`, `fix`, `proof`, `relation`, `order` |
| `meta.sessions` | `updatedAt`, `list` of `name`, `state` (working, you, hold, done), `now`, `next`, `you`, `task`. Only the main session writes it |
| `ideas/{id}` | `name`, `line`, `stage` (Idea, Thinking, Ready), `addedAt` |

The value `claude` in `owner`, `by` and `addedBy` means "the AI", also when the AI is Codex.

Only the page writes `steps.*`, `meta.settings`, `meta.seen` and `meta.tags`. Nobody but the owner uses `meta.personal`.

Status words, exactly: `Not started`, `Building`, `Needs your check`, `Built, Can't Test Yet`, `Done`, `On hold`.

## Fields of a release

`fields` can have `Goal`, `How to check it`, `Decided`, `Parts` (`1. First part 2. Second part`), `Files`, `Tests` and `Branch`.

```json
{"title": "Contact page", "category": "Features", "size": "S", "gate": "Required", "dependencies": ["R1"], "order": 2, "added": "2026-01-15",
 "fields": {"Goal": "A visitor can send a message.", "How to check it": "Send a test message. A thank-you text shows.", "Files": "src/contact.html, src/contact.js", "Tests": "test/contact.test.js"}}
```

## A finished release

```json
{"status": "Needs your check", "links": ["pr:12"], "evidence": "Ran npm test: 41 passed, 0 failed. Sent a test message and saw the thank-you text.",
 "check": {"where": "Contact page", "do": ["Open Contact.", "Send a test message."], "see": "A thank-you text."}}
```

If there is nothing to look at, use `"check": {"none": "the reason"}`.
