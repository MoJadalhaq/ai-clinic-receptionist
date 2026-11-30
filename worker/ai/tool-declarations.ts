// What the model is told about each tool: name, purpose and arguments (as JSON Schema).
// The descriptions matter as much as the system prompt: the model reads them to decide
// when to call a tool and how to fill it in.

import type { FunctionDeclaration } from "@google/genai";
import { DEPARTMENT_CODES, HANDOFF_REASONS, URGENCIES } from "../../shared/types.ts";
import { TOPIC_IDS } from "../data/clinic-kb.ts";
import { PARTS_OF_DAY } from "../domain/parts-of-day.ts";

const isoDate = (description: string) => ({ type: "string", format: "date", description });
const department = (description: string) => ({ type: "string", enum: [...DEPARTMENT_CODES], description });
const reference = { type: "string", description: "The appointment reference, like SDC-7K2Q." };
const phone = { type: "string", description: "The mobile number the appointment was booked with, as the patient gave it." };
const confirmed = {
  type: "boolean",
  description: "true only if the patient clearly said yes to the details you read back in your previous message.",
};

export const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_clinic_info",
    description:
      "Look up facts about the clinic. Call it before answering any question about departments, hours, location, parking, insurance, prices, what to bring or policies. It is the only source of clinic facts.",
    parametersJsonSchema: {
      type: "object",
      properties: { topic: { type: "string", enum: TOPIC_IDS, description: "The topic to look up." } },
      required: ["topic"],
    },
  },
  {
    name: "find_doctors",
    description:
      "List the clinic's doctors from the hospital system, filtered by department, gender, language or name. Use it for preferences such as a female doctor or a doctor who speaks Urdu, or to find a doctor by name.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        department: department("Only doctors in this department."),
        gender: { type: "string", enum: ["female", "male"], description: "Only if the patient asked for a female or male doctor." },
        language: { type: "string", description: "A language the doctor must speak, as a code: ar, en, ur, tl, fr." },
        name: { type: "string", description: "Part of the doctor's name, as the patient wrote it, in English or Arabic." },
      },
    },
  },
  {
    name: "find_free_slots",
    description:
      "Find free appointment times in the hospital system: up to 6, nearest first, grouped by doctor. Give a department or a doctor_id. Call it before offering any time.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        department: department("Search all doctors of this department."),
        doctor_id: { type: "string", description: "Search one doctor, using doctor_id from find_doctors." },
        from_date: isoDate("First day to search, YYYY-MM-DD."),
        to_date: isoDate("Last day to search, YYYY-MM-DD. Leave it out to search one day."),
        part_of_day: {
          type: "string",
          enum: [...PARTS_OF_DAY],
          description: "Only if the patient named a time of day (see the table in your instructions).",
        },
      },
      required: ["from_date"],
    },
  },
  {
    name: "book_appointment",
    description:
      "Book a slot in the hospital system and get the appointment reference. Only call it after reading every detail back to the patient and getting a clear yes.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        slot_id: { type: "string", description: "slot_id from find_free_slots." },
        patient_name: { type: "string", description: "The patient's full name as they gave it (for a child, the child's name)." },
        phone: { type: "string", description: "The patient's (or parent's) mobile number as they gave it." },
        visit_reason: { type: "string", description: "The reason for the visit, in a few words, in the patient's words." },
        guest_confirmed: confirmed,
      },
      required: ["slot_id", "patient_name", "phone", "visit_reason", "guest_confirmed"],
    },
  },
  {
    name: "find_appointment",
    description: "Look up an existing appointment. Needs both the reference and the mobile number it was booked with.",
    parametersJsonSchema: {
      type: "object",
      properties: { reference, phone },
      required: ["reference", "phone"],
    },
  },
  {
    name: "cancel_appointment",
    description:
      "Cancel an appointment in the hospital system and free its time. Only after reading the appointment back and getting a clear yes.",
    parametersJsonSchema: {
      type: "object",
      properties: { reference, phone, guest_confirmed: confirmed },
      required: ["reference", "phone", "guest_confirmed"],
    },
  },
  {
    name: "reschedule_appointment",
    description:
      "Move an appointment to another free slot in the same department. The reference stays the same. Only after reading back the old and new times and getting a clear yes.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        reference,
        phone,
        new_slot_id: { type: "string", description: "slot_id of the new time, from find_free_slots." },
        guest_confirmed: confirmed,
      },
      required: ["reference", "phone", "new_slot_id", "guest_confirmed"],
    },
  },
  {
    name: "handoff_to_staff",
    description:
      "Pass the conversation to the clinic team: a request for a person, a complaint, an insurance approval question, a medical question, an emergency, or anything the clinic information doesn't cover.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        reason: { type: "string", enum: [...HANDOFF_REASONS] },
        urgency: {
          type: "string",
          enum: [...URGENCIES],
          description: "high: an emergency or a very upset patient. low: a general question. Otherwise normal.",
        },
        summary_en: {
          type: "string",
          description: "1 or 2 sentences in English: who the patient is, what they need, any appointment reference.",
        },
        summary_ar: { type: "string", description: "The same summary in Arabic." },
        patient_details: {
          type: "object",
          description: "Whatever the patient has shared. Leave out what you don't know.",
          properties: {
            name: { type: "string" },
            phone: { type: "string" },
            appointment_reference: { type: "string" },
          },
        },
      },
      required: ["reason", "urgency", "summary_en", "summary_ar"],
    },
  },
];
