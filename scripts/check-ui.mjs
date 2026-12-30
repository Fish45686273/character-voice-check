// 仅使用独立的浏览器上下文和静态示例，不读取 .env 或作者的数据库。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

const server = spawn(process.execPath, ['scripts/serve.js'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
});
let browser;
try {
  const [line] = await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw Error('预览服务启动失败'); }),
  ]);
  const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: process.env.CHROME_CHANNEL || 'chrome' });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1024 }, reducedMotion: 'reduce', locale: 'zh-CN',
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const click = (label) => page.getByText(label, { exact: true }).click();
  const nav = (label) => page.locator('.rail-btn:visible, .dock-btn:visible')
    .filter({ hasText: label }).click();
  async function screenshot(name) {
    if (!process.argv.includes('--screenshots')) return;
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `docs/screenshots/${name}.png`, animations: 'disabled' });
  }

  await page.goto(url);
  await page.waitForSelector('.msg');
  await screenshot('rehearsal');
  await click('对比指纹 →');
  assert.match(await page.locator('.compare-summary').innerText(), /陈九 ↔ 赵铁头/);
  assert.equal(await page.locator('.matrix-cell').count(), 9);
  await screenshot('compare');
  await nav('设置');
  const grain = page.getByRole('slider', { name: '底纹颗粒' });
  await grain.press('ArrowLeft');
  assert.equal(await grain.evaluate((e) => e === document.activeElement), true);
  await grain.press('ArrowRight');
  await click('墨青');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'ink');
  await nav('指纹');
  await screenshot('compare-ink');
  await click('开始盲测');
  await page.getByText(/遮名片段/).waitFor();
  await nav('设置');
  await click('冷白');
  await nav('体检');
  for (const label of ['填入示例', '开始体检', '生成区分度报告']) await click(label);
  assert.match(await page.locator('.rank-row').first().innerText(), /陈九 ↔ 赵铁头\s*分不开/);

  for (const width of [1440, 1280, 1100, 900, 767, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 920 });
    for (const label of ['体检', '指纹', '导出', '设置', '排练']) {
      await nav(label);
      // 宽表可在自己的容器内横向滚动，外部面板不应溢出。
      const overflow = await page.evaluate(() => [...document.querySelectorAll(
        '.stage,.stage-head,.stage-foot,.stage-body,.card,.composer,.inspector-body,.library-scroll,.dock'
      )].filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map((el) => el.className));
      assert.deepEqual(overflow, [], `${width}px ${label} 出现横向溢出 ${overflow.join(', ')}`);
    }
    if (width === 390) await screenshot('mobile');
    if (width < 1024) {
      await page.locator('#toggleLibrary').click();
      await page.locator('#library .char-row').first().click();
      await page.waitForSelector('#drawerPanel button');
      await page.keyboard.press('Escape');
      await page.waitForSelector('#drawerPanel button', { state: 'detached' });
      assert.equal(await page.locator('#library').getAttribute('data-open'), 'true');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#library').getAttribute('data-open'), 'false');
    }
    if (width < 1280) {
      await page.locator('#toggleInspector').click();
      await page.locator('#closeInspector').click();
      await page.locator('#toggleInspector').click();
    }
    await page.locator('.constraint-link').first().click();
    assert.equal(await page.locator('.line-dialogue:focus').count(), 1);
    assert.ok(await page.locator('#panelShade').isHidden());
    console.log(`${width}px ✓`);
  }

  await page.setViewportSize({ width: 1440, height: 940 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const label of ['体检', '指纹', '设置', '导出', '排练']) {
    await nav(label);
    await page.waitForFunction(() => {
      const indicator = document.querySelector('#railCapsule');
      const active = document.querySelector('.rail-btn[aria-selected=true]');
      return !indicator.getAnimations().length &&
        Math.abs(indicator.getBoundingClientRect().y - active.getBoundingClientRect().y) < 1;
    });
  }
  await page.locator('#brandBtn').click();
  await page.waitForSelector('#drawerPanel button');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#drawerPanel button', { state: 'detached' });
  assert.deepEqual(errors, []);
  console.log('界面回归测试通过');
} finally {
  server.kill();
  await browser?.close();
}
