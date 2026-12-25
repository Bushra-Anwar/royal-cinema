const { app, BrowserWindow, ipcMain, nativeTheme, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PRIMARY_API = String(process.env.ROYAL_API_URL || 'https://royalcinema.in').replace(/\/+$/, '');
const LOCAL_DEV_API = 'http://127.0.0.1:3000';

let mainWindow = null;

const authFile = () => path.join(app.getPath('userData'), 'admin-auth.json');
const readCachedUsers = () => {
  try {
    const raw = JSON.parse(fs.readFileSync(authFile(), 'utf8'));
    if (Array.isArray(raw)) return raw;
    if (raw && raw.email) return [raw];
    return [];
  } catch {
    return [];
  }
};
const cacheUserLogin = async (user, password) => {
  const email = String(user?.email || '').trim().toLowerCase();
  if (!email) return;
  const list = readCachedUsers().filter((u) => u.email !== email);
  const entry = {
    email,
    name: user.name || email,
    role: user.role || 'MANAGER',
    companyId: user.companyId || null,
    branchId: user.branchId || null,
    companyName: user.companyName || ''
  };
  if (password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await passwordHash(String(password), salt);
    entry.salt = salt;
    entry.hash = hash;
  } else {
    const existing = readCachedUsers().find((u) => u.email === email);
    if (existing?.salt && existing?.hash) {
      entry.salt = existing.salt;
      entry.hash = existing.hash;
    }
  }
  list.unshift(entry);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(authFile(), JSON.stringify(list.slice(0, 10)), { mode: 0o600 });
};

const passwordHash = (password, salt) =>
  new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => (error ? reject(error) : resolve(key.toString('hex'))));
  });

async function resolveApiBase() {
  if (process.env.ROYAL_API_URL) return PRIMARY_API;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${PRIMARY_API}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok || res.status < 500) return PRIMARY_API;
  } catch {}
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(`${LOCAL_DEV_API}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok || res.status < 500) return LOCAL_DEV_API;
  } catch {}
  return PRIMARY_API;
}

async function apiPost(endpoint, payload) {
  const base = await resolveApiBase();
  const res = await fetch(`${base}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, base };
}

ipcMain.handle('auth:status', () => {
  const cached = readCachedUsers();
  return { hasCached: cached.length > 0, lastEmail: cached[0]?.email || '' };
});

async function setCloudSessionCookie(base, token) {
  if (!token) return;
  try {
    const isHttps = base.startsWith('https://');
    await session.defaultSession.cookies.set({
      url: base,
      name: 'rc_session',
      value: encodeURIComponent(token),
      path: '/',
      secure: isHttps,
      httpOnly: true,
      sameSite: 'lax'
    });
  } catch {}
}

ipcMain.handle('auth:login', async (_event, credentials) => {
  const email = String(credentials?.email || '').trim().toLowerCase();
  const password = String(credentials?.password || '');
  if (!email || !password) {
    return { ok: false, message: 'Enter your subscription email and password.' };
  }

  try {
    const { data, base } = await apiPost('/api/auth/login', { identifier: email, password });
    if (data && data.ok && data.user) {
      const user = {
        name: data.user.name || data.user.companyName || email,
        email: (data.user.email || email).toLowerCase(),
        role: data.user.role || data.role || 'MANAGER',
        companyId: data.user.companyId || null,
        branchId: data.user.branchId || null,
        companyName: data.user.companyName || '',
        subscription: data.user.subscription || null,
        token: data.token || '',
        cloudUrl: `${base}/erp?desktop=1`
      };
      await setCloudSessionCookie(base, user.token);
      await cacheUserLogin(user, password);
      return { ok: true, user };
    }
    return { ok: false, message: data?.message || data?.error || 'Invalid subscription email or password.' };
  } catch {
    // Offline fallback only for previously verified subscription accounts cached on this PC
    const cached = readCachedUsers().find((u) => u.email === email && u.salt && u.hash);
    if (cached) {
      const candidate = Buffer.from(await passwordHash(password, cached.salt), 'hex');
      const expected = Buffer.from(cached.hash, 'hex');
      if (candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)) {
        return {
          ok: true,
          offline: true,
          user: {
            name: cached.name,
            email: cached.email,
            role: cached.role,
            companyId: cached.companyId,
            branchId: cached.branchId,
            companyName: cached.companyName
          }
        };
      }
    }
    return { ok: false, message: 'Unable to reach server. Check your internet connection and try again.' };
  }
});

ipcMain.handle('auth:forgotSend', async (_event, { email }) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, message: 'Enter a valid registered subscription email.' };
  }
  try {
    const { data } = await apiPost('/api/auth/forgot-password/send', { email: cleanEmail, identifier: cleanEmail });
    return {
      ok: Boolean(data?.ok),
      message: data?.message || data?.error || (data?.ok ? '6-digit OTP sent to your email.' : 'Could not send reset OTP.')
    };
  } catch {
    return { ok: false, message: 'Network error while sending OTP. Check your internet connection.' };
  }
});

ipcMain.handle('auth:forgotReset', async (_event, { email, otp, newPassword }) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();
  const pass = String(newPassword || '');
  if (!cleanEmail || !cleanOtp || pass.length < 6) {
    return { ok: false, message: 'Enter your email, 6-digit OTP, and a new password (min 6 characters).' };
  }
  try {
    const { data } = await apiPost('/api/auth/forgot-password/reset', {
      email: cleanEmail,
      identifier: cleanEmail,
      otp: cleanOtp,
      newPassword: pass
    });
    if (data?.ok) {
      const cached = readCachedUsers().find((u) => u.email === cleanEmail);
      if (cached) await cacheUserLogin(cached, pass);
    }
    return {
      ok: Boolean(data?.ok),
      message: data?.message || data?.error || (data?.ok ? 'Password updated. You can sign in now.' : 'Could not reset password.')
    };
  } catch {
    return { ok: false, message: 'Network error while resetting password.' };
  }
});

ipcMain.handle('auth:googleLogin', async () => {
  const base = await resolveApiBase();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (oauthWin && !oauthWin.isDestroyed()) oauthWin.close();
      resolve(result);
    };

    const oauthWin = new BrowserWindow({
      width: 520,
      height: 680,
      parent: mainWindow || undefined,
      modal: Boolean(mainWindow),
      title: 'Sign in with Google — Arteyssa IT Solutions',
      icon: path.join(__dirname, 'arteyssa-app.ico'),
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    const handleCallbackUrl = async (targetUrl) => {
      try {
        const parsed = new URL(targetUrl);
        const oauthError = parsed.searchParams.get('oauth_error');
        if (oauthError) {
          return finish({ ok: false, message: oauthError });
        }
        const oauthToken = parsed.searchParams.get('oauth_token');
        if (oauthToken) {
          const sesRes = await fetch(`${base}/api/auth/session`, {
            headers: {
              Authorization: `Bearer ${oauthToken}`,
              Cookie: `rc_session=${encodeURIComponent(oauthToken)}`
            }
          });
          const sesData = await sesRes.json().catch(() => ({}));
          if (!sesRes.ok || !sesData?.ok || !sesData?.user) {
            return finish({ ok: false, message: sesData?.message || 'Google account is not linked to an active subscription.' });
          }
          const u = sesData.user;
          const user = {
            name: u.name || u.companyName || u.email,
            email: String(u.email || '').toLowerCase(),
            role: u.role || sesData.role || 'MANAGER',
            companyId: u.companyId || null,
            branchId: u.branchId || null,
            companyName: u.companyName || sesData.companyName || '',
            subscription: u.subscription || sesData.subscription || null,
            token: oauthToken,
            cloudUrl: `${base}/erp?desktop=1`
          };
          await setCloudSessionCookie(base, oauthToken);
          await cacheUserLogin(user, null);
          return finish({ ok: true, user });
        }
      } catch {}
    };

    oauthWin.webContents.on('will-redirect', (_e, url) => {
      if (url.includes('oauth_token=') || url.includes('oauth_error=')) handleCallbackUrl(url);
    });
    oauthWin.webContents.on('will-navigate', (_e, url) => {
      if (url.includes('oauth_token=') || url.includes('oauth_error=')) handleCallbackUrl(url);
    });
    oauthWin.webContents.on('did-navigate', (_e, url) => {
      if (url.includes('oauth_token=') || url.includes('oauth_error=')) handleCallbackUrl(url);
    });
    oauthWin.on('closed', () => {
      if (!settled) finish({ ok: false, message: 'Google sign-in was cancelled.' });
    });

    oauthWin.loadURL(`${base}/api/auth/oauth/google/start`).catch(() => {
      finish({ ok: false, message: 'Unable to open Google sign-in. Check your internet connection.' });
    });
  });
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    title: 'Arteyssa IT Solutions',
    icon: path.join(__dirname, 'arteyssa-app.ico'),
    backgroundColor: '#09070c',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  nativeTheme.themeSource = 'system';
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
