import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router'
import { ListChecks } from 'lucide-react'
import { StatTile } from '../../components/ui/ConsolePrimitives'
import { toneClass } from '../../components/ui/status-tone'
import { Note, TechnicalPage } from './TechnicalUi'
import { overviewTextClass, overviewToneClass } from './overview-palette'
import { ToneScaleProvider } from '../../components/ui/tone-scale'
import { ToneBadge } from '../../components/ui/ToneBadge'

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

  it('draws every chip on a Technical page as the demo dot chip: blue, slate, or red for a failure', () => {
    render(<>
      <ToneBadge tone="ok">Ngoài trang</ToneBadge>
      <TechnicalPage>
        <ToneBadge tone="ok">Sẵn sàng</ToneBadge>
        <ToneBadge tone="warn">Chưa sẵn sàng</ToneBadge>
        <ToneBadge tone="danger">Không đạt</ToneBadge>
      </TechnicalPage>
    </>)
    const ready = screen.getByText('Sẵn sàng')
    expect(ready).toHaveClass('rounded-full', 'border', 'bg-[#f1f8fe]', 'text-[#285c7d]')
    expect(ready.querySelector('[aria-hidden="true"].rounded-full')).toHaveClass('bg-current')
    // No amber or green chip: a warning is slate, only a failure is red.
    expect(screen.getByText('Chưa sẵn sàng')).toHaveClass('bg-[#f6f8fb]', 'text-[#475569]')
    expect(screen.getByText('Không đạt')).toHaveClass('bg-[#fff4f2]', 'text-[#b23e31]')
    // Staff and Admin pages keep the shared chip.
    expect(screen.getByText('Ngoài trang')).toHaveClass(...classesOf(toneClass.ok))
    expect(screen.getByText('Ngoài trang').querySelector('[aria-hidden="true"]')).toBeNull()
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
