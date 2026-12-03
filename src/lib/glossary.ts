/** Plain-language definitions, shown where a word appears (Term) and listed on /method. No crypto knowledge assumed. */
export const GLOSSARY = {
  token: "A coin that lives on the Solana blockchain, like BONK or JUP. Its price moves all day, like a stock's.",
  usdc: "A digital dollar: one USDC is meant to stay worth $1. Selling a token \"into USDC\" means swapping it for dollars.",
  pool: "A shared pot of a token and dollars that anyone can trade against. Each sale takes dollars out of the pot, so the next seller gets a slightly worse price until traders refill it.",
  jupiter: "A Solana service that finds the best price across all pools and builds the swap. Every price on a plan is a live Jupiter quote.",
  quote: "The price Jupiter would pay right now for that exact amount. Quotes change every few seconds.",
  impact: "How much your own sale pushes the price down. Small sales barely move it; a big one can move it a lot.",
  slippage: "How much worse than the quote the final price may be before the sale cancels itself. We use 1%.",
  volume: "How many dollars of the token trade in a period, across all its pools. Busy tokens can absorb bigger sales.",
  pace: "How big each step is compared with the trading that happens meanwhile. At 10%, every $100 others trade lets you sell $10, so you don't flood the pool.",
  swing: "How far the price usually moves while you wait. \"Typical\" means about 2 times in 3 it stays within this range.",
  replay: "We take the same plan and pretend you started it at each hour of the last 90 days, using the prices that really happened.",
  breakeven: "How far the price would have to fall while you sell before selling in steps stops paying more than selling at once.",
  frontier: "The schedules you can't beat on both cost and risk at once. Anything off the line is worse on at least one.",
  wallet: "The app that holds your tokens and signs transactions, like Phantom or Solflare. Only you can approve what it sends.",
  dca: "An automatic sale in equal installments on a timer (\"dollar-cost averaging\"). Jupiter runs it for you.",
  vault: "A holding account Jupiter opens for your wallet. It's custodial: Privy, a wallet company, holds it for Jupiter while your tokens wait to be sold.",
  keeper: "Jupiter's selling robot. It sells one round from your vault on schedule and sends the dollars to your wallet.",
  vwap: "The average market price while you were selling, weighted by how much traded at each price. A fair \"what the market got\" benchmark.",
  arrival: "The market price at the moment you started selling.",
  luck: "How the market moved while you sold. It isn't your doing, so the grade ignores it.",
  candle: "A summary of the price over a few minutes: where it opened, its high, low and close, and how much traded.",
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
