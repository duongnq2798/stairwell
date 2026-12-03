import { cached, getJson } from "./http";
import { WSOL } from "./coingecko";

const RPC = () => process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS14EPmN8Lpk2fMkn1N7ggvW";

interface RpcResp<T> {
  result?: T;
  error?: { code: number; message: string };
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await getJson<RpcResp<T>>(RPC(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    timeoutMs: 15_000,
  });
  if (res.error) throw new Error(`RPC ${method}: ${res.error.message}`);
  return res.result as T;
}

export interface RpcHolding {
  mint: string;
  isNative: boolean;
  decimals: number;
  amountRaw: string;
  amount: number;
}

interface ParsedTokenAccounts {
  value: Array<{
    account: {
      data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number; uiAmount: number | null } } } };
    };
  }>;
}

/** Native SOL + all SPL / Token-2022 balances > 0, merged by mint. */
export async function rpcHoldings(owner: string): Promise<RpcHolding[]> {
  return cached(`rpc:holdings:${owner}`, 30_000, async () => {
    const [lamports, spl, t22] = await Promise.all([
      rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
      rpc<ParsedTokenAccounts>("getTokenAccountsByOwner", [
        owner,
        { programId: TOKEN_PROGRAM },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]),
      rpc<ParsedTokenAccounts>("getTokenAccountsByOwner", [
        owner,
        { programId: TOKEN_2022 },
        { encoding: "jsonParsed", commitment: "confirmed" },
      ]).catch(() => ({ value: [] }) as ParsedTokenAccounts),
    ]);

    const byMint = new Map<string, RpcHolding>();
    for (const acc of [...spl.value, ...t22.value]) {
      const info = acc.account.data.parsed.info;
      const raw = BigInt(info.tokenAmount.amount);
      if (raw === BigInt(0)) continue;
      const prev = byMint.get(info.mint);
      const total = (prev ? BigInt(prev.amountRaw) : BigInt(0)) + raw;
      byMint.set(info.mint, {
        mint: info.mint,
        isNative: false,
        decimals: info.tokenAmount.decimals,
        amountRaw: total.toString(),
        amount: Number(total) / 10 ** info.tokenAmount.decimals,
      });
    }
    const out = [...byMint.values()];
    if (lamports.value > 0) {
      // Native SOL is quoted through the wrapped-SOL mint. Wrapped SOL held as a token is kept separate.
      out.unshift({
        mint: WSOL,
        isNative: true,
        decimals: 9,
        amountRaw: String(lamports.value),
        amount: lamports.value / 1e9,
      });
    }
    return out;
  });
}

export function isValidSolanaAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}
