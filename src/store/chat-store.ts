import { create } from "zustand";
import type { ChatEvent, ChatTurn, FhirCall, ToolCallSummary } from "../../shared/api-types.ts";
import { sendChat } from "../api/client.ts";
import type { ClientErrorCode } from "../api/client.ts";

export type ChatMessage =
  | { id: string; role: "patient"; text: string; failed?: boolean }
  | { id: string; role: "assistant"; text: string; events: ChatEvent[]; toolCalls: ToolCallSummary[]; fhirCalls: FhirCall[]; replyTo: string }
  | { id: string; role: "error"; error: ClientErrorCode };

interface ChatState {
  /** Random per conversation. Links the server's logs and tickets to this chat. */
  sessionId: string;
  messages: ChatMessage[];
  pending: boolean;
  /** Whether the Behind-the-scenes drawer is open. */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  send: (text: string) => Promise<void>;
  /** Sends the last failed message again. */
  retry: () => Promise<void>;
  reset: () => void;
}

/**
 * The conversation as the server expects it. The server keeps no chat state, so the browser
 * sends this with every message. Failed messages and error notices are left out: the model
 * never saw them.
 */
function toHistory(messages: ChatMessage[]): ChatTurn[] {
  return messages.flatMap((message): ChatTurn[] => {
    if (message.role === "patient" && !message.failed) return [{ role: "user", text: message.text }];
    if (message.role === "assistant") return [{ role: "assistant", text: message.text, toolCalls: message.toolCalls }];
    return [];
  });
}

export const useChatStore = create<ChatState>((set, get) => ({
  sessionId: crypto.randomUUID(),
  messages: [],
  pending: false,
  drawerOpen: false,
  setDrawerOpen: (open) => set({ drawerOpen: open }),

  async send(text) {
    const message = text.trim();
    if (!message || get().pending) return;

    const { sessionId } = get();
    const history = toHistory(get().messages);
    const patient: ChatMessage = { id: crypto.randomUUID(), role: "patient", text: message };
    set((state) => ({ messages: [...state.messages, patient], pending: true }));

    const result = await sendChat({ sessionId, message, history });

    // The patient may have started a new chat while waiting: drop the late answer.
    if (get().sessionId !== sessionId) return;

    if (result.ok) {
      const reply: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        text: result.reply,
        events: result.events,
        toolCalls: result.toolCalls,
        fhirCalls: result.fhirCalls ?? [],
        replyTo: message,
      };
      set((state) => ({ messages: [...state.messages, reply], pending: false }));
    } else {
      const notice: ChatMessage = { id: crypto.randomUUID(), role: "error", error: result.error };
      set((state) => ({
        messages: [...state.messages.map((item) => (item.id === patient.id ? { ...patient, failed: true } : item)), notice],
        pending: false,
      }));
    }
  },

  async retry() {
    const failed = get().messages.findLast((message) => message.role === "patient" && message.failed);
    if (!failed || failed.role !== "patient") return;
    set((state) => ({ messages: state.messages.filter((message) => message.id !== failed.id && message.role !== "error") }));
    await get().send(failed.text);
  },

  reset() {
    set({ sessionId: crypto.randomUUID(), messages: [], pending: false });
  },
}));
