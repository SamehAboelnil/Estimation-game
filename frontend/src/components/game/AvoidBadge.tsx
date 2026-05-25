interface AvoidBadgeProps {
  visible: boolean;
  position: "top" | "left" | "right" | "bottom";
}

const POSITION_STYLES: Record<string, React.CSSProperties> = {
  top: { bottom: "100%", left: "50%", transform: "translateX(-50%)", marginBottom: 4 },
  bottom: { top: "100%", left: "50%", transform: "translateX(-50%)", marginTop: 4 },
  left: { right: "100%", top: "50%", transform: "translateY(-50%)", marginRight: 4 },
  right: { left: "100%", top: "50%", transform: "translateY(-50%)", marginLeft: 4 },
};

export function AvoidBadge({ visible, position }: AvoidBadgeProps) {
  if (!visible) return null;

  return (
    <div
      className="absolute"
      style={{
        ...POSITION_STYLES[position],
        zIndex: 30,
      }}
    >
      <div
        className="rounded-md px-2 py-0.5 flex items-center gap-1"
        style={{
          background: "rgba(239,68,68,0.9)",
          border: "1px solid #dc2626",
          animation: "avoidPulse 1.2s ease-in-out infinite",
        }}
      >
        <span style={{ fontSize: 11, color: "#fff", whiteSpace: "nowrap" }}>
          ⚠ AVOID
        </span>
      </div>
      <style>{`
        @keyframes avoidPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.7; transform: scale(1.05); }
        }
      `}</style>
    </div>
  );
}
