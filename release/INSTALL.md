# Install ApplyZen 1.0.0 beta

## Load the extension

Build from source with `npm ci` and `npm run build`, or extract the [local release ZIP](artifacts/ApplyZen-1.0.0-chrome-web-store.zip) into a dedicated folder. To generate the ZIP from a fresh checkout, run `npm run package:release` with Node.js 24, `zip`, and `unzip` installed.

1. Open desktop Chrome and go to `chrome://extensions/`.
2. Enable **Developer mode**, click **Load unpacked**, and select the folder that directly contains `manifest.json`. For a source build, select `dist/`.
3. Open a job form and click the ApplyZen toolbar icon. Complete the [provider setup](../README.md#connect-your-own-api-key) and review your profile before using autofill.

To try a fictional application, run `npm run mock` and open the loopback URL printed in the terminal. [Chrome unpacked extension instructions](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

## Update an existing Chrome or Brave installation

Keep the same unpacked directory and extension ID. You can export profile JSON and separately download original resumes as a private backup. Close the panel, replace the extension files in the existing directory, click **Reload** on the extension's card, and refresh your application tabs. Reloading in place preserves the browser profile and original files. A separate installation can have a different extension ID and separate storage.
