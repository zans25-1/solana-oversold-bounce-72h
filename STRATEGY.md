# Strategy: 24h capitulation bounce, cash otherwise

## The named edge

On hourly Solana DEX bars, a sharp one-day selloff in a liquid name is
mostly forced flow and thin-pool overreaction, not new information about
the next twelve hours. Sellers exhaust themselves; the names that fell
hardest over the last day bounce hardest over the next half day, while
names that merely drifted down keep drifting. The qualifying bar in this
competition is beating equal-weight buy-and-hold, so cash is a position:
in a falling or flat tape the cheapest way to beat buy-and-hold is not to
own it, and the oversold sleeve only spends capital when capitulation is
actually on offer. What would kill the edge: a final window that trends
up smoothly with no one-day selloffs — then the bot mostly sits in cash
(plus the small guardrail basket) and will not beat buy-and-hold. That
regime risk is accepted deliberately; chasing momentum after the fact
tested worse in every variant tried.

## Rules (exactly as implemented in `main.ts`)

- Every 12 bars, once 24 bars of history exist, rank the 7-symbol
  universe by 24-bar log return.
- Candidates are names at or below −3% over 24 bars. Buy the worst four,
  equal weight (95% of equity split, capped at the 25% harness weight
  cap). No candidate means a cash target.
- Between decisions, trade only when a position is more than 2% of equity
  from target (fee-aware no-trade band; rotation completes over two bars
  because sell proceeds cannot fund same-reply buys).
- Buy sizing is impact-aware: modelled constant-product impact is capped
  at about 40 bps by scaling the order down in a thin pool.
- Disaster stop: a position down more than 6% from cost is exited and
  dropped from the target until the next decision.
- Guardrail fallback: if fewer than 8 trades have filled by bar 48, hold
  a small equal-weight basket (4% per name) and exit it at bar 60, so the
  minimum-trade guardrail is met with bounded exposure.
- Deterministic: no clock, no randomness, no network, no files. The only
  vendored code is the kit's `vendor/makefun-bars.ts` protocol shim,
  copied unchanged as the kit instructs.

Parameters are round and principled (one day lookback, half-day holding
block, −3% capitulation threshold, four names), chosen from the middle of
a stable plateau, not the argmax of a grid: lookback 21–24 bars,
threshold −2.5% to −3.5%, 3–5 names, and 8–12 bar decision spacing all
scored within about ±15% of the chosen configuration on the dev window.

## Validation on the dev window (136 hourly bars, 10,000 USDC)

Official kit `grade-local` (process driver; Docker unavailable locally):

- Net PnL **+731.39 USDC** (+7.31%), 21 trades, 5 symbols, 0 rejected
- Max drawdown **2.59%**, exposure 29.4%, fees 50.49 USDC
- At 2× fees (kit's own stress): **+680.34 USDC**
- Buy-and-hold baseline on the same window: **−869.34 USDC**, max
  drawdown 10.92% — a margin of about +1,601 USDC
- Guardrails met (≥8 trades, drawdown ≤25%)

Independent simulator (mirrors harness fees, slippage, pool impact, and
one-bar latency; reproduces the grade-local PnL to the cent):

- Split-half, cold start each half: first 68 bars **+689 USDC**,
  second 68 bars **+147 USDC** (buy-and-hold: −660 / −247)
- Rolling 72-bar cold-start windows (the final window's length) at five
  offsets: beat buy-and-hold in **5 of 5**, margins +18 to +1,375 USDC
- Fee stress: 1.5× fees +690 USDC, 2× fees +655 USDC
- Trend-flip stress (every bar return inverted): +21 USDC — it does not
  blow up in the opposite regime, it simply earns little, as designed
- Alternatives rejected on the same simulator: cross-sectional momentum
  rotation, EMA trend following, broad-regime gating, and
  participation sleeves all scored below the chosen design, most of them
  negative, because hourly momentum in this universe is dominated by
  fees and reversal at the horizons the harness allows.
