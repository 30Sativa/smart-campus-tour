/**
 * Query keys of what only Technical Staff read. Several hooks and the realtime sync refresh the same lists, so the key
 * is written once here; maps, robots and POIs keep their own keys in their domains (`mapKeys`, `robotKeys`, `poiKeys`).
 */
export const technicalKeys = {
  dashboard: ['technical', 'dashboard'] as const,
  robotDiagnostics: ['technical', 'robot-diagnostics'] as const,
  robotCredential: (robotCode: string) => ['technical', 'robot-credential', robotCode] as const,
  poiCheckRuns: ['technical', 'poi-check-runs'] as const,
  /** Route lists and details of the route-test screens. */
  routeTests: ['technical', 'route-tests'] as const,
  /** Runs where the robot drives a route once. */
  routeTestRuns: ['technical', 'route-test-runs'] as const,
  mappingSessions: ['technical', 'mapping-sessions'] as const,
  mappingPreviews: ['technical', 'mapping-preview'] as const,
}
