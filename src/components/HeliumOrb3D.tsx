import React from 'react';

export type HeliumOrbSize = 'xs' | 'sm' | 'md' | 'lg';
export type HeliumOrbTone = 'ready' | 'warning' | 'offline' | 'local';

interface HeliumOrb3DProps {
  size?: HeliumOrbSize;
  tone?: HeliumOrbTone;
  paused?: boolean;
  className?: string;
  label?: string;
}

const SIZE_MAP: Record<HeliumOrbSize, string> = {
  xs: 'pr-orb-xs',
  sm: 'pr-orb-sm',
  md: 'pr-orb-md',
  lg: 'pr-orb-lg',
};

/**
 * Pure CSS 3D layered Personal Assistant Core orb.
 * Runs entirely on GPU compositor transforms (zero WebGL overhead) and adapts
 * cleanly to every light/dark palette, 3D depth mode, and reduced-motion setting.
 */
export function HeliumOrb3D({
  size = 'sm',
  tone = 'ready',
  paused = false,
  className = '',
  label,
}: HeliumOrb3DProps) {
  return (
    <span
      className={`pr-helium-orb ${SIZE_MAP[size]} pr-orb-tone-${tone} ${paused ? 'pr-orb-paused' : ''} ${className}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="pr-orb-ring pr-orb-ring-a" />
      <span className="pr-orb-ring pr-orb-ring-b" />
      <span className="pr-orb-ring pr-orb-ring-c" />
      <span className="pr-orb-core" />
      <span className="pr-orb-dot" />
    </span>
  );
}
