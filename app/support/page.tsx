import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Support — SuperFile",
  description: "Contact SuperFile support, partner program, and distribution.",
};

export default function SupportPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-20">
      <p className="label-caps">Support</p>
      <h1 className="font-display mt-3 text-4xl font-bold">
        Prefer to talk it through?
      </h1>
      <p className="mt-4 text-[var(--ink-muted)]">
        Chat with the AI Specialist or call{" "}
        <a href="tel:8005577884" className="text-[var(--ink)] underline">
          (800) 557-7884
        </a>
        . The assistant is automated — its voice, video and replies are
        AI-generated and may be inaccurate.
      </p>

      <div className="mt-12 grid gap-6 md:grid-cols-2">
        <div className="border border-[var(--line)] p-6">
          <h2 className="font-display text-xl font-bold">Partner inquiries</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            Marquee Partner or Distributor — tell us about your organization
            and we&rsquo;ll set up the right program.
          </p>
          <a href="mailto:partners@superfile.example" className="btn mt-4">
            partners@superfile.example
          </a>
        </div>
        <div className="border border-[var(--line)] p-6">
          <h2 className="font-display text-xl font-bold">Customer support</h2>
          <p className="mt-2 text-sm text-[var(--ink-muted)]">
            Questions about reservations, verification or Wave 02 onboarding.
          </p>
          <a href="mailto:support@superfile.example" className="btn mt-4">
            support@superfile.example
          </a>
        </div>
      </div>

      <p className="mt-12 text-xs text-[var(--ink-muted)]">
        You&rsquo;re interacting with an AI assistant, not a real person, unless
        a human joins the chat. Please don&rsquo;t share sensitive personal or
        financial information.
      </p>
    </div>
  );
}
