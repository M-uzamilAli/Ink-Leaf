import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

/** A slip of paper laid over the desk. The browser's own dialog handles focus and Escape. */
export function Sheet({ title, onClose, held, children }: { title: string; onClose: () => void; /** Cannot be put away yet. */ held?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    if (!el.open) el.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onClose={onClose}
      onCancel={(e) => held && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !held && ref.current?.close()}
    >
      <div className="sheet-body">
        <header>
          <h2>{title}</h2>
          <button className="plain icon" aria-label="Close" disabled={held} onClick={() => ref.current?.close()}>
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
