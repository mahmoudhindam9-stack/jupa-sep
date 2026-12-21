import { describe, expect, it } from "vitest";
import {
  buildVoucherDisplayReferenceMap,
  getVoucherDisplayReferenceNumber,
} from "./voucherIdentity";

describe("device-scoped voucher display numbering", () => {
  it("keeps unique issued references unchanged", () => {
    const vouchers = [
      {
        id: "v-1",
        internal_code: "VCH-device-a-1",
        origin_device_id: "device-a",
        type: "payment",
        reference_number: "PV-2026-0082",
        created_at: "2026-12-21T09:00:00.000Z",
      },
      {
        id: "v-2",
        internal_code: "VCH-device-b-2",
        origin_device_id: "device-b",
        type: "receipt",
        reference_number: "RV-2026-0083",
        created_at: "2026-12-21T10:00:00.000Z",
      },
    ];
    const result = buildVoucherDisplayReferenceMap(vouchers);
    expect(result.get("VCH-device-a-1")).toBe("PV-2026-0082");
    expect(result.get("VCH-device-b-2")).toBe("RV-2026-0083");
  });

  it("assigns a new deterministic display reference to a duplicate from another device", () => {
    const older = {
      id: "v-local",
      internal_code: "VCH-device-local-uuid-a",
      origin_device_id: "device-local",
      type: "payment",
      reference_number: "PV-2026-0082",
      created_at: "2026-12-21T09:00:00.000Z",
    };
    const newer = {
      id: "v-cloud",
      internal_code: "VCH-device-cloud-uuid-b",
      origin_device_id: "device-cloud",
      type: "payment",
      reference_number: "PV-2026-0082",
      created_at: "2026-12-21T10:00:00.000Z",
    };
    const alreadyUsed = {
      id: "v-83",
      internal_code: "VCH-device-other-uuid-c",
      origin_device_id: "device-other",
      type: "receipt",
      reference_number: "RV-2026-0083",
      created_at: "2026-12-21T10:30:00.000Z",
    };

    const forward = buildVoucherDisplayReferenceMap([older, newer, alreadyUsed]);
    const reverse = buildVoucherDisplayReferenceMap([alreadyUsed, newer, older]);

    expect(forward.get("VCH-device-local-uuid-a")).toBe("PV-2026-0082");
    expect(forward.get("VCH-device-cloud-uuid-b")).toBe("PV-2026-0084");
    expect(forward.get("VCH-device-other-uuid-c")).toBe("RV-2026-0083");
    expect(Array.from(reverse.entries()).sort()).toEqual(Array.from(forward.entries()).sort());
    expect(getVoucherDisplayReferenceNumber(newer, [newer, alreadyUsed, older])).toBe("PV-2026-0084");
    // The source paper reference remains intact for audit and cross-record links.
    expect(newer.reference_number).toBe("PV-2026-0082");
  });

  it("uses the internal device identity to resolve equal timestamps deterministically", () => {
    const records = [
      {
        id: "v-z",
        internal_code: "VCH-device-z-uuid",
        origin_device_id: "device-z",
        type: "receipt",
        reference_number: "RV-2026-0040",
        created_at: "2026-12-21T12:00:00.000Z",
      },
      {
        id: "v-a",
        internal_code: "VCH-device-a-uuid",
        origin_device_id: "device-a",
        type: "receipt",
        reference_number: "RV-2026-0040",
        created_at: "2026-12-21T12:00:00.000Z",
      },
    ];
    const result = buildVoucherDisplayReferenceMap(records);
    expect(result.get("VCH-device-a-uuid")).toBe("RV-2026-0040");
    expect(result.get("VCH-device-z-uuid")).toBe("RV-2026-0041");
  });
});
