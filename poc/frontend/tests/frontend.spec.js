// Mêmes tests pour les 3 candidats. APPS = "nom=url,nom=url,…"
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const XSS_NAME = '<img src=x onerror="window.__xss=1">';
const WCAG_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function parseApps(value) {
  if (!value) throw new Error("APPS manquant");
  return value.split(",").map((entry) => {
    const [name, url] = entry.split("=");
    return { name, url };
  });
}

async function axeViolations(page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
  return violations.map((violation) => `${violation.id} (${violation.nodes.length})`);
}

async function tabUntilFocused(page, id, maxTabs) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate(() => document.activeElement?.id) === id) return;
  }
  throw new Error(`#${id} non atteint en ${maxTabs} Tab`);
}

for (const app of parseApps(process.env.APPS)) {
  test.describe(app.name, () => {
    test("1. XSS : le nom piégé s'affiche en texte, sans exécution", async ({ page }) => {
      await page.goto(app.url);
      await expect(page.getByText(XSS_NAME, { exact: true })).toBeVisible();
      await page.waitForTimeout(500); // laisse le temps à un éventuel onerror de se déclencher
      expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    });

    test("2. XSS contrôle négatif : l'échappatoire HTML exécute le script", async ({ page }) => {
      await page.goto(`${app.url}/?control=unsafe`);
      await expect.poll(() => page.evaluate(() => window.__xss)).toBe(1);
    });

    test("3. axe WCAG AA, écran en français", async ({ page }) => {
      await page.goto(app.url);
      await expect(page.locator("h1")).toHaveText("Mes workflows");
      expect(await axeViolations(page)).toEqual([]);
    });

    test("4. axe WCAG AA, écran en anglais", async ({ page }) => {
      await page.goto(app.url);
      await page.selectOption("#lang", "en");
      await expect(page.locator("h1")).toHaveText("My workflows");
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      expect(await axeViolations(page)).toEqual([]);
    });

    test("5. axe WCAG AA, message d'erreur affiché", async ({ page }) => {
      await page.goto(app.url);
      await page.getByRole("button").click();
      await expect(page.getByRole("alert")).toHaveText("Le nom est obligatoire.");
      await expect(page.locator("#name")).toHaveAttribute("aria-describedby", "name-error");
      expect(await axeViolations(page)).toEqual([]);
    });

    test("6. axe contrôle négatif : un champ sans label est détecté", async ({ page }) => {
      await page.goto(app.url);
      await page.locator('label[for="name"]').evaluate((label) => label.remove());
      expect(await axeViolations(page)).toContain("label (1)");
    });

    test("7. clavier seul : Tab jusqu'au champ, saisie, Entrée", async ({ page }) => {
      await page.goto(app.url);
      await tabUntilFocused(page, "name", 5);
      await page.keyboard.type("Ajouté au clavier");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("listitem").filter({ hasText: "Ajouté au clavier" })).toBeVisible();
    });
  });
}
