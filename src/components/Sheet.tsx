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
  subtitle?: string
  closeLabel: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [])

  // Only the X closes it: a stray tap must not drop a card being typed.
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/70 backdrop-blur-sm md:items-center md:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[92dvh] w-full max-w-[400px] overflow-y-auto rounded-t-2xl border border-[#243250] bg-[#0d1424] p-5 pb-7 text-start shadow-2xl md:rounded-2xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-bold">{title}</p>
            {subtitle && <p className="text-sm text-sentra-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full bg-[#151f35] text-lg text-sentra-muted"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
