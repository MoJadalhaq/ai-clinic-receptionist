// Appointment references such as "SDC-7K2Q" (SDC = Seaside Demo Clinic).
// The reference is stored in the hospital system as an Appointment identifier, not in our database.

// No 0/O and no 1/I/L: those get mixed up when a code is read out on a call or typed from a screenshot.
export const REFERENCE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 4;
export const REFERENCE_PREFIX = "SDC-";

/**
 * A new random reference. FHIR servers don't enforce unique identifiers, so the booking tool
 * searches for the code first and draws again in the rare case it is already taken.
 */
export function generateReferenceCode(): string {
  const randomBytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  let code = REFERENCE_PREFIX;
  for (const byte of randomBytes) {
    code += REFERENCE_ALPHABET.charAt(byte % REFERENCE_ALPHABET.length);
  }
  return code;
}

const REFERENCE_SHAPE = new RegExp(`^${REFERENCE_PREFIX}[${REFERENCE_ALPHABET}]{${CODE_LENGTH}}$`);

export function isReferenceCode(value: string): boolean {
  return REFERENCE_SHAPE.test(value);
}
