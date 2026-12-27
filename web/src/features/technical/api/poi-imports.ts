import { apiClient } from '../../../api/client'
import type { ApiResponse } from '../../../api/contracts/shared'

export type PoiImportAction = 'CREATE' | 'NEW_REVISION' | 'NO_CHANGE'
export type PoiImportPreviewFile = {
  fileName: string; fileSha256: string; poiId: string | null; name: string | null
  x: number | null; y: number | null; yaw: number | null; verified: boolean | null
  action: PoiImportAction | null; errorCode: string | null; errorMessage: string | null
}
/** Whether the chosen robot may record a pass on the chosen map; when it may not, verified files go to the queue. */
export type PoiImportRobotReadiness = { ready: boolean; code: string | null; message: string | null }
/** `robotReadiness` is optional only for an older server that did not send it. */
export type PoiImportPreview = { mapVersionId: string; robotCode: string; canImport: boolean; files: PoiImportPreviewFile[]; robotReadiness?: PoiImportRobotReadiness | null }
export type PoiImportResult = {
  requestId: string; mapVersionId: string; createdProposalIds: string[]; updatedProposalIds: string[]
  files: { fileName: string; poiId: string; action: PoiImportAction; verified: boolean; proposalId: string; proposalRevisionId: string }[]
}
type PoiImportInput = { mapVersionId: string; robotCode: string; files: File[] }

function poiImportForm({ mapVersionId, robotCode, files }: PoiImportInput) {
  const formData = new FormData()
  formData.set('mapVersionId', mapVersionId)
  formData.set('robotCode', robotCode)
  for (const file of files) formData.append('files', file)
  return formData
}

export const poiImportsApi = {
  previewPoiImport: (input: PoiImportInput) =>
    apiClient<ApiResponse<PoiImportPreview>>('/api/technical/poi-imports/preview', { method: 'POST', formData: poiImportForm(input) }).then(response => response.data!),
  importPoiFiles: ({ requestId, evidenceNote, ...input }: PoiImportInput & { requestId: string; evidenceNote: string }) => {
    const formData = poiImportForm(input)
    formData.set('requestId', requestId)
    formData.set('evidenceNote', evidenceNote)
    return apiClient<ApiResponse<PoiImportResult>>('/api/technical/poi-imports', { method: 'POST', formData }).then(response => response.data!)
  },
}
