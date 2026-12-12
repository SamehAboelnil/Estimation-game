import { Fragment } from "react";

export type Suit = "spades" | "hearts" | "diamonds" | "clubs";
export type Rank = "A" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K";

export interface CardData {
  suit: Suit;
  rank: Rank;
  id: string;
}

const suitSymbols: Record<Suit, string> = {
  spades: "♠",
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
};

const suitColors: Record<Suit, string> = {
  spades: "#1a1a2e",
  hearts: "#dc2626",
  diamonds: "#dc2626",
  clubs: "#1a1a2e",
};

const symbolLayouts: Record<string, [number, number, boolean][]> = {
  A: [[0.5, 0.5, false]],
  "2": [[0.22, 0.5, false], [0.78, 0.5, true]],
  "3": [[0.2, 0.5, false], [0.5, 0.5, false], [0.8, 0.5, true]],
  "4": [[0.2, 0.3, false], [0.2, 0.7, false], [0.8, 0.3, true], [0.8, 0.7, true]],
  "5": [[0.2, 0.3, false], [0.2, 0.7, false], [0.5, 0.5, false], [0.8, 0.3, true], [0.8, 0.7, true]],
  "6": [[0.2, 0.3, false], [0.2, 0.7, false], [0.5, 0.3, false], [0.5, 0.7, false], [0.8, 0.3, true], [0.8, 0.7, true]],
  "7": [[0.2, 0.3, false], [0.2, 0.7, false], [0.35, 0.5, false], [0.5, 0.3, false], [0.5, 0.7, false], [0.8, 0.3, true], [0.8, 0.7, true]],
  "8": [[0.2, 0.3, false], [0.2, 0.7, false], [0.35, 0.5, false], [0.5, 0.3, false], [0.5, 0.7, false], [0.65, 0.5, true], [0.8, 0.3, true], [0.8, 0.7, true]],
  "9": [[0.18, 0.3, false], [0.18, 0.7, false], [0.38, 0.3, false], [0.38, 0.7, false], [0.5, 0.5, false], [0.62, 0.3, true], [0.62, 0.7, true], [0.82, 0.3, true], [0.82, 0.7, true]],
  "10": [[0.15, 0.3, false], [0.15, 0.7, false], [0.32, 0.5, false], [0.37, 0.3, false], [0.37, 0.7, false], [0.63, 0.3, true], [0.63, 0.7, true], [0.68, 0.5, true], [0.85, 0.3, true], [0.85, 0.7, true]],
};

/* ------------------------------------------------------------------ */
/*  Traditional-style face card SVGs (Jack, Queen, King)              */
/* ------------------------------------------------------------------ */

function JackSVG({ suit }: { suit: Suit }) {
  const isRed = suit === "hearts" || suit === "diamonds";
  const primary = isRed ? "#dc2626" : "#1e3a8a";
  const secondary = isRed ? "#fbbf24" : "#fbbf24";
  const accent = isRed ? "#1e3a8a" : "#dc2626";
  const skin = "#f0d0a0";
  const hair = "#5c3a1e";
  const outline = "#222";

  return (
    <svg viewBox="0 0 100 150" className="w-full h-full">
      {/* Blue inner border */}
      <rect x="3" y="3" width="94" height="144" rx="3" fill="none" stroke="#3b82f6" strokeWidth="1" />

      {/* ---- TOP HALF ---- */}
      <clipPath id={`topClip-J-${suit}`}>
        <rect x="0" y="0" width="100" height="75" />
      </clipPath>
      <g clipPath={`url(#topClip-J-${suit})`}>
        {/* Body / Tunic */}
        <rect x="25" y="42" width="50" height="38" rx="2" fill={primary} />
        {/* Tunic center stripe */}
        <rect x="46" y="42" width="8" height="38" fill={secondary} />
        {/* Tunic decorative bands */}
        <rect x="25" y="42" width="50" height="4" fill={accent} />
        <rect x="25" y="48" width="50" height="2" fill={secondary} opacity="0.5" />
        {/* Zigzag pattern on tunic */}
        <path d="M25,55 L30,52 L35,55 L40,52 L45,55 L50,52 L55,55 L60,52 L65,55 L70,52 L75,55" fill="none" stroke={secondary} strokeWidth="1" />
        <path d="M25,60 L30,57 L35,60 L40,57 L45,60 L50,57 L55,60 L60,57 L65,60 L70,57 L75,60" fill="none" stroke={accent} strokeWidth="0.8" />

        {/* Arms */}
        <rect x="18" y="50" width="12" height="25" rx="3" fill={primary} />
        <rect x="70" y="50" width="12" height="25" rx="3" fill={primary} />
        {/* Sleeve cuffs */}
        <rect x="18" y="50" width="12" height="4" rx="1" fill={secondary} />
        <rect x="70" y="50" width="12" height="4" rx="1" fill={secondary} />

        {/* Hands */}
        <ellipse cx="24" cy="72" rx="5" ry="4" fill={skin} />
        <ellipse cx="76" cy="72" rx="5" ry="4" fill={skin} />

        {/* Feather/Object in hand */}
        <line x1="76" y1="68" x2="80" y2="45" stroke={accent} strokeWidth="1.5" />
        <ellipse cx="81" cy="43" rx="3" ry="5" fill={accent} opacity="0.7" transform="rotate(-15, 81, 43)" />

        {/* Neck */}
        <rect x="42" y="38" width="16" height="8" rx="2" fill={skin} />
        {/* Collar */}
        <polygon points="38,42 50,38 62,42 58,46 42,46" fill="white" stroke={outline} strokeWidth="0.3" />

        {/* Head */}
        <ellipse cx="50" cy="30" rx="13" ry="14" fill={skin} />
        {/* Head outline */}
        <ellipse cx="50" cy="30" rx="13" ry="14" fill="none" stroke={outline} strokeWidth="0.5" />

        {/* Hair */}
        <path d="M37,28 Q37,16 50,15 Q63,16 63,28 L63,22 Q63,14 50,13 Q37,14 37,22 Z" fill={hair} />
        {/* Hair curls on sides */}
        <path d="M37,28 Q34,32 36,36" fill="none" stroke={hair} strokeWidth="2" />
        <path d="M63,28 Q66,32 64,36" fill="none" stroke={hair} strokeWidth="2" />

        {/* Hat / Beret */}
        <ellipse cx="50" cy="17" rx="16" ry="5" fill={primary} />
        <rect x="34" y="14" width="32" height="5" rx="2" fill={primary} />
        {/* Hat band */}
        <rect x="34" y="16" width="32" height="2" fill={secondary} />
        {/* Hat feather */}
        <path d="M62,14 Q72,5 68,2" fill="none" stroke={accent} strokeWidth="1.5" />
        <path d="M66,6 Q72,4 68,2 Q70,8 66,6" fill={accent} />

        {/* Eyes */}
        <ellipse cx="44" cy="28" rx="2.5" ry="2" fill="white" />
        <ellipse cx="56" cy="28" rx="2.5" ry="2" fill="white" />
        <circle cx="44.5" cy="28.5" r="1.2" fill={outline} />
        <circle cx="56.5" cy="28.5" r="1.2" fill={outline} />

        {/* Eyebrows */}
        <path d="M41,25.5 Q44,24 47,25.5" fill="none" stroke={outline} strokeWidth="0.6" />
        <path d="M53,25.5 Q56,24 59,25.5" fill="none" stroke={outline} strokeWidth="0.6" />

        {/* Nose */}
        <path d="M50,29 L49,33 L51,33" fill="none" stroke={outline} strokeWidth="0.5" />

        {/* Mouth */}
        <path d="M46,35 Q50,37 54,35" fill="none" stroke="#c0392b" strokeWidth="0.7" />

        {/* Mustache */}
        <path d="M44,34 Q47,33 50,34 Q53,33 56,34" fill="none" stroke={hair} strokeWidth="0.8" />
      </g>

      {/* Divider line */}
      <line x1="6" y1="75" x2="94" y2="75" stroke="#aaa" strokeWidth="0.3" strokeDasharray="2,2" />

      {/* ---- BOTTOM HALF (mirrored) ---- */}
      <g transform="rotate(180, 50, 112.5) translate(0, 75)">
        <clipPath id={`botClip-J-${suit}`}>
          <rect x="0" y="0" width="100" height="75" />
        </clipPath>
        <g clipPath={`url(#botClip-J-${suit})`}>
          <rect x="25" y="42" width="50" height="38" rx="2" fill={primary} />
          <rect x="46" y="42" width="8" height="38" fill={secondary} />
          <rect x="25" y="42" width="50" height="4" fill={accent} />
          <rect x="25" y="48" width="50" height="2" fill={secondary} opacity="0.5" />
          <path d="M25,55 L30,52 L35,55 L40,52 L45,55 L50,52 L55,55 L60,52 L65,55 L70,52 L75,55" fill="none" stroke={secondary} strokeWidth="1" />
          <path d="M25,60 L30,57 L35,60 L40,57 L45,60 L50,57 L55,60 L60,57 L65,60 L70,57 L75,60" fill="none" stroke={accent} strokeWidth="0.8" />
          <rect x="18" y="50" width="12" height="25" rx="3" fill={primary} />
          <rect x="70" y="50" width="12" height="25" rx="3" fill={primary} />
          <rect x="18" y="50" width="12" height="4" rx="1" fill={secondary} />
          <rect x="70" y="50" width="12" height="4" rx="1" fill={secondary} />
          <ellipse cx="24" cy="72" rx="5" ry="4" fill={skin} />
          <ellipse cx="76" cy="72" rx="5" ry="4" fill={skin} />
          <line x1="76" y1="68" x2="80" y2="45" stroke={accent} strokeWidth="1.5" />
          <ellipse cx="81" cy="43" rx="3" ry="5" fill={accent} opacity="0.7" transform="rotate(-15, 81, 43)" />
          <rect x="42" y="38" width="16" height="8" rx="2" fill={skin} />
          <polygon points="38,42 50,38 62,42 58,46 42,46" fill="white" stroke={outline} strokeWidth="0.3" />
          <ellipse cx="50" cy="30" rx="13" ry="14" fill={skin} />
          <ellipse cx="50" cy="30" rx="13" ry="14" fill="none" stroke={outline} strokeWidth="0.5" />
          <path d="M37,28 Q37,16 50,15 Q63,16 63,28 L63,22 Q63,14 50,13 Q37,14 37,22 Z" fill={hair} />
          <path d="M37,28 Q34,32 36,36" fill="none" stroke={hair} strokeWidth="2" />
          <path d="M63,28 Q66,32 64,36" fill="none" stroke={hair} strokeWidth="2" />
          <ellipse cx="50" cy="17" rx="16" ry="5" fill={primary} />
          <rect x="34" y="14" width="32" height="5" rx="2" fill={primary} />
          <rect x="34" y="16" width="32" height="2" fill={secondary} />
          <path d="M62,14 Q72,5 68,2" fill="none" stroke={accent} strokeWidth="1.5" />
          <path d="M66,6 Q72,4 68,2 Q70,8 66,6" fill={accent} />
          <ellipse cx="44" cy="28" rx="2.5" ry="2" fill="white" />
          <ellipse cx="56" cy="28" rx="2.5" ry="2" fill="white" />
          <circle cx="44.5" cy="28.5" r="1.2" fill={outline} />
          <circle cx="56.5" cy="28.5" r="1.2" fill={outline} />
          <path d="M41,25.5 Q44,24 47,25.5" fill="none" stroke={outline} strokeWidth="0.6" />
          <path d="M53,25.5 Q56,24 59,25.5" fill="none" stroke={outline} strokeWidth="0.6" />
          <path d="M50,29 L49,33 L51,33" fill="none" stroke={outline} strokeWidth="0.5" />
          <path d="M46,35 Q50,37 54,35" fill="none" stroke="#c0392b" strokeWidth="0.7" />
          <path d="M44,34 Q47,33 50,34 Q53,33 56,34" fill="none" stroke={hair} strokeWidth="0.8" />
        </g>
      </g>
    </svg>
  );
}

function QueenSVG({ suit }: { suit: Suit }) {
  const isRed = suit === "hearts" || suit === "diamonds";
  const secondary = "#fbbf24";
  const accent = isRed ? "#1e3a8a" : "#dc2626";
  const skin = "#f0d0a0";
  const hair = "#6b3a10";
  const outline = "#222";
  const dress = isRed ? "#dc2626" : "#1e3a8a";
  const dressAccent = "#22c55e";

  return (
    <svg viewBox="0 0 100 150" className="w-full h-full">
      <rect x="3" y="3" width="94" height="144" rx="3" fill="none" stroke="#3b82f6" strokeWidth="1" />

      <clipPath id={`topClip-Q-${suit}`}>
        <rect x="0" y="0" width="100" height="75" />
      </clipPath>
      <g clipPath={`url(#topClip-Q-${suit})`}>
        {/* Dress body */}
        <path d="M28,45 Q28,42 35,42 L65,42 Q72,42 72,45 L75,80 L25,80 Z" fill={dress} />
        {/* Dress center panel */}
        <rect x="43" y="42" width="14" height="38" fill={secondary} opacity="0.5" />
        {/* Dress pattern - horizontal bands */}
        <rect x="25" y="52" width="50" height="2" fill={secondary} opacity="0.4" />
        <rect x="25" y="58" width="50" height="2" fill={accent} opacity="0.3" />
        <rect x="25" y="64" width="50" height="2" fill={dressAccent} opacity="0.3" />
        {/* Ornate neckline */}
        <path d="M35,42 Q42,38 50,40 Q58,38 65,42" fill="white" stroke={outline} strokeWidth="0.3" />
        <path d="M38,42 Q42,40 50,41 Q58,40 62,42" fill={secondary} opacity="0.5" />
        {/* Cross/jewel on chest */}
        <circle cx="50" cy="50" r="3" fill={secondary} stroke={outline} strokeWidth="0.3" />
        <line x1="50" y1="47" x2="50" y2="53" stroke={accent} strokeWidth="0.8" />
        <line x1="47" y1="50" x2="53" y2="50" stroke={accent} strokeWidth="0.8" />

        {/* Arms */}
        <path d="M28,48 Q20,55 22,70" fill="none" stroke={dress} strokeWidth="8" strokeLinecap="round" />
        <path d="M72,48 Q80,55 78,70" fill="none" stroke={dress} strokeWidth="8" strokeLinecap="round" />
        {/* Sleeve details */}
        <rect x="18" y="48" width="10" height="3" rx="1" fill={secondary} opacity="0.5" />
        <rect x="72" y="48" width="10" height="3" rx="1" fill={secondary} opacity="0.5" />

        {/* Hands */}
        <ellipse cx="22" cy="72" rx="4" ry="3.5" fill={skin} />
        <ellipse cx="78" cy="72" rx="4" ry="3.5" fill={skin} />
        {/* Scepter / Flower in hand */}
        <line x1="78" y1="68" x2="82" y2="48" stroke={secondary} strokeWidth="1.5" />
        <circle cx="82" cy="46" r="3" fill={accent} />
        <circle cx="82" cy="46" r="1.5" fill={secondary} />

        {/* Neck */}
        <rect x="44" y="36" width="12" height="8" rx="2" fill={skin} />

        {/* Head */}
        <ellipse cx="50" cy="26" rx="12" ry="13" fill={skin} />
        <ellipse cx="50" cy="26" rx="12" ry="13" fill="none" stroke={outline} strokeWidth="0.4" />

        {/* Hair - long flowing */}
        <path d="M38,24 Q36,14 44,12 Q50,10 56,12 Q64,14 62,24" fill={hair} />
        {/* Hair sides flowing down */}
        <path d="M38,24 Q35,28 34,38 Q34,42 36,44" fill={hair} />
        <path d="M62,24 Q65,28 66,38 Q66,42 64,44" fill={hair} />
        {/* Hair wave detail */}
        <path d="M36,30 Q34,34 35,38" fill="none" stroke="#4a2a0a" strokeWidth="0.5" />
        <path d="M64,30 Q66,34 65,38" fill="none" stroke="#4a2a0a" strokeWidth="0.5" />

        {/* Crown */}
        <polygon points="38,16 41,6 44,12 47,4 50,10 53,4 56,12 59,6 62,16" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
        {/* Crown jewels */}
        <circle cx="44" cy="10" r="1.5" fill="#dc2626" />
        <circle cx="50" cy="7" r="2" fill="#3b82f6" />
        <circle cx="56" cy="10" r="1.5" fill="#22c55e" />
        {/* Crown base band */}
        <rect x="38" y="14" width="24" height="3" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />

        {/* Eyes */}
        <ellipse cx="45" cy="25" rx="2.2" ry="2" fill="white" />
        <ellipse cx="55" cy="25" rx="2.2" ry="2" fill="white" />
        <circle cx="45.3" cy="25.3" r="1.1" fill={outline} />
        <circle cx="55.3" cy="25.3" r="1.1" fill={outline} />
        {/* Eyelashes */}
        <path d="M42.5,23 Q45,22 47.5,23" fill="none" stroke={outline} strokeWidth="0.5" />
        <path d="M52.5,23 Q55,22 57.5,23" fill="none" stroke={outline} strokeWidth="0.5" />

        {/* Nose */}
        <path d="M50,26.5 L49,30 Q50,30.5 51,30" fill="none" stroke={outline} strokeWidth="0.4" />

        {/* Mouth - red lips */}
        <path d="M46.5,32 Q50,34.5 53.5,32" fill="#c0392b" />
        <path d="M46.5,32 Q50,34.5 53.5,32" fill="none" stroke="#a0302a" strokeWidth="0.3" />

        {/* Blush */}
        <ellipse cx="42" cy="30" rx="2.5" ry="1.5" fill="#f5a0a0" opacity="0.3" />
        <ellipse cx="58" cy="30" rx="2.5" ry="1.5" fill="#f5a0a0" opacity="0.3" />
      </g>

      <line x1="6" y1="75" x2="94" y2="75" stroke="#aaa" strokeWidth="0.3" strokeDasharray="2,2" />

      {/* Bottom half mirrored */}
      <g transform="rotate(180, 50, 112.5) translate(0, 75)">
        <clipPath id={`botClip-Q-${suit}`}>
          <rect x="0" y="0" width="100" height="75" />
        </clipPath>
        <g clipPath={`url(#botClip-Q-${suit})`}>
          <path d="M28,45 Q28,42 35,42 L65,42 Q72,42 72,45 L75,80 L25,80 Z" fill={dress} />
          <rect x="43" y="42" width="14" height="38" fill={secondary} opacity="0.5" />
          <rect x="25" y="52" width="50" height="2" fill={secondary} opacity="0.4" />
          <rect x="25" y="58" width="50" height="2" fill={accent} opacity="0.3" />
          <rect x="25" y="64" width="50" height="2" fill={dressAccent} opacity="0.3" />
          <path d="M35,42 Q42,38 50,40 Q58,38 65,42" fill="white" stroke={outline} strokeWidth="0.3" />
          <path d="M38,42 Q42,40 50,41 Q58,40 62,42" fill={secondary} opacity="0.5" />
          <circle cx="50" cy="50" r="3" fill={secondary} stroke={outline} strokeWidth="0.3" />
          <line x1="50" y1="47" x2="50" y2="53" stroke={accent} strokeWidth="0.8" />
          <line x1="47" y1="50" x2="53" y2="50" stroke={accent} strokeWidth="0.8" />
          <path d="M28,48 Q20,55 22,70" fill="none" stroke={dress} strokeWidth="8" strokeLinecap="round" />
          <path d="M72,48 Q80,55 78,70" fill="none" stroke={dress} strokeWidth="8" strokeLinecap="round" />
          <rect x="18" y="48" width="10" height="3" rx="1" fill={secondary} opacity="0.5" />
          <rect x="72" y="48" width="10" height="3" rx="1" fill={secondary} opacity="0.5" />
          <ellipse cx="22" cy="72" rx="4" ry="3.5" fill={skin} />
          <ellipse cx="78" cy="72" rx="4" ry="3.5" fill={skin} />
          <line x1="78" y1="68" x2="82" y2="48" stroke={secondary} strokeWidth="1.5" />
          <circle cx="82" cy="46" r="3" fill={accent} />
          <circle cx="82" cy="46" r="1.5" fill={secondary} />
          <rect x="44" y="36" width="12" height="8" rx="2" fill={skin} />
          <ellipse cx="50" cy="26" rx="12" ry="13" fill={skin} />
          <ellipse cx="50" cy="26" rx="12" ry="13" fill="none" stroke={outline} strokeWidth="0.4" />
          <path d="M38,24 Q36,14 44,12 Q50,10 56,12 Q64,14 62,24" fill={hair} />
          <path d="M38,24 Q35,28 34,38 Q34,42 36,44" fill={hair} />
          <path d="M62,24 Q65,28 66,38 Q66,42 64,44" fill={hair} />
          <path d="M36,30 Q34,34 35,38" fill="none" stroke="#4a2a0a" strokeWidth="0.5" />
          <path d="M64,30 Q66,34 65,38" fill="none" stroke="#4a2a0a" strokeWidth="0.5" />
          <polygon points="38,16 41,6 44,12 47,4 50,10 53,4 56,12 59,6 62,16" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
          <circle cx="44" cy="10" r="1.5" fill="#dc2626" />
          <circle cx="50" cy="7" r="2" fill="#3b82f6" />
          <circle cx="56" cy="10" r="1.5" fill="#22c55e" />
          <rect x="38" y="14" width="24" height="3" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
          <ellipse cx="45" cy="25" rx="2.2" ry="2" fill="white" />
          <ellipse cx="55" cy="25" rx="2.2" ry="2" fill="white" />
          <circle cx="45.3" cy="25.3" r="1.1" fill={outline} />
          <circle cx="55.3" cy="25.3" r="1.1" fill={outline} />
          <path d="M42.5,23 Q45,22 47.5,23" fill="none" stroke={outline} strokeWidth="0.5" />
          <path d="M52.5,23 Q55,22 57.5,23" fill="none" stroke={outline} strokeWidth="0.5" />
          <path d="M50,26.5 L49,30 Q50,30.5 51,30" fill="none" stroke={outline} strokeWidth="0.4" />
          <path d="M46.5,32 Q50,34.5 53.5,32" fill="#c0392b" />
          <ellipse cx="42" cy="30" rx="2.5" ry="1.5" fill="#f5a0a0" opacity="0.3" />
          <ellipse cx="58" cy="30" rx="2.5" ry="1.5" fill="#f5a0a0" opacity="0.3" />
        </g>
      </g>
    </svg>
  );
}

function KingSVG({ suit }: { suit: Suit }) {
  const isRed = suit === "hearts" || suit === "diamonds";
  const secondary = "#fbbf24";
  const accent = isRed ? "#1e3a8a" : "#dc2626";
  const skin = "#f0d0a0";
  const hair = "#3d2b1f";
  const outline = "#222";
  const robe = isRed ? "#dc2626" : "#1a1a2e";
  const ermine = "#f5f5dc";

  return (
    <svg viewBox="0 0 100 150" className="w-full h-full">
      <rect x="3" y="3" width="94" height="144" rx="3" fill="none" stroke="#3b82f6" strokeWidth="1" />

      <clipPath id={`topClip-K-${suit}`}>
        <rect x="0" y="0" width="100" height="75" />
      </clipPath>
      <g clipPath={`url(#topClip-K-${suit})`}>
        {/* Royal robe */}
        <path d="M22,45 L78,45 L82,80 L18,80 Z" fill={robe} />
        {/* Ermine cape overlay */}
        <path d="M22,45 L35,45 L30,80 L18,80 Z" fill={ermine} />
        <path d="M78,45 L65,45 L70,80 L82,80 Z" fill={ermine} />
        {/* Ermine spots */}
        {[50, 58, 66, 74].map((y, i) => (
          <Fragment key={`ermine-${i}`}>
            <circle cx={28 - i * 0.5} cy={y} r="1" fill="#111" />
            <circle cx={72 + i * 0.5} cy={y} r="1" fill="#111" />
          </Fragment>
        ))}
        {/* Robe center */}
        <rect x="40" y="45" width="20" height="35" fill={secondary} opacity="0.4" />
        {/* Ornate belt/sash */}
        <rect x="30" y="55" width="40" height="4" rx="1" fill={secondary} />
        <rect x="30" y="55" width="40" height="4" rx="1" fill="none" stroke="#b8860b" strokeWidth="0.3" />
        {/* Belt buckle */}
        <rect x="46" y="54" width="8" height="6" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
        <circle cx="50" cy="57" r="1.5" fill={accent} />

        {/* Decorative patterns */}
        <path d="M35,62 Q40,60 45,62 Q50,60 55,62 Q60,60 65,62" fill="none" stroke={secondary} strokeWidth="0.7" />
        <path d="M35,68 Q40,66 45,68 Q50,66 55,68 Q60,66 65,68" fill="none" stroke={accent} strokeWidth="0.7" />

        {/* Arms */}
        <path d="M22,48 Q16,55 18,72" fill="none" stroke={robe} strokeWidth="10" strokeLinecap="round" />
        <path d="M78,48 Q84,55 82,72" fill="none" stroke={robe} strokeWidth="10" strokeLinecap="round" />

        {/* Hands */}
        <ellipse cx="18" cy="72" rx="5" ry="4" fill={skin} />
        <ellipse cx="82" cy="72" rx="5" ry="4" fill={skin} />
        {/* Sword in hand */}
        <line x1="82" y1="68" x2="86" y2="40" stroke="#888" strokeWidth="2" />
        <line x1="82" y1="68" x2="86" y2="40" stroke="#ccc" strokeWidth="1" />
        <rect x="80" y="66" width="4" height="2" rx="0.5" fill={secondary} />
        {/* Sword pommel */}
        <circle cx="86" cy="39" r="2" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />

        {/* Neck */}
        <rect x="43" y="37" width="14" height="10" rx="2" fill={skin} />
        {/* Royal collar */}
        <path d="M35,45 Q42,40 50,42 Q58,40 65,45" fill={ermine} stroke={outline} strokeWidth="0.3" />
        {/* Collar ermine spots */}
        <circle cx="42" cy="43" r="0.8" fill="#111" />
        <circle cx="50" cy="42" r="0.8" fill="#111" />
        <circle cx="58" cy="43" r="0.8" fill="#111" />

        {/* Head */}
        <ellipse cx="50" cy="27" rx="13" ry="14" fill={skin} />
        <ellipse cx="50" cy="27" rx="13" ry="14" fill="none" stroke={outline} strokeWidth="0.4" />

        {/* Hair / beard */}
        <path d="M37,26 Q36,16 44,14 Q50,12 56,14 Q64,16 63,26" fill={hair} />
        {/* Beard */}
        <path d="M40,34 Q42,40 50,42 Q58,40 60,34" fill={hair} />
        <path d="M42,36 Q44,40 50,41 Q56,40 58,36" fill="#5a3a1a" />
        {/* Sideburns */}
        <path d="M37,26 Q35,32 38,36" fill={hair} />
        <path d="M63,26 Q65,32 62,36" fill={hair} />

        {/* Crown - grand */}
        <polygon points="35,16 38,4 42,12 46,2 50,10 54,2 58,12 62,4 65,16" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
        {/* Crown arch */}
        <path d="M37,16 Q50,12 63,16" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
        {/* Crown jewels */}
        <circle cx="42" cy="9" r="2" fill="#dc2626" stroke="#a00" strokeWidth="0.3" />
        <circle cx="50" cy="5" r="2.5" fill="#3b82f6" stroke="#1e40af" strokeWidth="0.3" />
        <circle cx="58" cy="9" r="2" fill="#22c55e" stroke="#166534" strokeWidth="0.3" />
        {/* Crown cross on top */}
        <rect x="48.5" y="0" width="3" height="6" rx="0.5" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
        <rect x="47" y="1.5" width="6" height="3" rx="0.5" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
        {/* Crown base */}
        <rect x="35" y="14" width="30" height="4" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.4" />
        <circle cx="42" cy="16" r="1" fill="#dc2626" />
        <circle cx="50" cy="16" r="1" fill="#3b82f6" />
        <circle cx="58" cy="16" r="1" fill="#dc2626" />

        {/* Eyes */}
        <ellipse cx="44" cy="25" rx="2.5" ry="2" fill="white" />
        <ellipse cx="56" cy="25" rx="2.5" ry="2" fill="white" />
        <circle cx="44.5" cy="25.5" r="1.2" fill={outline} />
        <circle cx="56.5" cy="25.5" r="1.2" fill={outline} />
        {/* Eyebrows - stern */}
        <path d="M41,22.5 Q44,21.5 47,23" fill="none" stroke={outline} strokeWidth="0.7" />
        <path d="M53,23 Q56,21.5 59,22.5" fill="none" stroke={outline} strokeWidth="0.7" />

        {/* Nose */}
        <path d="M50,27 L48.5,31 Q50,31.5 51.5,31" fill="none" stroke={outline} strokeWidth="0.5" />

        {/* Mouth (hidden by mustache/beard) */}
        <path d="M46,33 Q50,34 54,33" fill="none" stroke="#8b5e3c" strokeWidth="0.5" />

        {/* Mustache */}
        <path d="M43,32 Q46,31 50,33 Q54,31 57,32" fill={hair} stroke={hair} strokeWidth="0.5" />
        <path d="M43,32 Q41,34 39,34" fill="none" stroke={hair} strokeWidth="1" />
        <path d="M57,32 Q59,34 61,34" fill="none" stroke={hair} strokeWidth="1" />
      </g>

      <line x1="6" y1="75" x2="94" y2="75" stroke="#aaa" strokeWidth="0.3" strokeDasharray="2,2" />

      {/* Bottom half mirrored */}
      <g transform="rotate(180, 50, 112.5) translate(0, 75)">
        <clipPath id={`botClip-K-${suit}`}>
          <rect x="0" y="0" width="100" height="75" />
        </clipPath>
        <g clipPath={`url(#botClip-K-${suit})`}>
          <path d="M22,45 L78,45 L82,80 L18,80 Z" fill={robe} />
          <path d="M22,45 L35,45 L30,80 L18,80 Z" fill={ermine} />
          <path d="M78,45 L65,45 L70,80 L82,80 Z" fill={ermine} />
          {[50, 58, 66, 74].map((y, i) => (
            <Fragment key={`ermine-b-${i}`}>
              <circle cx={28 - i * 0.5} cy={y} r="1" fill="#111" />
              <circle cx={72 + i * 0.5} cy={y} r="1" fill="#111" />
            </Fragment>
          ))}
          <rect x="40" y="45" width="20" height="35" fill={secondary} opacity="0.4" />
          <rect x="30" y="55" width="40" height="4" rx="1" fill={secondary} />
          <rect x="46" y="54" width="8" height="6" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
          <circle cx="50" cy="57" r="1.5" fill={accent} />
          <path d="M35,62 Q40,60 45,62 Q50,60 55,62 Q60,60 65,62" fill="none" stroke={secondary} strokeWidth="0.7" />
          <path d="M35,68 Q40,66 45,68 Q50,66 55,68 Q60,66 65,68" fill="none" stroke={accent} strokeWidth="0.7" />
          <path d="M22,48 Q16,55 18,72" fill="none" stroke={robe} strokeWidth="10" strokeLinecap="round" />
          <path d="M78,48 Q84,55 82,72" fill="none" stroke={robe} strokeWidth="10" strokeLinecap="round" />
          <ellipse cx="18" cy="72" rx="5" ry="4" fill={skin} />
          <ellipse cx="82" cy="72" rx="5" ry="4" fill={skin} />
          <line x1="82" y1="68" x2="86" y2="40" stroke="#888" strokeWidth="2" />
          <line x1="82" y1="68" x2="86" y2="40" stroke="#ccc" strokeWidth="1" />
          <rect x="80" y="66" width="4" height="2" rx="0.5" fill={secondary} />
          <circle cx="86" cy="39" r="2" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
          <rect x="43" y="37" width="14" height="10" rx="2" fill={skin} />
          <path d="M35,45 Q42,40 50,42 Q58,40 65,45" fill={ermine} stroke={outline} strokeWidth="0.3" />
          <circle cx="42" cy="43" r="0.8" fill="#111" />
          <circle cx="50" cy="42" r="0.8" fill="#111" />
          <circle cx="58" cy="43" r="0.8" fill="#111" />
          <ellipse cx="50" cy="27" rx="13" ry="14" fill={skin} />
          <ellipse cx="50" cy="27" rx="13" ry="14" fill="none" stroke={outline} strokeWidth="0.4" />
          <path d="M37,26 Q36,16 44,14 Q50,12 56,14 Q64,16 63,26" fill={hair} />
          <path d="M40,34 Q42,40 50,42 Q58,40 60,34" fill={hair} />
          <path d="M42,36 Q44,40 50,41 Q56,40 58,36" fill="#5a3a1a" />
          <path d="M37,26 Q35,32 38,36" fill={hair} />
          <path d="M63,26 Q65,32 62,36" fill={hair} />
          <polygon points="35,16 38,4 42,12 46,2 50,10 54,2 58,12 62,4 65,16" fill={secondary} stroke="#b8860b" strokeWidth="0.5" />
          <path d="M37,16 Q50,12 63,16" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
          <circle cx="42" cy="9" r="2" fill="#dc2626" stroke="#a00" strokeWidth="0.3" />
          <circle cx="50" cy="5" r="2.5" fill="#3b82f6" stroke="#1e40af" strokeWidth="0.3" />
          <circle cx="58" cy="9" r="2" fill="#22c55e" stroke="#166534" strokeWidth="0.3" />
          <rect x="48.5" y="0" width="3" height="6" rx="0.5" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
          <rect x="47" y="1.5" width="6" height="3" rx="0.5" fill={secondary} stroke="#b8860b" strokeWidth="0.3" />
          <rect x="35" y="14" width="30" height="4" rx="1" fill={secondary} stroke="#b8860b" strokeWidth="0.4" />
          <circle cx="42" cy="16" r="1" fill="#dc2626" />
          <circle cx="50" cy="16" r="1" fill="#3b82f6" />
          <circle cx="58" cy="16" r="1" fill="#dc2626" />
          <ellipse cx="44" cy="25" rx="2.5" ry="2" fill="white" />
          <ellipse cx="56" cy="25" rx="2.5" ry="2" fill="white" />
          <circle cx="44.5" cy="25.5" r="1.2" fill={outline} />
          <circle cx="56.5" cy="25.5" r="1.2" fill={outline} />
          <path d="M41,22.5 Q44,21.5 47,23" fill="none" stroke={outline} strokeWidth="0.7" />
          <path d="M53,23 Q56,21.5 59,22.5" fill="none" stroke={outline} strokeWidth="0.7" />
          <path d="M50,27 L48.5,31 Q50,31.5 51.5,31" fill="none" stroke={outline} strokeWidth="0.5" />
          <path d="M46,33 Q50,34 54,33" fill="none" stroke="#8b5e3c" strokeWidth="0.5" />
          <path d="M43,32 Q46,31 50,33 Q54,31 57,32" fill={hair} stroke={hair} strokeWidth="0.5" />
          <path d="M43,32 Q41,34 39,34" fill="none" stroke={hair} strokeWidth="1" />
          <path d="M57,32 Q59,34 61,34" fill="none" stroke={hair} strokeWidth="1" />
        </g>
      </g>
    </svg>
  );
}

function FaceCardGraphic({ rank, suit }: { rank: "J" | "Q" | "K"; suit: Suit }) {
  if (rank === "J") return <JackSVG suit={suit} />;
  if (rank === "Q") return <QueenSVG suit={suit} />;
  return <KingSVG suit={suit} />;
}

/* ------------------------------------------------------------------ */
/*  Main PlayingCard component                                        */
/* ------------------------------------------------------------------ */

interface PlayingCardProps {
  card: CardData;
  selected?: boolean;
  onClick?: () => void;
  faceDown?: boolean;
  small?: boolean;
  /** Draw the full-size card scaled to this width in px (AD64b); the face itself is unchanged. Ignored with small. */
  widthPx?: number;
}

/** Width of the unscaled full-size face in px. */
const FACE_PX = 104;
const FACE_PX_H = 152;

/** One playing card. widthPx scales the standard face (104 x 152) to any width; small is the trick-pot size. */
export function PlayingCard(props: PlayingCardProps) {
  const { widthPx, small } = props;
  if (widthPx === undefined || small) return <CardFace {...props} />;
  const h = Math.round(widthPx * (FACE_PX_H / FACE_PX));
  return (
    <div style={{ width: widthPx, height: h, position: "relative" }}>
      <div style={{ width: FACE_PX, height: FACE_PX_H, transform: `scale(${widthPx / FACE_PX})`, transformOrigin: "top left" }}>
        <CardFace {...props} />
      </div>
    </div>
  );
}

function CardFace({ card, selected, onClick, faceDown, small }: PlayingCardProps) {
  const w = small ? "w-14 h-20" : "w-[6.5rem] h-[9.5rem]";
  const color = suitColors[card.suit];
  const sym = suitSymbols[card.suit];
  const isFace = card.rank === "J" || card.rank === "Q" || card.rank === "K";

  if (faceDown) {
    return (
      <div className={`${w} rounded-xl bg-gradient-to-br from-red-700 to-red-900 border-2 border-red-950 shadow-lg flex items-center justify-center`}>
        <div className="w-[82%] h-[85%] rounded-lg border border-red-600/50 bg-red-800/60 flex items-center justify-center">
          <div className="grid grid-cols-3 gap-0.5 opacity-40">
            {Array.from({ length: 9 }).map((_, i) => (
              <span key={i} className="text-red-400 text-[7px]">✦</span>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (small) {
    return (
      <div className={`${w} rounded-lg bg-white border border-gray-300 shadow-lg flex flex-col justify-between p-1 cursor-pointer`} style={{ color }}>
        <div className="flex flex-col items-start leading-none">
          <span className="text-[10px]" style={{ fontFamily: "Georgia, serif", fontWeight: 700 }}>{card.rank}</span>
          <span className="text-[10px]">{sym}</span>
        </div>
        <div className="flex items-center justify-center flex-1">
          {isFace ? (
            <span className="text-base" style={{ fontFamily: "Georgia, serif", fontWeight: 700 }}>{card.rank}</span>
          ) : (
            <span className="text-lg">{sym}</span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`${w} rounded-xl bg-white border-2 border-gray-200 shadow-xl flex flex-col cursor-pointer transition-transform duration-150 hover:-translate-y-3 relative overflow-hidden ${
        selected ? "-translate-y-4 ring-2 ring-yellow-400 shadow-yellow-400/30" : ""
      }`}
      style={{ color }}
    >
      {/* Top-left corner */}
      <div className="absolute top-1.5 left-2 flex flex-col items-center leading-none z-10">
        <span className="text-base" style={{ fontFamily: "Georgia, serif", fontWeight: 700 }}>{card.rank}</span>
        <span className="text-base -mt-0.5">{sym}</span>
      </div>

      {/* Bottom-right corner (inverted) */}
      <div className="absolute bottom-1.5 right-2 flex flex-col items-center leading-none rotate-180 z-10">
        <span className="text-base" style={{ fontFamily: "Georgia, serif", fontWeight: 700 }}>{card.rank}</span>
        <span className="text-base -mt-0.5">{sym}</span>
      </div>

      {/* Center content */}
      <div className="flex-1 flex items-center justify-center px-4 py-8">
        {isFace ? (
          <div className="w-full h-full">
            <FaceCardGraphic rank={card.rank as "J" | "Q" | "K"} suit={card.suit} />
          </div>
        ) : card.rank === "A" ? (
          <span className="text-6xl">{sym}</span>
        ) : (
          <div className="relative w-full h-full">
            {symbolLayouts[card.rank]?.map(([row, col, flipped], i) => (
              <span
                key={i}
                className="absolute text-2xl"
                style={{
                  top: `${row * 100}%`,
                  left: `${col * 100}%`,
                  transform: `translate(-50%, -50%) ${flipped ? "rotate(180deg)" : ""}`,
                }}
              >
                {sym}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function createDeck(): CardData[] {
  const suits: Suit[] = ["spades", "hearts", "diamonds", "clubs"];
  const ranks: Rank[] = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const deck: CardData[] = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({ suit, rank, id: `${rank}-${suit}` });
    }
  }
  return deck;
}

export function shuffleDeck(deck: CardData[]): CardData[] {
  const shuffled = [...deck];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}
