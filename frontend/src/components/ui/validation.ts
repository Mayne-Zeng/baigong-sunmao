type TextControl = HTMLInputElement | HTMLTextAreaElement
export type Control = TextControl | HTMLButtonElement
export type Issue = { message: string; inside?: boolean }
export type Checks = Partial<Record<string, (value: string) => string | undefined>>

const beside = (message: string): Issue => ({ message })
function missing(label: string, control: TextControl): Issue {
  const message = '请输入' + label
  // Do not choose a placement from the width of a cell sized by its own hint.
  if (control.dataset.hintPosition === 'below') return beside(message)
  // Never replace existing text, including a user-entered run of spaces.
  return {
    message,
    inside:
      !control.value &&
      message.length <= 12 &&
      (control.clientWidth === 0 || control.clientWidth >= message.length * 14 + 58),
  }
}
export function checkField(control: Control, checks?: Checks): Issue | undefined {
  if (control.closest('[hidden],[inert]')) return
  if (control.matches(':disabled') && !control.hasAttribute('data-no-choices')) return
  const label = control.getAttribute('aria-label') || control.labels?.[0]?.textContent?.trim() || '此项'
  if (control instanceof HTMLButtonElement) {
    if (control.hasAttribute('data-no-choices'))
      return beside('暂无可选的' + label.replace(/^选择/, '') + '，请先补充可选项')
    if (control.getAttribute('aria-required') === 'true' && !control.dataset.value)
      return beside('请选择' + label.replace(/^选择/, ''))
    return
  }
  if (!control.willValidate) return
  const { value, validity: v } = control
  if (control.type === 'checkbox') {
    if (v.valueMissing) return beside('请勾选确认')
    return
  }
  if (v.badInput) return beside('请输入有效数字')
  const raw =
    control.autocomplete === 'current-password' ||
    control.autocomplete === 'new-password' ||
    control.type === 'password'
  const text = raw ? value : value.trim()
  if (!text) {
    if (control.required) return missing(label, control)
    return
  }
  if (v.customError) return beside(control.validationMessage)
  if (v.tooShort || text.length < control.minLength) return beside('至少输入 ' + control.minLength + ' 个字符')
  if (v.tooLong || (control.maxLength >= 0 && text.length > control.maxLength))
    return beside('最多输入 ' + control.maxLength + ' 个字符')
  if (v.typeMismatch || v.patternMismatch) return beside(control.dataset.formatHint || label + '格式不正确')
  if (control instanceof HTMLInputElement) {
    if (v.rangeUnderflow) return beside('不能小于 ' + control.min)
    if (v.rangeOverflow) return beside('不能大于 ' + control.max)
    if (v.stepMismatch)
      return beside(control.step && control.step !== '1' ? '请按 ' + control.step + ' 的间隔填写' : '请输入整数')
  }
  const reason = checks?.[control.name]?.(text)
  return reason ? beside(reason) : undefined
}
