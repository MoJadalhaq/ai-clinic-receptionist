import { useStrings } from "../store/ui-store.ts";

// The portfolio, as in the hotel demo (jadalhaq.com itself has no DNS records, checked 2026-12-05).
const AUTHOR_SITE = "https://portfolio.jadalhaq.com";
const AUTHOR_GITHUB = "https://github.com/MoJadalhaq";
const AUTHOR_LINKEDIN = "https://www.linkedin.com/in/mohammedjadalhaq/";

const LINK = "font-medium text-brand-700 dark:text-brand-300 underline-offset-2 transition-colors hover:text-brand-900 dark:hover:text-brand-200 hover:underline";

/** "Built by Mohammed Jadalhaq · GitHub · LinkedIn": who made the demo, for visitors from a CV or portfolio. */
export function Credit({ className = "" }: { className?: string }) {
  const t = useStrings();
  return (
    <p className={className}>
      {t.credit.builtBy}{" "}
      {/* The name and the two links are all Latin text: kept together as one left-to-right run, so in
          Arabic they don't break up around the dots and come out in the wrong order. */}
      <bdi dir="ltr">
        <a href={AUTHOR_SITE} target="_blank" rel="noopener" className={LINK}>
          {t.credit.name}
        </a>
        {" · "}
        <a href={AUTHOR_GITHUB} target="_blank" rel="noopener" className={LINK}>
          GitHub
        </a>
        {" · "}
        <a href={AUTHOR_LINKEDIN} target="_blank" rel="noopener" className={LINK}>
          LinkedIn
        </a>
      </bdi>
    </p>
  );
}
