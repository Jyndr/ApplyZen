// Lucide-style consistent outline icons (24x24, stroke 2)
const ICON_USER = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></svg>`;
export const ICON_MAXIMIZE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
export const ICON_MINIMIZE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
export const ICON_RESTORE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
export const ICON_COLLAPSE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path d="m8 9 3 3-3 3"/></svg>`;

export const workspaceMarkup = `
<header class="app-header compact-header">
  <div class="brand">
    <img class="brand-mark" src="icons/applyzen-64.png" width="32" height="32" alt="" />
    <span class="brand-name">ApplyZen</span>
  </div>
  <div class="header-actions" role="toolbar" aria-label="ApplyZen controls">
    <button id="open-profile-btn" class="icon-btn" type="button" title="Profile" aria-label="Profile">${ICON_USER}</button>
    <button id="nav-settings" title="Settings" aria-label="Settings" class="icon-btn" type="button"><svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="m10 2 4 0 1 3 3 1 3 0 1 4-2 2 2 2-1 4-3 0-3 1-1 3h-4l-1-3-3-1H3l-1-4 2-2-2-2 1-4h3l3-1z"/><circle cx="12" cy="12" r="3.5"/></svg></button>
    <button id="collapse-panel-btn" class="icon-btn" type="button" aria-expanded="true" title="Minimize workspace" aria-label="Minimize workspace">${ICON_MINIMIZE}</button>
    <button id="open-full-view" class="icon-btn" type="button" aria-label="Open full window" title="Open full window">${ICON_MAXIMIZE}</button>
  </div>
</header>
<section id="minimized-bar" class="minimized-bar" aria-label="Minimized ApplyZen summary" hidden>
  <div class="minimized-bar-main">
    <div class="minimized-bar-top">
      <span id="minimized-status-pill" class="pill-muted">Ready</span>
      <span id="minimized-meta" class="minimized-meta"></span>
    </div>
    <p id="minimized-title" class="minimized-title">ApplyZen</p>
    <p id="minimized-subtitle" class="minimized-subtitle">No active application</p>
    <div id="minimized-progress" class="ui-progress minimized-progress" role="progressbar" aria-label="Application completion" aria-valuenow="0" hidden>
      <div id="minimized-progress-fill" class="ui-progress-fill" style="width:0%"></div>
    </div>
  </div>
  <div class="minimized-bar-actions">
    <button id="minimized-scan-btn" class="btn-secondary btn-sm" type="button" hidden>Scan tab</button>
    <button id="minimized-expand-btn" class="btn-sm" type="button">Restore</button>
  </div>
  <p id="minimized-note" class="minimized-note">Browser side-panel width is controlled by the browser.</p>
</section>
<nav id="workspace-nav" class="subtabs workspace-nav" aria-label="ApplyZen sections">
  <button id="back-to-app-btn" title="Back to application" type="button">Assistant</button>
  <button id="nav-profile" type="button">Profile</button>
  <button id="nav-resumes" type="button">Resumes</button>
  <button id="nav-history" type="button">History</button>
</nav>
<nav id="setup-progress" aria-label="Setup progress" hidden>
  <ol><li>AI setup</li><li>Resume</li><li>Extraction</li><li>Profile</li><li>Ready</li></ol>
</nav>
<section id="ready-section" class="card" hidden><h2>Ready to apply</h2><p>Your reviewed profile is saved in this browser.</p><button id="start-assistant">Open application assistant</button></section>
<p id="status" role="status"></p>
<nav id="profile-subnav" class="subtabs" aria-label="Profile sections" hidden>
  <button id="profile-details-step" type="button">Details</button>
  <button id="preferences-step" type="button">Preferences</button>
  <button id="upload-step" type="button">Resumes</button>
  <button id="knowledge-step" type="button">Knowledge</button>
</nav>
<section id="upload-section" class="card upload-card" hidden>
  <h1>Start with your resume</h1>
  <p class="upload-subtitle">Choose a resume to review. Its original file stays in this browser.</p>
  <p id="resume-sharing" class="helper-text"></p>
  <div class="dropzone" id="dropzone">
    <div class="dropzone-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
    </div>
    <span class="dropzone-title">Drop your resume here or click to browse</span>
    <span class="dropzone-hint">Originals stay safely in this browser for future uploads</span>
    <div class="format-pills"><span>PDF</span><span>DOCX</span><span>TXT</span><span>≤ 10 MB</span></div>
    <input id="document" aria-label="Import document" type="file" accept=".pdf,.docx,.txt">
  </div>
  <div class="upload-skip">
    <button id="skip-resume" class="btn-ghost" type="button">Continue without resume</button>
  </div>
  <div id="processing" hidden>
    <h3 aria-live="polite" id="resume-stage"></h3>
    <progress aria-label="Processing resume" max="100" value="0"></progress>
    <p>Approximate processing milestones · <span id="resume-elapsed"></span></p>
    <button id="cancel-extraction" type="button" class="btn-secondary btn-sm">Cancel extraction</button>
  </div>
  <p class="privacy-line">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
    <span>Initial extraction is local. Candidate data and your saved AI key stay in local browser storage without password-based encryption.</span>
  </p>
  <div id="documents"></div>
</section>
<section id="profile-section" class="card" hidden>
  <div class="section-head">
    <h2>Quick profile review</h2>
    <p>Check your contact details and finish. Everything else can wait.</p>
  </div>
  <div id="review"></div>
  <form id="profile" class="profile-form"></form>
</section>
<section id="preferences-section" class="card" hidden>
  <div class="section-head">
    <h2>Job preferences</h2>
    <p>Optional — choose what matters to you or continue without preferences.</p>
  </div>
  <form id="preferences"></form>
  <div class="actions-row actions-row-start">
    <button id="skip-preferences" class="btn-ghost btn-sm" type="button">Continue to additional knowledge</button>
  </div>
</section>
<section id="knowledge-section" class="card" hidden>
  <div class="section-head">
    <h2>Additional knowledge</h2>
    <p>Notes and structured project reports reused across applications.</p>
  </div>
  <div class="field-stack">
    <div id="repository-suggestions"></div>
    <label>Previous application answers and additional notes<textarea id="additional-notes"></textarea></label>
    <div class="actions-row actions-row-start"><button id="save-notes" class="btn-secondary btn-sm" type="button">Save additional notes</button></div>
    <hr style="border:0;border-top:1px solid var(--border);margin:6px 0">
    <p class="helper-text">Explain your own work, or generate a prompt for an external chatbot. Copying it shares only the information you choose; review the chatbot’s privacy policy.</p>
    <label>Repository URL<input id="repository" type="url" placeholder="https://github.com/you/project"></label>
    <label>Candidate context<textarea id="context"></textarea></label>
    <div class="actions-row actions-row-start">
      <button id="prompt" class="btn-secondary btn-sm" type="button">Generate prompt</button>
      <button id="copy" class="btn-ghost btn-sm" type="button">Copy prompt</button>
    </div>
    <label>External analysis prompt<textarea id="prompt-output" readonly></textarea></label>
    <hr style="border:0;border-top:1px solid var(--border);margin:6px 0">
    <p class="helper-text">Paste a structured report, or edit the template for manual entry. Sources should identify files supporting each claim. Approval attests to your review, not independent verification.</p>
    <label>Project report JSON<textarea id="report" rows="12"></textarea></label>
    <label>Report origin<select id="report-origin"><option value="user-provided">Written by me</option><option value="ai-generated-and-user-approved">AI-generated, reviewed by me</option></select></label>
    <div class="actions-row actions-row-start"><button id="approve-project" type="button">Validate and approve project</button></div>
    <div id="projects"></div>
  </div>
</section>
<section id="detect-section" class="card af-card app-workspace" hidden>
  <button type="button" id="review-imports" hidden>Review imported profile details</button>
  <div id="scanner-root"></div>
</section>
<section id="settings-section" class="card" hidden>
  <h2 id="settings-title">AI Intelligence &amp; Settings</h2>
  <div class="settings-body">
    <div class="settings-column">
    <section id="ai-configuration" class="setting-group">
      <h3>AI Intelligence</h3>
      <p class="helper-text">Use your own API key. ApplyZen does not charge for requests. Your provider may charge for usage.</p>
      <p id="ai-connection-status" role="status">Checking saved configuration…</p>
      <div id="provider-choices" role="group" aria-label="Choose an AI provider">
        <strong>Provider</strong>
        <button type="button" class="btn-secondary" aria-label="Google Gemini" data-provider="gemini">Google Gemini<small>Free tier &amp; paid</small></button>
        <button type="button" class="btn-secondary" aria-label="OpenAI" data-provider="openai">OpenAI<small>Paid API (no free tier)</small></button>
        <button type="button" class="btn-secondary" aria-label="OpenRouter" data-provider="openrouter">OpenRouter<small>Free &amp; paid models</small></button>
      </div>
      <label id="provider-picker">Provider<select id="ai-provider"><option value="">Select provider</option><option value="gemini">Google Gemini</option><option value="openai">OpenAI</option><option value="openrouter">OpenRouter</option></select></label>
      <div id="key-guide" hidden><a id="key-link" target="_blank" rel="noopener noreferrer">Don't have an API key? Get one here ↗</a><p id="key-hint" class="helper-text"></p></div>
      <div id="ai-masked-row" class="ai-masked-row" hidden>
        <span id="ai-masked-key" class="helper-text"></span>
        <button id="ai-replace-key-btn" type="button" class="btn-ghost btn-sm">Change / replace API key</button>
      </div>
      <label id="ai-key-field">Provider API key<input id="ai-api-key" type="password" autocomplete="off" spellcheck="false" placeholder="Enter or replace key"></label>
      <button id="ai-validate" type="button" class="btn-secondary btn-sm">Find available models</button>
      <label>Model<select id="ai-model"><option value="">Test the connection first</option></select></label>
      <p class="helper-text">Free-tier models are recommended first when available and may have usage limits. Paid models remain optional.</p>
      <button id="more-models" class="btn-ghost btn-sm" type="button" aria-expanded="false" hidden>Show all available models</button>
      <p id="storage-hint">Your API key is saved on this browser. You only need to enter it once.</p>
      <details class="security-details">
        <summary>Security and data sharing</summary>
        <p>Your profile and saved API key stay in this browser profile only (not synced to other devices and not password-encrypted). Access is restricted to trusted extension contexts, and keys are never exposed to webpages, logs, or exported files.</p>
        <p id="ai-provider-disclosure" class="helper-text"></p>
      </details>
      <label id="secret-field" hidden>Previous password (one-time migration)<input id="ai-unlock-secret" type="password" autocomplete="off" spellcheck="false" placeholder="Enter your previous password once"><small>Only needed once to keep an older saved key ready automatically. If you forgot it, replace the key instead.</small></label>
    <label id="ai-consent-wrap" class="ai-consent-inline">
        <input id="ai-consent-confirm" type="checkbox">
        <span id="ai-consent-label">I understand detected questions, options, job context, and relevant candidate evidence will be sent to the selected provider.</span>
      </label>
      <p id="ai-consent-status" class="helper-text" hidden></p>
      <div class="actions-row"><button id="ai-unlock" type="button" hidden>Unlock once &amp; save</button><button id="ai-save" type="button">Test connection and save</button><button id="ai-remove" type="button" hidden class="btn-ghost danger-text btn-sm">Remove API key</button></div>
      <p class="helper-text">Saving tests the model. Your provider may charge for this request.</p>
      <button id="setup-continue" type="button" hidden disabled>Continue to resume upload</button>
      <p id="security-status" aria-live="polite" hidden></p>
    </section>
    </div>
    <div class="settings-column">
    <section class="setting-group">
      <h3>Resume intelligence</h3>
      <p id="knowledge-index-status">Checking local candidate knowledge…</p>
    </section>
    <details id="usage-panel" class="setting-group">
      <summary>Local usage and performance</summary>
      <p id="usage-summary"></p>
      <p>Includes resume interpretation and application requests. Token counts come from provider responses. Local counts use each page’s highest observed count of ready answers.</p>
    </details>
    <section class="setting-group permissions">
      <h3>Browser permissions</h3>
      <p>ApplyZen uses the side panel and local storage. The toolbar grants temporary access to scan the selected tab.</p>
      <div class="permission-row"><span id="site-name">Application tab</span><strong id="site-access">Checking…</strong></div>
      <button id="site-request" class="btn-secondary btn-sm" hidden>Grant access to this site</button>
      <div class="permission-row" id="provider-row" hidden><span>Provider network</span><strong id="provider-access"></strong></div>
      <p id="access-hint"></p>
    </section>
    <section class="setting-group ai-limits">
      <h3>Application assistance</h3>
      <label class="settings-toggle"><input type="checkbox" id="setting-auto-ai">Automatically fill AI answers</label>
      <label>Max AI batches per application<input id="setting-ai-max-requests" type="number" min="1" max="100" step="1" value="10"></label>
    </section>
    ${import.meta.env.MODE === 'diagnostics' ? `<details id="advanced-diagnostics-wrap" class="setting-group developer">
      <summary>Advanced diagnostics</summary>
      <label class="settings-toggle"><input id="setting-devmode" type="checkbox"><span>Developer mode</span></label>
      <p>Show sanitized diagnostic metadata, request counts, and internal quality-control notes inside the assistant.</p>
      <p id="request-count" hidden></p>
    </details>` : ''}
    <details id="advanced-memory-wrap" class="setting-group">
      <summary>Saved answer memory</summary>
      <div id="advanced-memory-list"></div>
    </details>
    </div>
  </div>
</section>
<section id="history-section" class="card" hidden>
  <h2>Application History</h2>
  <p class="helper-text">Application steps and confirmed submissions are stored in this browser.</p>
  <div id="application-session-list"></div>
  <div id="advanced-history-list"></div>
</section>
<details id="data-tools">
  <summary>Data & privacy</summary>
  <p id="storage-info" class="helper-text"></p>
  <div class="actions-row">
    <button id="export" class="btn-secondary btn-sm" type="button">Export profile JSON</button>
    <button id="delete" class="danger btn-sm" type="button">Delete all data</button>
  </div>
</details>`;
