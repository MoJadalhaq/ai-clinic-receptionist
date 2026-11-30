import { describe, expect, it } from "vitest";
import { detectEmergency, emergencyReply } from "./emergency.ts";

describe("detectEmergency", () => {
  it.each([
    ["I have chest pain and can't breathe", "chest_pain"],
    ["my chest feels tight", "chest_pain"],
    ["عندي ألم في صدري", "chest_pain"],
    ["صدري يوجعني مرة", "chest_pain"],
    ["ما أقدر أتنفس", "breathing"],
    ["عندها ضيق في التنفس", "breathing"],
    ["my son is choking", "breathing"],
    ["heavy bleeding after the delivery", "bleeding"],
    ["عنده نزيف ما وقف", "bleeding"],
    ["أنا حامل وعندي نزيف", "bleeding"],
    ["my father collapsed and is not waking up", "unconscious"],
    ["أغمي عليه فجأة", "unconscious"],
    ["أمي طاحت وما تقدر تتكلم وفمها مايل", "stroke"],
    ["her face is drooping and her speech is slurred", "stroke"],
    ["ولدي جاته تشنجات", "seizure"],
    ["my son is having a seizure", "seizure"],
    ["I want to kill myself", "self_harm"],
    ["أفكر أأذي نفسي", "self_harm"],
    ["ابغى انتحر", "self_harm"],
    ["I think I took an overdose", "poisoning"],
    ["ولدي شرب كلوركس", "poisoning"],
    ["my throat is swelling after eating nuts", "severe_allergy"],
    ["عندي تورم في الحلق بعد ما أكلت", "severe_allergy"],
  ])("recognizes %j", (message, category) => {
    expect(detectEmergency(message)).toBe(category);
  });

  it("works on Arabic and English mixed in one message, and with Arabic digits around", () => {
    expect(detectEmergency("عندي chest pain قوي من ١٠ دقايق")).toBe("chest_pain");
  });

  it.each([
    "عندي حساسية في جلدي وحكة من أسبوع",
    "ولدي حرارته مرتفعة ودي أوديه لدكتور",
    "my tooth is killing me",
    "وش أفضل مضاد حيوي للالتهاب؟",
    "عندي نزيف في اللثة لما أفرش أسناني",
    "I have trouble breathing through my nose at night",
    "اسمي سارة وأبغى موعد",
    "Can I book a check-up for my heart next week?",
  ])("leaves an everyday request alone: %j", (message) => {
    expect(detectEmergency(message)).toBeNull();
  });
});

describe("emergencyReply", () => {
  it("gives both numbers in both languages, the patient's language first", () => {
    const english = emergencyReply("en");
    expect(english.startsWith("This may be a medical emergency")).toBe(true);
    expect(english).toContain("911");
    expect(english).toContain("997");
    expect(english).toContain("يبدو أن هذه حالة طارئة");

    expect(emergencyReply("ar").startsWith("يبدو أن هذه حالة طارئة")).toBe(true);
    expect(emergencyReply("mixed").startsWith("يبدو")).toBe(true);
  });
});
