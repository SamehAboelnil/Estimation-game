import type { ReactNode } from 'react'

/** How the line is drawn: your turn (gold), plain info, a warning (red) or good news (green). */
export type LineTone = 'turn' | 'info' | 'warn' | 'win'

const TONE_CLASS: Readonly<Record<LineTone, string>> = {
  turn: 'border-gold/50 bg-[#121E16]/90 text-chalk',
  info: 'border-white/10 bg-black/45 text-sage',
  warn: 'border-loss/50 bg-[#2A1412]/90 text-[#FFC2BB]',
  win: 'border-win/50 bg-[#10241A]/90 text-[#BDF0CC]',
}

interface InstructionLineProps {
  tone: LineTone
  /** The one sentence that says what to do. */
  text: ReactNode
  /** Optional button beside the sentence (for example Details). */
  action?: ReactNode
}

/** One pill above the hand that always says what to do (D68). Text only; the caller decides the words. */
export function InstructionLine({ tone, text, action }: InstructionLineProps) {
  return (
    <div className="flex justify-center px-3 min-w-0">
      <div
        data-testid="instruction-line"
        data-tone={tone}
        role="status"
        className={`flex min-h-11 max-w-full items-center gap-2.5 rounded-full border px-4 py-1.5 text-[15px] font-medium font-body shadow-lg backdrop-blur-md animate-rise ${TONE_CLASS[tone]}`}
      >
        {tone === 'turn' && <span className="h-2 w-2 shrink-0 rounded-full bg-gold animate-dot" />}
        <span data-testid="instruction-line-text" className="min-w-0">{text}</span>
        {action}
      </div>
    </div>
  )
}
