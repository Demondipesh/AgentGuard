"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import {
  permissionProfilesStorageKey,
  readPermissionProfiles,
  serializePermissionProfiles,
  type PermissionProfile,
} from "@/lib/permission-profile";

type ProfileSnapshot = {
  address: string;
  profiles: PermissionProfile[];
};

type StorageIssue = {
  address: string;
  message: string;
};

type PersistenceResult = { success: true } | { success: false; error: string };

export function usePersistentPermissionProfiles() {
  const { address, isConnected } = useAccount();
  const walletAddress =
    isConnected && address ? address.toLowerCase() : null;
  const [snapshot, setSnapshot] = useState<ProfileSnapshot | null>(null);
  const [storageIssue, setStorageIssue] = useState<StorageIssue | null>(null);

  useEffect(() => {
    if (!walletAddress) return;

    let active = true;
    const storageKey = permissionProfilesStorageKey(walletAddress);

    const loadProfiles = () => {
      try {
        const stored = readPermissionProfiles(window.localStorage.getItem(storageKey));
        if (!active) return;
        setSnapshot({ address: walletAddress, profiles: stored.profiles });
        setStorageIssue(
          stored.error ? { address: walletAddress, message: stored.error } : null,
        );
      } catch {
        if (!active) return;
        setSnapshot({ address: walletAddress, profiles: [] });
        setStorageIssue({
          address: walletAddress,
          message: "Browser storage is unavailable. Profiles cannot be loaded or saved in this browser session.",
        });
      }
    };

    loadProfiles();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) loadProfiles();
    };
    window.addEventListener("storage", handleStorage);

    return () => {
      active = false;
      window.removeEventListener("storage", handleStorage);
    };
  }, [walletAddress]);

  const isReady = Boolean(
    walletAddress && snapshot?.address === walletAddress,
  );
  const profiles = useMemo(
    () =>
      isReady && snapshot?.address === walletAddress
        ? snapshot.profiles
        : [],
    [isReady, snapshot, walletAddress],
  );
  const error =
    storageIssue?.address === walletAddress ? storageIssue.message : null;

  const saveProfiles = useCallback(
    (nextProfiles: PermissionProfile[]): PersistenceResult => {
      if (!walletAddress || snapshot?.address !== walletAddress) {
        return {
          success: false,
          error: "Connect a wallet and wait for its local profiles to load before saving.",
        };
      }

      try {
        window.localStorage.setItem(
          permissionProfilesStorageKey(walletAddress),
          serializePermissionProfiles(nextProfiles),
        );
        setSnapshot({ address: walletAddress, profiles: nextProfiles });
        setStorageIssue(null);
        return { success: true };
      } catch {
        const message =
          "Browser storage is unavailable or full. Your change was not saved.";
        setStorageIssue({ address: walletAddress, message });
        return { success: false, error: message };
      }
    },
    [snapshot, walletAddress],
  );

  const resetProfiles = useCallback((): PersistenceResult => {
    if (!walletAddress || snapshot?.address !== walletAddress) {
      return {
        success: false,
        error: "Connect a wallet and wait for its local profiles to load before resetting.",
      };
    }

    try {
      window.localStorage.removeItem(
        permissionProfilesStorageKey(walletAddress),
      );
      setSnapshot({ address: walletAddress, profiles: [] });
      setStorageIssue(null);
      return { success: true };
    } catch {
      const message = "Browser storage could not be reset. No data was changed.";
      setStorageIssue({ address: walletAddress, message });
      return { success: false, error: message };
    }
  }, [snapshot, walletAddress]);

  return {
    walletAddress,
    isConnected: Boolean(walletAddress),
    isReady,
    profiles,
    error,
    saveProfiles,
    resetProfiles,
  };
}
