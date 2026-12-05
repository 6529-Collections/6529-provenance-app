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

export const PINNED: Record<string, { url: string; sha256: string }>;
export const LINKED_ART_CONTEXT_URL: string;
export function loadStandardsChecks(): Promise<StandardsChecks>;
