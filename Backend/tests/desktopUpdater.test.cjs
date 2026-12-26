'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  FOUR_HOURS_MS,
  createUpdaterService,
  isAllowedFeedUrl
} = require('../../legacy-desktop/electron-app/resources/app/updaterService.cjs');

class MockAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.autoDownload = false;
    this.autoInstallOnAppQuit = true;
    this.allowDowngrade = false;
    this.channel = null;
    this.feed = null;
    this.checkCalls = 0;
    this.quitAndInstallCalls = 0;
  }
  setFeedURL(cfg) {
    this.feed = cfg;
  }
  async checkForUpdates() {
    this.checkCalls += 1;
    this.emit('checking-for-update');
    return { updateInfo: { version: '0.3.3' } };
  }
  quitAndInstall() {
    this.quitAndInstallCalls += 1;
  }
}

test('desktop updater enforces 4h interval, HTTPS feed, channels, busy-guard, prompt, and rollback', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-updater-test-'));
  try {
    assert.equal(FOUR_HOURS_MS, 4 * 60 * 60 * 1000);
    assert.equal(isAllowedFeedUrl('https://royalcinema.in/releases/desktop/stable'), true);
    assert.equal(isAllowedFeedUrl('http://evil.example.com/update'), false);
    assert.equal(isAllowedFeedUrl('http://127.0.0.1:3094/releases'), true);

    const mock = new MockAutoUpdater();
    let promptCount = 0;
    let promptConfirm = false;

    const svc = createUpdaterService({
      autoUpdater: mock,
      userDataDir: tmpDir,
      currentVersion: '0.3.2',
      onPromptInstall: async () => {
        promptCount += 1;
        return promptConfirm;
      }
    });

    // Startup + 4-hour periodic schedule
    svc.start({ startupDelayMs: 20, intervalMs: FOUR_HOURS_MS });
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(mock.checkCalls >= 1, 'Expected startup checkForUpdates call');
    assert.equal(mock.autoDownload, true);
    assert.equal(mock.autoInstallOnAppQuit, false);
    assert.equal(mock.allowDowngrade, true);
    assert.equal(mock.channel, 'latest');
    assert.equal(mock.feed.url, 'https://royalcinema.in/releases/desktop/stable');

    // Channel switch to staging
    svc.setChannel('staging');
    assert.equal(svc.getChannel(), 'staging');
    assert.equal(mock.channel, 'staging');
    assert.equal(mock.feed.url, 'https://royalcinema.in/releases/desktop/staging');

    // Switch back to stable
    svc.setChannel('stable');
    assert.equal(svc.getChannel(), 'stable');

    // Simulate active booking / open shift -> update-downloaded must defer prompt & block install
    await svc.setBusyState('active_booking', true);
    mock.emit('update-available', { version: '0.3.3' });
    mock.emit('download-progress', { percent: 55 });
    mock.emit('update-downloaded', { version: '0.3.3' });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(svc.getStatus().state, 'downloaded_deferred');
    assert.equal(svc.getStatus().deferredByBusy, true);
    assert.equal(promptCount, 0, 'Must not prompt during active booking');
    assert.equal(mock.quitAndInstallCalls, 0);

    const blockedInstall = await svc.installDownloadedUpdate();
    assert.equal(blockedInstall.ok, false);
    assert.equal(blockedInstall.deferred, true);

    // Clear busy state -> now prompts user, user declines ("Later")
    promptConfirm = false;
    await svc.setBusyState('active_booking', false);
    assert.equal(promptCount, 1);
    assert.equal(svc.getStatus().state, 'ready_to_install');
    assert.equal(mock.quitAndInstallCalls, 0);

    // Explicit install when idle succeeds and records rollback history
    const res = await svc.installDownloadedUpdate();
    assert.equal(res.ok, true);
    assert.equal(mock.quitAndInstallCalls, 1);

    const rollback = svc.getRollbackInfo();
    assert.equal(rollback.previousStableVersion, '0.3.2');
    assert.ok(rollback.previousStableUrl.includes('Arteyssa-IT-Solutions-Setup-0.3.2.exe'));

    svc.stop();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
