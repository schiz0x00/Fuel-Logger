# `lib/*` — unused scaffolding

**Nothing in this directory is used by the Fuel Logger app.**

The mobile app lives in `artifacts/mobile`. It has no backend, no API client
and no database, and it never has:

- `artifacts/mobile` imports nothing from `lib/`.
- `artifacts/mobile` does not depend on `@workspace/api-client-react`. The
  dependency and the TypeScript project reference to it were removed — they
  were dead weight that made the tree look as though a server existed.
- There is no `fetch`, `XMLHttpRequest` or `axios` call anywhere in the
  mobile app. The `QueryClientProvider` in `artifacts/mobile/app/_layout.tsx`
  is configured but no query is ever made.

These four workspaces (`api-client-react`, `api-spec`, `api-zod`, `db`) and
`artifacts/api-server` are the template's starting scaffold. They are kept
here because they are harmless and removing them is a larger change than it
looks — but they are **not** part of the product, and nothing about the
shipped app depends on them.

If you are looking for where the app's data lives, the answer is: on the
device, in `AsyncStorage`, through `artifacts/mobile/utils/storage.ts`. The
privacy policy in `artifacts/mobile/docs/PRIVACY.md` is accurate on this
point, and it is worth reading before you change anything that touches
storage.

## Why this file exists

Because the directory looks like a working backend, and a contributor
reasonably reading the tree would otherwise assume there was a server to
deploy, a database to migrate, or an API contract to keep in sync. There
is not. The app's strongest competitive property is that it has none of
those things — so a file saying so is worth more than deleting the
scaffolding would be, until someone decides to delete it deliberately.
