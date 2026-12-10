import { useState } from 'react'
import { areaKeyFrom, areaLabel, duplicateAreaNames, sameAreaName } from './poi-labels'
import { useMapAreas } from './technical-hooks'

export const NEW_AREA_VALUE = '__new__'
const AREA_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

/**
 * The area step shared by "Thêm bản đồ" and "Quét bản đồ bằng robot": an existing area, or a new one whose key is
 * generated from its name, with the same name/key checks the server makes so a clash shows before the press.
 * `onChange` runs after every edit so the owning dialog can drop a stale refusal and its request id.
 */
export function useAreaChoice(initialAreaKey: string | undefined, onChange: () => void) {
  const areas = useMapAreas()
  const [choice, setChoice] = useState<string>(initialAreaKey ?? NEW_AREA_VALUE)
  const [newName, setNewName] = useState('')
  const [newKey, setNewKey] = useState('')
  const [keyEdited, setKeyEdited] = useState(false)

  const isNew = choice === NEW_AREA_VALUE
  const existing = !isNew ? areas.data?.find(area => area.areaKey === choice) : undefined
  const takenNameArea = isNew && newName.trim() ? areas.data?.find(area => sameAreaName(area.displayName, newName)) : undefined
  const matchingKeyArea = isNew && newKey ? areas.data?.find(area => area.areaKey === newKey) : undefined
  const invalidNewKey = isNew && Boolean(newKey) && !AREA_KEY_PATTERN.test(newKey)
  const hasProblem = Boolean(matchingKeyArea) || Boolean(takenNameArea) || invalidNewKey

  const ready = !areas.isPending && !areas.isError && (isNew
    ? Boolean(newName.trim() && newKey && !hasProblem)
    : Boolean(existing))

  return {
    areas,
    choice,
    isNew,
    newName,
    newKey,
    existing,
    takenNameArea,
    matchingKeyArea,
    invalidNewKey,
    ready,
    /** The line beside the action button while nothing else explains why it is grey. */
    missing: ready || hasProblem ? null : isNew ? 'Nhập tên khu vực.' : 'Chọn khu vực.',
    /** The area named in the description when the dialog was opened for one area ("Tải phiên bản mới"). */
    targetName: initialAreaKey && existing
      ? areaLabel(existing.displayName, existing.areaKey, duplicateAreaNames((areas.data ?? []).map(area => ({ areaKey: area.areaKey, name: area.displayName }))))
      : null,
    /** The area as the server expects it; only call once `ready`. */
    value: () => isNew
      ? { isNew: true as const, areaKey: newKey, displayName: newName.trim() }
      : { isNew: false as const, areaKey: existing!.areaKey, displayName: existing!.displayName },
    choose: (next: string) => {
      setChoice(next)
      if (next !== NEW_AREA_VALUE) {
        setNewName('')
        setNewKey('')
        setKeyEdited(false)
      }
      onChange()
    },
    changeName: (value: string) => {
      setNewName(value)
      if (!keyEdited) setNewKey(areaKeyFrom(value))
      onChange()
    },
    changeKey: (value: string) => {
      setNewKey(value)
      setKeyEdited(true)
      onChange()
    },
  }
}

export type AreaChoice = ReturnType<typeof useAreaChoice>
