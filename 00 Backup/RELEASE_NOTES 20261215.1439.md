# Release Notes

## Version 1.1.1 (2026-12-15)

### Summary
Removed the X (formerly Twitter) link from the social media list in the sidebar.

### Changes
- **index.html**: Removed the X link. LinkedIn, GitHub, Facebook and Email stay.
- **Backup**: The previous page is kept as `00 Backup/index 20261215.1429.html`.
- **Tests**: Added `tests/test_social_links.py` (Python standard library only). It reads the real page and checks that no X / Twitter link is left and that the other four links are still there, plus edge cases and error handling.

## Version 1.1.0 (2026-11-04)

### Summary
This release implements repository security protection by establishing a comprehensive Git Ignore rule set to prevent unintentional leakage of sensitive credentials, private keys, environment files, and system clutter. It also adds a rigorous, zero-dependency unit test suite to continuously verify security exclusion rules.

### Features Added
- **Security Git Ignore Configuration**: Added a comprehensive `.gitignore` ([`.gitignore`](file:///D:/GitHub/hello-world/.gitignore)) covering:
  - Environment and secret configuration files (`.env`, `.env.*`, `secrets*`, `credentials*`)
  - Cryptographic private keys and certificates (`*.key`, `*.pem`, `*.pfx`, `id_rsa*`, `id_ed25519*`)
  - Authentication tokens and cloud credential directories (`*.token`, `*.jwt`, `.aws/`, `.gcloud/`, `.azure/`)
  - Operating system clutter (Microsoft Windows `Thumbs.db`, `desktop.ini`, Apple macOS `.DS_Store`)
  - Integrated Development Environment (IDE) files (`.vscode/`, `.idea/`, swap files)
  - Diagnostic logs, process crash dumps, and temporary backup files (`*.log`, `*.dmp`, `*.bak`, `*.tmp`)
  - Dependency caches and build directories (`node_modules/`, `dist/`, `build/`, `.sass-cache/`)
  - Database stores and dump exports (`*.sqlite`, `*.db`, `*.sql`)
- **Automated Security Unit Tests**: Implemented an automated test suite in pure Python 3 standard library ([`tests/test_gitignore_security.py`](file:///D:/GitHub/hello-world/tests/test_gitignore_security.py)) with zero external dependencies, validating real Git ignore logic across insecure patterns, edge cases, negative tests for public assets, and error handling.
- **Repository Document Review**: Completed a thorough security audit of all repository documents, including [`README.md`](file:///D:/GitHub/hello-world/README.md), [`README.txt`](file:///D:/GitHub/hello-world/README.txt), [`LICENSE`](file:///D:/GitHub/hello-world/LICENSE), [`LICENSE.txt`](file:///D:/GitHub/hello-world/LICENSE.txt), [`00 Backup/`](file:///D:/GitHub/hello-world/00%20Backup), and GitHub workflow definitions.
