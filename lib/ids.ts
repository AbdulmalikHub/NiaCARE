const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

export function newId(prefix = '') {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < 16; i++) out += ALPHABET[bytes[i] % ALPHABET.length]
  return prefix ? `${prefix}_${out}` : out
}

export function newToken() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
