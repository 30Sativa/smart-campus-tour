import { AccountProfile } from '../../features/account/AccountProfile'
import { ConsolePage } from '../../components/ui/ConsolePage'

export default function AdminProfilePage() {
  return (
    <ConsolePage>
      <AccountProfile description="Xem tài khoản quản trị, sửa họ tên, ảnh đại diện và đổi mật khẩu." />
    </ConsolePage>
  )
}
