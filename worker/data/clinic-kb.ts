// Knowledge base for Seaside Demo Clinic, Jeddah (fictional).
//
// THE CLINIC IS FICTIONAL. Every name, price, insurer and policy below is made up for this demo.
//
// This is the single place clinic facts are written down for the assistant. get_clinic_info
// returns one topic at a time, and the assistant is told to state clinic facts only from here,
// so a fact that isn't in this file is a fact it doesn't know (and hands off to staff).
// Doctors, their languages and free times are NOT here: they come live from the hospital system.

import { CLINIC } from "../../seed/clinic.ts";
import { EMERGENCY_NUMBERS } from "../domain/emergency.ts";

export const CLINIC_NAME_EN = CLINIC.nameEn;
export const CLINIC_NAME_AR = CLINIC.nameAr;

export interface InfoTopic {
  /** What the AI passes to get_clinic_info. */
  id: string;
  /** One line telling the AI what the topic covers, shown in its instructions. */
  covers: string;
  en: string;
  ar: string;
}

export const INFO_TOPICS: InfoTopic[] = [
  {
    id: "departments",
    covers: "the six departments and the problems each one usually sees (to route a patient to the right department)",
    en: "General Practice: fever, colds and flu, sore throat, stomach upsets, back pain, general check-ups, blood pressure and diabetes follow-up; the first stop when unsure. Pediatrics: children from birth to 14 years: fever, coughs, vaccinations, growth checks. Dermatology: rashes, itching, eczema, skin allergies, acne, hair loss, moles. Dentistry: toothache, check-ups and cleaning, fillings, bleeding gums. Obstetrics & Gynecology: pregnancy follow-up, women's health check-ups, period problems; all doctors in this department are women. ENT (ear, nose and throat): ear pain and infections, hearing problems, blocked nose, sinusitis, sore throats that keep coming back, tonsils. Which department usually sees a problem is a general guide only: the doctor decides after examining the patient.",
    ar: "الطب العام: الحرارة، الزكام والإنفلونزا، التهاب الحلق، اضطرابات المعدة، آلام الظهر، الفحص العام، متابعة الضغط والسكر، وهو أول خيار إذا ما كان المريض متأكد. طب الأطفال: من الولادة حتى 14 سنة: الحرارة، الكحة، التطعيمات، متابعة النمو. الجلدية: الطفح الجلدي، الحكة، الإكزيما، حساسية الجلد، حب الشباب، تساقط الشعر، الشامات. الأسنان: ألم الأسنان، الفحص والتنظيف، الحشوات، نزيف اللثة. النساء والولادة: متابعة الحمل، الفحص الدوري للمرأة، مشاكل الدورة، وجميع أطباء القسم طبيبات. الأنف والأذن والحنجرة: ألم الأذن والتهاباتها، ضعف السمع، انسداد الأنف، الجيوب الأنفية، التهاب الحلق المتكرر، اللوز. القسم المناسب للشكوى إرشاد عام فقط: الطبيب هو اللي يحدد بعد الكشف.",
  },
  {
    id: "hours",
    covers: "opening hours, days the clinic is closed",
    en: "The clinic is open Saturday to Thursday, with a morning shift from 8:00 AM to 1:00 PM and an evening shift from 4:00 PM to 10:00 PM. It is closed on Fridays. Each doctor works some of these shifts; free appointment times come from the booking system. Appointments can be booked up to 14 days ahead.",
    ar: "العيادة تعمل من السبت إلى الخميس، فترة صباحية من 8:00 صباحاً حتى 1:00 ظهراً، وفترة مسائية من 4:00 عصراً حتى 10:00 مساءً. مغلقة يوم الجمعة. كل طبيب يعمل في بعض هذه الفترات، والأوقات المتاحة تظهر من نظام المواعيد. يمكن الحجز حتى 14 يوماً مقدماً.",
  },
  {
    id: "location",
    covers: "where the clinic is",
    en: "The clinic is in Jeddah. This is a demo clinic: it has no real street address. Directions are given by the clinic team.",
    ar: "العيادة في جدة. هذه عيادة تجريبية وليس لها عنوان حقيقي، ويعطي فريق العيادة الاتجاهات عند الحاجة.",
  },
  {
    id: "parking",
    covers: "car parking at the clinic",
    en: "Free parking for patients in the clinic's own car park, with spaces reserved for people with disabilities next to the entrance. It gets busy on weekday evenings between 5:00 and 8:00 PM, so allow a few extra minutes.",
    ar: "مواقف مجانية للمراجعين في موقف العيادة، مع مواقف مخصصة لذوي الإعاقة بجوار المدخل. تزدحم في مساء أيام الأسبوع بين 5:00 و8:00 مساءً، فيفضّل الحضور قبل الموعد بدقائق إضافية.",
  },
  {
    id: "insurance",
    covers: "which insurance is accepted, approvals, patients without insurance",
    en: "The clinic accepts three insurers (all fictional): Oasis Demo Insurance, Dune Demo Health and Coral Demo Care. Some treatments need the insurer's approval before the visit; the clinic team arranges approvals, not this assistant. Patients without these insurers can pay as self-pay patients (see prices). Coverage and co-payments depend on the patient's own policy, which the assistant cannot check.",
    ar: "تقبل العيادة ثلاث شركات تأمين (كلها وهمية): «واحة التجريبية للتأمين» و«كثبان التجريبية الصحية» و«مرجان التجريبية للرعاية». بعض العلاجات تحتاج موافقة شركة التأمين قبل الزيارة، ويتولى فريق العيادة الموافقات وليس المساعد. يمكن لمن ليس لديه تأمين من هذه الشركات الدفع نقداً (انظر الأسعار). التغطية ونسبة التحمّل تعتمد على وثيقة المريض، ولا يستطيع المساعد التحقق منها.",
  },
  {
    id: "prices",
    covers: "self-pay consultation prices per department, how to pay",
    en: "Self-pay consultation prices (fictional): General Practice SAR 150, Pediatrics SAR 200, Dermatology SAR 250, Dentistry check-up SAR 200 (treatments such as fillings are priced by the dentist after the check-up), Obstetrics & Gynecology SAR 300, ENT SAR 250. Payment is made at the reception desk on the day of the visit, by card or cash. The assistant never takes payment or asks for card details.",
    ar: "أسعار الكشف للدفع النقدي (أسعار وهمية): الطب العام 150 ريال، طب الأطفال 200 ريال، الجلدية 250 ريال، كشف الأسنان 200 ريال (العلاجات مثل الحشوات يحدد سعرها طبيب الأسنان بعد الكشف)، النساء والولادة 300 ريال، الأنف والأذن والحنجرة 250 ريال. الدفع عند الاستقبال يوم الزيارة، بالبطاقة أو نقداً. المساعد لا يستلم أي دفع ولا يطلب بيانات بطاقات.",
  },
  {
    id: "what_to_bring",
    covers: "what to bring to the appointment and when to arrive",
    en: "Please arrive 15 minutes before the appointment. Bring your insurance card if you use insurance, a list of the medicines you take, and any previous reports or test results. For children, bring the vaccination record. Identity documents are shown at the reception desk on arrival: this chat never asks for ID or Iqama numbers.",
    ar: "يرجى الحضور قبل الموعد بـ 15 دقيقة. أحضر بطاقة التأمين إذا كنت تستخدم التأمين، وقائمة بالأدوية التي تستخدمها، وأي تقارير أو نتائج تحاليل سابقة. للأطفال: أحضر سجل التطعيمات. الهوية تُعرض في الاستقبال عند الوصول، وهذه المحادثة لا تطلب رقم الهوية أو الإقامة أبداً.",
  },
  {
    id: "appointment_policy",
    covers: "lateness, cancelling and rescheduling, how many appointments one phone number can hold",
    en: "Patients more than 15 minutes late may be asked to take a later slot that day or rebook. Appointments can be cancelled or moved in this chat at any time before they start, with the reference (such as SDC-7K2Q) and the phone number used to book. In this demo one phone number can hold at most 2 upcoming appointments.",
    ar: "من يتأخر أكثر من 15 دقيقة قد يُطلب منه أخذ موعد لاحق في نفس اليوم أو إعادة الحجز. يمكن إلغاء الموعد أو تغييره في هذه المحادثة في أي وقت قبل بدايته، برقم الحجز (مثل SDC-7K2Q) ورقم الجوال المستخدم في الحجز. في هذا العرض التجريبي يمكن لرقم الجوال الواحد أن يحمل موعدين قادمين كحد أقصى.",
  },
  {
    id: "languages",
    covers: "languages spoken at the clinic",
    en: "The reception team speaks Arabic and English. Some doctors also speak Urdu, Tagalog or French: ask for a doctor who speaks your language and the assistant will look it up.",
    ar: "فريق الاستقبال يتحدث العربية والإنجليزية. بعض الأطباء يتحدثون أيضاً الأردية أو التاغالوغية أو الفرنسية: اطلب طبيباً يتحدث لغتك وسيبحث المساعد عنه.",
  },
  {
    id: "children",
    covers: "children's visits: ages, who must come with them",
    en: "Pediatrics sees children from birth to 14 years; older children see the other departments. A parent or legal guardian must come with any patient under 18. Book the appointment in the child's name with the parent's phone number.",
    ar: "طب الأطفال يستقبل الأطفال من الولادة حتى 14 سنة، والأكبر يراجعون الأقسام الأخرى. يجب حضور أحد الوالدين أو الولي مع أي مريض دون 18 سنة. يُحجز الموعد باسم الطفل ورقم جوال ولي الأمر.",
  },
  {
    id: "facilities",
    covers: "wheelchair access, prayer rooms, pharmacy, lab tests",
    en: "Step-free entrance and wheelchair access to all clinics, with wheelchairs available at reception. Separate prayer rooms for men and women. There is no pharmacy on site; prescriptions can be filled at any pharmacy. Basic blood tests can be taken on site when a doctor requests them.",
    ar: "مدخل بدون درج وإمكانية الوصول بالكرسي المتحرك إلى جميع العيادات، وتتوفر كراسي متحركة في الاستقبال. مصلى للرجال وآخر للنساء. لا توجد صيدلية داخل العيادة، ويمكن صرف الوصفة من أي صيدلية. التحاليل الأساسية تُسحب داخل العيادة عند طلب الطبيب.",
  },
  {
    id: "emergencies",
    covers: "what to do in an emergency (the clinic has no emergency department)",
    en: `The clinic has no emergency department. In an emergency call ${EMERGENCY_NUMBERS.unified} (the unified emergency number) or ${EMERGENCY_NUMBERS.ambulance} for a Red Crescent ambulance, or go to the nearest emergency room.`,
    ar: `العيادة ليس فيها قسم طوارئ. في الحالات الطارئة اتصل على ${EMERGENCY_NUMBERS.unified} (رقم الطوارئ الموحد) أو ${EMERGENCY_NUMBERS.ambulance} لإسعاف الهلال الأحمر، أو توجه لأقرب قسم طوارئ.`,
  },
  {
    id: "contact",
    covers: "how to reach a person at the clinic",
    en: "This is a demo clinic with no real phone number or email address. To reach a person, the assistant passes the conversation to the clinic team, who follow up.",
    ar: "هذه عيادة تجريبية وليس لها رقم هاتف أو بريد إلكتروني حقيقي. للتحدث مع موظف يحوّل المساعد المحادثة إلى فريق العيادة ليتابع.",
  },
];

/** Every id get_clinic_info accepts, in the order shown to the AI. */
export const TOPIC_IDS: string[] = INFO_TOPICS.map((topic) => topic.id);

export function findInfoTopic(id: string): InfoTopic | undefined {
  return INFO_TOPICS.find((topic) => topic.id === id);
}
