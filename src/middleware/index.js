'use strict';
const measures = require('../lib/measures');
const crypto = require('crypto');
const config = require('../config');
const notification = require('../models/notification');
const roleProfile = require('../models/roleProfile');
const employee = require('../models/employee');
const { displayName, isAdminCode } = require('../lib/displayName');
const i18n = require('../lib/i18n');

/* -------------------------------------------------------------- helpers */

const isAdmin = (code) => !!code && config.adminCodes.includes(code);
const isLdpAdmin = (code) => !!code && config.ldpAdminCodes.includes(code);

/**
 * How many members this person is responsible for. Cached on the request so the layout,
 * the landing logic and the routes all ask the question once.
 */
async function leadsCount(req) {
  if (req._leadsCount !== undefined) return req._leadsCount;
  const code = req.session.emp_code || '';
  if (!code) return (req._leadsCount = 0);
  const rows = await employee.membersLedBy(code, req.session.emp_name || '');
  return (req._leadsCount = rows.length);
}

/**
 * Who may download the sample role profile Excel: those who write or approve role profiles —
 * RP Creators, RP Approvers (LDP sanghs included) and the leaders who write them — and the
 * PSP Approver and the LDP Admin. Members who only hold a role profile do not need it.
 */
async function canDownloadSample(req) {
  if (req._canSample !== undefined) return req._canSample;
  if (req.session.is_admin || req.session.is_ldp_admin) return (req._canSample = true);
  const code = String(req.session.emp_code || '').trim();
  if (!code) return (req._canSample = false);
  if ((await leadsCount(req)) > 0) return (req._canSample = true);
  const row = await require('../lib/db').first(
    `SELECT 1 AS yes FROM tbl_employee
     WHERE status = ? AND (TRIM(rp_creator_code) = ? OR TRIM(rp_approver_code) = ?) LIMIT 1`,
    [employee.STATUS_ACTIVE, code, code]);
  return (req._canSample = !!row);
}

/**
 * Where a signed-in person belongs. Never '/' — the member list is admin-only, so
 * pointing anyone else there would bounce them straight back.
 */
async function landingUrl(req) {
  // The admin and leaders land on the dashboard; members on their role profiles.
  if (req.session.is_admin || req.session.is_ldp_admin) return '/dashboard';
  return (await leadsCount(req)) > 0 ? '/dashboard' : '/role-profiles';
}

/* -------------------------------------------------------------- language */

/** English or Hindi for this request: req.t for routes, t for views (see lib/i18n.js). */
function language(req, res, next) {
  const lang = i18n.langOf(req);
  req.lang = lang;
  req.t = i18n.translator(lang);
  res.locals.lang = lang;
  res.locals.t = req.t;
  res.locals.raw = i18n.raw;
  // Outcomes Measurability: the three year labels and the span for the heading.
  res.locals.measureLabels = measures.labels;
  res.locals.measureSpan = measures.span;
  // Role profile content as written; res.page swaps in the Hindi when the reader chose Hindi.
  res.locals.tc = (s) => (s == null ? '' : s);
  // For page scripts: the given strings, translated, as a JSON object safe inside <script>.
  res.locals.tjs = (keys) => JSON.stringify(Object.fromEntries(keys.map((k) => [k, req.t(k)])))
    .replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  next();
}

/* ------------------------------------------------------------------ CSRF */

/**
 * Small hand-rolled CSRF guard. One token per session (not rotated), matching the PHP
 * app's Security::$regenerate = false, so several AJAX posts can share a token.
 */
/** Does this request carry the session's token? Usable once the body has been parsed. */
function verifyToken(req) {
  const sent = (req.body && req.body.csrf_test_name) || req.get('X-CSRF-TOKEN') || '';
  return !!req.session.csrfToken && sent === req.session.csrfToken;
}

function csrf(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  res.locals.csrfToken = req.session.csrfToken;

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    // A file upload is parsed by the route, not here, so its token is not readable yet.
    // Those routes call verifyToken() themselves once the body exists.
    const multipart = String(req.get('content-type') || '').startsWith('multipart/form-data');
    if (!multipart && !verifyToken(req)) {
      res.status(403);
      return res.send(req.t('The action you requested is not allowed. (CSRF)'));
    }
  }
  next();
}

/* ------------------------------------------------------------------ auth */

/** Requires a signed-in member — any member. */
function loggedIn(req, res, next) {
  if (req.session.logged_in) return next();

  req.session.flashError = req.t('Please sign in to continue.');
  // Only a GET is worth returning to; replaying a POST target as a GET would fail.
  if (req.method === 'GET') req.session.redirect_after_login = req.originalUrl;
  return res.redirect('/login');
}

/** Guards everything only the PSP Approver may reach. */
async function adminAuth(req, res, next) {
  if (!req.session.logged_in) {
    req.session.flashError = req.t('Please sign in to continue.');
    if (req.method === 'GET') req.session.redirect_after_login = req.originalUrl;
    return res.redirect('/login');
  }
  if (!isAdmin(req.session.emp_code)) {
    req.session.flashError = req.t('That page is restricted to the PSP Approver.');
    return res.redirect(await landingUrl(req));
  }
  next();
}

/** Guards everything only the LDP Admin may reach (sevak/sanghrakshak management). */
async function ldpAdminAuth(req, res, next) {
  if (!req.session.logged_in) {
    req.session.flashError = req.t('Please sign in to continue.');
    if (req.method === 'GET') req.session.redirect_after_login = req.originalUrl;
    return res.redirect('/login');
  }
  if (!isLdpAdmin(req.session.emp_code)) {
    req.session.flashError = req.t('That page is restricted to the LDP Admin.');
    return res.redirect(await landingUrl(req));
  }
  next();
}

/* ---------------------------------------------------------------- locals */

/** Everything the layout needs on every render. */
async function viewLocals(req, res, next) {
  // Admins already signed in under their member-row name switch to "Admin" too.
  if (req.session.emp_code && isAdminCode(req.session.emp_code)) req.session.emp_name = displayName(req.session.emp_code);
  const me = {
    code: req.session.emp_code || '',
    name: req.session.emp_name || '',
    isAdmin: !!req.session.is_admin,
    isLdpAdmin: !!req.session.is_ldp_admin,
  };

  // One date format for the whole portal: 18 Aug 2026, 3:45 PM — or 18 अग॰ 2026 in Hindi.
  const locale = req.lang === 'hi' ? 'hi-IN' : 'en-GB';
  res.locals.dateLocale = locale;
  const parse = (v) => {
    if (!v) return null;
    const d = new Date(String(v).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? null : d;
  };
  res.locals.fmtDate = (v) => {
    const d = parse(v);
    return d ? d.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' }) : '';
  };
  res.locals.fmtDateTime = (v) => {
    const d = parse(v);
    if (!d) return '';
    // Both locales give "pm"; the portal shows "PM".
    return d.toLocaleString(locale, {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true,
    }).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
  };

  // Escape helper, for the few places a view builds markup by hand.
  res.locals.h = (v) => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  res.locals.me = me;
  // Names this sign-in for the chatbot: a new login (or another person) starts a new chat,
  // while moving between pages keeps the current one. Not the token itself.
  res.locals.chatKey = crypto.createHash('sha256')
    .update(`${req.session.csrfToken || ''}|${me.code}`).digest('hex').slice(0, 16);
  // "Awaiting LDP Admin" or "Awaiting PSP Approver", by the profile's programme.
  res.locals.statusText = (p) => req.t(roleProfile.statusLabel(p));
  res.locals.personName = displayName;
  res.locals.finalApproverLabel = (p) => req.t(roleProfile.finalApprover(p).label);
  res.locals.loggedIn = !!req.session.logged_in;
  res.locals.currentPath = req.path;
  res.locals.currentUrl = req.originalUrl;
  res.locals.activeNav = '';
  res.locals.pageTitle = '';
  res.locals.title = req.t('Pakka Role Profile');

  // Flash messages, consumed once.
  res.locals.flashError = req.session.flashError || '';
  res.locals.flashSuccess = req.session.flashSuccess || '';
  delete req.session.flashError;
  delete req.session.flashSuccess;

  if (req.session.logged_in) {
    res.locals.rpUnread = await notification.unreadCount(me.code);
    res.locals.rpPending = (await roleProfile.awaiting(me.code, me.isAdmin, me.isLdpAdmin)).length;
    res.locals.rpLeads = await leadsCount(req);
    // A leader may pick any sangh (cross-functional ones too) to read its role profiles.
    res.locals.rpIsLeader = await require('../models/team').isLeader(me.code);
    res.locals.rpCanSample = await canDownloadSample(req);
  } else {
    res.locals.rpIsLeader = false;
    res.locals.rpCanSample = false;
    res.locals.rpUnread = 0;
    res.locals.rpPending = 0;
    res.locals.rpLeads = 0;
  }

  // Chatbot visibility and menu permissions for the signed-in user.
  res.locals.rpChat = null;
  if (req.session.logged_in) {
    const canBrowse = !!(me.isAdmin || me.isLdpAdmin || res.locals.rpIsLeader);
    const designationSanghs = await roleProfile.sanghsFor(me.code, me.name, {
      psp: me.isAdmin,
      ldp: me.isLdpAdmin,
    });

    res.locals.rpChat = {
      key: res.locals.chatKey,
      canCreate: !!(me.isAdmin || me.isLdpAdmin || res.locals.rpLeads > 0),
      canSample: !!res.locals.rpCanSample,
      canDesignate: designationSanghs.length > 0,
      canAssign: !!(me.isAdmin || me.isLdpAdmin),
      canBrowse,
      canPickSangh: canBrowse,
      canApprove: res.locals.rpPending > 0,
      pending: res.locals.rpPending,
    };
  }

  next();
}

module.exports = {
  isAdmin, isLdpAdmin, leadsCount, canDownloadSample, landingUrl, language, csrf, verifyToken, loggedIn,
  adminAuth, ldpAdminAuth, viewLocals,
};
