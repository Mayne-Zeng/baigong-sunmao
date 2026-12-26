import { useBlocker } from '@tanstack/react-router'
import { useConfirm } from './confirm'

export function useDiscard(dirty: boolean, title: string, detail: string, action = '放弃修改') {
  const ask = useConfirm()
  const discard = () => !dirty || ask({ title, detail, action, cancel: '继续编辑' })
  useBlocker({ shouldBlockFn: async () => !(await discard()), enableBeforeUnload: dirty })
  return discard
}
