"use strict";

const roleProfile = require("../models/roleProfile");
const express = require("express");
const fs = require("fs");
const path = require("path");
const db = require("../lib/db");
const history = require("../models/history");
const notification = require("../models/notification");

const router = express.Router();

const manualPath = path.join(
  __dirname,
  "..",
  "..",
  "public",
  "manual",
  "index.html",
);

async function leadersOf(empCodes) {
  if (!empCodes.length) return [];

  const rows = await db.query(
    `SELECT rp_approver_code, rp_creator_code, pracharak_code
     FROM tbl_employee
     WHERE emp_code IN (?)`,
    [empCodes],
  );

  const set = new Set();

  for (const row of rows) {
    for (const col of [
      "rp_approver_code",
      "rp_creator_code",
      "pracharak_code",
    ]) {
      const code = String(row[col] || "").trim();
      if (code) set.add(code);
    }
  }

  return [...set];
}

function nameList(members, limit = 6) {
  const names = members.map(
    (member) => `${member.name || member.emp_code} (${member.emp_code})`,
  );

  if (names.length <= limit) return names.join(", ");

  return `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

// Remove content belonging to the other language

function filterLanguage(html, language) {
  const unwantedLanguage = language === "hi" ? "en" : "hi";

  const tokens = html.match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[^>]+>|[^<]+/g) || [];

  const stack = [];
  const output = [];

  const voidTags = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
  ]);

  tokens.forEach((token) => {
    // Ignore comments and declarations
    if (token.startsWith("<!--") || token.startsWith("<!")) {
      return;
    }

    // Closing tag
    if (/^<\//.test(token)) {
      const match = token.match(/^<\/\s*([a-z0-9]+)/i);
      if (!match) return;

      const tagName = match[1].toLowerCase();

      let index = -1;

      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tagName) {
          index = i;
          break;
        }
      }

      if (index === -1) return;

      const item = stack[index];

      if (!item.excluded && !item.skip) {
        output.push(token);
      }

      stack.length = index;
      return;
    }

    // Opening tag
    if (/^</.test(token)) {
      const match = token.match(/^<\s*([a-z0-9]+)/i);
      if (!match) return;

      const tagName = match[1].toLowerCase();
      const classMatch = token.match(/\bclass\s*=\s*["']([^"']*)["']/i);

      const classes = classMatch
        ? classMatch[1].toLowerCase().split(/\s+/)
        : [];

      const parentExcluded = stack.some((item) => item.excluded || item.skip);

      const languageExcluded = classes.includes(unwantedLanguage);
      const skip = ["script", "style"].includes(tagName);

      const excluded = parentExcluded || languageExcluded || skip;

      if (!excluded) {
        output.push(token);
      }

      if (!voidTags.has(tagName) && !/\/\s*>$/.test(token)) {
        stack.push({
          tag: tagName,
          excluded: parentExcluded || languageExcluded,
          skip: skip || stack.some((item) => item.skip),
        });
      }

      return;
    }

    // Text content
    const isExcluded = stack.some((item) => item.excluded || item.skip);

    if (!isExcluded) {
      output.push(token);
    }
  });

  return output.join("");
}

// Convert HTML into readable text
function cleanHtml(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|div|section|summary|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

// Extract searchable terms
function getWords(text) {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

// Expand common Hinglish words into manual terminology
function expandQuestion(question) {
  const synonyms = {
    role: ["रोल"],
    profile: ["प्रोफ़ाइल"],
    banaye: ["बनाना", "बनाएं"],
    banana: ["बनाना"],
    kaise: ["कैसे"],
    assessment: ["असेसमेंट"],
    approval: ["अप्रूवल"],
    approve: ["अप्रूव"],
    member: ["मेंबर"],
    members: ["मेंबर्स"],
    edit: ["एडिट"],
    report: ["रिपोर्ट"],
    reports: ["रिपोर्ट"],
  };

  const words = getWords(question);
  const expanded = [...words];

  words.forEach((word) => {
    if (synonyms[word]) {
      expanded.push(...synonyms[word]);
    }
  });

  const stopWords = new Set([
    "the",
    "and",
    "for",
    "are",
    "how",
    "what",
    "who",
    "you",
    "your",
    "can",
    "does",
    "this",
    "that",
    "hai",
    "hain",
    "ka",
    "ki",
    "ke",
    "kya",
    "kaise",
    "please",
    "tell",
    "me",
    "about",
    "karo",
    "kijiye",
  ]);

  return [
    ...new Set(
      expanded.filter((word) => word.length > 1 && !stopWords.has(word)),
    ),
  ];
}

// Score a manual section against the question
function calculateScore(text, words) {
  const lowerText = text.toLowerCase();

  return words.reduce((score, word) => {
    return score + (lowerText.includes(word) ? 1 : 0);
  }, 0);
}

// ---------------------------------------------------------
// ASSIGN PEOPLE: Submit selected employees
// ---------------------------------------------------------

router.post("/assignment/submit", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name:
        req.session.emp_name || req.session.name || req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to assign members.",
      });
    }

    const profileId = Number(req.body.profile_id);

    if (!Number.isInteger(profileId) || profileId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid Role Profile.",
      });
    }

    const rawCodes = req.body.emp_codes || [];
    const empCodes = [
      ...new Set(
        (Array.isArray(rawCodes) ? rawCodes : [rawCodes])
          .map((code) => String(code).trim())
          .filter(Boolean),
      ),
    ];

    if (!empCodes.length) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one employee.",
      });
    }

    // Verify that the profile is visible to this Admin.
    const profiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    const profile = profiles.find((item) => Number(item.id) === profileId);

    if (!profile) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to assign this Role Profile.",
      });
    }

    // Only approved/live profiles can receive assignments.
    if (
      !roleProfile.isLive(profile) ||
      !roleProfile.isFinalApprover(profile, actor.isAdmin, actor.isLdpAdmin)
    ) {
      return res.status(403).json({
        success: false,
        message: "This Role Profile is not eligible for assignment.",
      });
    }

    // Verify Sangh access.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) =>
        String(sangh.sangh_code).trim() === String(profile.sangh_code).trim(),
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    // Transactionally validate and assign all selected employees.
    const added = await roleProfile.assignChatbotMembers(
      profileId,
      empCodes,
      actor,
    );

    // Record assignment history.
    const who = added
      .map((member) => `${member.name || member.emp_code} (${member.emp_code})`)
      .join(", ");

    await history.log(
      profileId,
      history.ACTION.ASSIGNED,
      actor,
      `Assigned to ${who}`,
    );

    // Notify assigned employees.
    const what = `${profile.designation_name} (${profile.sangh_name || profile.sangh_code})`;

    await notification.notify(
      added.map((member) => member.emp_code),
      notification.TYPE.APPROVED,
      "A role profile was assigned to you",
      `"${what}" now applies to you.`,
      `role-profiles/${profileId}`,
      profileId,
      actor.code,
    );

    // Notify responsible leaders and the RP creator.
    const leaderCodes = await leadersOf(added.map((member) => member.emp_code));

    if (profile.created_by) {
      leaderCodes.push(profile.created_by);
    }

    const recipients = [...new Set(leaderCodes)].filter(
      (code) => code && code !== actor.code,
    );

    if (recipients.length) {
      await notification.notify(
        recipients,
        notification.TYPE.INFO,
        "Members assigned to a role profile",
        `${actor.name} assigned "${what}" to ${nameList(added)}.`,
        `role-profiles/${profileId}`,
        profileId,
        actor.code,
      );
    }

    return res.json({
      success: true,
      message: `${added.length} member(s) assigned successfully.`,
      assigned_count: added.length,
    });
  } catch (error) {
    console.error("Chatbot assignment submit error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to assign selected members.",
    });
  }
});

// ---------------------------------------------------------
// DESIGNATION CREATION: Fetch Sanghs available to logged-in user
// ---------------------------------------------------------

router.post("/designation/sanghs", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.emp_name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Your login session has expired. Please log in again.",
      });
    }
    //this check for permission logic about which user can create designation
    const sanghs = await roleProfile.sanghsFor(actor.code, actor.name, {
      psp: actor.isAdmin,
      ldp: actor.isLdpAdmin,
    });

    if (!sanghs.length) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to create designations.",
      });
    }

    return res.json({
      success: true,
      sanghs: sanghs.map((sangh) => ({
        sangh_code: sangh.sangh_code,
        sangh_name: sangh.sangh_name,
        program: sangh.program,
      })),
    });
  } catch (error) {
    console.error("Chatbot Sangh list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load your available Sanghs.",
    });
  }
});

// ---------------------------------------------------------
// DESIGNATION CREATION: Save designation after confirmation
// ---------------------------------------------------------

router.post("/designation/create", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.emp_name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Your login session has expired. Please log in again.",
      });
    }

    const sanghCode = String(req.body.sangh_code || "").trim();
    const designationName = String(req.body.designation_name || "").trim();

    if (!sanghCode || !designationName) {
      return res.status(400).json({
        success: false,
        message: "Please select a Sangh and enter a designation name.",
      });
    }

    // Reuse existing permission, validation and duplicate checks
    const result = await roleProfile.addDesignation(
      actor,
      sanghCode,
      designationName,
    );

    if (!result.ok) {
      return res.status(422).json({
        success: false,
        message: result.message,
      });
    }

    return res.json({
      success: true,
      created: result.created,
      designation: result.designation,
      sangh_name: result.sangh.sangh_name,
      message: result.created
        ? `${result.message} Designation added successfully.`
        : `"${result.designation}" already exists in ${result.sangh.sangh_name}. No new record was added.`,
    });
  } catch (error) {
    console.error("Chatbot designation creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create designation. Please try again.",
    });
  }
});

router.post("/search", (req, res) => {
  try {
    const question = String(req.body.question || "").trim();
    const language = req.body.language === "hi" ? "hi" : "en";

    if (!question) {
      return res.status(400).json({
        success: false,
        message: "Please enter your question.",
      });
    }

    if (!fs.existsSync(manualPath)) {
      return res.status(500).json({
        success: false,
        message: "Help Manual not found.",
      });
    }

    const manual = fs.readFileSync(manualPath, "utf8");

    // Separate English and Hindi content
    const filteredManual = filterLanguage(manual, language);

    // Extract individual manual sections
    const sectionMatches = [
      ...filteredManual.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/gi),
    ];

    const words = expandQuestion(question);

    if (!words.length) {
      return res.json({
        success: true,
        answer:
          language === "hi"
            ? "कृपया अपना सवाल थोड़े और शब्दों में लिखें।"
            : "Please enter a more specific question.",
      });
    }

    const results = sectionMatches
      .map((match) => {
        const attributes = match[1];
        const content = match[2];

        const idMatch = attributes.match(/\bid=["']([^"']+)["']/i);
        const sectionId = idMatch ? idMatch[1] : "";

        const sectionText = cleanHtml(content);

        return {
          id: sectionId,
          text: sectionText,
          score: calculateScore(sectionText, words),
        };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    if (!results.length) {
      return res.json({
        success: true,
        answer:
          language === "hi"
            ? "मुझे हेल्प मैनुअल में इसका जवाब नहीं मिला। कृपया दूसरे शब्दों में पूछें।"
            : "I could not find a matching answer in the Help Manual. Please try different keywords.",
      });
    }

    // Return only the best matching section
    const bestMatch = results[0];

    // Limit response size to avoid dumping the entire manual
    const answer = bestMatch.text.slice(0, 2400);

    return res.json({
      success: true,
      language,
      section: bestMatch.id,
      answer,
    });
  } catch (error) {
    console.error("Chatbot manual search error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to search the Help Manual.",
    });
  }
});

// ---------------------------------------------------------
// ADMIN: VIEW ROLE PROFILES BY SANGH AND MEMBER
// ---------------------------------------------------------

// Return the Sanghs that this Admin is allowed to browse.
async function getAdminProfileSanghs(actor) {
  const allSanghs = await roleProfile.allSanghs();

  return allSanghs.filter(
    (sangh) =>
      (actor.isAdmin && sangh.program === roleProfile.PROGRAM.PSP) ||
      (actor.isLdpAdmin && sangh.program === roleProfile.PROGRAM.LDP),
  );
}

// 1. Fetch Sanghs
router.post("/profiles/sanghs", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only Admin can view Role Profiles this way.",
      });
    }

    const sanghs = await getAdminProfileSanghs(actor);

    return res.json({
      success: true,
      sanghs: sanghs.map((sangh) => ({
        sangh_code: sangh.sangh_code,
        sangh_name: sangh.sangh_name,
        program: sangh.program,
        members: sangh.members,
      })),
    });
  } catch (error) {
    console.error("Chatbot Admin Sangh list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load Sanghs.",
    });
  }
});

// 2. Fetch active members of the selected Sangh
router.post("/profiles/members", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only Admin can view members.",
      });
    }

    const sanghCode = String(req.body.sangh_code || "").trim();

    if (!sanghCode) {
      return res.status(400).json({
        success: false,
        message: "Please select a Sangh.",
      });
    }

    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) => String(sangh.sangh_code).trim() === sanghCode,
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    const members = await roleProfile.activeMembersBySangh(sanghCode);

    return res.json({
      success: true,
      sangh: {
        sangh_code: selectedSangh.sangh_code,
        sangh_name: selectedSangh.sangh_name,
      },
      members: members.map((member) => ({
        emp_code: member.emp_code,
        name: member.name,
        designation: member.designation,
      })),
    });
  } catch (error) {
    console.error("Chatbot Admin member list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load members.",
    });
  }
});

// 3. Find the selected member's assigned Role Profile
router.post("/profiles/member", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only Admin can view member Role Profiles.",
      });
    }

    const sanghCode = String(req.body.sangh_code || "").trim();
    const empCode = String(req.body.emp_code || "").trim();

    if (!sanghCode || !empCode) {
      return res.status(400).json({
        success: false,
        message: "Please select a Sangh and a member.",
      });
    }

    // Verify that the Admin can access the selected Sangh.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) => String(sangh.sangh_code).trim() === sanghCode,
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    // Verify that the employee is active and belongs to this Sangh.
    const members = await roleProfile.activeMembersBySangh(sanghCode);

    const selectedMember = members.find(
      (member) => String(member.emp_code).trim() === empCode,
    );

    if (!selectedMember) {
      return res.status(404).json({
        success: false,
        message: "The selected member is not an active member of this Sangh.",
      });
    }

    // Resolve the profile through the actual member assignment.
    const assignedProfile = await roleProfile.profileForMember(empCode);

    if (!assignedProfile || !roleProfile.isLive(assignedProfile)) {
      return res.status(404).json({
        success: false,
        message: `No active Role Profile is assigned to ${selectedMember.name}.`,
      });
    }

    // Ensure the assigned profile belongs to the selected Sangh.
    if (String(assignedProfile.sangh_code).trim() !== sanghCode) {
      return res.status(409).json({
        success: false,
        message:
          "The member assignment does not match the selected Sangh. Please contact the system administrator.",
      });
    }

    // Verify that this Admin can view the assigned profile.
    const fullProfile = await roleProfile.fullProfile(assignedProfile.id);

    if (
      !fullProfile ||
      !(await roleProfile.canView(
        fullProfile,
        actor.code,
        actor.isAdmin,
        actor.isLdpAdmin,
      ))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to view this Role Profile.",
      });
    }

    return res.json({
      success: true,
      member: {
        emp_code: selectedMember.emp_code,
        name: selectedMember.name,
        designation: selectedMember.designation,
      },
      profile: {
        id: assignedProfile.id,
        designation: assignedProfile.designation_name,
        sangh: assignedProfile.sangh_name || assignedProfile.sangh_code,
        url: `/role-profiles/${assignedProfile.id}/view`,
      },
      message: "Role Profile found successfully.",
    });
  } catch (error) {
    console.error("Chatbot Admin member Role Profile error:", error);

    if (
      String(error.message || "").includes("Multiple Role Profiles assigned")
    ) {
      return res.status(409).json({
        success: false,
        message:
          "Multiple Role Profiles are assigned to this member. Please contact the system administrator.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to find the assigned Role Profile.",
    });
  }
});

// ---------------------------------------------------------
// TEAM MEMBERS AND LEADERS BROWSING ANY SANGH
// Same rules as the portal's Team Members page: everyone sees the role profiles in force
// for their team; leaders may also pick any sangh, cross-functional ones included.
// ---------------------------------------------------------

const team = require("../models/team");

function chatActor(req) {
  return {
    code: req.session.emp_code || "",
    name: req.session.emp_name || "",
    isAdmin: !!req.session.is_admin,
    isLdpAdmin: !!req.session.is_ldp_admin,
  };
}

/** The sanghs this person may browse: all of them for a leader; the admin's programme otherwise. */
async function browseSanghsFor(actor) {
  if (await team.isLeader(actor.code)) return team.browsableSanghs();
  if (actor.isAdmin || actor.isLdpAdmin) return getAdminProfileSanghs(actor);
  return [];
}

/** People with the role profile in force for each, ready for the chat. */
async function withProfiles(rows) {
  const profiles = await team.liveProfiles(rows.map((r) => r.emp_code));
  return rows.map((r) => {
    const p = profiles.get(r.emp_code) || null;
    return {
      emp_code: r.emp_code,
      name: r.name,
      designation: r.designation || "",
      relation: r.relation || "",
      profile: p ? { id: p.id, designation: p.designation, url: `/role-profiles/${p.id}/view` } : null,
    };
  });
}

// Everyone: their team and the role profiles in force for them.
router.post("/team", async (req, res) => {
  try {
    const actor = chatActor(req);
    if (!actor.code) return res.status(401).json({ success: false, message: "Please log in again." });

    const t = await team.teamOf(actor.code, actor.name);
    const rows = [
      ...t.leaders.map((r) => ({ ...r, relation: "leader" })),
      ...t.members.map((r) => ({ ...r, relation: "member" })),
      ...t.teammates.map((r) => ({ ...r, relation: "teammate" })),
    ];
    const members = await withProfiles(rows);
    return res.json({
      success: true,
      total: members.length,
      members: members.filter((m) => m.profile),
      can_pick_sangh: (await browseSanghsFor(actor)).length > 0,
    });
  } catch (error) {
    console.error("Chatbot team error:", error);
    return res.status(500).json({ success: false, message: "Unable to load your team." });
  }
});

// Leaders (and the admins): the sanghs they may pick.
router.post("/browse/sanghs", async (req, res) => {
  try {
    const actor = chatActor(req);
    if (!actor.code) return res.status(401).json({ success: false, message: "Please log in again." });

    const sanghs = await browseSanghsFor(actor);
    if (!sanghs.length) {
      return res.status(403).json({ success: false, message: "Only leaders can pick a Sangh." });
    }
    return res.json({
      success: true,
      sanghs: sanghs.map((s) => ({
        sangh_code: s.sangh_code, sangh_name: s.sangh_name, program: s.program, members: s.members,
      })),
    });
  } catch (error) {
    console.error("Chatbot browse sanghs error:", error);
    return res.status(500).json({ success: false, message: "Unable to load Sanghs." });
  }
});

// Leaders (and the admins): the members of one sangh and the role profiles in force for them.
router.post("/browse/sangh", async (req, res) => {
  try {
    const actor = chatActor(req);
    if (!actor.code) return res.status(401).json({ success: false, message: "Please log in again." });

    const sanghCode = String(req.body.sangh_code || "").trim().toUpperCase();
    if (!sanghCode) return res.status(400).json({ success: false, message: "Please select a Sangh." });

    const sangh = (await browseSanghsFor(actor))
      .find((s) => String(s.sangh_code).trim().toUpperCase() === sanghCode);
    if (!sangh) {
      return res.status(403).json({ success: false, message: "You are not authorised to access this Sangh." });
    }

    const members = await withProfiles(await team.sanghMembers(sangh.sangh_code));
    // Role profiles in force in this sangh that nobody holds right now are listed too.
    const held = new Set(members.filter((m) => m.profile).map((m) => Number(m.profile.id)));
    const unheld = (await roleProfile.liveInSangh(sangh.sangh_code))
      .filter((p) => !held.has(Number(p.id)))
      .map((p) => ({ id: p.id, designation: p.designation_name, url: `/role-profiles/${p.id}/view` }));

    return res.json({
      success: true,
      sangh: { sangh_code: sangh.sangh_code, sangh_name: sangh.sangh_name, program: sangh.program },
      total: members.length,
      members: members.filter((m) => m.profile),
      unheld,
    });
  } catch (error) {
    console.error("Chatbot browse sangh error:", error);
    return res.status(500).json({ success: false, message: "Unable to load this Sangh." });
  }
});

////Profile viewwww

router.post("/profiles", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.emp_name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    // Fetch profiles visible to the logged-in user.
    let profiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    // Optional Sangh filter: used when loading clone source profiles.
    const sanghCode = String(req.body.sangh_code || "").trim();

    if (sanghCode) {
      // Verify that the user is authorised for the selected Sangh.
      const allowedSanghs = await roleProfile.sanghsFor(
        actor.code,
        actor.name,
        {
          psp: actor.isAdmin,
          ldp: actor.isLdpAdmin,
        },
      );

      const allowedSangh = allowedSanghs.find(
        (sangh) => String(sangh.sangh_code).trim() === sanghCode,
      );

      if (!allowedSangh) {
        return res.status(403).json({
          success: false,
          message: "You are not authorised for this Sangh.",
        });
      }

      // Only show source profiles belonging to the selected Sangh.
      profiles = profiles.filter(
        (profile) => String(profile.sangh_code).trim() === sanghCode,
      );
    }

    const assignedNames = await roleProfile.assignedNames(profiles);

    return res.json({
      success: true,
      profiles: profiles.map((profile) => ({
        id: profile.id,
        designation: profile.designation_name,
        sangh: profile.sangh_name || profile.sangh_code,
        program: profile.program,
        status: roleProfile.statusLabel(profile),
        assigned_to: assignedNames.get(Number(profile.id)) || [],
        url: `/role-profiles/${profile.id}/view`,
      })),
    });
  } catch (error) {
    console.error("Chatbot view profiles error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch role profiles.",
    });
  }
});

// ---------------------------------------------------------
// ASSIGN PEOPLE: Load approved/live profiles assignable by this Admin
// ---------------------------------------------------------

router.post("/assignment/profiles", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to assign members.",
      });
    }

    const sanghCode = String(req.body.sangh_code || "").trim();

    if (!sanghCode) {
      return res.status(400).json({
        success: false,
        message: "Please select a Sangh.",
      });
    }

    // Verify that this Admin is authorised for the selected Sangh.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) => String(sangh.sangh_code).trim() === sanghCode,
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    // Load profiles visible to this Admin.
    const profiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    // Return only approved/live profiles belonging to this Sangh
    // and assignable by the logged-in Admin.
    const filteredProfiles = profiles.filter(
      (profile) =>
        String(profile.sangh_code).trim() === sanghCode &&
        roleProfile.isLive(profile) &&
        roleProfile.isFinalApprover(profile, actor.isAdmin, actor.isLdpAdmin),
    );

    // Fetch employee names already assigned to these profiles.
    const assignedNames = await roleProfile.assignedNames(filteredProfiles);

    const openDesignations = await roleProfile.openDesignation(sanghCode);

    const openDesignationSet = new Set(openDesignations.map((row) => String(row.designation || "").trim().toLowerCase()));

    const assignableProfiles = filteredProfiles.map((profile) =>{

      const assignedTo = assignedNames.get(Number(profile.id)) || [];

      const isOpenPosition = openDesignationSet.has(String(profile.designation_name || "").trim().toLowerCase());
      return{
      id: profile.id,
      designation: profile.designation_name,
      sangh: profile.sangh_name|| profile.sangh_code,
      sangh_code: profile.sangh_code,
      program: profile.program,
      assigned_to: assignedTo,
      assignment_status:
      isOpenPosition ? "Open Position"
      : assignedTo.length
      ? "Assigned"
      : "Not Assigned",
      };
    })


    return res.json({
      success: true,
      sangh: {
        sangh_code: selectedSangh.sangh_code,
        sangh_name: selectedSangh.sangh_name,
        program: selectedSangh.program,
      },
      profiles: assignableProfiles,
    });
  } catch (error) {
    console.error("Chatbot assignment profile list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load Role Profiles for assignment.",
    });
  }
});

router.post("/assignment/members", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to assign members.",
      });
    }

    const profileId = String(req.body.profile_id || "").trim();

    if (!profileId) {
      return res.status(400).json({
        success: false,
        message: "Please select a Role Profile.",
      });
    }

    // Load only Role Profiles visible to this admin.
    const profiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    const selectedProfile = profiles.find(
      (profile) => String(profile.id) === profileId,
    );

    if (!selectedProfile) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Role Profile.",
      });
    }

    // Only approved/live profiles can receive assignments.
    if (
      !roleProfile.isLive(selectedProfile) ||
      !roleProfile.isFinalApprover(
        selectedProfile,
        actor.isAdmin,
        actor.isLdpAdmin,
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "This Role Profile is not eligible for member assignment.",
      });
    }

    // Confirm that the RP belongs to a Sangh accessible to this admin.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) =>
        String(sangh.sangh_code).trim() ===
        String(selectedProfile.sangh_code).trim(),
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    // Fetch only active employees with no assignment record.
    const members = await roleProfile.unassignedMembersBySangh(
      selectedProfile.sangh_code,
    );

    return res.json({
      success: true,
      profile: {
        id: selectedProfile.id,
        designation: selectedProfile.designation_name,
        sangh: selectedProfile.sangh_name || selectedProfile.sangh_code,
        sangh_code: selectedProfile.sangh_code,
      },
      members,
    });
  } catch (error) {
    console.error("Chatbot assignment member list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load available members.",
    });
  }
});

// ---------------------------------------------------------
// UNASSIGN PEOPLE: Load Role Profiles having assigned members
// ---------------------------------------------------------

router.post("/unassignment/profiles", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to unassign members.",
      });
    }

    const sanghCode = String(req.body.sangh_code || "").trim();

    if (!sanghCode) {
      return res.status(400).json({
        success: false,
        message: "Please select a Sangh.",
      });
    }

    // Verify Sangh access.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const selectedSangh = allowedSanghs.find(
      (sangh) => String(sangh.sangh_code).trim() === sanghCode,
    );

    if (!selectedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to access this Sangh.",
      });
    }

    // Load Role Profiles visible to this Admin.
    const visibleProfiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    // Only profiles in the selected Sangh that this Admin
    // is authorised to manage.
    const eligibleProfiles = visibleProfiles.filter(
      (profile) =>
        String(profile.sangh_code).trim() === sanghCode &&
        roleProfile.isFinalApprover(profile, actor.isAdmin, actor.isLdpAdmin),
    );

    if (!eligibleProfiles.length) {
      return res.json({
        success: true,
        profiles: [],
      });
    }

    const profileIds = eligibleProfiles.map((profile) => profile.id);

    // Return only profiles that currently have assignments.
    const assignedProfiles = await db.query(
      `SELECT DISTINCT role_profile_id
       FROM rp_role_profile_members
       WHERE role_profile_id IN (?)`,
      [profileIds],
    );

    const assignedProfileIds = new Set(
      assignedProfiles.map((row) => Number(row.role_profile_id)),
    );

    const profiles = eligibleProfiles
      .filter((profile) => assignedProfileIds.has(Number(profile.id)))
      .map((profile) => ({
        id: profile.id,
        designation: profile.designation_name,
        sangh: profile.sangh_name || profile.sangh_code,
        sangh_code: profile.sangh_code,
        program: profile.program,
      }));

    return res.json({
      success: true,
      profiles,
    });
  } catch (error) {
    console.error("Chatbot unassignment profile list error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load Role Profiles for unassignment.",
    });
  }
});

router.post("/unassignment/members", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to unassign members.",
      });
    }

    const profileId = Number(req.body.profile_id);

    if (!Number.isInteger(profileId) || profileId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid Role Profile.",
      });
    }

    // Verify that this profile is visible to the logged-in actor.
    const visibleProfiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    const selectedProfile = visibleProfiles.find(
      (profile) => Number(profile.id) === profileId,
    );

    if (!selectedProfile) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this Role Profile.",
      });
    }

    // Verify that the actor has assignment authority for this profile.
    if (
      !roleProfile.isFinalApprover(
        selectedProfile,
        actor.isAdmin,
        actor.isLdpAdmin,
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to manage members of this profile.",
      });
    }

    // Confirm that the profile belongs to an allowed Sangh.
    const allowedSanghs = await getAdminProfileSanghs(actor);

    const hasSanghAccess = allowedSanghs.some(
      (sangh) =>
        String(sangh.sangh_code).trim() ===
        String(selectedProfile.sangh_code).trim(),
    );

    if (!hasSanghAccess) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this Sangh.",
      });
    }

    // LEFT JOIN ensures inactive or missing employee records
    // do not prevent an existing assignment from being unassigned.
    const members = await db.query(
      `SELECT
         m.emp_code,
         COALESCE(NULLIF(TRIM(e.name), ''), m.member_name) AS name
       FROM rp_role_profile_members m
       LEFT JOIN tbl_employee e
         ON e.emp_code = m.emp_code
       WHERE m.role_profile_id = ?
       ORDER BY name ASC, m.emp_code ASC`,
      [profileId],
    );

    return res.json({
      success: true,
      profile: {
        id: selectedProfile.id,
        designation: selectedProfile.designation_name,
        sangh: selectedProfile.sangh_name || selectedProfile.sangh_code,
        sangh_code: selectedProfile.sangh_code,
      },
      members: members.map((member) => ({
        emp_code: member.emp_code,
        name: member.name || member.emp_code,
      })),
    });
  } catch (error) {
    console.error("Chatbot unassignment members error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Unable to load assigned members.",
    });
  }
});

router.post("/unassignment/submit", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    if (!actor.isAdmin && !actor.isLdpAdmin) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to unassign members.",
      });
    }

    const profileId = Number(req.body.profile_id);
    const requestedCodes = Array.isArray(req.body.emp_codes)
      ? [
          ...new Set(
            req.body.emp_codes
              .map((code) => String(code).trim())
              .filter(Boolean),
          ),
        ]
      : [];

    if (!Number.isInteger(profileId) || profileId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid Role Profile.",
      });
    }

    if (!requestedCodes.length) {
      return res.status(400).json({
        success: false,
        message: "Please select at least one member.",
      });
    }

    // Verify profile visibility and permissions.
    const visibleProfiles = await roleProfile.visibleTo(
      actor.code,
      actor.isAdmin,
      actor.isLdpAdmin,
    );

    const selectedProfile = visibleProfiles.find(
      (profile) => Number(profile.id) === profileId,
    );

    if (!selectedProfile) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to access this Role Profile.",
      });
    }

    if (
      !roleProfile.isFinalApprover(
        selectedProfile,
        actor.isAdmin,
        actor.isLdpAdmin,
      )
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to manage this Role Profile.",
      });
    }

    const allowedSanghs = await getAdminProfileSanghs(actor);

    const hasSanghAccess = allowedSanghs.some(
      (sangh) =>
        String(sangh.sangh_code).trim() ===
        String(selectedProfile.sangh_code).trim(),
    );

    if (!hasSanghAccess) {
      return res.status(403).json({
        success: false,
        message: "You do not have access to this Sangh.",
      });
    }

    // Lock the profile and selected assignment rows before deleting.
    const removedMembers = await db.transaction(async (conn) => {
      const [profiles] = await conn.query(
        `SELECT id, sangh_code
         FROM rp_role_profiles
         WHERE id = ?
         FOR UPDATE`,
        [profileId],
      );

      if (!profiles.length) {
        throw new Error("Role Profile no longer exists.");
      }

      if (
        String(profiles[0].sangh_code).trim() !==
        String(selectedProfile.sangh_code).trim()
      ) {
        throw new Error("Role Profile Sangh has changed. Please refresh.");
      }

      // Lock existing employee records in a consistent order.
      await conn.query(
        `SELECT emp_code
         FROM tbl_employee
         WHERE emp_code IN (?)
         ORDER BY emp_code
         FOR UPDATE`,
        [requestedCodes],
      );

      const [assignments] = await conn.query(
        `SELECT emp_code, member_name
         FROM rp_role_profile_members
         WHERE role_profile_id = ?
           AND emp_code IN (?)
         ORDER BY emp_code
         FOR UPDATE`,
        [profileId, requestedCodes],
      );

      if (assignments.length !== requestedCodes.length) {
        throw new Error(
          "Some selected members are no longer assigned to this Role Profile. Please refresh and try again.",
        );
      }

      await conn.query(
        `DELETE FROM rp_role_profile_members
         WHERE role_profile_id = ?
           AND emp_code IN (?)`,
        [profileId, requestedCodes],
      );

      return assignments;
    });

    // Keep the existing append-only audit history.
    for (const member of removedMembers) {
      await history.log(
        profileId,
        history.ACTION.UNASSIGNED,
        actor,
        `Removed ${member.member_name || member.emp_code} (${member.emp_code})`,
      );
    }

    return res.json({
      success: true,
      message: `${removedMembers.length} member(s) unassigned successfully.`,
      removed: removedMembers.map((member) => ({
        emp_code: member.emp_code,
        name: member.member_name || member.emp_code,
      })),
    });
  } catch (error) {
    console.error("Chatbot unassignment submit error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to unassign selected members.",
    });
  }
});

// ---------------------------------------------------------
// ROLE PROFILE CREATION: Fetch Sanghs and designations
// ---------------------------------------------------------

router.post("/profile/options", async (req, res) => {
  try {
    // Use the same session fields as the working chatbot API.
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.emp_name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    const reach = {
      psp: actor.isAdmin,
      ldp: actor.isLdpAdmin,
    };

    const sanghs = await roleProfile.sanghsFor(actor.code, actor.name, reach);

    if (!sanghs.length) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to create role profiles.",
      });
    }

    const selectedSangh = String(req.body.sangh_code || "").trim();

    // First request: load available Sanghs.
    if (!selectedSangh) {
      return res.json({
        success: true,
        sanghs: sanghs.map((s) => ({
          sangh_code: s.sangh_code,
          sangh_name: s.sangh_name,
          program: s.program,
        })),
      });
    }

    // Verify the user's permission for the selected Sangh.
    const allowedSangh = sanghs.find(
      (s) => String(s.sangh_code).trim() === selectedSangh,
    );

    if (!allowedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised for this Sangh.",
      });
    }

    const designations = await roleProfile.designationChoices(
      actor.code,
      actor.name,
      selectedSangh,
      reach,
    );

    const taken = await roleProfile.takenDesignations();

    return res.json({
      success: true,
      sangh: {
        sangh_code: allowedSangh.sangh_code,
        sangh_name: allowedSangh.sangh_name,
        program: allowedSangh.program,
      },
      designations: designations.map((d) => {
        const existing = taken.get(`${d.sangh_code}|${d.designation}`);

        return {
          designation: d.designation,
          program: allowedSangh.program,
          taken: existing
            ? {
                id: existing.id,
                status: existing.status,
                label: roleProfile.statusLabel(existing),
              }
            : null,
        };
      }),
    });
  } catch (error) {
    console.error("Chatbot role profile options error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load role profile options.",
    });
  }
});

// ---------------------------------------------------------
// ROLE PROFILE CREATION: Load source profile for chatbot clone
// ---------------------------------------------------------

router.post("/profile/clone", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      name: req.session.emp_name || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };

    if (!actor.code) {
      return res.status(401).json({
        success: false,
        message: "Please log in again.",
      });
    }

    const profileId = Number(req.body.profile_id);
    const destinationSangh = String(req.body.sangh_code || "").trim();

    if (!profileId || !destinationSangh) {
      return res.status(400).json({
        success: false,
        message: "Please select a source profile and destination Sangh.",
      });
    }

    // Check that the user can create a profile in the destination Sangh.
    const allowedSanghs = await roleProfile.sanghsFor(actor.code, actor.name, {
      psp: actor.isAdmin,
      ldp: actor.isLdpAdmin,
    });

    const allowedSangh = allowedSanghs.find(
      (item) => String(item.sangh_code).trim() === destinationSangh,
    );

    if (!allowedSangh) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to create a profile in this Sangh.",
      });
    }

    const source = await roleProfile.fullProfile(profileId);

    if (!source) {
      return res.status(404).json({
        success: false,
        message: "The selected Role Profile no longer exists.",
      });
    }

    // Source Role Profile must belong to the selected destination Sangh.
    if (String(source.sangh_code).trim() !== destinationSangh) {
      return res.status(403).json({
        success: false,
        message: "You can only clone a Role Profile from the selected Sangh.",
      });
    }

    if (
      !(await roleProfile.canView(
        source,
        actor.code,
        actor.isAdmin,
        actor.isLdpAdmin,
      ))
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorised to copy this Role Profile.",
      });
    }

    return res.json({
      success: true,
      profile: {
        id: source.id,
        designation: source.designation_name || "",
        sangh_code: destinationSangh,
        mission: source.mission || "",
        outcomes: source.outcomes || [],
        attributes: source.attributes || [],
      },
    });
  } catch (error) {
    console.error("Chatbot clone profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load the selected Role Profile.",
    });
  }
});

// ---------------------------------------------------------
// ROLE PROFILE UPDATE: may this person update an existing profile, and how?
// The same rule as the Edit page; the update itself goes to /role-profiles/:id/update.
// ---------------------------------------------------------

router.post("/profile/editable", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };
    if (!actor.code) {
      return res.status(401).json({ success: false, message: "Please log in again." });
    }

    const profile = await roleProfile.find(Number(req.body.profile_id));
    if (!profile) {
      return res.status(404).json({ success: false, message: req.t("That role profile no longer exists.") });
    }

    // Someone who cannot even open it is still told why they cannot update it.
    const canView = await roleProfile.canView(profile, actor.code, actor.isAdmin, actor.isLdpAdmin);
    const url = canView ? `/role-profiles/${profile.id}` : null;
    const status = req.t(roleProfile.statusLabel(profile));
    if (!roleProfile.canEdit(profile, actor.code, actor.isAdmin, actor.isLdpAdmin)) {
      const { cannotEditMessage } = require("./roleProfiles");
      return res.json({ success: true, canEdit: false, message: cannotEditMessage(profile, req.t), status, url });
    }

    const pending = roleProfile.isPendingEdit(profile);
    const revision = roleProfile.isRevision(profile);
    return res.json({
      success: true,
      canEdit: true,
      id: profile.id,
      status,
      url,
      // How it can be saved: a pending profile keeps its place, an approved one goes for
      // approval as the next version, a draft or a rejected one can still be a draft.
      mode: pending ? "pending" : (revision ? "revision" : "draft"),
      onBehalfOf: revision && !pending && profile.created_by !== actor.code
        ? (profile.created_by_name || profile.created_by) : null,
    });
  } catch (error) {
    console.error("Chatbot profile editable error:", error);
    return res.status(500).json({ success: false, message: "Unable to check this role profile." });
  }
});

// ---------------------------------------------------------
// APPROVALS: the role profiles waiting on this person — the same list as the header's
// "awaiting your approval" count. The decision itself goes to /role-profiles/:id/decide.
// ---------------------------------------------------------

router.post("/approvals", async (req, res) => {
  try {
    const actor = {
      code: req.session.emp_code || "",
      isAdmin: !!req.session.is_admin,
      isLdpAdmin: !!req.session.is_ldp_admin,
    };
    if (!actor.code) {
      return res.status(401).json({ success: false, message: "Please log in again." });
    }

    const waiting = (await roleProfile.awaiting(actor.code, actor.isAdmin, actor.isLdpAdmin))
      .filter((p) => roleProfile.canActOn(p, actor.code, actor.isAdmin, actor.isLdpAdmin));

    const profiles = [];
    for (const p of waiting) {
      const full = await roleProfile.fullProfile(p.id);
      const final = roleProfile.finalApprover(p);
      profiles.push({
        id: p.id,
        designation: String(p.designation_name || "").trim(),
        sangh: p.sangh_name,
        author: p.created_by_name || p.created_by,
        status: req.t(roleProfile.statusLabel(p)),
        // What approving does at this stage.
        next: p.status === roleProfile.STATUS.PENDING_SEVAK
          ? req.t("Approving passes it to the {approver}.", { approver: req.t(final.label) })
          : req.t("Approving gives final approval: it becomes the version in force."),
        mission: String(p.mission || "").trim(),
        outcomes: full ? (full.outcomes || []).length : 0,
        skills: full ? (full.attributes || []).length : 0,
        revision: roleProfile.isRevision(p),
        url: `/role-profiles/${p.id}`,
      });
    }

    return res.json({ success: true, profiles });
  } catch (error) {
    console.error("Chatbot approvals error:", error);
    return res.status(500).json({ success: false, message: "Unable to load role profiles awaiting approval." });
  }
});

module.exports = router;
