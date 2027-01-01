'use strict';
/* General builder prompts. makePrompts(build) gives the prompts of one build, made from its settings.
   P.steps(item, builder, ctx) gives the steps of one release. ctx: {prs: [numbers of merged work it needs], pr: number of its own PR or null}.
   Claude gets one request. Codex and opencode get small steps, and each step is a prompt that stands alone: a new chat knows nothing about this page.
   Every prompt says who it is for, and ends with a report in the same form as the card, so the person knows where each line goes. */
{
  const words = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').split('-').filter(Boolean);
  const field = (item, ...keys) => { for (const k of keys) { const v = item.fields?.[k], t = (Array.isArray(v) ? v.join('\n') : String(v ?? '')).trim(); if (t) return t; } return ''; };
  const split = text => text.split(/\n+|,\s*(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  const text = list => list.filter(x => x !== null && x !== '').join('\n').replace(/\n{3,}/g, '\n\n');
  const RULES = ['Never change, skip or delete a test to make it pass.', 'Use sample or test data only.', 'Put no passwords, keys or customer data in code or in a prompt.', 'Do not invent a result. No pasted output means not done.'].map(r => '- ' + r).join('\n');

  window.makePrompts = build => {
    const P = {}, repo = build.repo, check = build.check || 'the full build and all tests';
    const all = {claude: 'Claude', codex: 'Codex', opencode: 'opencode'}, lead = P.lead = T.lead;
    P.names = repo ? {[lead]: all[lead], ...all} : {[lead]: all[lead]};
    P.oldKeys = {}; P.oldSteps = {}; P.oldBranch = () => ''; P.approval = null; P.terminal = 'a terminal';
    P.own = b => b !== lead && Object.hasOwn(all, b);
    P.folder = b => '$HOME/' + (words(build.name).join('-') || 'project') + '-' + b;
    P.setup = b => 'git clone "' + repo + '" "' + P.folder(b) + '"';
    P.open = b => 'cd "' + P.folder(b) + '"; ' + b;
    P.setupNote = b => P.names[b] + ' works in its own copy of the project, so two builders never change the same files. Run this one time in a terminal:';
    P.openWith = b => P.names[b]; P.setupMore = () => '';
    P.parts = item => {
      const all = field(item, 'Parts', 'Build task'), list = /(?:^|\s)\d+\.\s+\S/.test(all) ? all.split(/(?:^|\s+)\d+\.\s+/) : all.split('\n');
      const out = list.map(s => s.trim()).filter(Boolean);
      return out.length ? out : [field(item, 'Goal', 'Fix') || item.title];
    };
    P.files = item => split(field(item, 'Files')); P.tests = item => split(field(item, 'Tests')); P.risk = () => []; P.notReady = () => '';
    P.branch = (item, b) => field(item, 'Branch') || b + '/' + [...words(item.id), ...words(item.short || item.title).slice(0, 4)].join('-');
    /* What a card still needs before the prompts are good. The page shows it with a button. */
    P.missing = item => [field(item, 'Goal', 'Fix') ? '' : 'the goal', field(item, 'How to check it') ? '' : 'how to check it', P.files(item).length ? '' : 'the files it may change'].filter(Boolean);

    const goal = item => field(item, 'Goal', 'Fix') || item.title;
    const doneWhen = item => field(item, 'How to check it') || 'the goal works.';
    const decided = item => { const d = field(item, 'Decided', 'Settled'); return d ? 'Decided: ' + d : null; };
    const files = item => 'Files: ' + ([...P.files(item), ...P.tests(item)].join(', ') || 'the card has no list. Propose one, then keep to it.');
    const head = (item, b, step) => ['For ' + P.names[b] + '. ' + item.id + ' ' + item.title, 'Step: ' + step, 'This prompt is the full task. Read AGENTS.md first, if it exists.', 'Folder: ' + P.folder(b), 'Branch: ' + P.branch(item, b)];
    const card = 'End with a report that I can copy to the card of this release:\nStatus: \nPR: \nTests: (passed and failed)\nProof: (what you saw, with the end of the output)\nOpen questions: ';

    function prepare(item, b, ctx) {
      return text([...head(item, b, 'check only. Change no file.'), '\n1. Confirm the folder. git status must be clean. Run: git fetch origin',
        '2. Create the branch from the newest main branch, or switch to it if it exists.', ctx.prs.length ? '3. Confirm that the work it needs is in the main branch: ' + ctx.prs.map(n => 'PR ' + n).join(', ') : '3. It needs no earlier PR.',
        '4. Read the files below and make your plan for these parts:', ...P.parts(item).map((p, n) => '   Part ' + (n + 1) + ': ' + p), '\nGoal: ' + goal(item), decided(item), files(item), 'Done when: ' + doneWhen(item),
        '\nReport: branch, last commit, your plan for each part, risks and open questions. Then stop.']);
    }
    function make(item, b, n, total, part) {
      return text([...head(item, b, 'build part ' + n + ' of ' + total + '.'), '\nThis part: ' + part, 'Goal of the release: ' + goal(item), decided(item), files(item),
        '\nStart: git status must be clean' + (n > 1 ? ' and the last commit must be "' + item.id + ' part ' + (n - 1) + '"' : '') + '.', 'Do this part only. Add or update a test for it. Then run ' + check + '.', 'Do not commit. A new chat checks this part first.',
        '\nStop and ask if you need another file, a design choice, a live connection or a weaker test, or if the same test fails after 2 fixes.', 'Do not merge. Never push to the main branch.', 'Rules:\n' + RULES, '\nReport: git diff --stat and the end of each output, with the test counts. Then stop.']);
    }
    function look(item, b, n, total, part) {
      return text([...head(item, b, 'check part ' + n + ' of ' + total + '. You did not write this code. Change no file.'), '\nThe part: ' + part, files(item), '\nRun git add -N . and read git diff, so that you also see new files. Then run ' + check + '.',
        'Look for: work that is missing or outside the part, files outside the list, weaker tests, a new test that passes without the change, names or keys in code.', 'No problem: write PASS, commit the changed files as "' + item.id + ' part ' + n + '", and do not push.', 'A problem: write FAIL with the exact file and line. Do not fix it. Do not commit.', 'Rules:\n' + RULES, '\nReport: PASS or FAIL, and the end of each output with the test counts. 0 tests is not a pass. Then stop.']);
    }
    function finish(item, b, ctx, total) {
      return text([...head(item, b, 'finish. Change no code.'), '\nStart: git status must be clean and the last commit must be "' + item.id + ' part ' + total + '".', files(item), 'Done when: ' + doneWhen(item), '\n1. Run: git fetch origin', '2. Compare the changed files with the file list.', '3. Run ' + check + '. It must pass.', '4. Push only this branch: git push origin ' + P.branch(item, b),
        ctx.pr ? '5. PR ' + ctx.pr + ' exists. Update it. Do not open a second one.' : '5. Open a draft PR into the main branch with the title "' + item.id + ': ' + item.title.replace(/"/g, "'") + '".', '\nDo not merge.', 'Rules:\n' + RULES, '\n' + card]);
    }
    const write = 'On its card, add the links, the test counts and the proof, and set it to "Needs your check". Never set it to "Done".';
    function review(item, b, ctx) {
      return text(['For ' + AI + '. Review ' + (ctx.pr ? 'PR ' + ctx.pr : 'the draft PR') + ' of ' + item.id + ' ' + item.title + '. ' + P.names[b] + ' built it on branch ' + P.branch(item, b) + '. I ask you to review it and merge it.', 'Repository: ' + repo, P.where(), '\nGoal: ' + goal(item), 'Done when: ' + doneWhen(item), files(item),
        '\n1. Read the whole diff against the goal and the file list.', '2. Look for: missing or extra work, weaker or deleted tests, tests that prove nothing, invented results, real data, names or keys.', '3. Run ' + check + ' yourself. Do not trust the counts in the PR.', '4. Fix small problems on the same branch. For a big problem, stop and tell me.', '5. Merge the PR only with 0 failures.', '6. ' + P.report(), 'Rules:\n' + RULES]);
    }
    P.request = item => text(['For ' + AI + '. Build ' + item.id + ' ' + item.title + ' in ' + build.name + '.', repo ? 'Repository: ' + repo : null, build.folder ? 'Folder: ' + build.folder : null, P.where(), '\nGoal: ' + goal(item), decided(item), P.parts(item).length > 1 ? 'Parts:\n' + P.parts(item).map((p, n) => (n + 1) + '. ' + p).join('\n') : null, P.files(item).length || P.tests(item).length ? files(item) : null, 'Done when: ' + doneWhen(item),
      '\nTell me your start plan and wait for my go. Then do it, check it, and fix what fails.', repo ? 'Use a new branch from the newest main branch. Run ' + check + '. Open a PR and review the full change. Merge only inside a batch that I started. If not, stop before the merge.' : null, P.report(), 'Rules:\n' + RULES]);
    /* The AI can write to a tracker that runs with tracker.js or as an artifact. It can not reach a page that a person opened as a file. */
    P.where = () => T.local ? null : T.tool ? 'Tracker: ' + T.tool + '. Start with: ' + T.tool + ' show ' + build.id + '. Follow docs/RULES.md in the folder of that tool.' : 'Tracker: ' + trackerName() + '. The data of this build is at ' + 'builds/' + build.id + '/data/' + '. The note at the top of its loader.js shows the format.';
    P.report = () => T.local ? card : write;
    P.batch = (b, codes) => text(['I approve the start of ' + b.name + ' in ' + build.name + '. Releases, in order: ' + codes.join(', ') + '.', repo ? 'Repository: ' + repo : null, build.folder ? 'Folder: ' + build.folder : null, P.where(), 'Result to prove: ' + (b.goal || 'each release passes its own check'),
      T.local ? '\nThe releases:\n' + b.list.map(i => i.id + ' ' + i.title + '\n  Goal: ' + goal(i) + '\n  Done when: ' + doneWhen(i)).join('\n') + '\n' : 'Read each card in the tracker first.', 'Ask me your questions for the whole batch once, then build.', repo ? 'Use one branch and one PR for each release, from the newest main branch. Before each merge, run ' + check + '.' : null,
      'You may make small design choices. Stop and ask me before a big design choice, a deletion, a live connection, or a write to another tool.', T.local ? 'For each release, ' + card[0].toLowerCase() + card.slice(1) : 'When a release is finished: ' + write[0].toLowerCase() + write.slice(1), 'I accept each release, then the batch.', 'Rules:\n' + RULES]);
    P.task = t => 'Task from my Build Tracker, build ' + build.name + ': ' + t.title;

    P.steps = (item, b, ctx) => {
      if (!P.own(b)) return [{id: 'request', label: 'Send the request to ' + AI, text: P.request(item), to: 'Paste it in a new ' + AI + ' session' + (build.folder || repo ? ' in your project folder.' : '.')}];
      const chat = 'Paste it in a new ' + P.names[b] + ' chat.', parts = P.parts(item), out = [{id: 'prepare', label: 'Check before you start', text: prepare(item, b, ctx), to: chat}];
      parts.forEach((part, k) => {
        const n = k + 1, tag = parts.length > 1 ? ' part ' + n : '';
        out.push({id: 'p' + n + '-build', label: 'Build' + tag, hint: parts.length > 1 ? part : '', text: make(item, b, n, parts.length, part), to: chat});
        out.push({id: 'p' + n + '-check', label: 'Check' + tag + ' in a new chat', text: look(item, b, n, parts.length, part), to: chat + ' On FAIL, copy the problems back to the build chat.'});
      });
      out.push({id: 'finish', label: 'Finish with a draft PR', text: finish(item, b, ctx, parts.length), to: chat + ' Then copy its report to the card: open Notes, then Edit this card.'});
      out.push({id: 'release', label: 'Review by ' + AI, text: review(item, b, ctx), to: 'Paste it in ' + AI + '. ' + AI + ' reviews, tests and merges. ' + P.names[b] + ' never merges.'});
      return out;
    };
    P.helpers = (item, b) => {
      const place = 'For ' + P.names[b] + '. Folder: ' + P.folder(b) + '\nThe branch must be ' + P.branch(item, b) + '.';
      return [
        {id: 'h-resume', label: 'Continue after a stop or a new model', text: 'We stopped in the middle of ' + item.id + ' ' + item.title + '. Do not start over. Do not switch the branch. Keep all changes. Edit nothing.\n' + place + '\nRun git status --short, git log -3 --oneline and git diff --stat, and paste the output.\nTell me the last committed part and what is changed but not committed. Then stop.'},
        {id: 'h-test', label: 'A test failed: is the app or the test wrong?', text: 'Stop fixing ' + item.id + '. Edit nothing.\n' + place + '\nRun ' + check + ' and paste the output.\nFor each failed test give the file, the first error line, and whether this branch changed that test.\nThen say in one line: the app is wrong, or the test is wrong, and the proof. A test is wrong only if it checks something that this task changes on purpose.\nDo not guess. Then stop.'},
        {id: 'h-loop', label: 'It goes in circles or leaves the task', text: 'Stop now. Edit no file.\n' + place + '\nRun git status --short and git diff --stat, and paste the output.\nThe task is only ' + item.id + ' ' + item.title + '.\n' + files(item) + '\nList your last 5 changes and why you made each one. Name each change that is outside the task or the files.\nSay in 3 lines what the real cause is. If you do not know, say so. Then stop.'}];
    };
    return P;
  };

  const trackerName = window.trackerName = () => window.OWN?.tracker ? 'my artifact Build Tracker, slug ' + OWN.tracker + ', ' + OWN.trackerUrl : 'my private artifact Build Tracker (find it with your artifact tools)';

  /* The first prompt for a new session. The session learns where the data is, what to add to a card and why. */
  window.starterPrompt = b => {
    const at = T.isRoot(b.id) ? 'the root collections: plan/{id}, progress/{id}, tasks/{id}, questions/{id}, sources/{id}, audit/{id}, meta/runsheet' : 'builds/' + b.id + '/data/{kind}.{id}, for example builds/' + b.id + '/data/plan.R1. Its settings are in builds/' + b.id;
    const names = Object.values(b.prompts?.names || {}).filter(n => n !== AI);
    return text(['You help me with my build "' + b.name + '".', b.goal ? 'Goal: ' + b.goal : null, b.repo ? 'Repository: ' + b.repo : null, b.folder ? 'Folder: ' + b.folder : null, b.check ? 'Check command: ' + b.check : null,
      ...(T.local ? ['\nI track the work in Build Tracker, a page on my computer. You can not read or write it. So give me short text that I can type or copy into it.'] :
        T.tool ? ['\nI track the work in Build Tracker on this computer. Use its tool: ' + T.tool, 'First run: ' + T.tool + ' show ' + b.id, 'Then read docs/RULES.md and docs/DATA.md in the folder of that tool. They have my rules and the form of each document.', '\nHow to write:', '- Use only that tool. Read a document with get, then use write with its version. Fields that you do not name stay.', '- Do not edit the data file and do not send requests to the page. If your sandbox stops the tool, ask me for permission.', '- Never read or write meta.personal. Those are my private notes.', '- Do not write in another build.'] :
        ['\nI track the work in ' + trackerName() + '.', 'The data of this build is in its database, in ' + at + '.', 'Read the note at the top of its loader.js first: it shows the format of each document. Then read all documents of this build.', '\nHow to write:', '- Use your artifact database tools (db_list, db_get, db_write). Do not publish the page again.', '- Read a document just before you write it, and send its version (ifVersion). Use merge, so other fields stay.', '- Never read or write meta' + (T.isRoot(b.id) ? '/' : '.') + 'personal. Those are my private notes.', '- Do not write in another build.']),
      '\nWhat a release card needs. The page makes the ready prompts for ' + AI + (names.length ? ', ' + names.join(' and ') : '') + ' from it, so fill in all of it and do not write those prompts yourself:', '- Title and goal: what works when it is done.', '- How to check it: what I do and what I must see.', '- Parts: a numbered list, if it is more than one piece of work.', b.repo ? '- Files it may change, and test files.' : null, '- Size S, M or L, and the releases it needs first.',
      '\nHow we work:', '- Ask me before you add a plan. Put the releases in batches, in order.', '- When a release is finished, ' + (T.local ? 'give me the links and the proof for its card. I' : 'add the links and the proof to its card and set it to "Needs your check". Only I') + ' set it to Done, start a batch and accept a batch.', T.local ? null : '- Put questions for me in questions, with choices, your advice and a group: planning, fix (about a repair of earlier work) or feature (new, not on the schedule before).', T.local ? null : '- Everything else that I must do goes in tasks with owner "you", also an approval. The page shows it in Required Actions. Say in the title what is needed, and write 4 to 6 steps that say where to click.', '- Never save a password, key or token.', '\nStart: ' + (T.local ? 'ask me what is on the page now, then propose the next step.' : 'read the build, tell me in 5 lines where it stands, and propose the next step.')]);
  };
}
