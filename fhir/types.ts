// The part of FHIR R4 this project uses, written by hand.
//
// Only the fields we read or write are listed, so this file doubles as a map of our FHIR footprint.
// Field names and meanings follow the R4 spec: https://hl7.org/fhir/R4/
// (A generated package with every R4 type exists, but it is thousands of lines we'd never touch.)

// ---- Data types ---------------------------------------------------------------------------------

/** An extension: extra data the base spec has no field for, identified by a URL. */
export interface Extension {
  url: string;
  valueCode?: string;
  valueString?: string;
  extension?: Extension[];
}

/**
 * Extensions on a primitive field travel in a sibling property named with an underscore:
 * the Arabic translation of `name` goes in `_name`.
 */
export interface PrimitiveExtensions {
  extension?: Extension[];
}

/** A code from a named code system, e.g. SNOMED CT 394582007 "Dermatology". */
export interface Coding {
  system: string;
  code: string;
  display?: string;
}

/** One concept, expressed in one or more code systems, plus optional plain text. */
export interface CodeableConcept {
  coding?: Coding[];
  text?: string;
}

/** A link to another resource, e.g. { reference: "Patient/123" }. `display` is a label for humans. */
export interface Reference {
  reference: string;
  display?: string;
}

/** A business number from some issuer (`system`), e.g. our appointment reference DFC-7K2Q. */
export interface Identifier {
  system: string;
  value: string;
}

export interface HumanName {
  use?: "usual" | "official" | "temp" | "nickname" | "anonymous" | "old" | "maiden";
  text?: string;
  _text?: PrimitiveExtensions;
  family?: string;
  given?: string[];
  prefix?: string[];
}

export interface ContactPoint {
  system: "phone" | "email";
  value: string;
  use?: "home" | "work" | "mobile";
}

export interface Address {
  text?: string;
  city?: string;
  country?: string;
}

export interface Period {
  start?: string;
  end?: string;
}

export type DayOfWeek = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** When a PractitionerRole is available, e.g. Sat to Wed 08:00 to 13:00. */
export interface AvailableTime {
  daysOfWeek: DayOfWeek[];
  availableStartTime: string; // "08:00:00"
  availableEndTime: string;
}

/** Version and timestamp the server keeps for every resource. */
export interface Meta {
  versionId?: string;
  lastUpdated?: string;
}

// ---- Resources ----------------------------------------------------------------------------------

interface ResourceBase {
  id?: string;
  meta?: Meta;
}

export interface Organization extends ResourceBase {
  resourceType: "Organization";
  active: boolean;
  name: string;
  _name?: PrimitiveExtensions;
  telecom?: ContactPoint[];
}

export interface Location extends ResourceBase {
  resourceType: "Location";
  status: "active" | "suspended" | "inactive";
  name: string;
  _name?: PrimitiveExtensions;
  address?: Address;
  managingOrganization?: Reference;
}

/** A department: a service the clinic provides. */
export interface HealthcareService extends ResourceBase {
  resourceType: "HealthcareService";
  active: boolean;
  providedBy: Reference;
  location?: Reference[];
  name: string;
  _name?: PrimitiveExtensions;
  type?: CodeableConcept[];
  specialty?: CodeableConcept[];
}

/** A doctor as a person: name, gender, languages. */
export interface Practitioner extends ResourceBase {
  resourceType: "Practitioner";
  active: boolean;
  name: HumanName[];
  gender: "male" | "female" | "other" | "unknown";
  communication?: CodeableConcept[];
}

/** A doctor in a job: which department, which specialty, which hours. */
export interface PractitionerRole extends ResourceBase {
  resourceType: "PractitionerRole";
  active: boolean;
  practitioner: Reference;
  organization: Reference;
  location?: Reference[];
  healthcareService?: Reference[];
  specialty?: CodeableConcept[];
  availableTime?: AvailableTime[];
}

/** One doctor's calendar. Its Slots are the bookable time boxes. */
export interface Schedule extends ResourceBase {
  resourceType: "Schedule";
  active: boolean;
  actor: Reference[];
  serviceType?: CodeableConcept[];
  planningHorizon?: Period;
}

export type SlotStatus = "busy" | "free" | "busy-unavailable" | "busy-tentative" | "entered-in-error";

/** One bookable time box in a Schedule. */
export interface Slot extends ResourceBase {
  resourceType: "Slot";
  schedule: Reference;
  status: SlotStatus;
  start: string;
  end: string;
}

export interface Patient extends ResourceBase {
  resourceType: "Patient";
  active: boolean;
  name: HumanName[];
  telecom?: ContactPoint[];
  gender?: "male" | "female" | "other" | "unknown";
}

export type AppointmentStatus =
  | "proposed"
  | "pending"
  | "booked"
  | "arrived"
  | "fulfilled"
  | "cancelled"
  | "noshow"
  | "entered-in-error"
  | "checked-in"
  | "waitlist";

export interface AppointmentParticipant {
  actor: Reference;
  required?: "required" | "optional" | "information-only";
  status: "accepted" | "declined" | "tentative" | "needs-action";
}

export interface Appointment extends ResourceBase {
  resourceType: "Appointment";
  identifier?: Identifier[];
  status: AppointmentStatus;
  /** Spelled with one "l" in R4. Only for cancelled or no-show appointments. */
  cancelationReason?: CodeableConcept;
  serviceType?: CodeableConcept[];
  /** Why the patient is coming, as free text in `text`. */
  reasonCode?: CodeableConcept[];
  start?: string;
  end?: string;
  minutesDuration?: number;
  slot?: Reference[];
  created?: string;
  participant: AppointmentParticipant[];
}

/** FHIR's standard error body. */
export interface OperationOutcome extends ResourceBase {
  resourceType: "OperationOutcome";
  issue: { severity: "fatal" | "error" | "warning" | "information"; code: string; diagnostics?: string }[];
}

export type ClinicResource =
  | Organization
  | Location
  | HealthcareService
  | Practitioner
  | PractitionerRole
  | Schedule
  | Slot
  | Patient
  | Appointment;

export type AnyResource = ClinicResource | OperationOutcome | Bundle;

// ---- Bundles ------------------------------------------------------------------------------------

export interface BundleEntry<R = AnyResource> {
  fullUrl?: string;
  resource?: R;
  /** In a transaction: what to do with this entry. */
  request?: { method: "GET" | "POST" | "PUT" | "DELETE"; url: string; ifMatch?: string; ifNoneExist?: string };
  /** In a transaction-response: what happened to this entry. */
  response?: { status: string; location?: string; etag?: string; lastModified?: string };
  search?: { mode?: "match" | "include" | "outcome" };
}

/**
 * An envelope of resources. "searchset" = a page of search results; "transaction" = several writes
 * that succeed or fail together; "transaction-response" = the server's answer to a transaction.
 */
export interface Bundle<R = AnyResource> extends ResourceBase {
  resourceType: "Bundle";
  type: "searchset" | "transaction" | "transaction-response" | "batch" | "batch-response" | "collection";
  total?: number;
  link?: { relation: string; url: string }[];
  entry?: BundleEntry<R>[];
}
