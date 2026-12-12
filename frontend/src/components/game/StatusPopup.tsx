import { AnimatePresence, motion } from 'framer-motion'

interface StatusPopupProps {
  title: string
  body: string
  visible: boolean
}

export default function StatusPopup({ title, body, visible }: StatusPopupProps) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.92 }}
          transition={{ duration: 0.18 }}
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            background: 'rgba(0,0,0,0.87)',
            border: '1px solid rgba(201,168,76,0.4)',
            borderRadius: 10,
            padding: '16px 28px',
            textAlign: 'center',
            zIndex: 200,
            minWidth: 240,
          }}
        >
          <h3
            style={{
              fontFamily: 'var(--font-display)',
              color: '#c9a84c',
              fontSize: 16,
              marginBottom: 4,
            }}
          >
            {title}
          </h3>
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.55)' }}>{body}</p>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
