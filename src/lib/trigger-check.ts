/**
 * Checks on the transactions Jupiter's Trigger API asks the wallet to sign for an auto-run (pure, unit-tested).
 * Stairwell never signs anything itself, but it reads every transaction before handing it to the wallet:
 *  - a deposit must be paid for and signed by the seller alone, run only the programs a token deposit needs,
 *    move exactly the amount asked, and send it only to the seller's vault;
 *  - a cancel (withdrawal) must not move anything out of the seller's wallet.
 * A transaction that fails a check is never shown to the wallet.
 */
import { PublicKey, VersionedTransaction } from "@solana/web3.js";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const SYSTEM = "11111111111111111111111111111111";
export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PeBQkdy4ZGXQQ1";
export const ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWrLy4ADH8tL7nH4P";
export const COMPUTE_BUDGET = "ComputeBudget111111111111111111111111111111";
export const MEMO = "MemoSq4gqABAXKb7JjDDfeHC6zH2tQSKexSaDZ3H86";
export const MEMO_V1 = "Memo1UhkJRfHyvLMcVooBEbXTx8TDzhyy3YWjJEv5Ehu";

/** Ceiling on the priority fee a deposit may ask for: 0.002 SOL. */
export const MAX_PRIORITY_LAMPORTS = 2_000_000;
/** Lamports a deposit may move beyond the amount when the input is native SOL (rent for a wrapped-SOL account). */
export const WSOL_RENT_MARGIN = 3_000_000;

export interface Ix {
  program: string;
  data: Uint8Array;
  /** Account keys, null when the key sits in an address lookup table (not readable without the chain). */
  accounts: Array<string | null>;
}

export interface Inspected {
  payer: string;
  signers: string[];
  ixs: Ix[];
}

export function inspectTx(txBase64: string): Inspected {
  const tx = VersionedTransaction.deserialize(Uint8Array.from(Buffer.from(txBase64, "base64")));
  const m = tx.message;
  const keys = m.staticAccountKeys.map((k) => k.toBase58());
  const at = (i: number) => (i < keys.length ? keys[i] : null);
  const ixs: Ix[] = m.compiledInstructions.map((c) => ({
    program: keys[c.programIdIndex],
    data: c.data,
    accounts: c.accountKeyIndexes.map(at),
  }));
  return { payer: keys[0], signers: keys.slice(0, m.header.numRequiredSignatures), ixs };
}

function u64(data: Uint8Array, offset: number): bigint {
  let v = BigInt(0);
  for (let i = 7; i >= 0; i--) v = (v << BigInt(8)) | BigInt(data[offset + i] ?? 0);
  return v;
}
function u32(data: Uint8Array, offset: number): number {
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16)) + (data[offset + 3] ?? 0) * 2 ** 24;
}

/** The associated token account of `owner` for `mint` under a token program. */
export function ataOf(owner: string, mint: string, tokenProgram: string): string {
  const [pda] = PublicKey.findProgramAddressSync(
    [new PublicKey(owner).toBytes(), new PublicKey(tokenProgram).toBytes(), new PublicKey(mint).toBytes()],
    new PublicKey(ATA),
  );
  return pda.toBase58();
}

export type CheckResult = { ok: true; movedRaw: string; priorityLamports: number } | { ok: false; reason: string };

/** Priority fee asked by ComputeBudget instructions, in lamports (price in micro-lamports × unit limit). */
function priorityLamports(ixs: Ix[]): number {
  let price = BigInt(0);
  let limit = 200_000;
  for (const ix of ixs) {
    if (ix.program !== COMPUTE_BUDGET) continue;
    if (ix.data[0] === 2) limit = u32(ix.data, 1);
    if (ix.data[0] === 3) price = u64(ix.data, 1);
  }
  return Number((price * BigInt(limit)) / BigInt(1_000_000));
}

/**
 * A deposit for a DCA order: `owner` sends `amountRaw` of `mint` to its own vault (`receiver`), nothing else.
 * Token instructions allowed: transfer, transferChecked, syncNative and closeAccount (wrapped SOL only).
 */
export function checkDeposit(txBase64: string, want: { owner: string; mint: string; amountRaw: string; receiver: string }): CheckResult {
  let t: Inspected;
  try {
    t = inspectTx(txBase64);
  } catch {
    return { ok: false, reason: "The deposit could not be read as a Solana transaction." };
  }
  if (t.payer !== want.owner) return { ok: false, reason: "The deposit is not paid for by your wallet." };
  if (t.signers.length !== 1) return { ok: false, reason: "The deposit asks for more signers than your wallet." };

  const isSol = want.mint === WSOL_MINT;
  // Where a deposit may put tokens: the vault's own token account for this mint (either token program).
  const vaultTokenAccounts = new Set([ataOf(want.receiver, want.mint, TOKEN), ataOf(want.receiver, want.mint, TOKEN_2022)]);
  // Where native SOL may go when the seller sells SOL: the vault, the vault's wrapped-SOL account, or the seller's own
  // wrapped-SOL account (wrapped there, then transferred to the vault).
  const ownWsol = isSol ? ataOf(want.owner, WSOL_MINT, TOKEN) : null;
  let tokenMoved = BigInt(0);
  let lamportsToVault = BigInt(0);
  let lamportsTotal = BigInt(0);

  for (const ix of t.ixs) {
    switch (ix.program) {
      case COMPUTE_BUDGET:
      case MEMO:
      case MEMO_V1:
        break;
      case ATA:
        // create (empty data or 0) or createIdempotent (1): makes the vault's token account, paid by the seller.
        if (ix.data.length > 0 && ix.data[0] !== 0 && ix.data[0] !== 1) return { ok: false, reason: "The deposit calls the token-account program in an unexpected way." };
        break;
      case SYSTEM: {
        if (!isSol) return { ok: false, reason: "The deposit moves SOL, but you are selling a token." };
        if (u32(ix.data, 0) !== 2) return { ok: false, reason: "The deposit asks for an unexpected system instruction." };
        const dest = ix.accounts[1];
        const lamports = u64(ix.data, 4);
        if (dest === null) return { ok: false, reason: "The deposit sends SOL to an account we can't read, so we can't confirm it's your vault." };
        if (dest === want.receiver || vaultTokenAccounts.has(dest)) lamportsToVault += lamports;
        else if (dest !== ownWsol) return { ok: false, reason: "The deposit sends SOL somewhere other than your vault." };
        lamportsTotal += lamports;
        break;
      }
      case TOKEN:
      case TOKEN_2022: {
        const tag = ix.data[0];
        if (tag === 3 || tag === 12) {
          const dest = tag === 3 ? ix.accounts[1] : ix.accounts[2];
          if (dest === null) return { ok: false, reason: "The deposit sends tokens to an account we can't read, so we can't confirm it's your vault." };
          if (!vaultTokenAccounts.has(dest)) return { ok: false, reason: "The deposit sends tokens somewhere other than your vault." };
          if (tag === 12 && ix.accounts[1] !== want.mint) return { ok: false, reason: "The deposit moves a different token." };
          tokenMoved += u64(ix.data, 1);
        } else if (tag === 17 || tag === 1 || tag === 18) {
          // syncNative, initializeAccount / initializeAccount3: wrapping native SOL.
          if (!isSol) return { ok: false, reason: "The deposit wraps SOL, but you are selling a token." };
        } else if (tag === 9) {
          // closeAccount [account, destination, owner]: only a wrapped-SOL account, with the rent back to you.
          if (!isSol || ix.accounts[1] !== want.owner) return { ok: false, reason: "The deposit closes a token account and sends its rent elsewhere." };
        } else {
          return { ok: false, reason: "The deposit asks for a token permission it does not need (approve, authority or burn)." };
        }
        break;
      }
      default:
        return { ok: false, reason: "The deposit calls a program a token deposit does not need." };
    }
  }

  const want64 = BigInt(want.amountRaw);
  const margin = BigInt(WSOL_RENT_MARGIN);
  if (isSol) {
    const intoVault = lamportsToVault + tokenMoved;
    if (intoVault < want64 || intoVault > want64 + margin || lamportsTotal > want64 + margin) return { ok: false, reason: "The deposit moves a different amount of SOL than you asked." };
  } else if (tokenMoved !== want64) {
    return { ok: false, reason: "The deposit moves a different amount than you asked." };
  }
  const prio = priorityLamports(t.ixs);
  if (prio > MAX_PRIORITY_LAMPORTS) return { ok: false, reason: "The deposit asks for an unusually high network fee." };
  return { ok: true, movedRaw: (isSol ? lamportsToVault + tokenMoved : tokenMoved).toString(), priorityLamports: prio };
}

/**
 * A cancel returns the unfilled remainder from the vault. It must not move anything out of `owner`'s wallet:
 * no token transfer, approval or authority change signed by the owner, no SOL sent from the owner.
 */
export function checkCancel(txBase64: string, want: { owner: string }): { ok: true } | { ok: false; reason: string } {
  let t: Inspected;
  try {
    t = inspectTx(txBase64);
  } catch {
    return { ok: false, reason: "The withdrawal could not be read as a Solana transaction." };
  }
  for (const ix of t.ixs) {
    if (ix.program === SYSTEM) {
      const tag = u32(ix.data, 0);
      if ((tag === 2 || tag === 0) && ix.accounts[0] === want.owner && u64(ix.data, 4) > BigInt(WSOL_RENT_MARGIN)) {
        return { ok: false, reason: "The withdrawal would send SOL out of your wallet." };
      }
    }
    if (ix.program === TOKEN || ix.program === TOKEN_2022) {
      const authority = tokenAuthority(ix);
      // Closing your own (wrapped-SOL) account with the rent coming back to you is fine.
      const closesToOwner = ix.data[0] === 9 && ix.accounts[1] === want.owner;
      if (!closesToOwner && authority !== null && authority === want.owner) return { ok: false, reason: "The withdrawal would move or grant tokens from your wallet." };
    }
  }
  if (priorityLamports(t.ixs) > MAX_PRIORITY_LAMPORTS && t.payer === want.owner) return { ok: false, reason: "The withdrawal asks for an unusually high network fee." };
  return { ok: true };
}

/** The signing owner of a token instruction that moves, delegates, closes or re-assigns a token account. */
function tokenAuthority(ix: Ix): string | null {
  switch (ix.data[0]) {
    case 3: // transfer [source, dest, owner]
    case 4: // approve [source, delegate, owner]
    case 8: // burn [account, mint, owner]
    case 9: // closeAccount [account, dest, owner]
      return ix.accounts[2] ?? null;
    case 12: // transferChecked [source, mint, dest, owner]
    case 13: // approveChecked [source, mint, delegate, owner]
    case 15: // burnChecked [account, mint, owner]
      return ix.data[0] === 15 ? (ix.accounts[2] ?? null) : (ix.accounts[3] ?? null);
    case 6: // setAuthority [account, currentAuthority]
      return ix.accounts[1] ?? null;
    default:
      return null;
  }
}
