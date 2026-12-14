import { useEffect, type ReactNode } from 'react'

/**
 * A bottom sheet on a phone, a centred window on a wide screen. A plain overlay
 * and not <dialog>: the bank's own 3-D Secure window has to be able to sit above it.
 */
export function Sheet({
  title,
  subtitle,
  closeLabel,
  onClose,
  children,
}: {
  title: string
  subtitle: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm md:items-center md:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-sentra-line bg-sentra-bg-2 p-5 pb-8 shadow-2xl md:rounded-3xl"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-sentra-line md:hidden" />
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-bold">{title}</p>
            <p className="text-sm text-sentra-muted">{subtitle}</p>
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full bg-sentra-panel text-xl"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
