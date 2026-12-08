# Deep Village Farm backend

## Runtime

This checkpoint currently uses Node.js `node:sqlite` (Node >=22.5) so the
backend can be exercised without downloading native npm dependencies. Node
22 reports this API as experimental. Before production, replace the adapter
with `better-sqlite3` or `sqlite3` and migrate password hashing from built-in
scrypt to bcrypt/Argon2, as required by `docs/GAME_LOGIC_SPEC.txt`.

## Start

Run from the project root:

```sh
cd server
ADMIN_USERNAME=admin ADMIN_PASSWORD='replace-with-a-strong-secret' npm start
```

The SQLite file is `server/data/game.db` by default. `DATABASE_PATH` can
override it for tests. `GAME_MINUTES_PER_REAL_SECOND` defaults to `10`.
`LEVEL_RNG_SEED` controls the seedable PRNG used for admin level overrides.

## Routes

- `POST /auth/register` — `{ username, password }`; public registration always
  creates role `user`.
- `POST /auth/login` — returns bearer token and user role.
- `POST /auth/logout` — bearer token required.
- `GET /player/quests` — bearer token required; returns official definitions
  and player quest progress.
- `POST /player/quest/start` — `{ questId }`; bearer token required and NPC
  locking is revalidated in SQLite transaction.
- `GET /player/load` — bearer token required; applies offline crop catch-up.
- `POST /player/save` — bearer token required; accepts `{ posX, posY }` only.
- `GET /admin/players`, `GET /admin/players/:id`.
- `POST /admin/players/:id/{spawn-item,set-level,set-exp,unlock-seed,reset-quest}`.
- `GET /admin/items`.

All `/admin/*` routes require an authenticated admin session. Unknown item and
seed IDs are rejected. In this checkpoint their definitions are empty, so
spawn/unlock are intentionally unavailable until authoritative data is restored.

Run backend tests with `npm test` from this directory.
