import { expect, type Page } from "@playwright/test";

export const widths = [1440, 1024, 768, 390, 320];

export async function checkViewports(page: Page, screen: string) {
  const original = page.viewportSize();
  for (const width of widths) {
    await page.setViewportSize({ width, height: width >= 1024 ? 900 : 844 });
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      return document.documentElement.scrollWidth - innerWidth;
    });
    expect.soft(overflow, screen + " " + width).toBeLessThanOrEqual(0);
    if (process.env.CAPTURE_DOCS) {
      await page.screenshot({
        path: "captures/rc-" + screen + "-" + width + ".png",
        animations: "disabled",
        fullPage: true,
      });
    }
  }
  if (original) await page.setViewportSize(original);
}
