import { isApiError } from "@/lib/api/errors";

export const unavailableSignInMessage = "We couldn't connect to HealthLink. Check your connection and try again shortly.";

export function signInError(error: unknown, identifier: "email" | "National ID"): string {
  if (isApiError(error)) {
    if (error.status === 401) return `Incorrect ${identifier} or password. Check your details and try again.`;
    if (error.status === 403) return "This account cannot open the selected portal or role. Check your selection and try again.";
    if (error.status === 429) return "Too many sign-in attempts. Wait a few minutes before trying again.";
    if (error.status === 400 || error.status === 422) return `Check your ${identifier} and password, then try again.`;
  }
  return unavailableSignInMessage;
}
