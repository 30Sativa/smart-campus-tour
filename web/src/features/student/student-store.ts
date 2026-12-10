import { create } from 'zustand'
import type { StudentSession } from './student-types'

const SESSION_STORAGE_KEY = 'campus_tour_student_session'

function getInitialSession(): StudentSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as StudentSession
  } catch {
    return null
  }
}

/** Tab of the live-tour panel (desktop and phone share it). */
export type StudentLiveTab = 'stream' | 'map' | 'ai' | 'talk' | 'route'

/** Tab of the waiting room's panel. Kept apart from the live tab so a started Tour opens on its narration. */
export type StudentWaitTab = 'prep' | 'talk' | 'ai' | 'route'

interface StudentStoreState {
  session: StudentSession | null
  setSession: (session: StudentSession | null) => void
  clearSession: () => void

  // Audio ducking & playback control
  audioMuted: boolean
  setAudioMuted: (muted: boolean) => void
  isAiSpeaking: boolean
  setIsAiSpeaking: (speaking: boolean) => void

  // Subtitles of the narration over the video, on unless the viewer turns them off
  captionsOn: boolean
  setCaptionsOn: (on: boolean) => void

  // Live-tour panel tab
  activeTab: StudentLiveTab
  setActiveTab: (tab: StudentLiveTab) => void

  // Waiting-room panel tab
  waitTab: StudentWaitTab
  setWaitTab: (tab: StudentWaitTab) => void
}

export const useStudentStore = create<StudentStoreState>((set) => ({
  session: getInitialSession(),

  setSession: (session) => {
    if (session) {
      try {
        sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session))
      } catch {
        // ignore storage errors
      }
    } else {
      try {
        sessionStorage.removeItem(SESSION_STORAGE_KEY)
      } catch {
        // ignore storage errors
      }
    }
    set({ session })
  },

  clearSession: () => {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY)
    } catch {
      // ignore
    }
    set({ session: null })
  },

  audioMuted: false,
  setAudioMuted: (audioMuted) => set({ audioMuted }),

  isAiSpeaking: false,
  setIsAiSpeaking: (isAiSpeaking) => set({ isAiSpeaking }),

  captionsOn: true,
  setCaptionsOn: (captionsOn) => set({ captionsOn }),

  activeTab: 'stream',
  setActiveTab: (activeTab) => set({ activeTab }),

  waitTab: 'prep',
  setWaitTab: (waitTab) => set({ waitTab }),
}))
