"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  Clock3,
  FileLock2,
  LockKeyhole,
  Plus,
  Play,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAccount } from "wagmi";
import { DashboardShell } from "@/components/dashboard-shell";
import { usePersistentPermissionProfiles } from "@/hooks/use-persistent-permission-profiles";
import {
  evaluatePermissionPolicy,
  type PermissionAction,
  type PolicyDecision,
} from "@/lib/policy-engine";
import {
  createEmptyPermissionDraft,
  draftFromProfile,
  parseDecimalAmount,
  validatePermissionDraft,
  type PermissionDraft,
  type PermissionDraftErrors,
  type PermissionProfile,
  type PermissionStatus,
} from "@/lib/permission-profile";

const permissionOptions = [
  {
    field: "tokenTransfersAllowed",
    title: "Token transfers",
    description: "Whether the profile allows token transfer actions.",
    icon: WalletCards,
  },
  {
    field: "tokenApprovalsAllowed",
    title: "Token approvals",
    description: "Whether the profile allows granting token allowances.",
    icon: Check,
  },
  {
    field: "contractInteractionsAllowed",
    title: "Smart contract interactions",
    description: "Whether the profile allows calling application contracts.",
    icon: FileLock2,
  },
] as const;

const statusLabels: Record<PermissionStatus, string> = {
  active: "Active",
  restricted: "Restricted",
  revoked: "Revoked",
};

function formatUpdatedAt(timestamp: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

function statusClass(status: PermissionStatus) {
  return `permission-profile-status permission-profile-status-${status}`;
}

function PermissionToggle({
  field,
  title,
  description,
  icon: Icon,
  checked,
  disabled,
  onChange,
}: {
  field: string;
  title: string;
  description: string;
  icon: LucideIcon;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const inputId = `permission-${field}`;
  const descriptionId = `${inputId}-description`;

  return (
    <div className="permission-setting-row">
      <span className="permission-setting-icon"><Icon size={16} strokeWidth={1.7} /></span>
      <div className="permission-setting-copy">
        <label htmlFor={inputId}>{title}</label>
        <p id={descriptionId}>{description}</p>
      </div>
      <label className="permission-switch">
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          aria-describedby={descriptionId}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="permission-switch-track" aria-hidden="true" />
        <span className="permission-switch-state">{checked ? "Allowed" : "Blocked"}</span>
      </label>
    </div>
  );
}

function PermissionManagerSession() {
  const {
    isConnected,
    isReady,
    profiles,
    error: storageError,
    saveProfiles,
    resetProfiles,
  } = usePersistentPermissionProfiles();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PermissionDraft>(createEmptyPermissionDraft);
  const [isEditing, setIsEditing] = useState(false);
  const [errors, setErrors] = useState<PermissionDraftErrors>({});
  const [revokeConfirmationOpen, setRevokeConfirmationOpen] = useState(false);
  const [resetConfirmationOpen, setResetConfirmationOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [simulatorProfileId, setSimulatorProfileId] = useState("");
  const [simulatorAction, setSimulatorAction] =
    useState<PermissionAction>("token-transfer");
  const [requestedAmount, setRequestedAmount] = useState("");
  const [previousSessionSpending, setPreviousSessionSpending] = useState("");
  const [simulatorErrors, setSimulatorErrors] = useState<{
    profile?: string;
    requestedAmount?: string;
    previousSessionSpending?: string;
  }>({});
  const [policyResult, setPolicyResult] = useState<PolicyDecision | null>(null);
  const revokeDialogRef = useRef<HTMLDialogElement>(null);
  const resetDialogRef = useRef<HTMLDialogElement>(null);

  const selectedProfile = profiles.find((profile) => profile.id === selectedId);
  const simulatorProfile = profiles.find(
    (profile) => profile.id === simulatorProfileId,
  );

  useEffect(() => {
    const dialog = revokeDialogRef.current;
    if (!dialog) return;

    if (revokeConfirmationOpen && !dialog.open) {
      dialog.showModal();
    } else if (!revokeConfirmationOpen && dialog.open) {
      dialog.close();
    }
  }, [revokeConfirmationOpen]);

  useEffect(() => {
    const dialog = resetDialogRef.current;
    if (!dialog) return;

    if (resetConfirmationOpen && !dialog.open) {
      dialog.showModal();
    } else if (!resetConfirmationOpen && dialog.open) {
      dialog.close();
    }
  }, [resetConfirmationOpen]);

  const updateDraft = <K extends keyof PermissionDraft>(
    key: K,
    value: PermissionDraft[K],
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const createProfile = () => {
    if (!isReady) return;
    setSelectedId(null);
    setDraft(createEmptyPermissionDraft());
    setErrors({});
    setNotice("");
    setIsEditing(true);
  };

  const editProfile = (profile: PermissionProfile) => {
    if (!isReady) return;
    setSelectedId(profile.id);
    setDraft(draftFromProfile(profile));
    setErrors({});
    setNotice("");
    setIsEditing(profile.status !== "revoked");
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isReady) return;
    const validationErrors = validatePermissionDraft(draft);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    const updatedAt = new Date().toISOString();
    setPolicyResult(null);
    const existing = selectedProfile;
    if (existing) {
      const updatedProfile: PermissionProfile = {
        ...existing,
        name: draft.name.trim(),
        tokenTransfersAllowed: draft.tokenTransfersAllowed,
        tokenApprovalsAllowed: draft.tokenApprovalsAllowed,
        contractInteractionsAllowed: draft.contractInteractionsAllowed,
        spendingLimit: draft.spendingLimit.trim(),
        sessionDurationMinutes: Number(draft.sessionDurationMinutes),
        status: draft.status,
        updatedAt,
      };
      const result = saveProfiles(
        profiles.map((profile) =>
          profile.id === updatedProfile.id ? updatedProfile : profile,
        ),
      );
      if (!result.success) {
        setNotice(result.error);
        return;
      }
      setNotice("Permission profile saved locally. No on-chain settings were changed.");
    } else {
      const newProfile: PermissionProfile = {
        id: crypto.randomUUID(),
        name: draft.name.trim(),
        tokenTransfersAllowed: draft.tokenTransfersAllowed,
        tokenApprovalsAllowed: draft.tokenApprovalsAllowed,
        contractInteractionsAllowed: draft.contractInteractionsAllowed,
        spendingLimit: draft.spendingLimit.trim(),
        sessionDurationMinutes: Number(draft.sessionDurationMinutes),
        status: draft.status,
        updatedAt,
      };
      const result = saveProfiles([...profiles, newProfile]);
      if (!result.success) {
        setNotice(result.error);
        return;
      }
      setSelectedId(newProfile.id);
      setNotice("Permission profile created locally. No on-chain settings were changed.");
    }
    setIsEditing(false);
  };

  const confirmRevoke = () => {
    if (!selectedProfile || !isReady) return;
    setPolicyResult(null);
    const updatedAt = new Date().toISOString();
    const result = saveProfiles(
      profiles.map((profile) =>
        profile.id === selectedProfile.id
          ? { ...profile, status: "revoked", updatedAt }
          : profile,
      ),
    );
    if (!result.success) {
      setNotice(result.error);
      setRevokeConfirmationOpen(false);
      return;
    }
    setDraft((current) => ({ ...current, status: "restricted" }));
    setIsEditing(false);
    setRevokeConfirmationOpen(false);
    setNotice("Demo profile marked revoked locally. This does not revoke on-chain permissions.");
  };

  const resetDemoData = () => {
    const result = resetProfiles();
    if (!result.success) {
      setNotice(result.error);
      setResetConfirmationOpen(false);
      return;
    }
    setSelectedId(null);
    setSimulatorProfileId("");
    setPolicyResult(null);
    setDraft(createEmptyPermissionDraft());
    setErrors({});
    setIsEditing(false);
    setResetConfirmationOpen(false);
    setNotice("Demo profiles for this wallet were removed from this browser.");
  };

  const evaluateAction = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: typeof simulatorErrors = {};

    if (!simulatorProfile) {
      nextErrors.profile = "Select a saved profile to evaluate this action.";
    }

    if (simulatorAction === "token-transfer") {
      const requested = parseDecimalAmount(requestedAmount);
      const previous = parseDecimalAmount(previousSessionSpending);

      if (!requested || requested.units <= BigInt(0)) {
        nextErrors.requestedAmount = "Enter a valid amount greater than zero.";
      }
      if (!previous) {
        nextErrors.previousSessionSpending =
          "Enter previous session spending as a non-negative decimal amount.";
      }
    }

    setSimulatorErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !simulatorProfile) {
      setPolicyResult(null);
      return;
    }

    setPolicyResult(
      evaluatePermissionPolicy(simulatorProfile, simulatorAction, {
        requestedAmount,
        previousSessionSpending,
      }),
    );
  };

  const clearSimulatorResult = () => {
    setPolicyResult(null);
    setSimulatorErrors({});
  };

  return (
    <DashboardShell>
      <main className="dashboard-content permissions-content">
        <div className="permissions-breadcrumb">
          <Link href="/dashboard"><ArrowLeft size={14} /> Back to overview</Link>
        </div>
        <div className="dashboard-welcome permissions-welcome">
          <div>
            <p className="dashboard-eyebrow">CONTROL CENTER <span>/</span> PERMISSIONS</p>
            <h1>Permission profiles.</h1>
            <p className="welcome-subtitle">
              Configure a local profile and review its access boundaries.
            </p>
          </div>
          <span className="permissions-demo-banner">
            <AlertTriangle size={14} />
            DEMO / NOT ON-CHAIN ENFORCED
          </span>
        </div>

        <div className="permissions-safety-callout" role="note">
          <Shield size={16} />
          <p>
            Profiles are saved in this browser&apos;s localStorage under the
            connected wallet address. Browser storage is not secure blockchain
            enforcement; settings do not block transactions or interact with
            your wallet.
          </p>
        </div>

        {notice && <p className="permission-save-notice" role="status">{notice}</p>}
        {storageError && <p className="permission-storage-error" role="alert">{storageError}</p>}

        {!isConnected ? (
          <section className="dashboard-card permission-account-gate" aria-live="polite">
            <span><WalletCards size={21} /></span>
            <h2>Connect a wallet to view profiles</h2>
            <p>
              Permission profiles are separated by wallet address. Connect the
              wallet that owns these local profiles; no signatures or
              transactions are requested.
            </p>
          </section>
        ) : !isReady ? (
          <section className="dashboard-card permission-account-gate" aria-live="polite">
            <span><RotateCcw size={19} className="verification-spinner" /></span>
            <h2>Loading this wallet&apos;s profiles</h2>
            <p>Reading this address&apos;s local demo data from this browser.</p>
          </section>
        ) : (
        <>
        <div className="permission-workspace">
          <section className="dashboard-card profile-list-card" aria-labelledby="profiles-title">
            <div className="dashboard-card-top">
              <div className="dashboard-card-heading">
                <div className="dashboard-card-heading-icon"><LockKeyhole size={17} /></div>
                <div>
                  <p className="dashboard-card-eyebrow">Local profiles</p>
                  <h2 id="profiles-title">Your profiles</h2>
                </div>
              </div>
              <div className="permission-profile-actions">
                <button
                  type="button"
                  className="permission-reset-button"
                  onClick={() => setResetConfirmationOpen(true)}
                >
                  <RotateCcw size={12} /> Reset
                </button>
                <button
                  type="button"
                  className="permission-new-button"
                  onClick={createProfile}
                >
                  <Plus size={14} /> New
                </button>
              </div>
            </div>
            {profiles.length === 0 ? (
              <div className="permission-empty-state">
                <span><LockKeyhole size={19} /></span>
                <h3>No profiles yet</h3>
                <p>Create a demo profile to configure illustrative permissions.</p>
                <button type="button" className="permission-empty-action" onClick={createProfile}>
                  Create a profile <Plus size={14} />
                </button>
              </div>
            ) : (
              <ul className="permission-profile-list">
                {profiles.map((profile) => (
                  <li key={profile.id}>
                    <button
                      type="button"
                      className={`permission-profile-item${profile.id === selectedId ? " permission-profile-item-selected" : ""}`}
                      aria-pressed={profile.id === selectedId}
                      onClick={() => editProfile(profile)}
                    >
                      <span className="permission-profile-item-icon"><LockKeyhole size={15} /></span>
                      <span className="permission-profile-item-copy">
                        <strong>{profile.name}</strong>
                        <small>{profile.sessionDurationMinutes} minute session</small>
                      </span>
                      <span className={statusClass(profile.status)}>{statusLabels[profile.status]}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="permission-local-note">
              <ShieldCheck size={13} /> Local to this browser and wallet.
            </p>
          </section>

          <section className="dashboard-card permission-editor-card" aria-labelledby="permission-editor-title">
            <div className="dashboard-card-top">
              <div className="dashboard-card-heading">
                <div className="dashboard-card-heading-icon"><Shield size={17} /></div>
                <div>
                  <p className="dashboard-card-eyebrow">Profile settings</p>
                  <h2 id="permission-editor-title">
                    {isEditing
                      ? selectedProfile ? "Edit profile" : "Create profile"
                      : selectedProfile?.name ?? "Permission profile"}
                  </h2>
                </div>
              </div>
              {selectedProfile && selectedProfile.status !== "revoked" && !isEditing && (
                <button
                  type="button"
                  className="permission-edit-button"
                  onClick={() => editProfile(selectedProfile)}
                >
                  Edit profile
                </button>
              )}
            </div>

            {!isEditing && !selectedProfile ? (
              <div className="permission-editor-empty">
                <p>Select a profile or create one to edit its local settings.</p>
              </div>
            ) : (
              <form className="permission-form" onSubmit={saveProfile} noValidate>
                <fieldset disabled={!isEditing || selectedProfile?.status === "revoked"}>
                  <label className="permission-field-label" htmlFor="profile-name">Profile name</label>
                  <input
                    className="permission-text-input"
                    id="profile-name"
                    name="profileName"
                    type="text"
                    maxLength={48}
                    value={draft.name}
                    aria-invalid={Boolean(errors.name)}
                    aria-describedby={errors.name ? "profile-name-error" : "profile-name-help"}
                    onChange={(event) => updateDraft("name", event.target.value)}
                  />
                  {errors.name ? (
                    <span className="permission-field-error" id="profile-name-error">{errors.name}</span>
                  ) : (
                    <span className="permission-field-help" id="profile-name-help">A local label to help you recognize this profile.</span>
                  )}

                  <div className="permission-form-divider" />
                  <div className="permission-subheading">
                    <div>
                      <h3>Action permissions</h3>
                      <p>Illustrative allow/blocked choices. They do not control real transactions.</p>
                    </div>
                    <span className="sample-label">DEMO ONLY</span>
                  </div>
                  <div className="permission-settings-list">
                    {permissionOptions.map(({ field, title, description, icon }) => (
                      <PermissionToggle
                        key={field}
                        field={field}
                        title={title}
                        description={description}
                        icon={icon}
                        checked={draft[field]}
                        disabled={!isEditing || selectedProfile?.status === "revoked"}
                        onChange={(checked) => updateDraft(field, checked)}
                      />
                    ))}
                  </div>

                  <div className="permission-form-divider" />
                  <div className="permission-subheading">
                    <div>
                      <h3>Profile limits</h3>
                      <p>Values are examples for the demo profile, not contract limits.</p>
                    </div>
                  </div>
                  <div className="permission-limits-grid">
                    <div className="permission-field">
                      <label className="permission-field-label" htmlFor="spending-limit">Maximum spending limit</label>
                      <div className="permission-input-with-unit">
                        <input
                          className="permission-text-input"
                          id="spending-limit"
                          name="spendingLimit"
                          type="number"
                          min="0.01"
                          max="1000000000"
                          step="0.01"
                          inputMode="decimal"
                          value={draft.spendingLimit}
                          aria-invalid={Boolean(errors.spendingLimit)}
                          aria-describedby={errors.spendingLimit ? "spending-limit-error" : "spending-limit-help"}
                          onChange={(event) => updateDraft("spendingLimit", event.target.value)}
                        />
                        <span>DEMO UNITS</span>
                      </div>
                      {errors.spendingLimit ? (
                        <span className="permission-field-error" id="spending-limit-error">{errors.spendingLimit}</span>
                      ) : (
                        <span className="permission-field-help" id="spending-limit-help">Must be greater than 0.</span>
                      )}
                    </div>
                    <div className="permission-field">
                      <label className="permission-field-label" htmlFor="session-duration">Session duration</label>
                      <div className="permission-input-with-unit">
                        <input
                          className="permission-text-input"
                          id="session-duration"
                          name="sessionDurationMinutes"
                          type="number"
                          min="1"
                          max="10080"
                          step="1"
                          inputMode="numeric"
                          value={draft.sessionDurationMinutes}
                          aria-invalid={Boolean(errors.sessionDurationMinutes)}
                          aria-describedby={errors.sessionDurationMinutes ? "session-duration-error" : "session-duration-help"}
                          onChange={(event) => updateDraft("sessionDurationMinutes", event.target.value)}
                        />
                        <span>MINUTES</span>
                      </div>
                      {errors.sessionDurationMinutes ? (
                        <span className="permission-field-error" id="session-duration-error">{errors.sessionDurationMinutes}</span>
                      ) : (
                        <span className="permission-field-help" id="session-duration-help">1 to 10,080 minutes (7 days maximum).</span>
                      )}
                    </div>
                  </div>

                  <div className="permission-form-divider" />
                  <div className="permission-master-status">
                    <div>
                      <label className="permission-field-label" htmlFor="permission-status">Master permission status</label>
                      <span className="permission-field-help">Status describes this local profile only.</span>
                    </div>
                    {selectedProfile?.status === "revoked" ? (
                      <span className={statusClass("revoked")}>Revoked</span>
                    ) : (
                      <select
                        id="permission-status"
                        className="permission-status-select"
                        value={draft.status}
                        onChange={(event) => updateDraft("status", event.target.value as PermissionDraft["status"])}
                      >
                        <option value="active">Active</option>
                        <option value="restricted">Restricted</option>
                      </select>
                    )}
                  </div>
                  {selectedProfile && (
                    <div className="permission-updated-row">
                      <Clock3 size={13} />
                      <span>Last updated {formatUpdatedAt(selectedProfile.updatedAt)}</span>
                    </div>
                  )}
                  {errors.name || errors.spendingLimit || errors.sessionDurationMinutes ? (
                    <p className="permission-validation-summary" role="alert">
                      Review the highlighted fields before saving.
                    </p>
                  ) : null}
                </fieldset>

                {isEditing && selectedProfile?.status !== "revoked" && (
                  <div className="permission-form-actions">
                    <button className="permission-save-button" type="submit">
                      <Save size={14} /> Save changes
                    </button>
                    {selectedProfile && (
                      <button
                        className="permission-revoke-button"
                        type="button"
                        onClick={() => setRevokeConfirmationOpen(true)}
                      >
                        <Ban size={14} /> Revoke permissions
                      </button>
                    )}
                  </div>
                )}
              </form>
            )}
            {selectedProfile?.status === "revoked" && (
              <div className="permission-revoked-notice" role="status">
                <Ban size={15} />
                <p>This profile is marked revoked in local demo state. No on-chain permission was revoked.</p>
              </div>
            )}
          </section>
        </div>
        <section
          className="dashboard-card policy-simulator-card"
          aria-labelledby="policy-simulator-title"
        >
          <div className="dashboard-card-top">
            <div className="dashboard-card-heading">
              <div className="dashboard-card-heading-icon"><Play size={16} /></div>
              <div>
                <p className="dashboard-card-eyebrow">Policy engine</p>
                <h2 id="policy-simulator-title">Policy simulator</h2>
              </div>
            </div>
            <span className="policy-simulator-demo-label">DEMO / OFF-CHAIN SIMULATION</span>
          </div>
          <p className="policy-simulator-description">
            Evaluate a hypothetical action against one of this wallet&apos;s saved profiles.
            No wallet or blockchain requests are made.
          </p>
          {profiles.length === 0 ? (
            <div className="policy-simulator-empty">
              No saved profiles are available to evaluate. Create a demo profile above to begin.
            </div>
          ) : (
            <form className="policy-simulator-form" onSubmit={evaluateAction} noValidate>
              <div className="policy-simulator-fields">
                <div className="policy-simulator-field">
                  <label htmlFor="simulator-profile">Permission profile</label>
                  <select
                    id="simulator-profile"
                    className="permission-status-select"
                    value={simulatorProfileId}
                    aria-invalid={Boolean(simulatorErrors.profile)}
                    aria-describedby={simulatorErrors.profile ? "simulator-profile-error" : undefined}
                    onChange={(event) => {
                      setSimulatorProfileId(event.target.value);
                      clearSimulatorResult();
                    }}
                  >
                    <option value="">Select a saved profile</option>
                    {profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name} ({statusLabels[profile.status]})
                      </option>
                    ))}
                  </select>
                  {simulatorErrors.profile && (
                    <span className="permission-field-error" id="simulator-profile-error">
                      {simulatorErrors.profile}
                    </span>
                  )}
                </div>
                <div className="policy-simulator-field">
                  <label htmlFor="simulator-action">Action to evaluate</label>
                  <select
                    id="simulator-action"
                    className="permission-status-select"
                    value={simulatorAction}
                    onChange={(event) => {
                      setSimulatorAction(event.target.value as PermissionAction);
                      clearSimulatorResult();
                    }}
                  >
                    <option value="token-transfer">Token transfer</option>
                    <option value="token-approval">Token approval</option>
                    <option value="smart-contract-interaction">Smart contract interaction</option>
                  </select>
                </div>
                {simulatorAction === "token-transfer" && (
                  <>
                    <div className="policy-simulator-field">
                      <label htmlFor="simulator-requested-amount">Requested amount</label>
                      <input
                        id="simulator-requested-amount"
                        className="permission-text-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="e.g. 2.50"
                        value={requestedAmount}
                        aria-invalid={Boolean(simulatorErrors.requestedAmount)}
                        aria-describedby={simulatorErrors.requestedAmount ? "simulator-requested-error" : undefined}
                        onChange={(event) => {
                          setRequestedAmount(event.target.value);
                          clearSimulatorResult();
                        }}
                      />
                      {simulatorErrors.requestedAmount && (
                        <span className="permission-field-error" id="simulator-requested-error">
                          {simulatorErrors.requestedAmount}
                        </span>
                      )}
                    </div>
                    <div className="policy-simulator-field">
                      <label htmlFor="simulator-previous-spending">Previous session spending</label>
                      <input
                        id="simulator-previous-spending"
                        className="permission-text-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="e.g. 7.50"
                        value={previousSessionSpending}
                        aria-invalid={Boolean(simulatorErrors.previousSessionSpending)}
                        aria-describedby={simulatorErrors.previousSessionSpending ? "simulator-previous-error" : "simulator-previous-help"}
                        onChange={(event) => {
                          setPreviousSessionSpending(event.target.value);
                          clearSimulatorResult();
                        }}
                      />
                      {simulatorErrors.previousSessionSpending ? (
                        <span className="permission-field-error" id="simulator-previous-error">
                          {simulatorErrors.previousSessionSpending}
                        </span>
                      ) : (
                        <span className="permission-field-help" id="simulator-previous-help">
                          Enter 0 if no amount has been spent in this session.
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
              <button className="permission-save-button policy-simulator-submit" type="submit">
                <Play size={13} /> Evaluate action
              </button>
            </form>
          )}
          {policyResult && (
            <div
              className={`policy-simulator-result policy-simulator-result-${policyResult.status.toLowerCase().replace(/_/g, "-")}`}
              role="status"
              aria-live="polite"
            >
              <strong>{policyResult.status}</strong>
              <p>{policyResult.reason}</p>
            </div>
          )}
        </section>
        </>
        )}

        <p className="dashboard-disclaimer permission-page-disclaimer">
          Agent ID verification remains separate. These local profiles do not grant, restrict, or revoke blockchain permissions.
        </p>
      </main>

      <dialog
        ref={revokeDialogRef}
        className="permission-confirm-dialog"
        aria-labelledby="revoke-dialog-title"
        aria-describedby="revoke-dialog-description"
        onCancel={(event) => {
          event.preventDefault();
          setRevokeConfirmationOpen(false);
        }}
        onClose={() => setRevokeConfirmationOpen(false)}
      >
        <div className="permission-dialog-icon"><AlertTriangle size={20} /></div>
        <p className="dashboard-card-eyebrow">DEMO ACTION</p>
        <h2 id="revoke-dialog-title">Revoke this profile?</h2>
        <p id="revoke-dialog-description">
          This marks <strong>{selectedProfile?.name}</strong> as revoked in local
          demo state only. It will not revoke any on-chain permission.
        </p>
        <div className="permission-dialog-actions">
          <button
            type="button"
            className="permission-cancel-button"
            autoFocus
            onClick={() => setRevokeConfirmationOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="permission-confirm-revoke-button"
            onClick={confirmRevoke}
          >
            <Ban size={14} /> Revoke demo profile
          </button>
        </div>
      </dialog>

      <dialog
        ref={resetDialogRef}
        className="permission-confirm-dialog"
        aria-labelledby="reset-dialog-title"
        aria-describedby="reset-dialog-description"
        onCancel={(event) => {
          event.preventDefault();
          setResetConfirmationOpen(false);
        }}
        onClose={() => setResetConfirmationOpen(false)}
      >
        <div className="permission-dialog-icon"><AlertTriangle size={20} /></div>
        <p className="dashboard-card-eyebrow">RESET DEMO DATA</p>
        <h2 id="reset-dialog-title">Remove this wallet&apos;s profiles?</h2>
        <p id="reset-dialog-description">
          This permanently removes the permission profiles saved in this
          browser for the currently connected wallet. It does not affect any
          on-chain permissions or other wallet&apos;s local profiles.
        </p>
        <div className="permission-dialog-actions">
          <button
            type="button"
            className="permission-cancel-button"
            autoFocus
            onClick={() => setResetConfirmationOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="permission-confirm-revoke-button"
            onClick={resetDemoData}
          >
            <RotateCcw size={14} /> Reset local profiles
          </button>
        </div>
      </dialog>
    </DashboardShell>
  );
}

export function PermissionManager() {
  const { address, isConnected } = useAccount();
  const ownerKey = isConnected && address ? address.toLowerCase() : "disconnected";

  return <PermissionManagerSession key={ownerKey} />;
}
