import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const YEAR = 2026;

export const metadata: Metadata = {
  title: "SuperFile — Secure File Sharing and Unsharing",
  description:
    "Reserve your @name and turn any file into a SuperFile — sealed with key-separated encryption, tracked, and revocable. Join the early-access waitlist.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <header className="hairline sticky top-0 z-40 bg-[var(--bg)]/90 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link href="/" className="font-display text-xl font-bold">
              SuperFile
              <span className="ml-1 align-super text-[10px] font-normal text-[var(--ink-muted)]">
                registry
              </span>
            </Link>
            <nav className="hidden items-center gap-6 text-sm md:flex">
              <Link href="/learn" className="hover:text-[var(--accent)]">
                Learn
              </Link>
              <Link href="/#reserve" className="hover:text-[var(--accent)]">
                Waitlist
              </Link>
              <Link href="/support" className="hover:text-[var(--accent)]">
                Support
              </Link>
              <Link
                href="/#reserve"
                className="border border-[var(--ink)] px-3 py-1.5 text-xs uppercase tracking-widest hover:bg-[var(--ink)] hover:text-[var(--bg)]"
              >
                Sign in
              </Link>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="hairline mt-24">
          <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 md:grid-cols-3">
            <div>
              <p className="font-display text-lg font-bold">SuperFile</p>
              <p className="mt-2 max-w-xs text-sm text-[var(--ink-muted)]">
                Trust. Control. Simplicity. Every file you send carries your
                name — and answers only to you.
              </p>
            </div>
            <div className="text-sm">
              <p className="label-caps mb-3">Registry</p>
              <ul className="space-y-2 text-[var(--ink-muted)]">
                <li>
                  <Link href="/#reserve" className="hover:text-[var(--ink)]">
                    Reserve a name
                  </Link>
                </li>
                <li>
                  <Link href="/learn" className="hover:text-[var(--ink)]">
                    How it works
                  </Link>
                </li>
                <li>
                  <Link href="/support" className="hover:text-[var(--ink)]">
                    Support
                  </Link>
                </li>
              </ul>
            </div>
            <div className="text-sm">
              <p className="label-caps mb-3">Contact</p>
              <ul className="space-y-2 text-[var(--ink-muted)]">
                <li>
                  <a href="tel:8005577884" className="hover:text-[var(--ink)]">
                    (800) 557-7884
                  </a>
                </li>
                <li>hello@superfile.example</li>
                <li>Wave 02 — early access</li>
              </ul>
            </div>
          </div>
          <div className="hairline">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4 text-xs text-[var(--ink-muted)]">
              <span>© {YEAR} SuperFile (clone)</span>
              <span>A reservation is a hold, not a grant of ownership.</span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
