"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A remote photo or project icon drawn over its own fallback (initials or monogram). When the
 * image fails, also before hydration, it removes itself and the fallback underneath shows.
 *
 * A plain <img> on purpose: the images are 20 to 28px GitHub avatars and org icons (redirects to
 * avatars.githubusercontent.com), so next/image would add a server round trip and a host
 * allowlist for no gain at that size.
 */
export function FallbackImg({ src, size }: { src: string; size: number }) {
  const ref = useRef<HTMLImageElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const img = ref.current;
    // An error that fired before hydration left no handler to catch it.
    if (img && img.complete && img.currentSrc && img.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see the comment above
    <img
      ref={ref}
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
