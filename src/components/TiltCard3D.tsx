import React, { useCallback, useRef } from 'react';

interface TiltCard3DProps extends React.HTMLAttributes<HTMLDivElement> {
  maxTilt?: number;
  glare?: boolean;
  children: React.ReactNode;
}

/**
 * Lightweight pointer-reactive CSS 3D perspective card.
 * Updates CSS custom properties via requestAnimationFrame on fine pointers only,
 * and gracefully stays flat on touch devices, flat depth mode, or reduced motion.
 */
export function TiltCard3D({
  maxTilt = 5,
  glare = true,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  ...rest
}: TiltCard3DProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const handleMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerMove?.(e);
      if (e.pointerType !== 'mouse') return;
      const el = elRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rx = (0.5 - py) * maxTilt * 2;
      const ry = (px - 0.5) * maxTilt * 2;

      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        el.style.setProperty('--tilt-rx', `${rx.toFixed(2)}deg`);
        el.style.setProperty('--tilt-ry', `${ry.toFixed(2)}deg`);
        el.style.setProperty('--glare-x', `${(px * 100).toFixed(1)}%`);
        el.style.setProperty('--glare-y', `${(py * 100).toFixed(1)}%`);
        el.dataset.tilting = 'true';
      });
    },
    [maxTilt, onPointerMove]
  );

  const handleLeave = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      onPointerLeave?.(e);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      const el = elRef.current;
      if (!el) return;
      el.style.setProperty('--tilt-rx', '0deg');
      el.style.setProperty('--tilt-ry', '0deg');
      el.dataset.tilting = 'false';
    },
    [onPointerLeave]
  );

  return (
    <div
      ref={elRef}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      data-tilting="false"
      className={`pr-tilt-3d ${glare ? 'pr-tilt-glare' : ''} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
