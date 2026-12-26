import { expect, test, type Page } from '@playwright/test';
import type { BurrowAPI, Snapshot } from '../../src/shared/contracts';

declare global {
  interface Window {
    optimizeTest: { calls: string[] };
  }
}

async function desktop(page: Page) {
  await page.addInitScript(() => {
    const snapshot: Snapshot = {
      timestamp: Date.now(),
      hostname: 'TEST-PC',
      platform: 'win32',
      osVersion: 'Windows 11',
      uptime: 100,
      cpu: { usage: 10, cores: 4, model: 'Test CPU' },
      memory: { used: 100, total: 1000, percent: 10 },
      disks: [],
      network: [{ name: 'Ethernet', address: '192.0.2.1', rx: 10, tx: 20 }],
      battery: null,
      processes: [],
      warnings: [],
    };
    window.optimizeTest = { calls: [] };
    const settings = {
      theme: 'dark' as const,
      sampleInterval: 3,
      retentionDays: 30,
      minimizeToTray: true,
      language: 'system' as const,
    };
    const api: BurrowAPI = {
      mode: 'desktop',
      getSnapshot: async () => snapshot,
      getHistory: async () => [],
      getActivity: async () => [],
      getSettings: async () => settings,
      saveSettings: async (next) => next,
      chooseFolder: async () => 'C:\\Users\\Test\\Pictures',
      scan: async (kind, root) => ({
        id: 'scan-1',
        kind,
        root: root ?? 'C:\\Users\\Test\\AppData',
        entries: [],
        totalBytes: 0,
        scanned: 0,
        skipped: 0,
        truncated: false,
        cancelled: false,
        timestamp: Date.now(),
      }),
      cancelScan: async () => {},
      recycle: async () => ({
        recycled: 0,
        recycledIds: [],
        bytes: 0,
        failures: [],
        cancelled: false,
      }),
      reveal: async () => {},
      getApps: async () => [],
      openAppsSettings: async () => {},
      getPorts: async () => [],
      diagnose: async () => [],
      optimize: async (action) => {
        window.optimizeTest.calls.push(action);
        if (action === 'trim-disk')
          throw new Error('Administrator privileges are required for this maintenance action.');
        return `recorded:${action}`;
      },
      checkup: async () => ({
        timestamp: Date.now(),
        tempBytes: 0.72 * 1024 ** 3,
        tempCount: 3,
        tempTruncated: false,
        startupCount: 8,
        isAdmin: false,
        diagnostics: [
          {
            name: 'Example network adapter',
            status: 'pass',
            detail: 'Ethernet · 192.0.2.1 · reachable.',
          },
        ],
      }),
      thumbnail: async () => null,
      windowAction: async () => {},
      onSnapshot: () => () => {},
      onScanProgress: () => () => {},
    };
    window.burrow = api;
  });
  await page.goto('/');
}

test('leftovers and similar photos review pages are functional in preview', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const navigation = page.getByRole('navigation');

  await navigation.getByRole('button', { name: 'Leftovers', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Leftovers', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Scan for leftovers', exact: true }).click();
  await expect(page.getByText(/3 folders ·/)).toBeVisible();
  await expect(page.locator('.tool-leftovers tbody tr')).toHaveCount(3);
  await expect(page.locator('.tool-leftovers').getByText('Leftover data · previously installed app')).toHaveCount(3);
  await page.getByRole('checkbox', { name: 'Select leftover folder OldNoteApp' }).check();
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Filter leftover folders' }).fill('Pixel');
  await expect(page.locator('.tool-leftovers tbody tr')).toHaveCount(1);
  await expect(page.locator('.tool-leftovers tbody')).toContainText('PixelForge');
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click();

  await navigation.getByRole('button', { name: 'Similar Photos', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Similar Photos', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Find similar photos', exact: true }).click();
  await expect(page.getByText(/2 groups · .* in extra shots/)).toBeVisible();
  await expect(page.locator('.tool-photo-group')).toHaveCount(2);
  const firstGroup = page.locator('.tool-photo-group').first();
  const secondGroup = page.locator('.tool-photo-group').nth(1);
  await page.getByRole('button', { name: 'Select extra shots', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Selected the extra shots' }),
  ).toBeVisible();
  await expect(page.getByText('3 selected', { exact: true })).toBeVisible();
  await expect(page.getByText('Keeping 1', { exact: true })).toHaveCount(2);
  await expect(firstGroup.locator('.tool-keep-tag')).toHaveCount(1);
  await expect(secondGroup.locator('.tool-keep-tag')).toHaveCount(1);
  await expect(firstGroup.locator('input[type=checkbox]:disabled')).toHaveCount(1);
  await expect(secondGroup.locator('input[type=checkbox]:disabled')).toHaveCount(1);
  await expect(secondGroup.locator('.tool-keep-tag')).toHaveCount(1);
  await expect(firstGroup.locator('input[type=checkbox]:disabled')).toHaveCount(1);
  await expect(secondGroup.locator('input[type=checkbox]:disabled')).toHaveCount(1);
  const secondRow = secondGroup.locator('input[type=checkbox]').nth(1);
  await secondRow.uncheck();
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible();
  await expect(page.getByText('Keeping 2', { exact: true })).toHaveCount(1);
  await expect(secondGroup.locator('input[type=checkbox]').first()).toBeEnabled();
  await expect(page.getByText(/Keeping 3 files across 2 groups/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('optimize lists every maintenance action and one-pass checkup reports results', async ({
  page,
}) => {
  await desktop(page);
  const navigation = page.getByRole('navigation');
  await navigation.getByRole('button', { name: 'Optimize', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Optimize', exact: true })).toBeVisible();
  await expect(page.locator('.tool-optimize-card')).toHaveCount(7);
  await expect(
    page.locator('.tool-optimize-card .pill').filter({ hasText: /^Administrator required$/ }),
  ).toHaveCount(3);
  await expect(page.getByText('Restart to apply')).toHaveCount(1);

  await page.getByRole('button', { name: 'Review & run · Flush DNS cache' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'recorded:flush-dns' })).toBeVisible();
  await page.getByRole('button', { name: 'Review & run · Optimize system drive' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Administrator privileges are required' }),
  ).toBeVisible();
  await expect
    .poll(async () => page.evaluate(() => window.optimizeTest.calls))
    .toEqual(['flush-dns', 'trim-disk']);

  await navigation.getByRole('button', { name: 'Monitor', exact: true }).click();
  await page.getByRole('tab', { name: 'Tune-Up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'One-pass checkup' })).toBeVisible();
  await page.getByRole('button', { name: 'Run one-pass checkup', exact: true }).click();
  await expect(page.getByText(/3 items older than 7 days/)).toBeVisible();
  await expect(page.getByText('8 startup entries found', { exact: true })).toBeVisible();
  await expect(page.getByText('All 1 connection check passed.', { exact: true })).toBeVisible();
  await expect(page.getByText(/Ethernet · 192\.0\.2\.1 · reachable\./)).toBeVisible();
  await expect(page.getByText(/Run Burrow as administrator/)).toBeVisible();
  await expect(page.getByText(/Checked at/)).toBeVisible();
  await page.getByRole('button', { name: 'Review in Clean', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Clean', exact: true })).toBeVisible();
});

test.describe('Simplified Chinese new tool pages', () => {
  test.use({ locale: 'zh-CN' });

  test('shows localized leftovers, photos, optimize and checkup controls', async ({ page }) => {
    await page.goto('/');
    const navigation = page.getByRole('navigation');
    await navigation.getByRole('button', { name: '残留项', exact: true }).click();
    await page.getByRole('button', { name: '扫描残留项', exact: true }).click();
    await expect(page.getByText(/3 个文件夹 ·/)).toBeVisible();
    await expect(page.getByText('应用数据文件夹')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: '列入原因' })).toBeVisible();

    await navigation.getByRole('button', { name: '相似照片', exact: true }).click();
    await page.getByRole('button', { name: '查找相似照片', exact: true }).click();
    await expect(page.getByText(/2 组 · 多余照片共/)).toBeVisible();
    await page.getByRole('button', { name: '选择多余的相似照片', exact: true }).click();
    await expect(page.getByText('已选 3 项', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '复核并回收', exact: true })).toBeDisabled();

    await navigation.getByRole('button', { name: '优化', exact: true }).click();
    await expect(page.locator('.tool-optimize-card')).toHaveCount(7);
    await expect(page.getByRole('heading', { name: '重建字体缓存' })).toBeVisible();
    await expect(
      page.locator('.tool-optimize-card .pill').filter({ hasText: /^需要管理员权限$/ }),
    ).toHaveCount(3);

    await navigation.getByRole('button', { name: '监控', exact: true }).click();
    await page.getByRole('tab', { name: '一键整理', exact: true }).click();
    await page.getByRole('button', { name: '开始一键体检', exact: true }).click();
    await expect(page.getByText(/3 项超过 7 天的临时文件/)).toBeVisible();
    await expect(page.getByText('发现 8 个开机启动项', { exact: true })).toBeVisible();
    await expect(page.getByText('1 项连接检查全部通过。', { exact: true })).toBeVisible();
    await expect(page.getByText('去清理页复核', { exact: true })).toBeVisible();
  });
});
