import { Fragment, Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CaptionToggle from "./CaptionToggle.js";
import { cdnImageUrl } from "../../utils/api.js";
import { getImageMetadataClient } from "../../utils/verify.client.js";
import type { ImageMetadata } from "../../utils/verify-result.js";
const InfoPanel = lazy(() => import("./InfoPanel.js"));

function placeholderSvg(w: number, h: number): string {
  return `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E`;
}

declare global {
  interface Window {
    __imageMetadataBySrc?: Map<string, any>;
  }
}

type Image = {
  src: string;
  caption?: string;
  alt?: string;
  width?: number;
  height?: number;
  metadata?: ImageMetadata;
};

export default function Carousel({ images }: { images: Image[] }) {
  const [index, setIndex] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [userTookControl, setUserTookControl] = useState(false);
  // Controls and the info panel portal to document.body after mounting:
  // the carousel island lives inside .carousel-hero-fixed (position:fixed,
  // z-index 1), a stacking context that would trap them below the site
  // header (z-index 10) no matter what z-index they carried internally.
  // Mount-gating keeps server HTML and the first client render identical —
  // createPortal needs a real DOM node that doesn't exist during SSR.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Only the current slide's image is revealed on initial mount; the
  // rest show a tiny inline-SVG placeholder sized to the image's
  // natural dimensions. As the user scrolls (or autoplay advances),
  // LAZY_CHUNK-sized windows of images are revealed and the browser
  // starts fetching them. This keeps the homepage's `load` event
  // from waiting on 7+ ~2MB JPEGs from the CDN, which on a slow
  // connection made the homepage hang for 30+ seconds.
  const GREEDY_COUNT = 1;
  const LAZY_CHUNK = 7;

  const [revealed, setRevealed] = useState<boolean[]>(() => images.map((_, i) => i < GREEDY_COUNT));
  const trackRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const isAutoScrollingRef = useRef(false);
  const skipNextScrollRef = useRef(false);
  const programmaticNavUntilRef = useRef(0);
  const ioRef = useRef<IntersectionObserver | null>(null);
  const ioTickRef = useRef<number | null>(null);
  const requestedMetadataRef = useRef(new Set<string>());
  const [resolvedMetadataBySrc, setResolvedMetadataBySrc] = useState<Record<string, ImageMetadata | undefined>>(() => {
    const initial: Record<string, ImageMetadata | undefined> = {};
    images.forEach((img) => {
      if (img?.src && img.metadata) {
        initial[img.src] = img.metadata;
      }
    });
    return initial;
  });

  const [verifyStateBySrc, setVerifyStateBySrc] = useState<Record<string, 'pending' | 'error' | undefined>>({});

  // When the info panel opens, verify the current image against
  // c2pa.creds.im in the browser. Build-time metadata covers EXIF/IPTC
  // but carries no Content Credentials, so the client-side verify runs
  // even for images that already have build metadata — exactly once per
  // image per session (the embed also caches by URL). The fresh result
  // replaces the build metadata wholesale because it is a superset:
  // EXIF + IPTC + photography + credentials.
  useEffect(() => {
    const image = images[index];
    const src = image?.src;
    const existing = src ? resolvedMetadataBySrc[src] ?? image?.metadata : undefined;
    if (!showInfo || !src || existing?.credentials || verifyStateBySrc[src] === 'error' || requestedMetadataRef.current.has(src)) return;
    requestedMetadataRef.current.add(src);
    setVerifyStateBySrc((previous) => ({ ...previous, [src]: 'pending' }));
    // Deliberately no cancellation: autoplay advances the carousel every
    // few seconds, and a verify round-trip can take just as long — an
    // aborted fetch would never finish, and its result is worth caching
    // regardless of which slide is current when it lands.
    getImageMetadataClient(src).then((meta) => {
      if (!meta) {
        setVerifyStateBySrc((previous) => ({ ...previous, [src]: 'error' }));
        return;
      }
      setResolvedMetadataBySrc((previous) => ({ ...previous, [src]: meta }));
      setVerifyStateBySrc((previous) => {
        const next = { ...previous };
        delete next[src];
        return next;
      });
    }).finally(() => {
      requestedMetadataRef.current.delete(src);
    });
  }, [images, index, showInfo, resolvedMetadataBySrc, verifyStateBySrc]);

  // Publish a global lookup so the Lightbox (plain JS) can display the same metadata.
  useEffect(() => {
    const map = (window.__imageMetadataBySrc ||= new Map());
    images.forEach((img) => {
      const meta = resolvedMetadataBySrc[img.src] ?? img.metadata;
      if (!img?.src || !meta) return;
      map.set(img.src, meta);
      try {
        const path = new URL(img.src, window.location.origin).pathname;
        map.set(path, meta);
      } catch {
      }
    });
  }, [images, resolvedMetadataBySrc]);

  useEffect(() => {
    if (index >= images.length) setIndex(0);
  }, [images.length, index]);

  useEffect(() => {
    setRevealed(images.map((_, i) => i < GREEDY_COUNT));
  }, [images]);

  useEffect(() => {
    setRevealed((prev) => {
      if (index < 0 || index >= images.length) return prev;
      const chunkStart = Math.floor(index / LAZY_CHUNK) * LAZY_CHUNK;
      const chunkEnd = Math.min(chunkStart + LAZY_CHUNK, images.length);
      let changed = false;
      const next = prev.slice(0, images.length);
      while (next.length < images.length) next.push(false);
      for (let i = chunkStart; i < chunkEnd; i++) {
        if (!next[i]) {
          next[i] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [images.length, index]);

  useEffect(() => {
    slideRefs.current = slideRefs.current.slice(0, images.length);
  }, [images.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    ioRef.current?.disconnect();

    const updateIndexFromVisibility = () => {
      if (Date.now() < programmaticNavUntilRef.current) return;
      if (ioTickRef.current != null) return;
      ioTickRef.current = window.requestAnimationFrame(() => {
        ioTickRef.current = null;

        const leadingEdge = track.scrollLeft + track.clientWidth * 0.5;
        let bestIdx = 0;

        slideRefs.current.forEach((el, i) => {
          if (!el) return;
          const start = el.offsetLeft;
          const end = start + el.offsetWidth;
          if (leadingEdge >= start && leadingEdge < end) {
            bestIdx = i;
          }
        });

        if (bestIdx !== index) {
          skipNextScrollRef.current = true;
          setIndex(bestIdx);
        }
      });
    };

    const observer = new IntersectionObserver(
      () => updateIndexFromVisibility(),
      {
        root: track,
        threshold: [0, 0.01, 0.1, 0.25, 0.5, 0.75, 1],
      }
    );
    ioRef.current = observer;

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });

    updateIndexFromVisibility();

    const onResize = () => updateIndexFromVisibility();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      if (ioTickRef.current != null) {
        window.cancelAnimationFrame(ioTickRef.current);
        ioTickRef.current = null;
      }
      observer.disconnect();
    };
  }, [images.length, index]);

  // Resume autoplay when user scrolls back to curtain (scroll position near top)
  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY;
      const vh = window.innerHeight;
      
      // Curtain is visible when scroll is less than 80% of viewport height
      if (scrollY < vh * 0.8) {
        setUserTookControl(false);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Autoplay effect with smooth infinite loop. The open info panel pauses
  // the show while the visitor reads — the verified metadata is keyed to
  // the current image and must not swap under their eyes — but closing the
  // panel resumes it, because reading is not navigation. Manual navigation
  // (arrows, swipe) still takes lasting control via userTookControl.
  useEffect(() => {
    if (userTookControl || showInfo || images.length < 2) return;

    const timer = window.setTimeout(() => {
      setIndex((i) => {
        const nextIndex = (i + 1) % images.length;
        return nextIndex;
      });
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [userTookControl, showInfo, images.length, index]);

  // Click-outside dismisses the open info panel; closing flips showInfo,
  // which the autoplay effect above reads as permission to resume the
  // show. Two deliberate exclusions: the controls cluster (the arrows and
  // the i toggle are navigation, not dismissal) and the panel itself.
  // `click` rather than `pointerdown` so a swipe-drag across the carousel —
  // which never produces a click — doesn't dismiss the panel as a side
  // effect of navigating.
  useEffect(() => {
    if (!showInfo) return;
    const onClickOutside = (event: MouseEvent) => {
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('.carousel-info-panel')) return;
      if (target.closest('.carousel-controls')) return;
      setShowInfo(false);
    };
    document.addEventListener('click', onClickOutside);
    return () => document.removeEventListener('click', onClickOutside);
  }, [showInfo]);

  // Warm the next slide during idle so the 5s autoplay advance doesn't wait
  // on a fresh multi-MB fetch. The browser HTTP cache (and the worker's edge
  // cache) then serve the track's own <img> instantly when it scrolls in.
  useEffect(() => {
    if (images.length < 2) return;
    const next = images[(index + 1) % images.length];
    if (!next?.src) return;
    let cancelled = false;

    const preload = () => {
      if (cancelled) return;
      const el = new Image();
      el.decoding = "async";
      el.src = cdnImageUrl(next.src);
    };

    const hasIdle = typeof window.requestIdleCallback === "function";
    const handle = hasIdle
      ? window.requestIdleCallback(preload, { timeout: 2000 })
      : window.setTimeout(preload, 200);

    return () => {
      cancelled = true;
      if (hasIdle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [images, index]);

  // Scroll to current slide
  useEffect(() => {
    // Skip if this index change came from user drag (they're already at the right position)
    if (skipNextScrollRef.current) {
      skipNextScrollRef.current = false;
      return;
    }
    
    isAutoScrollingRef.current = true;
    const el = slideRefs.current[index];
    el?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
    
    // Reset flag after scroll animation completes
    const timer = setTimeout(() => {
      isAutoScrollingRef.current = false;
    }, 800);
    
    return () => clearTimeout(timer);
  }, [index]);

  // Detect user interaction: trackpad scroll, drag, touch swipe, or keyboard on the track
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    let lastScrollLeft = track.scrollLeft;

    // Detect horizontal scroll (trackpad two-finger swipe)
    const handleWheel = (e: WheelEvent) => {
      // If there's horizontal scroll intent, user is taking control
      if (Math.abs(e.deltaX) > 10) {
        setUserTookControl(true);
      }
    };

    // Detect touch interactions to stop auto-scroll (without interfering with natural scrolling)
    const handleTouchStart = (e: TouchEvent) => {
      // User started touching the carousel, stop auto-scroll
      setUserTookControl(true);
    };

    // Detect scroll changes on the track (catches all scroll methods including touch swipes)
    const handleScroll = () => {
      const currentScrollLeft = track.scrollLeft;
      const scrollDelta = Math.abs(currentScrollLeft - lastScrollLeft);
      
      // If scroll changed and we're not auto-scrolling, user did it
      if (scrollDelta > 5 && !isAutoScrollingRef.current) {
        setUserTookControl(true);
      }
      
      lastScrollLeft = currentScrollLeft;
    };

    // Detect keyboard navigation (arrow keys)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        setUserTookControl(true);
      }
    };

    track.addEventListener('wheel', handleWheel, { passive: true });
    track.addEventListener('scroll', handleScroll, { passive: true });
    track.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      track.removeEventListener('wheel', handleWheel);
      track.removeEventListener('scroll', handleScroll);
      track.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [images.length, index]);

  if (!images.length) return null;

  const currentImage = images[index];
  const metadata = currentImage ? resolvedMetadataBySrc[currentImage.src] ?? currentImage.metadata : undefined;

  const onPrev = () => {
    setUserTookControl(true);
    programmaticNavUntilRef.current = Date.now() + 900;
    const newIndex = (index - 1 + images.length) % images.length;
    setIndex(newIndex);
  };

  const onNext = () => {
    setUserTookControl(true);
    programmaticNavUntilRef.current = Date.now() + 900;
    const newIndex = (index + 1) % images.length;
    setIndex(newIndex);
  };

  const onToggleInfo = () => {
    setShowInfo((s) => !s);
  };

  return (
    <div className="carousel" aria-roledescription="carousel">
      <div className="carousel-track" ref={trackRef}>
        {images.map((img, i) => (
          <Fragment key={img.src}>
            <div
              className="carousel-slide"
              ref={(el) => {
                slideRefs.current[i] = el;
              }}
            >
              <img
                src={revealed[i] ? cdnImageUrl(img.src) : placeholderSvg(img.width || img.metadata?.width || 2560, img.height || img.metadata?.height || 1920)}
                alt={img.alt || img.caption || img.metadata?.iptc?.description || img.metadata?.photography?.description || ""}
                className="carousel-image"
                width={img.width || img.metadata?.width || undefined}
                height={img.height || img.metadata?.height || undefined}
                loading={i === index ? "eager" : "lazy"}
                fetchPriority={i === index ? "high" : "low"}
                decoding="async"
              />
            </div>
            {i < images.length - 1 && <div className="carousel-gap" aria-hidden="true" />}
          </Fragment>
        ))}
      </div>

      {mounted && createPortal(
        <div className="carousel-overlay-root">
          <div className="carousel-controls">
            <button type="button" aria-label="Previous image" onClick={onPrev}>
              <span className="carousel-glyph" aria-hidden="true">
                &lt;
              </span>
            </button>

            <CaptionToggle enabled={showInfo} onToggle={onToggleInfo} />

            <button type="button" aria-label="Next image" onClick={onNext}>
              <span className="carousel-glyph" aria-hidden="true">
                &gt;
              </span>
            </button>
          </div>

          {metadata && (
            <Suspense fallback={null}>
              {/*
               * Always mounted (when metadata is available) so the CSS
               * transition can play both directions: hidden →
               * translateX(100%) + opacity 0, visible → translateX(0)
               * + opacity 1. Unmounting on close would skip the slide-out
               * animation entirely; the `is-visible` class toggles
               * between states and the panel stays in the DOM.
               */}
              <InfoPanel
                metadata={metadata}
                imageSrc={currentImage.src}
                onClose={onToggleInfo}
                credentialsPending={!metadata.credentials && verifyStateBySrc[currentImage.src] !== 'error'}
                isVisible={showInfo}
              />
            </Suspense>
          )}
        </div>,
        document.body
      )}
      {showInfo && !metadata && <div className="debug-no-meta">Loading metadata…</div>}
    </div>
  );
}
