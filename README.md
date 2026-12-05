# Family Tree

Interactive family tree web app built with React, XState, Express, and SQLite (`node:sqlite`).

## Features

- Visual family tree with pan/zoom and draggable branch/card positioning
- Relationship lines with labels:
  - Always visible: `child`, `spouse`
  - Shown for the selected person: `sibling`, `cousin`
- Add family members (child/spouse/parent) and delete people/branches
- Edit family details (family name and icon)
- Edit person details (name, gender, dates, bio)
- Upload photos/videos per person; edit media name or delete media
- Profile image: explicit profile pic, else most recent uploaded image, else initials

## Requirements

- Node.js 22+ (uses built-in `node:sqlite`)

## Setup

```bash
npm install
```

## Development

Runs the API server and Vite client together:

```bash
npm run dev
```

- Client: http://localhost:5173
- API: http://localhost:4000

## Build / Run

```bash
npm run build
npm start
```

`npm start` serves the built client from `dist/` and the API on port `4000` (or `PORT`).

## Data

- SQLite database: `family-tree.db` (created automatically)
- Uploads: `uploads/`

Both are ignored by git by default.
