import { useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useStrings } from "../store/ui-store.ts";
import { Credit } from "./Credit.tsx";

const REPO_URL = "https://github.com/MoJadalhaq/ai-clinic-receptionist";
const ARCHITECTURE_URL = `${REPO_URL}/blob/main/ARCHITECTURE.md`;

/**
 * "About this demo": what the project is, things to try, and how it's built, for visitors who
 * arrive from a CV or portfolio link without any context. A text button that opens a dialog.
 */
export function AboutButton({ className = "" }: { className?: string }) {
  const t = useStrings();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className={`font-medium text-brand-700 dark:text-brand-300 underline decoration-brand-700/30 underline-offset-2 transition-colors hover:decoration-current dark:decoration-brand-300/40 ${className}`}
      >
        {t.about.open}
      </button>

      {/* A native <dialog> opened with showModal(): focus stays inside, Esc closes it, and the page
          behind can't be clicked. A click on the dimmed backdrop lands on the dialog itself and closes it.
          It is portalled to <body> because the button sits inside sentences (<p>), and a <p> can't
          contain a dialog's headings and lists (same fix as the hotel demo). Direction and theme live
          on <html>, so both still apply. */}
      {createPortal(
        <dialog
          ref={dialog}
          aria-labelledby={titleId}
          onClick={(event) => event.target === dialog.current && close()}
          className="about-dialog m-auto w-[min(32rem,calc(100%-2rem))] rounded-xl border border-neutral-200 bg-surface p-0 text-start text-sm text-neutral-700 shadow-2xl shadow-black/15"
        >
          <div className="max-h-[85dvh] overflow-y-auto p-6">
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-neutral-900">
              {t.about.title}
            </h2>
            <p className="mt-2 leading-relaxed">{t.about.intro}</p>

            <h3 className="mt-4 font-semibold text-neutral-900">{t.about.tryTitle}</h3>
            <ul className="mt-1 list-disc space-y-2 ps-5">
              {t.about.tries.map((item) => (
                <li key={item.text}>
                  {item.text}
                  {item.example && (
                    <bdi dir="auto" className="mt-1 block rounded-md border border-neutral-200 bg-neutral-50 px-2.5 py-1.5 text-neutral-900">
                      {item.example}
                    </bdi>
                  )}
                </li>
              ))}
            </ul>

            <h3 className="mt-4 font-semibold text-neutral-900">{t.about.builtTitle}</h3>
            <p className="mt-1 leading-relaxed">{t.about.built}</p>

            <Credit className="mt-4 border-t border-neutral-200 pt-3 text-neutral-600" />

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <a href={REPO_URL} target="_blank" rel="noopener" className="font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">
                {t.about.github}
              </a>
              <a href={ARCHITECTURE_URL} target="_blank" rel="noopener" className="font-medium text-brand-700 dark:text-brand-300 underline underline-offset-2">
                {t.about.architecture}
              </a>
              <button
                type="button"
                onClick={close}
                className="press ms-auto rounded-md bg-brand-700 px-4 py-2 font-medium text-white hover:bg-brand-800 dark:hover:bg-brand-600"
              >
                {t.about.close}
              </button>
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
