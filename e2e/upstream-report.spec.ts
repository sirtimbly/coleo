import { expect, test } from "@playwright/test";
import { installMockApi } from "./support/fixtures";

test("review a Coleo discovery on GitHub from the discoveries sheet", async ({ page }) => {
  const discovery = { id: "release-failure", title: "Private workspace symptom", status: "acknowledged",
    kind: "potential_blocker", armName: "worker", severity: "warning", createdAt: "2026-11-01T12:00:00Z" };
  await installMockApi(page, { discoveries: [
    { ...discovery, metadata: { upstreamProblem: "task-list-lookup" } },
    { ...discovery, id: "project", title: "Project discovery", metadata: {} },
  ] });
  let preparations = 0;
  await page.route("**/api/discoveries/release-failure/upstream-report", route => {
    expect(route.request().postDataJSON()).toEqual({ mode: "prepare" });
    preparations++;
    return route.fulfill({ json: { state: "ready", detail: "Ready", title: "Public symptom",
      body: "Verified public version", needsEditing: false } });
  });
  await page.goto("/grid");
  await page.getByRole("tab", { name: /Discoveries/ }).click();
  await page.getByRole("gridcell", { name: discovery.title, exact: true }).click();
  const prepare = page.getByRole("button", { name: "Prepare GitHub issue" });
  await expect(prepare).toBeVisible();
  expect(preparations).toBe(0);
  await prepare.click();
  const link = page.getByRole("link", { name: /Review draft on GitHub/ });
  await expect(link).toHaveAttribute("href", "https://github.com/sirtimbly/coleo/issues/new?title=Public+symptom&body=Verified+public+version");
  await page.getByRole("gridcell", { name: "Project discovery", exact: true }).click();
  await expect(link).toHaveCount(0);
  await expect(prepare).toHaveCount(0);
  expect(preparations).toBe(1);
});
