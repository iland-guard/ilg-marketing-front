import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react'

type Tone = 'success' | 'warning' | 'progress'

const LOOK: Record<Tone, { ring: string; icon: string }> = {
  success: { ring: 'bg-green-400/12 ring-green-400/30', icon: 'text-green-400' },
  warning: { ring: 'bg-amber-300/10 ring-amber-300/30', icon: 'text-amber-300' },
  progress: { ring: 'bg-sentra-blue/10 ring-sentra-blue/30', icon: 'text-sentra-blue-2' },
}

type Action = { label: string; onClick?: () => void; href?: string }

/** One state of the purchase: an icon, a title, a short text and what to do next. */
export function PayStatus({
  tone,
  title,
  text,
  note,
  action,
  secondary,
  children,
}: {
  tone: Tone
  title: string
  text?: string
  /** A fact worth stating, e.g. that nothing was charged. Only when it is verified. */
  note?: string
  action?: Action
  secondary?: Action
  children?: ReactNode
}) {
  const look = LOOK[tone]
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'progress' ? Loader2 : AlertTriangle
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'status'}
      aria-live="polite"
      className="px-1 py-3 text-center"
    >
      <span
        className={`mx-auto mb-5 grid size-16 place-items-center rounded-full ring-1 ${look.ring}`}
      >
        <Icon
          className={`size-8 ${look.icon} ${tone === 'progress' ? 'animate-spin' : ''}`}
          aria-hidden
        />
      </span>
      <p className="text-xl font-bold leading-snug">{title}</p>
      {text && (
        <p className="mx-auto mt-2 max-w-[30ch] text-sm leading-relaxed text-sentra-muted">
          {text}
        </p>
      )}
      {note && (
        <p className="mx-auto mt-3 inline-flex rounded-full bg-white/5 px-3 py-1 text-xs text-sentra-muted">
          {note}
        </p>
      )}
      {children}
      {action && <ActionButton action={action} className="sentra-btn-primary mt-6 h-12 w-full" />}
      {secondary && (
        <ActionButton
          action={secondary}
          className="mt-3 w-full cursor-pointer py-2 text-sm text-sentra-muted underline-offset-4 hover:underline"
        />
      )}
    </div>
  )
}

function ActionButton({ action, className }: { action: Action; className: string }) {
  return action.href ? (
    <a href={action.href} className={`${className} inline-flex items-center justify-center`}>
      {action.label}
    </a>
  ) : (
    <button type="button" onClick={action.onClick} className={className}>
      {action.label}
    </button>
  )
}
