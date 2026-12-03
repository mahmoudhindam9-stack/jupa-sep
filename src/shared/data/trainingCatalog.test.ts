import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_TRAINING_SLIDES,
  FULL_TRAINING_ZIP_URL,
  TRAINING_COURSES,
  TRAINING_README_URL,
  getSlideImageUrl,
} from "./trainingCatalog";

describe("trainingCatalog", () => {
  it("defines all 6 role courses and 23 total workflow slides", () => {
    expect(TRAINING_COURSES).toHaveLength(6);
    expect(ALL_TRAINING_SLIDES).toHaveLength(23);
  });

  it("maps every downloadable asset (full ZIP, section ZIPs, PDFs, PPTXs, MP4s, screenshots) to real files under public/", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const assertPublicExists = (urlPath: string) => {
      const rel = urlPath.replace(/^\/+/, "");
      const fullPath = path.join(publicDir, rel);
      expect(fs.existsSync(fullPath), `Missing public asset: ${urlPath}`).toBe(true);
    };

    assertPublicExists(FULL_TRAINING_ZIP_URL);
    assertPublicExists(TRAINING_README_URL);

    for (const course of TRAINING_COURSES) {
      assertPublicExists(course.sectionZipUrl);
      assertPublicExists(course.pdfArUrl);
      assertPublicExists(course.pdfEnUrl);
      assertPublicExists(course.pptxArUrl);
      assertPublicExists(course.pptxEnUrl);
      assertPublicExists(course.videoUrl);

      for (const slide of course.slides) {
        assertPublicExists(getSlideImageUrl(slide, "ar", true));
        assertPublicExists(getSlideImageUrl(slide, "en", true));
        assertPublicExists(getSlideImageUrl(slide, "ar", false));
        assertPublicExists(getSlideImageUrl(slide, "en", false));
      }
    }
  });
});
