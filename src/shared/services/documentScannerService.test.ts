import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createScannedPageFromDataUrl,
  detectLocalScanners,
  estimateDataUrlBytes,
  parseAttachmentFieldToList,
  serializeAttachmentListToField,
  triggerHardwareScan,
} from "./documentScannerService";
import { erpStore } from "./erpStore";

describe("Universal Document Scanner Service & Multi-Page Attachment Persistence", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves single legacy attachments and serializes/parses multi-page scanned files cleanly", () => {
    expect(parseAttachmentFieldToList("")).toEqual([]);
    expect(parseAttachmentFieldToList("data:image/png;base64,AAA")).toEqual([
      "data:image/png;base64,AAA",
    ]);
    expect(serializeAttachmentListToField([])).toBe("");
    expect(serializeAttachmentListToField(["data:image/png;base64,AAA"])).toBe(
      "data:image/png;base64,AAA",
    );

    const multi = [
      "data:image/png;base64,PAGE1",
      "data:image/png;base64,PAGE2",
      "data:image/png;base64,PAGE3",
    ];
    const encoded = serializeAttachmentListToField(multi);
    expect(encoded.startsWith("RESTOCASH_DOCS_V1:")).toBe(true);
    expect(parseAttachmentFieldToList(encoded)).toEqual(multi);
  });

  it("creates structured scanned page items with byte estimates", () => {
    const sampleDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
    const page = createScannedPageFromDataUrl(sampleDataUrl, {
      source: "scanner",
      deviceName: "HP LaserJet MFP Scanner",
      pageNumber: 2,
    });
    expect(page.mimeType).toBe("image/png");
    expect(page.source).toBe("scanner");
    expect(page.rotation).toBe(0);
    expect(page.filter).toBe("original");
    expect(page.deviceName).toBe("HP LaserJet MFP Scanner");
    expect(page.size).toBe(estimateDataUrlBytes(sampleDataUrl));
    expect(page.size).toBeGreaterThan(0);
  });

  it("handles desktop hardware scanner detection and multi-page scan responses cleanly", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/scanner/devices")) {
        return new Response(
          JSON.stringify({
            ok: true,
            platform: "win32",
            backend: "wia",
            devices: [{ id: "wia-1", name: "Canon CanoScan LiDE", backend: "wia" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/scanner/scan")) {
        return new Response(
          JSON.stringify({
            ok: true,
            deviceName: "Canon CanoScan LiDE",
            pages: [
              { id: "p1", name: "scan-1.png", dataUrl: "data:image/png;base64,AAAA" },
              { id: "p2", name: "scan-2.png", dataUrl: "data:image/png;base64,BBBB" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const detected = await detectLocalScanners();
    expect(detected.available).toBe(true);
    expect(detected.devices).toHaveLength(1);
    expect(detected.devices[0].name).toBe("Canon CanoScan LiDE");

    const scanRes = await triggerHardwareScan({
      deviceId: "wia-1",
      mode: "color",
      dpi: 200,
      batchAdf: true,
    });
    expect(scanRes.ok).toBe(true);
    expect(scanRes.pages).toHaveLength(2);
    expect(scanRes.pages[0].dataUrl).toBe("data:image/png;base64,AAAA");
    expect(scanRes.pages[1].dataUrl).toBe("data:image/png;base64,BBBB");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("allows setting, editing, and deleting journal entry attachments cleanly in erpStore", () => {
    const state = erpStore.getState();
    const testId = "je-scan-test-1";
    state.journalEntries = [
      {
        id: testId,
        reference: "JV-SCAN-1",
        date: "2026-12-13",
        description: "Test journal with scanned pages",
        lines: [],
        attachments: ["data:image/png;base64,OLD"],
      } as any,
    ];

    erpStore.setJournalEntryAttachments(testId, [
      "data:image/png;base64,NEW1",
      "data:image/png;base64,NEW2",
    ]);
    expect(state.journalEntries[0].attachments).toEqual([
      "data:image/png;base64,NEW1",
      "data:image/png;base64,NEW2",
    ]);

    erpStore.setJournalEntryAttachments(testId, ["data:image/png;base64,NEW2"]);
    expect(state.journalEntries[0].attachments).toEqual(["data:image/png;base64,NEW2"]);
  });
});
