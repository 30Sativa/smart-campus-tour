/** The attributes of the panel a tab controls; every panel stays mounted so a draft survives a tab switch. */
export function studentPanel<K extends string>(idBase: string, key: K, selected: K) {
  return {
    role: 'tabpanel' as const,
    id: `${idBase}-panel-${key}`,
    'aria-labelledby': `${idBase}-tab-${key}`,
    hidden: selected !== key,
    className: `st-e-body st-e-body--${key}`,
  }
}
