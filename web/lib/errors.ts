/**
 * Turns a provider error into a short sentence that is safe to show a user.
 * We branch on the SDK's error class names rather than importing the classes, so
 * mock mode never needs the SDK installed.
 */
export function friendlyMessage(error: unknown): string {
  const err = error as {
    name?: string;
    message?: string;
    retryAfter?: number;
    code?: string;
  };

  switch (err?.name) {
    case "InsufficientCreditsError":
      return "The Clothsy account is out of credits.";
    case "AuthenticationError":
      return "The Clothsy API key was rejected. Check CLOTHSY_API_KEY in .env.";
    case "RateLimitError":
      return `Rate limited by Clothsy — try again in ${err.retryAfter ?? "a few"} seconds.`;
    case "ValidationError":
      return err.message || `The provider rejected the request (${err.code ?? "invalid"}).`;
    case "ServerError":
    case "ConnectionError":
      return "The try-on provider had a temporary problem. Please try again.";
    case "TryOnFailedError":
    case "TryOnTimeoutError":
      return err.message || "The try-on did not finish.";
    default:
      return err?.message || "The try-on could not be started.";
  }
}
