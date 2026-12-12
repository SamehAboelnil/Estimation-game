import { motion, AnimatePresence } from "motion/react";

interface CountdownOverlayProps {
  count: 3 | 2 | 1 | 0;
  visible: boolean;
}

export function CountdownOverlay({ count, visible }: CountdownOverlayProps) {
  if (!visible) return null;

  const display = count === 0 ? "GO!" : String(count);
  const color = count === 0 ? "#22c55e" : count === 1 ? "#ef4444" : "#eab308";

  return (
    <div
      data-testid="countdown-overlay"
      className="absolute top-0 left-0 w-full flex items-center justify-center"
      style={{
        height: "65%",
        background: "rgba(0,0,0,0.5)",
        backdropFilter: "blur(1px)",
        zIndex: 60,
      }}
    >
      <AnimatePresence mode="wait">
        <motion.div
          key={count}
          initial={{ scale: 0.3, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 2, opacity: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: count === 0 ? 72 : 96,
            color,
            textShadow: `0 0 40px ${color}66`,
          }}
        >
          {display}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
