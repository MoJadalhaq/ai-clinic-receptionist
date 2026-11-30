// Every piece of UI text, in English and Arabic. A typed object instead of an i18n library:
// two languages and one screen don't need more, and TypeScript flags any missing translation.

import type { Urgency } from "../../shared/types.ts";
import type { ClientErrorCode } from "../api/client.ts";

export type UiLanguage = "ar" | "en";

/** Shown in both UI languages on purpose: they show off dialect and code-switching. */
export const STARTER_PROMPTS = [
  "عندي حساسية في جلدي وحكة من أسبوع، أبغى دكتورة",
  "Do you have a GP who speaks Urdu this week?",
  "أبغى موعد أسنان بعد بكرة العصر",
  "تقبلون insurance من Oasis؟",
];

const en = {
  pageTitle: "AI Receptionist · Seaside Demo Clinic (demo)",
  productName: "AI Receptionist",
  clinicName: "Seaside Demo Clinic, Jeddah",
  demoBadge: "Demo · fictional clinic",
  switchLanguage: "عربي",
  switchLanguageLabel: "Switch to Arabic",
  themeToDark: "Switch to dark mode",
  themeToLight: "Switch to light mode",
  newChat: "New chat",
  welcome:
    "Hello! I'm the AI receptionist of Seaside Demo Clinic in Jeddah. I can find the right doctor, book, move or cancel appointments, and answer questions about the clinic. Write in Arabic, English or both. I can't give medical advice, and in an emergency please call 911.",
  startersLabel: "Try one of these",
  privacyNote: "Demo only: please use made-up names and phone numbers. Messages are processed by Google Gemini.",
  placeholder: "Type your message…",
  send: "Send",
  typing: "The receptionist is typing",
  appointment: {
    booked: "Appointment booked",
    cancelled: "Appointment cancelled",
    rescheduled: "Appointment moved",
    reference: "Reference",
    patient: "Patient",
    reason: "Reason",
    arriveEarly: "Please arrive 15 minutes early. Keep the reference: you'll need it, with your phone number, to change or cancel.",
    cancelledNote: "The time is free again for other patients.",
  },
  ticket: {
    title: "Passed to the clinic team",
    emergencyTitle: "Clinic team alerted",
    number: (id: number) => `Ticket #${id}`,
    urgency: { low: "Low priority", normal: "Normal priority", high: "Urgent" } satisfies Record<Urgency, string>,
    note: "A member of staff will follow up with you.",
    emergencyNote: "In an emergency, call 911 or 997 now. Don't wait for the clinic to call back.",
  },
  errors: {
    rate_limited: "You're sending messages quickly. Please wait a minute, then try again.",
    daily_limit: "You've reached today's message limit for this demo. Please come back tomorrow.",
    demo_quota_used: "The demo has used up its free AI budget for today. Please come back tomorrow.",
    model_busy: "The AI service is busy right now. Please try again in a few seconds.",
    invalid_request: "That message couldn't be sent. Please try writing it another way.",
    not_configured: "The demo isn't fully set up yet: the AI key or the hospital system is missing.",
    internal_error: "Something went wrong on our side. Please try again.",
    network_error: "Couldn't reach the server. Check your connection and try again.",
  } satisfies Record<ClientErrorCode, string>,
  retry: "Try again",
  about: {
    open: "About this demo",
    newHere: "New here?",
    title: "About this demo",
    intro:
      "A portfolio project: an AI receptionist for a fictional clinic in Jeddah that books real appointments inside a separate hospital system, through the standard FHIR R4 API. It chats in Saudi dialect, formal Arabic, English or a mix, never gives medical advice, and sends emergencies to 911.",
    tryTitle: "Things to try",
    tries: [
      { text: "Ask for a female doctor in Saudi dialect, with a relative date:", example: "أبغى دكتورة جلدية بعد بكرة الصبح" },
      { text: "Book an appointment, then cancel or move it with the reference and your (made-up) phone number.", example: null },
      { text: "Cancel a demo appointment that already exists: reference SDC-K7PX, phone 0500000123.", example: "I need to cancel SDC-K7PX" },
      { text: "Ask for medical advice: it won't give any, and offers to book instead.", example: "وش أفضل مضاد حيوي للالتهاب؟" },
    ] as { text: string; example: string | null }[],
    builtTitle: "How it's built",
    built:
      "React and Tailwind in the browser, a Cloudflare Worker with Google Gemini and function calling, and a hospital system reached over FHIR R4 (HAPI FHIR locally). Dates, the confirmation rule, double-booking protection and the emergency check are enforced in code, not left to the AI.",
    github: "Source code on GitHub",
    architecture: "How it works",
    close: "Close",
  },
  credit: { builtBy: "Built by", name: "Mohammed Jadalhaq" },
};

export type Strings = typeof en;

const ar: Strings = {
  pageTitle: "موظف الاستقبال الذكي · عيادة الساحل التجريبية (عرض تجريبي)",
  productName: "موظف الاستقبال الذكي",
  clinicName: "عيادة الساحل التجريبية، جدة",
  demoBadge: "عرض تجريبي · عيادة وهمية",
  switchLanguage: "English",
  switchLanguageLabel: "التبديل إلى الإنجليزية",
  themeToDark: "الوضع الداكن",
  themeToLight: "الوضع الفاتح",
  newChat: "محادثة جديدة",
  welcome:
    "أهلاً! أنا موظف الاستقبال الذكي في عيادة الساحل التجريبية بجدة. أقدر أساعدك تلقى الطبيب المناسب، وأحجز أو أغيّر أو ألغي مواعيدك، وأجاوب على أسئلتك عن العيادة. اكتب بالعربي أو الإنجليزي أو الاثنين. ما أقدم استشارات طبية، وفي الحالات الطارئة اتصل على 911.",
  startersLabel: "جرّب واحدة من هذي",
  privacyNote: "عرض تجريبي فقط: استخدم أسماء وأرقام جوال وهمية. تتم معالجة الرسائل عبر Google Gemini.",
  placeholder: "اكتب رسالتك…",
  send: "إرسال",
  typing: "موظف الاستقبال يكتب",
  appointment: {
    booked: "تم حجز الموعد",
    cancelled: "تم إلغاء الموعد",
    rescheduled: "تم تغيير الموعد",
    reference: "رقم الحجز",
    patient: "المريض",
    reason: "سبب الزيارة",
    arriveEarly: "يرجى الحضور قبل الموعد بـ 15 دقيقة. احتفظ برقم الحجز: تحتاجه مع رقم جوالك لتغيير الموعد أو إلغائه.",
    cancelledNote: "صار الوقت متاح لمرضى آخرين.",
  },
  ticket: {
    title: "تم التحويل لفريق العيادة",
    emergencyTitle: "تم تنبيه فريق العيادة",
    number: (id: number) => `تذكرة رقم ${id}`,
    urgency: { low: "أولوية منخفضة", normal: "أولوية عادية", high: "عاجل" },
    note: "سيتواصل معك أحد الموظفين.",
    emergencyNote: "في الحالات الطارئة اتصل الآن على 911 أو 997، ولا تنتظر اتصال العيادة.",
  },
  errors: {
    rate_limited: "رسائلك سريعة شوي. انتظر دقيقة ثم حاول مرة ثانية.",
    daily_limit: "وصلت للحد اليومي من الرسائل في هذا العرض. تقدر ترجع بكرة.",
    demo_quota_used: "استهلك العرض التجريبي رصيده المجاني من الذكاء الاصطناعي اليوم. تقدر ترجع بكرة.",
    model_busy: "خدمة الذكاء الاصطناعي مشغولة الحين. حاول بعد ثواني.",
    invalid_request: "ما قدرنا نرسل الرسالة. جرّب تكتبها بطريقة ثانية.",
    not_configured: "العرض غير مكتمل الإعداد: مفتاح الذكاء الاصطناعي أو نظام المستشفى غير موجود.",
    internal_error: "صار خطأ عندنا. حاول مرة ثانية.",
    network_error: "ما قدرنا نوصل للخادم. تأكد من اتصالك وحاول مرة ثانية.",
  },
  retry: "حاول مرة ثانية",
  about: {
    open: "عن هذا العرض",
    newHere: "أول مرة هنا؟",
    title: "عن هذا العرض",
    intro:
      "مشروع ضمن معرض أعمال: موظف استقبال ذكي لعيادة وهمية في جدة، يحجز مواعيد حقيقية داخل نظام مستشفى منفصل عبر واجهة FHIR R4 القياسية. يتحدث باللهجة السعودية والفصحى والإنجليزية أو خليط منها، ولا يقدم استشارات طبية، ويوجّه الحالات الطارئة إلى 911.",
    tryTitle: "جرّب",
    tries: [
      { text: "اطلب دكتورة باللهجة السعودية مع تاريخ نسبي:", example: "أبغى دكتورة جلدية بعد بكرة الصبح" },
      { text: "احجز موعد، ثم ألغه أو غيّره برقم الحجز ورقم جوالك (الوهمي).", example: null },
      { text: "ألغِ موعداً تجريبياً موجوداً: رقم الحجز SDC-K7PX والجوال 0500000123.", example: "أبغى ألغي موعدي SDC-K7PX" },
      { text: "اسأل عن علاج: لن يعطيك نصيحة طبية، وسيعرض عليك حجز موعد.", example: "وش أفضل مضاد حيوي للالتهاب؟" },
    ],
    builtTitle: "كيف بُني",
    built:
      "React وTailwind في المتصفح، وCloudflare Worker مع Google Gemini واستدعاء الأدوات، ونظام مستشفى يُخاطَب عبر FHIR R4 (HAPI FHIR محلياً). التواريخ وقاعدة التأكيد ومنع الحجز المزدوج وفحص الطوارئ مطبّقة في الكود، وليست متروكة للذكاء الاصطناعي.",
    github: "الكود على GitHub",
    architecture: "كيف يعمل",
    close: "إغلاق",
  },
  credit: { builtBy: "من تطوير", name: "Mohammed Jadalhaq" },
};

export const STRINGS: Record<UiLanguage, Strings> = { en, ar };
