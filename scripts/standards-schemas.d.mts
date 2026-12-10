// SPDX-License-Identifier: Apache-2.0
// Types for standards-schemas.mjs, so the tests can import it.

export interface StandardsChecks {
  /** Problems with a IIIF Presentation 3 Manifest or Collection; empty when it passes. */
  checkIiif(resource: unknown): string[];
  /** The Linked Art class schema a document is checked against, or undefined for a type with none. */
  linkedArtSchemaFor(doc: unknown): string | undefined;
  /** Problems with a Linked Art document against its class schema; empty when it passes. */
  checkLinkedArt(doc: unknown): string[];
  /** Problems expanding a Linked Art document with the official context in safe mode. */
  expandLinkedArt(doc: unknown): Promise<string[]>;
  /** Problems with a LIDO document against the LIDO 1.1 XML Schema, as "line N: message"; empty when it passes. */
  checkLido(xml: string): Promise<string[]>;
  /** Problems with a PREMIS document against the PREMIS 3.0 XML Schema, as "line N: message"; empty when it passes. */
  checkPremis(xml: string): Promise<string[]>;
}

/** A pinned file: its publisher's address, the SHA-256 of its bytes and, for some, a mirror. */
export interface Pin {
  url: string;
  sha256: string;
  /** A fixed address of the same bytes, fetched when the publisher fails. */
  mirror?: string;
}

export const PINNED: Record<string, Pin>;
/**
 * A pinned file's bytes from its publisher, or from its `mirror` when the publisher fails, which is
 * reported to `warn`. Each try ends after `tryTimeoutMs`, 15 seconds by default. The bytes must have
 * the pinned SHA-256 either way.
 */
export function fetchPinnedBytes(
  pin: Pin,
  options?: {
    fetch?: typeof globalThis.fetch;
    retryDelayMs?: number;
    tryTimeoutMs?: number;
    warn?: (message: string) => void;
  },
): Promise<Uint8Array>;
export const LINKED_ART_CONTEXT_URL: string;
export function loadStandardsChecks(): Promise<StandardsChecks>;
