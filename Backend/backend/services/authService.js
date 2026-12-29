const crypto = require('node:crypto');
const { getCompanies, getUsers, getClients, getSubscriptions, saveCompanies, saveUsers } = require('../database/db');
const mongoStore = require('../database/mongoStore');
const mongoClient = require('../database/mongoClient');
const { verifyPassword } = require('./passwordService');
const env = require('../config/env');
const { ROLES, normalizeRole } = require('./roleRbacService');

function safeSecretEqual(candidate, expected) {
  if (!candidate || !expected) return false;
  const h1 = crypto.createHash('sha256').update(String(candidate)).digest();
  const h2 = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(h1, h2);
}

async function isServiceProviderUser(identifier, password) {
  const id = String(identifier || '').trim().toLowerCase();
  const pass = String(password || '').trim();

  const saUser = String(env.SUPER_ADMIN_USERNAME || '').toLowerCase();
  const saEmail = String(env.SUPER_ADMIN_EMAIL || '').toLowerCase();
  const saSalt = String(env.SUPER_ADMIN_PASSWORD_SALT || '').trim();
  const saHash = String(env.SUPER_ADMIN_PASSWORD_HASH || '').trim();
  if (!id || !pass || !saSalt || !saHash) return false;

  const matchesId = (saUser && id === saUser) || (saEmail && id === saEmail);
  if (!matchesId) return false;
  return verifyPassword(pass, saSalt, saHash);
}

function isManagerUser(identifier, password) {
  const id = String(identifier || '').trim().toLowerCase();
  const pass = String(password || '').trim();

  const admUser = String(env.ADMIN_USERNAME || '').toLowerCase();
  const admEmail = String(env.ADMIN_EMAIL || '').toLowerCase();
  const admPass = String(env.ADMIN_PASSWORD || '').trim();
  if (!id || !pass || !admPass) return false;

  const matchesId = (admUser && id === admUser) || (admEmail && id === admEmail);
  return matchesId && safeSecretEqual(pass, admPass);
}

async function verifyPasswordFlexible(rawPassword, trimmedPassword, salt, hash) {
  if (!salt || !hash) return false;
  if (await verifyPassword(rawPassword, salt, hash)) return true;
  if (trimmedPassword !== rawPassword && await verifyPassword(trimmedPassword, salt, hash)) return true;
  return false;
}

async function authenticateUser(identifier, password) {
  const id = String(identifier || '').trim().toLowerCase();
  const rawPass = String(password || '');
  const pass = rawPass.trim();

  if (!id || !pass) {
    return { ok: false, message: 'Enter your username/Gmail and password.' };
  }

  const companies = getCompanies();
  const primaryCompany = companies[0] || {
    id: 'cmp-primary',
    name: 'Royal Cinema — Palanpur Flagship',
    subscription: {
      planName: 'Multiplex Standard Cloud Plan',
      amountPaid: '₹24,999',
      paidDate: '2026-11-14',
      validTill: '2027-11-14',
      nextDueDate: '2027-11-14',
      status: 'Active'
    }
  };

  // 1. Check Service Provider / SaaS Owner Master Account
  if (await isServiceProviderUser(id, pass)) {
    return {
      ok: true,
      role: ROLES.SERVICE_PROVIDER,
      isSuperAdmin: true,
      isServiceProvider: true,
      user: {
        name: 'SaaS Owner & Service Provider',
        email: env.SUPER_ADMIN_EMAIL,
        username: env.SUPER_ADMIN_USERNAME,
        role: ROLES.SERVICE_PROVIDER,
        isSuperAdmin: true,
        isServiceProvider: true,
        companyId: 'provider-root',
        companyName: 'Royal Cinema Cloud Platform',
        subscription: {
          planName: 'Cloud SaaS Provider Master License',
          amountPaid: 'Master Platform Revenue',
          paidDate: 'Active',
          validTill: 'Lifetime',
          nextDueDate: 'Continuous',
          status: 'Active'
        }
      }
    };
  }

  // 2. Check Unified Manager Account (Consolidates Admin + Super Admin ops + Manager)
  if (isManagerUser(id, pass)) {
    return {
      ok: true,
      role: ROLES.MANAGER,
      isSuperAdmin: false,
      isManager: true,
      user: {
        name: 'Cinema General Manager',
        email: primaryCompany.adminEmail || env.ADMIN_EMAIL,
        username: primaryCompany.adminUsername || env.ADMIN_USERNAME,
        role: ROLES.MANAGER,
        isSuperAdmin: false,
        isManager: true,
        companyId: primaryCompany.id,
        companyName: primaryCompany.name,
        subscription: primaryCompany.subscription
      }
    };
  }

  // 3. Check Client Cinema Managers in database
  let matchedAccountFound = false;

  for (const cmp of companies) {
    const matchUser = String(cmp.adminUsername || '').trim().toLowerCase() === id;
    const matchEmail = String(cmp.adminEmail || '').trim().toLowerCase() === id || String(cmp.email || '').trim().toLowerCase() === id;
    const matchCompanyName = String(cmp.name || '').trim().toLowerCase() === id;
    if (matchUser || matchEmail || matchCompanyName) {
      matchedAccountFound = true;
      if (cmp.status && cmp.status !== 'active') {
        return { ok: false, noSubscription: true, message: 'This cinema client account is currently suspended. Please renew subscription at https://royalcinema.in.' };
      }
      const cmpSubSt = String(cmp.subscription?.status || 'Active').toLowerCase();
      const cmpValidTillMs = cmp.subscription?.validTill ? Date.parse(cmp.subscription.validTill) : NaN;
      const isCmpExpired = Number.isFinite(cmpValidTillMs) && Date.now() > cmpValidTillMs + 86400000;
      if (['expired', 'cancelled', 'suspended', 'payment failed', 'payment_failed', 'unsubscribed'].includes(cmpSubSt) || isCmpExpired) {
        return { ok: false, noSubscription: true, message: `Cinema subscription is ${isCmpExpired ? 'Expired' : cmp.subscription?.status}. Please renew at https://royalcinema.in.` };
      }
      let validRecovery = false;
      if (cmp.recoveryCredential && cmp.recoveryCredential.salt && cmp.recoveryCredential.hash) {
        const matchRec = await verifyPassword(pass, cmp.recoveryCredential.salt, cmp.recoveryCredential.hash);
        if (matchRec) {
          if (cmp.recoveryCredential.used) {
            return { ok: false, message: 'This one-time recovery credential has already been used. Request a new recovery.' };
          }
          if (Date.now() > Number(cmp.recoveryCredential.expiresAt || 0)) {
            return { ok: false, message: 'This recovery credential has expired. Request a new recovery.' };
          }
          const consumed = await mongoStore.consumeRecoveryCredentialAtomically({
            collectionName: 'companies',
            idField: 'id',
            targetId: cmp.id,
            expectedIssuedAt: cmp.recoveryCredential.issuedAt,
            memRecord: cmp
          });
          if (!consumed) {
            return { ok: false, message: 'This one-time recovery credential has already been consumed or expired.' };
          }
          saveCompanies(companies);
          validRecovery = true;
        }
      }
      if (cmp.forcePasswordReset && (!cmp.adminSalt || !cmp.adminHash) && !validRecovery) {
        return {
          ok: false,
          forcePasswordReset: true,
          message: 'Password reset required before login. Please use Forgot Password via Gmail to set a new password.'
        };
      }
      const valid = validRecovery || await verifyPasswordFlexible(rawPass, pass, cmp.adminSalt, cmp.adminHash);
      if (valid) {
        if (!validRecovery && cmp.forcePasswordReset) {
          return {
            ok: false,
            forcePasswordReset: true,
            message: 'Password reset required before login. Please use Forgot Password to set a new password.'
          };
        }
        return {
          ok: true,
          role: ROLES.MANAGER,
          isSuperAdmin: false,
          isManager: true,
          user: {
            name: cmp.name + ' Manager',
            email: cmp.adminEmail,
            username: cmp.adminUsername,
            role: ROLES.MANAGER,
            isSuperAdmin: false,
            isManager: true,
            companyId: cmp.id,
            companyName: cmp.name,
            tempPasswordPendingChange: Boolean(validRecovery || cmp.tempPasswordPendingChange),
            subscription: cmp.subscription
          }
        };
      }
    }
  }

  // 4. Check Food Provider & Operational Staff & Customers in database
  const users = getUsers();
  const idDigits = id.replace(/\D/g, '').slice(-10);
  for (const usr of users) {
    const matchUser = String(usr.username || '').trim().toLowerCase() === id;
    const matchEmail = String(usr.email || '').trim().toLowerCase() === id;
    const usrDigits = String(usr.phone || usr.mobile || '').replace(/\D/g, '').slice(-10);
    const matchPhone = idDigits.length >= 10 && usrDigits.length >= 10 && usrDigits === idDigits;
    if (matchUser || matchEmail || matchPhone) {
      matchedAccountFound = true;
      if (usr.status && usr.status !== 'active') {
        return { ok: false, message: 'Your staff account is currently deactivated.' };
      }
      let validRecovery = false;
      if (usr.recoveryCredential && usr.recoveryCredential.salt && usr.recoveryCredential.hash) {
        const matchRec = await verifyPassword(pass, usr.recoveryCredential.salt, usr.recoveryCredential.hash);
        if (matchRec) {
          if (usr.recoveryCredential.used) {
            return { ok: false, message: 'This one-time recovery credential has already been used. Request a new recovery.' };
          }
          if (Date.now() > Number(usr.recoveryCredential.expiresAt || 0)) {
            return { ok: false, message: 'This recovery credential has expired. Request a new recovery.' };
          }
          const consumed = await mongoStore.consumeRecoveryCredentialAtomically({
            collectionName: 'users',
            idField: 'id',
            targetId: usr.id,
            expectedIssuedAt: usr.recoveryCredential.issuedAt,
            memRecord: usr
          });
          if (!consumed) {
            return { ok: false, message: 'This one-time recovery credential has already been consumed or expired.' };
          }
          saveUsers(users);
          validRecovery = true;
        }
      }
      const valid = validRecovery || await verifyPasswordFlexible(rawPass, pass, usr.salt, usr.hash);
      if (valid) {
        if (!validRecovery && usr.forcePasswordReset) {
          return {
            ok: false,
            forcePasswordReset: true,
            message: 'Password reset required before login. Please use Forgot Password to set a new password.'
          };
        }
        const rawRole = String(usr.role || '').toUpperCase();
        if (rawRole === 'BUSINESS_USER' || (!usr.companyId && usr.station === 'saas_website')) {
          return {
            ok: true,
            role: ROLES.BUSINESS_USER,
            requiresSubscription: true,
            isSuperAdmin: false,
            isFoodProvider: false,
            user: {
              id: usr.id,
              name: usr.name,
              email: usr.email,
              phone: usr.phone || usr.mobile || null,
              username: usr.username,
              role: ROLES.BUSINESS_USER,
              station: 'saas_website',
              emailVerified: Boolean(usr.emailVerified),
              companyId: null,
              subscription: { status: 'UNSUBSCRIBED' }
            }
          };
        }

        const cmp = usr.companyId ? companies.find(c => c.id === usr.companyId) : null;
        const isCustomer = rawRole === 'CUSTOMER' || usr.station === 'customer';
        if (!isCustomer) {
          if (!cmp || (cmp.status && cmp.status !== 'active')) {
            return { ok: false, noSubscription: true, message: 'Cinema subscription is inactive or suspended. Please renew to restore ERP access.' };
          }
          const subStatus = String(cmp.subscription?.status || 'Active').toLowerCase();
          const validTillMs = cmp.subscription?.validTill ? Date.parse(cmp.subscription.validTill) : NaN;
          const isExpired = Number.isFinite(validTillMs) && Date.now() > validTillMs + 86400000;
          if (['expired', 'cancelled', 'suspended', 'payment failed', 'payment_failed', 'unsubscribed'].includes(subStatus) || isExpired) {
            return { ok: false, noSubscription: true, message: `Cinema subscription is ${isExpired ? 'Expired' : cmp.subscription?.status}. Please renew on the SaaS website.` };
          }
        }

        const isFood = !isCustomer && (usr.station === 'food' || rawRole === 'FOOD' || rawRole === 'FOOD_PROVIDER' || rawRole === 'FOOD_STAFF' || (usr.username || '').includes('food'));
        const isCashier = !isCustomer && !isFood && (usr.station === 'ticket' || rawRole === 'TICKET' || rawRole === 'TICKET_STAFF' || rawRole === 'CASHIER');
        const assignedRole = isCustomer ? ROLES.CUSTOMER : (isFood ? ROLES.FOOD_PROVIDER : (isCashier ? ROLES.CASHIER : ROLES.MANAGER));

        return {
          ok: true,
          role: assignedRole,
          isSuperAdmin: false,
          isFoodProvider: isFood,
          user: {
            id: usr.id,
            name: usr.name,
            email: usr.email,
            phone: usr.phone || usr.mobile || null,
            username: usr.username,
            role: assignedRole,
            station: usr.station,
            emailVerified: Boolean(usr.emailVerified),
            companyId: usr.companyId || null,
            branchId: usr.branchId || null,
            companyName: isCustomer ? 'Royal Cinema Guest' : (cmp?.name || 'Royal Cinema'),
            tempPasswordPendingChange: Boolean(validRecovery || usr.tempPasswordPendingChange),
            subscription: cmp?.subscription || null
          }
        };
      }
    }
  }

  if (matchedAccountFound) {
    console.warn('[Auth] Diagnostic: password verification failed for matched account', {
      identifier: id,
      db: mongoClient.getMongoDbName()
    });
    return {
      ok: false,
      noSubscription: false,
      message: 'Incorrect password for this account. Please check your password or use Forgot Password via Gmail.'
    };
  }

  // 5. Check clients collection in case company/user credentials record was not yet synced or needs recovery
  const clients = typeof getClients === 'function' ? (getClients() || []) : [];
  const matchedClient = clients.find(
    (cl) => String(cl.email || '').trim().toLowerCase() === id || String(cl.companyName || '').trim().toLowerCase() === id
  );
  if (matchedClient) {
    const subs = typeof getSubscriptions === 'function' ? (getSubscriptions() || []) : [];
    const clientSub = subs.find((s) => (matchedClient.companyId && s.companyId === matchedClient.companyId) || s.clientId === matchedClient.id) || null;
    const clientStatus = String(matchedClient.accountStatus || clientSub?.status || '').toLowerCase();
    console.warn('[Auth] Diagnostic: account exists in clients without companies/users credential record', {
      clientId: matchedClient.id,
      companyId: matchedClient.companyId || null,
      accountStatus: matchedClient.accountStatus || null,
      subStatus: clientSub?.status || null,
      db: mongoClient.getMongoDbName()
    });
    if (['suspended', 'expired', 'cancelled', 'payment failed', 'payment_failed', 'unsubscribed'].includes(clientStatus)) {
      return {
        ok: false,
        noSubscription: true,
        message: `This cinema client account is currently ${matchedClient.accountStatus || clientSub?.status || 'inactive'}. Please renew subscription at https://royalcinema.in.`
      };
    }
    return {
      ok: false,
      forcePasswordReset: true,
      message: 'Account credentials need to be reset. Please click "Forgot Password?" to verify via your registered Gmail and set your password.'
    };
  }

  console.warn('[Auth] Diagnostic: no matching account found', {
    identifier: id,
    db: mongoClient.getMongoDbName(),
    companiesCount: companies.length,
    usersCount: users.length
  });

  return {
    ok: false,
    noSubscription: false,
    message: 'Invalid username/email or password.'
  };
}

function getDemoAccounts() {
  return {
    disabled: true,
    message: 'Demo credential exposure is disabled for security. Sign in with your provisioned account.'
  };
}

module.exports = {
  isServiceProviderUser,
  isManagerUser,
  authenticateUser,
  getDemoAccounts
};
