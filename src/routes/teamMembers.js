'use strict';
const express = require('express');
const team = require('../models/team');
const mw = require('../middleware');

const router = express.Router();

/**
 * Team Members: everyone in the signed-in person's team — their leaders, the people they
 * lead, and their teammates (everyone their leaders lead, and everyone sharing a sangh code
 * in sangh_code or sangh2) — each with a link to the role
 * profile in force for them. LDP sanghs included. Open positions in their own team follow.
 *
 * Leaders may instead pick a sangh (?sangh=CODE) — any sangh, cross-functional ones
 * included — to see its members and the role profiles in force for them.
 */
router.get('/', mw.loggedIn, async (req, res) => {
  const code = req.session.emp_code;
  // Leaders (and the PSP Approver / LDP Admin) may pick any sangh — their own or a
  // cross-functional one — and read the role profiles in force there.
  const canPickSangh = !!(req.session.is_admin || req.session.is_ldp_admin) || await team.isLeader(code);
  const sanghs = canPickSangh ? await team.browsableSanghs() : [];
  const askedSangh = String(req.query.sangh || '').trim().toUpperCase();
  const pickedSangh = askedSangh
    ? sanghs.find((s) => String(s.sangh_code).trim().toUpperCase() === askedSangh) || null
    : null;
  if (askedSangh && !pickedSangh) return res.redirect('/team-members');

  if (pickedSangh) {
    const rows = (await team.sanghMembers(pickedSangh.sangh_code))
      .map((r) => ({ ...r, relation: r.emp_code === code ? 'you' : 'sangh' }));
    const profiles = await team.liveProfiles(rows.map((r) => r.emp_code));
    const resigning = await team.resignations(rows.map((r) => r.emp_code));
    for (const r of rows) {
      r.profile = profiles.get(r.emp_code) || null;
      r.resignation = resigning.get(r.emp_code) || null;
    }
    return res.page('team_members', {
      rows,
      open: [],
      sanghs, pickedSangh, canPickSangh,
      counts: {
        team: rows.length,
        leaders: 0, members: 0, teammates: 0, sanghs: 1,
        withProfile: rows.filter((r) => r.profile).length,
        resigning: rows.filter((r) => r.resignation).length,
      },
      title: req.t('Team Members — Pakka Role Profile'),
      pageTitle: req.t('Team Members'),
      activeNav: 'team-members',
    });
  }

  const t = await team.teamOf(code, req.session.emp_name || '');

  // One list: leaders first, then you, the people you lead, and your teammates.
  const rows = [
    ...t.leaders.map((r) => ({ ...r, relation: 'leader' })),
    ...(t.me && Number(t.me.is_active) ? [{ ...t.me, relation: 'you' }] : []),
    ...t.members.map((r) => ({ ...r, relation: 'member' })),
    ...t.teammates.map((r) => ({ ...r, relation: 'teammate' })),
  ];
  const profiles = await team.liveProfiles(rows.map((r) => r.emp_code));
  // Anyone who has put in a resignation on the offboarding portal.
  const resigning = await team.resignations(rows.map((r) => r.emp_code));
  for (const r of rows) {
    r.profile = profiles.get(r.emp_code) || null;
    r.resignation = resigning.get(r.emp_code) || null;
  }

  // The sanghs of the people they lead, by code (a missing sangh name is the same sangh).
  const ledSanghs = new Set(t.members.map((m) => String(m.sangh_code || '').trim().toUpperCase()).filter(Boolean));

  await res.page('team_members', {
    rows,
    open: t.open,
    sanghs, pickedSangh: null, canPickSangh,
    counts: {
      team: rows.filter((r) => r.relation !== 'you').length,
      leaders: t.leaders.length,
      members: t.members.length,
      teammates: t.teammates.length,
      sanghs: ledSanghs.size,
      withProfile: rows.filter((r) => r.profile).length,
      resigning: rows.filter((r) => r.resignation).length,
    },
    title: req.t('Team Members — Pakka Role Profile'),
    pageTitle: req.t('Team Members'),
    activeNav: 'team-members',
  });
});

module.exports = router;
