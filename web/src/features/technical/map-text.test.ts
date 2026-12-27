import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/client'
import { mapUploadFieldErrors } from './map-text'

describe('map upload errors', () => {
  it('shows a duplicate package beside the file with the area and version from the server', () => {
    const body = JSON.stringify({ message: 'Gói này đã được tải lên ở Thư viện · v2.', errors: { code: 'MAP_PACKAGE_DUPLICATE', fields: null } })

    expect(mapUploadFieldErrors(new ApiError(409, body))).toEqual({ package: 'Gói này đã được tải lên ở Thư viện · v2.' })
  })

  it('translates English map package, YAML and PGM validation errors to Vietnamese', () => {
    const zipError = JSON.stringify({
      errors: { package: ['A map package must contain one root-level ROS YAML file and its referenced PGM image only.'] },
    })
    expect(mapUploadFieldErrors(new ApiError(400, zipError))).toEqual({
      package: 'Gói bản đồ chỉ được chứa đúng 1 tệp .yaml và 1 tệp ảnh .pgm ở thư mục gốc của ZIP.',
    })

    const yamlFieldError = JSON.stringify({
      errors: { metadata: ["The ROS map YAML property 'resolution' is required."] },
    })
    expect(mapUploadFieldErrors(new ApiError(400, yamlFieldError))).toEqual({
      package: "Tệp .yaml thiếu thuộc tính bắt buộc 'resolution'.",
    })
  })
})
