import { expect, it } from 'vitest'
import { guardRedirect } from './access'

it('guards protected routes by session and game routes by server eligibility', () => {
  expect(guardRedirect(false, true, true)).toBe('/login')
  expect(guardRedirect(true, false, true)).toBe('/')
  expect(guardRedirect(true, false)).toBeUndefined()
  expect(guardRedirect(true, true, true)).toBeUndefined()
})
