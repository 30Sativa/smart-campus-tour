import { useState } from 'react'
import { notify } from '../../components/ui/toast-store'
import { technicalApi } from './api/technical'
import { mapText } from './technical-format'
import { errorText } from '../../api/error-text'

/**
 * Fetches a version's stored package and saves it under the name the server sends with it (its stored package file
 * name), so the file copied to the MiniPC is exactly the one the checksum names. Shared by `MapPackageDownloadButton` and the
 * map list's "..." menu, which closes on the press and shows the error on the area's row instead.
 */
export function useMapPackageDownload() {
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const download = async (mapVersionId: string, fileName: string) => {
    setState({ busy: true, error: null })
    try {
      const blob = await technicalApi.getMapPackage(mapVersionId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = fileName
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      notify({ tone: 'info', title: mapText.downloadedToast(fileName) })
      setState({ busy: false, error: null })
    } catch (cause) {
      setState({ busy: false, error: errorText(cause) })
    }
  }
  return { ...state, download }
}
