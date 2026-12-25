'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const DEFAULT_STABLE_FEED = 'https://royalcinema.in/releases/desktop/stable';
const DEFAULT_STAGING_FEED = 'https://royalcinema.in/releases/desktop/staging';

function normalizeChannel(ch) {
  return String(ch || '').trim().toLowerCase() === 'staging' ? 'staging' : 'stable';
}

function isAllowedFeedUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function createUpdaterService({
  autoUpdater,
  userDataDir,
  currentVersion = '0.3.2',
  onStatus = () => {},
  onPromptInstall = null,
  checkExternalBusy = null
} = {}) {
  const channelFile = path.join(userDataDir || '.', 'update-channel.json');
  const historyFile = path.join(userDataDir || '.', 'update-history.json');

  let channel = normalizeChannel(process.env.ROYAL_UPDATE_CHANNEL);
  try {
    if (!process.env.ROYAL_UPDATE_CHANNEL && fs.existsSync(channelFile)) {
      const saved = JSON.parse(fs.readFileSync(channelFile, 'utf8'));
      if (saved && saved.channel) channel = normalizeChannel(saved.channel);
    }
  } catch {}

  const busyReasons = new Set();
  let startupTimer = null;
  let periodicTimer = null;
  let pendingPromptInfo = null;
  let status = {
    state: 'idle',
    channel,
    currentVersion,
    availableVersion: null,
    downloadedVersion: null,
    progressPercent: 0,
    deferredByBusy: false,
    busyReasons: [],
    lastCheckedAt: null,
    error: null
  };

  function emitStatus(patch) {
    status = {
      ...status,
      ...patch,
      channel,
      busyReasons: Array.from(busyReasons)
    };
    try { onStatus(status); } catch {}
    return status;
  }

  function getFeedUrl(targetChannel = channel) {
    const custom = String(process.env.ROYAL_UPDATE_FEED_URL || '').trim().replace(/\/+$/, '');
    const candidate = custom || (targetChannel === 'staging' ? DEFAULT_STAGING_FEED : DEFAULT_STABLE_FEED);
    if (!isAllowedFeedUrl(candidate)) {
      throw new Error(`Insecure or invalid update feed URL rejected: ${candidate}`);
    }
    return candidate;
  }

  function configureUpdater() {
    if (!autoUpdater) return;
    const feedUrl = getFeedUrl(channel);
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = true;
    autoUpdater.channel = channel === 'staging' ? 'staging' : 'latest';
    if (typeof autoUpdater.setFeedURL === 'function') {
      autoUpdater.setFeedURL({
        provider: 'generic',
        url: feedUrl,
        channel: autoUpdater.channel
      });
    }
  }

  function saveHistory(patch) {
    try {
      let existing = {};
      if (fs.existsSync(historyFile)) {
        existing = JSON.parse(fs.readFileSync(historyFile, 'utf8')) || {};
      }
      const next = {
        ...existing,
        currentVersion,
        channel,
        updatedAt: new Date().toISOString(),
        ...patch
      };
      fs.mkdirSync(path.dirname(historyFile), { recursive: true });
      fs.writeFileSync(historyFile, JSON.stringify(next, null, 2));
    } catch {}
  }

  function getRollbackInfo() {
    try {
      if (fs.existsSync(historyFile)) {
        const data = JSON.parse(fs.readFileSync(historyFile, 'utf8')) || {};
        return {
          ok: true,
          currentVersion,
          previousStableVersion: data.previousStableVersion || null,
          previousStableUrl: data.previousStableUrl || `${DEFAULT_STABLE_FEED}/Arteyssa-IT-Solutions-Setup-${data.previousStableVersion || '0.3.2'}.exe`,
          channel
        };
      }
    } catch {}
    return {
      ok: true,
      currentVersion,
      previousStableVersion: null,
      previousStableUrl: `${DEFAULT_STABLE_FEED}/Arteyssa-IT-Solutions-Setup-${currentVersion}.exe`,
      channel
    };
  }

  async function isBusy() {
    if (busyReasons.size > 0) return true;
    if (typeof checkExternalBusy === 'function') {
      try {
        const ext = await checkExternalBusy();
        if (ext && ext.busy) {
          if (Array.isArray(ext.reasons)) ext.reasons.forEach((r) => busyReasons.add(String(r)));
          return true;
        }
      } catch {}
    }
    return false;
  }

  async function tryPromptInstall(info) {
    const busy = await isBusy();
    if (busy) {
      pendingPromptInfo = info;
      emitStatus({
        state: 'downloaded_deferred',
        downloadedVersion: info?.version || status.downloadedVersion,
        deferredByBusy: true
      });
      return { prompted: false, deferred: true, busyReasons: Array.from(busyReasons) };
    }
    pendingPromptInfo = null;
    emitStatus({
      state: 'ready_to_install',
      downloadedVersion: info?.version || status.downloadedVersion,
      deferredByBusy: false
    });
    if (typeof onPromptInstall === 'function') {
      const confirmed = await onPromptInstall(info || { version: status.downloadedVersion });
      if (confirmed) {
        return installDownloadedUpdate();
      }
    }
    return { prompted: true, deferred: false };
  }

  async function setBusyState(reason, active) {
    const key = String(reason || 'transaction').trim();
    if (active) {
      busyReasons.add(key);
      emitStatus({});
      return status;
    }
    busyReasons.delete(key);
    emitStatus({});
    if (pendingPromptInfo && busyReasons.size === 0) {
      const info = pendingPromptInfo;
      await tryPromptInstall(info);
    }
    return status;
  }

  async function checkForUpdates(trigger = 'manual') {
    if (!autoUpdater) {
      return emitStatus({ state: 'unavailable', error: 'electron-updater module is not loaded.' });
    }
    try {
      configureUpdater();
      emitStatus({ state: 'checking', error: null, lastCheckedAt: new Date().toISOString(), trigger });
      const result = await autoUpdater.checkForUpdates();
      return { ok: true, status, updateInfo: result?.updateInfo || null };
    } catch (err) {
      emitStatus({ state: 'error', error: err?.message || 'Failed to check for updates.' });
      return { ok: false, status, error: status.error };
    }
  }

  async function installDownloadedUpdate() {
    if (!autoUpdater) {
      return { ok: false, error: 'electron-updater module is not loaded.' };
    }
    if (status.state !== 'ready_to_install' && status.state !== 'downloaded_deferred') {
      return { ok: false, error: 'No downloaded update is ready to install.' };
    }
    const busy = await isBusy();
    if (busy) {
      emitStatus({ state: 'downloaded_deferred', deferredByBusy: true });
      return {
        ok: false,
        deferred: true,
        error: 'Cannot restart while a ticket booking, payment, food order, or open shift is active.',
        busyReasons: Array.from(busyReasons)
      };
    }
    saveHistory({ previousStableVersion: currentVersion });
    autoUpdater.quitAndInstall(false, true);
    return { ok: true };
  }

  function setChannel(nextChannel) {
    channel = normalizeChannel(nextChannel);
    try {
      fs.mkdirSync(path.dirname(channelFile), { recursive: true });
      fs.writeFileSync(channelFile, JSON.stringify({ channel }, null, 2));
    } catch {}
    try {
      configureUpdater();
    } catch {}
    return emitStatus({ channel });
  }

  function bindEvents() {
    if (!autoUpdater || typeof autoUpdater.on !== 'function') return;
    autoUpdater.on('checking-for-update', () => {
      emitStatus({ state: 'checking', error: null });
    });
    autoUpdater.on('update-available', (info) => {
      emitStatus({
        state: 'downloading',
        availableVersion: info?.version || null,
        progressPercent: 0,
        error: null
      });
    });
    autoUpdater.on('update-not-available', (info) => {
      emitStatus({
        state: 'up_to_date',
        availableVersion: info?.version || currentVersion,
        error: null
      });
    });
    autoUpdater.on('download-progress', (prog) => {
      emitStatus({
        state: 'downloading',
        progressPercent: Math.round(Number(prog?.percent || 0))
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      saveHistory({
        lastDownloadedVersion: info?.version || null,
        previousStableVersion: currentVersion
      });
      tryPromptInstall(info).catch(() => {});
    });
    autoUpdater.on('error', (err) => {
      emitStatus({
        state: 'error',
        error: err?.message || 'Update error occurred.'
      });
    });
  }

  function start({ startupDelayMs = 5000, intervalMs = FOUR_HOURS_MS } = {}) {
    bindEvents();
    saveHistory({});
    startupTimer = setTimeout(() => {
      checkForUpdates('startup').catch(() => {});
    }, startupDelayMs);
    periodicTimer = setInterval(() => {
      checkForUpdates('periodic-4h').catch(() => {});
    }, intervalMs);
    if (typeof startupTimer.unref === 'function') startupTimer.unref();
    if (typeof periodicTimer.unref === 'function') periodicTimer.unref();
  }

  function stop() {
    if (startupTimer) clearTimeout(startupTimer);
    if (periodicTimer) clearTimeout(periodicTimer);
    startupTimer = null;
    periodicTimer = null;
  }

  return {
    FOUR_HOURS_MS,
    start,
    stop,
    checkForUpdates,
    installDownloadedUpdate,
    setBusyState,
    setChannel,
    getChannel: () => channel,
    getStatus: () => status,
    getRollbackInfo,
    isAllowedFeedUrl
  };
}

module.exports = {
  FOUR_HOURS_MS,
  DEFAULT_STABLE_FEED,
  DEFAULT_STAGING_FEED,
  normalizeChannel,
  isAllowedFeedUrl,
  createUpdaterService
};
