/** No coaching service in this edition: the run-over card uses the rule-based tip. */
export async function aiCoach(_record: unknown, _careerTotals: unknown): Promise<string | null> {
  return null;
}
