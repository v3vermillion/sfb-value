# Security

**Reporting.** If you find a vulnerability, open a GitHub issue titled "security" without the details, or email the repository
owner through their GitHub profile; you will get a reply with a private channel. Please do not post exploit details publicly
before a fix is out.

**What is public.** This repository holds code and documentation only. The deploy's credentials are GitHub Actions
secrets, never in the repository. The volunteers' username and password are not in it either: the file holds only a
salted, repeated SHA-256 of the two. Anyone can copy that hash from this public repository and try passwords against
it offline, so a short or common password is weak there: the file's password is four random words (about 48 bits,
since 2026-12-14). An administrator can choose a new username and password on the PC (only their hash is kept, in the
browser).

**What the Donation Inventory stores.** The Donation Inventory (`donation/`) keeps the price list, the donations and a
salted, repeated SHA-256 of the administrator password (and of the volunteers' sign-in, once an administrator changes
it) in the browser's own storage on the food bank's PC. It sends
nothing entered in it anywhere: once open, the page makes no network request (its code has none, and its content security
policy, `default-src 'none'`, would block one), whether it is opened from the file or from
https://sfb-value.forgetraining.workers.dev. Opened from the link, the browser fetches the page itself from Cloudflare.
The volunteers' sign-in keeps others out of the app, and the administrator password keeps volunteers out of the price
list, on a shared PC; neither is protection against someone technical (the whole app is in the one file).

**The deploy.** As written, the `donation` workflow deploys to the link only from `main`, after every check has
passed; pull requests get a dry run without credentials. The two Cloudflare secrets are repository secrets, though:
a branch pushed to this repository whose own copy of the workflow were changed could use them (pull requests from
forks never get them). Keep write access to the owner. Limiting the secrets to `main` takes a GitHub environment
(Settings → Environments, deployment branch `main`, the two secrets moved into it, the workflow's deploy job given
`environment:`), which only the owner can set up.
