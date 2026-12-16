import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { AccountProfile } from '../../features/account/AccountProfile'
import { ProfileFacts, ProfileSection } from '../../features/account/AccountSettings'
import { useRepRegistration, useRepRegistrations } from '../../features/representative/representative-hooks'
import { RegistrationCard } from '../../features/representative/components/RegistrationCard'
import { RepPage } from '../../features/representative/components/RepUi'
import { readRepError } from '../../features/representative/rep-format'
import { buttonClass } from '../../components/ui/ui-classes'

/**
 * The Representative's "Hồ sơ của tôi": the same account page as every role,
 * plus what only a Representative has: the contact details of their latest
 * registration (each registration carries its own) and their recent registrations.
 */
export default function RepProfilePage() {
  const recent = useRepRegistrations({ size: 5, sort: '-submittedAt' })
  const latest = recent.data?.data[0]
  const contact = useRepRegistration(latest?.id)
  const items = recent.data?.data ?? []
  const loading = recent.isPending || (Boolean(latest) && contact.isPending)
  const failure = recent.isError ? recent.error : contact.isError ? contact.error : null

  return (
    <RepPage>
      <AccountProfile description="Xem tài khoản, sửa họ tên, ảnh đại diện, đổi mật khẩu và xem thông tin liên hệ theo đăng ký gần nhất.">
        <ProfileSection title="Thông tin liên hệ"
          note={latest ? `Theo đăng ký gần nhất (${latest.tourName}). Mỗi đăng ký mang thông tin liên hệ riêng; cập nhật khi gửi hoặc sửa đăng ký.` : undefined}>
          {loading ? (
            <div className="ui-bone h-16 rounded-xl" />
          ) : failure ? (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-[#b23e31]">Chưa tải được thông tin liên hệ. {readRepError(failure).message}</p>
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => void (recent.isError ? recent.refetch() : contact.refetch())}>Thử lại</button>
            </div>
          ) : latest ? (
            <ProfileFacts items={[
              { label: 'Họ tên người liên hệ', value: contact.data?.contactName || '-' },
              { label: 'Trường / đơn vị', value: latest.schoolName || '-' },
              { label: 'Email liên hệ', value: contact.data?.contactEmail || '-' },
            ]} />
          ) : (
            <p className="text-sm text-[#64748b]">Thông tin liên hệ sẽ hiện sau khi bạn gửi đăng ký đầu tiên.</p>
          )}
        </ProfileSection>

        <ProfileSection title="Đăng ký gần đây" note="Năm đăng ký gửi gần nhất."
          action={<Link to="/dai-dien/dang-ky" className={buttonClass('secondary', 'sm')}>Đăng ký của tôi<ChevronRight size={14} aria-hidden="true" /></Link>}>
          {recent.isPending ? (
            <div className="ui-bone h-16 rounded-xl" />
          ) : recent.isError ? (
            <p className="text-sm text-[#b23e31]">Chưa tải được danh sách đăng ký.</p>
          ) : items.length ? (
            <div className="rep-reg-list">{items.map((registration) => <RegistrationCard key={registration.id} registration={registration} />)}</div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-[#64748b]">Bạn chưa có đăng ký nào.</p>
              <Link to="/dai-dien/buoi" className={buttonClass('primary', 'sm')}>Xem buổi tham quan</Link>
            </div>
          )}
        </ProfileSection>
      </AccountProfile>
    </RepPage>
  )
}
