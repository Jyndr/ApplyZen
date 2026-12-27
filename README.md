# ApplyZen

ApplyZen is an early-stage, open-source Chrome extension that reduces repetitive work when filling out job and internship applications. It uses your candidate profile, reviewed resume data, learned answers, and optional AI assistance to fill supported forms.

**1.0.0 beta** still needs significant improvements in field detection, contextual understanding, retrieval, AI response quality, and overall accuracy. Review every filled answer and attachment on the website before you submit.

## What you can do

- Import PDF, DOCX, or TXT resumes. Review and edit extracted details, keep the original files, and attach them where the site supports it.
- Fill recognized fields from your reviewed profile and approved answers. Edit answers on the page or copy a suggestion when a control needs manual input.
- Ask a configured AI provider to help with remaining questions. You can review drafts before they are inserted by turning off **Automatically fill AI answers**.
- Choose which answers to remember after a detected submission. View local application history, export candidate data, or delete it in Settings.

## Install from source

Use desktop Chrome, Node.js 24, and npm. In the repository, run:

```sh
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select `dist/`. Open a job application, then click ApplyZen in the toolbar. Follow first-run setup to connect a provider and add your profile. For a packaged install or an upgrade, see the [installation guide](release/INSTALL.md).

## Connect your own API key

First-run setup requires a working provider connection. Choose one provider and create a key.

- [Google Gemini API keys](https://aistudio.google.com/apikey)
- [OpenAI API keys](https://platform.openai.com/api-keys)
- [OpenRouter API keys](https://openrouter.ai/settings/keys)

In **Settings → AI Intelligence**, paste your key, find available models, and choose **Test connection and save**. Providers set their own quotas and prices. Use a billing-enabled Gemini API project for application data. You can leave application sharing off and use local autofill after setup.

## How it works

ApplyZen scans forms after you activate it. It tries to match known fields and reuse reviewed data locally before asking the configured provider for help. Control types and the available evidence determine what can be filled. You review the result and submit directly on the website.

Profile data and your API key are stored in this browser profile, without browser sync or password-based encryption. Choosing a resume can send extracted text to your configured provider. AI help on application questions requires separate page-sharing permission. Websites can read values and files as soon as they are filled. See the [privacy policy](docs/privacy-policy.html).

## Current limitations

- Form and question detection can miss nested, conditional, and multi-page fields or misread labels across application platforms.
- Resume extraction can miss details or map them to the wrong fields. Check names and structured history in **Profile**. Scanned PDFs may need a text-based copy.
- Enter or correct location details directly in **Profile**. Supported forms can reuse your saved location.
- Some radio buttons, checkboxes, dropdowns, and upload controls need manual input. Verify that the site accepted any attached file.
- Remembered answers can miss wording changes or need updating when the role or your information changes. AI drafts can misread context or invent details. Review and correct them before submitting.

Future work includes retrieval-augmented generation (RAG), better candidate knowledge retrieval, and exploring whether location suggestions can return with a clearly licensed dataset. See the [roadmap](ROADMAP.md).

## Contributing

Issues and pull requests are welcome. Try a fictional application locally with `npm run mock`. See the [contribution guide](CONTRIBUTING.md) and [testing guide](TESTING.md).

## License

ApplyZen is licensed under the [MIT License](LICENSE). Bundled libraries retain their [own licenses and notices](THIRD_PARTY.md).

## Project and support

ApplyZen is independently published by Jayendra Patel. Send privacy inquiries, support requests, or feedback to [developer.jyndr.patel@gmail.com](mailto:developer.jyndr.patel@gmail.com). See the [project repository](https://github.com/Jyndr/ApplyZen), [issue tracker](https://github.com/Jyndr/ApplyZen/issues), and [privacy policy source](docs/privacy-policy.html). See the [expected GitHub Pages policy URL](https://jyndr.github.io/ApplyZen/privacy-policy.html).
