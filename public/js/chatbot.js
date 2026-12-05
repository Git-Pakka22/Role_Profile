(function () {
  "use strict";

  function initializeChatbot() {
    if (document.getElementById("rp-help-chat")) return;

    // What this person may do, from the server (the layout sets it only when signed in).
    const access = window.RP_CHAT;
    if (!access) return;

    // The chat lasts for this sign-in only: after signing out and in again (or when someone
    // else signs in on this tab) everything starts from scratch.
    const CHAT_KEYS = [
      "pakkaRoleProfileChat",
      "rp_chat_open_after_redirect",
      "rp_created_profile",
    ];
    try {
      if (sessionStorage.getItem("rp_chat_owner") !== access.key) {
        CHAT_KEYS.forEach((k) => sessionStorage.removeItem(k));
        sessionStorage.setItem("rp_chat_owner", access.key);
      }
    } catch (error) {
      /* storage unavailable: the chat simply is not remembered */
    }
    // Signing out ends the chat straight away.
    document.querySelectorAll('a[href="/logout"]').forEach((link) => {
      link.addEventListener("click", function () {
        try {
          CHAT_KEYS.concat("rp_chat_owner").forEach((k) => sessionStorage.removeItem(k));
        } catch (error) {
          /* nothing to clear */
        }
      });
    });

    const chatbotHTML = `
      <div id="rp-help-chat">
        <button id="rp-chat-toggle" class="rp-chat-toggle" type="button">
          <i class="mdi mdi-chat-question-outline"></i>
        </button>

        <div id="rp-chat-window" class="rp-chat-window" hidden>
          <div class="rp-chat-header">
            <div>
              <h3 id="rp-chat-title">Role Profile Assistant</h3>
              <small id="rp-chat-subtitle">Your Help Assistant</small>
            </div>
            <div class="rp-chat-header-actions">
              <button id="rp-chat-minimize" type="button" title="Minimize chat">
                <i class="mdi mdi-minus"></i>
              </button>

              <button id="rp-chat-end" type="button" title="End conversation">
                <i class="mdi mdi-close-circle-outline"></i>
              </button>
            </div>
          </div>

          <div id="rp-chat-messages" class="rp-chat-messages"></div>

          <form id="rp-chat-form" class="rp-chat-form">
            <input type="text" id="rp-chat-input"
              placeholder="Type or speak your question..."
              autocomplete="off" required>

            <button type="button" id="rp-chat-mic">
              <i class="mdi mdi-microphone"></i>
            </button>

            <button type="submit">
              <i class="mdi mdi-send"></i>
            </button>
          </form>
        </div>
        <div id="rp-chat-minimized" class="rp-chat-minimized" hidden>
  <div class="rp-chat-minimized-info">
    <div class="rp-chat-minimized-icon">
      <i class="mdi mdi-chat-question-outline"></i>
    </div>
    <div>
      <strong>Role Profile Assistant</strong>
      <small>Chat minimized · Conversation saved</small>
    </div>
  </div>

  <button id="rp-chat-restore" type="button" title="Open chat">
    <i class="mdi mdi-arrow-expand"></i>
    Open Chat
  </button>
</div>
      </div>
    `;

    document.body.insertAdjacentHTML("beforeend", chatbotHTML);

    const chatWindow = document.getElementById("rp-chat-window");
    const toggleButton = document.getElementById("rp-chat-toggle");
    const minimizeButton = document.getElementById("rp-chat-minimize");
    const endButton = document.getElementById("rp-chat-end");
    const messages = document.getElementById("rp-chat-messages");
    const chatForm = document.getElementById("rp-chat-form");
    const chatInput = document.getElementById("rp-chat-input");
    const micButton = document.getElementById("rp-chat-mic");

    const minimizedChat = document.getElementById("rp-chat-minimized");
    const restoreChatButton = document.getElementById("rp-chat-restore");

    let selectedLanguage = null;
    const CHAT_STORAGE_KEY = "pakkaRoleProfileChat";

    function saveChatState() {
      try {
        sessionStorage.setItem(
          CHAT_STORAGE_KEY,
          JSON.stringify({
            selectedLanguage,
            isOpen: !chatWindow.hidden,
            messages: Array.from(messages.children)
              .filter((el) => el.classList.contains("rp-chat-message"))
              .map((el) => ({
                text: el.textContent,
                type: el.classList.contains("user") ? "user" : "bot",
              })),
            profileContext: getCurrentProfileContext(),
          }),
        );
      } catch (error) {
        console.warn("Unable to save chatbot state:", error);
      }
    }

    function navigateWithChatOpen(url) {
      // Save the existing conversation
      saveChatState();

      // Mark that navigation is being initiated by the active chatbot
      sessionStorage.setItem("rp_chat_open_after_redirect", "1");

      window.location.href = url;
    }

    function getCurrentProfileContext() {
      const match = window.location.pathname.match(
        /^\/role-profiles\/(\d+)(?:\/(view|edit))?\/?$/,
      );

      if (!match) return null;

      return {
        profileId: match[1],
        page: match[2] || "details",
        url: window.location.pathname,
      };
    }

    function getSavedChatState() {
      try {
        return JSON.parse(sessionStorage.getItem(CHAT_STORAGE_KEY) || "null");
      } catch (error) {
        return null;
      }
    }

    function clearSavedChatState() {
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    }

    // Designation creation conversation state
    let designationFlow = {
      step: null,
      sanghCode: "",
      sanghName: "",
      designationName: "",
    };

    // Role Profile creation conversation state
    let roleProfileFlow = {
      step: null,
      sanghCode: "",
      sanghName: "",
      program: "",
      designationName: "",
      mission: "",
      outcomes: [],

      // Common Technical Skill → Attribute hierarchy
      technicalSkills: [],
      currentTechnicalSkill: null,
      currentAttribute: null,

      // PSP/PDP-specific data
      measureFrom: "",

      // Common child Attribute data
      // Each Attribute can have Key Outcome links
    };

    function restoreChatState() {
      const saved = getSavedChatState();

      if (!saved) return false;

      selectedLanguage = saved.selectedLanguage || null;
      const shouldOpenChat =
        sessionStorage.getItem("rp_chat_open_after_redirect") === "1";

      // Consume the flag so normal page visits don't automatically open the bot
      sessionStorage.removeItem("rp_chat_open_after_redirect");

      chatWindow.hidden = !shouldOpenChat;
      chatWindow.classList.toggle("open", shouldOpenChat);

      if (selectedLanguage && translations[selectedLanguage]) {
        const t = translations[selectedLanguage];

        document.getElementById("rp-chat-title").textContent = t.title;
        document.getElementById("rp-chat-subtitle").textContent = t.subtitle;
        chatInput.placeholder = t.placeholder;
        chatForm.hidden = false;
      } else {
        chatForm.hidden = true;
      }

      messages.innerHTML = "";

      (saved.messages || []).forEach((item) => {
        const element = document.createElement("div");
        element.className = "rp-chat-message " + item.type;
        element.textContent = item.text;
        messages.appendChild(element);
      });

      messages.scrollTop = messages.scrollHeight;

      return true;
    }
    const translations = {
      en: {
        title: "Role Profile Assistant",
        subtitle: "Your Help Assistant",
        welcome: "Hello! 👋 Welcome to Pakka Role Profile Assistant.",
        chooseLanguage: "Which language would you like to continue in?",
        chooseCategory: "How can I help you today? Please select a category.",
        chooseQuestion: "Please select what you would like to know.",
        placeholder: "Type or speak your question...",
        searching: "Searching the Help Manual...",
        notFound:
          "I couldn't find a suitable answer. Please select a category or try different keywords.",
        error: "Unable to search the Help Manual. Please try again.",
        back: "← Back",
        mainMenu: "Main Menu",
        changeLanguage: "Change Language",
        followUp:
          "You can explore another question or return to the main menu.",

        createDesignation: "Let's create a new designation.",
        loadingSanghs: "Loading your available Sanghs...",
        selectSangh: "Please select the Sangh for this designation.",
        enterDesignation: "Please enter the new designation name.",
        confirmDesignation: "Please confirm the following details:",
        confirm: "Confirm & Save",
        cancel: "Cancel",
        saving: "Saving designation...",
        designationCreated: "Designation has been created successfully!",
        designationExists:
          "This designation already exists. No duplicate was created.",
        designationError: "Unable to create the designation. Please try again.",
        noSanghs: "You do not have permission to create designations.",
      },
      hi: {
        title: "रोल प्रोफ़ाइल असिस्टेंट",
        subtitle: "आपका सहायता सहायक",
        welcome:
          "नमस्ते! 👋 पाक्का रोल प्रोफ़ाइल असिस्टेंट में आपका स्वागत है।",
        chooseLanguage: "आप किस भाषा में आगे बढ़ना चाहेंगे?",
        chooseCategory:
          "आज मैं आपकी क्या सहायता कर सकता हूँ? कृपया एक श्रेणी चुनें।",
        chooseQuestion: "आप क्या जानना चाहते हैं? कृपया सवाल चुनें।",
        placeholder: "अपना सवाल लिखें या बोलें...",
        searching: "हेल्प मैनुअल में जवाब खोजा जा रहा है...",
        notFound:
          "मुझे उपयुक्त जवाब नहीं मिला। कृपया कोई श्रेणी चुनें या दूसरे शब्दों में पूछें।",
        error: "हेल्प मैनुअल खोजा नहीं जा सका। कृपया फिर कोशिश करें।",
        back: "← वापस",
        mainMenu: "मुख्य मेन्यू",
        changeLanguage: "भाषा बदलें",
        followUp:
          "आप दूसरा सवाल चुन सकते हैं या मुख्य मेन्यू में वापस जा सकते हैं।",

        createDesignation: "आइए नया Designation बनाते हैं।",
        loadingSanghs: "आपके उपलब्ध Sangh लोड किए जा रहे हैं...",
        selectSangh: "कृपया इस Designation के लिए Sangh चुनें।",
        enterDesignation: "कृपया नए Designation का नाम लिखें।",
        confirmDesignation: "कृपया नीचे दी गई जानकारी की पुष्टि करें:",
        confirm: "पुष्टि करें और सेव करें",
        cancel: "रद्द करें",
        saving: "Designation सेव किया जा रहा है...",
        designationCreated: "Designation सफलतापूर्वक बना दिया गया है!",
        designationExists:
          "यह Designation पहले से मौजूद है। कोई duplicate नहीं बनाया गया।",
        designationError: "Designation नहीं बन पाया। कृपया दोबारा कोशिश करें।",
        noSanghs: "आपको Designation बनाने की अनुमति नहीं है।",
      },
    };

    // Guided questions and answers based on the Help Manual.
    const knowledge = {
      en: [
        {
          category: "Create Role Profile",
          icon: "📝",
          questions: [
            {
              q: "How do I create a new role profile?",
              keywords: ["create", "new", "role profile", "start"],
              a: [
                "To create a role profile:",
                "1. Select the Sangh.",
                "2. Select the Designation.",
                "3. Enter the Mission in one or two sentences.",
                "4. Add the Outcomes.",
                "5. Add Skills and Attributes with their weights.",
                "6. Save as Draft or Submit for Approval.",
              ],
            },
            {
              q: "How do I add a new designation?",
              keywords: ["designation", "new designation", "add designation"],
              a: [
                "Select the Sangh and click + New designation under the designation list. You can also use the Designations page to add it.",
                "A designation that already has a role profile is greyed out. Open that profile and update it instead.",
              ],
            },
            {
              q: "How many outcomes can I add?",
              keywords: ["outcome", "outcomes"],
              a: ["PSP: Add up to 3 outcomes.", "LDP: Add 3 to 5 outcomes."],
            },
            {
              q: "How do I add skills and attributes?",
              keywords: ["skills", "attributes", "weight"],
              a: [
                "Add up to 9 skills. Each skill can have up to 3 attributes.",
                "Assign weights to skills and attributes. Attribute weights should add up to their skill weight, and all skill weights together must total 100.",
                "For LDP, also add an assessment mechanism for each skill.",
              ],
            },
            {
              q: "How do I submit a role profile?",
              keywords: ["submit", "draft", "save"],
              a: [
                "After completing the role profile, choose Save as Draft if you want to continue later.",
                "Choose Submit for Approval when the profile is ready for the approval workflow.",
              ],
            },
          ],
        },
        {
          category: "Assessment Queries",
          icon: "📋",
          questions: [
            {
              q: "How do I assess a member?",
              keywords: ["assess", "assessment", "rating", "member"],
              a: [
                "Open Assessments and select the member.",
                "Rate the attributes from 1 to 4.",
                "The score is calculated as attribute weight multiplied by rating.",
                "The maximum possible score is 400.",
              ],
            },
            {
              q: "Can I change an assessment after saving?",
              keywords: ["change", "edit", "correct", "saved", "assessment"],
              a: [
                "PSP: The creator's assessment is final once saved. The PSP Approver can correct it.",
                "LDP: The member's self-rating is final once submitted. The leader then provides the final rating.",
              ],
            },
            {
              q: "How many times can I assess a member?",
              keywords: ["how many", "once", "year", "assessment"],
              a: [
                "A PSP member has one assessment per year, and it becomes final once saved, subject to PSP Approver correction.",
                "LDP members submit their self-rating, followed by the leader's final rating.",
              ],
            },
            {
              q: "Which financial years are open for assessment?",
              keywords: ["financial year", "fy", "year", "open"],
              a: [
                "Only the current and previous financial years are open for entering or correcting assessments.",
              ],
            },
          ],
        },
        {
          category: "Approval & Workflow",
          icon: "🔄",
          questions: [
            {
              q: "Where does my role profile go after submission?",
              keywords: ["approval", "workflow", "approver", "submit"],
              a: [
                "Normally, a submitted profile goes to the assigned RP Approver first, followed by the final approver.",
                "Some profiles go directly to the final approver depending on the creator's role and Sangh.",
                "The final approver is the PSP Approver or LDP Admin, depending on the programme.",
              ],
            },
            {
              q: "Why did my profile skip my RP Approver?",
              keywords: ["skip", "rp approver", "direct", "approval"],
              a: [
                "This can happen if you are your own RP Approver or no RP Approver is recorded.",
                "It can also happen when a creator in Sanghrakshak, Seva Sangh or Core Teams creates a PSP profile.",
              ],
            },
            {
              q: "Can I edit a profile after submitting it?",
              keywords: ["edit", "resubmit", "update", "profile"],
              a: [
                "While a profile waits for approval from the RP Approver, you and the RP Approver can edit it.",
                "After the RP Approver approves it, only the PSP Approver or LDP Admin can edit it until final approval.",
                "For an already approved profile, use Update RP.",
              ],
            },
            {
              q: "The profile is approved but my member cannot see it.",
              keywords: ["approved", "member", "assigned", "visible"],
              a: [
                "Approval does not automatically assign a profile to members.",
                "Ask the admin to open the profile's Members tab and assign the member.",
              ],
            },
          ],
        },
        {
          category: "User Manual & Instructions",
          icon: "📖",
          questions: [
            {
              q: "Where can I find the User Manual?",
              keywords: ["manual", "instructions", "help"],
              a: [
                "Open User Manual from the portal sidebar. It contains instructions for role profiles, assessments, approvals, members and reports.",
              ],
            },
            {
              q: "What are PSP and LDP?",
              keywords: ["psp", "ldp", "programme", "program"],
              a: [
                "PSP and LDP are the two programmes used by the Role Profile Portal.",
                "Their role assignment, assessment and approval workflows can differ. Select the relevant programme when creating or assessing a profile.",
              ],
            },
            {
              q: "How do I see an older profile version?",
              keywords: ["older", "old", "version", "history"],
              a: [
                "Open the role profile, select Versions, and open the required version.",
                "You can see the approved wording, the years it was used, and its PDF.",
              ],
            },
          ],
        },
        {
          category: "Reports & Dashboard",
          icon: "📊",
          questions: [
            {
              q: "Where can I find Role Profile Reports?",
              keywords: ["report", "reports", "dashboard"],
              a: [
                "Open Reports → Role Profile Report.",
                "The report provides profile stages, Sangh-wise information, programme splits and filters.",
              ],
            },
            {
              q: "Can I export reports?",
              keywords: ["export", "excel", "csv", "download"],
              a: [
                "Yes. The Role Profile Report supports exporting the list using Excel or CSV.",
              ],
            },
            {
              q: "What filters are available in reports?",
              keywords: ["filter", "filters", "financial year", "stage"],
              a: [
                "Available filters include financial year, date range, Sangh, programme, stage, creator, RP Approver, designation, assigned members and assessment status.",
              ],
            },
          ],
        },
        {
          category: "Other Questions",
          icon: "❓",
          questions: [
            {
              q: "Who appears under Team Members?",
              keywords: ["team members", "my members", "my team", "member list", "sanghrakshak"],
              a: [
                "Team Members lists your team: your leaders, the people you lead, your teammates (everyone your leader leads), and everyone who shares one of your sangh codes (Sangh or Sangh 2). LDP Sanghs are included.",
                "Use View Role Profile next to a person to read the role profile that applies to them. Assessment scores stay with the author and the approvers.",
                "Leaders can also pick any Sangh at the top of Team Members — their own or a cross-functional one — to read the role profiles in force there. In this chat: View Role Profiles → My Team's Role Profiles, or Role Profiles by Sangh.",
              ],
            },
            {
              q: "Where do I get the sample Excel format?",
              keywords: ["sample", "excel format", "template", "sample excel", "format"],
              a: [
                "RP Creators, RP Approvers, the PSP Approver and the LDP Admin can download it: choose Sample Excel in the main menu, type 'sample excel', or use Create Role Profile → Upload Excel. On the portal it is the Download sample Excel button on the Role Profiles and Create pages.",
                "Both give the same, complete role profile format: Mission, numbered Key Outcomes, then the full table — 9 technical skills with 3 attributes each: SN | Technical Skills | Attribute | Outcomes Measurability (3 years) | Weightage | Sub-Weightage | Assessment Mechanism (LDP) | Key Outcome No., and a Total row. Delete the rows you do not need. The 'How to fill' sheet explains each part.",
              ],
            },
            {
              q: "How do I change the chatbot language?",
              keywords: ["language", "change language"],
              a: [
                "Use the Change Language option below to switch between English and Hindi.",
              ],
            },
          ],
        },
      ],

      hi: [
        {
          category: "रोल प्रोफ़ाइल बनाना",
          icon: "📝",
          questions: [
            {
              q: "नई रोल प्रोफ़ाइल कैसे बनाएं?",
              keywords: ["रोल प्रोफ़ाइल", "बनाएं", "बनाना", "नई"],
              a: [
                "नई रोल प्रोफ़ाइल बनाने के लिए:",
                "1. Sangh चुनें।",
                "2. Designation चुनें।",
                "3. एक या दो वाक्यों में Mission लिखें।",
                "4. Outcomes जोड़ें।",
                "5. Skills और Attributes उनके weights के साथ जोड़ें।",
                "6. Save as Draft या Submit for Approval चुनें।",
              ],
            },
            {
              q: "नया Designation कैसे जोड़ें?",
              keywords: ["designation", "डेज़िग्नेशन", "जोड़ें"],
              a: [
                "Sangh चुनने के बाद Designation सूची के नीचे + New designation पर क्लिक करें। आप Designations पेज से भी इसे जोड़ सकते हैं।",
                "जिस Designation की रोल प्रोफ़ाइल पहले से है, वह grey दिखाई देगा। उस प्रोफ़ाइल को खोलकर Update RP करें।",
              ],
            },
            {
              q: "कितने Outcomes जोड़ सकते हैं?",
              keywords: ["outcome", "आउटकम", "कितने"],
              a: [
                "PSP: अधिकतम 3 Outcomes जोड़ें।",
                "LDP: 3 से 5 Outcomes जोड़ें।",
              ],
            },
            {
              q: "Skills और Attributes कैसे जोड़ें?",
              keywords: ["skills", "attributes", "weight", "स्किल"],
              a: [
                "अधिकतम 9 Skills जोड़ सकते हैं। हर Skill में अधिकतम 3 Attributes हो सकते हैं।",
                "हर Skill और Attribute को weight दें। Attributes के weights का योग उनके Skill के weight के बराबर होना चाहिए। सभी Skills के weights का कुल योग 100 होना चाहिए।",
                "LDP में हर Skill के लिए assessment mechanism भी जोड़ें।",
              ],
            },
            {
              q: "रोल प्रोफ़ाइल Submit कैसे करें?",
              keywords: ["submit", "सबमिट", "draft", "सेव"],
              a: [
                "प्रोफ़ाइल पूरी होने पर बाद में जारी रखने के लिए Save as Draft चुनें।",
                "प्रोफ़ाइल अप्रूवल के लिए भेजने हेतु Submit for Approval चुनें।",
              ],
            },
          ],
        },
        {
          category: "असेसमेंट से जुड़े सवाल",
          icon: "📋",
          questions: [
            {
              q: "किसी Member का Assessment कैसे करें?",
              keywords: ["assessment", "असेसमेंट", "रेटिंग", "member"],
              a: [
                "Assessments खोलें और Member चुनें।",
                "Attributes को 1 से 4 तक rating दें।",
                "Score = Attribute Weight × Rating.",
                "अधिकतम संभव Score 400 है।",
              ],
            },
            {
              q: "सेव करने के बाद Assessment बदल सकते हैं?",
              keywords: ["बदल", "edit", "assessment", "सेव"],
              a: [
                "PSP: Creator का assessment सेव होने के बाद final होता है। PSP Approver उसमें correction कर सकते हैं।",
                "LDP: Member की self-rating submit होने के बाद final होती है। इसके बाद Leader final rating देता है।",
              ],
            },
            {
              q: "कौन से Financial Years में Assessment कर सकते हैं?",
              keywords: ["financial year", "वित्त वर्ष", "साल"],
              a: [
                "केवल Current और Previous Financial Year में assessment दर्ज या correct किया जा सकता है।",
              ],
            },
          ],
        },
        {
          category: "अप्रूवल और वर्कफ़्लो",
          icon: "🔄",
          questions: [
            {
              q: "Submit करने के बाद प्रोफ़ाइल कहाँ जाती है?",
              keywords: ["approval", "अप्रूवल", "submit", "approver"],
              a: [
                "आमतौर पर प्रोफ़ाइल पहले assigned RP Approver के पास जाती है और उसके बाद Final Approver के पास।",
                "Creator की भूमिका और Sangh के आधार पर कुछ प्रोफ़ाइल सीधे Final Approver के पास जाती हैं।",
                "Programme के अनुसार Final Approver PSP Approver या LDP Admin होता है।",
              ],
            },
            {
              q: "मेरी प्रोफ़ाइल RP Approver को क्यों नहीं गई?",
              keywords: ["skip", "rp approver", "क्यों", "सीधे"],
              a: [
                "ऐसा तब हो सकता है जब आप खुद अपने RP Approver हों या कोई RP Approver दर्ज न हो।",
                "Sanghrakshak, Seva Sangh या Core Teams में PSP प्रोफ़ाइल बनाने पर भी ऐसा हो सकता है।",
              ],
            },
            {
              q: "Submit करने के बाद प्रोफ़ाइल Edit कर सकते हैं?",
              keywords: ["edit", "एडिट", "update", "बदल"],
              a: [
                "RP Approver के पास प्रोफ़ाइल लंबित रहने तक आप और RP Approver दोनों उसे Edit कर सकते हैं।",
                "RP Approver के अप्रूव करने के बाद Final Approval तक केवल PSP Approver या LDP Admin Edit कर सकते हैं।",
                "पहले से approved प्रोफ़ाइल के लिए Update RP इस्तेमाल करें।",
              ],
            },
            {
              q: "प्रोफ़ाइल Approved है लेकिन Member को नहीं दिख रही।",
              keywords: ["approved", "member", "असाइन", "दिख"],
              a: [
                "Approval होने से प्रोफ़ाइल अपने आप किसी Member को assign नहीं होती।",
                "Admin से कहें कि प्रोफ़ाइल के Members टैब में जाकर Member को assign करें।",
              ],
            },
          ],
        },
        {
          category: "यूज़र मैनुअल और निर्देश",
          icon: "📖",
          questions: [
            {
              q: "User Manual कहाँ मिलेगा?",
              keywords: ["manual", "मैनुअल", "निर्देश"],
              a: [
                "Portal के sidebar में User Manual खोलें। इसमें Role Profile, Assessment, Approval, Members और Reports के निर्देश दिए गए हैं।",
              ],
            },
            {
              q: "पुराना Role Profile Version कैसे देखें?",
              keywords: ["पुराना", "version", "वर्ज़न"],
              a: [
                "Role Profile खोलें, Versions चुनें और आवश्यक version खोलें।",
                "वहाँ approved content, इस्तेमाल हुए वर्षों और PDF को देख सकते हैं।",
              ],
            },
          ],
        },
        {
          category: "रिपोर्ट और डैशबोर्ड",
          icon: "📊",
          questions: [
            {
              q: "Role Profile Report कहाँ मिलेगी?",
              keywords: ["report", "रिपोर्ट", "dashboard"],
              a: [
                "Reports → Role Profile Report खोलें।",
                "यहाँ profile stages, Sangh-wise जानकारी, programme split और filters उपलब्ध हैं।",
              ],
            },
            {
              q: "क्या Report Excel में Export कर सकते हैं?",
              keywords: ["export", "excel", "csv", "डाउनलोड"],
              a: [
                "हाँ। Role Profile Report को Excel या CSV में export कर सकते हैं।",
              ],
            },
          ],
        },
        {
          category: "अन्य सवाल",
          icon: "❓",
          questions: [
            {
              q: "Team Members में कौन दिखता है?",
              keywords: ["team members", "my members", "टीम", "member", "संघरक्षक"],
              a: [
                "Team Members में आपकी टीम दिखती है: आपके लीडर, जिनके आप लीडर हैं, आपके साथी (जिन सबके लीडर आपके लीडर हैं), और वे सब जिनका कोई Sangh code (Sangh या Sangh 2) आपसे मिलता है। LDP Sangh भी शामिल हैं।",
                "किसी के आगे View Role Profile दबाकर उनकी Role Profile पढ़ें। असेसमेंट के स्कोर केवल लेखक और अप्रूवर देखते हैं।",
                "लीडर Team Members में ऊपर कोई भी Sangh चुन सकते हैं — अपना या किसी दूसरे फ़ंक्शन का (cross-functional) — और वहाँ लागू Role Profiles पढ़ सकते हैं। इस चैट में: रोल प्रोफ़ाइल देखें → मेरी टीम की Role Profiles, या Sangh चुनकर Role Profiles देखें।",
              ],
            },
            {
              q: "सैंपल Excel फ़ॉर्मेट कहाँ मिलेगा?",
              keywords: ["sample", "सैंपल", "excel format", "template", "फ़ॉर्मेट"],
              a: [
                "RP Creator, RP Approver, PSP Approver और LDP Admin इसे डाउनलोड कर सकते हैं: मुख्य मेन्यू में सैंपल Excel चुनें, 'sample excel' लिखें, या नई Role Profile बनाएं → Upload Excel चुनें। पोर्टल पर यह Role Profiles और Create पेज का Download sample Excel बटन है।",
                "दोनों से एक ही, पूरा Role Profile फ़ॉर्मेट मिलता है: मिशन, नंबर वाले मुख्य परिणाम, फिर पूरी टेबल — 9 टेक्निकल स्किल, हर एक में 3 एट्रिब्यूट: SN | Technical Skills | Attribute | Outcomes Measurability (3 साल) | Weightage | Sub-Weightage | Assessment Mechanism (LDP) | Key Outcome No., और Total पंक्ति। जो पंक्तियाँ न चाहिए उन्हें हटा दें। 'How to fill' शीट में हर हिस्सा समझाया गया है।",
              ],
            },
            {
              q: "Chatbot की भाषा कैसे बदलें?",
              keywords: ["भाषा", "बदलें", "language"],
              a: [
                "नीचे दिए गए भाषा बदलें विकल्प का उपयोग करके English या Hindi चुनें।",
              ],
            },
          ],
        },
      ],
    };
    function showLanguageSelection() {
      selectedLanguage = null;
      messages.innerHTML = "";
      chatForm.hidden = true;

      document.getElementById("rp-chat-title").textContent =
        "Role Profile Assistant";
      document.getElementById("rp-chat-subtitle").textContent =
        "Your Help Assistant";

      addMessage("Hello! 👋 Welcome to Pakka Role Profile Assistant.", "bot");
      addMessage("Which language would you like to continue in?", "bot");

      addOption("English", () => selectLanguage("en"));
      addOption("हिन्दी (Hindi)", () => selectLanguage("hi"));
    }

    function showProfileContextOptions() {
      const context = getCurrentProfileContext();

      if (!context || !selectedLanguage) return;

      // Waiting on this person? Offer the decision right here.
      if (access.canApprove) offerDecisionHere(context.profileId);

      const isHindi = selectedLanguage === "hi";

      addMessage(
        isHindi
          ? "आप एक Role Profile देख रहे हैं। क्या आप कोई दूसरी प्रोफ़ाइल देखना चाहेंगे?"
          : "You are viewing a Role Profile. Would you like to view another profile?",
        "bot",
      );

      addOption(
        isHindi
          ? "👁 दूसरी Role Profile देखें"
          : "👁 View Another Role Profile",
        showProfiles,
      );

      addOption(translations[selectedLanguage].mainMenu, showCategories);
      addOption(
        translations[selectedLanguage].changeLanguage,
        showLanguageSelection,
      );
    }

    /** "View Role Profiles" for those who look through many; "View My Role Profile" for a member. */
    function viewProfilesLabel() {
      if (selectedLanguage === "hi") {
        return access.canBrowse ? "👁 रोल प्रोफ़ाइल देखें" : "👁 मेरी Role Profile देखें";
      }
      return access.canBrowse ? "👁 View Role Profiles" : "👁 View My Role Profile";
    }

    function showRestoredQuickActions() {
      if (!selectedLanguage) return;

      const t = translations[selectedLanguage];

      addOption(t.mainMenu, showCategories);
      addOption(t.changeLanguage, showLanguageSelection);

      addOption(
        viewProfilesLabel(),
        function () {
          showProfiles();
        },
      );
    }

    function addMessage(message, type) {
      const element = document.createElement("div");
      element.className = "rp-chat-message " + type;
      element.textContent = message;
      messages.appendChild(element);
      messages.scrollTop = messages.scrollHeight;

      saveChatState();
      placeEndChatOption();
    }

    // =====================================
    // ROLE PROFILE - NEXT ACTIONS MENU
    // =====================================
    function showRoleProfileNextActions(showPrompt = true) {
      const isHindi = selectedLanguage === "hi";

      if (showPrompt) {
        addMessage(
          isHindi
            ? "आप आगे क्या करना चाहेंगे?"
            : "What would you like to do next?",
          "bot",
        );
      }

      addOption(
        isHindi
          ? "➕ एक और Role Profile बनाएं"
          : "➕ Create Another Role Profile",
        () => {
          sessionStorage.removeItem("rp_created_profile");
          resetRoleProfileFlow();
          startRoleProfileCreation();
        },
      );

      addOption(translations[selectedLanguage].mainMenu, showCategories);
      addOption(
        translations[selectedLanguage].changeLanguage,
        showLanguageSelection,
      );
    }

    function addOption(label, callback) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "rp-chat-option";
      button.textContent = label;

      button.addEventListener("click", function () {
        // Disable all previously displayed options.
        messages.querySelectorAll(".rp-chat-option").forEach((option) => {
          option.disabled = true;
        });

        callback();
      });

      messages.appendChild(button);
      placeEndChatOption();
    }

    // ==========================================
    // END CHAT — always the last button in the conversation, at every step
    // ==========================================
    let endChatQueued = false;

    /**
     * Keeps one "End Chat" button below whatever was added last. Run once the current
     * step has finished adding its messages and buttons, so it always ends up at the bottom.
     */
    function placeEndChatOption() {
      if (endChatQueued) return;
      endChatQueued = true;
      setTimeout(function () {
        endChatQueued = false;
        messages.querySelectorAll(".rp-chat-end-option").forEach((el) => el.remove());
        if (!messages.children.length) return;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "rp-chat-option rp-chat-end-option";
        button.textContent = selectedLanguage === "hi" ? "🔚 चैट समाप्त करें" : "🔚 End Chat";
        button.addEventListener("click", endChat);
        messages.appendChild(button);
        messages.scrollTop = messages.scrollHeight;
      }, 0);
    }

    function addActionButtons(backCallback) {
      const t = translations[selectedLanguage];

      addOption(t.back, backCallback);
      addOption(t.mainMenu, showCategories);
      addOption(t.changeLanguage, showLanguageSelection);
    }

    function selectLanguage(language) {
      selectedLanguage = language;

      const t = translations[language];

      document.getElementById("rp-chat-title").textContent = t.title;
      document.getElementById("rp-chat-subtitle").textContent = t.subtitle;
      chatInput.placeholder = t.placeholder;
      chatForm.hidden = false;

      showCategories();
    }

    function showCategories() {
      resetApprovalFlow();
      const t = translations[selectedLanguage];
      const items = knowledge[selectedLanguage];

      messages.innerHTML = "";

      addMessage(t.welcome, "bot");
      addMessage(t.chooseCategory, "bot");

      // Only what this person can do in the portal is offered.
      if (access.canCreate) {
        addOption(
          selectedLanguage === "hi"
            ? "📝 नई Role Profile बनाएं"
            : "📝 Create Role Profile",
          startRoleProfileCreation,
        );
      }

      // The role profile Excel format: RP Creators, RP Approvers, PSP Approver, LDP Admin.
      if (access.canSample) {
        addOption(
          selectedLanguage === "hi" ? "⬇️ सैंपल Excel (Role Profile फ़ॉर्मेट)" : "⬇️ Sample Excel (Role Profile format)",
          () => {
            addMessage(selectedLanguage === "hi" ? "सैंपल Excel" : "Sample Excel", "user");
            addSampleExcelLink();
            addOption(translations[selectedLanguage].mainMenu, showCategories);
          },
        );
      }

      if (access.canDesignate) {
        addOption(
          selectedLanguage === "hi"
            ? "➕ नया Designation बनाएं"
            : "➕ Create Designation",
          startDesignationCreation,
        );
      }

      // View Role Profiles
      addOption(
        viewProfilesLabel(),
        () => showProfiles(true),
      );

      // Assign / Unassign Members: the PSP Approver and the LDP Admin only.
      if (access.canAssign) {
        addOption(
          selectedLanguage === "hi"
            ? "👥 Members Assign / Unassign करें"
            : "👥 Assign / Unassign Members",
          startPeopleAssignment,
        );
      }

      // Approve / Reject: RP Approvers with something waiting, the PSP Approver, the LDP Admin.
      if (access.canApprove) {
        const waiting = Number(access.pending || 0);
        addOption(
          selectedLanguage === "hi"
            ? `✅ Role Profile Approve / Reject करें${waiting ? ` (${waiting} प्रतीक्षा में)` : ""}`
            : `✅ Approve / Reject Role Profiles${waiting ? ` (${waiting} waiting)` : ""}`,
          showApprovals,
        );
      }

      // Help and FAQs
      addOption(
        selectedLanguage === "hi"
          ? "❓ सहायता और सामान्य सवाल"
          : "❓ Help & FAQs",
        showHelpCategories,
      );
      addOption(t.changeLanguage, showLanguageSelection);
    }

    // ==========================================
    // APPROVE / REJECT ROLE PROFILES (with comments)
    // ==========================================
    let approvalFlow = { step: null, profile: null, action: "", comment: "" };

    function resetApprovalFlow() {
      approvalFlow = { step: null, profile: null, action: "", comment: "" };
    }

    function approvalMenuButtons() {
      addOption(
        selectedLanguage === "hi" ? "↩️ प्रतीक्षा सूची पर वापस" : "↩️ Back to the waiting list",
        showApprovals,
      );
      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    async function showApprovals() {
      const isHindi = selectedLanguage === "hi";
      if (!access.canApprove) return notAllowed();
      resetApprovalFlow();

      addMessage(
        isHindi ? "Approval के लिए प्रतीक्षारत Role Profiles लोड हो रही हैं..." : "Loading the Role Profiles waiting for your approval...",
        "bot",
      );
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/approvals", {});
        if (loading) loading.remove();

        if (!data.profiles.length) {
          addMessage(
            isHindi ? "अभी कोई Role Profile आपकी approval की प्रतीक्षा में नहीं है। 🎉" : "Nothing is waiting for your approval right now. 🎉",
            "bot",
          );
          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? `${data.profiles.length} Role Profile आपकी approval की प्रतीक्षा में हैं। एक चुनें।`
            : `${data.profiles.length} Role Profile${data.profiles.length === 1 ? " is" : "s are"} waiting for your approval. Choose one to review.`,
          "bot",
        );
        data.profiles.forEach((profile) => {
          addOption(
            `${profile.designation} | ${profile.sangh} | ${isHindi ? "लेखक" : "by"} ${profile.author}${profile.revision ? (isHindi ? " | Update" : " | Update") : ""}`,
            () => reviewApproval(profile),
          );
        });
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        if (loading) loading.remove();
        addMessage(error.message || "Unable to load role profiles awaiting approval.", "bot");
        addOption("Try Again", showApprovals);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    function reviewApproval(profile) {
      const isHindi = selectedLanguage === "hi";
      approvalFlow.profile = profile;

      addMessage(profile.designation, "user");
      addMessage(
        [
          `${profile.designation} — ${profile.sangh}`,
          `${isHindi ? "लेखक" : "Written by"}: ${profile.author}`,
          `${isHindi ? "स्थिति" : "Status"}: ${profile.status}${profile.revision ? (isHindi ? " (स्वीकृत profile का update)" : " (an update to an approved profile)") : ""}`,
          `${isHindi ? "Key Outcomes" : "Key outcomes"}: ${profile.outcomes} · ${isHindi ? "Technical Skills" : "Technical skills"}: ${profile.skills}`,
          profile.mission ? `${isHindi ? "Mission" : "Mission"}: ${profile.mission}` : "",
          "",
          profile.next,
        ].filter((line, i, all) => line !== "" || i === all.length - 2).join("\n"),
        "bot",
      );

      addOption(isHindi ? "👁 पूरी Role Profile खोलें" : "👁 Open the full Role Profile", () =>
        navigateWithChatOpen(profile.url),
      );
      addOption(isHindi ? "✅ Approve करें" : "✅ Approve", () => askDecisionComment("approve"));
      addOption(isHindi ? "❌ Reject करें" : "❌ Reject", () => askDecisionComment("reject"));
      approvalMenuButtons();
    }

    /**
     * Approve or reject, with an optional comment written in a box right in the chat.
     * Nothing has to be written: the button sends the decision with or without one.
     */
    function askDecisionComment(action) {
      const isHindi = selectedLanguage === "hi";
      const approving = action === "approve";
      approvalFlow.action = action;
      approvalFlow.comment = "";
      approvalFlow.step = "comment";

      addMessage(approving ? "Approve" : "Reject", "user");
      addMessage(
        approving
          ? isHindi
            ? "Author के लिए comment लिखें (वैकल्पिक), फिर Approve दबाएँ।"
            : "Write a comment for the author (optional), then press Approve."
          : isHindi
            ? "Reject करने का कारण या comment लिखें (वैकल्पिक), फिर Reject दबाएँ। यह author को भेजा जाएगा।"
            : "Write a reason or comment for the author (optional), then press Reject. It is sent to the author.",
        "bot",
      );

      const box = document.createElement("div");
      box.className = "rp-chat-comment";

      const textarea = document.createElement("textarea");
      textarea.rows = 3;
      textarea.maxLength = 1000;
      textarea.placeholder = isHindi ? "अपना comment लिखें (वैकल्पिक)..." : "Write your comment (optional)...";
      box.appendChild(textarea);

      const send = document.createElement("button");
      send.type = "button";
      send.className = "rp-chat-option";
      send.textContent = approving
        ? isHindi ? "✅ Approve करें" : "✅ Approve"
        : isHindi ? "❌ Reject करें" : "❌ Reject";
      // The label says whether a comment goes with it.
      const relabel = () => {
        const has = textarea.value.trim() !== "";
        send.textContent = approving
          ? (has ? (isHindi ? "✅ Comment के साथ Approve करें" : "✅ Approve with comment") : (isHindi ? "✅ Approve करें" : "✅ Approve"))
          : (has ? (isHindi ? "❌ Comment के साथ Reject करें" : "❌ Reject with comment") : (isHindi ? "❌ Reject करें" : "❌ Reject"));
      };
      textarea.addEventListener("input", relabel);

      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "rp-chat-option";
      cancel.textContent = isHindi ? "↩️ रद्द करें" : "↩️ Cancel";

      const lock = () => {
        textarea.disabled = true;
        messages.querySelectorAll(".rp-chat-option").forEach((o) => { o.disabled = true; });
      };
      send.addEventListener("click", () => {
        approvalFlow.comment = textarea.value.trim();
        lock();
        if (approvalFlow.comment) addMessage(approvalFlow.comment, "user");
        submitDecision();
      });
      cancel.addEventListener("click", () => {
        lock();
        reviewApproval(approvalFlow.profile);
      });

      box.appendChild(send);
      box.appendChild(cancel);
      messages.appendChild(box);
      messages.scrollTop = messages.scrollHeight;
      placeEndChatOption();
      textarea.focus();
    }

    /** Typed into the chat's own input instead: it goes into the open comment box. */
    function handleApprovalInput(question) {
      if (approvalFlow.step !== "comment") return false;
      const boxes = messages.querySelectorAll(".rp-chat-comment textarea:not([disabled])");
      const box = boxes[boxes.length - 1];
      if (!box) return false;
      box.value = (box.value ? box.value + " " : "") + question.trim();
      box.dispatchEvent(new Event("input"));
      box.focus();
      saveChatState();
      return true;
    }

    async function submitDecision() {
      const isHindi = selectedLanguage === "hi";
      const { profile, action, comment } = approvalFlow;
      approvalFlow.step = null;

      addMessage(
        action === "approve" ? (isHindi ? "Approve किया जा रहा है..." : "Approving...") : (isHindi ? "Reject किया जा रहा है..." : "Rejecting..."),
        "bot",
      );
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost(`/role-profiles/${profile.id}/decide`, action === "approve"
          ? { action: "approve", comment }
          : { action: "reject", reject_reason: comment });
        if (loading) loading.remove();

        addMessage(data.message || (action === "approve" ? "Approved." : "Rejected."), "bot");
        if (access.pending > 0) access.pending -= 1;
        resetApprovalFlow();

        addOption(isHindi ? "👁 Role Profile खोलें" : "👁 Open the Role Profile", () =>
          navigateWithChatOpen(data.url || profile.url),
        );
        addOption(isHindi ? "📋 अगली प्रतीक्षारत Role Profile" : "📋 Review the next one waiting", showApprovals);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        if (loading) loading.remove();
        // e.g. someone else acted on it first: it is no longer waiting on this person.
        addMessage(error.message || "Unable to save the decision.", "bot");
        approvalFlow.step = "confirm";
        addOption("Try Again", submitDecision);
        approvalMenuButtons();
      }
    }

    /** On a profile page that is waiting on this person: approve or reject it from the chat. */
    async function offerDecisionHere(profileId) {
      try {
        const data = await roleProfilePost("/api/chatbot/approvals", {});
        const here = (data.profiles || []).find((p) => String(p.id) === String(profileId));
        if (!here) return;
        approvalFlow.profile = here;
        addMessage(
          selectedLanguage === "hi"
            ? "यह Role Profile आपकी approval की प्रतीक्षा में है।"
            : "This Role Profile is waiting for your approval.",
          "bot",
        );
        addOption(selectedLanguage === "hi" ? "✅ Approve करें" : "✅ Approve", () => askDecisionComment("approve"));
        addOption(selectedLanguage === "hi" ? "❌ Reject करें" : "❌ Reject", () => askDecisionComment("reject"));
      } catch (error) {
        /* nothing to offer */
      }
    }

    function showHelpCategories() {
      const t = translations[selectedLanguage];
      const items = knowledge[selectedLanguage];

      messages.innerHTML = "";

      addMessage(
        selectedLanguage === "hi"
          ? "कृपया सहायता के लिए एक विषय चुनें।"
          : "Please select a help topic.",
        "bot",
      );

      items.forEach((category, index) => {
        addOption(category.icon + "  " + category.category, () =>
          showQuestions(index),
        );
      });

      addOption(t.mainMenu, showCategories);
      addOption(t.changeLanguage, showLanguageSelection);
    }

    function resetDesignationFlow() {
      designationFlow = {
        step: null,
        sanghCode: "",
        sanghName: "",
        designationName: "",
      };
    }

    function cancelDesignationCreation() {
      resetDesignationFlow();
      addMessage(
        selectedLanguage === "hi"
          ? "Designation बनाने की प्रक्रिया रद्द कर दी गई है।"
          : "Designation creation has been cancelled.",
        "bot",
      );
      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    async function startDesignationCreation() {
      if (!access.canDesignate) return notAllowed();
      const t = translations[selectedLanguage];

      resetDesignationFlow();
      designationFlow.step = "select-sangh";

      addMessage(t.createDesignation, "bot");
      addMessage(t.loadingSanghs, "bot");

      const loading = messages.lastElementChild;

      try {
        const csrfToken = document
          .querySelector('meta[name="csrf-token"]')
          ?.getAttribute("content");

        const response = await fetch("/api/chatbot/designation/sanghs", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": csrfToken,
          },
          credentials: "same-origin",
          body: JSON.stringify({}),
        });

        const data = await response.json();

        if (loading) loading.remove();

        if (!response.ok || !data.success) {
          resetDesignationFlow();
          addMessage(data.message || t.noSanghs, "bot");
          addOption(t.mainMenu, showCategories);
          return;
        }

        if (!data.sanghs || !data.sanghs.length) {
          resetDesignationFlow();
          addMessage(t.noSanghs, "bot");
          addOption(t.mainMenu, showCategories);
          return;
        }

        addMessage(t.selectSangh, "bot");

        data.sanghs.forEach((sangh) => {
          addOption(`${sangh.sangh_name} (${sangh.program})`, () => {
            designationFlow.sanghCode = sangh.sangh_code;
            designationFlow.sanghName = sangh.sangh_name;
            designationFlow.step = "enter-name";

            addMessage(sangh.sangh_name, "user");
            addMessage(t.enterDesignation, "bot");
            chatInput.focus();
          });
        });

        addOption(t.cancel, cancelDesignationCreation);
      } catch (error) {
        console.error("Designation Sangh loading error:", error);

        if (loading) loading.remove();

        resetDesignationFlow();
        addMessage(t.designationError, "bot");
        addOption(t.mainMenu, showCategories);
      }
    }

    function showDesignationConfirmation(name) {
      const t = translations[selectedLanguage];

      designationFlow.designationName = name.trim();
      designationFlow.step = "confirm";

      addMessage(t.confirmDesignation, "bot");

      addMessage(
        selectedLanguage === "hi"
          ? `संघ: ${designationFlow.sanghName}\nपदनाम (Designation): ${designationFlow.designationName}`
          : `Sangh: ${designationFlow.sanghName}\nDesignation: ${designationFlow.designationName}`,
        "bot",
      );

      addOption(t.confirm, saveDesignation);
      addOption(t.cancel, cancelDesignationCreation);
    }

    async function saveDesignation() {
      const t = translations[selectedLanguage];

      if (designationFlow.step !== "confirm") return;

      designationFlow.step = "saving";

      addMessage(t.saving, "bot");

      const loading = messages.lastElementChild;

      try {
        const csrfToken = document
          .querySelector('meta[name="csrf-token"]')
          ?.getAttribute("content");

        const response = await fetch("/api/chatbot/designation/create", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": csrfToken,
          },
          credentials: "same-origin",
          body: JSON.stringify({
            sangh_code: designationFlow.sanghCode,
            designation_name: designationFlow.designationName,
          }),
        });

        const data = await response.json();

        if (loading) loading.remove();

        if (!response.ok || !data.success) {
          resetDesignationFlow();
          addMessage(data.message || t.designationError, "bot");
          addOption(t.mainMenu, showCategories);
          return;
        }

        addMessage(
          data.created ? t.designationCreated : t.designationExists,
          "bot",
        );

        resetDesignationFlow();
        addMessage(
          selectedLanguage === "hi"
            ? "क्या आप एक और Designation बनाना चाहेंगे?"
            : "Would you like to create another Designation?",
          "bot",
        );

        addOption(
          selectedLanguage === "hi"
            ? "➕ एक और Designation बनाएं"
            : "➕ Create Another Designation",
          startDesignationCreation,
        );

        addOption(t.mainMenu, showCategories);
        addOption(t.changeLanguage, showLanguageSelection);
      } catch (error) {
        console.error("Designation save error:", error);

        if (loading) loading.remove();

        resetDesignationFlow();
        addMessage(t.designationError, "bot");
        addOption(t.mainMenu, showCategories);
      }
    }

    function handleDesignationInput(question) {
      if (designationFlow.step !== "enter-name") return false;

      const name = question.trim();

      if (name.length < 2 || name.length > 100) {
        addMessage(
          selectedLanguage === "hi"
            ? "Designation का नाम 2 से 100 अक्षरों के बीच होना चाहिए।"
            : "Designation name must be between 2 and 100 characters.",
          "bot",
        );
        return true;
      }

      showDesignationConfirmation(name);
      return true;
    }
    // ==========================================
    // ROLE PROFILE CREATION
    // ==========================================

    function resetRoleProfileFlow() {
      roleProfileFlow = {
        step: null,
        sanghCode: "",
        sanghName: "",
        program: "",
        designationName: "",
        mission: "",
        outcomes: [],
        technicalSkills: [],
        currentTechnicalSkill: null,
        currentAttribute: null,
        measureFrom: "",
        // Set when an existing profile is being updated: { id, designation, mode, url }.
        update: null,
      };
    }

    function cancelRoleProfileCreation() {
      resetRoleProfileFlow();

      addMessage(
        selectedLanguage === "hi"
          ? "रोल प्रोफ़ाइल बनाने की प्रक्रिया रद्द कर दी गई है।"
          : "Role Profile creation has been cancelled.",
        "bot",
      );

      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    function getRoleProfileCsrfToken() {
      return document
        .querySelector('meta[name="csrf-token"]')
        ?.getAttribute("content");
    }

    async function roleProfilePost(url, payload) {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
        },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok || data.success === false) {
        throw new Error(data.message || "Request failed.");
      }

      return data;
    }

    // A flow this person cannot use in the portal (typed as a command, say): say so plainly.
    function notAllowed() {
      addMessage(
        selectedLanguage === "hi"
          ? "यह विकल्प आपकी भूमिका के लिए उपलब्ध नहीं है।"
          : "This option is not available for your role.",
        "bot",
      );
      addOption(translations[selectedLanguage || "en"].mainMenu, showCategories);
    }

    async function startPeopleAssignment() {
      if (!access.canAssign) return notAllowed();
      const isHindi = selectedLanguage === "hi";

      addMessage(
        isHindi ? "आप क्या करना चाहते हैं?" : "What would you like to do?",
        "bot",
      );

      addOption(isHindi ? "Members Assign करें" : "Assign Members", () =>
        startAssignmentByAction("assign"),
      );

      addOption(isHindi ? "Members Unassign करें" : "Unassign Members", () =>
        startAssignmentByAction("unassign"),
      );

      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    async function startAssignmentByAction(action) {
      if (!access.canAssign) return notAllowed();
      const isHindi = selectedLanguage === "hi";

      window.roleProfileAssignmentAction = action;

      addMessage(
        action === "assign"
          ? isHindi
            ? "Assign Members"
            : "Assign Members"
          : isHindi
            ? "Unassign Members"
            : "Unassign Members",
        "user",
      );

      if (action === "assign") {
        await loadAssignmentSanghs();
      } else {
        await loadUnassignmentSanghs();
      }
    }

    async function loadAssignmentSanghs() {
      const isHindi = selectedLanguage === "hi";

      addMessage(
        isHindi
          ? "उपलब्ध Sanghs लोड हो रहे हैं..."
          : "Loading available Sanghs...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/profiles/sanghs", {});

        if (loading) loading.remove();

        if (!data.sanghs || !data.sanghs.length) {
          addMessage(
            isHindi ? "कोई Sangh उपलब्ध नहीं है।" : "No Sanghs are available.",
            "bot",
          );
          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi ? "कृपया Sangh चुनें।" : "Please select a Sangh.",
          "bot",
        );

        data.sanghs.forEach((sangh) => {
          addOption(sangh.sangh_name, () => {
            if (window.roleProfileAssignmentAction === "unassign") {
              selectUnassignmentSangh(sangh);
            } else {
              selectAssignmentSangh(sangh);
            }
          });
        });

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Assignment Sangh loading error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi ? "Sanghs लोड नहीं हो सके।" : "Unable to load Sanghs."),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function loadUnassignmentSanghs() {
      await loadAssignmentSanghs();
    }

    async function selectAssignmentSangh(sangh) {
      const isHindi = selectedLanguage === "hi";

      addMessage(
        `${isHindi ? "Selected Sangh:" : "Selected Sangh:"} ${sangh.sangh_name}`,
        "user",
      );

      addMessage(
        isHindi
          ? "इस Sangh के approved Role Profiles लोड हो रहे हैं..."
          : "Loading approved Role Profiles for this Sangh...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/assignment/profiles", {
          sangh_code: sangh.sangh_code,
        });

        if (loading) loading.remove();

        if (!data.profiles || !data.profiles.length) {
          addMessage(
            isHindi
              ? "इस Sangh में कोई assignable approved Role Profile उपलब्ध नहीं है।"
              : "No assignable approved Role Profiles are available in this Sangh.",
            "bot",
          );

          addOption(
            isHindi ? "दूसरा Sangh चुनें" : "Choose another Sangh",
            startPeopleAssignment,
          );

          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? "कृपया वह Role Profile चुनें जिसमें Members assign करने हैं।"
            : "Please select the Role Profile to which you want to assign members.",
          "bot",
        );

        data.profiles.forEach((profile) => {
          const assignedTo =
            Array.isArray(profile.assigned_to) && profile.assigned_to.length
              ? profile.assigned_to.join(", ")
              : " ";

          const assignmentLabel =
            profile.assignment_status === "Open Position"
              ? "Open Position"
              : assignedTo
                ? `Assigned To: ${assignedTo}`
                : "Not Assigned";

          addOption(
            `${profile.designation} (${profile.sangh}) | ${assignmentLabel}`,
            () => selectAssignmentProfile(profile),
          );
        });

        addOption(
          isHindi ? "दूसरा Sangh चुनें" : "Choose another Sangh",
          startPeopleAssignment,
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Assignment Role Profile loading error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi
            ? "Role Profiles लोड नहीं हो सके।"
            : "Unable to load Role Profiles."),
          "bot",
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function selectUnassignmentSangh(sangh) {
      const isHindi = selectedLanguage === "hi";

      addMessage(`Selected Sangh: ${sangh.sangh_name}`, "user");

      addMessage(
        isHindi
          ? "इस Sangh के Role Profiles लोड हो रहे हैं..."
          : "Loading Role Profiles for this Sangh...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost(
          "/api/chatbot/unassignment/profiles",
          {
            sangh_code: sangh.sangh_code,
          },
        );

        if (loading) loading.remove();

        if (!data.profiles || !data.profiles.length) {
          addMessage(
            isHindi
              ? "इस Sangh में कोई ऐसा Role Profile नहीं है जिसमें Members assigned हों।"
              : "No Role Profiles with assigned members are available in this Sangh.",
            "bot",
          );

          addOption(
            isHindi ? "दूसरा Sangh चुनें" : "Choose another Sangh",
            loadUnassignmentSanghs,
          );

          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? "कृपया वह Role Profile चुनें जिससे Members unassign करने हैं।"
            : "Please select the Role Profile from which you want to unassign members.",
          "bot",
        );

        data.profiles.forEach((profile) => {
          addOption(`${profile.designation} (${profile.sangh})`, () =>
            selectUnassignmentProfile(profile),
          );
        });

        addOption(
          isHindi ? "दूसरा Sangh चुनें" : "Choose another Sangh",
          loadUnassignmentSanghs,
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Unassignment Role Profile loading error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi
            ? "Role Profiles लोड नहीं हो सके।"
            : "Unable to load Role Profiles."),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function selectUnassignmentProfile(profile) {
      const isHindi = selectedLanguage === "hi";

      addMessage(`Selected Role Profile: ${profile.designation}`, "user");

      addMessage(
        isHindi
          ? "इस Role Profile के assigned Members लोड हो रहे हैं..."
          : "Loading assigned members for this Role Profile...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost(
          "/api/chatbot/unassignment/members",
          {
            profile_id: profile.id,
          },
        );

        if (loading) loading.remove();

        if (!data.members || !data.members.length) {
          addMessage(
            isHindi
              ? "इस Role Profile में कोई assigned Member नहीं है।"
              : "No members are currently assigned to this Role Profile.",
            "bot",
          );

          addOption(
            isHindi
              ? "दूसरा Role Profile चुनें"
              : "Choose another Role Profile",
            () =>
              selectUnassignmentSangh({
                sangh_code: profile.sangh_code,
                sangh_name: profile.sangh,
              }),
          );

          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? "Unassign करने के लिए Members चुनें।"
            : "Select the members you want to unassign.",
          "bot",
        );

        const selectedMembers = new Set();

        const memberList = document.createElement("div");
        memberList.className = "rp-chat-message bot";

        data.members.forEach((member) => {
          const label = document.createElement("label");

          label.style.display = "flex";
          label.style.alignItems = "center";
          label.style.gap = "10px";
          label.style.padding = "8px 0";
          label.style.cursor = "pointer";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = member.emp_code;

          checkbox.addEventListener("change", function () {
            if (this.checked) {
              selectedMembers.add(member.emp_code);
            } else {
              selectedMembers.delete(member.emp_code);
            }
          });

          const memberName = document.createElement("span");
          memberName.textContent = `${member.name} (${member.emp_code})`;

          label.appendChild(checkbox);
          label.appendChild(memberName);

          memberList.appendChild(label);
        });

        messages.appendChild(memberList);
        messages.scrollTop = messages.scrollHeight;

        addOption(
          isHindi
            ? "Selected Members Unassign करें"
            : "Unassign Selected Members",
          () => {
            const empCodes = [...selectedMembers];

            if (!empCodes.length) {
              addMessage(
                isHindi
                  ? "कृपया कम से कम एक Member चुनें।"
                  : "Please select at least one member.",
                "bot",
              );
              return;
            }

            addMessage(
              isHindi
                ? `${empCodes.length} Members को Unassign करने की पुष्टि करें।`
                : `Are you sure you want to unassign ${empCodes.length} member(s)?`,
              "bot",
            );

            addOption(isHindi ? "हाँ, Unassign करें" : "Yes, Unassign", () =>
              submitUnassignmentMembers(profile, empCodes),
            );

            addOption(isHindi ? "नहीं, वापस जाएँ" : "No, Go Back", () =>
              selectUnassignmentProfile(profile),
            );
          },
        );

        addOption(
          isHindi ? "दूसरा Role Profile चुनें" : "Choose another Role Profile",
          () =>
            selectUnassignmentSangh({
              sangh_code: profile.sangh_code,
              sangh_name: profile.sangh,
            }),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Unassignment member loading error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi
            ? "Assigned Members लोड नहीं हो सके।"
            : "Unable to load assigned members."),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function selectAssignmentProfile(profile) {
      const isHindi = selectedLanguage === "hi";

      addMessage(
        `${isHindi ? "Selected Role Profile:" : "Selected Role Profile:"} ${profile.designation}`,
        "user",
      );

      addMessage(
        isHindi
          ? "इस Role Profile के लिए उपलब्ध Members लोड हो रहे हैं..."
          : "Loading available members for this Role Profile...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/assignment/members", {
          profile_id: profile.id,
        });

        if (loading) loading.remove();

        if (!data.members || !data.members.length) {
          addMessage(
            isHindi
              ? "इस Sangh में कोई unassigned active Member उपलब्ध नहीं है।"
              : "No unassigned active members are available in this Sangh.",
            "bot",
          );

          addOption(
            isHindi
              ? "दूसरा Role Profile चुनें"
              : "Choose another Role Profile",
            () =>
              selectAssignmentSangh({
                sangh_code: profile.sangh_code,
                sangh_name: profile.sangh,
                program: profile.program,
              }),
          );

          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? "नीचे उपलब्ध Members दिए गए हैं।"
            : "Here are the available members.",
          "bot",
        );

        const selectedMembers = new Set();

        const memberList = document.createElement("div");
        memberList.className = "rp-chat-message bot";

        data.members.forEach((member) => {
          const label = document.createElement("label");

          label.style.display = "flex";
          label.style.alignItems = "center";
          label.style.gap = "10px";
          label.style.padding = "8px 0";
          label.style.cursor = "pointer";

          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = member.emp_code;

          checkbox.addEventListener("change", function () {
            if (this.checked) {
              selectedMembers.add(member.emp_code);
            } else {
              selectedMembers.delete(member.emp_code);
            }
          });

          const memberName = document.createElement("span");
          memberName.textContent = `${member.name} (${member.emp_code})`;

          label.appendChild(checkbox);
          label.appendChild(memberName);

          memberList.appendChild(label);
        });

        messages.appendChild(memberList);
        messages.scrollTop = messages.scrollHeight;

        addOption(
          isHindi ? "Assign Selected Members" : "Assign Selected Members",
          () => submitAssignmentMembers(profile, [...selectedMembers]),
        );

        addOption(
          isHindi ? "दूसरा Role Profile चुनें" : "Choose another Role Profile",
          () =>
            selectAssignmentSangh({
              sangh_code: profile.sangh_code,
              sangh_name: profile.sangh,
              program: profile.program,
            }),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Assignment member loading error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi ? "Members लोड नहीं हो सके।" : "Unable to load members."),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function submitAssignmentMembers(profile, empCodes) {
      const isHindi = selectedLanguage === "hi";

      if (!empCodes.length) {
        addMessage(
          isHindi
            ? "कृपया कम से कम एक Member चुनें।"
            : "Please select at least one member.",
          "bot",
        );
        return;
      }

      addMessage(
        isHindi
          ? "Selected Members को assign किया जा रहा है..."
          : "Assigning selected members...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/assignment/submit", {
          profile_id: profile.id,
          emp_codes: empCodes,
        });

        if (loading) loading.remove();

        addMessage(
          data.message ||
          (isHindi
            ? "Members सफलतापूर्वक assign कर दिए गए हैं।"
            : "Members assigned successfully."),
          "bot",
        );

        addOption(
          isHindi ? "दूसरा Sangh चुनें" : "Assign Members to Another Sangh",
          startPeopleAssignment,
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Assignment submission error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi
            ? "Members assign नहीं हो सके।"
            : "Unable to assign members."),
          "bot",
        );

        addOption(isHindi ? "फिर कोशिश करें" : "Try Again", () =>
          selectAssignmentProfile(profile),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function submitUnassignmentMembers(profile, empCodes) {
      const isHindi = selectedLanguage === "hi";

      if (!empCodes.length) {
        addMessage(
          isHindi
            ? "कृपया कम से कम एक Member चुनें।"
            : "Please select at least one member.",
          "bot",
        );
        return;
      }

      addMessage(
        isHindi
          ? "Members को Unassign किया जा रहा है..."
          : "Unassigning selected members...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/unassignment/submit", {
          profile_id: profile.id,
          emp_codes: empCodes,
        });

        if (loading) loading.remove();

        addMessage(
          data.message ||
          (isHindi
            ? "Members सफलतापूर्वक Unassign कर दिए गए हैं।"
            : "Members unassigned successfully."),
          "bot",
        );

        addOption(
          isHindi
            ? "दूसरे Role Profile से Unassign करें"
            : "Unassign from Another Role Profile",
          loadUnassignmentSanghs,
        );

        addOption(
          isHindi ? "Members Assign करें" : "Assign Members",
          startPeopleAssignment,
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("Unassignment submission error:", error);

        if (loading) loading.remove();

        addMessage(
          error.message ||
          (isHindi
            ? "Members Unassign नहीं हो सके।"
            : "Unable to unassign members."),
        );

        addOption(isHindi ? "फिर कोशिश करें" : "Try Again", () =>
          selectUnassignmentProfile(profile),
        );

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function startRoleProfileCreation() {
      if (!access.canCreate) return notAllowed();
      resetRoleProfileFlow();

      roleProfileFlow.step = "select-sangh";

      const isHindi = selectedLanguage === "hi";

      addMessage(
        isHindi
          ? "आइए नई Role Profile बनाते हैं।"
          : "Let's create a new Role Profile.",
        "bot",
      );

      addMessage(
        isHindi
          ? "उपलब्ध Sangh लोड किए जा रहे हैं..."
          : "Loading your available Sanghs...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/profile/options", {});

        if (loading) loading.remove();

        if (!data.sanghs || !data.sanghs.length) {
          addMessage(
            isHindi
              ? "आपके लिए कोई Sangh उपलब्ध नहीं है।"
              : "No Sanghs are available for your account.",
            "bot",
          );

          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          isHindi
            ? "कृपया Sangh चुनें।"
            : "Please select the Sangh for this Role Profile.",
          "bot",
        );

        data.sanghs.forEach((sangh) => {
          addOption(`${sangh.sangh_name} (${sangh.program})`, () =>
            selectRoleProfileSangh(sangh),
          );
        });

        addOption(
          translations[selectedLanguage].cancel,
          cancelRoleProfileCreation,
        );
      } catch (error) {
        if (loading) loading.remove();

        console.error("Role Profile Sangh error:", error);

        addMessage(error.message, "bot");
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function selectRoleProfileSangh(sangh, again = false) {
      roleProfileFlow.sanghCode = sangh.sangh_code;
      roleProfileFlow.sanghName = sangh.sangh_name;
      roleProfileFlow.program = String(sangh.program || "").toUpperCase();
      roleProfileFlow.update = null;

      roleProfileFlow.step = "select-designation";

      // Coming back to the list ("No, choose another") does not repeat the sangh.
      if (!again) addMessage(sangh.sangh_name, "user");

      addMessage(
        selectedLanguage === "hi"
          ? "उपलब्ध Designations लोड किए जा रहे हैं..."
          : "Loading available Designations...",
        "bot",
      );

      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/profile/options", {
          sangh_code: sangh.sangh_code,
        });

        if (loading) loading.remove();

        if (!data.designations || !data.designations.length) {
          addMessage(
            selectedLanguage === "hi"
              ? "इस Sangh में कोई Designation उपलब्ध नहीं है।"
              : "No Designations are available for this Sangh.",
            "bot",
          );

          addOption(
            selectedLanguage === "hi" ? "रद्द करें" : "Cancel",
            cancelRoleProfileCreation,
          );

          return;
        }

        addMessage(
          selectedLanguage === "hi"
            ? "कृपया Designation चुनें।"
            : "Please select a Designation.",
          "bot",
        );

        data.designations.forEach((item) => {
          const designation = item.designation;

          if (item.taken) {
            addOption(
              `🔒 ${designation} - ${item.taken.label || item.taken.status || "Already assigned"
              }`,
              () => offerProfileUpdate(sangh, item),
            );

            return;
          }

          addOption(designation, () => {
            roleProfileFlow.designationName = designation;
            roleProfileFlow.program = String(
              item.program || roleProfileFlow.program,
            ).toUpperCase();

            roleProfileFlow.step = "entry-method";

            addMessage(designation, "user");

            showRoleProfileEntryOptions();
          });
        });

        addOption(
          translations[selectedLanguage].cancel,
          cancelRoleProfileCreation,
        );
      } catch (error) {
        if (loading) loading.remove();

        console.error("Designation loading error:", error);

        addMessage(error.message, "bot");
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    // ==========================================
    // UPDATE AN EXISTING ROLE PROFILE
    // ==========================================

    /** The designation already has a role profile: offer to update it instead. */
    function offerProfileUpdate(sangh, item) {
      const isHindi = selectedLanguage === "hi";
      const status = item.taken.label || item.taken.status || "";

      addMessage(item.designation, "user");
      addMessage(
        isHindi
          ? `"${item.designation}" की Role Profile पहले से बनी हुई है (${status})। क्या आप इसे update करना चाहते हैं?`
          : `A Role Profile has already been created for "${item.designation}" (${status}). Do you want to update it?`,
        "bot",
      );

      addOption(isHindi ? "✅ हाँ, update करें" : "✅ Yes, update it", () =>
        startProfileUpdate(sangh, item),
      );
      addOption(isHindi ? "↩️ नहीं, दूसरा Designation चुनें" : "↩️ No, choose another Designation", () => {
        addMessage(isHindi ? "नहीं" : "No", "user");
        selectRoleProfileSangh(sangh, true);
      });
      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    async function startProfileUpdate(sangh, item) {
      const isHindi = selectedLanguage === "hi";

      addMessage(isHindi ? "हाँ" : "Yes", "user");
      addMessage(isHindi ? "जाँच की जा रही है..." : "Checking the Role Profile...", "bot");
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/profile/editable", {
          profile_id: item.taken.id,
        });
        if (loading) loading.remove();

        // Not this person's to change (yet): say why, and keep the way forward open.
        if (!data.canEdit) {
          addMessage(data.message, "bot");
          if (data.url) {
            addOption(isHindi ? "👁 Role Profile देखें" : "👁 Open this Role Profile", () =>
              navigateWithChatOpen(data.url),
            );
          }
          addOption(isHindi ? "↩️ दूसरा Designation चुनें" : "↩️ Choose another Designation", () =>
            selectRoleProfileSangh(sangh, true),
          );
          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        roleProfileFlow.designationName = item.designation;
        roleProfileFlow.program = String(item.program || roleProfileFlow.program).toUpperCase();
        roleProfileFlow.update = {
          id: data.id,
          designation: item.designation,
          mode: data.mode,
          url: data.url,
        };
        roleProfileFlow.step = "entry-method";

        if (data.onBehalfOf) {
          addMessage(
            isHindi
              ? `आप यह update ${data.onBehalfOf} की ओर से कर रहे हैं। यह उनकी approval प्रक्रिया से जाएगा।`
              : `You are updating this for ${data.onBehalfOf}. The update goes through their approval chain.`,
            "bot",
          );
        }

        showRoleProfileEntryOptions();
      } catch (error) {
        if (loading) loading.remove();
        addMessage(error.message || "Unable to check this Role Profile.", "bot");
        addOption(isHindi ? "↩️ दूसरा Designation चुनें" : "↩️ Choose another Designation", () =>
          selectRoleProfileSangh(sangh, true),
        );
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    function showRoleProfileEntryOptions() {
      const isHindi = selectedLanguage === "hi";

      const updating = !!roleProfileFlow.update;
      addMessage(
        updating
          ? isHindi
            ? "आप Role Profile को किस तरीके से update करना चाहते हैं? नई जानकारी मौजूदा जानकारी की जगह लेगी।"
            : "How would you like to update this Role Profile? What you enter replaces its current content."
          : isHindi
            ? "आप Role Profile किस तरीके से बनाना चाहते हैं?"
            : "How would you like to create this Role Profile?",
        "bot",
      );

      addOption("📊 Upload Excel", openRoleProfileExcelForm);

      addOption("📋 Copy Existing Role Profile", openRoleProfileCloneForm);

      addOption("✍️ Enter Manually", startManualRoleProfile);

      addOption(
        isHindi ? "❌ रद्द करें" : "❌ Cancel",
        cancelRoleProfileCreation,
      );
    }

    /**
     * The sample Excel, from the same address as the portal's "Download sample Excel" button,
     * so both always give the current format (this year's Outcomes Measurability columns and
     * Key Outcome No. included). Downloading does not leave the page.
     */
    function addSampleExcelLink() {
      const isHindi = selectedLanguage === "hi";
      if (!access.canSample) return notAllowed();
      const wrapper = document.createElement("div");
      wrapper.className = "rp-chat-message bot";
      const text = document.createElement("div");
      text.textContent = isHindi
        ? "Excel का सही फ़ॉर्मेट: सैंपल फ़ाइल डाउनलोड करें, उसमें अपनी जानकारी भरें और यहीं अपलोड करें। 'How to fill' शीट में हर कॉलम समझाया गया है।"
        : "Need the format? Download the sample, fill in your own content and upload it here. It is the complete role profile format, and its 'How to fill' sheet explains every part.";
      const link = document.createElement("a");
      link.href = "/role-profiles/import/sample?t=" + Date.now();
      link.className = "rp-chat-option rp-chat-sample-link";
      link.setAttribute("download", "Role profile - sample.xlsx");
      link.textContent = isHindi ? "⬇️ सैंपल Excel डाउनलोड करें" : "⬇️ Download sample Excel";
      link.style.display = "inline-block";
      link.style.marginTop = "8px";
      link.style.textDecoration = "none";
      wrapper.appendChild(text);
      wrapper.appendChild(link);
      messages.appendChild(wrapper);
      messages.scrollTop = messages.scrollHeight;
      placeEndChatOption();
    }

    function openRoleProfileExcelForm() {
      roleProfileFlow.step = "excel-upload";

      addSampleExcelLink();

      addMessage(
        "Please select your Role Profile Excel file (.xlsx). Maximum file size: 3 MB.",
        "bot",
      );

      const wrapper = document.createElement("div");
      wrapper.className = "rp-chat-message bot";

      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = ".xlsx";
      fileInput.style.display = "block";
      fileInput.style.marginBottom = "10px";

      const uploadButton = document.createElement("button");
      uploadButton.type = "button";
      uploadButton.className = "rp-chat-option";
      uploadButton.textContent = "Upload and Read Excel";

      uploadButton.addEventListener("click", async () => {
        const file = fileInput.files[0];

        if (!file) {
          addMessage("Please select an Excel file first.", "bot");
          return;
        }

        if (!file.name.toLowerCase().endsWith(".xlsx")) {
          addMessage("Only .xlsx files are supported.", "bot");
          return;
        }

        if (file.size > 3 * 1024 * 1024) {
          addMessage("The file must not exceed 3 MB.", "bot");
          return;
        }

        uploadButton.disabled = true;
        uploadButton.textContent = "Reading Excel...";

        const formData = new FormData();

        formData.append("sheet", file);
        formData.append("sangh_code", roleProfileFlow.sanghCode);
        formData.append("designation_name", roleProfileFlow.designationName);

        try {
          const response = await fetch("/role-profiles/import", {
            method: "POST",
            headers: {
              Accept: "application/json",
              "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
            },
            credentials: "same-origin",
            body: formData,
          });

          const data = await response.json();

          if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to read Excel file.");
          }

          loadImportedRoleProfile(data.profile);

          addMessage(
            "Excel file read successfully. The extracted data is ready for review.",
            "bot",
          );

          if (data.imported && data.imported.warnings?.length) {
            addMessage(
              "Import warnings:\n" + data.imported.warnings.join("\n"),
              "bot",
            );
          }

          reviewRoleProfile();
        } catch (error) {
          addMessage(error.message, "bot");
          uploadButton.disabled = false;
          uploadButton.textContent = "Upload and Read Excel";
        }
      });

      wrapper.appendChild(fileInput);
      wrapper.appendChild(uploadButton);
      messages.appendChild(wrapper);
      messages.scrollTop = messages.scrollHeight;
    }

    function loadImportedRoleProfile(profile) {
      roleProfileFlow.profileId = profile.id;
      roleProfileFlow.sanghCode = profile.sangh_code;
      roleProfileFlow.designationName =
        profile.designation || profile.designation_name || "";
      roleProfileFlow.mission = profile.mission || "";

      roleProfileFlow.measureFrom =
        profile.measure_from ||
        profile.measureFrom ||
        roleProfileFlow.measureFrom ||
        "";

      roleProfileFlow.outcomes = Array.isArray(profile.outcomes)
        ? profile.outcomes
          .map((item) =>
            typeof item === "string" ? item : item.outcome
          )
          .filter(Boolean)
        : [];

      const sourceAttributes = Array.isArray(profile.attributes)
        ? profile.attributes
        : [];

      // Use the same data structure as Manual Entry for both PSP and LDP.
      roleProfileFlow.technicalSkills = sourceAttributes.map((item) => ({
        name: item.attribute || "",
        weight: Number(item.attribute_weight || 0),

        attributes: (item.skills || []).map((skill) => {
          let linkedOutcomes = skill.outcome_links || [];

          if (typeof linkedOutcomes === "string") {
            linkedOutcomes = linkedOutcomes
              .split(",")
              .map((value) => value.trim())
              .filter(Boolean);
          }

          return {
            name: skill.tech_skill || "",
            weight: Number(skill.tech_weight || 0),
            outcomes: Array.isArray(linkedOutcomes)
              ? linkedOutcomes.map(String)
              : [],
          };
        }),

        measures: Array.isArray(item.measures)
          ? [
            item.measures[0] || "",
            item.measures[1] || "",
            item.measures[2] || "",
          ]
          : ["", "", ""],

        assessment: item.assessment || "",
      }));

      roleProfileFlow.currentTechnicalSkill = null;
      roleProfileFlow.currentAttribute = null;

      roleProfileFlow.step = "review";
    }


    ////open all the rp available in the system
    async function openRoleProfileCloneForm() {
      roleProfileFlow.step = "clone-selection";

      addMessage("Loading available Role Profiles...", "bot");

      const loading = messages.lastElementChild;

      try {
        const response = await fetch("/api/chatbot/profiles", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
          },
          credentials: "same-origin",
          body: JSON.stringify({ sangh_code: roleProfileFlow.sanghCode }),
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to load Role Profiles.");
        }

        if (loading) loading.remove();

        if (!data.profiles || !data.profiles.length) {
          addMessage("No existing Role Profiles are available to copy.", "bot");
          addOption(
            translations[selectedLanguage].back,
            startRoleProfileCreation,
          );
          addOption("Cancel", cancelRoleProfileCreation);
          return;
        }

        addMessage("Select the Role Profile you want to copy:", "bot");

        // Copying the profile being updated onto itself changes nothing.
        const updatingId = roleProfileFlow.update ? Number(roleProfileFlow.update.id) : null;

        data.profiles.filter((profile) => Number(profile.id) !== updatingId).forEach((profile) => {
          addOption(
            `${profile.designation} — ${profile.sangh} (${profile.status})`,
            () => loadCloneRoleProfile(profile),
          );
        });

        addOption("Cancel", cancelRoleProfileCreation);
      } catch (error) {
        if (loading) loading.remove();

        addMessage(error.message, "bot");
        addOption("Try Again", openRoleProfileCloneForm);
        addOption("Cancel", cancelRoleProfileCreation);
      }
    }

    /////load role profile data u want to clone

    async function loadCloneRoleProfile(sourceProfile) {
      addMessage(`Copying: ${sourceProfile.designation}`, "user");
      addMessage("Loading Role Profile content...", "bot");

      const loading = messages.lastElementChild;

      try {
        const response = await fetch("/api/chatbot/profile/clone", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
          },
          credentials: "same-origin",
          body: JSON.stringify({
            profile_id: sourceProfile.id,
            sangh_code: roleProfileFlow.sanghCode,
          }),
        });

        const data = await response.json();
        // Preserve destination Sangh and Designation before loading clone data
        const selectedSanghCode = roleProfileFlow.sanghCode;
        const selectedSanghName = roleProfileFlow.sanghName;
        const selectedDesignation = roleProfileFlow.designationName;

        if (!response.ok || !data.success || !data.profile) {
          throw new Error(data.message || "Unable to copy Role Profile.");
        }

        if (loading) loading.remove();

        loadImportedRoleProfile(data.profile);
        // Restore destination details
        roleProfileFlow.sanghCode = selectedSanghCode;
        roleProfileFlow.sanghName = selectedSanghName;
        roleProfileFlow.designationName = selectedDesignation;

        addMessage("Role Profile copied successfully!", "bot");

        addMessage(
          "Would you like to make changes to the copied Role Profile or copy it as it is?",
          "bot",
        );

        // Updating: the copy replaces the profile's content as it is; changes can be made
        // afterwards on its Edit page (the Create-from-copy page would start a second one).
        if (!roleProfileFlow.update) addOption("✏️ Make Changes", function () {
          addMessage("You selected Make Changes.", "user");

          const sourceProfileId = sourceProfile.id;

          if (!sourceProfileId) {
            addMessage("Unable to identify the source Role Profile.", "bot");
            return;
          }

          const designation = roleProfileFlow.designationName || "";
          const sanghCode = roleProfileFlow.sanghCode || "";

          const url =
            `/role-profiles/${sourceProfileId}/clone` +
            `?designation=${encodeURIComponent(designation)}` +
            `&sangh=${encodeURIComponent(sanghCode)}`;

          // Remember that the user is working on a cloned Role Profile
          sessionStorage.setItem("rp_created_profile", "1");
          navigateWithChatOpen(url);
        });

        // Copy As It Is
        addOption("✓ Copy As It Is", () => {
          addMessage("You selected Copy As It Is.", "user");
          reviewRoleProfile();
        });

        // Cancel
        addOption("❌ Cancel", cancelRoleProfileCreation);
      } catch (error) {
        if (loading) loading.remove();

        roleProfileFlow.step = "entry-method";

        addMessage(error.message, "bot");

        addOption("Try Again", openRoleProfileCloneForm);
        addOption("Cancel", cancelRoleProfileCreation);
      }
    }

    ///////manually enterung role profile
    function startManualRoleProfile() {
      // Reset common RP information
      roleProfileFlow.mission = "";
      roleProfileFlow.outcomes = [];

      // Reset Technical Skills → Attributes hierarchy
      roleProfileFlow.technicalSkills = [];
      roleProfileFlow.currentTechnicalSkill = null;
      roleProfileFlow.currentAttribute = null;

      // Reset PSP/PDP-specific information
      roleProfileFlow.measureFrom = "";

      addMessage(
        selectedLanguage === "hi"
          ? "आपने Manual Entry चुना है।"
          : "You selected Manual Entry.",
        "user",
      );

      roleProfileFlow.step = "mission";

      addMessage(
        selectedLanguage === "hi"
          ? "Role Profile का Mission एक या दो वाक्यों में लिखें।"
          : "Please enter the Mission of this Role Profile in one or two sentences.",
        "bot",
      );

      chatInput.focus();
    }

    function askNextOutcome() {
      const isLdp = roleProfileFlow.program === "LDP";
      const maxOutcomes = isLdp ? 5 : 3;

      if (roleProfileFlow.outcomes.length >= maxOutcomes) {
        startRoleProfileSkill();
        return;
      }

      roleProfileFlow.step = "outcome";

      addMessage(
        selectedLanguage === "hi"
          ? `Outcome ${roleProfileFlow.outcomes.length + 1} लिखें।`
          : `Enter Outcome ${roleProfileFlow.outcomes.length + 1}.`,
        "bot",
      );

      addMessage(
        selectedLanguage === "hi"
          ? "अगला Outcome जोड़ने के लिए Add Another दबाएं या DONE लिखकर आगे बढ़ें।"
          : "Type DONE when you have finished adding outcomes.",
        "bot",
      );

      addOption(
        selectedLanguage === "hi" ? "आगे बढ़ें" : "Finish Outcomes",
        finishRoleProfileOutcomes,
      );

      chatInput.focus();
    }

    function finishRoleProfileOutcomes() {
      const isLdp = roleProfileFlow.program === "LDP";

      if (isLdp && roleProfileFlow.outcomes.length < 3) {
        addMessage("LDP requires at least 3 outcomes.", "bot");
        return;
      }

      if (!roleProfileFlow.outcomes.length) {
        addMessage("Please enter at least one Outcome.", "bot");
        return;
      }

      startRoleProfileSkill();
    }


    function startRoleProfileMeasureYear() {
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth() + 1;

      // Match the Excel financial-year calculation.
      const financialYearStart =
        currentMonth < 4 ? currentYear - 1 : currentYear;

      const currentStart = financialYearStart;
      const nextStart = financialYearStart + 3;

      const periods = [
        {
          value: `${currentStart}-${currentStart + 1}`,
          label: `${currentStart}–${currentStart + 3}`,
        },
        {
          value: `${nextStart}-${nextStart + 1}`,
          label: `${nextStart}–${nextStart + 3}`,
        },
      ];

      roleProfileFlow.step = "measure-from";

      addMessage(
        "Select the 3-year Outcomes Measurability period for this entire Role Profile:",
        "bot"
      );

      periods.forEach((period) => {
        addOption(period.label, () => {
          roleProfileFlow.measureFrom = period.value;

          addMessage(
            `Selected target period: ${period.label}`,
            "user"
          );

          startRoleProfileSkill();
        });
      });
    }



    function startRoleProfileSkill() {
      if (!roleProfileFlow.measureFrom) {
        startRoleProfileMeasureYear();
        return;
      }
      const isHindi = selectedLanguage === "hi";
      const skills = roleProfileFlow.technicalSkills || [];

      if (skills.length >= 9) {
        reviewRoleProfile();
        return;
      }

      roleProfileFlow.currentTechnicalSkill = {
        name: "",
        weight: 0,
        attributes: [],
        assessment: "",
        measures: [],
      };

      roleProfileFlow.step = "skill-name";

      addMessage(
        isHindi
          ? `Technical Skill ${skills.length + 1} का नाम लिखें।`
          : `Enter Technical Skill ${skills.length + 1} of 9.`,
        "bot",
      );

      chatInput.focus();
    }

    function askSkillWeight() {
      roleProfileFlow.step = "skill-weight";

      addMessage(
        selectedLanguage === "hi"
          ? "इस Technical Skill का Weight लिखें।"
          : "Enter the weight for this Technical Skill.",
        "bot",
      );

      chatInput.focus();
    }

    function askAttributeName() {
      const skill = roleProfileFlow.currentTechnicalSkill;

      if (!skill) return;

      roleProfileFlow.step = "attribute-name";

      addMessage(
        selectedLanguage === "hi"
          ? `Attribute ${skill.attributes.length + 1} का नाम लिखें।`
          : `Enter Attribute ${skill.attributes.length + 1}.`,
        "bot",
      );

      chatInput.focus();
    }

    function askAttributeWeight() {
      roleProfileFlow.step = "attribute-weight";

      addMessage(
        selectedLanguage === "hi"
          ? "इस Attribute का Weight लिखें।"
          : "Enter the weight for this Attribute.",
        "bot",
      );

      chatInput.focus();
    }

    function addAnotherAttributeOption() {
      const skill = roleProfileFlow.currentTechnicalSkill;
      if (!skill) return;

      const isHindi = selectedLanguage === "hi";
      const isPsp = roleProfileFlow.program === "PSP";

      if (skill.attributes.length < 3) {
        addOption(
          isHindi ? "➕ दूसरा Attribute जोड़ें" : "➕ Add Another Attribute",
          askAttributeName,
        );
      }

      // PSP requires exactly 3 Attributes.
      // LDP can finish with 1, 2 or 3 Attributes.
      if (!isPsp || skill.attributes.length === 3) {
        addOption(
          isHindi
            ? "✓ Technical Skill पूरा करें"
            : "✓ Finish This Technical Skill",
          finishRoleProfileSkill,
        );
      }
    }

    function finishRoleProfileSkill() {
      const skill = roleProfileFlow.currentTechnicalSkill;

      if (!skill || !skill.attributes.length) {
        addMessage("Please add at least one Attribute.", "bot");
        return;
      }

      const isPsp = roleProfileFlow.program === "PSP";

      if (isPsp && skill.attributes.length !== 3) {
        addMessage(
          "PSP requires exactly 3 Attributes under each Technical Skill.",
          "bot",
        );
        return;
      }

      const attributeTotal = skill.attributes.reduce(
        (total, item) => total + Number(item.weight || 0),
        0,
      );

      if (attributeTotal !== Number(skill.weight)) {
        addMessage(
          `Attribute weights total ${attributeTotal}%. They must equal the Technical Skill weight of ${skill.weight}%.`,
          "bot",
        );
        return;
      }

      if (!isPsp) {
        roleProfileFlow.step = "assessment";

        addMessage(
          selectedLanguage === "hi"
            ? "इस Technical Skill के लिए Assessment Mechanism लिखें।"
            : "Enter the Assessment Mechanism for this Technical Skill.",
          "bot",
        );

        chatInput.focus();
        return;
      }

      // PSP: Collect measurable targets for all three years

      // PSP: Collect three measurable targets for the selected period.
      skill.measures = ["", "", ""];
      roleProfileFlow.currentMeasureIndex = 0;

      const startYear = Number(
        String(roleProfileFlow.measureFrom).slice(0, 4)
      );

      const targetYears = [0, 1, 2].map((offset) => {
        const year = startYear + offset;
        return `${year}-${String(year + 1).slice(-2)}`;
      });

      roleProfileFlow.targetYears = targetYears;
      roleProfileFlow.step = "measure-target";

      addMessage(
        `Enter the measurable target for ${targetYears[0]}.`,
        "bot"
      );

      chatInput.focus();
    }

    function completeRoleProfileSkill() {
      const skill = roleProfileFlow.currentTechnicalSkill;
      if (!skill) return;

      roleProfileFlow.technicalSkills.push(skill);
      roleProfileFlow.currentTechnicalSkill = null;

      const totalWeight = roleProfileFlow.technicalSkills.reduce(
        (total, item) => total + Number(item.weight || 0),
        0,
      );

      addMessage(
        `Technical Skill ${roleProfileFlow.technicalSkills.length}/9 completed.`,
        "bot",
      );

      addMessage(`Total Technical Skill Weight: ${totalWeight}/100%.`, "bot");

      if (totalWeight > 100) {
        addMessage("Technical Skill weights cannot exceed 100%.", "bot");
        return;
      }

      if (roleProfileFlow.technicalSkills.length === 9) {
        if (totalWeight !== 100) {
          addMessage(
            `All 9 Technical Skills are entered, but their weights total ${totalWeight}%. They must total 100%.`,
            "bot",
          );
          return;
        }

        reviewRoleProfile();
        return;
      }

      if (totalWeight === 100) {
        addOption(
          selectedLanguage === "hi"
            ? "प्रोफ़ाइल Review करें"
            : "Review Role Profile",
          reviewRoleProfile,
        );
        return;
      }

      addOption(
        selectedLanguage === "hi"
          ? "➕ अगली Technical Skill जोड़ें"
          : "➕ Add Another Technical Skill",
        startRoleProfileSkill,
      );
    }

    function reviewRoleProfile() {
      const isPsp = roleProfileFlow.program === "PSP";
      const skills = roleProfileFlow.technicalSkills || [];

      const totalWeight = skills.reduce(
        (total, skill) => total + Number(skill.weight || 0),
        0,
      );

      if (isPsp && skills.length !== 9) {
        addMessage("PSP requires exactly 9 Technical Skills.", "bot");
        return;
      }

      if (!skills.length || totalWeight !== 100) {
        addMessage(
          `Technical Skill weights total ${totalWeight}%. They must total 100%.`,
          "bot",
        );
        return;
      }

      for (const skill of skills) {
        const attributeTotal = skill.attributes.reduce(
          (total, attribute) => total + Number(attribute.weight || 0),
          0,
        );

        if (
          !skill.attributes.length ||
          (isPsp && skill.attributes.length !== 3) ||
          attributeTotal !== Number(skill.weight)
        ) {
          addMessage(
            `Please check "${skill.name}". Its Attribute weights must equal ${skill.weight}%.`,
            "bot",
          );
          return;
        }

        if (!isPsp && !skill.assessment) {
          addMessage(
            `Assessment Mechanism is missing for "${skill.name}".`,
            "bot",
          );
          return;
        }
      }

      roleProfileFlow.step = "review";

      const summary = [
        "ROLE PROFILE REVIEW",
        "",
        `Sangh: ${roleProfileFlow.sanghName}`,
        `Programme: ${roleProfileFlow.program}`,
        `Designation: ${roleProfileFlow.designationName}`,
        "",
        "Mission:",
        roleProfileFlow.mission,
        "",
        "Key Outcomes:",
        ...roleProfileFlow.outcomes.map(
          (item, index) => `${index + 1}. ${item}`,
        ),
        "",
        "Technical Skills and Attributes:",
      ];

      skills.forEach((skill, index) => {
        summary.push(`${index + 1}. ${skill.name} (${skill.weight}%)`);

        skill.attributes.forEach((attribute) => {
          summary.push(`   - ${attribute.name} (${attribute.weight}%)`);

          if (attribute.outcomes?.length) {
            summary.push(
              `     Linked Outcomes: ${attribute.outcomes.join(", ")}`,
            );
          }
        });

        if (isPsp && skill.measures?.length) {
          summary.push("   Measurable Targets:");
          skill.measures.forEach((measure, measureIndex) => {
            summary.push(`     Year ${measureIndex + 1}: ${measure}`);
          });
        }

        if (!isPsp && skill.assessment) {
          summary.push(`   Assessment Mechanism: ${skill.assessment}`);
        }
      });

      addMessage(summary.join("\n"), "bot");

      const update = roleProfileFlow.update;
      addMessage(
        update
          ? "Please choose how you want to save this update."
          : "Please choose how you want to save this Role Profile.",
        "bot",
      );

      if (update && update.mode === "pending") {
        // Awaiting approval: the changes are saved and it keeps its place in the queue.
        addOption("💾 Save Changes", () => saveRoleProfile("submit"));
      } else if (update && update.mode === "revision") {
        // Approved: an update goes for approval as the next version; it cannot be a draft.
        addOption("📤 Submit Update for Approval", () => saveRoleProfile("submit"));
      } else {
        addOption("💾 Save as Draft", () => saveRoleProfile("draft"));
        addOption("📤 Submit for Approval", () => saveRoleProfile("submit"));
      }
      addOption("❌ Cancel", cancelRoleProfileCreation);
    }

    async function saveRoleProfile(action) {
      if (roleProfileFlow.step !== "review") return;

      const skills = roleProfileFlow.technicalSkills || [];

      const totalWeight = skills.reduce(
        (total, skill) => total + Number(skill.weight || 0),
        0,
      );

      if (totalWeight !== 100) {
        addMessage(
          `Total weight must be 100%. Current total: ${totalWeight}%.`,
          "bot",
        );

        roleProfileFlow.step = "review";
        addOption("Back to review", reviewRoleProfile);
        return;
      }

      roleProfileFlow.step = "saving";

      addMessage(
        roleProfileFlow.update
          ? "Saving the update..."
          : action === "draft"
            ? "Saving Role Profile as Draft..."
            : "Submitting Role Profile for Approval...",
        "bot",
      );

      const loading = messages.lastElementChild;
      const isPsp = roleProfileFlow.program === "PSP";

      const payload = {
        sangh_code: roleProfileFlow.sanghCode,
        designation_name: roleProfileFlow.designationName,
        mission: roleProfileFlow.mission,
        outcomes: roleProfileFlow.outcomes,
        action: action,

        attribute: {},
        attribute_weight: {},
        tech_skill: {},
        tech_weight: {},
        tech_outcomes: {},
        measure: {},
        measure_from: roleProfileFlow.measureFrom || "",
        assessment: {},
      };

      skills.forEach((skill, index) => {
        // Parent Technical Skill
        payload.attribute[index] = skill.name;
        payload.attribute_weight[index] = String(skill.weight);

        // Child Attributes
        payload.tech_skill[index] = skill.attributes.map(
          (attribute) => attribute.name,
        );

        payload.tech_weight[index] = skill.attributes.map((attribute) =>
          String(attribute.weight),
        );

        // Child Attribute → Key Outcome links
        payload.tech_outcomes[index] = skill.attributes.map((attribute) =>
          Array.isArray(attribute.outcomes) ? attribute.outcomes.join(",") : "",
        );

        // PSP: three measurable targets per parent Technical Skill
        if (isPsp) {
          payload.measure[index] = Array.isArray(skill.measures)
            ? skill.measures
            : ["", "", ""];
        }

        // LDP: Assessment Mechanism per parent Technical Skill
        if (!isPsp && skill.assessment) {
          payload.assessment[index] = skill.assessment;
        }
      });

      try {
        const saveUrl = roleProfileFlow.update
          ? `/role-profiles/${roleProfileFlow.update.id}/update`
          : "/role-profiles/store";
        const response = await fetch(saveUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
          },
          credentials: "same-origin",
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        if (loading) loading.remove();

        if (!response.ok || !data.success) {
          roleProfileFlow.step = "review";

          addMessage(data.message || "Unable to save the Role Profile.", "bot");

          addOption("Try Again", () => saveRoleProfile(action));

          addOption("Cancel", cancelRoleProfileCreation);

          return;
        }

        addMessage(
          data.message ||
          (action === "draft"
            ? "Role Profile saved successfully as Draft."
            : "Role Profile submitted successfully for Approval."),
          "bot",
        );

        if (data.url) {
          addOption("Open Role Profile", () => {
            navigateWithChatOpen(data.url);
          });
        }

        // Remember that the user has just created a Role Profile
        sessionStorage.setItem("rp_created_profile", "1");

        resetRoleProfileFlow();
        showRoleProfileNextActions();
      } catch (error) {
        if (loading) loading.remove();

        console.error("Role Profile save error:", error);

        roleProfileFlow.step = "review";

        addMessage(
          error.message || "Unable to save Role Profile. Please try again.",
          "bot",
        );

        addOption("Try Again", () => saveRoleProfile(action));
        addOption("Cancel", cancelRoleProfileCreation);
      }
    }

    // ==========================================
    // ROLE PROFILE INPUT HANDLER
    // ==========================================

    function handleRoleProfileInput(question) {
      if (!roleProfileFlow.step) return false;

      const value = question.trim();

      if (!value) return true;

      const step = roleProfileFlow.step;

      // ==========================================
      // SAVING / REVIEW
      // ==========================================

      if (step === "saving" || step === "review") {
        addMessage("Please use the available buttons to continue.", "bot");
        return true;
      }

      // ==========================================
      // MISSION
      // ==========================================

      if (step === "mission") {
        if (value.length < 5) {
          addMessage("Please enter a valid Mission.", "bot");
          return true;
        }

        roleProfileFlow.mission = value;

        addMessage(
          selectedLanguage === "hi"
            ? "Mission सेव हो गया। अब पहला Outcome लिखें।"
            : "Mission recorded. Now enter your first Outcome.",
          "bot",
        );

        askNextOutcome();
        return true;
      }

      // ==========================================
      // OUTCOMES
      // ==========================================

      if (step === "outcome") {
        if (value.toLowerCase() === "done") {
          finishRoleProfileOutcomes();
          return true;
        }

        const maxOutcomes = roleProfileFlow.program === "LDP" ? 5 : 3;

        if (roleProfileFlow.outcomes.length >= maxOutcomes) {
          addMessage("Maximum number of Outcomes reached.", "bot");
          return true;
        }

        roleProfileFlow.outcomes.push(value);

        addMessage(
          `Outcome added (${roleProfileFlow.outcomes.length}).`,
          "bot",
        );

        askNextOutcome();
        return true;
      }

      // ==========================================
      // COMMON TECHNICAL SKILL → ATTRIBUTE FLOW
      // ==========================================

      if (step === "skill-name") {
        if (roleProfileFlow.technicalSkills.length >= 9) {
          addMessage("Maximum 9 Technical Skills are allowed.", "bot");
          return true;
        }

        if (value.length < 2) {
          addMessage("Please enter a valid Technical Skill name.", "bot");
          return true;
        }

        roleProfileFlow.currentTechnicalSkill.name = value;

        addMessage(`Technical Skill "${value}" recorded.`, "bot");

        askSkillWeight();
        return true;
      }

      if (step === "skill-weight") {
        const weight = Number(value);

        const existingWeight = roleProfileFlow.technicalSkills.reduce(
          (total, skill) => total + Number(skill.weight || 0),
          0,
        );

        const remainingWeight = 100 - existingWeight;
        const remainingSkills = 9 - roleProfileFlow.technicalSkills.length;

        const isLastSkill = remainingSkills === 1;

        if (
          !Number.isInteger(weight) ||
          weight < 1 ||
          weight > remainingWeight ||
          (isLastSkill && weight !== remainingWeight)
        ) {
          addMessage(
            isLastSkill
              ? `The ninth Technical Skill must have the remaining weight of ${remainingWeight}%.`
              : `Enter a whole-number weight between 1 and ${remainingWeight}%.`,
            "bot",
          );
          return true;
        }

        roleProfileFlow.currentTechnicalSkill.weight = weight;

        addMessage(`Technical Skill weight ${weight}% recorded.`, "bot");

        askAttributeName();
        return true;
      }

      if (step === "attribute-name") {
        const skill = roleProfileFlow.currentTechnicalSkill;

        if (!skill) {
          addMessage(
            "Technical Skill session is missing. Please restart.",
            "bot",
          );
          return true;
        }

        if (skill.attributes.length >= 3) {
          addMessage(
            "Maximum 3 Attributes are allowed per Technical Skill.",
            "bot",
          );
          return true;
        }

        if (value.length < 2) {
          addMessage("Please enter a valid Attribute name.", "bot");
          return true;
        }

        skill.attributes.push({
          name: value,
          weight: 0,
        });

        askAttributeWeight();
        return true;
      }

      if (step === "attribute-weight") {
        const skill = roleProfileFlow.currentTechnicalSkill;

        if (!skill || !skill.attributes.length) {
          addMessage(
            "Attribute information is missing. Please try again.",
            "bot",
          );
          return true;
        }

        const weight = Number(value);

        const previousTotal = skill.attributes
          .slice(0, -1)
          .reduce((total, item) => total + Number(item.weight || 0), 0);

        const remainingWeight = Number(skill.weight) - previousTotal;
        const isThirdAttribute = skill.attributes.length === 3;
        const isPsp = roleProfileFlow.program === "PSP";

        if (
          !Number.isInteger(weight) ||
          weight < 1 ||
          weight > remainingWeight ||
          (isPsp && isThirdAttribute && weight !== remainingWeight)
        ) {
          addMessage(
            isPsp && isThirdAttribute
              ? `The third Attribute must have the remaining weight of ${remainingWeight}%.`
              : `Enter a whole-number weight between 1 and ${remainingWeight}%.`,
            "bot",
          );
          return true;
        }

        skill.attributes[skill.attributes.length - 1].weight = weight;

        const newTotal = skill.attributes.reduce(
          (total, item) => total + Number(item.weight || 0),
          0,
        );

        addMessage(
          `Attribute weight recorded. Total: ${newTotal}/${skill.weight}%.`,
          "bot",
        );

        if (newTotal === Number(skill.weight)) {
          if (isPsp && skill.attributes.length !== 3) {
            addMessage(
              "PSP requires exactly 3 Attributes. Please review the Attribute weights before continuing.",
              "bot"
            );
            return true;
          }

          if (isPsp) {
            // Automatically start measurable targets after the third Attribute.
            finishRoleProfileSkill();
          } else {
            addOption(
              "✓ Finish This Technical Skill",
              finishRoleProfileSkill
            );
          }
        } else {
          addAnotherAttributeOption();
        }

        return true;
      }


      // ==========================================
      // PSP MEASURABLE TARGETS
      // ==========================================

      if (step === "measure-target") {
        const skill = roleProfileFlow.currentTechnicalSkill;

        if (!skill) {
          addMessage(
            "Technical Skill session is missing. Please restart.",
            "bot"
          );
          return true;
        }

        const index = roleProfileFlow.currentMeasureIndex || 0;

        skill.measures[index] = value;

        addMessage(
          `${roleProfileFlow.targetYears[index]} measurable target recorded.`,
          "bot"
        );

        if (index < 2) {
          roleProfileFlow.currentMeasureIndex = index + 1;

          addMessage(
            `Enter the measurable target for ${roleProfileFlow.targetYears[index + 1]}.`,
            "bot"
          );

          chatInput.focus();
          return true;
        }

        roleProfileFlow.currentMeasureIndex = 0;

        addMessage(
          "All three measurable targets recorded successfully.",
          "bot"
        );

        completeRoleProfileSkill();
        return true;
      }

      if (step === "assessment") {
        const skill = roleProfileFlow.currentTechnicalSkill;

        if (!skill) {
          addMessage(
            "Technical Skill session is missing. Please restart.",
            "bot",
          );
          return true;
        }

        if (value.length < 2) {
          addMessage("Please enter a valid Assessment Mechanism.", "bot");
          return true;
        }

        skill.assessment = value;
        completeRoleProfileSkill();
        return true;
      }

      return false;
    }

    // ==========================================
    // VIEW ROLE PROFILES: a menu — my own, my team's, and (leaders) any sangh's
    // ==========================================
    function showProfiles() {
      const isHindi = selectedLanguage === "hi";

      addMessage(viewProfilesLabel().replace(/^👁\s*/, ""), "user");
      addMessage(
        isHindi ? "आप कौन-सी Role Profiles देखना चाहेंगे?" : "Which Role Profiles would you like to view?",
        "bot",
      );

      addOption(
        access.canBrowse
          ? isHindi ? "📄 मेरी Role Profiles" : "📄 My Role Profiles"
          : isHindi ? "📄 मेरी Role Profile" : "📄 My Role Profile",
        showOwnProfiles,
      );
      addOption(
        isHindi ? "👥 मेरी टीम की Role Profiles" : "👥 My Team's Role Profiles",
        showTeamProfiles,
      );
      if (access.canPickSangh) {
        addOption(
          isHindi ? "🏢 Sangh चुनकर Role Profiles देखें (cross-functional भी)" : "🏢 Role Profiles by Sangh (cross-functional too)",
          showSanghPicker,
        );
      }
      addOption(translations[selectedLanguage].mainMenu, showCategories);
    }

    /** One button per person with a role profile in force; opens it read-only. */
    function listPeopleProfiles(people, relationLabels) {
      people.forEach((person) => {
        const tag = relationLabels && relationLabels[person.relation] ? ` (${relationLabels[person.relation]})` : "";
        addOption(
          `${person.name}${tag} | ${person.designation || person.profile.designation} | ${person.emp_code}`,
          () => navigateWithChatOpen(person.profile.url),
        );
      });
    }

    async function showTeamProfiles() {
      const isHindi = selectedLanguage === "hi";
      addMessage(isHindi ? "मेरी टीम की Role Profiles" : "My Team's Role Profiles", "user");
      addMessage(isHindi ? "आपकी टीम लोड हो रही है..." : "Loading your team...", "bot");
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/team", {});
        if (loading) loading.remove();

        if (!data.members.length) {
          addMessage(
            data.total
              ? isHindi
                ? `आपकी टीम के ${data.total} मेंबर में से किसी की Role Profile अभी लागू नहीं है।`
                : `None of the ${data.total} people in your team has a Role Profile in force yet.`
              : isHindi ? "आपकी टीम में अभी कोई दर्ज नहीं है।" : "Nobody is recorded in your team yet.",
            "bot",
          );
        } else {
          addMessage(
            isHindi
              ? `आपकी टीम के ${data.total} मेंबर में से ${data.members.length} की Role Profile लागू है। देखने के लिए किसी को चुनें (असेसमेंट स्कोर नहीं दिखते):`
              : `${data.members.length} of the ${data.total} people in your team have a Role Profile in force. Pick one to view it (assessment scores are not shown):`,
            "bot",
          );
          listPeopleProfiles(data.members, isHindi
            ? { leader: "आपके लीडर", member: "आपके अधीन", teammate: "साथी" }
            : { leader: "your leader", member: "you lead", teammate: "teammate" });
        }

        if (data.can_pick_sangh && access.canPickSangh) {
          addOption(
            isHindi ? "🏢 कोई दूसरा Sangh चुनें" : "🏢 Pick another Sangh",
            showSanghPicker,
          );
        }
        addOption(isHindi ? "← वापस" : "← Back", showProfiles);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        if (loading) loading.remove();
        console.error("Team Role Profiles error:", error);
        addMessage(error.message || "Unable to load your team.", "bot");
        addOption(isHindi ? "← वापस" : "← Back", showProfiles);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function showSanghPicker() {
      const isHindi = selectedLanguage === "hi";
      if (!access.canPickSangh) return notAllowed();

      addMessage(isHindi ? "Sangh चुनें" : "Pick a Sangh", "user");
      addMessage(isHindi ? "Sangh लोड हो रहे हैं..." : "Loading Sanghs...", "bot");
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/browse/sanghs", {});
        if (loading) loading.remove();

        if (!data.sanghs.length) {
          addMessage(isHindi ? "कोई Sangh उपलब्ध नहीं है।" : "No Sanghs are available.", "bot");
        } else {
          addMessage(
            isHindi
              ? "कोई भी Sangh चुनें — अपना या किसी दूसरे फ़ंक्शन का (cross-functional):"
              : "Pick any Sangh — your own or a cross-functional one:",
            "bot",
          );
          data.sanghs.forEach((sangh) => {
            addOption(`${sangh.sangh_name} (${sangh.program})`, () => showSanghProfiles(sangh));
          });
        }
        addOption(isHindi ? "← वापस" : "← Back", showProfiles);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        if (loading) loading.remove();
        console.error("Sangh picker error:", error);
        addMessage(error.message || "Unable to load Sanghs.", "bot");
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function showSanghProfiles(sangh) {
      const isHindi = selectedLanguage === "hi";
      addMessage(sangh.sangh_name, "user");
      addMessage(
        isHindi ? "इस Sangh की Role Profiles लोड हो रही हैं..." : "Loading the Role Profiles of this Sangh...",
        "bot",
      );
      const loading = messages.lastElementChild;

      try {
        const data = await roleProfilePost("/api/chatbot/browse/sangh", { sangh_code: sangh.sangh_code });
        if (loading) loading.remove();

        if (!data.members.length && !data.unheld.length) {
          addMessage(
            isHindi ? "इस Sangh में अभी कोई Role Profile लागू नहीं है।" : "No Role Profile is in force in this Sangh yet.",
            "bot",
          );
        } else {
          if (data.members.length) {
            addMessage(
              isHindi
                ? `${data.total} मेंबर में से ${data.members.length} की Role Profile लागू है। देखने के लिए किसी को चुनें:`
                : `${data.members.length} of ${data.total} members have a Role Profile in force. Pick one to view it:`,
              "bot",
            );
            listPeopleProfiles(data.members);
          }
          if (data.unheld.length) {
            addMessage(
              isHindi ? "लागू Role Profiles जिन्हें अभी कोई नहीं रखता:" : "Role Profiles in force that nobody holds right now:",
              "bot",
            );
            data.unheld.forEach((p) => addOption(`📄 ${p.designation}`, () => navigateWithChatOpen(p.url)));
          }
        }
        addOption(isHindi ? "← Sangh सूची पर वापस" : "← Back to Sanghs", showSanghPicker);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        if (loading) loading.remove();
        console.error("Sangh Role Profiles error:", error);
        addMessage(error.message || "Unable to load this Sangh.", "bot");
        addOption(isHindi ? "← Sangh सूची पर वापस" : "← Back to Sanghs", showSanghPicker);
        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }
    }

    async function showOwnProfiles() {
      const isHindi = selectedLanguage === "hi";

      addMessage(
        isHindi
          ? "उपलब्ध Sangh लोड किए जा रहे हैं..."
          : "Loading available Sanghs...",
        "bot",
      );

      const loading = messages.lastElementChild;

      // Common API request helper
      async function postRequest(url, payload = {}) {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-CSRF-TOKEN": getRoleProfileCsrfToken(),
          },
          credentials: "same-origin",
          body: JSON.stringify(payload),
        });

        const data = await response.json();

        return { response, data };
      }

      // Preserve the existing behaviour for non-admin users.
      async function showExistingProfiles() {
        const { response, data } = await postRequest("/api/chatbot/profiles");

        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to load Role Profiles.");
        }

        if (!data.profiles || !data.profiles.length) {
          addMessage(
            isHindi
              ? "आपके लिए कोई Role Profile उपलब्ध नहीं है।"
              : "No Role Profiles are currently available to you.",
            "bot",
          );
          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        addMessage(
          !access.canBrowse && data.profiles.length === 1
            ? isHindi ? "यह आपकी Role Profile है।" : "Here is your Role Profile."
            : isHindi ? "कृपया Role Profile चुनें।" : "Please select a Role Profile.",
          "bot",
        );

        data.profiles.forEach((profile) => {
          const assignedTo =
            Array.isArray(profile.assigned_to) && profile.assigned_to.length
              ? profile.assigned_to.join(", ")
              : "Not Assigned";

          addOption(
            `${profile.designation} | ${profile.sangh} | ${profile.status} | Assigned To: ${assignedTo}`,
            () => {
              navigateWithChatOpen(profile.url);
            },
          );
        });

        // Only those who look through many role profiles are offered another.
        if (access.canBrowse) {
          addMessage(
            isHindi
              ? "क्या आप कोई दूसरी Role Profile देखना चाहेंगे?"
              : "Would you like to view another Role Profile?",
            "bot",
          );

          addOption(
            isHindi
              ? "👁 दूसरी Role Profile देखें"
              : "👁 View Another Role Profile",
            showProfiles,
          );
        }

        addOption(translations[selectedLanguage].mainMenu, showCategories);
        addOption(
          translations[selectedLanguage].changeLanguage,
          showLanguageSelection,
        );
      }

      try {
        // First try the Admin-only Sangh selection API.
        const { response, data } = await postRequest(
          "/api/chatbot/profiles/sanghs",
        );

        if (loading) loading.remove();

        // Non-admin users retain their existing profile-list behaviour.
        if (response.status === 403) {
          await showExistingProfiles();
          return;
        }

        if (!response.ok || !data.success) {
          throw new Error(data.message || "Unable to load Sanghs.");
        }

        if (!data.sanghs || !data.sanghs.length) {
          addMessage(
            isHindi
              ? "आपके लिए कोई Sangh उपलब्ध नहीं है।"
              : "No Sanghs are available.",
            "bot",
          );
          addOption(translations[selectedLanguage].mainMenu, showCategories);
          return;
        }

        // Admin must select Sangh first.
        addMessage(
          isHindi ? "कृपया Sangh चुनें।" : "Please select a Sangh.",
          "bot",
        );

        data.sanghs.forEach((sangh) => {
          addOption(`${sangh.sangh_name} (${sangh.program})`, () =>
            selectProfileSangh(sangh),
          );
        });

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      } catch (error) {
        console.error("View profiles error:", error);

        if (loading) loading.remove();

        addMessage(error.message || "Unable to load Role Profiles.", "bot");

        addOption(translations[selectedLanguage].mainMenu, showCategories);
      }

      // Step 2: Admin selects a Sangh.

      // Step 2: Admin selects a Sangh.
      async function selectProfileSangh(sangh) {
        addMessage(sangh.sangh_name, "user");

        addMessage(
          isHindi
            ? "इस Sangh के Role Profiles लोड किए जा रहे हैं..."
            : "Loading Role Profiles for this Sangh...",
          "bot",
        );

        const profileLoading = messages.lastElementChild;

        try {
          const { response, data } = await postRequest(
            "/api/chatbot/profiles",
            { sangh_code: sangh.sangh_code },
          );

          if (profileLoading) profileLoading.remove();

          if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load Role Profiles.");
          }

          if (!data.profiles || !data.profiles.length) {
            addMessage(
              isHindi
                ? "इस Sangh में कोई Role Profile उपलब्ध नहीं है।"
                : "No Role Profiles found in this Sangh.",
              "bot",
            );

            addOption(isHindi ? "← वापस" : "← Back", showProfiles);
            addOption(translations[selectedLanguage].mainMenu, showCategories);
            return;
          }

          addMessage(
            isHindi
              ? "Role Profile और assigned Members की सूची:"
              : "Role Profiles and their assigned Members:",
            "bot",
          );

          data.profiles.forEach((profile) => {
            const assignedTo =
              Array.isArray(profile.assigned_to) && profile.assigned_to.length
                ? profile.assigned_to.join(", ")
                : "Not Assigned";

            addOption(
              `${profile.designation} | ${profile.status} | Assigned To: ${assignedTo}`,
              () => navigateWithChatOpen(profile.url),
            );
          });

          addOption(isHindi ? "← वापस" : "← Back", showProfiles);
          addOption(translations[selectedLanguage].mainMenu, showCategories);
        } catch (error) {
          if (profileLoading) profileLoading.remove();

          console.error("Sangh Role Profiles error:", error);

          addMessage(error.message || "Unable to load Role Profiles.", "bot");

          addOption(isHindi ? "← वापस" : "← Back", showProfiles);
        }
      }

      // Step 3: Find and open the selected member's assigned profile.
      async function selectProfileMember(sangh, member) {
        addMessage(member.name, "user");

        addMessage(
          isHindi
            ? "Assigned Role Profile खोजी जा रही है..."
            : "Finding assigned Role Profile...",
          "bot",
        );

        const profileLoading = messages.lastElementChild;

        try {
          const { response, data } = await postRequest(
            "/api/chatbot/profiles/member",
            {
              sangh_code: sangh.sangh_code,
              emp_code: member.emp_code,
            },
          );

          if (profileLoading) profileLoading.remove();

          if (!response.ok || !data.success) {
            addMessage(
              data.message ||
              (isHindi
                ? "इस Member को कोई Role Profile assign नहीं है।"
                : "No Role Profile is assigned to this member."),
              "bot",
            );

            addOption(
              isHindi ? "← वापस Members पर जाएं" : "← Back to Members",
              () => selectProfileSangh(sangh),
            );

            addOption(translations[selectedLanguage].mainMenu, showCategories);

            return;
          }

          if (!data.profile || !data.profile.url) {
            throw new Error("Role Profile URL was not returned.");
          }

          addMessage(
            isHindi
              ? "Role Profile मिल गई है। खोली जा रही है..."
              : "Assigned Role Profile found. Opening now...",
            "bot",
          );

          // window.location.href = data.profile.url;
          navigateWithChatOpen(data.profile.url);
        } catch (error) {
          if (profileLoading) profileLoading.remove();

          console.error("Member Role Profile error:", error);

          addMessage(error.message, "bot");

          addOption(
            isHindi ? "← वापस Members पर जाएं" : "← Back to Members",
            () => selectProfileSangh(sangh),
          );
        }
      }
    }

    function showQuestions(categoryIndex) {
      const t = translations[selectedLanguage];
      const category = knowledge[selectedLanguage][categoryIndex];

      if (!category) return;

      messages.innerHTML = "";

      addMessage(category.category, "user");
      addMessage(t.chooseQuestion, "bot");

      category.questions.forEach((item, questionIndex) => {
        addOption(item.q, function () {
          // Start actual Role Profile creation workflow
          if (categoryIndex === 0 && questionIndex === 0) {
            startRoleProfileCreation();
            return;
          }

          // Start actual Designation creation workflow
          const questionText = normalize(item.q);

          if (
            questionText.includes("new designation") ||
            questionText.includes("add a new designation") ||
            questionText.includes("नया designation") ||
            questionText.includes("designation कैसे जोड़ें")
          ) {
            startDesignationCreation();
            return;
          }

          // Show normal FAQ answer
          showAnswer(categoryIndex, questionIndex);
        });
      });

      addActionButtons(showHelpCategories);
    }

    function showAnswer(categoryIndex, questionIndex) {
      const item =
        knowledge[selectedLanguage][categoryIndex].questions[questionIndex];

      if (
        item.keywords.some((keyword) =>
          ["new designation", "add designation", "डेज़िग्नेशन"].includes(
            normalize(keyword),
          ),
        )
      ) {
        startDesignationCreation();
        return;
      }
      const t = translations[selectedLanguage];
      const category = knowledge[selectedLanguage][categoryIndex];

      messages.innerHTML = "";

      addMessage(item.q, "user");
      addMessage(item.a.join("\n\n"), "bot");
      addMessage(t.followUp, "bot");

      addActionButtons(() => showQuestions(categoryIndex));

      // Offer other questions in the same category
      category.questions.forEach((other, index) => {
        if (index !== questionIndex) {
          addOption(other.q, () => showAnswer(categoryIndex, index));
        }
      });
    }

    function normalize(value) {
      return value
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .trim();
    }

    function findLocalAnswer(question) {
      const text = normalize(question);
      const items = knowledge[selectedLanguage];
      let best = null;
      let bestScore = 0;

      items.forEach((category, categoryIndex) => {
        category.questions.forEach((item, questionIndex) => {
          const phrases = [item.q, ...item.keywords];

          let score = 0;

          phrases.forEach((phrase) => {
            const term = normalize(phrase);
            if (term && text.includes(term)) {
              score += term.includes(" ") ? 3 : 1;
            }
          });

          if (score > bestScore) {
            bestScore = score;
            best = { categoryIndex, questionIndex };
          }
        });
      });

      return bestScore > 0 ? best : null;
    }

    function handleSpecialCommands(question) {
      const q = normalize(question);

      if (
        q.includes("change language") ||
        q.includes("switch language") ||
        q.includes("भाषा बदल") ||
        q === "language"
      ) {
        showLanguageSelection();
        return true;
      }

      if (
        q === "menu" ||
        q === "main menu" ||
        q === "home" ||
        q === "मुख्य मेन्यू"
      ) {
        showCategories();
        return true;
      }

      // Not while a role profile or designation is being typed in: that text is content.
      const busy = !!roleProfileFlow.step || !!(designationFlow && designationFlow.step);

      // "sample excel", "excel format", "सैंपल" — the same sample as the portal's button.
      if (
        !busy && (
        q.includes("sample") ||
        q.includes("सैंपल") ||
        q.includes("excel format") ||
        q.includes("excel template"))
      ) {
        addSampleExcelLink();
        return true;
      }

      // "team role profile", "my team" — the team's role profiles in force.
      if (!busy && q.includes("team") && (q.includes("profile") || q.includes("प्रोफ़ाइल") || q === "my team")) {
        showTeamProfiles();
        return true;
      }

      return false;
    }

    async function searchManual(question) {
      const t = translations[selectedLanguage];

      addMessage(t.searching, "bot");

      const loading = messages.lastElementChild;

      try {
        const csrfToken = document
          .querySelector('meta[name="csrf-token"]')
          ?.getAttribute("content");

        const response = await fetch("/api/chatbot/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-CSRF-TOKEN": csrfToken,
          },
          credentials: "same-origin",
          body: JSON.stringify({
            question,
            language: selectedLanguage,
          }),
        });

        const data = await response.json();

        if (loading) loading.remove();

        if (!response.ok) {
          throw new Error(data.message || t.error);
        }

        addMessage(data.answer || t.notFound, "bot");
        addOption(t.mainMenu, showCategories);
        addOption(t.changeLanguage, showLanguageSelection);
      } catch (error) {
        console.error("Chatbot error:", error);

        if (loading) loading.remove();

        addMessage(t.error, "bot");
        addOption(t.mainMenu, showCategories);
      }
    }

    chatForm.addEventListener("submit", async function (event) {
      event.preventDefault();

      const question = chatInput.value.trim();

      if (!question || !selectedLanguage) return;

      // A comment box is open (approve / reject): what is typed belongs in it.
      if (handleApprovalInput(question)) {
        chatInput.value = "";
        return;
      }

      messages.querySelectorAll(".rp-chat-option").forEach((option) => {
        option.disabled = true;
      });

      addMessage(question, "user");
      chatInput.value = "";

      if (handleSpecialCommands(question)) return;
      if (
        access.canApprove &&
        /\b(approve|approval|approvals|reject|pending)\b|मंजूरी|स्वीकृत|अस्वीकार/.test(normalize(question)) &&
        !/\bhow\b|कैसे/.test(normalize(question))
      ) {
        showApprovals();
        return;
      }
      const profileRequest = normalize(question);

      if (
        profileRequest.includes("view profile") ||
        profileRequest.includes("view profiles") ||
        profileRequest.includes("view role profile") ||
        profileRequest.includes("show profile") ||
        profileRequest.includes("show profiles") ||
        profileRequest.includes("show role profile") ||
        profileRequest.includes("role profile dekho") ||
        profileRequest.includes("रोल प्रोफ़ाइल देखें") ||
        profileRequest.includes("प्रोफ़ाइल देखें")
      ) {
        showProfiles(true);
        return;
      }
      const request = normalize(question);

      // --------------------------------------------------
      // 1. Handle active Role Profile creation first
      // --------------------------------------------------
      if (roleProfileFlow.step) {
        const handled = handleRoleProfileInput(question);

        if (handled) return;

        addMessage(
          selectedLanguage === "hi"
            ? "Role Profile बनाने की प्रक्रिया जारी है। कृपया मांगी गई जानकारी दर्ज करें।"
            : "Your Role Profile creation is in progress. Please enter the requested information.",
          "bot",
        );

        return;
      }

      // --------------------------------------------------
      // 2. Handle active Designation creation
      // --------------------------------------------------
      if (handleDesignationInput(question)) {
        return;
      }

      // --------------------------------------------------
      // 3. Detect Role Profile creation requests
      // --------------------------------------------------
      const createRoleProfilePhrases = [
        "create role profile",
        "create a role profile",
        "new role profile",
        "make role profile",
        "create profile",
        "नई role profile",
        "नया role profile",
        "नई रोल प्रोफ़ाइल",
        "नई रोल प्रोफाइल",
        "रोल प्रोफ़ाइल बनाएं",
        "रोल प्रोफाइल बनाएं",
        "रोल प्रोफ़ाइल बनाएँ",
        "रोल प्रोफाइल बनाएं",
        "रोल प्रोफ़ाइल बनानी है",
        "रोल प्रोफाइल बनानी है",
        "रोल प्रोफ़ाइल तैयार करें",
        "रोल प्रोफाइल तैयार करें",
        "रोल प्रोफ़ाइल बनाना है",
      ];

      if (
        createRoleProfilePhrases.some((phrase) =>
          request.includes(normalize(phrase)),
        )
      ) {
        startRoleProfileCreation();
        return;
      }

      // --------------------------------------------------
      // 4. Detect Designation creation requests
      // --------------------------------------------------
      const createDesignationPhrases = [
        "create designation",
        "add designation",
        "new designation",
        "create a designation",
        "नया designation",
        "नई designation",
        "designation बनाएं",
        "designation बनाना है",
        "designation जोड़ें",
        "नया डेज़िग्नेशन",
        "नई डेज़िग्नेशन",
        "डेज़िग्नेशन बनाएं",
        "डेज़िग्नेशन बनाना है",
        "डेज़िग्नेशन जोड़ें",
        "नया पदनाम",
        "पदनाम बनाएं",
        "पदनाम जोड़ें",
      ];

      if (
        createDesignationPhrases.some((phrase) =>
          request.includes(normalize(phrase)),
        )
      ) {
        startDesignationCreation();
        return;
      }

      const localAnswer = findLocalAnswer(question);

      if (localAnswer) {
        showAnswer(localAnswer.categoryIndex, localAnswer.questionIndex);
        return;
      }

      await searchManual(question);
    });

    // Voice recognition
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;

      let isListening = false;

      micButton.addEventListener("click", function () {
        if (isListening) return;

        recognition.lang = selectedLanguage === "hi" ? "hi-IN" : "en-IN";

        try {
          isListening = true;
          recognition.start();
        } catch (error) {
          isListening = false;
          console.error("Microphone error:", error);
        }
      });

      recognition.onstart = function () {
        micButton.classList.add("recording");
      };

      recognition.onresult = function (event) {
        let transcript = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }

        chatInput.value = transcript;
      };

      recognition.onerror = function (event) {
        console.error("Speech recognition error:", event.error);

        if (event.error === "not-allowed") {
          alert("Please allow microphone access in your browser.");
        }
      };

      recognition.onend = function () {
        isListening = false;
        micButton.classList.remove("recording");
      };
    } else {
      micButton.disabled = true;
      micButton.title = "Use Chrome or Edge for voice input";
    }

    function openChat() {
      chatWindow.hidden = false;
      chatWindow.classList.add("open");

      saveChatState();

      if (!selectedLanguage && messages.children.length === 0) {
        showLanguageSelection();
      }

      chatInput.focus();
    }
    function minimizeChat() {
      chatWindow.classList.remove("open");
      chatWindow.hidden = true;

      minimizedChat.hidden = false;
    }

    function restoreChat() {
      minimizedChat.hidden = true;

      chatWindow.hidden = false;
      chatWindow.classList.add("open");
    }

    function closeChatWindow() {
      chatWindow.classList.remove("open");
      chatWindow.hidden = true;

      if (minimizedChat) {
        minimizedChat.hidden = true;
      }
    }

    minimizeButton.addEventListener("click", minimizeChat);

    restoreChatButton.addEventListener("click", restoreChat);
    toggleButton.addEventListener("click", openChat);

    // Minimize using the same behavior as the floating toggle
    chatWindow.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        minimizeChat();
      }
    });

    endButton.addEventListener("click", endChat);

    /** End the conversation: forget it, reset every flow and close the window. */
    function endChat() {
      // Clear saved chatbot conversation
      clearSavedChatState();

      selectedLanguage = null;

      designationFlow = {
        step: null,
        sanghCode: "",
        sanghName: "",
        designationName: "",
      };

      resetRoleProfileFlow();
      resetApprovalFlow();

      messages.innerHTML = "";
      chatForm.hidden = true;

      showLanguageSelection();

      saveChatState();

      closeChatWindow();
    }

    const restored = restoreChatState();

    // Only the messages' text is remembered, not their buttons: a chat saved before a
    // language was picked would come back as two questions with nothing to click.
    if (!restored || !selectedLanguage) {
      showLanguageSelection();
    } else {
      const createdProfile = sessionStorage.getItem("rp_created_profile");

      if (createdProfile === "1") {
        showRoleProfileNextActions(false);
      } else if (getCurrentProfileContext()) {
        showProfileContextOptions();
      } else {
        showRestoredQuickActions();
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeChatbot);
  } else {
    initializeChatbot();
  }
})();
