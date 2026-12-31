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
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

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
      style={{ touchAction: 'pan-y', perspective: '900px' }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 22;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * -22;
        setTilt({ x: ny, y: nx });
      }}
      onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      className={`relative w-full aspect-square sm:aspect-[4/3] lg:aspect-[16/10] max-h-[550px] overflow-hidden rounded-2xl bg-royal-ink/5 border border-royal-border ${className}`.trim()}
    >
      {!ready && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-r from-royal-subtle via-white/60 to-royal-subtle"
        />
      )}

      {posterUrl && !onCanvasReady && (
        <img
          src={posterUrl}
          alt={alt}
          style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) scale(1.03)` }}
          className="w-full h-full object-cover block transition-transform duration-150 ease-out"
        />
      )}

      {!posterUrl && !onCanvasReady && (
        <div
          style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
          className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center transition-transform duration-150 ease-out bg-gradient-to-br from-amber-500/20 via-orange-600/20 to-black/30"
        >
          <div className="w-24 h-24 rounded-full bg-white/15 border border-white/25 backdrop-blur-md flex items-center justify-center text-5xl shadow-lg">
            🍿
          </div>
          <div className="text-lg font-extrabold text-white drop-shadow-xs">{alt}</div>
          <div className="text-xs text-white/75">Freshly prepared cinema concession</div>
        </div>
      )}

      <canvas
        ref={canvasRef}
        style={{ touchAction: 'pan-y' }}
        className={`w-full h-full block ${!onCanvasReady ? 'hidden' : ''}`}
      />

      {badgeText && (
        <span className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-royal-ink/80 px-3 py-1 text-xs font-semibold text-white backdrop-blur-xs">
          {badgeText}
        </span>
      )}
    </div>
  );
};
