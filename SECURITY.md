# Security

**Reporting.** If you find a vulnerability, open a GitHub issue titled "security" without the details, or email the repository
owner through their GitHub profile; you will get a reply with a private channel. Please do not post exploit details publicly
before a fix is out.

**What is public.** This repository holds code and documentation only. The deploy's credentials are GitHub Actions
secrets, never in the repository. The `data-store` branch, copied with the barcode app in October 2026, holds product
listings and prices from a public retail API, nothing personal.

**What the Donation Inventory stores.** The Donation Inventory (`donation/`) keeps the price list, the donations and a
salted, repeated SHA-256 of the administrator password in the browser's own storage on the food bank's PC. It sends
nothing entered in it anywhere: once open, the page makes no network request (its code has none, and its content security
policy, `default-src 'none'`, would block one), whether it is opened from the file or from
https://sfb-value.forgetraining.workers.dev. Opened from the link, the browser fetches the page itself from Cloudflare.
The password keeps volunteers out of the price list on a shared PC; it is not protection against someone technical.

**The deploy.** The `donation` workflow deploys to the link only from `main`, after every check has passed; pull requests
get a dry run without credentials.
