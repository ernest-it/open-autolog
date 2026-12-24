# Open Autolog

A vehicle tracker that makes sure registration, inspection and insurance never lapse unnoticed, with maintenance records, odometer readings and reminders on top.

It is built to work on its own on your phone. A small self-hosted server is optional: it adds sync between devices and a web UI.

## Status

Early. What exists today:

- **Shared core** (`packages/shared`): the data model, expiry and reminder logic, backup format, and the offline-first store with sync.
- **Server** (`apps/server`): accounts, sync, backup export, and storage for photos and documents. One process, one SQLite file plus a folder of files.
- **Web UI** (`apps/web`): served by the server. Vehicles with status badges, an Upcoming list across all vehicles, expiry dates with renewal history, service history, odometer, reminders, VIN lookup, a photo per vehicle with a crop screen, documents (view, upload and download, with a View button on the expiry item a document belongs to), backup and restore, themes.
- **Phone app** (`apps/mobile`, Expo / React Native): vehicle cards with status badges, expiry dates with renewal history, local reminders before things expire, service history, odometer, repeating reminders, VIN lookup, a photo per vehicle with a crop screen, documents (registration card, insurance card and the like, opened with the phone's own viewer, also straight from the expiry item they belong to), backup and restore, and optional sign-in to a server. Android builds are attached to releases.

Photos and documents are PDF, JPEG or PNG, up to 15 MB each. Cropping a photo only records which part to show; the file is never altered. The JSON backup lists photos and documents but does not contain the files themselves.

Not built yet: an iPhone build.

## Self-hosting

The server and web UI ship as one container image, `ghcr.io/ernest-it/open-autolog` (amd64 and arm64), published for each version tag.

```bash
cp docker-compose.example.yaml docker-compose.yaml
docker compose up -d
```

Then open http://localhost:8080 and create the first account. **The first account becomes the admin**, so create it before exposing the server to anyone else. In the phone app, Settings → Connect a server takes the same address.

Everything is kept in the `/data` volume: one SQLite file, and photos and documents under `files/`. Back that volume up. To upgrade: `docker compose pull && docker compose up -d`.

| Setting | Default | What it does |
| --- | --- | --- |
| `ALLOW_REGISTRATION` | `false` | The first account can always be created. `true` lets anyone who can reach the server create more accounts. |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy (Caddy, Traefik, nginx) so rate limits use the visitor's address. Leave `false` when the server is reached directly, or visitors could fake their address. |
| `FILE_QUOTA_MB` | `2048` | Most megabytes of photos and documents one account may store. |
| `PORT` | `8080` | Port inside the container. |
| `LOG_LEVEL` | `info` | `silent`, `error`, `warn`, `info` or `debug`. |

Put it behind HTTPS before using it over the internet. VIN lookup is done by the server, which asks NHTSA's public vPIC service and sends it only the VIN.

To build the image yourself instead: `docker build -t open-autolog .`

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
