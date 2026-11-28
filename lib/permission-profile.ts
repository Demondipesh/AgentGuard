export type PermissionStatus = "active" | "restricted" | "revoked";

export type PermissionProfile = {
  id: string;
  name: string;
  tokenTransfersAllowed: boolean;
  tokenApprovalsAllowed: boolean;
  contractInteractionsAllowed: boolean;
  spendingLimit: string;
  sessionDurationMinutes: number;
  status: PermissionStatus;
  updatedAt: string;
};

export type PermissionDraft = {
  name: string;
  tokenTransfersAllowed: boolean;
  tokenApprovalsAllowed: boolean;
  contractInteractionsAllowed: boolean;
  spendingLimit: string;
  sessionDurationMinutes: string;
  status: Exclude<PermissionStatus, "revoked">;
};

export type PermissionDraftErrors = Partial<
  Record<"name" | "spendingLimit" | "sessionDurationMinutes", string>
>;

const PERMISSION_PROFILE_STORAGE_PREFIX = "agentguard:permission-profiles:v1:";

export type StoredPermissionProfiles =
  | { profiles: PermissionProfile[]; error: null }
  | { profiles: PermissionProfile[]; error: string };

export type DecimalAmount = {
  units: bigint;
  scale: number;
};

export function parseDecimalAmount(value: unknown): DecimalAmount | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 128 ||
    !/^\d+(?:\.\d+)?$/.test(value)
  ) {
    return null;
  }

  const [whole, fraction = ""] = value.split(".");
  return {
    units: BigInt(`${whole}${fraction}`),
    scale: fraction.length,
  };
}

function isWithinMaximumSpendingLimit(amount: DecimalAmount) {
  return (
    amount.units <= BigInt("1000000000") * BigInt(10) ** BigInt(amount.scale)
  );
}

function normalizeLegacyLimit(value: unknown): unknown {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  const numberText = String(value);
  const scientificMatch = /^(\d+)(?:\.(\d+))?e([+-]?\d+)$/i.exec(numberText);
  if (!scientificMatch) return numberText;

  const [, whole, fraction = "", exponentText] = scientificMatch;
  const digits = `${whole}${fraction}`;
  const decimalPosition = whole.length + Number(exponentText);
  if (decimalPosition <= 0) return `0.${"0".repeat(-decimalPosition)}${digits}`;
  if (decimalPosition >= digits.length) {
    return `${digits}${"0".repeat(decimalPosition - digits.length)}`;
  }
  return `${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`;
}

export function isPermissionProfile(value: unknown): value is PermissionProfile {
  if (!value || typeof value !== "object") return false;
  const profile = value as Record<string, unknown>;
  const spendingLimit = parseDecimalAmount(profile.spendingLimit);

  return (
    typeof profile.id === "string" &&
    profile.id.length > 0 &&
    typeof profile.name === "string" &&
    profile.name.trim().length > 0 &&
    profile.name.length <= 48 &&
    typeof profile.tokenTransfersAllowed === "boolean" &&
    typeof profile.tokenApprovalsAllowed === "boolean" &&
    typeof profile.contractInteractionsAllowed === "boolean" &&
    spendingLimit !== null &&
    spendingLimit.units > BigInt(0) &&
    isWithinMaximumSpendingLimit(spendingLimit) &&
    typeof profile.sessionDurationMinutes === "number" &&
    Number.isInteger(profile.sessionDurationMinutes) &&
    profile.sessionDurationMinutes >= 1 &&
    profile.sessionDurationMinutes <= 10_080 &&
    (profile.status === "active" ||
      profile.status === "restricted" ||
      profile.status === "revoked") &&
    typeof profile.updatedAt === "string" &&
    Number.isFinite(Date.parse(profile.updatedAt))
  );
}

export function permissionProfilesStorageKey(address: string) {
  return `${PERMISSION_PROFILE_STORAGE_PREFIX}${address.toLowerCase()}`;
}

export function readPermissionProfiles(rawValue: string | null): StoredPermissionProfiles {
  if (rawValue === null) return { profiles: [], error: null };

  try {
    const stored: unknown = JSON.parse(rawValue);
    if (
      !stored ||
      typeof stored !== "object" ||
      !("version" in stored) ||
      stored.version !== 1 ||
      !("profiles" in stored) ||
      !Array.isArray(stored.profiles) ||
      !stored.profiles
        .map((profile) => {
          if (!profile || typeof profile !== "object") return profile;
          const legacyProfile = profile as Record<string, unknown>;
          return {
            ...legacyProfile,
            spendingLimit: normalizeLegacyLimit(legacyProfile.spendingLimit),
          };
        })
        .every(isPermissionProfile)
    ) {
      return {
        profiles: [],
        error: "Saved profile data is invalid and was not loaded. Reset demo data or save a profile to replace it.",
      };
    }

    const profiles = stored.profiles.map((profile) => {
      const legacyProfile = profile as Record<string, unknown>;
      return {
        ...legacyProfile,
        spendingLimit: normalizeLegacyLimit(legacyProfile.spendingLimit),
      } as PermissionProfile;
    });
    return { profiles, error: null };
  } catch {
    return {
      profiles: [],
      error: "Saved profile data could not be read. Reset demo data or save a profile to replace it.",
    };
  }
}

export function serializePermissionProfiles(profiles: PermissionProfile[]) {
  return JSON.stringify({ version: 1, profiles });
}

export function createEmptyPermissionDraft(): PermissionDraft {
  return {
    name: "",
    tokenTransfersAllowed: false,
    tokenApprovalsAllowed: false,
    contractInteractionsAllowed: false,
    spendingLimit: "100",
    sessionDurationMinutes: "60",
    status: "restricted",
  };
}

export function validatePermissionDraft(
  draft: PermissionDraft,
): PermissionDraftErrors {
  const errors: PermissionDraftErrors = {};
  const spendingLimit = parseDecimalAmount(draft.spendingLimit);
  const sessionDuration = Number(draft.sessionDurationMinutes);

  if (!draft.name.trim()) {
    errors.name = "Enter a name for this profile.";
  } else if (draft.name.trim().length > 48) {
    errors.name = "Profile names must be 48 characters or fewer.";
  }

  if (
    spendingLimit === null ||
    spendingLimit.units <= BigInt(0) ||
    !isWithinMaximumSpendingLimit(spendingLimit)
  ) {
    errors.spendingLimit =
      "Enter a spending limit greater than 0 and no more than 1,000,000,000 demo units.";
  }

  if (
    !draft.sessionDurationMinutes.trim() ||
    !Number.isInteger(sessionDuration) ||
    sessionDuration < 1 ||
    sessionDuration > 10_080
  ) {
    errors.sessionDurationMinutes =
      "Enter a whole number from 1 to 10,080 minutes (up to 7 days).";
  }

  return errors;
}

export function draftFromProfile(profile: PermissionProfile): PermissionDraft {
  return {
    name: profile.name,
    tokenTransfersAllowed: profile.tokenTransfersAllowed,
    tokenApprovalsAllowed: profile.tokenApprovalsAllowed,
    contractInteractionsAllowed: profile.contractInteractionsAllowed,
    spendingLimit: profile.spendingLimit,
    sessionDurationMinutes: String(profile.sessionDurationMinutes),
    status: profile.status === "revoked" ? "restricted" : profile.status,
  };
}
