export interface VoucherIdentityRecord {
  id?: string;
  internal_code?: string;
  origin_device_id?: string;
  reference_number?: string;
  type?: string;
  created_at?: string;
}

/**
 * Stable key used for displaying a merged voucher. New records carry a
 * device-scoped internal code; legacy records fall back to their immutable ID.
 */
export function getVoucherIdentityKey(voucher: VoucherIdentityRecord): string {
  return String(voucher?.internal_code || voucher?.id || "").trim();
}

function getVoucherYear(voucher: VoucherIdentityRecord): string {
  const createdAt = String(voucher?.created_at || "");
  const createdYear = createdAt.match(/^(\d{4})/);
  if (createdYear) return createdYear[1];
  const referenceYear = String(voucher?.reference_number || "").match(/(?:PV|RV)-(\d{4})-/i);
  return referenceYear?.[1] || String(new Date().getFullYear());
}

function getVoucherOrderTime(voucher: VoucherIdentityRecord): number {
  const time = Date.parse(String(voucher?.created_at || ""));
  return Number.isFinite(time) ? time : 0;
}

function compareVoucherOrigin(left: VoucherIdentityRecord, right: VoucherIdentityRecord): number {
  const timeDifference = getVoucherOrderTime(left) - getVoucherOrderTime(right);
  if (timeDifference) return timeDifference;
  const deviceDifference = String(left?.origin_device_id || "").localeCompare(
    String(right?.origin_device_id || ""),
  );
  if (deviceDifference) return deviceDifference;
  return getVoucherIdentityKey(left).localeCompare(getVoucherIdentityKey(right));
}

/**
 * Computes report-only voucher numbers after devices have merged their records.
 *
 * The originally issued reference_number is never changed. When two different
 * voucher identities arrive with the same paper number, the earliest voucher
 * keeps it and the remaining voucher(s) receive the next free yearly serial.
 * The calculation is deterministic regardless of array/delta arrival order.
 */
export function buildVoucherDisplayReferenceMap(
  vouchers: readonly VoucherIdentityRecord[] = [],
): Map<string, string> {
  const records = (Array.isArray(vouchers) ? vouchers : []).filter(
    (voucher) => voucher && typeof voucher === "object" && getVoucherIdentityKey(voucher),
  );
  const result = new Map<string, string>();
  const byYear = new Map<string, VoucherIdentityRecord[]>();

  for (const voucher of records) {
    const year = getVoucherYear(voucher);
    const list = byYear.get(year) || [];
    list.push(voucher);
    byYear.set(year, list);
  }

  for (const [year, yearRecords] of byYear) {
    const usedReferences = new Set<string>();
    const groups = new Map<string, VoucherIdentityRecord[]>();
    let highestSequence = 0;

    for (const voucher of yearRecords) {
      const reference = String(voucher.reference_number || "").trim();
      if (reference) {
        const normalized = reference.toLowerCase();
        usedReferences.add(normalized);
        const match = reference.toUpperCase().match(/^(?:PV|RV)-(\d{4})-(\d+)$/);
        if (match && match[1] === year) {
          const serial = Number(match[2]);
          if (Number.isSafeInteger(serial)) highestSequence = Math.max(highestSequence, serial);
        }
        const group = groups.get(normalized) || [];
        group.push(voucher);
        groups.set(normalized, group);
      } else {
        const group = groups.get("__missing_reference__") || [];
        group.push(voucher);
        groups.set("__missing_reference__", group);
      }
    }

    const recordsNeedingNumber: VoucherIdentityRecord[] = [];
    for (const [reference, group] of groups) {
      const ordered = [...group].sort(compareVoucherOrigin);
      if (reference !== "__missing_reference__" && ordered.length === 1) {
        result.set(getVoucherIdentityKey(ordered[0]), String(ordered[0].reference_number || ""));
        continue;
      }
      if (reference !== "__missing_reference__") {
        result.set(getVoucherIdentityKey(ordered[0]), String(ordered[0].reference_number || ""));
        recordsNeedingNumber.push(...ordered.slice(1));
      } else {
        recordsNeedingNumber.push(...ordered);
      }
    }

    recordsNeedingNumber.sort(compareVoucherOrigin);
    for (const voucher of recordsNeedingNumber) {
      let nextReference = "";
      do {
        highestSequence += 1;
        const prefix = voucher.type === "receipt" ? "RV" : "PV";
        nextReference = `${prefix}-${year}-${String(highestSequence).padStart(4, "0")}`;
      } while (usedReferences.has(nextReference.toLowerCase()));
      usedReferences.add(nextReference.toLowerCase());
      result.set(getVoucherIdentityKey(voucher), nextReference);
    }
  }

  return result;
}

export function getVoucherDisplayReferenceNumber(
  voucher: VoucherIdentityRecord | null | undefined,
  allVouchers: readonly VoucherIdentityRecord[] = [],
): string {
  if (!voucher) return "";
  const identityKey = getVoucherIdentityKey(voucher);
  const mapped = identityKey ? buildVoucherDisplayReferenceMap(allVouchers).get(identityKey) : undefined;
  return mapped || String(voucher.reference_number || voucher.id || "");
}
