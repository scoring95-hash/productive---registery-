import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import {
  getLockCooldownState,
  isVaultEncryptionEnabled,
  MAX_FAILED_ATTEMPTS,
  recordFailedUnlockAttempt,
  resetLockAttempts,
  unlockAppVault,
  wipeAllLocalData,
} from '../utils/privacyCrypto';
import { ConfirmDialog } from './ConfirmDialog';

interface AppLockGateProps {
  appName: string;
  onUnlock: () => void;
  onWipeReset?: () => void;
}


function useBodyScrollLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [enabled]);
}

export function AppLockGate({ appName, onUnlock, onWipeReset }: AppLockGateProps) {
  useBodyScrollLock(true); // pr-body-lock
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [vaultEncrypted] = useState(() => isVaultEncryptionEnabled());
  const [cooldownSec, setCooldownSec] = useState<number>(() => {
    const { lockedUntil } = getLockCooldownState();
    return Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
  });
  const [wipeOpen, setWipeOpen] = useState(false);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = window.setInterval(() => {
      const { lockedUntil } = getLockCooldownState();
      const left = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setCooldownSec(left);
      if (left <= 0) setError(null);
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldownSec]);

  const initials =
    appName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'PR';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim() || checking || cooldownSec > 0) return;
    setChecking(true);
    setError(null);
    const res = await unlockAppVault(pin);
    setChecking(false);
    if (res.ok) {
      resetLockAttempts();
      setPin('');
      onUnlock();
    } else {
      const next = recordFailedUnlockAttempt();
      const left = Math.max(0, Math.ceil((next.lockedUntil - Date.now()) / 1000));
      if (left > 0) {
        setCooldownSec(left);
        setError(`Too many tries. Wait ${left}s before trying again.`);
      } else {
        const remaining = Math.max(1, MAX_FAILED_ATTEMPTS - next.attempts);
        setError(
          `${res.error || 'Incorrect passcode.'} ${remaining} attempt${remaining === 1 ? '' : 's'} before cooldown.`
        );
      }
      setPin('');
    }
  };

  const handleEmergencyWipe = async () => {
    setWipeOpen(false);
    await wipeAllLocalData();
    onWipeReset?.();
    onUnlock();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-canvas/95 px-4 py-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label="Workspace locked"
    >
      <div className="pr-panel my-auto w-full max-w-sm p-6 text-center space-y-6 sm:p-8">
        <div className="flex flex-col items-center gap-3">
          <div className="pr-monogram flex h-12 w-12 items-center justify-center rounded-2xl text-sm font-bold tracking-[0.06em]">
            {initials}
          </div>
          <div>
            <h1 className="pr-heading text-2xl font-semibold tracking-[-0.02em] text-ink">
              {appName}
            </h1>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-ink-muted">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{vaultEncrypted ? 'Encrypted & locked on this device' : 'Locked on this device'}</span>
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 text-left">
          <div>
            <label htmlFor="pr-unlock-pin" className="sr-only">
              Enter passcode
            </label>
            <input
              id="pr-unlock-pin"
              type="password"
              autoFocus={typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches}
              disabled={cooldownSec > 0}
              autoComplete="current-password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                if (error && cooldownSec <= 0) setError(null);
              }}
              placeholder={cooldownSec > 0 ? `Wait ${cooldownSec}s…` : 'Enter passcode'}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'pr-unlock-error' : undefined}
              className="pr-control w-full px-4 py-2.5 text-center text-sm tracking-[0.2em] text-ink placeholder:tracking-normal placeholder:text-ink-muted disabled:opacity-60"
            />
          </div>

          {error && (
            <p id="pr-unlock-error" role="alert" className="text-center text-xs font-medium text-alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!pin.trim() || checking || cooldownSec > 0}
            className="pr-pill w-full min-h-[40px] bg-primary px-4 py-2 text-xs font-semibold text-primary-ink shadow-xs transition-all hover:bg-primary-hover active:scale-[0.99] disabled:opacity-50 cursor-pointer"
          >
            {checking ? 'Checking…' : cooldownSec > 0 ? `Locked (${cooldownSec}s)` : 'Unlock'}
          </button>
        </form>

        <div className="space-y-2">
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Your passcode is checked strictly inside your browser. Nothing is ever sent to a server.
          </p>
          <button
            type="button"
            onClick={() => setWipeOpen(true)}
            className="text-[11px] font-medium text-ink-muted underline-offset-4 hover:text-alert hover:underline cursor-pointer"
          >
            Forgot passcode? Reset workspace
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={wipeOpen}
        title="Reset locked workspace?"
        description="Because your passcode never leaves this device, it cannot be recovered. Resetting removes your passcode and clears all local workspace data in this browser."
        confirmLabel="Erase & Reset"
        onConfirm={() => void handleEmergencyWipe()}
        onCancel={() => setWipeOpen(false)}
      />
    </div>
  );
}
