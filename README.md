# Open Autolog

A vehicle tracker that makes sure registration, inspection and insurance never lapse unnoticed, with maintenance records, odometer readings and reminders on top.

It is built to work on its own on your phone. A small self-hosted server is optional: it adds sync between devices and a web UI.

## Status

Early. What exists today:

- **Shared core** (`packages/shared`): the data model, expiry and reminder logic, backup format, and the offline-first store with sync.
- **Server** (`apps/server`): accounts, sync and backup export. One process, one SQLite file.
- **Web UI** (`apps/web`): served by the server. Vehicles with status badges, an Upcoming list across all vehicles, expiry dates with renewal history, service history, odometer, reminders, VIN lookup, backup and restore, themes.
- **Phone app** (`apps/mobile`, Expo / React Native): vehicle cards with status badges, expiry dates with renewal history, local reminders before things expire, service history, odometer, repeating reminders, backup and restore, and VIN lookup, and optional sign-in to a server. Android builds are attached to releases.

Not built yet: vehicle photos and documents, a published Docker image (build it yourself for now, below), an iPhone build.

## Run the server

```bash
docker compose up -d --build
```

Then open http://localhost:8080 and create the first account, which becomes the admin. Data lives in the `open-autolog-data` volume as one SQLite file. In the phone app, Settings → Connect a server takes the same address.

VIN lookup asks NHTSA's public vPIC service and sends it only the VIN.

## Development

Requires Node 22 or later.

```bash
npm install
npm test            # shared and server test suites
npm run dev:server  # API on :8080, data in ./data
npm run dev:web     # web UI on :5173, talking to the API on :8080
npm run build       # web UI and server bundles
```

## Rights

Copyright © 2026 ernest-it. All rights reserved. No license is granted: you may view this code, but not copy, modify or redistribute it.
