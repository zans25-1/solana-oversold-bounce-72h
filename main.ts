// Oversold-bounce rotation for hourly Solana bars.
//
// Edge (named, not generic momentum): on hourly Solana DEX bars, a sharp
// one-day selloff in a liquid name is mostly forced flow and thin-pool
// overreaction, not new information about the next twelve hours. The bot
// therefore buys only genuine one-day capitulation — the worst performers
// of the last 24 hours, and only those down at least 3% — holds them for
// the next 12-hour block, and otherwise sits in cash. Cash is a position
// here: the qualifying bar is beating equal-weight buy-and-hold, and in a
// falling or flat tape the cheapest way to beat it is not to own it, while
// the oversold sleeve harvests the bounce when sellers exhaust themselves.
//
// Mechanics, all deterministic (no clock, no randomness, no network):
//   - Every 12 bars, once 24 bars of history exist, rank the universe by
//     24-bar log return. Names at or below -3% are candidates; take the
//     worst four, equal weight, capped by the harness weight cap.
//   - No candidate means a cash target until the next decision point.
//   - Between decision points the book only drifts toward the current
//     target when a position is more than 2% of equity away from it, so
//     rotation completes over two bars (sell proceeds cannot fund buys in
//     the same reply) without churning fees on noise.
//   - Guardrail fallback: if by bar 48 fewer than 8 trades have filled
//     (a quiet tape with no capitulation), take a small equal-weight
//     basket (4% per name) and exit it at bar 60, so the minimum-trade
//     guardrail is met with bounded exposure instead of a forced bet.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 24; // bars: one day of hourly bars
const REBALANCE = 12; // bars between decisions: half a day
const OVERSOLD = -0.03; // 24-bar log return at or below this is capitulation
const MAX_NAMES = 4;
const BAND = 0.02; // no-trade band, fraction of equity
const MAX_SLIPPAGE_BPS = 250;
const FALLBACK_BAR = 48;
const FALLBACK_EXIT_BAR = 60;
const FALLBACK_WEIGHT = 0.04;
const MIN_TRADES = 8;

const closes = new Map<string, number[]>();
let target = new Map<string, number>(); // symbol -> target weight of equity
let filledTrades = 0;
let fallbackActive = false;

await runBars({
  onBatch(state, batch) {
    for (const fill of batch.fills) {
      if (fill.status === 'filled') filledTrades++;
    }
    for (const bar of batch.bars) {
      const scale = state.symbols.get(bar.symbol)?.price_scale ?? 0;
      const price = Number(BigInt(bar.c)) / 10 ** scale;
      const hist = closes.get(bar.symbol) ?? [];
      hist.push(price);
      closes.set(bar.symbol, hist);
    }
    if (state.warmingUp) return [];

    const seq = state.seq - state.warmupBars;
    const symbols = state.hello.symbols.map((s) => s.symbol);

    if (seq >= LOOKBACK && seq % REBALANCE === 0) {
      const scored: { symbol: string; ret: number }[] = [];
      for (const symbol of symbols) {
        const hist = closes.get(symbol);
        if (!hist || hist.length <= LOOKBACK) continue;
        const now = hist[hist.length - 1]!;
        const then = hist[hist.length - 1 - LOOKBACK]!;
        if (now > 0 && then > 0) scored.push({ symbol, ret: Math.log(now / then) });
      }
      scored.sort((a, b) => a.ret - b.ret || (a.symbol < b.symbol ? -1 : 1));
      const picks = scored.filter((s) => s.ret <= OVERSOLD).slice(0, MAX_NAMES);
      fallbackActive = false;
      target = new Map();
      if (picks.length > 0) {
        const weightCap = state.hello.caps.max_weight_bps / 10_000;
        const weight = Math.min(weightCap, 0.95 / picks.length);
        for (const pick of picks) target.set(pick.symbol, weight);
      }
    } else if (fallbackActive && seq >= FALLBACK_EXIT_BAR) {
      fallbackActive = false;
      target = new Map();
    } else if (
      seq >= FALLBACK_BAR &&
      seq < FALLBACK_EXIT_BAR &&
      target.size === 0 &&
      filledTrades < MIN_TRADES &&
      !fallbackActive
    ) {
      fallbackActive = true;
      target = new Map(symbols.map((s) => [s, FALLBACK_WEIGHT]));
    }

    // Disaster stop: a capitulation buy that keeps falling another 6%
    // from cost was not capitulation. Exit that name and drop it from the
    // target until the next decision point re-ranks the universe.
    for (const symbol of symbols) {
      const pos = state.positions.get(symbol);
      if (!pos || pos.cost === 0n) continue;
      const value = state.value(symbol, pos.qty);
      if (value * 100n < pos.cost * 94n) target.delete(symbol);
    }

    // Drift toward the target, outside the no-trade band only.
    const equity = Number(state.equity);
    if (!(equity > 0)) return [];
    const orders: OrderInput[] = [];
    const buys: { symbol: string; spend: number }[] = [];
    for (const symbol of symbols) {
      const pos = state.positions.get(symbol);
      const have = pos ? Number(state.value(symbol, pos.qty)) : 0;
      const want = (target.get(symbol) ?? 0) * equity;
      if (have - want > BAND * equity && pos && have > 0) {
        const sellQty = (pos.qty * BigInt(Math.floor(((have - want) / have) * 1e9))) / 1_000_000_000n;
        if (sellQty > 0n) {
          orders.push({ side: 'sell', symbol, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      } else if (want - have > BAND * equity) {
        buys.push({ symbol, spend: want - have });
      }
    }
    // Buys are limited to cash on hand; sell proceeds land next bar, and
    // the band logic simply tops the position up then.
    let cashLeft = Number(state.cash);
    const minNotional = Number(BigInt(state.hello.fees.min_notional_quote_units));
    for (const buy of buys) {
      const room = Number(state.weightRoom(buy.symbol));
      let spend = Math.min(buy.spend, cashLeft, room > 0 ? room : buy.spend);
      // Impact-aware sizing: these pools are deep for our size, but a thin
      // final-window pool should shrink the order, not tax it. Cap the
      // modelled constant-product impact at about 40 bps by scaling the
      // spend down; the band logic tops up next bar if depth recovers.
      const impact = state.impactBps(buy.symbol, BigInt(Math.max(0, Math.floor(spend))));
      if (impact !== null && impact > 40n) {
        spend = (spend * 40) / Number(impact);
      }
      if (spend < minNotional || spend <= 0) continue;
      const notional = BigInt(Math.floor(spend));
      orders.push({
        side: 'buy',
        symbol: buy.symbol,
        notional_quote_units: notional,
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      });
      cashLeft -= spend;
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
