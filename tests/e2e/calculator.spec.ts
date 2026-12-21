import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const metricValues = async (page: Page) => {
  const vals = page.locator('.metric .v');
  await expect(vals).toHaveCount(5);
  // wait until the count-up animation has settled
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await vals.allInnerTexts());
    const stable = now === last;
    last = now;
    return stable;
  }, { intervals: [300, 300, 300, 500], timeout: 8000 }).toBe(true);
  return JSON.parse(last) as string[];
};

const GERMAN_CSV = '\uFEFFBeruf;Geburtsjahr;Abteilung;Wichtigkeit\r\nElektromeister;1960;Elektro;Hoch\r\nMaurer;1985;Bau;Mittel\r\nBuchhalterin;1962;;niedrig\r\n';

test('start address opens German', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/de\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Wissen, wer bald in Rente geht');
});

test('50-person example gives the reference numbers in German and English, and the switch keeps the data', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  const [people, , , r10, hi] = await metricValues(page);
  expect(Number(people)).toBe(50);
  expect(Number(r10)).toBeGreaterThan(0);
  const de = await metricValues(page);

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'What this means for you' })).toBeVisible();
  expect(await metricValues(page)).toEqual(de);
  expect(hi).toBe(de[4]);
  await expect(page.getByRole('button', { name: 'Show all 50 rows' })).toBeVisible();

  // remembered for the next visit
  await page.goto('/');
  await expect(page).toHaveURL(/\/en\/$/);
});

test('upload a German CSV, results calculate automatically', async ({ page }) => {
  await page.goto('/de/');
  await page.locator('input[type=file]').setInputFiles({ name: 'team.csv', mimeType: 'text/csv', buffer: Buffer.from(GERMAN_CSV, 'utf8') });
  await expect(page.locator('.entry tbody tr')).toHaveCount(3);
  const [people] = await metricValues(page);
  expect(people).toBe('3');
  await expect(page.getByText('Geladen aus team.csv.')).toBeVisible();
  await expect(page.locator('.mkt tbody tr').first()).toContainText('Bauelektrik');
});

test('role details, chart and more tools open as dialogs and close with Escape', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await page.locator('.rolebtn').first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Vor Ort einstellen')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();

  await page.getByRole('button', { name: 'Diagramm anzeigen' }).click();
  await expect(page.getByRole('dialog').locator('svg.chart')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Weitere Werkzeuge' }).click();
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  await page.getByLabel('Rentenalter').fill('65');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Rentenalter von 65')).toBeVisible();
});

test('editing after calculating shows the out-of-date note; empty rows are flagged', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await page.getByRole('button', { name: 'Person hinzufügen' }).click();
  await expect(page.getByText('Sie haben die Liste geändert.')).toBeVisible();
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await expect(page.getByText('1 Zeile ist noch nicht vollständig.')).toBeVisible();
  await expect(page.getByText('Beruf fehlt · Geburtsjahr fehlt')).toBeVisible();
});

test('legal pages are switched off: not linked, not built, not in the sitemap', async ({ page, request }) => {
  await page.goto('/de/');
  await expect(page.locator('footer a[href*="datenschutz"], footer a[href*="impressum"]')).toHaveCount(0);
  await expect(page.locator('footer')).toContainText('© ');
  for (const path of ['/de/datenschutz/', '/de/impressum/', '/en/privacy/', '/en/imprint/']) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain('<loc>https://wings49.com/de/</loc>');
  expect(sitemap).toContain('<loc>https://wings49.com/en/</loc>');
  expect(sitemap).not.toMatch(/datenschutz|impressum|privacy|imprint/);
  expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://wings49.com/sitemap.xml');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://wings49.com/de/');
});

test('no request leaves the site (fonts and scripts are self-hosted)', async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const external: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('data:') && new URL(r.url()).origin !== origin) external.push(r.url()); });
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});

test('embed mode hides the hero and site navigation', async ({ page }) => {
  await page.goto('/de/?embed=1');
  await expect(page.locator('html')).toHaveClass(/sr-embed/);
  await expect(page.locator('.hero')).toBeHidden();
  await expect(page.locator('#sr-team-h')).toBeVisible();
});


test('paste rows from Excel into the table', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Alles löschen' }).click();
  await page.getByRole('button', { name: 'Person hinzufügen' }).first().click();
  const role = page.getByLabel('Beruf, Person 1', { exact: true });
  await expect(role).toBeFocused();
  await role.evaluate(el => {
    const dt = new DataTransfer();
    dt.setData('text/plain', 'Maurer\t1962\tBau\tHoch\nKoch\t1990\tKüche\tniedrig\n');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.entry tbody tr')).toHaveCount(2);
  await expect(page.getByLabel('Beruf, Person 2')).toHaveValue('Koch');
  await expect(page.getByText('2 Zeilen eingefügt.')).toBeVisible();
});

test('remove and clear can be undone', async ({ page }) => {
  await page.goto('/de/');
  const rows = page.locator('.entry tbody tr');
  await expect(rows).toHaveCount(12);
  await page.getByRole('button', { name: 'Person 1 entfernen' }).click();
  await expect(rows).toHaveCount(11);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(rows).toHaveCount(12);
  await page.getByRole('button', { name: 'Alles löschen' }).click();
  await expect(page.getByText('Noch keine Personen.')).toBeVisible();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(rows).toHaveCount(12);
});

test('opt-in: the list survives a reload only when "keep in this browser" is on', async ({ page }) => {
  await page.goto('/de/');
  await page.getByLabel('Beruf, Person 1', { exact: true }).fill('Testberuf A');
  await page.reload();
  await expect(page.getByLabel('Beruf, Person 1', { exact: true })).not.toHaveValue('Testberuf A');

  await page.getByLabel('Beruf, Person 1', { exact: true }).fill('Testberuf B');
  await page.getByLabel('Liste in diesem Browser speichern').check();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByLabel('Beruf, Person 1', { exact: true })).toHaveValue('Testberuf B');
  await expect(page.getByText('Ihre gespeicherte Liste wurde geladen.')).toBeVisible();

  await page.getByLabel('Liste in diesem Browser speichern').uncheck();
  expect(await page.evaluate(() => localStorage.getItem('sr_team'))).toBeNull();
});

test('report: PDF via print dialog and CSV download', async ({ page }) => {
  await page.addInitScript(() => { (window as unknown as { __prints: number }).__prints = 0; window.print = () => { (window as unknown as { __prints: number }).__prints++; }; });
  await page.goto('/de/');
  const pdf = page.getByRole('button', { name: 'Bericht als PDF speichern' });
  await expect(pdf).toBeDisabled();
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await expect(pdf).toBeEnabled();
  await pdf.click();
  await expect(page.locator('.print-report')).toBeAttached();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
  await expect(page.locator('.print-report .pr-people tbody tr')).toHaveCount(50);
  await expect(page.locator('.print-report h1')).toHaveText('Altersstruktur und Nachfolgeplanung');
  // the nine parts of the handover document, plus the appendix
  await expect(page.locator('.print-report section > h2')).toHaveText([
    '1. Zusammenfassung', '2. Altersstruktur', '3. Risiko je Stelle', '4. Arbeitsmarkt für Ihre Berufe', '5. Was verloren gehen könnte',
    '6. Zeitplan für die Nachfolge', '7. Nächste Schritte für dringende Stellen', '8. Szenario: die nächsten 10 Jahre', '9. Methode und Quellen',
    'Anhang: alle Personen nach Dringlichkeit',
  ]);
  await expect(page.locator('.print-report .pr-bar-row')).toHaveCount(6);
  await expect(page.locator('.print-report .pr-g-row:not(.pr-g-axis)').first()).toContainText('Bilanzbuchhalter/in');
  await expect(page.locator('.print-report .pr-chip').first()).toContainText('Ausbildereignung (AEVO)');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Ergebnisse als CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('skill-runway-ergebnisse.csv');
});

for (const lang of ['de', 'en'] as const) {
  test(`accessibility: no serious axe violations (${lang})`, async ({ page }) => {
    test.slow(); // axe scans take ~10 s each and can exceed the default timeout under parallel load
    // axe judges the settled page: fade-ins caught half-way would report false contrast failures
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/${lang}/`);
    await page.getByRole('button', { name: lang === 'de' ? 'Berechnen' : 'Calculate' }).click();
    await expect(page.locator('.metric')).toHaveCount(5);
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map(v => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  });
}

test('accessibility: role dialog and more tools', async ({ page }) => {
  test.slow();
  // axe judges the settled page: fade-ins caught half-way would report false contrast failures
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await page.locator('.rolebtn').first().click();
  let res = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Weitere Werkzeuge' }).click();
  for (const tab of ['Abteilungen', 'Fluktuation', 'Szenario', 'Einstellungen']) {
    await page.getByRole('tab', { name: tab }).click();
    res = await new AxeBuilder({ page }).include('dialog[open]').analyze();
    expect(res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id), tab).toEqual([]);
  }
});

test('settings fields accept typed values without jumping (e.g. retirement age 60, year 2030)', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await page.getByRole('button', { name: 'Weitere Werkzeuge' }).click();
  await page.getByRole('tab', { name: 'Einstellungen' }).click();
  const ret = page.getByLabel('Rentenalter', { exact: true });
  await ret.selectText();
  await ret.pressSequentially('60');
  await expect(ret).toHaveValue('60');
  const year = page.getByLabel('Planungsjahr');
  await year.selectText();
  await year.pressSequentially('2030');
  await expect(year).toHaveValue('2030');
  await year.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Wir rechnen ab 2030 und gehen von einem Rentenalter von 60 aus.')).toBeVisible();
});

test('chart bar opens the role panel and the page stays scroll-locked', async ({ page }) => {
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await page.getByRole('button', { name: 'Diagramm anzeigen' }).click();
  await page.locator('rect.bar').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Vor Ort einstellen')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.locator('html')).toHaveClass(/sr-noscroll/);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveClass(/sr-noscroll/);
  await expect(page.getByRole('button', { name: 'Diagramm anzeigen' })).toBeFocused();
});

test('embedded on a host page: iframe grows and shrinks, dialogs open in view, language switch keeps embed mode', async ({ page }) => {
  await page.route('http://localhost:4173/host-test.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0"><div style="height:300px">Host header</div><div data-skill-runway data-lang="de"></div><div style="height:800px">Host footer</div><script src="http://localhost:4173/embed.js"></script></body></html>' }));
  await page.goto('http://localhost:4173/host-test.html');
  const frameEl = page.locator('iframe');
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('#sr-team-h')).toBeVisible();
  await expect(frame.locator('.hero')).toBeHidden();
  const h1 = await frameEl.evaluate(f => f.getBoundingClientRect().height);
  await frame.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await expect.poll(() => frameEl.evaluate(f => f.getBoundingClientRect().height)).toBeGreaterThan(h1 + 200);
  await frame.getByRole('button', { name: 'Alles löschen' }).click();
  await expect.poll(() => frameEl.evaluate(f => f.getBoundingClientRect().height)).toBeLessThan(h1 + 200);

  // dialog opens inside the visible part of the page
  await frame.getByRole('button', { name: 'Rückgängig' }).click();
  await frame.getByRole('button', { name: 'Berechnen' }).click();
  const btn = frame.getByRole('button', { name: 'Wie wird gerechnet?' });
  await btn.scrollIntoViewIfNeeded();
  await btn.click();
  const dlg = frame.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await page.waitForTimeout(300);
  const box = await dlg.boundingBox();
  const vh = page.viewportSize()!.height;
  expect(box!.y).toBeGreaterThanOrEqual(-5);
  expect(box!.y).toBeLessThan(vh);
  await page.keyboard.press('Escape');

  // switching language inside the iframe keeps embed mode
  await frame.getByRole('button', { name: 'English' }).click();
  await expect(frame.locator('#sr-team-h')).toHaveText('Your team');
  await expect(frame.locator('.hero')).toBeHidden();
  expect(await frameEl.evaluate(f => (f as HTMLIFrameElement).contentWindow!.location.search)).toContain('embed=1');
});

test('responsive: nothing spills past the screen edge from small phones to large desktops', async ({ page }) => {
  const overflow = () => page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const bad = [...document.querySelectorAll('body *')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > W + 1 && !el.closest('.tbl-wrap, .print-report, .sr-only');
    }).map(el => el.tagName + '.' + (el.getAttribute('class') ?? ''));
    return { page: document.documentElement.scrollWidth - W, bad: bad.slice(0, 5) };
  });
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await metricValues(page);
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [900, 1200], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(overflow, { message: `page fits at ${width}px` }).toEqual({ page: 0, bad: [] });
    // tables fit their card on tablets and up; phones show them as cards
    const scroll = await page.locator('.tbl-wrap').evaluateAll(els => els.map(e => e.scrollWidth - e.clientWidth));
    expect(Math.max(...scroll), `tables fit at ${width}px`).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Weitere Werkzeuge' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    const box = (await dlg.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
    const tabs = await dlg.locator('.tabs').evaluate(e => e.scrollWidth - e.clientWidth);
    expect(tabs, `dialog tabs fit at ${width}px`).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  }
});

test('optional experience and certificates: typed in "Mehr Angaben", shown in the report, kept when saving', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => {}; });
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Alles löschen' }).click();
  await page.getByRole('button', { name: 'Person hinzufügen' }).first().click();
  await page.getByLabel('Beruf, Person 1', { exact: true }).fill('Elektromeister');
  await page.getByLabel('Geburtsjahr, Person 1', { exact: true }).fill('1961');
  await expect(page.getByLabel('Berufserfahrung in Jahren, Person 1', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Mehr Angaben' }).click();
  await page.getByLabel('Berufserfahrung in Jahren, Person 1', { exact: true }).pressSequentially('3a5');
  await expect(page.getByLabel('Berufserfahrung in Jahren, Person 1', { exact: true })).toHaveValue('35');
  await page.getByLabel('Zertifikate, Person 1', { exact: true }).fill('Meisterbrief; Schweißschein');
  await page.getByLabel('Liste in diesem Browser speichern').check();
  await page.getByRole('button', { name: 'Berechnen' }).click();
  await page.getByRole('button', { name: 'Bericht als PDF speichern' }).click();
  const loss = page.locator('.print-report section').nth(4);
  await expect(loss).toContainText('35 Jahre Berufserfahrung');
  await expect(loss.locator('.pr-chip')).toHaveText(['Meisterbrief', 'Schweißschein']);
  await expect(loss).not.toContainText('Tipp:');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sr_team') ?? '{}').rows?.[0])).toMatchObject({ exp: 35, certs: 'Meisterbrief; Schweißschein' });
  await page.reload();
  await page.getByRole('button', { name: 'Mehr Angaben' }).click();
  await expect(page.getByLabel('Zertifikate, Person 1', { exact: true })).toHaveValue('Meisterbrief; Schweißschein');
});

test('production headers: CSP is sent and nothing violates it; no console errors; 404s are real', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) problems.push(`${page.url()}: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`${page.url()}: ${e.message}`));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e =>
    console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`)));

  for (const path of ['/de/', '/en/', '/', '/de/?embed=1', '/en/?embed=1']) {
    const res = (await page.goto(path))!;
    expect(res.status(), path).toBe(200);
    expect(res.headers()['content-security-policy'], `${path} must carry the CSP`).toContain("script-src 'self'");
    await page.waitForLoadState('networkidle');
  }
  // exercise the parts that set styles and open dialogs from script
  await page.goto('/de/');
  await page.getByRole('button', { name: 'Beispiel mit 50 Personen' }).click();
  await expect(page.locator('.metric')).toHaveCount(5);
  await page.locator('.rolebtn').first().click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Weitere Werkzeuge' }).click();
  await page.getByRole('tab', { name: 'Abteilungen' }).click();
  await page.keyboard.press('Escape');

  for (const [path, lang] of [['/de/gibt-es-nicht', 'de'], ['/en/does-not-exist', 'en']] as const) {
    const res = (await page.goto(path))!;
    expect(res.status(), path).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
  }
  expect(problems).toEqual([]);
});

test('paste from Excel with blank birth months: months stay empty, rows replace the examples, nothing slides into another column', async ({ page }) => {
  await page.goto('/en/');
  await expect(page.locator('.entry tbody tr').first()).toBeVisible();
  // The clipboard button is added after hydration, so once it shows, the paste listener is active.
  await expect(page.locator('.paste-row button')).toBeVisible();
  const tsv = 'Welder\t1966\t\tProduction\tHigh\t12\tWelding cert\r\nNurse\t1970\t5\tCare\tMedium\t8\t\r\nCook\t1988\t\t\tLow\t3\t\r\n';
  await page.evaluate(t => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, tsv);
  await expect(page.locator('.entry tbody tr')).toHaveCount(3);
  const rows = await page.$$eval('.entry tbody tr', trs => trs.map(tr => [...tr.querySelectorAll('input, select')].map(e => (e as HTMLInputElement).value)));
  expect(rows.map(r => r.slice(0, 3))).toEqual([['Welder', '1966', ''], ['Nurse', '1970', '5'], ['Cook', '1988', '']]);
});
