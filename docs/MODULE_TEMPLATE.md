# Server Module Template

**The Skills module proves the reusable content module template** (Milestone M7.2). The template is
the one of TD-049 and `ARCHITECTURE_DESIGN.md` Section 8.1, first used by Settings (M7.1) and now
shown to hold for a module with a collection, uniqueness, and ordering.

## 1. Files and responsibilities

| File in `modules/<name>/` | Does                                                              | Never does                  |
| ------------------------- | ----------------------------------------------------------------- | --------------------------- |
| `<name>.model.ts`         | Schema, data rules, indexes                                       | Business rules, hooks       |
| `<name>.repository.ts`    | Queries and writes, ordered queries, data error translation       | Decide anything             |
| `<name>.service.ts`       | Rules: normalization, duplicates, grouping, change tracking       | Read requests, shape output |
| `<name>.controller.ts`    | Read validated input, call one service operation, map, set status | Rules, database, tracking   |
| `<name>.routes.ts`        | Name each path, attach request validation                         | Attach session checks       |
| `<name>.schema.ts`        | Request validation (strict Zod objects)                           | Import the model            |
| `<name>.mappers.ts`       | One explicit allow-list mapper per audience, public and admin     | Spread or clone a record    |

## 2. Validation

The request schema trims text and refuses unknown, read-only, blank, and out-of-range values. The
model states the same rules for the data layer, and `<name>.schema.test.ts` keeps the two equal.
Rules that need the database, such as reusing a spelling, belong to the service.

## 3. Uniqueness

The service checks first, to give a clear answer in the ordinary case. The unique index is the
protection against simultaneous requests, and the repository reports its refusal as the same error.

## 4. Change tracking

After every successful create, change, or removal, the service awaits
`changeTracker.recordChange('<area>')`, which never throws (ADR-24), and then writes the
`admin_change` log entry.

## 5. Public reads

Public responses use the public mapper and `utils/public-caching.ts`: `sendRevalidatedItem` for one
resource, `sendRevalidatedList` for a list.

## 6. Adding a module

Add the seven files, add the controller dependencies to `RouteServices` and the registration to
`register-routes.ts`, build the service in `index.ts`, and add an unused-service stand-in under
`server/test/`. The admin route registry test then covers the new admin routes.

## 7. Skills: one known limit

A category is not a record. Two simultaneous first uses of a new category, with different skill
names and different letter case, can both be stored as typed. The public list still shows one
category. To merge them, remove one of the skills and add it again. With one Admin this is very unlikely.
