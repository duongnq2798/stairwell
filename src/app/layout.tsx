import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/overpass/wght.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./globals.css";
import { ConnectButton, WalletProvider } from "@/components/wallet";

const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : `http://localhost:${process.env.PORT ?? 3000}`;

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Stairwell: jump or take the stairs out of a Solana position",
  description:
    "Plan the exit from a Solana token position. Stairwell quotes selling it all at once and in every number of steps on Jupiter, paces the steps by CoinGecko volume, and shows how far the price could move while you sell.",
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="flex min-h-full flex-col">
        <WalletProvider>
          <div className="border-b border-line bg-surface">
            <p className="ledger mx-auto flex h-7 max-w-6xl items-center overflow-hidden whitespace-nowrap px-4 text-caption text-muted sm:px-6">
              <span className="hidden min-w-0 truncate lg:inline">Every number links to the API call it came from · Data by CoinGecko API · Quotes by Jupiter · Nothing leaves your wallet unsigned ·&nbsp;</span>
              <span className="truncate lg:hidden">Data: CoinGecko · Quotes: Jupiter · You sign</span>
              <Link href="/method" className="ml-auto shrink-0 text-exit underline underline-offset-2 sm:ml-1">
                <span className="hidden sm:inline">Method &amp; limits</span>
                <span className="sm:hidden">Method</span> →
              </Link>
            </p>
          </div>
          <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 text-ink" aria-label="Stairwell home">
              <Logo />
              <span className="font-display text-title font-extrabold leading-none tracking-tight">Stairwell</span>
            </Link>
            <nav className="flex items-center gap-3 text-small whitespace-nowrap text-muted sm:gap-5">
              <Link href="/story" className="hover:text-ink">
                Story
              </Link>
              <Link href="/report" className="hover:text-ink">
                <span className="sm:hidden">Report</span>
                <span className="hidden sm:inline">Report card</span>
              </Link>
              <Link href="/method" className="hidden hover:text-ink sm:inline">
                How it works
              </Link>
              <ConnectButton />
            </nav>
          </header>
          <main className="flex-1">{children}</main>
          <footer className="mt-24 border-t border-line">
            <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-small text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p>
                Data by{" "}
                <a href="https://www.coingecko.com/en/api?utm_source=stairwell&utm_medium=referral" className="underline decoration-line-strong hover:text-ink" target="_blank" rel="noopener noreferrer">
                  CoinGecko API
                </a>
                {" · "}Sell quotes by{" "}
                <a href="https://jup.ag" className="underline decoration-line-strong hover:text-ink" target="_blank" rel="noopener noreferrer">
                  Jupiter
                </a>
              </p>
              <p className="ledger text-caption">No trackers · No cookies · We never hold your keys or funds · Not financial advice</p>
            </div>
          </footer>
        </WalletProvider>
      </body>
    </html>
  );
}

/** The mark: a staircase going down to an exit arrow. */
function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
      <rect x="0.5" y="0.5" width="29" height="29" rx="6" fill="var(--color-exit)" />
      <path d="M6 9 H11 V14 H16 V19 H21 V24" fill="none" stroke="var(--color-exit-ink)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M19.5 9 H24 V13.5 M24 9 L18.5 14.5" fill="none" stroke="var(--color-exit-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
