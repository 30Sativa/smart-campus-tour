import { useState } from 'react'
import { useSetRobotNav } from './technical-hooks'
import { apiErrorCode, errorText } from '../../api/error-text'
import type { PhysicalRobotOption } from '../robots/api/robots'

const navGateReasons: Record<string, string> = {
  NAV_NO_MAP: 'Robot chưa được gán bản đồ.',
  NAV_MAPPING: 'Robot đang quét bản đồ, chưa bật dẫn đường được.',
  NAV_BUSY: 'Robot đang bận, chưa bật dẫn đường được.',
}

export const navErrorReason = (code: string | null | undefined, message: string | null | undefined) => {
  const firstLine = message?.split(/\r?\n/).find(line => line.trim())?.trim()
  if (firstLine) return firstLine
  if (code && navGateReasons[code]) return navGateReasons[code]
  return code || 'Lỗi không xác định'
}

export function useRobotNav(robot: PhysicalRobotOption) {
  const setNav = useSetRobotNav()
  const navStateKey = `${robot.id}:${robot.rowVersion}:${String(robot.navActive)}:${robot.openNavCommandKind ?? ''}`
  const [nav409, setNav409] = useState<{ key: string; reason: string } | null>(null)
  const active409 = nav409?.key === navStateKey ? nav409.reason : null

  const gateBlocked = !robot.navActive && robot.navStartGate?.allowed === false
  const gateReason = gateBlocked
    ? (robot.navStartGate?.reasonCode ? (navGateReasons[robot.navStartGate.reasonCode] ?? robot.navStartGate.reasonCode) : 'Chưa bật dẫn đường được lúc này.')
    : null
  const disabledReason = active409 ?? gateReason
  const starting = robot.openNavCommandKind === 'StartNav' || (setNav.isPending && setNav.variables?.active === true)
  const busy = Boolean(robot.openNavCommandKind) || setNav.isPending

  const startNav = () => {
    setNav409(null)
    setNav.mutate(
      { id: robot.id, robotCode: robot.robotCode, active: true },
      {
        onError: error => {
          const code = apiErrorCode(error)
          if (code && navGateReasons[code]) setNav409({ key: navStateKey, reason: navGateReasons[code] })
        },
      },
    )
  }

  const stopNav = (onSuccess?: () => void) => {
    setNav.mutate({ id: robot.id, robotCode: robot.robotCode, active: false }, { onSuccess })
  }

  return {
    setNav,
    active409,
    disabledReason,
    busy,
    starting,
    error: setNav.isError && !active409 ? errorText(setNav.error) : null,
    startNav,
    stopNav,
  }
}
