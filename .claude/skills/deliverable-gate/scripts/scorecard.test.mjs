#!/usr/bin/env node
/**
 * 픽스처로 scorecard.mjs 의 G3/G5/G6/G7 과 SKIP 분모를 재현한다.
 *
 *   node evals/deliverable-gate/run-eval.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = resolve(HERE, 'scorecard.mjs');
const FIX = join(HERE, '..', 'fixtures');

const CASES = [
  {
    name: 'g3-pass-authorize',
    fixture: 'g3-pass',
    stage: 'authorize',
    expectExit: 0,
    expect: { G3: 'PASS', G1: 'SKIP', G5: 'FAIL' },
    rateDenomSkips: true,
  },
  {
    name: 'g5-fail-evidence',
    fixture: 'g5-fail-no-evidence',
    stage: 'evidence',
    expectExit: 2,
    expect: { G5: 'FAIL', G3: 'PASS' },
  },
  {
    name: 'g6-fail-closes',
    fixture: 'g6-fail-closes',
    stage: 'propose',
    expectExit: 2,
    expect: { G6: 'FAIL' },
  },
  {
    name: 'g6-pass-related',
    fixture: 'g6-pass-related',
    stage: 'propose',
    expectExit: 0,
    expect: { G6: 'PASS', G7: 'FAIL' },
  },
  {
    name: 'g7-pass-merged',
    fixture: 'g7-pass-merged',
    stage: 'land',
    expectExit: 0,
    expect: { G7: 'PASS', G6: 'PASS' },
  },
];

function runCase(c) {
  const root = mkdtempSync(join(tmpdir(), 'gate-eval-'));
  const res = spawnSync(process.execPath, [
    SCRIPT, 'eval',
    '--fixture', join(FIX, c.fixture),
    '--issue', '61',
    '--stage', c.stage,
    '--kind', 'code-change',
    '--root', root,
  ], { encoding: 'utf8' });
  const card = JSON.parse(readFileSync(join(root, '.issue', '61', 'scorecard.json'), 'utf8'));
  rmSync(root, { recursive: true, force: true });
  const byId = Object.fromEntries(card.gates.map((g) => [g.id, g.result]));
  const errors = [];
  if ((res.status ?? 1) !== c.expectExit) {
    errors.push(`exit ${res.status} != ${c.expectExit}\n${res.stdout}\n${res.stderr}`);
  }
  for (const [id, want] of Object.entries(c.expect)) {
    if (byId[id] !== want) errors.push(`${id}=${byId[id]} want ${want}`);
  }
  if (c.rateDenomSkips) {
    const skip = card.summary.skip;
    if (skip < 1) errors.push('expected SKIP in summary');
    const denom = card.summary.pass + card.summary.fail;
    if (card.summary.rate !== null && denom === 0) errors.push('rate with empty denom');
    if (skip + denom !== card.gates.length) errors.push('pass+fail+skip != gates');
  }
  return { name: c.name, errors, card };
}

let failed = 0;
for (const c of CASES) {
  const r = runCase(c);
  if (r.errors.length) {
    failed += 1;
    console.error(`FAIL ${r.name}`);
    for (const e of r.errors) console.error('  ' + e);
  } else {
    console.log(`PASS ${r.name}  pass=${r.card.summary.pass} fail=${r.card.summary.fail} skip=${r.card.summary.skip} rate=${r.card.summary.rate}`);
  }
}
if (failed) {
  console.error(`FAILED=${failed}/${CASES.length}`);
  process.exit(1);
}
console.log(`OK ${CASES.length}/${CASES.length}`);
