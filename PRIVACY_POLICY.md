# Privacy Policy for Favicon Fix

**Effective Date:** December 14, 2026  
**Developer:** AmaiHirugao  
**Contact / Support:** https://github.com/AmaiHirugao/Favicon-Fix/issues

This Privacy Policy explains how the **Favicon Fix** Chrome extension ("the Extension") handles user data in compliance with applicable data protection laws, including the EU General Data Protection Regulation (GDPR).

## 1. Data Controller
For the purposes of the GDPR, the Extension operates entirely locally on your device. No personal data is collected, stored, or processed by the Developer on any external servers.

## 2. Data We Do Not Collect
The Extension **does not** collect, transmit, sell, or share any of the following:
- Personally identifiable information (name, email address, IP address, etc.)
- Browsing history, search queries, or web page contents
- Analytics, telemetry, or tracking cookies

## 3. Local Data Processing and Storage
To perform its core functionality, the Extension accesses and processes the following data **strictly locally within your browser**:
- **Bookmarks (`chrome.bookmarks`)**: Read-only matching of bookmark URLs against your user-defined rules (Path prefix, Host, or Domain), and listening for bookmark creation/modification events to update custom favicons.
- **Local Storage (`chrome.storage.local`)**: Stores your user-defined matching rules, uploaded custom icon images (as Data URLs), and cached favicon hashes on your local device.
- **Active Tabs & Host Permissions (`chrome.tabs`, `<all_urls>`)**: Used only when you click "Current Tab" to suggest a rule, to briefly refresh Chrome's internal favicon cache in a background tab, and to inject/protect your custom `<link rel="icon">` on matching pages.

All such data remains exclusively on your device and is never transmitted to any third party or external server.

## 4. Legal Basis for Processing (GDPR Article 6)
Because no personal data is transferred to the Developer, all local processing occurs solely at your explicit direction and consent (GDPR Art. 6(1)(a)) when you install the Extension and configure rules.

## 5. Data Retention and Your Rights (GDPR Articles 15–22)
You have full control over all locally stored data at any time:
- **Access & Rectification**: View, enable/disable, or modify your rules directly in the Extension popup.
- **Erasure ("Right to be Forgotten")**: Delete individual rules in the Extension popup, clear extension storage, or uninstall the Extension to permanently remove all locally stored data.

## 6. Changes to This Privacy Policy
We may update this Privacy Policy from time to time. Any changes will be posted on this page with an updated effective date.
