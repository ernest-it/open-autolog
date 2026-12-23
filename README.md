# Open Autolog

A vehicle tracker that makes sure registration, inspection and insurance never lapse unnoticed, with maintenance records, odometer readings and reminders on top.

It is built to work on its own on your phone. A small self-hosted server is optional: it adds sync between devices and a web UI.

## Status

Early. What exists today:

- **Shared core** (`packages/shared`): the data model, expiry and reminder logic, backup format, and the offline-first store with sync.
- **Server** (`apps/server`): accounts, sync and backup export. One process, one SQLite file.

Not built yet: the mobile app, the web UI, photos and documents, notifications, Docker image.

## Development

Requires Node 22 or later.

```bash
npm install
npm test            # shared and server test suites
npm run dev:server  # API on :8080, data in ./data
```

## Rights

Copyright © 2026 ernest-it. All rights reserved. No license is granted: you may view this code, but not copy, modify or redistribute it.
