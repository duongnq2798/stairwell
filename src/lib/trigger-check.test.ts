import { AddressLookupTableAccount, ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { ATA, ataOf, checkCancel, checkDeposit, TOKEN, WSOL_MINT } from "./trigger-check";

const owner = Keypair.generate().publicKey;
const vault = Keypair.generate().publicKey;
const thief = Keypair.generate().publicKey;
const MINT = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"; // BONK
const mint = new PublicKey(MINT);
const ownerAta = new PublicKey(ataOf(owner.toBase58(), MINT, TOKEN));
const vaultAta = new PublicKey(ataOf(vault.toBase58(), MINT, TOKEN));
const BLOCKHASH = "11111111111111111111111111111111";

function u64le(v: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
}
function transferChecked(from: PublicKey, to: PublicKey, authority: PublicKey, amount: bigint, m = mint): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(TOKEN),
    keys: [
      { pubkey: from, isSigner: false, isWritable: true },
      { pubkey: m, isSigner: false, isWritable: false },
      { pubkey: to, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([12]), u64le(amount), Buffer.from([5])]),
  });
}
function approve(source: PublicKey, delegate: PublicKey, authority: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(TOKEN),
    keys: [
      { pubkey: source, isSigner: false, isWritable: true },
      { pubkey: delegate, isSigner: false, isWritable: false },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([4]), u64le(BigInt(1))]),
  });
}
function createAta(payer: PublicKey, ata: PublicKey, wallet: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ATA),
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(TOKEN), isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}
function tx(payer: PublicKey, ixs: TransactionInstruction[], tables: AddressLookupTableAccount[] = []): string {
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: BLOCKHASH, instructions: ixs }).compileToV0Message(tables);
  return Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64");
}

const want = { owner: owner.toBase58(), mint: MINT, amountRaw: "1000000", receiver: vault.toBase58() };
const good = [
  ComputeBudgetProgram.setComputeUnitLimit({ units: 60_000 }),
  ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
  createAta(owner, vaultAta, vault),
  transferChecked(ownerAta, vaultAta, owner, BigInt(1_000_000)),
];

describe("checkDeposit", () => {
  it("passes a plain deposit into the seller's vault", () => {
    const r = checkDeposit(tx(owner, good), want);
    expect(r).toEqual({ ok: true, movedRaw: "1000000", priorityLamports: 3000 });
  });
  it("rejects a deposit paid for by someone else", () => {
    expect(checkDeposit(tx(thief, good), want).ok).toBe(false);
  });
  it("rejects a different amount", () => {
    const r = checkDeposit(tx(owner, [transferChecked(ownerAta, vaultAta, owner, BigInt(2_000_000))]), want);
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("different amount") });
  });
  it("rejects a split that sends part elsewhere", () => {
    const elsewhere = new PublicKey(ataOf(thief.toBase58(), MINT, TOKEN));
    const r = checkDeposit(tx(owner, [transferChecked(ownerAta, vaultAta, owner, BigInt(500_000)), transferChecked(ownerAta, elsewhere, owner, BigInt(500_000))]), want);
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("other than your vault") });
  });
  it("rejects an approval hidden in the deposit", () => {
    const r = checkDeposit(tx(owner, [...good, approve(ownerAta, thief, owner)]), want);
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("permission") });
  });
  it("rejects SOL moving when a token is sold, and unknown programs", () => {
    expect(checkDeposit(tx(owner, [...good, SystemProgram.transfer({ fromPubkey: owner, toPubkey: thief, lamports: 1 })]), want).ok).toBe(false);
    const other = new TransactionInstruction({ programId: thief, keys: [], data: Buffer.from([]) });
    expect(checkDeposit(tx(owner, [...good, other]), want)).toMatchObject({ ok: false, reason: expect.stringContaining("program") });
  });
  it("rejects a sky-high priority fee", () => {
    const r = checkDeposit(
      tx(owner, [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000_000 }), ...good.slice(2)]),
      want,
    );
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("fee") });
  });
  it("accepts a native SOL deposit within the rent margin", () => {
    const solWant = { ...want, mint: WSOL_MINT, amountRaw: "50000000" };
    const r = checkDeposit(tx(owner, [SystemProgram.transfer({ fromPubkey: owner, toPubkey: vault, lamports: 50_000_000 })]), solWant);
    expect(r.ok).toBe(true);
    expect(checkDeposit(tx(owner, [SystemProgram.transfer({ fromPubkey: owner, toPubkey: vault, lamports: 90_000_000 })]), solWant).ok).toBe(false);
  });
  it("rejects a native SOL deposit sent anywhere but the vault", () => {
    const solWant = { ...want, mint: WSOL_MINT, amountRaw: "50000000" };
    expect(checkDeposit(tx(owner, [SystemProgram.transfer({ fromPubkey: owner, toPubkey: thief, lamports: 50_000_000 })]), solWant)).toMatchObject({
      ok: false,
      reason: expect.stringContaining("other than your vault"),
    });
  });
  it("rejects a destination hidden in a lookup table", () => {
    const table = new AddressLookupTableAccount({
      key: Keypair.generate().publicKey,
      state: { deactivationSlot: BigInt("18446744073709551615"), lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, authority: undefined, addresses: [vaultAta, mint] },
    });
    const r = checkDeposit(tx(owner, [transferChecked(ownerAta, vaultAta, owner, BigInt(1_000_000))], [table]), want);
    expect(r).toMatchObject({ ok: false, reason: expect.stringContaining("can't read") });
  });
  it("rejects garbage", () => {
    expect(checkDeposit("not a tx", want).ok).toBe(false);
  });
});

describe("checkCancel", () => {
  it("passes a withdrawal from the vault to the seller", () => {
    expect(checkCancel(tx(owner, [transferChecked(vaultAta, ownerAta, vault, BigInt(400_000))]), { owner: owner.toBase58() })).toEqual({ ok: true });
  });
  it("rejects anything that moves or delegates the seller's tokens", () => {
    expect(checkCancel(tx(owner, [transferChecked(ownerAta, vaultAta, owner, BigInt(1))]), { owner: owner.toBase58() }).ok).toBe(false);
    expect(checkCancel(tx(owner, [approve(ownerAta, thief, owner)]), { owner: owner.toBase58() }).ok).toBe(false);
    expect(checkCancel(tx(owner, [SystemProgram.transfer({ fromPubkey: owner, toPubkey: thief, lamports: 1_000_000_000 })]), { owner: owner.toBase58() }).ok).toBe(false);
  });
});
