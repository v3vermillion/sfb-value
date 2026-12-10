# Security

**Reporting.** If you find a vulnerability, open a GitHub issue titled "security" without the details, or email the repository
owner through their GitHub profile; you will get a reply with a private channel. Please do not post exploit details publicly
before a fix is out.

**What is public.** This repository holds code, rules and documentation only. Credentials live in GitHub Actions secrets,
Cloudflare Worker secrets and the owner's password manager, never in the repository; `.env.example` lists names, not values.
The `data-store` branch, part of the barcode app copy, holds crawled product listings and prices from a public retail
API, nothing personal.

**What the Donation Inventory stores.** The Donation Inventory (`donation/`) keeps the price list, the donations and a
salted, repeated SHA-256 of the administrator password in the browser's own storage on the food bank's PC. It sends
nothing entered in it anywhere: once open, the page makes no network request (its code has none, and its content security
policy, `default-src 'none'`, would block one), whether it is opened from the file or from
https://sfb-value.forgetraining.workers.dev. Opened from the link, the browser fetches the page itself from Cloudflare.
The password keeps volunteers out of the price list on a shared PC; it is not protection against someone technical.

**What the barcode app stores.** The rest of this repository is a copy of the barcode app, whose live home is
[sfb-barcode](https://github.com/v3vermillion/sfb-barcode); none of it runs here. The app keeps the price database, the volunteer's running tally and recent lookups on the phone
only. It sends nothing anywhere except, when online and enabled, a barcode to the live price check, which forwards it to
Walmart and keeps no record beyond a six-hour cache of the answer.
