# Security Policy

## Scope & Local Web Workbench Architecture

`buddhist-sanskrit-toolkit` runs entirely offline with zero third-party runtime dependencies:

- The local web workbench (`bst web`) binds by default only to `127.0.0.1`, validates `Host` and `Origin` headers against loopback addresses to mitigate DNS-rebinding and cross-origin drive-by requests, enforces a 1 MiB request payload ceiling, and strips illegal XML 1.0 control characters prior to OpenXML `.docx` generation.
- Do not expose `bst web` directly to untrusted public networks.

## Reporting a Vulnerability

Please report security issues via GitHub Security Advisories or by opening an issue on the [GitHub repository](https://github.com/albert999919/buddhist-sanskrit-toolkit/issues) without including sensitive personal data.
