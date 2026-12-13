import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import ThemeToggle, { THEME_BOOT } from "@/components/ThemeToggle";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Glyphsig: sign files with your name",
  description:
    "Sign files with an Ed25519 key bound to your @name and let anyone verify them against an open registry. Self-hostable, Apache-2.0.",
};

function Mark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className="text-[var(--ink)]">
      <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="9" cy="10" r="1.6" fill="currentColor" />
      <circle cx="15.5" cy="14.5" r="1.1" fill="currentColor" />
      <circle cx="16" cy="8.5" r="0.7" fill="currentColor" />
      <circle cx="7.5" cy="15.5" r="0.6" fill="currentColor" />
    </svg>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--ground)_82%,transparent)] backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-5 sm:px-6">
            <Link href="/" className="mr-auto flex items-center gap-2 font-semibold tracking-tight">
              <Mark />
              Glyphsig
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link href="/links" className="btn btn-ghost min-h-9 whitespace-nowrap px-3">
                <span className="sm:hidden">Check</span>
                <span className="hidden sm:inline">Check a link</span>
              </Link>
              <Link href="/registry" className="btn btn-ghost min-h-9 px-3">
                Registry
              </Link>
              <Link href="/docs" className="btn btn-ghost min-h-9 px-3">
                Docs
              </Link>
            </nav>
            <ThemeToggle />
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="mt-24 border-t border-[var(--line)]">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-[var(--ink-2)] sm:px-6">
            <span>Glyphsig · Apache-2.0 · no analytics · self-hostable</span>
            <span>
              A held name is reserved, not yet granted. ·{" "}
              <Link href="/privacy" className="underline underline-offset-2 hover:text-[var(--ink)]">
                Privacy
              </Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
