/** 24-hex-character IDs, the format Payload's editor uses for node and block IDs. */
export function newNodeId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
