import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { ListChecks } from 'lucide-react'
import { StatTile } from '../../components/ui/ConsolePrimitives'
import { toneClass } from '../../components/ui/status-tone'
import { Note, ToneBadge, ToneScaleProvider } from './TechnicalUi'
import { overviewTextClass, overviewToneClass } from './overview-palette'

const classesOf = (value: string) => value.split(' ')

describe('Technical overview palette', () => {
  it('draws chips and notes in the overview palette only inside its provider', () => {
    render(<>
      <ToneBadge tone="ok">Chung</ToneBadge>
      <ToneScaleProvider value={overviewToneClass}>
        <ToneBadge tone="ok">Trực tuyến</ToneBadge>
        <ToneBadge tone="danger">Ngoại tuyến</ToneBadge>
        <Note tone="warn">Dữ liệu cũ</Note>
      </ToneScaleProvider>
    </>)
    expect(screen.getByText('Chung')).toHaveClass(...classesOf(toneClass.ok))
    expect(screen.getByText('Trực tuyến')).toHaveClass(...classesOf(overviewToneClass.ok))
    expect(screen.getByText('Ngoại tuyến')).toHaveClass(...classesOf(overviewToneClass.danger))
    expect(screen.getByText('Dữ liệu cũ')).toHaveClass(...classesOf(overviewToneClass.warn))
  })

  it('lets a stat tile take the page tone colour and keeps the shared one otherwise', () => {
    render(<MemoryRouter>
      <StatTile icon={ListChecks} label="Riêng" value={2} tone="danger" toneClassName={overviewTextClass.danger} />
      <StatTile icon={ListChecks} label="Chung" value={2} tone="danger" />
    </MemoryRouter>)
    expect(screen.getByText('Riêng')).toHaveClass(overviewTextClass.danger)
    expect(screen.getByText('Chung')).toHaveClass('text-[#b23e31]')
  })
})
