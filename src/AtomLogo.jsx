import React from "react";

/**
 * The mark. Three electron shells orbiting a glowing nucleus.
 *
 * Motion is pure SVG/CSS — no sprite frames, no canvas, no JS loop — so it
 * costs almost nothing and stays crisp at any size. The haze is a blurred
 * duplicate of each orbit rotating slightly slower, which reads as a trail
 * without needing per-frame drawing.
 *
 * Respects prefers-reduced-motion: the glow stays, the spin stops.
 */
export default function AtomLogo({ size = 28, animated = true, className, style }) {
  const id = React.useId().replace(/:/g, "");
  const dur = 6;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      style={style}
      aria-hidden="true"
      role="presentation"
    >
      <defs>
        {/* Nucleus glow — bright core falling off to nothing. */}
        <radialGradient id={`core-${id}`}>
          <stop offset="0%" stopColor="#FFE9DD" stopOpacity="1" />
          <stop offset="35%" stopColor="var(--primary)" stopOpacity="1" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </radialGradient>

        {/* Ambient bloom around the whole mark. */}
        <radialGradient id={`bloom-${id}`}>
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
          <stop offset="70%" stopColor="var(--primary)" stopOpacity="0.05" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </radialGradient>

        {/* Tail gradient: white-hot at the head, burning out behind it. */}
        <linearGradient id={`flame-${id}`} x1="100%" y1="0%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#FFF6EE" stopOpacity="1" />
          <stop offset="25%" stopColor="#FFC48A" stopOpacity="0.9" />
          <stop offset="60%" stopColor="var(--primary)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>

        <filter id={`haze-${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
        <filter id={`soft-${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.9" />
        </filter>

        <style>{`
          @keyframes ${id}-spinA { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
          @keyframes ${id}-spinB { from { transform: rotate(60deg) } to { transform: rotate(420deg) } }
          @keyframes ${id}-spinC { from { transform: rotate(120deg) } to { transform: rotate(-240deg) } }
          @keyframes ${id}-pulse {
            0%, 100% { opacity: .9;  transform: scale(1) }
            50%      { opacity: 1;   transform: scale(1.06) }
          }
          @keyframes ${id}-axis { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
          .${id}-o { transform-origin: 50px 50px; }
          .${id}-core { transform-origin: 50px 50px; }
          ${animated ? `
            .${id}-a { animation: ${id}-spinA ${dur}s linear infinite; }
            .${id}-b { animation: ${id}-spinB ${dur * 1.35}s linear infinite; }
            .${id}-c { animation: ${id}-spinC ${dur * 1.7}s linear infinite; }
            .${id}-core { animation: ${id}-pulse 3.4s ease-in-out infinite; }
            .${id}-spin { animation: ${id}-axis 4.5s linear infinite; }
          ` : ""}
          @media (prefers-reduced-motion: reduce) {
            .${id}-a, .${id}-b, .${id}-c, .${id}-core, .${id}-spin { animation: none !important; }
          }
        `}</style>
      </defs>

      <circle cx="50" cy="50" r="49" fill={`url(#bloom-${id})`} />

      {/* Three fixed orbital planes. The rings do NOT move — only the comets
          travel around them, which is what reads as orbiting rather than the
          whole assembly tumbling. */}
      <g opacity="0.4">
        <ellipse cx="50" cy="50" rx="38" ry="14" fill="none" stroke="var(--primary)" strokeWidth="1.6" />
        <ellipse cx="50" cy="50" rx="38" ry="14" fill="none" stroke="var(--primary)" strokeWidth="1.6"
          transform="rotate(60 50 50)" />
        <ellipse cx="50" cy="50" rx="38" ry="14" fill="none" stroke="var(--primary)" strokeWidth="1.6"
          transform="rotate(-60 50 50)" />
      </g>

      {/* A comet per plane: a tapering flame tail with a white-hot head.
          Each rides its own ring via rotation about the centre. */}
      {[
        { cls: `${id}-a`, tilt: 0 },
        { cls: `${id}-b`, tilt: 60 },
        { cls: `${id}-c`, tilt: -60 },
      ].map((orbit, i) => (
        <g key={i} transform={`rotate(${orbit.tilt} 50 50)`}>
          <g className={`${id}-o ${orbit.cls}`}>
            {/* tail: blurred arc fading back from the head */}
            <path
              d="M 88 50 A 38 14 0 0 0 66 37.5"
              fill="none"
              stroke={`url(#flame-${id})`}
              strokeWidth="6"
              strokeLinecap="round"
              filter={`url(#haze-${id})`}
            />
            <path
              d="M 88 50 A 38 14 0 0 0 72 39.5"
              fill="none"
              stroke={`url(#flame-${id})`}
              strokeWidth="3"
              strokeLinecap="round"
            />
            {/* head: white-hot core with a halo */}
            <circle cx="88" cy="50" r="5.5" fill="var(--primary)" opacity="0.55" filter={`url(#haze-${id})`} />
            <circle cx="88" cy="50" r="3.4" fill="#FFF6EE" />
          </g>
        </g>
      ))}

      {/* Nucleus: larger, and spinning on its own axis — the banding makes the
          rotation legible, otherwise a sphere spinning looks static. */}
      <g className={`${id}-core`}>
        <circle cx="50" cy="50" r="24" fill={`url(#core-${id})`} />
      </g>
      <g className={`${id}-o ${id}-spin`} opacity="0.5">
        <ellipse cx="50" cy="50" rx="13" ry="5" fill="none" stroke="#FFE0C8" strokeWidth="1.2" />
      </g>
      <circle cx="50" cy="50" r="12.5" fill="#FFF6EE" />
      <circle cx="46" cy="46" r="4" fill="#FFFFFF" opacity="0.75" />
    </svg>
  );
}
