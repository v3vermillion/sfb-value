# Security

**Reporting.** If you find a vulnerability, open a GitHub issue titled "security" without the details, or email the repository
owner through their GitHub profile; you will get a reply with a private channel. Please do not post exploit details publicly
before a fix is out.

**What is public.** This repository holds code and documentation only. The deploy's credentials are GitHub Actions
secrets, never in the repository. The app's password is not in it either: the file holds only a salted, repeated
SHA-256 of the username and the password together. Anyone can copy that hash from this public repository and try
passwords against it offline (the username is one word that the tests name, by the owner's decision of 2026-12-16), so
a short or common password is weak there; the owner chooses the file's password. Since version 3.4 it is the only
password in the app and is fixed in the file: nothing in the browser and no backup copy can change it.

**What the Donation Inventory stores.** The Donation Inventory (`donation/`) keeps the price list and the donations
in the browser's own storage on the food bank's PC (what earlier versions kept there for an administrator password and
a changed sign-in is removed when version 3.4 starts). It sends
nothing entered in it anywhere: once open, the page makes no network request (its code has none, and its content security
policy, `default-src 'none'`, would block one; the one picture, the food bank's logo, is carried in the file, `img-src data:`), whether it is opened from the file or from
https://sfb-value.forgetraining.workers.dev. Opened from the link, the browser fetches the page itself from Cloudflare.
The sign-in keeps others out of the app, the price list included, on a shared PC; it is not protection against
someone technical (the whole app is in the one file). After five incorrect sign-ins in a row the app asks for a
30-second wait, which slows guessing at the keyboard only.

**The deploy.** As written, the `donation` workflow deploys to the link only from `main`, after every check has
passed; pull requests get a dry run without credentials. The two Cloudflare secrets are repository secrets, though:
a branch pushed to this repository whose own copy of the workflow were changed could use them (pull requests from
forks never get them). Keep write access to the owner. Limiting the secrets to `main` takes a GitHub environment
(Settings → Environments, deployment branch `main`, the two secrets moved into it, the workflow's deploy job given
`environment:`), which only the owner can set up.
