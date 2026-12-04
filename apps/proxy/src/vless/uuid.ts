const UUID_PATTERN = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/**
 * VLESS uses the raw 16 bytes of a UUID as the user id.
 */
export function uuidToBuffer(uuid: string): Buffer {
  if (!UUID_PATTERN.test(uuid)) {
    throw new Error('VLESS_URL содержит некорректный UUID');
  }

  return Buffer.from(uuid.replace(/-/g, ''), 'hex');
}
