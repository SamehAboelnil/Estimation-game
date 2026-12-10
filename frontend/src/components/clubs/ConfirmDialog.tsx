import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../ui/alert-dialog'

/** What a confirm dialog asks and does. The safe button is on the left. */
export interface Confirm {
  text: string
  safe: string
  danger: string
  run: () => void
}

/** Two-button confirm; closes on either button. */
export function ConfirmDialog({ confirm, onClose }: { confirm: Confirm | null; onClose: () => void }) {
  return (
    <AlertDialog open={confirm !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <AlertDialogContent style={{ background: '#141414', color: '#e4e4e7', border: '1px solid #333' }}>
        <AlertDialogHeader>
          <AlertDialogTitle className="sr-only">{confirm?.danger}</AlertDialogTitle>
          <AlertDialogDescription data-testid="confirm-text" style={{ color: '#e4e4e7', fontSize: 15 }}>
            {confirm?.text}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row justify-between gap-3">
          <AlertDialogCancel className="flex-1" style={{ minHeight: 44 }}>{confirm?.safe}</AlertDialogCancel>
          <AlertDialogAction
            className="flex-1" style={{ minHeight: 44, background: '#b91c1c', color: '#fff' }}
            onClick={() => confirm?.run()}
          >
            {confirm?.danger}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
