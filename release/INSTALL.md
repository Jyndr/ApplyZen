# Install ApplyZen 0.4.0 in Chrome

Use the [ApplyZen release ZIP](ApplyZen-0.4.0-chrome-web-store.zip) and a current desktop version of Google Chrome. The release was checked in Chrome 159.0.8154.113 on macOS.

## Load the unpacked release

1. Extract `ApplyZen-0.4.0-chrome-web-store.zip` into a dedicated folder. On macOS, double-click the ZIP in Finder. In the extracted folder, confirm that `manifest.json`, `index.html`, `background.js`, and `content.js` are directly inside it.
2. In Google Chrome, enter `chrome://extensions/` in the address bar.
3. Turn on **Developer mode** in the upper-right corner. Click **Load unpacked**.
4. Choose the extracted folder that directly contains `manifest.json`, then click **Select**. Confirm the **ApplyZen** card shows version **0.4.0** and is enabled.
5. Open Chrome’s **Extensions** menu and pin **ApplyZen** if desired. Open an application or a local practice form, then click **ApplyZen** in the toolbar. Use **Start Scan** if the panel asks for it.

The unpacked extension reads its files from that folder. Keep it in place. For a local rebuild in the same folder, click **Reload** on the extension card and refresh any open application tabs. Any Chrome Web Store installation will have its own extension identity and browser-local data. Export profile data and download original résumés in the unpacked installation if you need copies. [Chrome’s unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

## Configure optional AI assistance

1. Open **Settings → AI Intelligence** in ApplyZen and choose **Google Gemini**, **OpenAI**, or **OpenRouter**.
2. Enter your provider key in the **Provider API key** field. Click **Test connection & load models** and approve access to the selected provider’s origin when offered.
3. Select a listed model. Choose **This browser session** or **Future sessions, encrypted**. For the encrypted option, enter a separate unlock secret of at least 12 characters.
4. Read and accept the provider data-sharing disclosure, then click **Save configuration**. The selected model must pass a structured-output check. The provider can charge quota for this check and subsequent generation.
5. After restarting Chrome, re-enter a session-only key or use **Unlock saved key** for the encrypted configuration. Use **Remove API key** to clear the active key and any saved encrypted copy.

For a manual smoke check, use fictional profile details and a synthetic résumé on the repository’s local practice form. Run `npm ci` and then `npm run mock` from the source checkout if the practice server is needed. Open the loopback address Vite prints, activate ApplyZen, and verify the form values in Chrome. The unpacked extension itself is ready to load from the ZIP. [Practice form instructions](../README.md#try-it-on-the-practice-form)

## Upload for manual review

In the signed-in **Chrome Web Store Developer Dashboard**, choose **Add new item** and upload the original `ApplyZen-0.4.0-chrome-web-store.zip`. Complete the listing, privacy practices, and reviewer instructions before requesting review. Use the ZIP for the dashboard and the extracted folder for local testing. [Release checklist](RELEASE-CHECKLIST.md) · [Chrome Web Store publishing instructions](https://developer.chrome.com/docs/webstore/publish)
