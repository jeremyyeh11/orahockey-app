import type { Metadata } from 'next'
import Link from 'next/link'
import { CLUB_NAME } from '@/lib/constants'
import InstalledNotice from './InstalledNotice'

export const metadata: Metadata = { title: 'Add to home screen' }

/**
 * How to put the app on your phone's home screen (iPhone Safari, Android Chrome).
 * Public: the middleware only guards /admin and /dashboard, so invited players
 * can open it from the login page before they've signed in. Shared by both
 * areas (linked from Profile and the Home banner), so it lives outside them.
 */
export default function AddToHomeScreenPage() {
  return (
    <div className="liga-ui min-h-screen">
      <main className="liga-page mx-auto max-w-xl p-4 pb-16">
        <Link href="/dashboard" className="mb-6 flex items-center gap-2">
          <img src="/crest-white.png" alt={CLUB_NAME} className="h-8 w-8 object-contain" />
          <span className="font-display text-lg font-bold tracking-tight text-white">
            ORA <span className="text-brand-light">Hockey</span>
          </span>
        </Link>

        <div className="liga-page-header mb-5">
          <div className="liga-section-title">Quick start</div>
          <h1 className="liga-page-title mt-1 text-white">Add ORA Hockey to your home screen</h1>
          <p className="mt-2 text-sm text-slate-400">
            Keep the schedule, RSVPs and polls one tap away. It opens full screen like an app, with no address bar
            and nothing to install from an app store.
          </p>
        </div>

        <InstalledNotice />

        <Section number="01" title="iPhone & iPad" browser="Safari">
          <Step n={1}>
            Open this page in <strong className="text-white">Safari</strong>. Chrome on iPhone works too, through
            the same Share button.
          </Step>
          <Step n={2}>
            Tap the <strong className="text-white">Share</strong> button <ShareGlyph />. On newer iPhones, tap{' '}
            <strong className="text-white">•••</strong> next to the address bar first, then Share.
          </Step>
          <Step n={3}>
            Tap <strong className="text-white">Add to Home Screen</strong> <PlusSquareGlyph />. If you can&apos;t
            see it, scroll down or tap <strong className="text-white">View More</strong>.
          </Step>
          <Step n={4}>
            Leave <strong className="text-white">Open as Web App</strong> on if it&apos;s shown, then tap{' '}
            <strong className="text-white">Add</strong>.
          </Step>
        </Section>

        <Section number="02" title="Android" browser="Chrome">
          <Step n={1}>
            Open this page in <strong className="text-white">Chrome</strong>.
          </Step>
          <Step n={2}>
            Tap the <strong className="text-white">menu</strong> <DotsGlyph /> in the top-right corner.
          </Step>
          <Step n={3}>
            Tap <strong className="text-white">Add to Home screen</strong> or{' '}
            <strong className="text-white">Install app</strong>. The wording depends on your phone and Chrome
            version.
          </Step>
          <Step n={4}>
            Tap <strong className="text-white">Install</strong> or <strong className="text-white">Add</strong> to
            confirm.
          </Step>
        </Section>

        <section className="card mt-4 p-4">
          <div className="liga-section-title">After adding it</div>
          <h2 className="mt-1 text-base font-semibold text-white">Open it like an app</h2>
          <p className="mt-2 text-sm text-slate-400">
            Look for the ORA Hockey crest on your home screen and tap it. On iPhone the icon keeps its own sign-in,
            so sign in once more the first time you open it.
          </p>
        </section>

        <Link
          href="/dashboard"
          className="liga-button liga-button-primary bg-accent mt-6 flex w-full items-center justify-center rounded-2xl px-4 py-3 text-sm font-semibold text-white ring-1 ring-white/10 transition hover:brightness-110"
        >
          Back to ORA Hockey
        </Link>
      </main>
    </div>
  )
}

function Section({ number, title, browser, children }: { number: string; title: string; browser: string; children: React.ReactNode }) {
  return (
    <section className="card mt-4 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        <span className="liga-meta text-slate-500">
          {number} · {browser}
        </span>
      </div>
      <ol className="mt-3 space-y-3">{children}</ol>
    </section>
  )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-sm text-slate-300">
      <span className="liga-meta w-5 shrink-0 pt-0.5 text-brand-light">{String(n).padStart(2, '0')}</span>
      <span className="min-w-0">{children}</span>
    </li>
  )
}

// Small inline drawings of the buttons to look for, so players can match them on screen
const glyph = 'inline-block h-[1.1em] w-[1.1em] -translate-y-px align-middle text-white'

function ShareGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={glyph} aria-hidden="true">
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2" />
    </svg>
  )
}

function PlusSquareGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className={glyph} aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  )
}

function DotsGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={glyph} aria-hidden="true">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  )
}
