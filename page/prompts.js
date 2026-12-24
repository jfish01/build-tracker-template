'use strict';
/* Makes the prompts. The texts are in settings.js. This file fills in the words in { }.
   P.steps(item, builderKey, ctx) gives the steps of one release. ctx: {needs: ['PR 12'], pr: '12' or ''} */
{
  const S = window.SETTINGS;
  const P = window.PROMPTS = {};
  const status = key => S.statuses.find(s => s.key === key).name;
  P.builders = S.builders.filter(b => b.on);
  if (!P.builders.length) P.builders = S.builders.slice(0, 1);
  P.builder = key => S.builders.find(b => b.key === key);
  P.slug = (text, words = 99) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').split('-').filter(Boolean).slice(0, words).join('-');
  P.safeUrl = url => /^https:\/\/[^\s"'<>]+$/.test(url || '') ? String(url).replace(/\/+$/, '') : '';

  /* A field can be a list, or one text with numbers (1. 2. 3.), lines or, for files, commas. */
  const clean = list => list.map(s => String(s).trim()).filter(Boolean);
  P.field = (item, key) => { const v = item.fields?.[key]; return (Array.isArray(v) ? clean(v).join('\n') : String(v ?? '')).trim(); };
  P.parts = item => {
    const v = item.fields?.Parts;
    const list = Array.isArray(v) ? clean(v) : clean(String(v ?? '').split(/\n+|(?:^|\s)(?=\d+\.\s+\S)/)).map(s => s.replace(/^\d+\.\s+/, ''));
    return list.length ? list : [P.field(item, 'Goal') || item.title];
  };
  const names = (item, key) => { const v = item.fields?.[key]; return clean(Array.isArray(v) ? v : String(v ?? '').split(/\n+|,\s*(?![^(]*\))/)); };
  P.folder = b => '$HOME/' + (P.slug(S.project) || 'project') + '-' + b;
  P.branch = (item, b) => P.field(item, 'Branch') || [b, [P.slug(item.id), P.slug(item.short || item.title, 4)].filter(Boolean).join('-')].join('/');

  /* One pass, so text from a card is never read as a { } word. */
  P.fill = (text, values) => text.split('\n').map(line => {
    let empty = false;
    const out = line.replace(/\{(\w+)\}/g, (all, key) => { if (!(key in values)) return all; const v = String(values[key] ?? ''); if (!v) empty = true; return v; });
    return empty ? null : out;
  }).filter(line => line !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  const common = () => ({
    project: S.project, repo: P.safeUrl(S.repoUrl), tracker: S.project + ' Build Tracker' + (P.safeUrl(S.trackerUrl) ? ', ' + P.safeUrl(S.trackerUrl) : '') + ' (the note at the top of its loader.js says how to read and write it)',
    main: S.mainBranch || 'main', remote: S.remote || 'origin',
    quick: S.checks.quick || 'the tests for this change', full: S.checks.full || 'the full build and all tests',
    rules: S.checks.rules.map(r => '- ' + r).join('\n'), status_check: status('check'), status_done: status('done')
  });
  function forItem(item, b, ctx) {
    const files = [...names(item, 'Files'), ...names(item, 'Tests')], builder = P.builder(b) || {};
    return {...common(), id: item.id, title: item.title, goal: P.field(item, 'Goal') || item.title, decided: P.field(item, 'Decided'),
      done_when: P.field(item, 'How to check it') || 'the goal works.', files: files.join(', ') || 'the card has no list. Propose one, then keep to it.', tests: names(item, 'Tests').join(', '),
      needs: ctx.needs.join(', '), pr: ctx.pr, branch: P.branch(item, b), builder: builder.name || b, guide: builder.guide || '', folder: P.folder(b),
      parts: P.parts(item).map((p, i) => 'Part ' + (i + 1) + ': ' + p).join('\n')};
  }
  P.plan = () => P.fill(S.prompts.plan, common());
  P.batch = (name, items, result) => P.fill(S.prompts.batch, {...common(), batch: name, items: items.join(', '), result: result || 'each release passes its own check'});
  P.clone = b => common().repo ? 'git clone ' + common().repo + ' "' + P.folder(b) + '"' : '';
  P.open = b => 'cd "' + P.folder(b) + '"; ' + (P.builder(b).command || b);

  P.steps = (item, key, ctx) => {
    const b = P.builder(key), v = forItem(item, key, ctx);
    if (b.flow !== 'steps') return [{id: 'request', label: 'Send the request to ' + b.name, text: P.fill(S.prompts.request, v), to: b.paste || 'Paste it in ' + b.name + '.'}];
    const chat = 'Paste it in a new ' + b.name + ' chat.', parts = P.parts(item);
    const out = [{id: 'prepare', label: 'Check before you start', text: P.fill(S.prompts.prepare, v), to: chat}];
    parts.forEach((part, i) => {
      const n = i + 1, tag = parts.length > 1 ? ' part ' + n : '', values = {...v, part, n, total: parts.length, commit_before: n > 1 ? item.id + ' part ' + i : ''};
      out.push({id: 'p' + n + '-build', label: 'Build' + tag, hint: parts.length > 1 ? part : '', text: P.fill(S.prompts.build, values), to: chat});
      out.push({id: 'p' + n + '-check', label: 'Check' + tag + ' in a new chat', text: P.fill(S.prompts.check, values), to: chat + ' On FAIL, copy the problems back to the build chat.'});
    });
    out.push({id: 'finish', label: 'Finish with a draft PR', text: P.fill(S.prompts.finish, {...v, total: parts.length}), to: chat});
    out.push({id: 'release', label: 'Review by Claude', text: P.fill(S.prompts.review, v), to: 'Paste it in Claude Code. Claude reviews, tests and merges. ' + b.name + ' never merges.'});
    return out;
  };
  P.helpers = (item, key, ctx) => S.helpers.map(h => ({id: h.id, label: h.label, text: P.fill(h.text, forItem(item, key, ctx))}));
}
