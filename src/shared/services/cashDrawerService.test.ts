import { describe, expect, it } from "vitest";
import {
  buildCashDrawerKickCommand,
  openNetworkCashDrawerManually,
  isPrivateLanIPv4,
  normalizeNetworkCashDrawerSettings,
} from "./cashDrawerService";

describe("network cash drawer configuration", () => {
  it("accepts private IPv4 ranges used by local networks", () => {
    expect(isPrivateLanIPv4("192.168.1.100")).toBe(true);
    expect(isPrivateLanIPv4("10.0.0.25")).toBe(true);
    expect(isPrivateLanIPv4("172.16.5.8")).toBe(true);
    expect(isPrivateLanIPv4("172.31.255.254")).toBe(true);
  });

  it("rejects public, loopback, link-local, and malformed addresses", () => {
    expect(isPrivateLanIPv4("8.8.8.8")).toBe(false);
    expect(isPrivateLanIPv4("127.0.0.1")).toBe(false);
    expect(isPrivateLanIPv4("169.254.10.2")).toBe(false);
    expect(isPrivateLanIPv4("172.32.0.1")).toBe(false);
    expect(isPrivateLanIPv4("192.168.1.999")).toBe(false);
    expect(isPrivateLanIPv4("printer.local")).toBe(false);
  });

  it("normalizes invalid port and drawer pin values safely", () => {
    expect(
      normalizeNetworkCashDrawerSettings({
        enabled: true,
        host: " 192.168.1.100 ",
        port: 70000,
        drawerPin: 8 as unknown as 0,
      }),
    ).toEqual({
      enabled: true,
      host: "192.168.1.100",
      port: 9100,
      drawerPin: 0,
    });
  });

  it("keeps the manual drawer command independent from automatic sale opening", async () => {
    const result = await openNetworkCashDrawerManually();
    expect(result.skipped).toBeUndefined();
    expect(result.success).toBe(false);
    expect(result.message).toContain("عنوان IPv4 خاص");
  });

  it("builds the ESC/POS drawer-kick pulse for either drawer pin", () => {
    expect(buildCashDrawerKickCommand(0)).toEqual([0x1b, 0x70, 0, 0x19, 0xfa]);
    expect(buildCashDrawerKickCommand(1)).toEqual([0x1b, 0x70, 1, 0x19, 0xfa]);
  });
});
