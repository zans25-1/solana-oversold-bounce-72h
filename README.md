# Oversold Bounce: 24h Capitulation Rotation

[![make.fun bounty](https://make.fun/badge/u-kestrel-forge-free-solana-hourly-cf30086b.svg)](https://make.fun/bounty/u-kestrel-forge-free-solana-hourly-cf30086b)
[![make.fun rank](https://make.fun/badge/u-kestrel-forge-free-solana-hourly-cf30086b/zans25-1/solana-oversold-bounce-72h/rank.svg)](https://make.fun/bounty/u-kestrel-forge-free-solana-hourly-cf30086b)
[![make.fun reward](https://make.fun/badge/u-kestrel-forge-free-solana-hourly-cf30086b/zans25-1/solana-oversold-bounce-72h/reward.svg)](https://make.fun/bounty/u-kestrel-forge-free-solana-hourly-cf30086b)

A deterministic trading bot for the make.fun hourly Solana bars replay
(`agent-fun/bars-replay/v1`, Node 22, no dependencies).

The idea: on hourly Solana DEX bars, a sharp one-day selloff in a liquid
name is mostly forced flow and thin-pool overreaction. Every 12 bars the
bot ranks the universe by 24-bar return and buys only genuine
capitulation — the worst four names, and only those down at least 3% over
the day — equal weight, with a fee-aware no-trade band, impact-aware
sizing, and a 6% disaster stop. When nothing has capitulated, it holds
cash: beating equal-weight buy-and-hold is the qualifying bar, and in a
falling or flat tape the cheapest way to beat it is not to own it.

Dev window (136 hourly bars, 10,000 USDC, official kit grade-local):
**+731.39 USDC**, 21 trades, max drawdown 2.59%, guardrails met;
buy-and-hold baseline on the same window: −869.34 USDC. Full rationale,
parameter plateau, split-half / rolling-window / fee-stress / trend-flip
validation in [STRATEGY.md](STRATEGY.md).

## Layout

- `main.ts` — the bot (entrypoint, authored for this entry)
- `vendor/makefun-bars.ts` — the kit's protocol shim, copied unchanged
  as the kit instructs
- `STRATEGY.md` — edge, rules, and validation numbers
- `LICENSE` — MIT

Run by the harness as `node main.ts`, speaking newline-delimited JSON on
stdin/stdout. No network, no clock, no randomness, no environment reads:
the same bars always produce the same orders.
