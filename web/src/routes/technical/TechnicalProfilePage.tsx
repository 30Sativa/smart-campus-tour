import { AccountProfile } from '../../features/account/AccountProfile'
import { TechnicalPage } from '../../features/technical/TechnicalUi'

export default function TechnicalProfilePage() {
  return (
    <TechnicalPage>
      <AccountProfile description="Xem tài khoản kỹ thuật, sửa họ tên, ảnh đại diện và đổi mật khẩu." />
    </TechnicalPage>
  )
}
