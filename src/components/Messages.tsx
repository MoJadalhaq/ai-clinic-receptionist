import type { ReactNode } from "react";
import type { ChatMessage } from "../store/chat-store.ts";
import { useChatStore } from "../store/chat-store.ts";
import { useStrings } from "../store/ui-store.ts";
import { EventCard } from "./EventCards.tsx";

// Layout uses logical sides (start/end, not left/right): in Arabic the whole page flips,
// so the patient's bubbles sit on the left and the receptionist's on the right, as an Arabic reader expects.

export function Bubble({ from, children }: { from: "patient" | "assistant"; children: ReactNode }) {
  const style =
    from === "patient"
      ? "self-end rounded-ee-sm bg-brand-700 text-white"
      : "self-start rounded-ss-sm border border-neutral-200 bg-surface text-neutral-900";
  // A new message fades in from 6px below (200ms), instead of popping into place.
  // @starting-style (Tailwind's starting: variant) only applies when the element is first added.
  return (
    <div
      className={`max-w-[85%] rounded-xl px-4 py-2.5 text-[15px] transition-[opacity,translate] duration-200 ease-out sm:max-w-[78%] starting:translate-y-1.5 starting:opacity-0 ${style}`}
    >
      {children}
    </div>
  );
}

// Appointment references (SDC-7K2Q) and dates (2026-11-19) are kept in one piece: browsers may otherwise
// wrap at a hyphen, and inside Arabic text the halves then land on different lines in the wrong order.
const UNBREAKABLE = /(SDC-[A-Z0-9]{4}|[0-9]{4}-[0-9]{2}-[0-9]{2})/;

/**
 * dir="auto" lets the browser pick the direction from a paragraph's first letter, so an Arabic
 * reply reads right-to-left even in the English UI, and "أبغى room for 2" lays out correctly.
 * Each paragraph decides for itself: the emergency message is Arabic, then English, and with one
 * direction for both the English paragraph's full stop jumped to the start of its line.
 */
export function MessageText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2">
      {text.split(/\n{2,}/).map((paragraph, paragraphIndex) => (
        <p key={paragraphIndex} dir="auto" className="text-start leading-relaxed break-words whitespace-pre-wrap">
          {paragraph.split(UNBREAKABLE).map((part, index) =>
            // split() with a capture group puts the matches at the odd positions.
            index % 2 === 1 ? (
              <bdi key={index} dir="ltr" className={`whitespace-nowrap ${part.startsWith("SDC-") ? "font-mono font-semibold" : ""}`}>
                {part}
              </bdi>
            ) : (
              part
            ),
          )}
        </p>
      ))}
    </div>
  );
}

export function MessageItem({ message }: { message: ChatMessage }) {
  if (message.role === "patient") {
    return (
      <Bubble from="patient">
        <MessageText text={message.text} />
      </Bubble>
    );
  }
  if (message.role === "assistant") {
    return (
      <>
        <Bubble from="assistant">
          <MessageText text={message.text} />
        </Bubble>
        {message.events.map((event, index) => (
          <EventCard key={index} event={event} />
        ))}
      </>
    );
  }
  return <ErrorNotice message={message} />;
}

function ErrorNotice({ message }: { message: Extract<ChatMessage, { role: "error" }> }) {
  const t = useStrings();
  const retry = useChatStore((state) => state.retry);
  // Daily limits won't clear with a retry, so no button for those.
  const canRetry = message.error !== "daily_limit" && message.error !== "demo_quota_used";

  return (
    <div role="alert" className="self-stretch rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-sm text-red-900 dark:text-red-200">
      <p>{t.errors[message.error]}</p>
      {canRetry && (
        <button
          type="button"
          onClick={() => void retry()}
          className="mt-1.5 font-medium underline underline-offset-2 hover:no-underline"
        >
          {t.retry}
        </button>
      )}
    </div>
  );
}

export function TypingIndicator() {
  const t = useStrings();
  return (
    <Bubble from="assistant">
      <span className="flex items-center gap-1 py-1.5" role="status" aria-label={t.typing}>
        {[0, 160, 320].map((delay) => (
          <span
            key={delay}
            className="size-2 animate-typing rounded-full bg-neutral-500"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
    </Bubble>
  );
}
