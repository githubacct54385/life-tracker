// What the import page needs to know without loading the ZIP reader: the error codes, and how large an export this device is asked to read.
// Kept apart from healthExport.ts so the page can say these things while the reader (and the ZIP library) loads only when a file is chosen.

export type HealthExportErrorCode = "not_a_zip" | "no_export_xml" | "too_large" | "read_failed" | "cancelled";

export class HealthExportError extends Error {
  constructor(readonly code: HealthExportErrorCode) {
    super(code);
    this.name = "HealthExportError";
  }
}

/**
 * The largest export, in bytes, that this device is asked to read. Streaming keeps memory small, so this is about time and battery rather than
 * memory. The phone number is provisional until it has been checked on a real phone (docs/manual-checks.md, AC-HLT-03.7).
 */
export const HEALTH_LIMITS = { computer: 8 * 1024 ** 3, phone: 2 * 1024 ** 3 } as const;

export function exportLimitFor(device: { userAgent: string; maxTouchPoints: number }): number {
  const phone = /iPhone|iPad|iPod|Android/i.test(device.userAgent) || (device.maxTouchPoints > 1 && /Macintosh/i.test(device.userAgent));
  return phone ? HEALTH_LIMITS.phone : HEALTH_LIMITS.computer;
}
