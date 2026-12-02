"use strict";

const roleProfile = require("../models/roleProfile");
const express = require("express");
const fs = require("fs");
const path = require("path");

const router = express.Router();

const manualPath = path.join(
  __dirname,
  "..",
  "..",
  "public",
  "manual",
  "index.html",
);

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

    return res.json({
      success: true,
      profiles: profiles.map((profile) => ({
        id: profile.id,
        designation: profile.designation_name,
        sangh: profile.sangh_name || profile.sangh_code,
        program: profile.program,
        status: roleProfile.statusLabel(profile),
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

module.exports = router;
