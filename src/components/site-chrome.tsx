import { Menu } from "lucide-react";
import Link from "next/link";
import { NAV, SITE } from "@/lib/site";
import { ThemeToggle } from "./client-bits";
import { CommandPalette, CommandPaletteButton } from "./command-palette";
import { Wordmark } from "./logo";

export function SiteHeader() {
  return (
    <header
      data-site-header
      className="sticky top-0 z-30 border-b hairline bg-paper/75 backdrop-blur-xl supports-[backdrop-filter]:bg-paper/65"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="aero-link shrink-0 rounded-xl" aria-label={`${SITE.name} home`}>
          <Wordmark />
        </Link>

        <nav aria-label="Primary" className="ml-4 hidden lg:block">
          <ul className="flex items-center gap-1 rounded-full border hairline bg-surface/80 p-1">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="aero-link inline-flex min-h-8 items-center rounded-full px-3.5 text-sm font-medium text-ink-muted hover:bg-paper-sunken hover:text-ink"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center justify-end gap-2">
          {/* Single consolidated search entry point — reduces duplicate header clutter */}
          <CommandPaletteButton />
          <ThemeToggle />
          <details className="relative lg:hidden">
            <summary className="inline-flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border hairline bg-surface text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
              <Menu aria-hidden="true" className="h-5 w-5" />
              <span className="sr-only">Open menu</span>
            </summary>
            <nav aria-label="Mobile" className="absolute right-0 mt-2 w-64 rounded-[1.5rem] border hairline bg-surface-raised p-2 shadow-card">
              <ul>
                {NAV.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="flex min-h-11 items-center rounded-2xl px-4 text-sm font-medium text-ink hover:bg-paper-sunken"
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </details>
        </div>
      </div>
      <CommandPalette />
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer data-site-footer className="mt-20 border-t hairline bg-paper-sunken/40">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr] lg:px-8">
        <div className="max-w-md">
          <Wordmark />
          <p className="mt-3 text-sm text-ink-muted">{SITE.tagline}</p>
          <p className="mt-4 text-xs leading-relaxed text-ink-faint">
            Built on public CMS and FDA data. Not affiliated with or endorsed by CMS, FDA, Medicare, or any payer. CPT® is a registered trademark of the
            American Medical Association; CPT content is not included.
          </p>
        </div>
        <nav aria-label="Reference">
          <h2 className="text-xs font-semibold tracking-wider text-ink-faint uppercase">Reference</h2>
          <ul className="mt-3 space-y-1 text-sm">
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/methodology">Methodology</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/sources">Data sources &amp; releases</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/codes">Browse code families</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/calculator">Billing-unit calculator</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/tools">All tools</Link></li>
            <li><a className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/api/health">API status</a></li>
          </ul>
        </nav>
        <nav aria-label="Legal">
          <h2 className="text-xs font-semibold tracking-wider text-ink-faint uppercase">Legal</h2>
          <ul className="mt-3 space-y-1 text-sm">
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/privacy">Privacy</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/terms">Terms of use</Link></li>
            <li><Link className="aero-link inline-flex min-h-9 items-center text-ink-muted hover:text-ink" href="/methodology#limitations">Limitations</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t hairline">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs leading-relaxed text-ink-faint sm:px-6 lg:px-8">{SITE.disclaimer}</p>
      </div>
    </footer>
  );
}
