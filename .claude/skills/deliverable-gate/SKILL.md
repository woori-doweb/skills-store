---
name: deliverable-gate
description: 코드 변경이나 문서 작업을 다음 단계로 넘기기 전에 결과물 스코어카드를 평가합니다. issue-create 다음, issue-start 착수, issue-end 직전, issue-merge 직전, 완료 보고 전에 호출합니다. FAIL이면 다음 issue-* 행동을 하지 않습니다. `/deliverable-gate`, "스코어카드", "게이트 평가", G3 G5 G6 G7 점검 요청에 사용합니다.
---

# 결과물 게이트

단계 경계에서 `.issue/<N>/scorecard.json`을 갱신한다. FAIL인 게이트가 막으면 다음 `issue-*`를 타지 않는다.

계약은 grokwork ADR-0002. 이 스킬은 측정만 한다. 이슈·PR·merge를 만들지 않는다.

## 언제

| 직전 행동 | `--stage` |
|-----------|-----------|
| 구현 준비·문서 검사 후 | `ready` |
| `issue-create` 직후 | `authorize` |
| `issue-start` 증거 직후 / `issue-end` 직전 | `evidence` |
| `issue-end` PR 직후 | `propose` |
| `issue-merge` 착륙 직후 | `land` |
| TASK done / 완료 보고 직전 | `close` |

코드 변경인데 authorize에서 G3 FAIL이면 `issue-start`를 시작하지 않는다. evidence에서 G5 FAIL이면 `issue-end`를 시작하지 않는다.

## 명령

`<skill>`은 아래 중 존재하는 첫 경로다.

```text
.claude/skills/deliverable-gate
.codex/skills/deliverable-gate
~/.claude/skills/deliverable-gate
~/.codex/skills/deliverable-gate
```

```bash
node <skill>/scripts/scorecard.mjs eval --issue <N> --stage <stage> [--repo owner/name] [--kind code-change|docs-only]
node <skill>/scripts/scorecard.mjs eval --fixture <dir> --issue <N> --stage <stage>
```

exit 0 — 현재 stage의 막힘 게이트에 FAIL이 없다.
exit 2 — 막힘 게이트 FAIL. `BLOCKING=` 줄을 보고에 옮긴다.

픽스처 회귀:

```bash
node <skill>/scripts/scorecard.test.mjs
```

## 규칙

- 새 이슈·PR·보드를 만들지 않는다.
- PR 본문의 `Closes`/`Fixes`/`Resolves`는 G6 FAIL이다. Related/`#N`만 링크다.
- `kind=code-change`에서 G3–G7 SKIP은 FAIL로 승격한다.
- SKIP은 사유가 있어야 하고 `rate` 분모에 넣지 않는다.
- Copilot cloud agent와 Spec Kit CLI는 호출하지 않는다.
- 게이트 정의는 `references/gates.md`.

## 보고

```text
이슈     #<N>
단계     <stage>
PASS/FAIL/SKIP  <n>/<n>/<n>  rate=<rate>
막힘     <없으면 없음>
파일     .issue/<N>/scorecard.json
```
