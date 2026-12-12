import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const editor = (page: Page) => page.locator(".cm-content");
async function start(page: Page, action = "Start writing") {
  await page.goto("/");
  await button(page, action).click();
  if (action !== "Open demo folder") await expect(editor(page)).toBeVisible();
}

test("quick open includes nested documents, recent files and commands", async ({ page }) => {
  await start(page);
  await page.keyboard.press("Control+p");
  await page.getByRole("combobox").fill("drafts chapter");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toContainText("Chapter One");
  await page.keyboard.press("Control+p");
  await expect(page.getByRole("option").first()).toContainText("Recent");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+Shift+p");
  await page.getByRole("combobox").fill("typography");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Typeface")).toBeVisible();
});

test("keyboard file navigation, New menu and inline title rename", async ({ page }) => {
  await start(page, "Open demo folder");
  const folder = page.getByRole("treeitem", { name: "Drafts" });
  await folder.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(editor(page)).toContainText("Chapter One");
  await page.locator(".new-button").click();
  await button(page, "New Document").click();
  await page.locator(".tree .rename-input").fill("Second");
  await page.keyboard.press("Enter");
  await button(page, "Second").click();
  await page.getByLabel("Document name").fill("Revised");
  await page.keyboard.press("Enter");
  await expect(button(page, "Revised")).toBeVisible();
  await button(page, "Actions for Revised.md").click();
  await expect(button(page, "Rename")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Rename")).toBeHidden();
});

test("format the selection, style the block and insert an image", async ({ page }) => {
  await start(page);
  await editor(page).pressSequentially("Hello");
  await page.keyboard.press("Control+a");
  const menu = page.getByRole("group", { name: "Format selection" });
  await menu.getByRole("button", { name: "Bold" }).click();
  await expect(editor(page)).toHaveText("**Hello**");
  await expect(page.locator(".toolbar [aria-label=Bold]")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(menu).toBeHidden();
  await button(page, "Style").click();
  await button(page, "Heading 2").click();
  await expect(editor(page)).toContainText("## **Hello**");
  await page.keyboard.press("End");
  const file = page.waitForEvent("filechooser");
  await button(page, "Insert image").click();
  await (await file).setFiles("assets/icon.svg");
  await expect(page.locator(".cm-image img")).toBeVisible();
});

test("failed save keeps current text until retry", async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "joyce:demo-fs" && value.includes("unsaved") && !sessionStorage.getItem("retry")) {
        throw new Error("Storage full");
      }
      write.call(this, key, value);
    };
  });
  await editor(page).pressSequentially("unsaved");
  await expect(button(page, "Retry")).toBeVisible();
  await page.getByRole("treeitem", { name: "Welcome" }).click();
  await expect(editor(page)).toHaveText("unsaved");
  await page.evaluate(() => sessionStorage.setItem("retry", "1"));
  await button(page, "Retry").click();
  await expect(page.locator(".save-state")).toContainText("Saved");
  await page.reload();
  await expect(editor(page)).toHaveText("unsaved");
});

test("sample project, section navigation, read view and heading outline", async ({ page }, info) => {
  await start(page, "Explore a sample project");
  await expect(editor(page)).toContainText("Departure");
  await page.screenshot({ path: info.outputPath("desktop.png") });
  await button(page, "Next section").click();
  await expect(editor(page)).toContainText("Arrival");
  await button(page, "Previous section").click();
  await expect(editor(page)).toContainText("Departure");
  await button(page, "Read").click();
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await button(page, "Outline").click();
  await button(page, "Try it yourself").click();
  await expect(page.getByRole("navigation", { name: "Outline" })).toBeHidden();
  await page.locator(".cm-section-mark button").last().click();
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await expect(editor(page)).toContainText("Arrival");
});

test("statistics, goals, standard mode and focus mode", async ({ page }) => {
  await start(page);
  await page.locator(".statusbar-count").click();
  await page.getByLabel("Document goal target").fill("500");
  await page.keyboard.press("Escape");
  await expect(page.locator(".statusbar-count")).toContainText("500");
  await page.locator(".daily-status").click();
  await expect(page.getByText(/Pasted text/)).toBeVisible();
  await button(page, "Typography & theme").click();
  await button(page, "Standard").click();
  await page.getByLabel("Keep count in focus mode").check();
  await page.getByLabel("Reading time").uncheck();
  await editor(page).click();
  await page.keyboard.type("three small words");
  await expect(page.locator(".toolbar")).toHaveCSS("opacity", "1");
  await expect(page.locator(".statusbar")).not.toContainText("min read");
  await button(page, "Focus mode").click();
  await expect(page.locator(".toolbar")).toBeHidden();
  await expect(page.locator(".statusbar-count")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".toolbar")).toBeVisible();
  await page.keyboard.press("Control+Shift+f");
  await expect(page.locator(".sidebar")).toBeHidden();
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("sidebar overlays the editor, overflow tools and canvas remain reachable", async ({ page }, info) => {
    await start(page, "Explore a sample project");
    await expect(page.locator(".sidebar")).toBeHidden();
    await page.screenshot({ path: info.outputPath("phone.png") });
    await button(page, "Toggle sidebar").tap();
    await page.getByRole("treeitem", { name: "Arrival" }).tap();
    await expect(page.locator(".sidebar")).toBeHidden();
    await expect(editor(page)).toContainText("Arrival");
    await button(page, "More").tap();
    await button(page, "Bulleted list").tap();
    await expect(editor(page)).toContainText("- Arrival");
    await button(page, "Toggle idea canvas").tap();
    await button(page, "Close canvas").tap();
    await expect(editor(page)).toBeVisible();
  });
});

test("a long document restores its reading position and keeps selection controls nearby", async ({ page }) => {
  await start(page);
  await page.keyboard.insertText("A paragraph in a long draft.\n\n".repeat(100));
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  const selection = page.locator(".cm-selectionBackground").first();
  const menu = page.locator(".selection-menu");
  await expect(menu).toBeVisible();
  const mark = (await selection.boundingBox())!;
  const tools = (await menu.boundingBox())!;
  expect(Math.abs(mark.x + mark.width / 2 - tools.x - tools.width / 2)).toBeLessThan(70);
  const scroller = page.locator(".cm-scroller");
  await scroller.evaluate(el => { el.scrollTop = 900; });
  await expect(menu).toBeHidden();
  await page.getByRole("treeitem", { name: "Welcome" }).click();
  await expect(editor(page)).toContainText("Welcome to Joyce");
  await page.getByRole("treeitem", { name: "Untitled" }).click();
  await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(800);
});

test("formatting stays reachable across window sizes and themes", async ({ page }) => {
  await start(page);
  for (const width of [320, 520, 600, 741, 820, 975, 1100, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    const toolbar = page.locator(".toolbar");
    await expect(toolbar.getByRole("button", { name: "More" })).toBeInViewport({ ratio: 1 });
    const overlap = await toolbar.locator("button:visible").evaluateAll(buttons => {
      const rects = buttons.map(b => b.getBoundingClientRect());
      return rects.some((r,i) => r.right > window.innerWidth || (i > 0 && r.left < rects[i-1].right - 1));
    });
    expect(overlap, String(width)).toBe(false);
  }
  await button(page, "Typography & theme").click();
  for (const theme of ["Light", "Cream", "Sepia", "Dark", "Auto"]) {
    await button(page, theme).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme.toLowerCase());
    const ratios = await page.evaluate(() => {
      const styles = getComputedStyle(document.documentElement);
      const luminance = (name: string) => {
        const hex = styles.getPropertyValue(name).trim().slice(1);
        const values = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
          .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
      };
      return ["--text", "--ui-text", "--muted", "--quote", "--accent"].map(name => {
        const pair = [luminance(name), luminance("--bg")];
        return (Math.max(...pair) + .05) / (Math.min(...pair) + .05);
      });
    });
    expect(Math.min(...ratios), theme).toBeGreaterThanOrEqual(4.5);
  }
});

test("auto-hide restores the toolbar on interaction and on Escape", async ({ page }) => {
  await start(page);
  await editor(page).pressSequentially("Hello");
  await expect(page.locator(".toolbar")).toHaveCSS("opacity", "0");
  await page.keyboard.press("Escape");
  await expect(page.locator(".toolbar")).toHaveCSS("opacity", "1");
  await page.keyboard.type(" there");
  await expect(page.locator(".toolbar")).toHaveCSS("opacity", "0");
  await page.mouse.move(30, 30);
  await expect(page.locator(".toolbar")).toHaveCSS("opacity", "1");
});

test("reading from a later chapter keeps Edit on that chapter", async ({ page }) => {
  await start(page, "Explore a sample project");
  await button(page, "Next section").click();
  await expect(editor(page)).toContainText("Arrival");
  await button(page, "Read").click();
  await expect(button(page, "Edit")).toHaveAttribute("title", "Edit Arrival");
  await button(page, "Edit").click();
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await expect(editor(page)).toContainText("Arrival");
});
