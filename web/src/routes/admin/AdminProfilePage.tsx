import { AccountProfile } from '../../features/account/AccountProfile'
import { AdminPage } from '../../features/administration/AdminUi'

export default function AdminProfilePage() {
  return (
    <AdminPage>
      <AccountProfile description="Xem tài khoản quản trị, sửa họ tên, ảnh đại diện và đổi mật khẩu." />
    </AdminPage>
  )
}
