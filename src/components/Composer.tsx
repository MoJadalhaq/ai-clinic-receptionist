import { AboutButton } from "./AboutDialog.tsx";
import { useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useChatStore } from "../store/chat-store.ts";
import { useStrings } from "../store/ui-store.ts";

const MAX_LENGTH = 1000; // same limit the server enforces
const MAX_HEIGHT_PX = 128;

export function Composer() {
  const t = useStrings();
  const send = useChatStore((state) => state.send);
  const pending = useChatStore((state) => state.pending);
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!text.trim() || pending) return;
    void send(text);
    setText("");
    if (input.current) input.current.style.height = "";
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter adds a line. isComposing: don't send halfway through an IME word.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  }

  function grow(element: HTMLTextAreaElement) {
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT_PX)}px`;
  }

  return (
    <footer className="border-t border-neutral-200 bg-surface pb-[env(safe-area-inset-bottom)]">
      <form onSubmit={submit} className="mx-auto flex max-w-2xl items-end gap-2 px-4 pt-3 pb-1.5">
        <textarea
          ref={input}
          dir="auto"
          rows={1}
          value={text}
          maxLength={MAX_LENGTH}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          onChange={(event) => {
            setText(event.target.value);
            grow(event.target);
          }}
          onKeyDown={onKeyDown}
          className="min-h-11 flex-1 resize-none rounded-lg border border-neutral-300 bg-surface px-3.5 py-2.5 text-base leading-snug text-neutral-900 transition-[border-color,box-shadow] duration-150 placeholder:text-neutral-400 focus:border-brand-600 focus:ring-3 focus:ring-brand-600/15 focus:outline-none dark:focus:border-brand-400 dark:focus:ring-brand-400/20"
        />
        <button
          type="submit"
          disabled={!text.trim() || pending}
          aria-label={t.send}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-brand-700 text-white press hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:bg-neutral-200 disabled:text-neutral-400 dark:bg-brand-600 dark:hover:bg-brand-500 dark:disabled:bg-neutral-100"
        >
          {/* The arrow points the way text flows, so it flips in Arabic. */}
          <svg viewBox="0 0 24 24" className="size-5 rtl:-scale-x-100" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </form>
      <p className="mx-auto max-w-2xl px-4 pb-2.5 text-center text-xs text-neutral-500">
        {t.privacyNote}
        {/* Wide screens have "About this demo" in the side panel. */}
        <span className="lg:hidden">
          {" · "}
          <AboutButton />
        </span>
      </p>
    </footer>
  );
}
