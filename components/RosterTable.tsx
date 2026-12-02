'use client'

import { useEffect, useRef, useState } from 'react'
import type { LeaderboardRow } from './SeasonStats'
import {
  CardsCell,
  goalTypeColumns,
  statColumns,
  statValue,
  TrainingAttendance,
  type RosterPlayer,
} from './RosterList'
import { sortPositions } from '@/lib/constants'
import { nameParts } from '@/lib/names'
import { RoleTag } from './RoleTag'

// Headline stats first; the goal-type breakdown (FG/PC/PS) follows as a muted group
const STATS = [
  { key: 'G', title: 'Goals' },
  { key: 'A', title: 'Assists' },
  { key: 'CS', title: 'Clean sheets (keepers)' },
  { key: 'POTM', title: 'Player of the Match wins' },
  { key: 'APP', title: 'Appearances' },
] as const
const GOAL_TYPES = [
  { key: 'FG', title: 'Field goals' },
  { key: 'PC', title: 'Penalty corner goals' },
  { key: 'PS', title: 'Penalty stroke goals' },
] as const

type SortKey = 'name' | 'number' | 'training' | (typeof STATS)[number]['key'] | (typeof GOAL_TYPES)[number]['key']
type Sort = { key: SortKey; desc: boolean }

/**
 * Desktop (lg+) Squad roster: one row per player with each stat in its own
 * sortable column, so players compare down a column instead of across a card.
 * Touch layouts use the RosterList cards; props match RosterList.
 */
export default function RosterTable<T extends RosterPlayer>({
  players,
  myPlayerId,
  onSelect,
  statsMap,
  recorded,
  trainingAttendance,
  trainingTotal,
}: {
  players: T[]
  myPlayerId: string | null
  onSelect?: (player: T) => void
  statsMap?: Map<string, LeaderboardRow>
  /** What the season recorded — picks the stat columns */
  recorded?: readonly string[]
  trainingAttendance?: Record<string, number>
  trainingTotal?: number
}) {
  // Only the columns this season has, for any position
  const shown = STATS.filter((s) => statColumns(['MID', 'GK'], recorded).includes(s.key))
  const types = GOAL_TYPES.filter((s) => goalTypeColumns(['MID'], recorded).includes(s.key))
  const appliesTo = (p: T) => [...statColumns(p.position, recorded), ...goalTypeColumns(p.position, recorded)]
  const showCards = !recorded || recorded.includes('cards')
  const [sort, setSort] = useState<Sort>({ key: 'name', desc: false })
  const tableRef = useRef<HTMLTableElement>(null)

  useEffect(() => {
    const table = tableRef.current
    if (!table) return

    function alignRoles() {
      const range = document.createRange()
      const widths = Array.from(table?.querySelectorAll<HTMLElement>('.liga-roster-name') ?? [], (name) => {
        range.selectNodeContents(name)
        // A wrapped name's flex item can be wider than any of its text lines.
        const unusedWidth = Math.max(0, name.getBoundingClientRect().right - range.getBoundingClientRect().right)
        return { identity: name.parentElement, unusedWidth }
      })
      for (const { identity, unusedWidth } of widths) {
        identity?.style.setProperty('--roster-name-unused-width', `${unusedWidth}px`)
      }
    }

    const observer = new ResizeObserver(alignRoles)
    observer.observe(table)
    document.fonts.addEventListener('loadingdone', alignRoles)
    alignRoles()
    return () => {
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', alignRoles)
    }
  }, [players])

  // -1 = doesn't apply (e.g. CS for outfielders, no jersey number): always sorted last
  const valueOf = (p: T, key: SortKey): number => {
    if (key === 'number') return p.jersey_number ?? -1
    if (key === 'training') return trainingAttendance?.[p.id] ?? 0
    const row = statsMap?.get(p.id)
    if (!row || !appliesTo(p).includes(key)) return -1
    return statValue(row, key)
  }
  const byName = (a: T, b: T) => a.full_name.toLowerCase().localeCompare(b.full_name.toLowerCase())

  const rows = [...players].sort((a, b) => {
    if (sort.key === 'name') {
      // Default A–Z matches the cards: your own row first
      if (!sort.desc && a.id === myPlayerId) return -1
      if (!sort.desc && b.id === myPlayerId) return 1
      return sort.desc ? byName(b, a) : byName(a, b)
    }
    const va = valueOf(a, sort.key)
    const vb = valueOf(b, sort.key)
    if (va < 0 !== vb < 0) return va < 0 ? 1 : -1
    return (sort.desc ? vb - va : va - vb) || byName(a, b)
  })

  // Stats start biggest-first; name and number start ascending
  function sortBy(key: SortKey) {
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' && key !== 'number' }))
  }

  const header = (key: SortKey, label: string, title: string, align: 'left' | 'right', extra = '') => {
    const active = sort.key === key
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}
        className={`px-2 py-2 font-medium ${align === 'right' ? 'text-right' : 'text-left'} ${extra}`}
      >
        <button
          type="button"
          onClick={() => sortBy(key)}
          title={title}
          className={`inline-flex min-h-[32px] items-center gap-1 uppercase tracking-wide transition hover:text-white ${
            active ? 'text-white' : ''
          }`}
        >
          {label}
          <span aria-hidden className={active ? '' : 'invisible'}>
            {sort.desc ? '↓' : '↑'}
          </span>
        </button>
      </th>
    )
  }

  return (
    <div className="liga-roster-table overflow-x-auto">
      <table ref={tableRef} className="w-full border-collapse text-sm">
        <thead className="liga-meta border-b border-surface-border text-xs text-slate-400">
          <tr>
            {header('number', '#', 'Jersey number', 'right')}
            {header('name', 'Player', 'Name', 'left', 'w-full')}
            {trainingTotal != null && header('training', 'TRG %', 'Training attendance', 'right', 'w-px whitespace-nowrap')}
            <th scope="col" className="px-2 py-2 text-left font-medium uppercase tracking-wide">
              Pos
            </th>
            {shown.map((s) => header(s.key, s.key, s.title, 'right'))}
            {/* Goal types: the breakdown of G — smaller and greyer */}
            {types.map((s, i) => header(s.key, s.key, s.title, 'right', `text-[10px] text-slate-500 ${i === 0 ? 'border-l border-surface-border' : ''}`))}
            {showCards && (
              <th scope="col" className="px-2 py-2 text-left font-medium uppercase tracking-wide">
                Cards
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const isMe = p.id === myPlayerId
            const row = statsMap?.get(p.id)
            const applies = appliesTo(p)
            const name = (
              <span className="liga-roster-identity">
                <span className="liga-roster-name break-words">
                  {nameParts(p).map((part, i) => (
                    <span key={i} className={part.highlight ? 'font-semibold text-white' : 'font-normal text-slate-400'}>
                      {part.text}
                    </span>
                  ))}
                </span>
                <RoleTag role={p.role} titles={p.titles} />
                {isMe && <span className="sr-only"> (you)</span>}
              </span>
            )
            return (
              <tr
                key={p.id}
                onClick={onSelect ? () => onSelect(p) : undefined}
                className={`liga-roster-row border-b border-surface-border transition-colors ${
                  onSelect ? 'cursor-pointer hover:bg-white/[0.04]' : ''
                } ${isMe ? 'bg-brand/15' : ''} ${!p.is_active ? 'opacity-50' : ''}`}
              >
                <td className="liga-meta px-2 py-3 text-right tabular-nums text-slate-400">
                  {p.jersey_number ?? ''}
                </td>
                <th scope="row" className="w-full max-w-0 px-2 py-3 text-left font-normal">
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelect(p)
                      }}
                      className="block w-full text-left hover:underline"
                    >
                      {name}
                    </button>
                  ) : (
                    name
                  )}
                </th>
                {trainingTotal != null && (
                  <td className="liga-meta w-px whitespace-nowrap px-2 py-3 text-right">
                    <TrainingAttendance attended={trainingAttendance?.[p.id] ?? 0} total={trainingTotal} />
                  </td>
                )}
                <td className="liga-meta whitespace-nowrap px-2 py-3 text-xs text-slate-300">
                  {sortPositions(p.position).join(' ')}
                </td>
                {shown.map((s) => {
                  // Blank = doesn't apply to this player's positions; – = none yet
                  if (!applies.includes(s.key)) return <td key={s.key} className="px-2 py-3" />
                  const v = row ? statValue(row, s.key) : 0
                  return (
                    <td
                      key={s.key}
                      className={`px-2 py-3 text-right tabular-nums ${v > 0 ? 'font-medium text-white' : 'text-slate-500'}`}
                    >
                      {v > 0 ? v : '–'}
                    </td>
                  )
                })}
                {types.map((s, i) => {
                  if (!applies.includes(s.key)) return <td key={s.key} className={`px-2 py-3 ${i === 0 ? 'border-l border-surface-border' : ''}`} />
                  const v = row ? statValue(row, s.key) : 0
                  return (
                    <td
                      key={s.key}
                      className={`px-2 py-3 text-right text-xs tabular-nums ${v > 0 ? 'text-slate-300' : 'text-slate-600'} ${i === 0 ? 'border-l border-surface-border' : ''}`}
                    >
                      {v > 0 ? v : '–'}
                    </td>
                  )
                })}
                {showCards && <td className="liga-meta px-2 py-3">{row && <CardsCell row={row} />}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
