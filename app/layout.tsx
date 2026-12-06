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

export const metadata: Metadata = {
  title: "Sealpost — signed file registry",
  description:
    "Reserve a @name, sign files with Ed25519 keys bound to it, and publish ownership in an open registry. Self-hostable, Apache-2.0.",
};

const YEAR = 2026;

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
              Sealpost
            </Link>
            <nav className="hidden items-center gap-6 text-sm md:flex">
              <Link href="/docs" className="hover:text-[var(--accent)]">
                Docs
              </Link>
              <Link href="/registry" className="hover:text-[var(--accent)]">
                Registry
              </Link>
              <Link href="/dashboard" className="hover:text-[var(--accent)]">
                Dashboard
              </Link>
              <Link
                href="/#signup"
                className="border border-[var(--ink)] px-3 py-1.5 text-xs uppercase tracking-widest hover:bg-[var(--ink)] hover:text-[var(--bg)]"
              >
                Sign up
              </Link>
            </nav>
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="hairline mt-24">
          <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 md:grid-cols-3">
            <div>
              <p className="font-display text-lg font-bold">Sealpost</p>
              <p className="mt-2 max-w-xs text-sm text-[var(--ink-muted)]">
                Name registry and Ed25519 file signing. Apache-2.0, no
                analytics, self-hostable.
              </p>
            </div>
            <div className="text-sm">
              <p className="label-caps mb-3">Project</p>
              <ul className="space-y-2 text-[var(--ink-muted)]">
                <li>
                  <Link href="/#signup" className="hover:text-[var(--ink)]">
                    Sign up
                  </Link>
                </li>
                <li>
                  <Link href="/docs" className="hover:text-[var(--ink)]">
                    Docs
                  </Link>
                </li>
                <li>
                  <Link href="/registry" className="hover:text-[var(--ink)]">
                    Registry
                  </Link>
                </li>
              </ul>
            </div>
            <div className="text-sm">
              <p className="label-caps mb-3">License</p>
              <ul className="space-y-2 text-[var(--ink-muted)]">
                <li>Apache-2.0</li>
                <li>SQLite storage</li>
                <li>No third-party scripts</li>
              </ul>
            </div>
          </div>
          <div className="hairline">
            <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4 text-xs text-[var(--ink-muted)]">
              <span>© {YEAR} Sealpost contributors</span>
              <span>A hold is not a grant of ownership.</span>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
