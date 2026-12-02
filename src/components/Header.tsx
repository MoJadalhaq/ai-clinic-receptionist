import type { ReactNode } from "react";
import { useChatStore } from "../store/chat-store.ts";
import { useStrings, useUiStore } from "../store/ui-store.ts";

export type Page = "chat" | "staff";

// 32 px on phones, where five controls share the row with the clinic name and the demo label; 36 px from sm up.
const ICON_BUTTON =
  "press flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-brand-600";

const PAGES: { page: Page; href: string }[] = [
  { page: "chat", href: "/" },
  { page: "staff", href: "/staff" },
];

/**
 * Shared by both pages: the clinic's name (it's the clinic's front desk, not a chatbot product),
 * the demo label, links between the two pages, then page-specific buttons, theme and language.
 */
export function Header({ page, children }: { page: Page; children?: ReactNode }) {
  const t = useStrings();
  const language = useUiStore((state) => state.language);
  const toggleLanguage = useUiStore((state) => state.toggleLanguage);
  const other = PAGES.find((entry) => entry.page !== page)!;

  return (
    <header className="sticky top-0 z-10 border-b border-neutral-200 bg-surface">
      <div className="flex h-14 items-center gap-3 px-4 lg:gap-6 lg:px-6">
        <div className="min-w-0">
          <h1 className="flex items-baseline gap-1.5 leading-tight">
            <span className="truncate font-semibold tracking-tight text-neutral-900">{t.clinicShort}</span>
            <span className="hidden text-sm text-neutral-500 sm:inline">{t.city}</span>
          </h1>
          {/* The brief asks for a clear demo label; a square tag reads as a label, not a decoration. */}
          <p className="mt-0.5 w-fit whitespace-nowrap rounded-sm border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-1.5 text-[11px] leading-4 font-medium text-amber-900 dark:text-amber-200">
            {t.demoBadge}
          </p>
        </div>

        {/* Text links on wide screens, where there is room; one icon link to the other page on phones. */}
        <nav aria-label={t.nav.label} className="hidden h-full items-stretch gap-5 md:flex">
          {PAGES.map((entry) => (
            <a
              key={entry.page}
              href={entry.href}
              aria-current={entry.page === page ? "page" : undefined}
              className={`flex items-center border-b-2 pt-0.5 text-sm font-medium transition-colors ${
                entry.page === page ? "border-brand-700 text-neutral-900 dark:border-brand-400" : "border-transparent text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {t.nav[entry.page]}
            </a>
          ))}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-0.5 sm:gap-1">
          {children}
          <a href={other.href} aria-label={t.nav[other.page]} title={t.nav[other.page]} className={`${ICON_BUTTON} md:hidden`}>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              {other.page === "chat" ? (
                <path d="M4 5h16v11H8l-4 4z" strokeLinejoin="round" />
              ) : (
                <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" strokeLinejoin="round" />
              )}
            </svg>
          </a>
          <ThemeButton />
          <button
            type="button"
            onClick={toggleLanguage}
            lang={language === "ar" ? "en" : "ar"}
            aria-label={t.switchLanguageLabel}
            title={t.switchLanguageLabel}
            className="press ms-1 h-8 shrink-0 rounded-md border border-neutral-300 px-2 text-sm sm:h-9 sm:px-2.5 font-medium text-neutral-700 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand-600"
          >
            {t.switchLanguage}
          </button>
        </div>
      </div>
    </header>
  );
}

/** Light/dark switch. Shows what it switches to: a moon in light mode, a sun in dark mode. */
function ThemeButton() {
  const t = useStrings();
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const label = theme === "dark" ? t.themeToLight : t.themeToDark;

  return (
    <button type="button" onClick={toggleTheme} aria-label={label} title={label} className={ICON_BUTTON}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        {theme === "dark" ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" strokeLinecap="round" />
          </>
        ) : (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" strokeLinejoin="round" />
        )}
      </svg>
    </button>
  );
}

/** Starts a new conversation. An icon, not a text button: on a 375 px phone the words crowd out the clinic name. */
export function NewChatButton() {
  const t = useStrings();
  const reset = useChatStore((state) => state.reset);
  const hasMessages = useChatStore((state) => state.messages.length > 0);
  if (!hasMessages) return null;

  return (
    <button type="button" onClick={reset} aria-label={t.newChat} title={t.newChat} className={ICON_BUTTON}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M12 5v14M5 12h14" strokeLinecap="round" />
      </svg>
    </button>
  );
}
