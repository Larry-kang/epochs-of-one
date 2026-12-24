# Issue #52: actual paired engine validation (2026-12-24)

**Status: functionality validated in focused tests; balance approval pending.** Keep the approved C policy in this draft; do not merge automatically. The held reserve B showed a small number of affected lives and one additional voluntary stress sale. No changes to the policy parameters were made after observing the sample.

## Reproduction

At branch commit 0e2eca0, `pnpm exec vitest run --config scripts/vitest.rental-mc.config.ts` (default RENTAL_MC_N=64). Set RENTAL_MC_OUT to a scratch output path to retain individual JSON results. Each final run completed 1,024 matched births, 4,096 complete life simulations (four variants). Seeds: ar52-ISO-year-band-i; TWN/USA/DEU/IND, born 1960/1980, quintiles 1–2 and 4–5, 64 per cell. Sex/urban random under same seeds. Modern occupational/institution/health flags and default automatic choices/spend; auto plan and auto job acceptance at age 18 across all variants. Same market and event registry; simulate to death. Future model estimates beyond real historical coverage remain game assumptions. A uses normal existing automatic stock/owner-home plan, no rental opt-in; it is not a pure all-stock strategy. This is not an exhaustive manual cash/mortgage or multi-property analysis.

- A: no rental opt-in.
- C: approved C, prospect T plus holding B.
- C0: identical to C except held B disabled in research-only Vitest mock.
- C-half: identical to C except half of annual consumption in held B (research only).
- Pre-sale liquidity measured directly at the engine's stress-sale gate; post-rebalance liquidity measured using end-year cash + invested value compared to 0.5*(C+D) for owner years. End-year measurement is **after** any stress sale and therefore cannot substitute for pre-sale stress.
- No player-visible setting or production policy switch for sensitivities. All year-row accounting identities and finite net worth asserted.

## Cohort and financial outcomes

Money is real PPP USD in engine units, rounded. Quantiles use inclusive linear interpolation. Terminal/death wealth is not a same-age investment return; all 1,024 matched life death ages were equal across variants, median age 71. At age 65, compare only 625 lives alive in both; 68 of these ever buy in C (including those who buy later).

| Variant | Buyers | Purchases cash/loan | Qualified review windows* | Owner-years | Negative rental cashflow years | Missed payments | Forced sales | Voluntary stress sales | Pre-sale low-liquidity years | End-year low-liquidity years |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 0 | 0/0 | n/a | 0 | n/a | n/a | n/a | n/a | n/a | n/a |
| C | 94 | 15/79 | 333 | 2,263 | 468 (20.7%) | 0 | 0 | 1 | 1 | 0 |
| C0 | 94 | 15/79 | 333 | 2,265 | 469 (20.7%) | 0 | 0 | 0 | 0 | 0 |
| C-half | 94 | 15/79 | 333 | 2,263 | 468 (20.7%) | 0 | 0 | 1 | 1 | 0 |

*Financially eligible, non-none preference review with reason preferenceRoll or ok; 239 declined by preference draw, 94 purchased. 94 unique buyers (9.18% of births), median first buy age 50; 83 of 94 owners experienced at least one negative rental cashflow year. C had exactly one distinct affected stress sale owner, 1/94 (1.06%). Zero forced sales/missed payments observed, not a guarantee: rule-of-three approximate upper 95% bound 3/94=3.19% of owners (3/1024=0.29% of births). Repeated years within a life are correlated.

| Country | 1960 lower | 1960 upper | 1980 lower | 1980 upper |
|---|---:|---:|---:|---:|
| TWN | 0 | 13 | 0 | 12 |
| USA | 1 | 16 | 3 | 10 |
| DEU | 0 | 12 | 2 | 20 |
| IND | 0 | 1 | 0 | 4 |

64 births per cell; low buyer counts are descriptive only, no country-specific tail guarantee. C reasons observed include age 18,438; net worth 17,461; cash reserve 1,803; eligibility 1,210; no preference 2,980; cashflow 879; outside window 1,123; preference roll 239. These are annual decisions, not unique people, not a ranked causal attribution.

| Variant | Death net worth P10 / P50 / P90 | Age 65 net worth P10 / P50 / P90 |
|---|---|---|
| A | 0 / 124,839 / 1,879,408 | 6,412 / 508,867 / 4,436,833 |
| C | 0 / 129,101 / 1,985,051 | 6,412 / 508,867 / 4,477,482 |
| C0 | 0 / 129,101 / 2,000,737 | 6,412 / 508,867 / 4,477,482 |
| C-half | 0 / 129,101 / 1,985,051 | 6,412 / 508,867 / 4,477,482 |

Paired terminal difference C−A: all 1,024 births P10/P50/P90 = 0/0/0, 92 better, 9 worse, 923 indistinguishable (tolerance 1e-6); 94 eventual buyers P10/P50/P90 = 63,997/296,543/599,442, 91 better, 3 worse. Paired age-65 difference C−A: 625 alive pairs 0/0/47,791; 68 eventual-buyer alive pairs 55,348/161,890/302,790. **Buyer status is selected by financial gates and future behavior; those conditional returns do not generalize to all players.** The game’s fixed housing market assumptions and sample eras explain the strong conditional performance; uncertainty and costs remain visible.

## Reserve effect and decision

| Variant | Prospect active years / episodes | Episodes converted at release | Prospect new purchases withheld | Holding active years | Holding new purchases withheld |
|---|---:|---:|---:|---:|---:|
| C | 151 / 87 | 34 | 1,566,247 | 2,263 | 48,171 |
| C0 | 151 / 87 | 34 | 1,566,247 | 0 | 0 |
| C-half | 151 / 87 | 34 | 1,566,247 | 2,263 | 4,515 |

Prospect release: 46 outside window, 3 ineligible, 34 buy, 1 infeasible, 3 death; 32 people actually withheld prospect purchases. Withheld is gross sum of reduced new allocations over years, **not lost wealth**. Unit tests verify each sleeve never incurs extra sales, cash and basis preserved, leverage/deficit/manual lock/paused paths untouched.

Held B actually withheld purchases in only 3 of 94 buyers. Relative to C0, C terminal wealth differs in just those three (C−C0 = −404, −355,611, +543 PPP). No reduction in observed arrears or forced sale. Full and half B both triggered the same additional voluntary sale; no benefit in observed presale low-liquidity incidence. Paired median difference is zero, which conceals the affected case.

Reproducible case: `RENTAL_MC_N=7 RENTAL_MC_TRACE=ar52-USA-1960-upper-6 pnpm exec vitest run --config scripts/vitest.rental-mc.config.ts --reporter verbose` (environment syntax for POSIX; PowerShell uses $env:). Bought with mortgage at 55, at age 92 debt-free; housing value 1,091,196 and positive net sale 1,025,724. Gate inputs:

| Variant | Pre-sale cash + liquid investments | Half-year threshold | Result |
|---|---:|---:|---|
| C | 19,971.60 | 20,109.55 | voluntary sale |
| C0 | 20,856.39 | 20,230.01 | retain |
| C-half | 20,026.05 | 20,116.85 | voluntary sale |

Modest difference in preceding returns/consumption shifts a borderline threshold; sales correctly use actual liquidity, not an extra stock sale. C's terminal wealth 1,676,821 vs C0 2,032,432. This is an actual simulation result, not a bug proof or a guarantee in either direction. The observed reserve cost and lack of safety improvement warrant **Grok independent review and Larry decision**. My recommendation for consideration: C0 (retain prospect floor, disable held B) has less complexity and no observed deterioration on this sample; if selected, revise the approved spec, add separate held-out seeds and rerun before final acceptance. Do not silently substitute or tune C after seeing these data. No production merge or deployment pending.

## Functional validation

111 policy/control/ledger/reserve unit tests passed; 7 rental Chrome E2E tests passed at 390 and 1280px across classic/pixel, including manual buy/sell, cancel, reload and switch control. 5-language localization checks passed; tsc/lint, data hash/schema and license, build, gitleaks passed on tested revision. First full local Vitest was 643 passed/1 skipped/1 failure caused solely by Windows checkout CRLF breaking a newline-sensitive existing regex; exact Git LF bytes restored locally, 18/18 targeted regression passed; final full rerun and PR CI pending. Full browser suite and independent Grok review pending. This report does not assert release readiness.
