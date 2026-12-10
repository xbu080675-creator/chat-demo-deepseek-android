import { create } from 'zustand'
export const useEditState = create<{ sessionId: string; messageId: string } | null>(() => null)
export const beginMessageEdit = (sessionId: string, messageId: string) => useEditState.setState({ sessionId, messageId }, true)
export const endMessageEdit = (messageId: string) => {
  if (useEditState.getState()?.messageId === messageId) useEditState.setState(null, true)
}
