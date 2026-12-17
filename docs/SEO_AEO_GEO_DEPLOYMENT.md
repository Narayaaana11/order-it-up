# Order It Up search visibility setup

## Repository variables required after merge
Set these under GitHub Settings → Secrets and variables → Actions → Variables:
- LANDING_PUBLIC_URL: use https://orderitup.pages.dev unless the custom domain is verified and deliberately adopted.
- GOOGLE_SITE_VERIFICATION: Google Search Console HTML meta verification token.
- BING_SITE_VERIFICATION: Bing Webmaster Tools msvalidate token.
- INDEXNOW_KEY: unique 8–128 character alphanumeric/hyphen key. The deployment can publish the public verification file and notify IndexNow after deploy.

## Search engines
Verify the canonical host in Google Search Console and Bing Webmaster Tools, submit its sitemap, and inspect the homepage, product pages and guides. Monitor indexing, canonical selection, impressions, clicks and crawl errors. Submission is not an indexing or ranking guarantee.

## AI answer engines
OAI-SearchBot is used for ChatGPT search discovery; GPTBot is a separate crawler with a different purpose. Public marketing content should be crawlable, while private dashboard, pilot invitation and redirect routes should remain excluded. llms.txt and llms-full.txt are supplementary context hints, not universal indexing standards.

Never expose authenticated customer data, tenant dashboards, tokens, API responses or private pilot invitations to crawlers.

## GEO and local visibility
Order It Up is software for restaurant operators in India. Use India as its intended market and INR pricing, but do not create fake branches, addresses, phone numbers, service areas or city pages. Google Business Profile requires eligible businesses to make in-person contact with customers during stated hours; online-only brands are ineligible.

Create city or state pages only where real service coverage, support, onboarding and unique local information exist. Avoid doorway pages.

## Helpful content
Keep product pages original and fact-checked. Add real product screenshots, tested hardware model/firmware tables, implementation notes, author/editor identity and references when making factual claims. Avoid keyword stuffing, fake reviews, invented customer counts, copied competitor text and claims that the product is fully launched.

## Advertising and analytics
SEO does not buy organic rankings. Paid ads need platform accounts, billing, targeting, conversion tracking, creative review and budget approval. Track request-access submissions, qualified pilot requests, demos and onboarding as separate events. Never send passwords, invitation tokens or customer data to analytics.
