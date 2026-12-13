import { describe, expect, it } from 'vitest'
import { validateChat } from './lobby'

describe('Lobby chat wire validation', () => {
  it('accepts a 512-byte message with a multibyte character and an escaped quote', () => {
    expect(validateChat('ệ'.repeat(170) + '"')).toBeUndefined()
    expect(validateChat('ệ'.repeat(170) + '"x')).toContain('512 byte')
    expect(validateChat('\\'.repeat(256))).toBeUndefined()
    expect(validateChat('\\'.repeat(257))).toContain('512 byte')
  })

  it('preserves visible Unicode and rejects blank, control and unpaired surrogate input', () => {
    expect(validateChat('   ')).toContain('Nhập nội dung')
    expect(validateChat('Xin chào 👋')).toBeUndefined()
    expect(validateChat('dòng\nmới')).toContain('ký tự không hợp lệ')
    expect(validateChat(String.fromCharCode(0xd800))).toContain('ký tự không hợp lệ')
  })
})
