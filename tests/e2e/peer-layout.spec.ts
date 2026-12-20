import { expect, test } from '@playwright/test';

for (const skin of ['classic', 'pixel'] as const) {
  test(`${skin}: narrow peer rows wrap the name and country without wrapping the status`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    await page.locator(`.skin-switch [data-skin="${skin}"]`).click();
    const result = await page.evaluate(() => {
      const container = document.createElement('div');
      container.style.width = '230px';
      const list = document.createElement('ul');
      list.className = 'peers';
      const row = document.createElement('li');
      const identity = document.createElement('span');
      identity.append('Alexandra Johnson ');
      const country = document.createElement('small');
      country.className = 'muted';
      country.textContent = 'Democratic Republic of the Congo';
      identity.append(country);
      const status = document.createElement('span');
      status.className = 'mono small';
      status.textContent = '62 years · working';
      row.append(identity, status);
      list.append(row);
      container.append(list);
      document.querySelector('main')!.append(container);
      const text = document.createRange();
      text.selectNodeContents(country);
      const right = status.getBoundingClientRect().left;
      return {
        width: row.clientWidth,
        contentWidth: row.scrollWidth,
        identityStaysLeft: Array.from(text.getClientRects()).every((part) => part.right <= right + 1),
        statusWrap: getComputedStyle(status).whiteSpace,
      };
    });
    expect(result.contentWidth).toBeLessThanOrEqual(result.width + 1);
    expect(result.identityStaysLeft).toBe(true);
    expect(result.statusWrap).toBe('nowrap');
  });
}
