/** Pure helpers for reading a swap receipt from getTransaction balances. */

export interface TokenBal {
  owner?: string;
  mint: string;
  uiTokenAmount: { uiAmount: number | null; amount: string; decimals: number };
}

/** Net change for `owner` in `mint` between pre and post balances (ui units). */
export function tokenDelta(pre: TokenBal[], post: TokenBal[], owner: string, mint: string): number | null {
  const sum = (xs: TokenBal[]) =>
    xs.filter((b) => b.owner === owner && b.mint === mint).reduce((a, b) => a + Number(b.uiTokenAmount.amount) / 10 ** b.uiTokenAmount.decimals, 0);
  const seen = [...pre, ...post].some((b) => b.owner === owner && b.mint === mint);
  return seen ? sum(post) - sum(pre) : null;
}

