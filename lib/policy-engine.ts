import {
  isPermissionProfile,
  parseDecimalAmount,
} from "@/lib/permission-profile";

export type PermissionAction =
  | "token-transfer"
  | "token-approval"
  | "smart-contract-interaction";

export type PolicyDecisionStatus = "ALLOWED" | "BLOCKED" | "REQUIRES_REVIEW";

export type PolicyDecision = {
  status: PolicyDecisionStatus;
  reason: string;
};

export type TokenTransferSpendingInput = {
  requestedAmount: string;
  previousSessionSpending: string;
};

export type PolicyEvaluationOptions = {
  now?: Date;
} & Partial<TokenTransferSpendingInput>;

const actionPermissions = {
  "token-transfer": "tokenTransfersAllowed",
  "token-approval": "tokenApprovalsAllowed",
  "smart-contract-interaction": "contractInteractionsAllowed",
} satisfies Record<
  PermissionAction,
  | "tokenTransfersAllowed"
  | "tokenApprovalsAllowed"
  | "contractInteractionsAllowed"
>;

const blocked = (reason: string): PolicyDecision => ({
  status: "BLOCKED",
  reason,
});

export function evaluatePermissionPolicy(
  profile: unknown,
  action: PermissionAction,
  options: Date | PolicyEvaluationOptions = {},
): PolicyDecision {
  if (!isPermissionProfile(profile)) {
    return blocked("The permission profile is missing or invalid.");
  }

  if (!Object.prototype.hasOwnProperty.call(actionPermissions, action)) {
    return blocked("The requested action is not supported by this policy engine.");
  }

  const evaluationOptions =
    options instanceof Date ? { now: options } : options ?? {};
  const now = evaluationOptions.now ?? new Date();
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    return blocked("The current time is invalid, so the profile cannot be evaluated safely.");
  }

  if (profile.status === "revoked") {
    return blocked("This permission profile has been revoked.");
  }

  const expiresAt =
    Date.parse(profile.updatedAt) + profile.sessionDurationMinutes * 60_000;
  if (now.getTime() >= expiresAt) {
    return blocked("This permission profile has expired.");
  }

  if (action === "token-transfer") {
    const requestedAmount = parseDecimalAmount(
      evaluationOptions.requestedAmount,
    );
    const previousSpending = parseDecimalAmount(
      evaluationOptions.previousSessionSpending,
    );
    const spendingLimit = parseDecimalAmount(profile.spendingLimit);

    if (!requestedAmount || requestedAmount.units <= BigInt(0)) {
      return blocked("Enter a valid token transfer amount greater than zero.");
    }

    if (!previousSpending) {
      return blocked(
        "Previous session spending is missing or invalid; the transfer cannot be evaluated safely.",
      );
    }

    if (!spendingLimit || spendingLimit.units <= BigInt(0)) {
      return blocked("The profile has a missing or invalid spending limit.");
    }

    const scale = Math.max(
      requestedAmount.scale,
      previousSpending.scale,
      spendingLimit.scale,
    );
    const scaleFactor = (amountScale: number) =>
      BigInt(10) ** BigInt(scale - amountScale);
    const totalSpending =
      requestedAmount.units * scaleFactor(requestedAmount.scale) +
      previousSpending.units * scaleFactor(previousSpending.scale);
    const maximumSpending =
      spendingLimit.units * scaleFactor(spendingLimit.scale);

    if (totalSpending > maximumSpending) {
      return blocked(
        "The transfer would exceed the profile's maximum session spending limit.",
      );
    }
  }

  const permissionKey = actionPermissions[action];
  if (!permissionKey) {
    return blocked("The requested action is not supported by this policy engine.");
  }

  if (!profile[permissionKey]) {
    return blocked(`This profile blocks ${action.replace(/-/g, " ")} actions.`);
  }

  if (profile.status === "restricted") {
    return {
      status: "REQUIRES_REVIEW",
      reason: "This profile is restricted; the allowed action requires manual review.",
    };
  }

  return {
    status: "ALLOWED",
    reason: `This active profile allows ${action.replace(/-/g, " ")} actions and has not expired.`,
  };
}
