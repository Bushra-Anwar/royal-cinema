import React, { useEffect, useRef, useState } from 'react';

export interface Product3DViewerProps {
  onCanvasReady?: (canvas: HTMLCanvasElement, container: HTMLDivElement) => (() => void) | void;
  posterUrl?: string;
  alt?: string;
  badgeText?: string;
  className?: string;
}

export const Product3DViewer: React.FC<Product3DViewerProps> = ({
  onCanvasReady,
  posterUrl,
  alt = '3D Product Preview',
  badgeText = '360° Interactive 3D',
  className = ''
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncCanvasSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = container.clientWidth || 320;
      const height = container.clientHeight || 320;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    syncCanvasSize();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(syncCanvasSize) : null;
    ro?.observe(container);
    window.addEventListener('resize', syncCanvasSize);

    let cleanupScene: (() => void) | void;
    if (onCanvasReady) {
      cleanupScene = onCanvasReady(canvas, container);
    }
    setReady(true);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncCanvasSize);
      if (typeof cleanupScene === 'function') cleanupScene();
    };
  }, [onCanvasReady]);

  return (
    <div
      ref={containerRef}
      style={{ touchAction: 'pan-y' }}
      className={`relative w-full aspect-square sm:aspect-[4/3] lg:aspect-[16/10] max-h-[550px] overflow-hidden rounded-2xl bg-royal-ink/5 border border-royal-border ${className}`.trim()}
    >
      {!ready && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-r from-royal-subtle via-white/60 to-royal-subtle"
        />
      )}

      {posterUrl && !onCanvasReady && (
        <img src={posterUrl} alt={alt} className="w-full h-full object-cover block" />
      )}

      <canvas
        ref={canvasRef}
        style={{ touchAction: 'pan-y' }}
        className={`w-full h-full block ${posterUrl && !onCanvasReady ? 'hidden' : ''}`}
      />

      {badgeText && (
        <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-royal-ink/80 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs">
          {badgeText}
        </span>
      )}
    </div>
  );
};
