import { ROLE_LABEL, roleTags, type Role, type Title } from '@/lib/roles'

const ROSTER_LABELS: Record<string, string> = {
  superadmin: 'SA',
  admin: 'ADM',
  coaching: 'CO',
  fitness: 'FIT',
  welfare: 'WEL',
  equipment: 'EQP',
  training: 'TRG',
  finemaster: 'FIN',
}

/**
 * The role next to a player's name, as chips: their titles (Coaching, Fitness,
 * ..., Finemaster), each tinted its own colour (`.liga-role-<title>`), or a
 * grey Admin chip for an untitled admin, plus the superadmin's shimmering
 * purple chip (`.liga-role-super`). Untitled players get nothing. `onAccent`
 * (your own green squad card) turns the chips white so they don't clash with the green.
 */
export function RoleTag({
  role,
  titles,
  onAccent = false,
  className = '',
  roster = false,
}: {
  role?: Role | null
  titles?: readonly Title[] | null
  onAccent?: boolean
  className?: string
  /** Compact labels are available only in the Squad roster's constrained name row. */
  roster?: boolean
}) {
  const tags = roleTags(role, titles ?? [])
  const label = (key: string, text: string) => roster ? (
    <>
      <span className="liga-roster-role-full" aria-hidden>{text}</span>
      <span className="liga-roster-role-short" aria-hidden>{ROSTER_LABELS[key]}</span>
      <span className="sr-only">{text}</span>
    </>
  ) : text
  if (role !== 'superadmin' && tags.length === 0) return null
  return (
    <span className={`liga-role-tags ${roster ? 'liga-roster-roles ' : ''}${className}`} data-count={roster ? tags.length + (role === 'superadmin' ? 1 : 0) : undefined}>
      {role === 'superadmin' && (
        <span className="liga-role-tag liga-role-super" title={roster ? ROLE_LABEL.superadmin : undefined}>
          <span className="relative">{label('superadmin', ROLE_LABEL.superadmin)}</span>
        </span>
      )}
      {tags.map(({ key, label: text }) => (
        <span
          key={key}
          title={roster ? text : undefined}
          className={`liga-role-tag liga-role-chip${key === 'admin' ? '' : ` liga-role-${key}`}${onAccent ? ' liga-role-chip-accent' : ''}`}
        >
          {label(key, text)}
        </span>
      ))}
    </span>
  )
}
