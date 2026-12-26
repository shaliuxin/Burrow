import { expect, test } from '@playwright/test';

test.describe('Simplified Chinese system language', () => {
  test.use({ locale: 'zh-CN' });

  test('defaults to Simplified Chinese and switches languages live in settings', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('界面预览 · 示例数据')).toBeVisible();
    await expect(page.getByRole('heading', { name: '这里状态不错。' })).toBeVisible();
    const navigation = page.getByRole('navigation');
    for (const name of [
      '清理',
      '优化',
      '应用',
      '分析',
      '重复文件',
      '残留项',
      '相似照片',
      '端口',
      '网络',
      '联网诊断',
      '设置',
    ])
      await expect(navigation.getByRole('button', { name, exact: true })).toBeVisible();

    await navigation.getByRole('button', { name: '设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    for (const tab of ['通用', '维护', '高级'])
      await expect(page.getByRole('tab', { name: tab, exact: true })).toBeVisible();
    const language = page.getByRole('combobox', { name: '显示语言' });
    await expect(language).toHaveValue('system');
    await expect(language.locator('option')).toHaveText([
      '跟随系统（简体中文）',
      '简体中文',
      'English',
    ]);

    await language.selectOption('en');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Display language' })).toHaveValue('en');
    await expect(page.getByRole('status').filter({ hasText: 'Preferences saved' })).toBeVisible();
    await expect(navigation.getByRole('button', { name: 'Clean', exact: true })).toBeVisible();

    await page.getByRole('combobox', { name: 'Display language' }).selectOption('system');
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '显示语言' })).toHaveValue('system');
  });

  test('localizes scan, history, doctor and network pages end to end', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation').getByRole('button', { name: '清理', exact: true }).click();
    await expect(page.getByRole('heading', { name: '清理', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '扫描临时文件', exact: true }).click();
    await expect(page.getByText('临时文件 · 超过 7 天').first()).toBeVisible();
    await expect(page.getByRole('button', { name: '复核并回收', exact: true })).toBeDisabled();
    await expect(page.getByRole('status').filter({ hasText: '仅为示例文件' })).toBeVisible();

    await page.getByRole('navigation').getByRole('button', { name: '监控', exact: true }).click();
    await page.getByRole('tab', { name: '历史', exact: true }).click();
    await expect(page.getByRole('heading', { name: '历史', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '5分', exact: true }).click();
    await expect(page.getByText(/个样本 · 保存在本地/)).toBeVisible();

    await page.getByRole('tab', { name: '活动', exact: true }).click();
    await expect(page.getByRole('heading', { name: '全新的开始。' })).toBeVisible();

    await page.getByRole('tab', { name: '系统体检', exact: true }).click();
    await page.getByRole('button', { name: '开始体检', exact: true }).click();
    await expect(page.getByText('示例网络适配器')).toBeVisible();
    await expect(page.getByText('预览数据；未执行任何网络检查。')).toBeVisible();

    await page.getByRole('navigation').getByRole('button', { name: '网络', exact: true }).click();
    await expect(page.getByRole('heading', { name: '网络接口', exact: true })).toBeVisible();
    await expect(page.getByText('接收', { exact: true }).first()).toBeVisible();
  });

  test('keeps English system language on English and allows forcing Chinese', async ({ browser }) => {
    const context = await browser.newContext({ locale: 'en-US' });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:5173/');
    await expect(page.getByText('UI preview · example data')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Looking good in here.' })).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Settings', exact: true }).click();
    const language = page.getByRole('combobox', { name: 'Display language' });
    await expect(language).toHaveValue('system');
    await expect(language.locator('option').first()).toHaveText('Follow system (English)');
    await language.selectOption('zh-Hans');
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: '显示语言' })).toHaveValue('zh-Hans');
    await page.getByRole('combobox', { name: '显示语言' }).selectOption('en');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await context.close();
  });
});
