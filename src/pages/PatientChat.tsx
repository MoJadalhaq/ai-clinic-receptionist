import { useEffect, useRef } from "react";
import { AboutButton } from "../components/AboutDialog.tsx";
import { BehindTheScenesButton, BehindTheScenesDrawer } from "../components/BehindTheScenes.tsx";
import { ClinicPanel } from "../components/ClinicPanel.tsx";
import { Composer } from "../components/Composer.tsx";
import { Credit } from "../components/Credit.tsx";
import { Header, NewChatButton } from "../components/Header.tsx";
import { MessageItem, TypingIndicator } from "../components/Messages.tsx";
import { STARTER_PROMPTS } from "../i18n/strings.ts";
import { shiftRange } from "../lib/format.ts";
import { useChatStore } from "../store/chat-store.ts";
import { useStrings } from "../store/ui-store.ts";

export function PatientChat() {
  const messages = useChatStore((state) => state.messages);
  const pending = useChatStore((state) => state.pending);
  const end = useRef<HTMLDivElement>(null);

  // Keep the newest message in view. Not on the welcome screen: on a phone it is taller than the
  // screen, and scrolling to its end would hide its heading.
  useEffect(() => {
    if (messages.length === 0 && !pending) return;
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  return (
    // h-dvh, not h-screen: on phones the browser bars come and go, and dvh follows them.
    <div className="flex h-dvh flex-col bg-neutral-50">
      <Header page="chat">
        <NewChatButton />
        <BehindTheScenesButton />
      </Header>
      <div className="flex min-h-0 flex-1">
        <ClinicPanel />
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto flex max-w-2xl flex-col gap-3 px-4 py-6" aria-live="polite">
              {messages.length === 0 ? <Welcome /> : messages.map((message) => <MessageItem key={message.id} message={message} />)}
              {pending && <TypingIndicator />}
              <div ref={end} />
            </div>
          </main>
          <Composer />
        </div>
      </div>
      <BehindTheScenesDrawer />
    </div>
  );
}

/** The empty conversation: what this desk does, in one heading, and examples that each show one thing it handles. */
function Welcome() {
  const t = useStrings();
  const send = useChatStore((state) => state.send);

  return (
    <section className="lg:pt-6">
      <p className="text-sm font-medium text-brand-700 dark:text-brand-300">{t.welcome.eyebrow}</p>
      <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-neutral-900 text-balance">{t.welcome.title}</h2>
      <p className="mt-2 max-w-[60ch] leading-relaxed text-neutral-600 text-pretty">{t.welcome.body}</p>
      {/* The side panel has the hours on wide screens; phones get them in one line here. */}
      <p className="mt-3 text-sm text-neutral-500 lg:hidden">
        <bdi>{t.welcome.hours(shiftRange("morning"), shiftRange("evening"))}</bdi>
      </p>

      <h3 className="mt-8 mb-2 text-xs font-medium text-neutral-500">{t.startersLabel}</h3>
      <ul className="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 bg-surface">
        {STARTER_PROMPTS.map((prompt, index) => (
          <li key={prompt}>
            <button
              type="button"
              onClick={() => void send(prompt)}
              className="group flex w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 active:bg-neutral-100"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="shrink-0 text-xs text-neutral-500 sm:w-40">{t.starters[index]}</span>
                <span dir="auto" className="text-start text-[15px] text-neutral-900">
                  {prompt}
                </span>
              </span>
              {/* Points the way text flows, so it flips in Arabic. */}
              <svg
                viewBox="0 0 24 24"
                className="size-4 shrink-0 text-neutral-400 transition-colors group-hover:text-neutral-700 rtl:-scale-x-100"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M5 12h13M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </li>
        ))}
      </ul>

      {/* On wide screens these sit at the bottom of the side panel. */}
      <div className="mt-6 flex flex-col gap-1 text-sm text-neutral-500 lg:hidden">
        <p>
          {t.about.newHere} <AboutButton />
        </p>
        <Credit />
      </div>
    </section>
  );
}
