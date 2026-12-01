import { keccak256, toBytes, type Hex } from "viem";

/** The subject ID of a profile subject: keccak256 of `<ns>.subject.<record type>.v1:<local ID>`. */
export function profileSubjectId(ns: string, recordType: string, localId: string): Hex {
  return keccak256(toBytes(`${ns}.subject.${recordType.toLowerCase()}.v1:${localId}`));
}

/**
 * Whether a payload's subject derives to the subject ID the registry stores it under. A payload
 * published under another subject does not conform to the profile, so no export maps it: it could
 * otherwise stand in for the record whose subject it claims.
 */
export function subjectDerives(
  subject: { ns: string; local_id: string },
  recordType: string,
  subjectId: string,
): boolean {
  return profileSubjectId(subject.ns, recordType, subject.local_id).toLowerCase() === subjectId.toLowerCase();
}
