import { Bot, GraduationCap, MapPin, School, Wallet } from 'lucide-react'
import { AiChatPanel, type AiPrefill, type AiTopic, type AiWelcome } from './StudentAiAssistant'
import { useLiveStudentAiChat } from '../ai/use-live-student-ai-chat'
import { MAX_QUESTION_LENGTH } from '../ai/student-ai-api'

// Every question below is one the approved content pack answers (ai-assistant/content/campus).
const ADMISSION_2026 = ['Học phí năm 2026 bao nhiêu?', 'Điểm chuẩn năm 2026 là bao nhiêu?', 'Trường có học bổng gì?']
/** While waiting there is no stop yet: admission and school questions. */
const WAITING_SUGGESTIONS = [...ADMISSION_2026, 'OJT là gì?']
const TOUR_SUGGESTIONS = ['Robot dùng cảm biến gì?', 'Chuyến tham quan kéo dài bao lâu?']

const TOPICS: AiTopic[] = [
  { icon: <GraduationCap size={18} />, label: 'Ngành học', question: 'Trường có những ngành nào?' },
  { icon: <Wallet size={18} />, label: 'Học phí', question: 'Học phí năm 2026 bao nhiêu?' },
  { icon: <Bot size={18} />, label: 'Robot', question: 'Robot dẫn đường hoạt động thế nào?' },
  { icon: <School size={18} />, label: 'Đời sống', question: 'Đời sống sinh viên ở trường thế nào?' },
]

/** Suggestions for the moment: the stop the robot is at first, then the tour and 2026 admission. */
function aiSuggestions(waiting: boolean, poiName?: string): string[] {
  if (waiting) return WAITING_SUGGESTIONS
  return [...(poiName ? [`${poiName} có gì đặc biệt?`] : []), ...TOUR_SUGGESTIONS, ...ADMISSION_2026.slice(0, 2)]
}

function aiWelcome(poiName?: string): AiWelcome {
  return {
    title: 'Chào bạn! Mình là trợ lý AI của chuyến tham quan.',
    intro: 'Hỏi mình về ngành học, tuyển sinh 2026, đời sống sinh viên, robot dẫn đường hoặc điểm đang xem. Chọn một chủ đề để bắt đầu:',
    topics: poiName
      ? [{ icon: <MapPin size={18} />, label: 'Điểm đang xem', question: `${poiName} có gì đặc biệt?` }, ...TOPICS.slice(0, 3)]
      : TOPICS,
  }
}

export type LiveStudentAiChat = ReturnType<typeof useLiveStudentAiChat>

type Props = {
  tourId: string
  shared?: boolean
  /** The stop the robot is at, for the context label only: the backend snapshots the POI itself (§7.1). */
  poiName?: string
  /** The page's own conversation, so what was asked in the waiting room is still there once the Tour runs. */
  chat?: LiveStudentAiChat
  /** In the waiting room: school questions are suggested and the label says there is no stop yet. */
  waiting?: boolean
  /** ADR-0091: "Hỏi AI" on a stop writes a question into the box; the viewer sends it. */
  prefill?: AiPrefill | null
}

/**
 * Private Q&A for an invited Student session while the Tour is RUNNING, and in the waiting room from 15 minutes
 * before the start (docs/architecture.md §7.1). Voice input stays off until server-side STT exists: browser speech
 * recognition may send audio to a third party, which the privacy rules do not allow by default.
 */
export function LiveStudentAiAssistant(props: Props) {
  return props.chat ? <ChatView {...props} chat={props.chat} /> : <OwnChat {...props} />
}

function OwnChat(props: Props) {
  const chat = useLiveStudentAiChat(props.tourId)
  return <ChatView {...props} chat={chat} />
}

function ChatView({ shared = false, poiName, chat, waiting = false, prefill }: Props & { chat: LiveStudentAiChat }) {
  const { messages, isTyping, askAi, retry } = chat
  return (
    <AiChatPanel
      messages={messages}
      isTyping={isTyping}
      askAi={askAi}
      retry={retry}
      contextLabel={waiting ? 'Trường và chuyến tham quan' : poiName || 'Chuyến tham quan'}
      suggestions={aiSuggestions(waiting, poiName)}
      welcome={aiWelcome(waiting ? undefined : poiName)}
      shared={shared}
      maxLength={MAX_QUESTION_LENGTH}
      prefill={prefill}
      compact={!waiting}
    />
  )
}
