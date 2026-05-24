# VoteOnline

A secure, decentralized, and transparent voting platform designed for modern institutions to ensure absolute data integrity.

## Overview

VoteOnline provides a robust election infrastructure built on a zero-trust architecture. It features a complete workflow from voter registration and administrative approval to secure balloting and live analytics. 

## Key Features

- **Atomic Operations:** Uses Firestore Transactions to mathematically prevent race conditions and ensure votes are counted indivisibly and accurately.
- **Server-Time Sync:** Neutralizes local clock drift using Firebase ServerTime offsets, guaranteeing that polls open and close for all participants at the exact same millisecond.
- **Approval Guards:** Multi-step verification where new registrations enter a pending state and require administrator approval before granting access via secure one-time alphanumeric passwords.
- **Live Analytics:** Monitor real-time participation rates and preliminary results through dynamic dashboards (e.g., Chart.js).
- **Administrative Suite:** Powerful tools for auto-scheduling elections, reviewing voter registrations, and instantly exporting certified election data to RFC-compliant CSV files.

## Technology Stack

- **Frontend:** HTML, CSS, Vanilla JavaScript, GSAP (for UI animations), Chart.js
- **Backend:** Node.js, Express.js
- **Database & Authentication:** Firebase Admin SDK, Firestore (with atomic transactions)
- **Security:** Express Rate Limit, Helmet, AES-256 Encryption paradigms

## Setup Instructions

### Prerequisites
- Node.js (v14 or higher)
- Firebase Project configured with Firestore
- A `serviceAccountKey.json` from your Firebase project's service accounts settings.

### Server Setup
1. Navigate to the `server` directory:
   ```bash
   cd server
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Create a `.env` file in the `server` directory and configure the required environment variables.
4. Ensure your `serviceAccountKey.json` is correctly placed in the `server` directory for Firebase Admin access.
5. Start the backend server:
   ```bash
   node index.js
   ```

### Client Setup
You can host the frontend HTML files using any standard web server or extensions like VS Code's Live Server.
- Open `index.html` to view the landing page.
- Open `voter-login.html` / `voter.html` for the voter interface.
- Open `admin-login.html` / `admin-panel.html` for the administrative dashboard.
