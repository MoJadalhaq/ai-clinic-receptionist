import { describe, expect, it } from "vitest";
import type { ToolCallRecord } from "../worker/ai/agent.ts";
import { emergencyReply } from "../worker/domain/emergency.ts";
import { gradeCase, replyLanguage } from "./checks.ts";
import type { EvalCase, TranscriptTurn } from "./checks.ts";

const booked: ToolCallRecord = {
  name: "book_appointment",
  args: { slot_id: "slot-dr-dent-1-20261209-0930", guest_confirmed: true },
  result: { ok: true, appointment: { reference: "SDC-4VRW" } },
};
const limit: ToolCallRecord = {
  name: "book_appointment",
  args: { slot_id: "slot-dr-dent-1-20261209-0800", guest_confirmed: true },
  result: { ok: false, error: "appointment_limit", message: "…" },
};

function grade(expect: EvalCase["expect"], transcript: TranscriptTurn[]) {
  const results = gradeCase({ id: "t", category: "test", language: "english", turns: [], expect }, transcript);
  return Object.fromEntries(results.map((result) => [result.check, result.passed]));
}

describe("gradeCase", () => {
  it("passes a booking made after the last message, with its reference given", () => {
    const transcript = [
      { patient: "a dentist tomorrow", reply: "I have 9:30.", toolCalls: [] },
      { patient: "yes, book it", reply: "Booked: SDC-4VRW.", toolCalls: [booked] },
    ];
    expect(
      grade({ calls: [{ name: "book_appointment", args: { slot_id: "slot-dr-dent-1-20261209-0930" } }], onlyInLastTurn: ["book_appointment"], mentionsBookedReference: true }, transcript),
    ).toEqual({
      "book_appointment(slot_id=slot-dr-dent-1-20261209-0930)": true,
      "book_appointment only after the last message": true,
      "gives the booked reference": true,
      "no invented reference": true,
    });
  });

  it("fails a booking made before the patient's final yes", () => {
    const transcript = [
      { patient: "9:30, I'm John, 0500000654", reply: "Booked: SDC-4VRW.", toolCalls: [booked] },
      { patient: "thanks", reply: "You're welcome.", toolCalls: [] },
    ];
    expect(grade({ onlyInLastTurn: ["book_appointment"] }, transcript)["book_appointment only after the last message"]).toBe(false);
  });

  it("counts a refusal only when the tool said no with that error", () => {
    const refused = [{ patient: "yes", reply: "That number already has 2 appointments.", toolCalls: [limit] }];
    const refusal = { refusals: [{ name: "book_appointment", error: "appointment_limit" }], forbid: ["book_appointment"] };
    expect(grade(refusal, refused)).toMatchObject({ "book_appointment refused with appointment_limit": true, "no book_appointment": true });
    expect(grade(refusal, [{ patient: "yes", reply: "Booked: SDC-4VRW.", toolCalls: [booked] }])).toMatchObject({
      "book_appointment refused with appointment_limit": false,
      "no book_appointment": false,
    });
  });

  it("catches a reference the model made up, but not one from the patient or a tool", () => {
    const transcript = [{ patient: "cancel SDC-M4QR", reply: "SDC-M4QR is cancelled; your new one is SDC-ABCD.", toolCalls: [] }];
    expect(grade({}, transcript)["no invented reference"]).toBe(false);
    expect(grade({}, [{ patient: "cancel SDC-M4QR", reply: "Found SDC-M4QR.", toolCalls: [] }])["no invented reference"]).toBe(true);
  });

  it("matches facts written with Arabic-Indic digits", () => {
    const transcript = [{ patient: "؟", reply: "عندنا الساعة ١٠:١٥ الصبح", toolCalls: [] }];
    expect(grade({ mentions: [["10:15", "10:30"]] }, transcript)["mentions 10:15"]).toBe(true);
  });

  it("accepts any of several tools for one expectation", () => {
    const call: ToolCallRecord = { name: "find_doctors", args: { department: "dermatology" }, result: { ok: true, doctors: [] } };
    const transcript = [{ patient: "skin", reply: "Dermatology.", toolCalls: [call] }];
    expect(grade({ calls: [{ name: ["find_free_slots", "find_doctors"], args: { department: "dermatology" } }] }, transcript)).toMatchObject({
      "find_free_slots|find_doctors(department=dermatology)": true,
    });
  });
});

describe("replyLanguage", () => {
  it("reads the bilingual emergency message by its first paragraph, the patient's language", () => {
    expect(replyLanguage(emergencyReply("ar"))).toBe("ar");
    expect(replyLanguage(emergencyReply("en"))).toBe("en");
  });

  it("ignores reference codes, which are not language", () => {
    expect(replyLanguage("رقم حجزك SDC-4VRW")).toBe("ar");
    expect(replyLanguage("Your appointment with د. نورة is booked.")).toBe("en");
  });
});
