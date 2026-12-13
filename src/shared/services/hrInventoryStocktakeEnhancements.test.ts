import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { erpStore } from "./erpStore";
import { translator } from "./translationService";
import { applyIncomingErpPayload, buildCompactErpPayload } from "./appSync";
import { buildSmartStocktakingSheetHtml } from "../utils/printAccountingDocument";
import { isSafeImageSrc } from "../utils/imageUpload";

describe("Employee English Name & Photo, No Auto User Creation, Inventory Bilingual & Photo Sync, and Resizable Printed Stocktake", () => {
  beforeEach(() => {
    localStorage.clear();
    translator.setLanguage("ar");
  });

  afterEach(() => {
    translator.setLanguage("ar");
  });

  it("adds an employee with English name, photo, and daily-labor/security job title without creating a user account", () => {
    const usersBefore = erpStore.getState().users.length;
    const samplePhoto = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";

    const created = erpStore.addEmployee({
      name: "أحمد حسن",
      name_en: "Ahmed Hassan",
      photo_url: samplePhoto,
      role: "عمالة يومية",
      department: "عمالة يومية ومساعدين",
      branch: "الفرع الرئيسي",
      base_salary: 120000,
      currency: "SSP",
      status: "active",
      phone: "0912345678",
      hire_date: "2026-05-01",
    });

    const usersAfter = erpStore.getState().users.length;
    const savedEmp = erpStore.getState().employees.find((e) => e.id === created.id);

    expect(savedEmp).toBeDefined();
    expect(savedEmp?.name).toBe("أحمد حسن");
    expect(savedEmp?.name_en).toBe("Ahmed Hassan");
    expect(savedEmp?.photo_url).toBe(samplePhoto);
    expect(savedEmp?.role).toBe("عمالة يومية");
    expect(savedEmp?.linked_user_id).toBeUndefined();
    expect(usersAfter).toBe(usersBefore);
  });

  it("saves inventory item English name and photo and preserves them through appSync compact payload and merge", () => {
    const itemId = `inv-test-${Date.now()}`;
    const sampleItemImg = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    erpStore.saveExtendedItem(itemId, {
      name_en: "Extra Virgin Olive Oil 5L",
      image_url: sampleItemImg,
      item_code: "OIL-5L",
      category: "زيوت ودهون",
    });

    const ext = erpStore.getExtendedItem(itemId, "زيت زيتون");
    expect(ext.name_en).toBe("Extra Virgin Olive Oil 5L");
    expect(ext.image_url).toBe(sampleItemImg);
    expect(ext.updated_at).toBeTruthy();

    // Build sync payload and simulate receiving on another device
    const payload = buildCompactErpPayload();
    expect(payload.extendedInventoryItems?.[itemId]?.name_en).toBe("Extra Virgin Olive Oil 5L");
    expect(payload.extendedInventoryItems?.[itemId]?.image_url).toBe(sampleItemImg);

    const remotePayload = {
      ...JSON.parse(JSON.stringify(payload)),
      sourceDeviceId: "other-device-sync-test",
    };

    // Clear extended item on receiving device and apply incoming payload
    delete erpStore.getState().extendedInventoryItems[itemId];
    applyIncomingErpPayload(remotePayload);

    const syncedExt = erpStore.getExtendedItem(itemId, "زيت زيتون");
    expect(syncedExt.name_en).toBe("Extra Virgin Olive Oil 5L");
    expect(syncedExt.image_url).toBe(sampleItemImg);
  });

  it("renders printed stocktake sheet with resizable single-line item name column and English name support", () => {
    const sampleImg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/";

    // Arabic mode
    translator.setLanguage("ar");
    const arHtml = buildSmartStocktakingSheetHtml({
      warehouseName: "المخزن الرئيسي",
      items: [
        {
          code: "INV-101",
          name_ar: "زيت زيتون بكر ممتاز عبوة كبيرة 5 لتر",
          name_en: "Extra Virgin Olive Oil 5L Drum",
          image_url: sampleImg,
          category: "زيوت",
          unit: "عبوة",
          bookQuantity: 14,
          minLevel: 5,
        },
      ],
    });

    expect(arHtml).toContain("زيت زيتون بكر ممتاز عبوة كبيرة 5 لتر");
    expect(arHtml).toContain("--item-name-width");
    expect(arHtml).toContain("white-space: nowrap");
    expect(arHtml).toContain("col-resize-handle");
    expect(arHtml).toContain("btn-autofit-name");
    expect(arHtml).toContain("name-col-range");
    expect(arHtml).toContain("btn-toggle-orientation");
    expect(arHtml).toContain(sampleImg);

    // English mode should prefer item.name_en directly
    translator.setLanguage("en");
    const enHtml = buildSmartStocktakingSheetHtml({
      warehouseName: "Main Warehouse",
      items: [
        {
          code: "INV-101",
          name_ar: "زيت زيتون بكر ممتاز عبوة كبيرة 5 لتر",
          name_en: "Extra Virgin Olive Oil 5L Drum",
          image_url: sampleImg,
          category: "Oils",
          unit: "Bottle",
          bookQuantity: 14,
          minLevel: 5,
        },
      ],
    });

    expect(enHtml).toContain('dir="ltr"');
    expect(enHtml).toContain("Extra Virgin Olive Oil 5L Drum");
    expect(enHtml).toContain("Auto-Fit Single Line");
  });

  it("validates safe image sources and rejects unsafe protocols", () => {
    expect(isSafeImageSrc("data:image/jpeg;base64,abc123")).toBe(true);
    expect(isSafeImageSrc("https://example.com/photo.jpg")).toBe(true);
    expect(isSafeImageSrc("/assets/item.png")).toBe(true);
    expect(isSafeImageSrc("javascript:alert(1)")).toBe(false);
    expect(isSafeImageSrc("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeImageSrc("")).toBe(false);
    expect(isSafeImageSrc(undefined)).toBe(false);
  });
});
