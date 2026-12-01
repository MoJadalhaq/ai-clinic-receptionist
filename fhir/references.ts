/**
 * The id inside a reference: ("Schedule/sched-dr-derm-1", "Schedule") → "sched-dr-derm-1".
 * Also works for absolute references ("http://host/fhir/Schedule/x") and versioned ones
 * ("Slot/x/_history/2"), which servers are allowed to return. Null when it isn't that type.
 */
export function idFromReference(reference: string | undefined, type: string): string | null {
  const match = reference?.match(new RegExp(`(?:^|/)${type}/([^/]+)`));
  return match?.[1] ?? null;
}
