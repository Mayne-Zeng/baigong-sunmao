import { expect, type Locator } from '@playwright/test'

/** Drive the same visible menu as a user, including menus mounted in a portal. */
export async function pick(trigger: Locator, choice: string | { label: string }) {
  const page = trigger.page()
  await trigger.click()
  const list = page.getByRole('listbox')
  const item =
    typeof choice === 'string'
      ? list.locator('[role="option"][data-value=' + JSON.stringify(choice) + ']')
      : list.getByRole('option', { name: choice.label, exact: true })
  await item.click()
  await expect(list).toHaveCount(0)
}
