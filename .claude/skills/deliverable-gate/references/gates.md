# 게이트 정의 (최소 버전)

스크립트가 실제로 재는 것과 아직 SKIP인 것을 나눈다.

## 기계 평가 (v1)

| ID | PASS | FAIL |
|----|------|------|
| G3 | `issue.json` / `gh issue view` 성공 | 이슈 없음 |
| G4 | `#<N>`이 본문·제목에 있는 PR | 연결된 PR 없음 |
| G5 | 코멘트/본문에 evidence·before·after·webp, 또는 fixture `evidence/` 파일 | 증거 없음 |
| G6 | 연결된 PR 본문에 닫기 키워드 없음 | `Closes`/`Fixes`/`Resolves` `#N` |
| G7 | `mergedAt`이 있고 `baseRefName`이 기본 브랜치 | 미merge 또는 다른 base |

## SKIP (v1에서 항상, 사유 필수)

G0, G1, G1b, G2, G8, G9 — Rundol/`rdl`·체크리스트·명세 문서 연동은 후속. `rdl`이 있어도 v1은 호출하지 않고 SKIP한다.

`kind=docs-only`이면 G3–G7도 SKIP이다.

`kind=code-change`인데 G3–G7이 SKIP이면 FAIL로 고친다.

## 단계가 막는 게이트

| stage | 막힘 ID |
|-------|---------|
| ready | G0 G1 G1b G2 (SKIP이면 막지 않음) |
| authorize | G3 |
| evidence | G4 G5 |
| propose | G6 |
| land | G7 |
| close | G8 G9 |

FAIL만 막는다. SKIP은 통과다.

## 닫기 키워드

`close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved` 뒤에 선택적 `:`와 `#숫자`.
`issue-end`가 PR 본문에 이 단어를 쓰지 않는 이유와 같다 — merge 순간 이슈가 닫히면 통합 검증 전에 추적이 끊긴다.
