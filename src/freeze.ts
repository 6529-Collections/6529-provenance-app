// SPDX-License-Identifier: Apache-2.0

/**
 * Freezes `value` and everything it holds, in place, and returns it. The signing and sending
 * functions freeze the copies they check, so nothing changes them between the check and the
 * wallet. A typed array is left as it is, since freezing one with elements throws.
 */
export function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !ArrayBuffer.isView(value) && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) freezeDeep(v);
  }
  return value;
}
