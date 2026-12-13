import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy · Glyphsig",
  description: "What the Glyphsig registry and the Glyphsig browser extension collect, and what they don't.",
};

const UPDATED = "December 13, 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-medium">{title}</h2>
      <div className="mt-3 grid gap-3 text-[var(--ink-2)]">{children}</div>
    </section>
  );
}

export default function Privacy() {
  return (
    <div className="mx-auto max-w-3xl px-5 pt-14 sm:px-6">
      <h1 className="font-display text-3xl sm:text-4xl">Privacy</h1>
      <p className="mt-3 text-[var(--ink-2)]">
        Last updated {UPDATED}. This covers glyphsig.dev and the Glyphsig browser extension. Self-hosted instances are
        run by whoever hosts them.
      </p>

      <Section title="The short version">
        <ul className="list-disc space-y-2 pl-5">
          <li>No analytics, no ads, no tracking, no third-party scripts.</li>
          <li>Your private signing key is made on your device and never sent to us.</li>
          <li>The extension only contacts the registry when you ask it to check a link, and sends only that link.</li>
          <li>We don&apos;t sell or share data with anyone.</li>
        </ul>
      </Section>

      <Section title="The browser extension">
        <p>
          The extension does nothing until you click its toolbar button or choose &ldquo;Check link with Glyphsig&rdquo;
          from the right-click menu. It does not read pages, watch your browsing, or run on websites.
        </p>
        <p>
          When you ask it to check a link, it sends that one address to the registry (glyphsig.dev unless you choose
          another in its settings) to look up who has signed it. The request carries no cookies and no identifier. The
          registry does not store lookups; it keeps your IP address in memory for about a minute to limit abuse, then
          forgets it.
        </p>
        <p>
          The only thing the extension saves is the registry address you choose, in Chrome&apos;s extension storage.
          &ldquo;Sign this link&rdquo; just opens the Glyphsig website in a tab.
        </p>
        <p>Permissions it asks for, and why:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <span className="text-[var(--ink)]">activeTab</span>: read the address of the tab you&apos;re on, only when
            you click the button.
          </li>
          <li>
            <span className="text-[var(--ink)]">contextMenus</span>: add &ldquo;Check link with Glyphsig&rdquo; to the
            right-click menu.
          </li>
          <li>
            <span className="text-[var(--ink)]">storage</span>: remember which registry to use.
          </li>
        </ul>
      </Section>

      <Section title="The registry (glyphsig.dev)">
        <p>When you claim a name we store:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Your @name, any signing extensions, and your public key (all public by design).</li>
          <li>
            Your email address, used only to send sign-in and confirmation codes. It is never shown publicly. Emails
            are delivered through Resend.
          </li>
          <li>
            Optionally, a backup of your private key encrypted in your browser with a passphrase we never see. We
            cannot read it.
          </li>
          <li>Links you choose to sign, with your signature. These are public so others can check them.</li>
          <li>A session cookie while you&apos;re signed in. It is not used for anything else.</li>
        </ul>
        <p>
          Files you sign or check stay in your browser. Only their fingerprints and signatures are involved, and only
          when you choose to publish a signature.
        </p>
        <p>
          If paid grants are enabled, payments go through Stripe; we keep the subscription status, not your card
          details.
        </p>
      </Section>

      <Section title="Deleting your data">
        <p>
          Email <a className="underline underline-offset-2" href="mailto:privacy@glyphsig.dev">privacy@glyphsig.dev</a>{" "}
          from the address on your registration and we will delete your registration, email address and key backup.
          Signatures you published stop verifying once your name is gone.
        </p>
      </Section>

      <Section title="Changes">
        <p>If this policy changes, the date at the top changes with it. The full history is in the public repository.</p>
      </Section>
    </div>
  );
}
