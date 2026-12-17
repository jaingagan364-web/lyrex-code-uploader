const PADDLE_EVENT_ID_PATTERN = /^evt_[a-z\d]{26}$/;
const PADDLE_SIMULATION_EVENT_ID_PATTERN = /^ntfsimevt_[a-z\d]{26}$/;

/**
 * Validate Paddle event IDs. Paddle's simulator uses the distinct
 * ntfsimevt_ simulation-run event prefix in its signed request body.
 * Accept those IDs only on Vercel Preview; production webhooks must use evt_.
 */
export function isValidPaddleEventId(
  value: unknown,
  allowSimulationEventIds = false,
): value is string {
  if (typeof value !== "string") return false;
  if (PADDLE_EVENT_ID_PATTERN.test(value)) return true;
  return allowSimulationEventIds && PADDLE_SIMULATION_EVENT_ID_PATTERN.test(value);
}
