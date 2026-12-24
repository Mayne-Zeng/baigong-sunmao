// Personal display choices have no free text, content identifiers or project fragments.
export const readingChoices = ['优先查看原文位置', '显示原文定位和修订', '优先查看关联用途'] as const
export function isReadingChoice(input: string) {
  return readingChoices.some((x) => x === input)
}
