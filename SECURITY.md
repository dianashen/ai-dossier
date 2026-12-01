# Security policy

AI Dossier reads very personal data. Please report any way it could leak that data.

## How to report

Use GitHub's private report: on this repository, open **Security → Report a vulnerability**.
Do not open a public issue for a security problem.

Include:
- what an attacker can read or change,
- the steps to reproduce it,
- the browser or Python version.

You get a first answer within 7 days.

## In scope

- Any network request that the app makes without your opt-in.
- The "Send to AI Dossier" bookmark and the page that receives the reply (see PRIVACY.md).
- Import of a crafted export or reply file that runs code or reads other files.
- The opt-in cloud extractor sending more than PRIVACY.md says.

## Out of scope

- What an AI provider stores about you. AI Dossier cannot change that.
- Attacks that need full control of your computer or your browser.
