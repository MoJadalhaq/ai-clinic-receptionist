/** One compiled pattern per resource type: this runs for every slot in a Demo HIS reset. */
const PATTERNS = new Map<string, RegExp>();

/**
 * The id inside a reference: ("Schedule/sched-dr-derm-1", "Schedule") → "sched-dr-derm-1".
 * Also works for absolute references ("http://host/fhir/Schedule/x") and versioned ones
 * ("Slot/x/_history/2"), which servers are allowed to return. Null when it isn't that type.
 */
export function idFromReference(reference: string | undefined, type: string): string | null {
  if (!reference) return null;
  let pattern = PATTERNS.get(type);
  if (!pattern) {
    pattern = new RegExp(`(?:^|/)${type}/([^/]+)`);
    PATTERNS.set(type, pattern);
  }
  return reference.match(pattern)?.[1] ?? null;
}
