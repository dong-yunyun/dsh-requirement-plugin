/**
 * Store-layer error codes (OPT-05 / J9). Kept in a tiny module so the lock, migration, archive and
 * store modules can share one error shape without import cycles.
 */
export type StoreErrorCode =
  | "ERR-STORE-001" // lock acquisition timeout
  | "ERR-STORE-002" // unknown/future schema version or migration failure
  | "ERR-STORE-003" // optimistic revision mismatch
  | "ERR-STORE-004" // archive invariants violated (fail-closed)
  | "ERR-STORE-005" // forbidden transparent re-entry of the state lock
  | "ERR-STORE-010" // corrupted requirement state file
  | "ERR-STORE-011" // requirement directory already exists (refuse to overwrite)
  | "ERR-STORE-012" // state already exists during creation
  | string;

export class StoreError extends Error {
  code: StoreErrorCode;

  constructor(code: StoreErrorCode, message: string) {
    super(message.includes(code) ? message : `[${code}] ${message}`);
    this.name = "StoreError";
    this.code = code;
  }
}
