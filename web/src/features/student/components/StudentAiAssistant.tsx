import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  Copy,
  Info,
  Lock,
  MapPin,
  RotateCcw,
  Users,
  Volume2,
} from 'lucide-react'
import type { AiChatMessage } from '../student-types'
import { AiAnswerText } from './AiAnswerText'
import { AiPromptBox } from './AiPromptBox'

type SpeechRecognitionLike = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  onstart: () => void
  onresult: (e: { results: { [key: number]: { [key: number]: { transcript: string } } } }) => void
  onerror: () => void
  onend: () => void
}

export type AiTopic = { icon: ReactNode; label: string; question: string }
export type AiWelcome = { title: string; intro: string; topics: AiTopic[] }

export interface AiChatPanelProps {
  messages: AiChatMessage[]
  isTyping: boolean
  askAi: (text: string) => Promise<void> | void
  retry?: (messageId: string) => Promise<void> | void
  contextLabel: string
  suggestions: string[]
  /** Browser speech recognition (demo only until server-side STT, plan step 22). */
  allowVoice?: boolean
  /** "Điểm xem chung": answers appear on the room's shared screen. */
  shared?: boolean
  maxLength?: number
  /** Shown instead of the greeting message until the first question: topic cards that ask a question. */
  welcome?: AiWelcome
  /** Uses a short composer and collapsible suggestions in the live Viewer. */
  compact?: boolean
  /** A question written into the box for the viewer, not sent; a new `id` writes it again. */
  prefill?: AiPrefill | null
}

export type AiPrefill = { id: number; text: string }

/** Presentational chat panel shared by the demo Tour page and the invited live Tour page. */
export function AiChatPanel({
  messages,
  isTyping,
  askAi,
  retry,
  contextLabel,
  suggestions,
  allowVoice = false,
  shared = false,
  maxLength = 500,
  welcome,
  compact = false,
  prefill,
}: AiChatPanelProps) {
  const [inputText, setInputText] = useState('')
  const [prefilled, setPrefilled] = useState<number | undefined>(undefined)
  if (prefill && prefill.id !== prefilled) {
    setPrefilled(prefill.id)
    setInputText(prefill.text.slice(0, maxLength))
  }
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isListening, setIsListening] = useState(false)
  const [speechError, setSpeechError] = useState<string | null>(null)
  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const suggestionsToggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const viewport = messagesEndRef.current?.parentElement
    if (!viewport) return
    let top = viewport.scrollHeight
    // A new answer can be taller than the thread: keep its question in view so it is read from the start.
    if (!isTyping && messages[messages.length - 1]?.sender === 'ai') {
      const rows = viewport.querySelectorAll('.st-msg')
      const question = rows[rows.length - 2]
      if (question) top = Math.min(top, viewport.scrollTop + question.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 8)
    }
    viewport.scrollTo?.({ top, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [messages, isTyping])

  useEffect(() => {
    if (!copiedId) return
    const timer = window.setTimeout(() => setCopiedId(null), 2000)
    return () => window.clearTimeout(timer)
  }, [copiedId])

  const copyAnswer = (msg: AiChatMessage) => {
    navigator.clipboard?.writeText(msg.text).then(() => setCopiedId(msg.id), () => undefined)
  }

  const started = messages.some(m => m.id !== 'welcome')
  const showWelcome = !started && !isTyping && welcome !== undefined
  const shown = showWelcome || (compact && started) ? messages.filter(m => m.id !== 'welcome') : messages
  const asked = new Set(messages.filter(m => m.sender === 'student').map(m => m.text))
  const openSuggestions = suggestions.filter(s => !asked.has(s))
  const last = messages[messages.length - 1]
  // After an out-of-scope answer the suggestions sit under it, so they are not repeated below.
  const suggestUnderLast = !isTyping && last?.sender === 'ai' && last.outOfScope === true && openSuggestions.length > 0
  const hasSuggestions = !showWelcome && !suggestUnderLast && openSuggestions.length > 0

  const handleSend = () => {
    if (!inputText.trim() || isTyping) return
    const text = inputText
    setInputText('')
    setSuggestionsOpen(false)
    void askAi(text)
  }

  const toggleSpeechRecognition = () => {
    setSpeechError(null)
    const windowWithSpeech = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike
      webkitSpeechRecognition?: new () => SpeechRecognitionLike
    }
    const SpeechRecognition = windowWithSpeech.SpeechRecognition || windowWithSpeech.webkitSpeechRecognition
    if (!SpeechRecognition) {
      setSpeechError('Trình duyệt này chưa hỗ trợ nhận giọng nói. Bạn gõ câu hỏi nhé!')
      return
    }
    try {
      const recognition = new SpeechRecognition()
      recognition.lang = 'vi-VN'
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      recognition.onstart = () => setIsListening(true)
      recognition.onresult = (event) => {
        setInputText(event.results[0][0].transcript)
        setIsListening(false)
      }
      recognition.onerror = () => {
        setIsListening(false)
        setSpeechError('Không nhận diện được giọng nói. Bạn có thể gõ văn bản nhé!')
      }
      recognition.onend = () => setIsListening(false)
      recognition.start()
    } catch {
      setIsListening(false)
      setSpeechError('Không thể khởi động micro. Vui lòng gõ tin nhắn.')
    }
  }

  return (
    <div className={compact ? 'st-ai st-ai--compact' : 'st-ai'}>
      <div className="st-ai__head">
        <span className="st-ai__logo" aria-hidden="true"><Bot size={18} /></span>
        <div className="st-ai__head-copy">
          <div className="st-ai__title">Trợ lý AI Campus</div>
          <div className="st-ai__chips">
            {shared
              ? <span className="st-ai__private"><Users size={12} aria-hidden="true" />Màn hình chung</span>
              : <span className="st-ai__private"><Lock size={12} aria-hidden="true" />Riêng tư 1-1</span>}
            <span className="st-ai__context" title={`Đang gắn ngữ cảnh: ${contextLabel}`}>
              <MapPin size={12} aria-hidden="true" />
              <span className="sr-only">Đang gắn ngữ cảnh: </span>
              <span className="st-ai__context-text">{contextLabel}</span>
            </span>
          </div>
          {shared && <p className="st-ai__ctx">Câu trả lời hiện trên màn hình chung nên cả phòng cùng thấy.</p>}
        </div>
      </div>

      <div className="st-ai__msgs" role="log" aria-label="Cuộc trò chuyện với Trợ lý AI" tabIndex={compact ? 0 : undefined}>
        {showWelcome && (
          <div className="st-ai__welcome">
            <span className="st-ai__welcome-icon" aria-hidden="true"><Bot size={22} /></span>
            <p className="st-ai__welcome-title">{welcome.title}</p>
            <p className="st-ai__welcome-intro">{welcome.intro}</p>
            <div className="st-ai__topics" role="group" aria-label="Chủ đề gợi ý">
              {welcome.topics.map(topic => (
                <button
                  key={topic.label}
                  type="button"
                  className="st-ai__topic"
                  onClick={() => void askAi(topic.question)}
                  disabled={isTyping}
                  aria-label={`${topic.label}: ${topic.question}`}
                >
                  <span className="st-ai__topic-icon" aria-hidden="true">{topic.icon}</span>
                  <span className="st-ai__topic-label" aria-hidden="true">{topic.label}</span>
                  <span className="st-ai__topic-q" aria-hidden="true">{topic.question}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {shown.map((msg) => msg.sender === 'ai' ? (
          <div key={msg.id} className="st-msg st-msg--ai">
            <span className="st-msg__avatar" aria-hidden="true"><Bot size={15} /></span>
            <div className="st-msg__body">
              <div className={msg.outOfScope ? 'st-bubble st-bubble--oos' : 'st-bubble'}>
                <span className="sr-only">Trợ lý AI: </span>
                <AiAnswerText text={msg.text} />
              </div>
              {msg.id !== 'welcome' && (
                <div className="st-msg__foot">
                  {msg.outOfScope && (
                    <span className="st-msg__tag st-msg__tag--oos">
                      <Info size={11} aria-hidden="true" />
                      Ngoài phạm vi thông tin
                    </span>
                  )}
                  {msg.poiName && (
                    <span className="st-msg__tag">
                      <MapPin size={11} aria-hidden="true" />
                      <span className="sr-only">Trả lời về: </span>{msg.poiName}
                    </span>
                  )}
                  {msg.isAudioPlaying && (
                    <span className="st-msg__tag st-msg__tag--audio">
                      <Volume2 size={11} aria-hidden="true" />
                      Đang đọc câu trả lời
                    </span>
                  )}
                  <button
                    type="button"
                    className="st-msg__act"
                    onClick={() => copyAnswer(msg)}
                    aria-label={copiedId === msg.id ? 'Đã chép câu trả lời' : 'Chép câu trả lời'}
                  >
                    {/* The Student page keeps its own `.st-msg__act` button; only the check draws itself, as in Lucian #008. */}
                    {copiedId === msg.id
                      ? <><Check size={12} aria-hidden="true" className="ui-draw" style={{ '--len': 24 } as CSSProperties} />Đã chép</>
                      : <><Copy size={12} aria-hidden="true" />Chép</>}
                  </button>
                </div>
              )}
              {suggestUnderLast && msg === last && (
                <div className="st-msg__sugg" role="group" aria-label="Bạn có thể hỏi">
                  {openSuggestions.slice(0, 3).map(s => (
                    <button key={s} type="button" onClick={() => void askAi(s)}>{s}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div key={msg.id} className="st-msg st-msg--me">
            <div className="st-msg__body">
              <div className="st-bubble"><p>{msg.text}</p></div>
              {msg.status === 'error' && (
                <div className="st-ai__err" role="alert">
                  <AlertCircle size={13} />
                  <span>{msg.errorText ?? 'Chưa gửi được câu hỏi.'}</span>
                  {msg.retryable && retry && (
                    <button type="button" onClick={() => void retry(msg.id)} disabled={isTyping}>
                      <RotateCcw size={12} /> Thử lại
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="st-msg st-msg--ai">
            <span className="st-msg__avatar" aria-hidden="true"><Bot size={15} /></span>
            <div className="st-msg__body">
              <div className="st-bubble">
                <span className="st-typing"><i /><i /><i /><span>AI đang tra cứu…</span></span>
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {speechError && (
        <div className="st-ai__err">
          <AlertCircle size={13} />
          <span>{speechError}</span>
        </div>
      )}

      {hasSuggestions && (
        <div className="st-ai__suggestions">
          {compact && <button ref={suggestionsToggleRef} type="button" className="st-ai__suggestions-toggle" aria-expanded={suggestionsOpen}
            onClick={() => setSuggestionsOpen(value => !value)}>
            Câu hỏi gợi ý <ChevronDown size={15} aria-hidden="true" />
          </button>}
          {(!compact || suggestionsOpen) && <div className="st-ai__sugg" role="group" aria-label="Câu hỏi gợi ý">
            {!compact && <span aria-hidden="true">Gợi ý</span>}
            {openSuggestions.map((s) => (
              <button key={s} type="button" onClick={() => {
                suggestionsToggleRef.current?.focus({ preventScroll: true })
                setSuggestionsOpen(false)
                void askAi(s)
              }} disabled={isTyping}>
                {s}
              </button>
            ))}
          </div>}
        </div>
      )}

      <AiPromptBox
        value={inputText}
        onChange={setInputText}
        onSubmit={handleSend}
        answering={isTyping}
        maxLength={maxLength}
        placeholder={isListening ? 'Đang lắng nghe giọng nói...' : compact ? 'Nhập câu hỏi…' : 'Đặt câu hỏi cho Trợ lý AI...'}
        // Typing stays open while the assistant answers; AiPromptBox holds only the send arrow until it is done.
        disabled={isListening}
        label="Câu hỏi cho Trợ lý AI"
        voice={allowVoice ? { listening: isListening, onToggle: toggleSpeechRecognition } : undefined}
        focusKey={prefilled}
        compact={compact}
      />
    </div>
  )
}
