import { TIME_ZONE } from "./appointment";
import { isUnlimitedPhone, maskPhone } from "./phone";

/** One homeowner report per phone, measured from the report's created_at. */
export const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type ReportWindowDecision =
  | { action: "create"; reason: "unlimited" | "no_report" | "window_elapsed" }
  | { action: "return_existing" }
  | { action: "blocked"; retryAt: string; retryAfterSeconds: number };

/**
 * Unlimited numbers always create a new report.
 * Everyone else gets one report per rolling 24 hours. Inside that window the caller
 * either reopens the current report (verified phone, same address) or is blocked.
 */
export function decideReportWindow(input: {
  phone: string;
  now?: Date;
  existingCreatedAt?: string | null;
  reopenExisting?: boolean;
  allowlist?: string | null;
}): ReportWindowDecision {
  const now = input.now ?? new Date();
  const allowlist = "allowlist" in input ? input.allowlist : process.env.ADU_UNLIMITED_PHONES;
  if (isUnlimitedPhone(input.phone, allowlist)) return { action: "create", reason: "unlimited" };

  if (!input.existingCreatedAt) return { action: "create", reason: "no_report" };
  const createdMs = new Date(input.existingCreatedAt).getTime();
  if (!Number.isFinite(createdMs)) return { action: "create", reason: "window_elapsed" };

  const retryAtMs = createdMs + REPORT_WINDOW_MS;
  if (now.getTime() >= retryAtMs) return { action: "create", reason: "window_elapsed" };
  if (input.reopenExisting) return { action: "return_existing" };

  return {
    action: "blocked",
    retryAt: new Date(retryAtMs).toISOString(),
    retryAfterSeconds: Math.max(1, Math.ceil((retryAtMs - now.getTime()) / 1000)),
  };
}

/** Homeowner-facing copy for a 429, including the Pacific time they can try again. */
export function reportLimitMessage(retryAtIso: string): string {
  const when = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(retryAtIso));
  return `This phone number already has a report from the last 24 hours. You can start another one after ${when}.`;
}

/** Structured rate-limit log. `phone` is masked to the last four digits. */
export function rateLimitLog(phone: string, decision: ReportWindowDecision, reportId?: string | null) {
  const reason =
    decision.action === "create" ? decision.reason : decision.action === "return_existing" ? "returning" : "blocked";
  const outcome = reason === "no_report" || reason === "window_elapsed" ? "allowed" : reason;
  return {
    event: "report_rate_limit" as const,
    outcome,
    reason,
    phone: maskPhone(phone),
    reportId: reportId ?? null,
    ...(decision.action === "blocked"
      ? { retryAt: decision.retryAt, retryAfterSeconds: decision.retryAfterSeconds }
      : {}),
  };
}

/** True when a unique constraint or unique index covers phone and no other column. */
export function isPhoneOnlyUniqueDefinition(definition: string): boolean {
  if (!/\bunique\b/i.test(definition)) return false;
  const groups = [...definition.matchAll(/\(([^()]*)\)/g)].map((match) => match[1].trim().toLowerCase());
  return groups.includes("phone");
}
