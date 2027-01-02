/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/**
 * Small scroll-feel layer for the app shell:
 * - a quiet progress line so long pages feel responsive while scrolling
 * - gentle one-time reveal for panels/cards entering from below the fold
 * - a back-to-top affordance after deep scrolling
 *
 * It deliberately avoids hijacking wheel/touch scrolling. Native momentum
 * stays native; this only adds feedback around it.
 */
export function ScrollFreshness() {
  const progressRef = useRef<HTMLDivElement>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const showBackToTopRef = useRef(false);

  useEffect(() => {
    let frame = 0;

    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(1, window.scrollY / maxScroll) : 0;

      if (progressRef.current) {
        progressRef.current.style.transform = `scaleX(${progress})`;
        progressRef.current.style.opacity = progress > 0.002 ? '1' : '0';
      }
      doc.dataset.scrolled = window.scrollY > 8 ? 'true' : 'false';
      const shouldShowBackToTop = window.scrollY > 720;
      if (shouldShowBackToTop !== showBackToTopRef.current) {
        showBackToTopRef.current = shouldShowBackToTop;
        setShowBackToTop(shouldShowBackToTop);
      }
    };

    const requestUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate, { passive: true });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', requestUpdate);
      window.removeEventListener('resize', requestUpdate);
      delete document.documentElement.dataset.scrolled;
    };
  }, []);

  useEffect(() => {
    const main = document.getElementById('main-content');
    if (!main || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const revealTimers = new Set<number>();
    const observed = new WeakSet<Element>();

    const reveal = (element: Element) => {
      element.classList.add('pr-scroll-visible');
      const timer = window.setTimeout(() => {
        element.classList.remove('pr-scroll-reveal', 'pr-scroll-visible');
        revealTimers.delete(timer);
      }, 680);
      revealTimers.add(timer);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          reveal(entry.target);
        }
      },
      { rootMargin: '0px 0px -7% 0px', threshold: 0.04 }
    );

    const register = (root: ParentNode) => {
      const candidates = new Set<Element>();
      // querySelectorAll does not include the root itself, but React often
      // inserts a panel/card as the added root node.
      if (root instanceof Element && root.matches('.pr-panel, .pr-card')) {
        candidates.add(root);
      }
      root
        .querySelectorAll('.pr-panel, .pr-card')
        .forEach((element) => candidates.add(element));

      candidates.forEach((element) => {
        if (observed.has(element)) return;
        // Avoid double-animating nested panels/cards.
        if (element.parentElement?.closest('.pr-panel, .pr-card')) return;
        observed.add(element);

        const rect = element.getBoundingClientRect();
        // Only pre-hide content still below the fold. Content already above
        // the viewport (for example after an anchor jump) must stay visible.
        if (rect.top > window.innerHeight * 0.94) {
          element.classList.add('pr-scroll-reveal');
          observer.observe(element);
        }
      });
    };

    register(main);

    // Streaming AI text and timers can mutate the tree many times per
    // second. Batch registration into one animation frame so reveal setup
    // does not repeatedly force layout during scrolling.
    const pendingRoots = new Set<Element>();
    let registerFrame = 0;
    const flushPendingRoots = () => {
      registerFrame = 0;
      pendingRoots.forEach((root) => register(root));
      pendingRoots.clear();
    };
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) pendingRoots.add(node);
        });
      }
      if (pendingRoots.size > 0 && !registerFrame) {
        registerFrame = window.requestAnimationFrame(flushPendingRoots);
      }
    });
    mutations.observe(main, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
      if (registerFrame) window.cancelAnimationFrame(registerFrame);
      pendingRoots.clear();
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      main
        .querySelectorAll('.pr-scroll-reveal, .pr-scroll-visible')
        .forEach((element) =>
          element.classList.remove('pr-scroll-reveal', 'pr-scroll-visible')
        );
    };
  }, []);

  const scrollToTop = () => {
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    window.scrollTo({ top: 0, left: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <>
      <div aria-hidden="true" className="pr-scroll-progress-track">
        <div ref={progressRef} className="pr-scroll-progress" />
      </div>
      <button
        type="button"
        aria-label="Back to top"
        title="Back to top"
        onClick={scrollToTop}
        className={`pr-back-to-top ${showBackToTop ? 'pr-back-to-top-visible' : ''}`}
        tabIndex={showBackToTop ? 0 : -1}
        aria-hidden={!showBackToTop}
      >
        <ArrowUp className="h-4 w-4" aria-hidden="true" />
      </button>
    </>
  );
}
