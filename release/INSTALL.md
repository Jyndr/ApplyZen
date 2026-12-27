# Install ApplyZen 1.0.0 in Chrome

Use the [ApplyZen release ZIP](ApplyZen-1.0.0-chrome-web-store.zip) and a current desktop version of Google Chrome.

## Load the unpacked release

1. Extract `ApplyZen-1.0.0-chrome-web-store.zip` into a dedicated folder. On macOS, double-click the ZIP in Finder. In the extracted folder, confirm that `manifest.json`, `index.html`, `background.js`, and `content.js` are directly inside it.
2. In Google Chrome, enter `chrome://extensions/` in the address bar.
3. Turn on **Developer mode** in the upper-right corner. Click **Load unpacked**.
4. Choose the extracted folder that directly contains `manifest.json`, then click **Select**. Confirm the **ApplyZen** card shows version **1.0.0** and is enabled.
5. Open Chrome’s **Extensions** menu and pin **ApplyZen** if desired. Open an application or a local practice form, then click **ApplyZen** in the toolbar. Use **Start Scan** if the panel asks for it.

The unpacked extension reads its files from that folder. Keep it in place. For a local rebuild in the same folder, click **Reload** on the extension card and refresh any open application tabs. Any Chrome Web Store installation will have its own extension identity and browser-local data. Export profile data and download original résumés in the unpacked installation if you need copies. [Chrome’s unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

## Update an existing Chrome or Brave installation

Keep the existing unpacked folder and extension ID. Download a private backup of the JSON and originals if desired. The JSON excludes API credentials. Close any ApplyZen panel, replace the extension files inside the same folder with the new ZIP contents and click **Reload** on its card at `brave://extensions` or `chrome://extensions`. If the installed folder is this checkout’s `dist/`, the new build is already there. Refresh any open application tabs. Do not uninstall, clear site data or load a second copy.

Open **Profile → Review and confirm details**. Check the selected values and originals, leave unwanted facts unchecked, then choose **Confirm and continue**. If information is missing, expand the saved document under **Resumes** and choose **Review saved extraction**. This uses the saved document and local cache. **Retry extraction** can contact the configured provider. A separate Web Store installation may have a different ID and storage.

## Configure the required first-run provider

1. Open first-run setup or **Settings → AI Intelligence** in ApplyZen and choose **Google Gemini**, **OpenAI**, or **OpenRouter**.
2. Use the direct key link to create or manage an API key:
   - Google Gemini: <https://aistudio.google.com/apikey>
   - OpenAI (API billing is separate from ChatGPT): <https://platform.openai.com/api-keys>
   - OpenRouter: <https://openrouter.ai/settings/keys>
3. Paste your key in **Provider API key**, click **Find available models**, and approve access to the selected provider origin when offered.
4. Select a model (free-tier models are recommended and preselected by default when available on Gemini and OpenRouter, with usage limits noted; OpenAI has no ongoing free API tier and is labeled **Paid API**; paid models stay available under **Show all available models**).
5. Read the disclosure, choose whether to enable application sharing and click **Test connection and save**. Saving tests the model with a small request that may count toward your provider quota or billing. ApplyZen does not charge for requests.
6. Your API key is saved on this browser profile so you only enter it once—it stays ready across browser and computer restarts. Older password-encrypted keys prompt one final unlock to migrate. Use **Change / replace API key** or **Remove API key** at any time. Use **Settings → Automatically fill AI answers** (on by default) to control whether validated low-risk answers fill automatically or wait for manual approval.

For a manual smoke check, use fictional profile details and a synthetic résumé on the repository’s local practice form. Run `npm ci` and then `npm run mock` from the source checkout if the practice server is needed. Open the loopback address Vite prints, activate ApplyZen, and verify the form values in Chrome. The unpacked extension itself is ready to load from the ZIP. [Practice form instructions](../README.md#try-it-on-the-practice-form)

## Upload for manual review

In the signed-in **Chrome Web Store Developer Dashboard**, choose **Add new item** and upload the original `ApplyZen-1.0.0-chrome-web-store.zip`. Complete the listing, privacy practices, and reviewer instructions before requesting review. Use the ZIP for the dashboard and the extracted folder for local testing. [Release checklist](RELEASE-CHECKLIST.md) · [Chrome Web Store publishing instructions](https://developer.chrome.com/docs/webstore/publish)
