# ApplyZen privacy policy and hosting

The complete policy is in [docs/privacy-policy.html](../docs/privacy-policy.html). It covers the behavior of the 1.0.0 beta extension. Jayendra Patel publishes ApplyZen independently. Use [developer.jyndr.patel@gmail.com](mailto:developer.jyndr.patel@gmail.com) for privacy inquiries, support, and general feedback.

## GitHub Pages publishing setup

The intended public project is [Jyndr/ApplyZen](https://github.com/Jyndr/ApplyZen). The current checkout's `origin` is `https://github.com/Jyndr/Project.git`. Confirm the destination and use an approved push to `Jyndr/ApplyZen` after the history review and publisher confirmation. See the [historical fixture review](HISTORICAL-FIXTURE-REVIEW.md).

1. In the intended repository, open **Settings → Pages**.
2. Under **Build and deployment**, select **Deploy from a branch**. Set the branch to `main` and the folder to `/docs`, then save. The static HTML and `.nojekyll` file require no build workflow. The `/docs` directory is the site source, including any other files in that directory. [GitHub Pages source instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. After deployment, verify that [https://jyndr.github.io/ApplyZen/privacy-policy.html](https://jyndr.github.io/ApplyZen/privacy-policy.html) returns the current policy over HTTPS and can be opened without signing in. Enter that verified URL in Chrome Web Store **Privacy practices**.

The local page can be opened directly from the checkout. The project site and policy destination above are the publisher’s intended public URLs.
