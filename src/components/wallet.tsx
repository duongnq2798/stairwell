"use client";

import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  type StandardConnectFeature,
  type StandardDisconnectFeature,
  type StandardEventsFeature,
} from "@wallet-standard/features";
import {
  SolanaSignAndSendTransaction,
  SolanaSignMessage,
  SolanaSignTransaction,
  type SolanaSignAndSendTransactionFeature,
  type SolanaSignMessageFeature,
  type SolanaSignTransactionFeature,
} from "@solana/wallet-standard-features";
import bs58 from "bs58";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Wallet Standard, used directly: wallets (Phantom, Solflare, Backpack…) register themselves in the page,
 * we ask them to connect, and to sign-and-send transaction bytes the server built. No web3.js in the browser.
 */

const CHAIN = "solana:mainnet" as const;

type Status = "idle" | "connecting" | "connected";

interface WalletState {
  wallets: Wallet[];
  wallet: Wallet | null;
  account: WalletAccount | null;
  address: string | null;
  status: Status;
  error: string | null;
  connect: (w: Wallet) => Promise<void>;
  disconnect: () => Promise<void>;
  /** Asks the wallet to sign and send base64 transaction bytes. Returns the base58 signature. */
  signAndSend: (txBase64: string) => Promise<string>;
  /** Whether the connected wallet can sign a message / sign a transaction without sending it. */
  canSignMessage: boolean;
  canSignTransaction: boolean;
  /** Signs UTF-8 text. Returns the base58 signature. */
  signMessage: (text: string) => Promise<string>;
  /** Signs base64 transaction bytes without sending them. Returns the signed bytes as base64. */
  signTransaction: (txBase64: string) => Promise<string>;
}

const Ctx = createContext<WalletState | null>(null);

function usable(w: Wallet): boolean {
  return w.chains.includes(CHAIN) && StandardConnect in w.features && SolanaSignAndSendTransaction in w.features;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const walletRef = useRef<Wallet | null>(null);

  useEffect(() => {
    const api = getWallets();
    const refresh = () => setWallets(api.get().filter(usable));
    refresh();
    const offRegister = api.on("register", refresh);
    const offUnregister = api.on("unregister", refresh);
    return () => {
      offRegister();
      offUnregister();
    };
  }, []);

  // Follow account switches and disconnects made inside the wallet itself.
  useEffect(() => {
    if (!wallet || !(StandardEvents in wallet.features)) return;
    const events = (wallet.features as StandardEventsFeature)[StandardEvents];
    return events.on("change", ({ accounts }) => {
      if (!accounts) return;
      const next = accounts.find((a) => a.chains.includes(CHAIN)) ?? null;
      setAccount(next);
      if (!next) {
        setWallet(null);
        setStatus("idle");
      }
    });
  }, [wallet]);

  const connect = useCallback(async (w: Wallet) => {
    setError(null);
    setStatus("connecting");
    try {
      const { accounts } = await (w.features as StandardConnectFeature)[StandardConnect].connect();
      const acc = accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0] ?? null;
      if (!acc) throw new Error("The wallet didn't share an account.");
      walletRef.current = w;
      setWallet(w);
      setAccount(acc);
      setStatus("connected");
    } catch (e) {
      setStatus("idle");
      setError(isRejection(e) ? "Connection cancelled in the wallet." : messageOf(e));
    }
  }, []);

  const disconnect = useCallback(async () => {
    const w = walletRef.current;
    walletRef.current = null;
    setWallet(null);
    setAccount(null);
    setStatus("idle");
    if (w && StandardDisconnect in w.features) {
      await (w.features as StandardDisconnectFeature)[StandardDisconnect].disconnect().catch(() => {});
    }
  }, []);

  const signAndSend = useCallback(
    async (txBase64: string) => {
      const w = walletRef.current;
      if (!w || !account) throw new Error("Connect your wallet first.");
      const bytes = Uint8Array.from(atob(txBase64), (c) => c.charCodeAt(0));
      const [out] = await (w.features as SolanaSignAndSendTransactionFeature)[SolanaSignAndSendTransaction].signAndSendTransaction({
        account,
        chain: CHAIN,
        transaction: bytes,
        options: { commitment: "confirmed" },
      });
      return bs58.encode(out.signature);
    },
    [account],
  );

  const signMessage = useCallback(
    async (text: string) => {
      const w = walletRef.current;
      if (!w || !account) throw new Error("Connect your wallet first.");
      if (!(SolanaSignMessage in w.features)) throw new Error("This wallet can't sign messages.");
      const [out] = await (w.features as SolanaSignMessageFeature)[SolanaSignMessage].signMessage({ account, message: new TextEncoder().encode(text) });
      return bs58.encode(out.signature);
    },
    [account],
  );

  const signTransaction = useCallback(
    async (txBase64: string) => {
      const w = walletRef.current;
      if (!w || !account) throw new Error("Connect your wallet first.");
      if (!(SolanaSignTransaction in w.features)) throw new Error("This wallet can't sign a transaction without sending it.");
      const bytes = Uint8Array.from(atob(txBase64), (c) => c.charCodeAt(0));
      const [out] = await (w.features as SolanaSignTransactionFeature)[SolanaSignTransaction].signTransaction({ account, chain: CHAIN, transaction: bytes });
      let bin = "";
      for (const b of out.signedTransaction) bin += String.fromCharCode(b);
      return btoa(bin);
    },
    [account],
  );

  const canSignMessage = !!wallet && SolanaSignMessage in wallet.features;
  const canSignTransaction = !!wallet && SolanaSignTransaction in wallet.features;

  const value = useMemo<WalletState>(
    () => ({ wallets, wallet, account, address: account?.address ?? null, status, error, connect, disconnect, signAndSend, canSignMessage, canSignTransaction, signMessage, signTransaction }),
    [wallets, wallet, account, status, error, connect, disconnect, signAndSend, canSignMessage, canSignTransaction, signMessage, signTransaction],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

export function isRejection(e: unknown): boolean {
  const m = messageOf(e).toLowerCase();
  const code = (e as { code?: number })?.code;
  return code === 4001 || m.includes("reject") || m.includes("denied") || m.includes("cancel");
}

export function messageOf(e: unknown): string {
  return (e instanceof Error ? e.message : typeof e === "string" ? e : "Unknown wallet error").slice(0, 200);
}

/* ---------------- Header control ---------------- */

export function ConnectButton() {
  const { wallets, address, status, error, connect, disconnect } = useWallet();
  const [open, setOpen] = useState(false);

  if (address) {
    return (
      <div className="flex items-center gap-3 text-small">
        <span className="ledger inline-flex items-center gap-2 text-ink" title={address}>
          <span aria-hidden="true" className="size-2 rounded-full" style={{ background: "var(--color-exit)" }} />
          {address.slice(0, 4)}…{address.slice(-4)}
        </span>
        <button type="button" onClick={() => void disconnect()} className="text-muted hover:text-ink">
          Disconnect
        </button>
      </div>
    );
  }

  const choose = () => {
    if (wallets.length === 1) void connect(wallets[0]);
    else setOpen((o) => !o);
  };

  return (
    <div className="relative">
      {wallets.length === 0 ? (
        <a
          href="https://phantom.com/download"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center whitespace-nowrap rounded-pill border border-line-strong px-3 text-small text-ink hover:border-exit sm:px-4"
        >
          <span className="sm:hidden">Get a wallet ↗</span>
          <span className="hidden sm:inline">Get a Solana wallet ↗</span>
        </a>
      ) : (
        <button
          type="button"
          onClick={choose}
          aria-expanded={wallets.length > 1 ? open : undefined}
          disabled={status === "connecting"}
          className="inline-flex h-10 items-center whitespace-nowrap rounded-pill border border-line-strong px-3 text-small text-ink hover:border-exit disabled:opacity-60 sm:px-4"
        >
          {status === "connecting" ? "Check your wallet…" : "Connect wallet"}
        </button>
      )}
      {open && wallets.length > 1 && (
        <ul className="absolute right-0 z-20 mt-2 w-56 rounded-card border border-line bg-surface p-2 shadow-lg">
          {wallets.map((w) => (
            <li key={w.name}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void connect(w);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-small hover:bg-sunk"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.icon} alt="" width={20} height={20} className="size-5" />
                {w.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="status" className="absolute right-0 mt-2 w-64 text-right text-caption text-jump">
          {error}
        </p>
      )}
    </div>
  );
}
