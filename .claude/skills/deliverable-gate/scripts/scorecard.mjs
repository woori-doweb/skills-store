#!/usr/bin/env node
/**
 * scorecard.mjs — 결과물 게이트 G0–G9를 PASS/FAIL/SKIP으로 평가한다.
 *
 *   node scorecard.mjs eval --issue <n> --stage <stage> [--repo o/n] [--kind code-change|docs-only]
 *   node scorecard.mjs eval --fixture <dir> --issue <n> --stage <stage> [--kind code-change]
 *
 * --fixture 가 있으면 gh/rdl을 부르지 않고 디렉터리의 JSON만 읽는다.
 * 요구사항: Node 18+. live 모드는 gh.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const STAGES = ['ready', 'authorize', 'evidence', 'propose', 'land', 'close'];
const CLOSE_RE = /\b(close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved)\s*:?\s+#\d+/i;
const CODE_GATES = new Set(['G3', 'G4', 'G5', 'G6', 'G7']);
const STAGE_BLOCKING = {
  ready: ['G0', 'G1', 'G1b', 'G2'],
  authorize: ['G3'],
  evidence: ['G4', 'G5'],
  propose: ['G6'],
  land: ['G7'],
  close: ['G8', 'G9'],
};

function usage(code = 1) {
  console.error(`Usage:
  node scorecard.mjs eval --issue <n> --stage <${STAGES.join('|')}> [--repo <o/n>] [--kind code-change|docs-only] [--root <dir>]
  node scorecard.mjs eval --fixture <dir> --issue <n> --stage <stage> [--kind code-change|docs-only]
`);
  process.exit(code);
}

function arg(argv, name, fallback = null) {
  const i = argv.indexOf(name);
  if (i === -1) return fallback;
  return argv[i + 1] ?? fallback;
}

function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

function run(cmd, args) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error ? String(res.error.message) : '',
  };
}

function hasRdl() {
  const probe = process.platform === 'win32' ? run('where', ['rdl']) : run('sh', ['-c', 'command -v rdl']);
  return probe.status === 0;
}

function ghJson(repo, args) {
  const base = ['gh', ...args];
  if (repo) {
    const i = base.indexOf('gh') + 1;
    // insert --repo after subcommand tokens is awkward; append is accepted by gh issue/pr
    base.push('--repo', repo);
  }
  const res = run(base[0], base.slice(1));
  if (res.status !== 0) return { ok: false, error: res.stderr || res.error, raw: res };
  try {
    return { ok: true, data: JSON.parse(res.stdout || 'null') };
  } catch (e) {
    return { ok: false, error: String(e.message), raw: res };
  }
}

function loadLive(issue, repo) {
  const issueView = ghJson(repo, ['issue', 'view', String(issue), '--json', 'number,url,state,title,body,comments']);
  const prs = ghJson(repo, [
    'pr', 'list', '--state', 'all', '--search', String(issue),
    '--json', 'number,url,body,baseRefName,mergedAt,title,state',
  ]);
  const defaultBranch = ghJson(repo, ['repo', 'view', '--json', 'defaultBranchRef']);
  return {
    issue: issueView.ok ? issueView.data : null,
    issueError: issueView.ok ? null : issueView.error,
    prs: prs.ok && Array.isArray(prs.data) ? prs.data : [],
    defaultBranch: defaultBranch.ok ? defaultBranch.data?.defaultBranchRef?.name ?? 'main' : 'main',
    rdl: hasRdl(),
    evidenceDir: null,
  };
}

function loadFixture(dir) {
  const issue = readJson(path.join(dir, 'issue.json'), null);
  const comments = readJson(path.join(dir, 'comments.json'), []);
  if (issue && comments) issue.comments = comments;
  const evidenceDir = path.join(dir, 'evidence');
  return {
    issue,
    issueError: issue ? null : 'fixture missing issue.json',
    prs: readJson(path.join(dir, 'prs.json'), []),
    defaultBranch: readJson(path.join(dir, 'repo.json'), { defaultBranch: 'main' }).defaultBranch ?? 'main',
    rdl: readJson(path.join(dir, 'rdl.json'), { installed: false }).installed === true,
    evidenceDir: existsSync(evidenceDir) ? evidenceDir : null,
  };
}

function gate(id, result, reason, evidence) {
  return { id, result, reason, evidence: evidence ?? null };
}

function hasEvidence(src) {
  const comments = src.issue?.comments ?? [];
  const text = comments.map((c) => c.body || '').join('\n');
  if (/(before|after|evidence|webp|screenshot)/i.test(text)) return { ok: true, evidence: 'comment body' };
  if (src.issue?.body && /(before|after|evidence)/i.test(src.issue.body)) {
    return { ok: true, evidence: src.issue.url || 'issue body' };
  }
  if (src.evidenceDir) {
    const names = readdirSync(src.evidenceDir);
    if (names.length > 0) return { ok: true, evidence: path.join(src.evidenceDir, names[0]) };
  }
  return { ok: false };
}

function linkedPrs(src, issueNumber) {
  const needle = new RegExp(`#${issueNumber}\\b`);
  return (src.prs || []).filter((pr) => needle.test(pr.body || '') || needle.test(pr.title || ''));
}

function evaluate(src, opts) {
  const kind = opts.kind;
  const issueNumber = opts.issue;
  const docsOnly = kind === 'docs-only';
  const gates = [];

  if (src.rdl) {
    gates.push(gate('G0', 'SKIP', 'rdl present but project.md not probed in v1', null));
    gates.push(gate('G1', 'SKIP', 'rdl check not invoked in v1', null));
    gates.push(gate('G2', 'SKIP', 'rdl check --implementation not invoked in v1', null));
    gates.push(gate('G8', 'SKIP', 'rdl task not invoked in v1', null));
  } else {
    gates.push(gate('G0', 'SKIP', 'no project.md and no constitution', null));
    gates.push(gate('G1', 'SKIP', 'rdl not installed', null));
    gates.push(gate('G2', 'SKIP', 'rdl not installed', null));
    gates.push(gate('G8', 'SKIP', 'no Rundol task', null));
  }
  gates.push(gate('G1b', 'SKIP', 'no checklist artifact', null));
  gates.push(gate('G9', 'SKIP', 'no spec documents', null));

  if (docsOnly) {
    for (const id of CODE_GATES) {
      gates.push(gate(id, 'SKIP', 'docs-only', null));
    }
  } else if (!src.issue) {
    gates.push(gate('G3', 'FAIL', src.issueError || 'issue not found', null));
    gates.push(gate('G4', 'FAIL', 'no issue to attach a branch', null));
    gates.push(gate('G5', 'FAIL', 'no issue to attach evidence', null));
    gates.push(gate('G6', 'FAIL', 'no pull request', null));
    gates.push(gate('G7', 'FAIL', 'not merged', null));
  } else {
    gates.push(gate('G3', 'PASS', 'issue exists', src.issue.url || `issue ${src.issue.number}`));

    const ev = hasEvidence(src);
    gates.push(gate('G5', ev.ok ? 'PASS' : 'FAIL', ev.ok ? 'evidence present' : 'no evidence comment', ev.evidence || null));

    const prs = linkedPrs(src, issueNumber);
    if (prs.length === 0) {
      gates.push(gate('G4', 'FAIL', 'no linked branch yet', null));
      gates.push(gate('G6', 'FAIL', 'no pull request linked with #issue', null));
      gates.push(gate('G7', 'FAIL', 'not merged', null));
    } else {
      const pr = prs[0];
      gates.push(gate('G4', 'PASS', 'linked pull request', pr.url || `pr ${pr.number}`));
      if (CLOSE_RE.test(pr.body || '')) {
        gates.push(gate('G6', 'FAIL', 'PR body contains a closing keyword', pr.url || `pr ${pr.number}`));
      } else {
        gates.push(gate('G6', 'PASS', 'PR linked without closing keyword', pr.url || `pr ${pr.number}`));
      }
      const merged = Boolean(pr.mergedAt) && (pr.baseRefName || 'main') === src.defaultBranch;
      gates.push(gate(
        'G7',
        merged ? 'PASS' : 'FAIL',
        merged ? 'merged to default branch' : 'not merged to default branch',
        pr.url || null,
      ));
    }
  }

  const byId = new Map(gates.map((g) => [g.id, g]));
  const orderedIds = ['G0', 'G1', 'G1b', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'];
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);

  for (const g of ordered) {
    if (kind === 'code-change' && CODE_GATES.has(g.id) && g.result === 'SKIP') {
      g.result = 'FAIL';
      g.reason = 'code-change cannot skip ' + g.id + ' (' + g.reason + ')';
    }
  }

  let pass = 0;
  let fail = 0;
  let skip = 0;
  for (const g of ordered) {
    if (g.result === 'PASS') pass += 1;
    else if (g.result === 'FAIL') fail += 1;
    else skip += 1;
  }
  const denom = pass + fail;
  return {
    version: 1,
    kind,
    issue: kind === 'docs-only' ? null : issueNumber,
    task: null,
    evaluatedAt: new Date().toISOString(),
    stage: opts.stage,
    gates: ordered,
    summary: {
      pass,
      fail,
      skip,
      rate: denom === 0 ? null : pass / denom,
    },
  };
}

function stageFails(card) {
  const needed = STAGE_BLOCKING[card.stage] || [];
  return card.gates.filter((g) => needed.includes(g.id) && g.result === 'FAIL');
}

function cmdEval(argv) {
  const issue = Number(arg(argv, '--issue'));
  const stage = arg(argv, '--stage');
  const kind = arg(argv, '--kind', 'code-change');
  const fixture = arg(argv, '--fixture');
  const repo = arg(argv, '--repo');
  const root = arg(argv, '--root', process.cwd());
  if (!Number.isInteger(issue) || issue <= 0) usage(2);
  if (!STAGES.includes(stage)) usage(2);
  if (kind !== 'code-change' && kind !== 'docs-only') usage(2);

  const src = fixture ? loadFixture(path.resolve(fixture)) : loadLive(issue, repo);
  const card = evaluate(src, { issue, stage, kind });
  const blocking = stageFails(card);
  const issueDir = path.join(root, '.issue', String(issue));
  mkdirSync(issueDir, { recursive: true });
  const outFile = path.join(issueDir, 'scorecard.json');
  writeFileSync(outFile, JSON.stringify(card, null, 2) + '\n');

  console.log(`STAGE=${card.stage}`);
  console.log(`PASS=${card.summary.pass}`);
  console.log(`FAIL=${card.summary.fail}`);
  console.log(`SKIP=${card.summary.skip}`);
  console.log(`RATE=${card.summary.rate}`);
  console.log(`FILE=${outFile}`);
  for (const g of card.gates) {
    console.log(`${g.id}=${g.result} :: ${g.reason}`);
  }
  if (blocking.length) {
    console.log(`BLOCKING=${blocking.map((g) => g.id).join(',')}`);
    process.exit(2);
  }
}

const argv = process.argv.slice(2);
const cmd = argv[0];
if (cmd === 'eval') cmdEval(argv);
else usage(cmd === '--help' || cmd === '-h' ? 0 : 1);
